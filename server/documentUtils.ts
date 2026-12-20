import type { JsonRecord } from './databaseTypes';

export function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

export function serverTimestampMarker(): JsonRecord {
  const milliseconds = Date.now();
  return {
    __type: 'timestamp',
    seconds: Math.floor(milliseconds / 1000),
    nanoseconds: (milliseconds % 1000) * 1_000_000,
  };
}

export function resolveValue(value: unknown, previous: unknown): unknown {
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

export function deepMerge(previous: JsonRecord, incoming: JsonRecord): JsonRecord {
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

export function parseDocumentPath(documentPath: string): {
  collectionPath: string;
  documentId: string;
} {
  const parts = documentPath.split('/');
  if (parts.length < 2 || parts.length % 2 !== 0) {
    throw new Error('Invalid document path.');
  }
  return {
    collectionPath: parts.slice(0, -1).join('/'),
    documentId: parts[parts.length - 1],
  };
}

export function applyDocumentUpdates(existing: JsonRecord, updates: JsonRecord): JsonRecord {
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
  return data;
}
