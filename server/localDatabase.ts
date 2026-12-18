import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export interface LocalCredential {
  username: string;
  uid: string;
  passwordSalt: string;
  passwordHash: string;
  authVersion: number;
  isAdmin: boolean;
  status: string;
}

export interface LocalSessionRecord {
  tokenHash: string;
  uid: string;
  username: string;
  authVersion: number;
  expiresAt: number;
}

export interface StoredDocument {
  id: string;
  data: Record<string, unknown>;
}

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function serverTimestampMarker(): JsonRecord {
  const milliseconds = Date.now();
  return {
    __type: 'timestamp',
    seconds: Math.floor(milliseconds / 1000),
    nanoseconds: (milliseconds % 1000) * 1_000_000,
  };
}

function resolveValue(value: unknown, previous: unknown): unknown {
  if (Array.isArray(value)) return value.map((child) => resolveValue(child, undefined));
  if (isRecord(value)) {
    if (value.__op === 'serverTimestamp' && Object.keys(value).length === 1) {
      return serverTimestampMarker();
    }
    if (
      value.__op === 'increment' &&
      Object.keys(value).length === 2 &&
      typeof value.amount === 'number' &&
      Number.isFinite(value.amount)
    ) {
      return (typeof previous === 'number' ? previous : 0) + value.amount;
    }
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [
        key,
        resolveValue(child, isRecord(previous) ? previous[key] : undefined),
      ]),
    );
  }
  return value;
}

function deepMerge(previous: JsonRecord, incoming: JsonRecord): JsonRecord {
  const next = { ...previous };
  for (const [key, value] of Object.entries(incoming)) {
    const oldValue = previous[key];
    if (isRecord(value) && isRecord(oldValue)) {
      next[key] = deepMerge(oldValue, value);
    } else {
      next[key] = resolveValue(value, oldValue);
    }
  }
  return next;
}

export class LocalDatabase {
  private readonly connection: DatabaseSync;

  constructor(filename: string) {
    mkdirSync(path.dirname(filename), { recursive: true });
    this.connection = new DatabaseSync(filename);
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
  }

  getDocument(documentPath: string): JsonRecord | undefined {
    const row = this.connection
      .prepare('SELECT data FROM documents WHERE path = ?')
      .get(documentPath) as { data: string } | undefined;
    return row ? JSON.parse(row.data) as JsonRecord : undefined;
  }

  listDocuments(collectionPath: string): StoredDocument[] {
    const rows = this.connection
      .prepare('SELECT document_id, data FROM documents WHERE collection_path = ? ORDER BY document_id')
      .all(collectionPath) as { document_id: string; data: string }[];
    return rows.map((row) => ({
      id: row.document_id,
      data: JSON.parse(row.data) as JsonRecord,
    }));
  }

  setDocument(documentPath: string, value: JsonRecord, merge = false): void {
    const parts = documentPath.split('/');
    if (parts.length < 2 || parts.length % 2 !== 0) {
      throw new Error('Invalid local document path.');
    }
    const existing = this.getDocument(documentPath);
    const data = merge && existing
      ? deepMerge(existing, value)
      : resolveValue(value, existing) as JsonRecord;
    const now = Date.now();
    this.connection.prepare(`
      INSERT INTO documents(path, collection_path, document_id, data, created_at, updated_at)
      VALUES(?, ?, ?, ?, ?, ?)
      ON CONFLICT(path) DO UPDATE SET
        data = excluded.data,
        updated_at = excluded.updated_at
    `).run(
      documentPath,
      parts.slice(0, -1).join('/'),
      parts[parts.length - 1],
      JSON.stringify(data),
      now,
      now,
    );
  }

