export type JsonRecord = Record<string, unknown>;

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

export interface AppDatabase {
  init(): Promise<void>;
  getDocument(documentPath: string): Promise<JsonRecord | undefined>;
  listDocuments(collectionPath: string): Promise<StoredDocument[]>;
  setDocument(documentPath: string, value: JsonRecord, merge?: boolean): Promise<void>;
  updateDocument(documentPath: string, updates: JsonRecord): Promise<void>;
  deleteDocument(documentPath: string): Promise<void>;
  withTransaction<T>(work: (tx: AppDatabase) => Promise<T>): Promise<T>;
  getCredential(username: string): Promise<LocalCredential | undefined>;
  createCredential(credential: LocalCredential): Promise<void>;
  saveCredential(credential: LocalCredential): Promise<void>;
  updateCredential(
    username: string,
    updates: Pick<LocalCredential, 'passwordSalt' | 'passwordHash' | 'authVersion'>,
  ): Promise<void>;
  deleteCredential(username: string): Promise<void>;
  createSession(session: LocalSessionRecord): Promise<void>;
  getSession(tokenHash: string): Promise<LocalSessionRecord | undefined>;
  deleteSession(tokenHash: string): Promise<void>;
  deleteSessionsForUser(uid: string): Promise<void>;
  getConfig(key: string): Promise<JsonRecord | undefined>;
  saveConfig(key: string, value: object): Promise<void>;
  close(): Promise<void>;
}

export function isDuplicateKeyError(error: unknown, sqliteConstraint?: string): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { code?: unknown; message?: unknown };
  if (candidate.code === '23505') return true;
  if (typeof candidate.message !== 'string') return false;
  if (sqliteConstraint) return candidate.message.includes(sqliteConstraint);
  return candidate.message.includes('UNIQUE constraint failed');
}
