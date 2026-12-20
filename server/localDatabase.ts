import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  AppDatabase,
  JsonRecord,
  LocalCredential,
  LocalSessionRecord,
  StoredDocument,
} from './databaseTypes';
import { applyDocumentUpdates, deepMerge, parseDocumentPath, resolveValue } from './documentUtils';

export type { LocalCredential, LocalSessionRecord, StoredDocument };

export class LocalDatabase implements AppDatabase {
  private readonly connection: DatabaseSync;
  private initialized = false;
  private transactionDepth = 0;

  constructor(filename: string) {
    mkdirSync(path.dirname(filename), { recursive: true });
    this.connection = new DatabaseSync(filename);
    this.ensureSchema();
  }

  private ensureSchema(): void {
    if (this.initialized) return;
    this.connection.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS documents (
        path TEXT PRIMARY KEY,
        collection_path TEXT NOT NULL,
        document_id TEXT NOT NULL,
        data TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS documents_by_collection
        ON documents(collection_path, document_id);
      CREATE TABLE IF NOT EXISTS auth_credentials (
        username TEXT PRIMARY KEY,
        uid TEXT NOT NULL UNIQUE,
        password_salt TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        auth_version INTEGER NOT NULL,
        is_admin INTEGER NOT NULL,
        status TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS auth_sessions (
        token_hash TEXT PRIMARY KEY,
        uid TEXT NOT NULL,
        username TEXT NOT NULL,
        auth_version INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS sessions_by_user ON auth_sessions(uid);
      CREATE TABLE IF NOT EXISTS system_config (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
    this.initialized = true;
  }

  async init(): Promise<void> {
    this.ensureSchema();
  }

  async getDocument(documentPath: string): Promise<JsonRecord | undefined> {
    const row = this.connection
      .prepare('SELECT data FROM documents WHERE path = ?')
      .get(documentPath) as { data: string } | undefined;
    return row ? (JSON.parse(row.data) as JsonRecord) : undefined;
  }

  async listDocuments(collectionPath: string): Promise<StoredDocument[]> {
    const rows = this.connection
      .prepare('SELECT document_id, data FROM documents WHERE collection_path = ? ORDER BY document_id')
      .all(collectionPath) as { document_id: string; data: string }[];
    return rows.map((row) => ({
      id: row.document_id,
      data: JSON.parse(row.data) as JsonRecord,
    }));
  }

  async setDocument(documentPath: string, value: JsonRecord, merge = false): Promise<void> {
    const { collectionPath, documentId } = parseDocumentPath(documentPath);
    const existing = await this.getDocument(documentPath);
    const data =
      merge && existing
        ? deepMerge(existing, value)
        : (resolveValue(value, existing) as JsonRecord);
    const now = Date.now();
    this.connection
      .prepare(
        `
      INSERT INTO documents(path, collection_path, document_id, data, created_at, updated_at)
      VALUES(?, ?, ?, ?, ?, ?)
      ON CONFLICT(path) DO UPDATE SET
        data = excluded.data,
        updated_at = excluded.updated_at
    `,
      )
      .run(documentPath, collectionPath, documentId, JSON.stringify(data), now, now);
  }

  async updateDocument(documentPath: string, updates: JsonRecord): Promise<void> {
    const existing = await this.getDocument(documentPath);
    if (!existing) throw new Error(`Document does not exist: ${documentPath}`);
    const data = applyDocumentUpdates(existing, updates);
    this.connection
      .prepare('UPDATE documents SET data = ?, updated_at = ? WHERE path = ?')
      .run(JSON.stringify(data), Date.now(), documentPath);
  }

  async deleteDocument(documentPath: string): Promise<void> {
    this.connection.prepare('DELETE FROM documents WHERE path = ?').run(documentPath);
  }

  async withTransaction<T>(work: (tx: AppDatabase) => Promise<T>): Promise<T> {
    if (this.transactionDepth > 0) {
      return work(this);
    }
    this.connection.exec('BEGIN IMMEDIATE');
    this.transactionDepth += 1;
    try {
      const result = await work(this);
      this.connection.exec('COMMIT');
      return result;
    } catch (error) {
      this.connection.exec('ROLLBACK');
      throw error;
    } finally {
      this.transactionDepth -= 1;
    }
  }

  async getCredential(username: string): Promise<LocalCredential | undefined> {
    const row = this.connection
      .prepare(
        `
      SELECT username, uid, password_salt, password_hash, auth_version, is_admin, status
      FROM auth_credentials WHERE username = ?
    `,
      )
      .get(username) as
      | {
          username: string;
          uid: string;
          password_salt: string;
          password_hash: string;
          auth_version: number;
          is_admin: number;
          status: string;
        }
      | undefined;
    if (!row) return undefined;
    return {
      username: row.username,
      uid: row.uid,
      passwordSalt: row.password_salt,
      passwordHash: row.password_hash,
      authVersion: row.auth_version,
      isAdmin: row.is_admin === 1,
      status: row.status,
    };
  }

  async createCredential(credential: LocalCredential): Promise<void> {
    this.connection
      .prepare(
        `
      INSERT INTO auth_credentials(
        username, uid, password_salt, password_hash, auth_version, is_admin, status, created_at, updated_at
      ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      )
      .run(
        credential.username,
        credential.uid,
        credential.passwordSalt,
        credential.passwordHash,
        credential.authVersion,
        credential.isAdmin ? 1 : 0,
        credential.status,
        Date.now(),
        Date.now(),
      );
  }

  async saveCredential(credential: LocalCredential): Promise<void> {
    const now = Date.now();
    this.connection
      .prepare(
        `
      INSERT INTO auth_credentials(
        username, uid, password_salt, password_hash, auth_version, is_admin, status, created_at, updated_at
      ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(username) DO UPDATE SET
        uid = excluded.uid,
        password_salt = excluded.password_salt,
        password_hash = excluded.password_hash,
        auth_version = excluded.auth_version,
        is_admin = excluded.is_admin,
        status = excluded.status,
        updated_at = excluded.updated_at
    `,
      )
      .run(
        credential.username,
        credential.uid,
        credential.passwordSalt,
        credential.passwordHash,
        credential.authVersion,
        credential.isAdmin ? 1 : 0,
        credential.status,
        now,
        now,
      );
  }

  async updateCredential(
    username: string,
    updates: Pick<LocalCredential, 'passwordSalt' | 'passwordHash' | 'authVersion'>,
  ): Promise<void> {
    this.connection
      .prepare(
        `
      UPDATE auth_credentials
      SET password_salt = ?, password_hash = ?, auth_version = ?, updated_at = ?
      WHERE username = ?
    `,
      )
      .run(updates.passwordSalt, updates.passwordHash, updates.authVersion, Date.now(), username);
  }

  async deleteCredential(username: string): Promise<void> {
    this.connection.prepare('DELETE FROM auth_credentials WHERE username = ?').run(username);
  }

  async createSession(session: LocalSessionRecord): Promise<void> {
    this.connection
      .prepare(
        `
      INSERT INTO auth_sessions(token_hash, uid, username, auth_version, expires_at, created_at)
      VALUES(?, ?, ?, ?, ?, ?)
    `,
      )
      .run(
        session.tokenHash,
        session.uid,
        session.username,
        session.authVersion,
        session.expiresAt,
        Date.now(),
      );
  }

  async getSession(tokenHash: string): Promise<LocalSessionRecord | undefined> {
    const row = this.connection
      .prepare(
        `
      SELECT token_hash, uid, username, auth_version, expires_at
      FROM auth_sessions WHERE token_hash = ?
    `,
      )
      .get(tokenHash) as
      | {
          token_hash: string;
          uid: string;
          username: string;
          auth_version: number;
          expires_at: number;
        }
      | undefined;
    if (!row) return undefined;
    return {
      tokenHash: row.token_hash,
      uid: row.uid,
      username: row.username,
      authVersion: row.auth_version,
      expiresAt: row.expires_at,
    };
  }

  async deleteSession(tokenHash: string): Promise<void> {
    this.connection.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(tokenHash);
  }

  async deleteSessionsForUser(uid: string): Promise<void> {
    this.connection.prepare('DELETE FROM auth_sessions WHERE uid = ?').run(uid);
  }

  async getConfig(key: string): Promise<JsonRecord | undefined> {
    const row = this.connection
      .prepare('SELECT value FROM system_config WHERE key = ?')
      .get(key) as { value: string } | undefined;
    return row ? (JSON.parse(row.value) as JsonRecord) : undefined;
  }

  async saveConfig(key: string, value: object): Promise<void> {
    this.connection
      .prepare(
        `
      INSERT INTO system_config(key, value) VALUES(?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `,
      )
      .run(key, JSON.stringify(value));
  }

  async close(): Promise<void> {
    this.connection.close();
  }
}