  updateDocument(documentPath: string, updates: JsonRecord): void {
    const existing = this.getDocument(documentPath);
    if (!existing) throw new Error(`Document does not exist: ${documentPath}`);
    const data = { ...existing };
    for (const [fieldPath, value] of Object.entries(updates)) {
      const segments = fieldPath.split('.');
      let target = data;
      for (const segment of segments.slice(0, -1)) {
        const current = target[segment];
        if (!isRecord(current)) target[segment] = {};
        target = target[segment] as JsonRecord;
      }
      const field = segments[segments.length - 1];
      target[field] = resolveValue(value, target[field]);
    }
    this.connection.prepare(
      'UPDATE documents SET data = ?, updated_at = ? WHERE path = ?',
    ).run(JSON.stringify(data), Date.now(), documentPath);
  }

  deleteDocument(documentPath: string): void {
    this.connection.prepare('DELETE FROM documents WHERE path = ?').run(documentPath);
  }

  withTransaction<T>(work: () => T): T {
    this.connection.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.connection.exec('COMMIT');
      return result;
    } catch (error) {
      this.connection.exec('ROLLBACK');
      throw error;
    }
  }

  getCredential(username: string): LocalCredential | undefined {
    const row = this.connection.prepare(`
      SELECT username, uid, password_salt, password_hash, auth_version, is_admin, status
      FROM auth_credentials WHERE username = ?
    `).get(username) as {
      username: string;
      uid: string;
      password_salt: string;
      password_hash: string;
      auth_version: number;
      is_admin: number;
      status: string;
    } | undefined;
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

  createCredential(credential: LocalCredential): void {
    this.connection.prepare(`
      INSERT INTO auth_credentials(
        username, uid, password_salt, password_hash, auth_version, is_admin, status, created_at, updated_at
      ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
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

  saveCredential(credential: LocalCredential): void {
    const now = Date.now();
    this.connection.prepare(`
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
    `).run(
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

  updateCredential(
    username: string,
    updates: Pick<LocalCredential, 'passwordSalt' | 'passwordHash' | 'authVersion'>,
  ): void {
    this.connection.prepare(`
      UPDATE auth_credentials
      SET password_salt = ?, password_hash = ?, auth_version = ?, updated_at = ?
      WHERE username = ?
    `).run(updates.passwordSalt, updates.passwordHash, updates.authVersion, Date.now(), username);
  }

  deleteCredential(username: string): void {
    this.connection.prepare('DELETE FROM auth_credentials WHERE username = ?').run(username);
  }

  createSession(session: LocalSessionRecord): void {
    this.connection.prepare(`
      INSERT INTO auth_sessions(token_hash, uid, username, auth_version, expires_at, created_at)
      VALUES(?, ?, ?, ?, ?, ?)
    `).run(
      session.tokenHash,
      session.uid,
      session.username,
      session.authVersion,
      session.expiresAt,
      Date.now(),
    );
  }

  getSession(tokenHash: string): LocalSessionRecord | undefined {
    const row = this.connection.prepare(`
      SELECT token_hash, uid, username, auth_version, expires_at
      FROM auth_sessions WHERE token_hash = ?
    `).get(tokenHash) as {
      token_hash: string;
      uid: string;
      username: string;
      auth_version: number;
      expires_at: number;
    } | undefined;
    if (!row) return undefined;
    return {
      tokenHash: row.token_hash,
      uid: row.uid,
      username: row.username,
      authVersion: row.auth_version,
      expiresAt: row.expires_at,
    };
  }

  deleteSession(tokenHash: string): void {
    this.connection.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(tokenHash);
  }

  deleteSessionsForUser(uid: string): void {
    this.connection.prepare('DELETE FROM auth_sessions WHERE uid = ?').run(uid);
  }

  getConfig(key: string): JsonRecord | undefined {
    const row = this.connection
      .prepare('SELECT value FROM system_config WHERE key = ?')
      .get(key) as { value: string } | undefined;
    return row ? JSON.parse(row.value) as JsonRecord : undefined;
  }

  saveConfig(key: string, value: object): void {
    this.connection.prepare(`
      INSERT INTO system_config(key, value) VALUES(?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(key, JSON.stringify(value));
  }

  close(): void {
    this.connection.close();
  }
}
