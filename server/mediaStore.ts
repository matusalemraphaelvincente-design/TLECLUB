import { existsSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Pool } from 'pg';

export interface MediaStore {
  init(): Promise<void>;
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
  deletePrefix(prefix: string): Promise<void>;
}

function assertSafeKey(key: string): string {
  if (
    !key ||
    key.includes('\\') ||
    path.posix.isAbsolute(key) ||
    path.posix.normalize(key) !== key ||
    key.split('/').some((part) => !part || part === '.' || part === '..')
  ) {
    throw new Error('Invalid media storage key.');
  }
  return key;
}

export class LocalMediaStore implements MediaStore {
  constructor(private readonly baseDirectory: string) {}

  async init(): Promise<void> {
    mkdirSync(this.baseDirectory, { recursive: true });
  }

  private resolvePath(key: string): string {
    const safeKey = assertSafeKey(key);
    return path.join(this.baseDirectory, ...safeKey.split('/'));
  }

  async put(key: string, data: Buffer, _contentType: string): Promise<void> {
    const target = this.resolvePath(key);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, data, { flag: 'wx' });
  }

  async get(key: string): Promise<Buffer | null> {
    const target = this.resolvePath(key);
    if (!existsSync(target)) return null;
    return readFileSync(target);
  }

  async delete(key: string): Promise<void> {
    const target = this.resolvePath(key);
    if (existsSync(target)) unlinkSync(target);
  }

  async deletePrefix(prefix: string): Promise<void> {
    const normalized = prefix.replace(/\/+$/, '');
    const target = this.resolvePath(normalized);
    if (existsSync(target)) rmSync(target, { recursive: true, force: true });
  }
}

export class PostgresMediaStore implements MediaStore {
  constructor(private readonly pool: Pool) {}

  async init(): Promise<void> {
    // Table is created by PostgresDatabase.init().
  }

  async put(key: string, data: Buffer, contentType: string): Promise<void> {
    const safeKey = assertSafeKey(key);
    await this.pool.query(
      `
        INSERT INTO media_assets(key, content_type, data, created_at)
        VALUES($1, $2, $3, $4)
      `,
      [safeKey, contentType, data, Date.now()],
    );
  }

  async get(key: string): Promise<Buffer | null> {
    const safeKey = assertSafeKey(key);
    const result = await this.pool.query(
      'SELECT data FROM media_assets WHERE key = $1',
      [safeKey],
    );
    const row = result.rows[0] as { data: Buffer } | undefined;
    return row ? Buffer.from(row.data) : null;
  }

  async delete(key: string): Promise<void> {
    const safeKey = assertSafeKey(key);
    await this.pool.query('DELETE FROM media_assets WHERE key = $1', [safeKey]);
  }

  async deletePrefix(prefix: string): Promise<void> {
    const normalized = assertSafeKey(prefix.replace(/\/+$/, ''));
    await this.pool.query(
      'DELETE FROM media_assets WHERE key = $1 OR key LIKE $2',
      [normalized, `${normalized}/%`],
    );
  }
}

export class SupabaseMediaStore implements MediaStore {
  private readonly client: SupabaseClient;
  private readonly bucket: string;

  constructor(url: string, serviceRoleKey: string, bucket = 'luminaries-media') {
    this.bucket = bucket;
    this.client = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  async init(): Promise<void> {
    const { data, error } = await this.client.storage.getBucket(this.bucket);
    if (data && !error) return;
    const { error: createError } = await this.client.storage.createBucket(this.bucket, {
      public: false,
      fileSizeLimit: 25 * 1024 * 1024,
    });
    if (
      createError &&
      !/already exists/i.test(createError.message) &&
      createError.message !== 'The resource already exists'
    ) {
      throw new Error(`Unable to initialize Supabase Storage bucket "${this.bucket}": ${createError.message}`);
    }
  }

  async put(key: string, data: Buffer, contentType: string): Promise<void> {
    const safeKey = assertSafeKey(key);
    const { error } = await this.client.storage.from(this.bucket).upload(safeKey, data, {
      contentType,
      upsert: false,
    });
    if (error) {
      throw new Error(`Supabase Storage upload failed: ${error.message}`);
    }
  }

  async get(key: string): Promise<Buffer | null> {
    const safeKey = assertSafeKey(key);
    const { data, error } = await this.client.storage.from(this.bucket).download(safeKey);
    if (error || !data) return null;
    return Buffer.from(await data.arrayBuffer());
  }

  async delete(key: string): Promise<void> {
    const safeKey = assertSafeKey(key);
    await this.client.storage.from(this.bucket).remove([safeKey]);
  }

  private async collectKeys(prefix: string): Promise<string[]> {
    const { data, error } = await this.client.storage.from(this.bucket).list(prefix, {
      limit: 1000,
    });
    if (error || !data) return [];
    const keys: string[] = [];
    for (const entry of data) {
      const childPath = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.id === null) {
        keys.push(...(await this.collectKeys(childPath)));
      } else {
        keys.push(childPath);
      }
    }
    return keys;
  }

  async deletePrefix(prefix: string): Promise<void> {
    const normalized = assertSafeKey(prefix.replace(/\/+$/, ''));
    const keys = await this.collectKeys(normalized);
    if (keys.length > 0) {
      await this.client.storage.from(this.bucket).remove(keys);
    }
  }
}
