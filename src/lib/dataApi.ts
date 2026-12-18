import type {
  PublicWebsiteContent,
  WebsiteContent,
  WebsiteManagementState,
} from '../types';

type JsonRecord = Record<string, any>;

type Constraint =
  | { kind: 'where'; field: string; operator: string; value: unknown }
  | { kind: 'orderBy'; field: string; direction: 'asc' | 'desc' }
  | { kind: 'limit'; value: number };

export interface DocumentReference {
  readonly path: string;
  readonly kind: 'document';
}

interface CollectionReference {
  readonly path: string;
  readonly kind: 'collection';
}

interface QueryReference extends CollectionReference {
  readonly constraints: Constraint[];
}

export const db = Object.freeze({ kind: 'local-document-store' as const });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface DataApiErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
}

export class Timestamp {
  constructor(
    readonly seconds: number,
    readonly nanoseconds: number,
  ) {}

  toDate(): Date {
    return new Date(this.seconds * 1000 + this.nanoseconds / 1_000_000);
  }
}

export function handleDataApiError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: DataApiErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
  };
  console.error('Data API error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function encode(value: unknown): unknown {
  if (value instanceof Timestamp) {
    return { __type: 'timestamp', seconds: value.seconds, nanoseconds: value.nanoseconds };
  }
  if (value instanceof Date) return { __type: 'date', value: value.toISOString() };
  if (Array.isArray(value)) return value.map(encode);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, encode(child)]),
    );
  }
  return value;
}

function decode(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(decode);
  if (value && typeof value === 'object') {
    const record = value as JsonRecord;
    if (
      record.__type === 'timestamp' &&
      typeof record.seconds === 'number' &&
      typeof record.nanoseconds === 'number'
    ) {
      return new Timestamp(record.seconds, record.nanoseconds);
    }
    if (record.__type === 'date' && typeof record.value === 'string') {
      return new Date(record.value);
    }
    return Object.fromEntries(
      Object.entries(record).map(([key, child]) => [key, decode(child)]),
    );
  }
  return value;
}

async function request<T>(url: string, body?: JsonRecord): Promise<T> {
  const response = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(encode(body)),
  });
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('The local data service is unavailable. Start the app using the server task.');
  }
  const result = (await response.json()) as JsonRecord;
  if (response.status === 401 && typeof window !== 'undefined') {
    window.dispatchEvent(new Event('luminaries-session-change'));
  }
  if (!response.ok) throw new Error(typeof result.error === 'string' ? result.error : 'The data request failed.');
  return decode(result) as T;
}

export function getWebsiteManagementState(): Promise<WebsiteManagementState> {
  return request('/api/admin/website');
}

export function saveWebsiteDraft(content: WebsiteContent): Promise<{ ok: boolean }> {
  return request('/api/admin/website/draft', { content });
}

export function publishWebsiteDraft(): Promise<{ ok: boolean; version: string }> {
  return request('/api/admin/website/publish', {});
}

export function restoreWebsiteDraft(versionId: string): Promise<{ ok: boolean }> {
  return request('/api/admin/website/restore', { versionId });
}

export function getPublicWebsiteContent(): Promise<{ content: PublicWebsiteContent | null }> {
  return request('/api/public/website');
}

export async function uploadWebsiteImage(file: File): Promise<{ mediaId: string; url: string }> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 3 * 1024 * 1024) {
    throw new Error('Choose a PNG, JPEG, or WebP image smaller than 3 MB.');
  }
  const response = await fetch('/api/admin/website/media', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': file.type },
    body: file,
  });
  const result = (await response.json()) as JsonRecord;
  if (!response.ok) {
    throw new Error(typeof result.error === 'string' ? result.error : 'The image upload failed.');
  }
  if (typeof result.url !== 'string' || typeof result.mediaId !== 'string') {
    throw new Error('The image upload response was invalid.');
  }
  return { mediaId: result.mediaId, url: result.url };
}

export async function uploadWebsiteModelPackage(
  files: File[],
): Promise<{ modelId: string; url: string }> {
  const allowedExtension = /\.(?:glb|gltf|bin|png|jpe?g|webp)$/i;
  const totalSize = files.reduce((total, file) => total + file.size, 0);
  if (
    files.length < 1 ||
    files.length > 8 ||
    totalSize > 25 * 1024 * 1024 ||
    files.some((file) => !allowedExtension.test(file.name))
  ) {
    throw new Error('Choose a GLB or glTF package with supported local assets, no more than 8 files or 25 MB total.');
  }
  const formData = new FormData();
  for (const file of files) {
    formData.append('assets', file, file.webkitRelativePath || file.name);
  }
  const response = await fetch('/api/admin/website/models', {
    method: 'POST',
    credentials: 'same-origin',
    body: formData,
  });
  const result = await response.json() as JsonRecord;
  if (!response.ok) {
    throw new Error(typeof result.error === 'string' ? result.error : 'The 3D model upload failed.');
  }
  if (typeof result.url !== 'string' || typeof result.modelId !== 'string') {
    throw new Error('The 3D model upload response was invalid.');
  }
  return { modelId: result.modelId, url: result.url };
}

