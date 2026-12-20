import { Pool, type PoolClient } from 'pg';
import type {
  AppDatabase,
  JsonRecord,
  LocalCredential,
  LocalSessionRecord,
  StoredDocument,
} from './databaseTypes';
import { applyDocumentUpdates, deepMerge, parseDocumentPath, resolveValue } from './documentUtils';

type Queryable = Pick<Pool, 'query'> | Pick<PoolClient, 'query'>;

function shouldUseSsl(connectionString: string): boolean | { rejectUnauthorized: boolean } {
  if (process.env.PGSSLMODE === 'disable') return false;
  try {
    const url = new URL(connectionString);
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') {
      return false;
    }
  } catch {
    return { rejectUnauthorized: false };
  }
  return { rejectUnauthorized: false };
}

class PostgresScopedClient implements AppDatabase {
  constructor(
    private readonly queryable: Queryable,
    private readonly inTransaction: boolean,
    private readonly owner: PostgresDatabase,
  ) {}

  async init(): Promise<void> {
    return this.owner.init();
  }

  async getDocument(documentPath: string): Promise<JsonRecord | undefined> {
    const sql = this.inTransaction
      ? 'SELECT data FROM documents WHERE path = $1 FOR UPDATE'
      : 'SELECT data FROM documents WHERE path = $1';
    const result = await this.queryable.query(sql, [documentPath]);
    const row = result.rows[0] as { data: string } | undefined;
    return row ? (JSON.parse(row.data) as JsonRecord) : undefined;
  }