function normalizePath(parts: unknown[]): string {
  return parts
    .filter((part) => typeof part === 'string')
    .flatMap((part) => part.split('/'))
    .filter(Boolean)
    .join('/');
}

export function doc(_database: typeof db, ...parts: string[]): DocumentReference {
  return { path: normalizePath(parts), kind: 'document' };
}

export function collection(_database: typeof db, ...parts: string[]): CollectionReference {
  return { path: normalizePath(parts), kind: 'collection' };
}

export function where(field: string, operator: string, value: unknown): Constraint {
  return { kind: 'where', field, operator, value };
}

export function orderBy(field: string, direction: 'asc' | 'desc' = 'asc'): Constraint {
  return { kind: 'orderBy', field, direction };
}

export function limit(value: number): Constraint {
  return { kind: 'limit', value };
}

export function query(
  collectionReference: CollectionReference | QueryReference,
  ...constraints: Constraint[]
): QueryReference {
  return {
    path: collectionReference.path,
    kind: 'collection',
    constraints: [...('constraints' in collectionReference ? collectionReference.constraints : []), ...constraints],
  };
}

export function serverTimestamp(): JsonRecord {
  return { __op: 'serverTimestamp' };
}

export function increment(amount: number): JsonRecord {
  return { __op: 'increment', amount };
}

export class DocumentSnapshot<T = JsonRecord> {
  readonly id: string;

  constructor(
    readonly ref: DocumentReference,
    private readonly value: T | undefined,
  ) {
    this.id = ref.path.split('/').pop() || '';
  }

  exists(): boolean {
    return this.value !== undefined;
  }

  data(): T | undefined {
    return this.value;
  }
}

export class QueryDocumentSnapshot<T = JsonRecord> extends DocumentSnapshot<T> {
  data(): T {
    return super.data() as T;
  }
}

export class QuerySnapshot<T = JsonRecord> {
  readonly size: number;
  readonly empty: boolean;

  constructor(readonly docs: QueryDocumentSnapshot<T>[]) {
    this.size = docs.length;
    this.empty = docs.length === 0;
  }

  forEach(callback: (snapshot: QueryDocumentSnapshot<T>) => void): void {
    this.docs.forEach(callback);
  }
}

export async function getDoc(reference: DocumentReference): Promise<DocumentSnapshot> {
  const result = await request<{ exists: boolean; data?: JsonRecord }>(
    '/api/data/get',
    { path: reference.path },
  );
  return new DocumentSnapshot(reference, result.exists ? result.data : undefined);
}

export async function getDocs(
  reference: CollectionReference | QueryReference,
): Promise<QuerySnapshot> {
  const result = await request<{ documents: { id: string; data: JsonRecord }[] }>(
    '/api/data/query',
    {
      path: reference.path,
      constraints: 'constraints' in reference ? reference.constraints : [],
    },
  );
  return new QuerySnapshot(
    result.documents.map(({ id, data }) => new QueryDocumentSnapshot(
      { path: `${reference.path}/${id}`, kind: 'document' },
      data,
    )),
  );
}

export async function setDoc(
  reference: DocumentReference,
  data: JsonRecord,
  options?: { merge?: boolean },
): Promise<void> {
  await request('/api/data/write', {
    operation: 'set',
    path: reference.path,
    data,
    merge: options?.merge === true,
  });
}

export async function updateDoc(reference: DocumentReference, data: JsonRecord): Promise<void> {
  await request('/api/data/write', {
    operation: 'update',
    path: reference.path,
    data,
  });
}

export async function deleteDoc(reference: DocumentReference): Promise<void> {
  await request('/api/data/write', { operation: 'delete', path: reference.path });
}

interface BatchOperation {
  operation: 'set' | 'update' | 'delete';
  path: string;
  data?: JsonRecord;
  merge?: boolean;
}

export function writeBatch(_database: typeof db) {
  const operations: BatchOperation[] = [];
  let committed = false;
  const add = (operation: BatchOperation) => {
    if (committed) throw new Error('This write batch has already been committed.');
    operations.push(operation);
  };
  return {
    set(reference: DocumentReference, data: JsonRecord, options?: { merge?: boolean }) {
      add({ operation: 'set', path: reference.path, data, merge: options?.merge === true });
      return this;
    },
    update(reference: DocumentReference, data: JsonRecord) {
      add({ operation: 'update', path: reference.path, data });
      return this;
    },
    delete(reference: DocumentReference) {
      add({ operation: 'delete', path: reference.path });
      return this;
    },
    async commit() {
      if (committed) throw new Error('This write batch has already been committed.');
      committed = true;
      await request('/api/data/batch', { operations });
    },
  };
}