  async listDocuments(collectionPath: string): Promise<StoredDocument[]> {
    const result = await this.queryable.query(
      'SELECT document_id, data FROM documents WHERE collection_path = $1 ORDER BY document_id',
      [collectionPath],
    );
    return result.rows.map((row) => ({
      id: String(row.document_id),
      data: JSON.parse(String(row.data)) as JsonRecord,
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
    await this.queryable.query(
      `
        INSERT INTO documents(path, collection_path, document_id, data, created_at, updated_at)
        VALUES($1, $2, $3, $4, $5, $6)
        ON CONFLICT(path) DO UPDATE SET
          data = EXCLUDED.data,
          updated_at = EXCLUDED.updated_at
      `,
      [documentPath, collectionPath, documentId, JSON.stringify(data), now, now],
    );
  }

  async updateDocument(documentPath: string, updates: JsonRecord): Promise<void> {
    const existing = await this.getDocument(documentPath);
    if (!existing) throw new Error(`Document does not exist: ${documentPath}`);
    const data = applyDocumentUpdates(existing, updates);
    await this.queryable.query(
      'UPDATE documents SET data = $1, updated_at = $2 WHERE path = $3',
      [JSON.stringify(data), Date.now(), documentPath],
    );
  }

  async deleteDocument(documentPath: string): Promise<void> {
    await this.queryable.query('DELETE FROM documents WHERE path = $1', [documentPath]);
  }

  async withTransaction<T>(work: (tx: AppDatabase) => Promise<T>): Promise<T> {
    if (this.inTransaction) {
      return work(this);
    }
    return this.owner.withTransaction(work);
  }

  async getCredential(username: string): Promise<LocalCredential | undefined> {
    const result = await this.queryable.query(
      `
        SELECT username, uid, password_salt, password_hash, auth_version, is_admin, status
        FROM auth_credentials WHERE username = $1
      `,
      [username],
    );
    const row = result.rows[0];
    if (!row) return undefined;
    return {
      username: String(row.username),
      uid: String(row.uid),
      passwordSalt: String(row.password_salt),
      passwordHash: String(row.password_hash),
      authVersion: Number(row.auth_version),
      isAdmin: Number(row.is_admin) === 1,
      status: String(row.status),
    };
  }

  async createCredential(credential: LocalCredential): Promise<void> {
    const now = Date.now();
    await this.queryable.query(
      `
        INSERT INTO auth_credentials(
          username, uid, password_salt, password_hash, auth_version, is_admin, status, created_at, updated_at
        ) VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9)
      `,
      [
        credential.username,
        credential.uid,
        credential.passwordSalt,
        credential.passwordHash,
        credential.authVersion,
        credential.isAdmin ? 1 : 0,
        credential.status,
        now,
        now,
      ],
    );
  }

  async saveCredential(credential: LocalCredential): Promise<void> {
    const now = Date.now();
    await this.queryable.query(
      `
        INSERT INTO auth_credentials(
          username, uid, password_salt, password_hash, auth_version, is_admin, status, created_at, updated_at
        ) VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9)
        ON CONFLICT(username) DO UPDATE SET
          uid = EXCLUDED.uid,
          password_salt = EXCLUDED.password_salt,
          password_hash = EXCLUDED.password_hash,
          auth_version = EXCLUDED.auth_version,
          is_admin = EXCLUDED.is_admin,
          status = EXCLUDED.status,
          updated_at = EXCLUDED.updated_at
      `,
      [
        credential.username,
        credential.uid,
        credential.passwordSalt,
        credential.passwordHash,
        credential.authVersion,
        credential.isAdmin ? 1 : 0,
        credential.status,
        now,
        now,
      ],
    );
  }

  async updateCredential(
    username: string,
    updates: Pick<LocalCredential, 'passwordSalt' | 'passwordHash' | 'authVersion'>,
  ): Promise<void> {
    await this.queryable.query(
      `
        UPDATE auth_credentials
        SET password_salt = $1, password_hash = $2, auth_version = $3, updated_at = $4
        WHERE username = $5
      `,
      [updates.passwordSalt, updates.passwordHash, updates.authVersion, Date.now(), username],
    );
  }

  async deleteCredential(username: string): Promise<void> {
    await this.queryable.query('DELETE FROM auth_credentials WHERE username = $1', [username]);
  }

  async createSession(session: LocalSessionRecord): Promise<void> {
    await this.queryable.query(
      `
        INSERT INTO auth_sessions(token_hash, uid, username, auth_version, expires_at, created_at)
        VALUES($1, $2, $3, $4, $5, $6)
      `,
      [
        session.tokenHash,
        session.uid,
        session.username,
        session.authVersion,
        session.expiresAt,
        Date.now(),
      ],
    );
  }

  async getSession(tokenHash: string): Promise<LocalSessionRecord | undefined> {
    const result = await this.queryable.query(
      `
        SELECT token_hash, uid, username, auth_version, expires_at
        FROM auth_sessions WHERE token_hash = $1
      `,
      [tokenHash],
    );
    const row = result.rows[0];
    if (!row) return undefined;
    return {
      tokenHash: String(row.token_hash),
      uid: String(row.uid),
      username: String(row.username),
      authVersion: Number(row.auth_version),
      expiresAt: Number(row.expires_at),
    };
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await this.queryable.query('DELETE FROM auth_sessions WHERE token_hash = $1', [tokenHash]);
  }

  async deleteSessionsForUser(uid: string): Promise<void> {
    await this.queryable.query('DELETE FROM auth_sessions WHERE uid = $1', [uid]);
  }

  async getConfig(key: string): Promise<JsonRecord | undefined> {
    const result = await this.queryable.query(
      'SELECT value FROM system_config WHERE key = $1',
      [key],
    );
    const row = result.rows[0] as { value: string } | undefined;
    return row ? (JSON.parse(row.value) as JsonRecord) : undefined;
  }

  async saveConfig(key: string, value: object): Promise<void> {
    await this.queryable.query(
      `
        INSERT INTO system_config(key, value) VALUES($1, $2)
        ON CONFLICT(key) DO UPDATE SET value = EXCLUDED.value
      `,
      [key, JSON.stringify(value)],
    );
  }

  async close(): Promise<void> {
    await this.owner.close();
  }
}

export class PostgresDatabase implements AppDatabase {
  private readonly pool: Pool;
  private readonly root: PostgresScopedClient;
  private initialized = false;

  constructor(connectionString: string) {
    this.pool = new Pool({
      connectionString,
      ssl: shouldUseSsl(connectionString),
      max: 10,
      idleTimeoutMillis: 30_000,
    });
    this.root = new PostgresScopedClient(this.pool, false, this);
  }

  getPool(): Pool {
    return this.pool;
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS documents (
        path TEXT PRIMARY KEY,
        collection_path TEXT NOT NULL,
        document_id TEXT NOT NULL,
        data TEXT NOT NULL,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL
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
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS auth_sessions (
        token_hash TEXT PRIMARY KEY,
        uid TEXT NOT NULL,
        username TEXT NOT NULL,
        auth_version INTEGER NOT NULL,
        expires_at BIGINT NOT NULL,
        created_at BIGINT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS sessions_by_user ON auth_sessions(uid);
      CREATE TABLE IF NOT EXISTS system_config (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS media_assets (
        key TEXT PRIMARY KEY,
        content_type TEXT NOT NULL,
        data BYTEA NOT NULL,
        created_at BIGINT NOT NULL
      );
      ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
      ALTER TABLE auth_credentials ENABLE ROW LEVEL SECURITY;
      ALTER TABLE auth_sessions ENABLE ROW LEVEL SECURITY;
      ALTER TABLE system_config ENABLE ROW LEVEL SECURITY;
      ALTER TABLE media_assets ENABLE ROW LEVEL SECURITY;
    `);
    this.initialized = true;
  }

  getDocument(documentPath: string) {
    return this.root.getDocument(documentPath);
  }

  listDocuments(collectionPath: string) {
    return this.root.listDocuments(collectionPath);
  }

  setDocument(documentPath: string, value: JsonRecord, merge = false) {
    return this.root.setDocument(documentPath, value, merge);
  }

  updateDocument(documentPath: string, updates: JsonRecord) {
    return this.root.updateDocument(documentPath, updates);
  }

  deleteDocument(documentPath: string) {
    return this.root.deleteDocument(documentPath);
  }

  async withTransaction<T>(work: (tx: AppDatabase) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const scoped = new PostgresScopedClient(client, true, this);
      const result = await work(scoped);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore rollback failure when the underlying connection is already closed.
      }
      throw error;
    } finally {
      client.release();
    }
  }

  getCredential(username: string) {
    return this.root.getCredential(username);
  }

  createCredential(credential: LocalCredential) {
    return this.root.createCredential(credential);
  }

  saveCredential(credential: LocalCredential) {
    return this.root.saveCredential(credential);
  }

  updateCredential(
    username: string,
    updates: Pick<LocalCredential, 'passwordSalt' | 'passwordHash' | 'authVersion'>,
  ) {
    return this.root.updateCredential(username, updates);
  }

  deleteCredential(username: string) {
    return this.root.deleteCredential(username);
  }

  createSession(session: LocalSessionRecord) {
    return this.root.createSession(session);
  }

  getSession(tokenHash: string) {
    return this.root.getSession(tokenHash);
  }

  deleteSession(tokenHash: string) {
    return this.root.deleteSession(tokenHash);
  }

  deleteSessionsForUser(uid: string) {
    return this.root.deleteSessionsForUser(uid);
  }

  getConfig(key: string) {
    return this.root.getConfig(key);
  }

  saveConfig(key: string, value: object) {
    return this.root.saveConfig(key, value);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
