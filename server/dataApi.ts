import type { Express, Request, Response } from 'express';
import type { AppDatabase, StoredDocument } from './databaseTypes';

type DocumentData = Record<string, any>;

export interface ApiSession {
  uid: string;
  username: string;
  authVersion: number;
  isAdmin: boolean;
  profile: DocumentData | null;
}

type SessionReader = (request: Request) => Promise<ApiSession | null>;
type WriteOperation = {
  operation: 'set' | 'update' | 'delete';
  path: string;
  data?: Record<string, unknown>;
  merge?: boolean;
};
type Constraint =
  | { kind: 'where'; field: string; operator: string; value: unknown }
  | { kind: 'orderBy'; field: string; direction: 'asc' | 'desc' }
  | { kind: 'limit'; value: number };

class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const VALID_ROLES = new Set(['principal', 'adviser', 'org_admin', 'officer', 'member', 'pending']);
const MODULES = new Set(['announcements', 'members', 'voting', 'finance', 'inventory', 'settings']);
const SELF_PROFILE_FIELDS = new Set([
  'displayName',
  'department',
  'yearLevel',
  'phone',
  'bio',
  'updatedAt',
]);
const PUBLIC_COLLECTIONS = new Set([
  'directory',
  'activities',
  'announcements',
  'websiteStories',
  'publicDocuments',
  'financialHighlights',
]);
const PRIVATE_COLLECTIONS = new Set([
  'authCredentials',
  'authSessions',
  '_system',
  '_systemAuthVersions',
]);

function fail(status: number, message: string): never {
  throw new ApiError(status, message);
}

export function validatePath(value: unknown, documentPath: boolean): string[] {
  if (typeof value !== 'string' || value.length > 500) fail(400, 'Invalid document path.');
  const parts = value.split('/');
  if (
    parts.length === 0 ||
    parts.some((part) => !/^[A-Za-z0-9._-]{1,150}$/.test(part) || part === '.' || part === '..') ||
    (documentPath && parts.length % 2 !== 0) ||
    (!documentPath && parts.length % 2 !== 1)
  ) {
    fail(400, 'Invalid document path.');
  }
  if (PRIVATE_COLLECTIONS.has(parts[0])) fail(403, 'This data is not available through the application API.');
  return parts;
}

function decodeValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(decodeValue);
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (record.__op === 'serverTimestamp' && Object.keys(record).length === 1) {
      return { __op: 'serverTimestamp' };
    }
    if (
      record.__op === 'increment' &&
      Object.keys(record).length === 2 &&
      typeof record.amount === 'number' &&
      Number.isFinite(record.amount)
    ) {
      return { __op: 'increment', amount: record.amount };
    }
    if (
      record.__type === 'timestamp' &&
      typeof record.seconds === 'number' &&
      typeof record.nanoseconds === 'number'
    ) {
      return { __type: 'timestamp', seconds: record.seconds, nanoseconds: record.nanoseconds };
    }
    if (record.__type === 'date' && typeof record.value === 'string') {
      if (Number.isNaN(Date.parse(record.value))) fail(400, 'Invalid date value.');
      return { __type: 'date', value: record.value };
    }
    return Object.fromEntries(
      Object.entries(record).map(([key, child]) => {
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
          fail(400, 'Invalid data field.');
        }
        return [key, decodeValue(child)];
      }),
    );
  }
  return value;
}

function serializeValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(serializeValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, serializeValue(child)]),
    );
  }
  return value;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    fail(400, 'A data object is required.');
  }
  return value as Record<string, unknown>;
}

function approved(session: ApiSession | null): boolean {
  return Boolean(
    session &&
      session.profile?.membershipStatus === 'active' &&
      session.profile?.role !== 'pending',
  );
}

function publicationDateReached(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const date = value.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    date <= new Date().toISOString().slice(0, 10);
}

function roleOf(session: ApiSession | null): string {
  return typeof session?.profile?.role === 'string' ? session.profile.role : 'pending';
}

function leadership(session: ApiSession | null): boolean {
  return ['adviser', 'org_admin'].includes(roleOf(session)) || principal(session);
}

function hasPermission(session: ApiSession | null, module: string): boolean {
  if (!approved(session)) return false;
  if (leadership(session)) return true;
  return (
    roleOf(session) === 'officer' &&
    Array.isArray(session?.profile?.officerPermissions) &&
    session.profile.officerPermissions.includes(module)
  );
}

function principal(session: ApiSession | null): boolean {
  return Boolean(
    session?.isAdmin &&
      session.profile?.role === 'principal' &&
      session.profile?.membershipStatus === 'active',
  );
}

export function canManageWebsite(session: ApiSession | null): boolean {
  const profile = session?.profile;
  if (!session || profile?.membershipStatus !== 'active') return false;
  if (session.isAdmin && profile.role === 'principal') return true;
  if (profile.role === 'org_admin') return true;
  return profile.role === 'adviser' &&
    Array.isArray(profile.officerPermissions) &&
    profile.officerPermissions.includes('website');
}

function hasWhere(
  constraints: Constraint[],
  field: string,
  operator: string,
  value: unknown,
): boolean {
  return constraints.some(
    (constraint) =>
      constraint.kind === 'where' &&
      constraint.field === field &&
      constraint.operator === operator &&
      constraint.value === value,
  );
}

export function canReadCollection(
  session: ApiSession | null,
  parts: string[],
  constraints: Constraint[],
): boolean {
  const root = parts[0];
  if (PRIVATE_COLLECTIONS.has(root)) return false;
  if (root === 'settings') return false;
  if (root === 'directory') return parts.length === 1;
  if (!approved(session)) return PUBLIC_COLLECTIONS.has(root) && parts.length === 1;
  if (['websiteStories', 'publicDocuments', 'financialHighlights'].includes(root)) {
    return parts.length === 1;
  }
  if (root === 'users' && parts.length === 3 && parts[2] === 'readNotifications') {
    return parts[1] === session?.uid;
  }
  if (root === 'users') return parts.length === 1 && (principal(session) || hasPermission(session, 'members'));
  if (root === 'announcements' || root === 'activities') return parts.length === 1;
  if (root === 'transactions') return parts.length === 1 && hasPermission(session, 'finance');
  if (root === 'inventory' || root === 'inventoryMovements') {
    return parts.length === 1 && hasPermission(session, 'inventory');
  }
  if (root === 'polls') {
    if (parts.length === 1) return true;
    if (parts.length === 3 && parts[2] === 'tallies') return true;
    if (parts.length === 3 && parts[2] === 'ballots') {
      return (
        hasPermission(session, 'voting') ||
        hasWhere(constraints, 'voterUid', '==', session?.uid)
      );
    }
  }
  if (root === 'notifications') {
    if (parts.length !== 1) return false;
    return (
      leadership(session) ||
      hasWhere(constraints, 'targetUid', '==', session?.uid) ||
      hasWhere(constraints, 'targetRoles', 'array-contains', roleOf(session))
    );
  }
  if (root === 'contactMessages') return parts.length === 1 && leadership(session);
  if (root === 'activityLogs') {
    return parts.length === 1 && (leadership(session) || hasPermission(session, 'members'));
  }
  return false;
}

export function canReadDocument(session: ApiSession | null, parts: string[], data?: DocumentData): boolean {
  const root = parts[0];
  if (PRIVATE_COLLECTIONS.has(root)) return false;
  if (root === 'settings') return parts.length === 2 && parts[1] === 'organization';
  if (root === 'directory' && parts.length === 2) {
    return canManageWebsite(session) || data?.membershipStatus === 'active';
  }
  if (['websiteStories', 'publicDocuments', 'financialHighlights'].includes(root) &&
      parts.length === 2 && canManageWebsite(session)) return true;
  if (root === 'websiteStories' && parts.length === 2) {
    return data?.visibility === 'public' &&
      data?.status === 'published' &&
      publicationDateReached(data?.publishedAt);
  }
  if (root === 'publicDocuments' && parts.length === 2) {
    return data?.visibility === 'public';
  }
  if (root === 'financialHighlights' && parts.length === 2) {
    return data?.visible === true;
  }
  if (root === 'announcements' || root === 'activities') {
    if (parts.length !== 2) return false;
    if (!data) return true;
    if (canManageWebsite(session)) return true;
    return data.visibility === 'public' &&
      (root !== 'announcements' ||
        (data.status === 'published' && publicationDateReached(data.publishedAt)));
  }
  if (!approved(session)) return false;
  if (root === 'users' && parts[2] === 'readNotifications') {
    return parts.length === 4 && parts[1] === session?.uid;
  }
  if (root === 'users') {
    return parts.length === 2 &&
      (parts[1] === session?.uid ||
        (hasPermission(session, 'members') &&
          (principal(session) || data?.membershipStatus !== 'pending')));
  }
  if (root === 'transactions') return parts.length === 2 && hasPermission(session, 'finance');
  if (root === 'inventory' || root === 'inventoryMovements') {
    return parts.length === 2 && hasPermission(session, 'inventory');
  }
  if (root === 'polls') {
    if (parts.length === 2 || (parts.length === 4 && parts[2] === 'tallies')) return true;
    if (parts.length === 4 && parts[2] === 'ballots') {
      return hasPermission(session, 'voting') || parts[3] === session?.uid;
    }
  }
  if (root === 'notifications') {
    if (parts.length !== 2) return false;
    return leadership(session) || data?.targetUid === session?.uid ||
      (Array.isArray(data?.targetRoles) && data?.targetRoles.includes(roleOf(session)));
  }
  if (root === 'readNotifications') return parts[1] === session?.uid;
  if (root === 'contactMessages') return parts.length === 2 && leadership(session);
  if (root === 'activityLogs') {
    return parts.length === 2 && (leadership(session) || hasPermission(session, 'members'));
  }
  return false;
}

function allowedFields(data: Record<string, unknown>, fields: Set<string>): boolean {
  return Object.keys(data).every((key) => fields.has(key));
}

export function validateVoteBatch(session: ApiSession | null, operations: WriteOperation[]): boolean {
  const ballot = operations.find((operation) => operation.path.includes('/ballots/'));
  if (!ballot) return false;
  const parts = validatePath(ballot.path, true);
  if (
    !session ||
    !approved(session) ||
    parts.length !== 4 ||
    parts[0] !== 'polls' ||
    parts[2] !== 'ballots' ||
    parts[3] !== session.uid ||
    operations.length !== 3
  ) {
    fail(403, 'This ballot cannot be submitted.');
  }
  const pollUpdate = operations.find(
    (operation) =>
      operation.path === `polls/${parts[1]}` &&
      operation.operation === 'update',
  );
  const ballotData = ballot.operation === 'set' ? asRecord(ballot.data) : null;
  const optionId = ballotData?.optionId;
  if (
    ballot.operation !== 'set' ||
    ballot.merge ||
    !ballotData ||
    ballotData.voterUid !== session.uid ||
    typeof optionId !== 'string' ||
    !pollUpdate ||
    !pollUpdate.data ||
    !isIncrementByOne(pollUpdate.data.totalVotes)
  ) {
    fail(403, 'This ballot cannot be submitted.');
  }
  const tally = operations.find(
    (operation) =>
      operation.path === `polls/${parts[1]}/tallies/${optionId}` &&
      operation.operation === 'update' &&
      operation.data &&
      isIncrementByOne(operation.data.count),
  );
  if (!tally) fail(403, 'This ballot cannot be submitted.');
  return true;
}

function isIncrementByOne(value: unknown): boolean {
  return Boolean(
    value &&
      typeof value === 'object' &&
      (value as Record<string, unknown>).__op === 'increment' &&
      (value as Record<string, unknown>).amount === 1,
  );
}

function validString(value: unknown, maxLength: number): boolean {
  return typeof value === 'string' && value.length <= maxLength;
}

function validRoleList(value: unknown): boolean {
  return Array.isArray(value) &&
    value.length <= 6 &&
    value.every((role) => typeof role === 'string' && VALID_ROLES.has(role) && role !== 'pending');
}

export function validateWrite(
  session: ApiSession | null,
  operation: WriteOperation,
  parts: string[],
  existing: DocumentData | undefined,
): void {
  const data = operation.operation === 'delete' ? {} : asRecord(operation.data);
  const root = parts[0];
  const isCreate = !existing;
  if (!isCreate && data.createdAt !== undefined) {
    fail(400, 'Creation timestamps are immutable.');
  }

  if (root === 'users' && parts[2] === 'readNotifications') {
    if (
      parts.length === 4 &&
      parts[1] === session?.uid &&
      operation.operation !== 'delete' &&
      allowedFields(data, new Set(['notificationId', 'readAt'])) &&
      data.notificationId === parts[3]
    ) {
      return;
    }
    fail(403, 'You can only update your own notification receipt.');
  }

  if (root === 'contactMessages' && operation.operation === 'set' && isCreate) {
    if (
      parts.length !== 2 ||
      !allowedFields(data, new Set(['senderName', 'senderEmail', 'subject', 'message', 'status', 'createdAt'])) ||
      typeof data.senderName !== 'string' ||
      data.senderName.length > 120 ||
      typeof data.senderEmail !== 'string' ||
      data.senderEmail.length > 200 ||
      !data.senderEmail.includes('@') ||
      typeof data.subject !== 'string' ||
      data.subject.length > 200 ||
      typeof data.message !== 'string' ||
      data.message.length > 2000 ||
      data.status !== 'unread'
    ) {
      fail(400, 'The contact message is invalid.');
    }
    return;
  }
  if (!session) fail(401, 'Sign in is required for this change.');

  if (
    root === 'settings' &&
    parts[1] === 'organization' &&
    !allowedFields(data, new Set([
      'allowPublicRegistration', 'defaultPollDurationDays', 'seeded', 'updatedAt', 'updatedBy',
    ]))
  ) {
    fail(403, 'Public website changes must be managed through Website Management.');
  }
  if (
    ['directory', 'announcements', 'activities', 'websiteStories', 'publicDocuments', 'financialHighlights'].includes(root)
  ) {
    fail(403, 'Public website changes must be managed through Website Management.');
  }

  if (root === 'users' && parts.length === 2) {
    if (isCreate && operation.operation === 'set') {
      if (
        session.profile ||
        parts[1] !== session.uid ||
        data.uid !== session.uid ||
        data.username !== session.username ||
        data.authVersion !== session.authVersion ||
        data.role !== 'pending' ||
        data.membershipStatus !== 'pending' ||
        !Array.isArray(data.officerPermissions) ||
        data.officerPermissions.length !== 0 ||
        typeof data.displayName !== 'string' ||
        data.displayName.length > 120 ||
        !allowedFields(data, new Set([
          'uid', 'username', 'authVersion', 'displayName', 'role', 'membershipStatus',
          'officerPosition', 'officerPermissions', 'department', 'yearLevel', 'phone', 'bio',
          'createdAt', 'updatedAt',
        ]))
      ) {
        fail(403, 'A membership application may only be created for the signed-in account.');
      }
      if (
        !validString(data.officerPosition, 100) ||
        !validString(data.department, 120) ||
        !validString(data.yearLevel, 60) ||
        !validString(data.phone, 40) ||
        !validString(data.bio, 1000)
      ) {
        fail(400, 'The membership application is invalid.');
      }
      return;
    }
    if (operation.operation === 'update' && existing) {
      if (parts[1] === session.uid && allowedFields(data, SELF_PROFILE_FIELDS)) {
        for (const [field, maxLength] of Object.entries({
          displayName: 120,
          department: 120,
          yearLevel: 60,
          phone: 40,
          bio: 1000,
        })) {
          if (data[field] !== undefined && !validString(data[field], maxLength)) {
            fail(400, `Invalid member profile field: ${field}.`);
          }
        }
        return;
      }
      if (!hasPermission(session, 'members')) fail(403, 'You cannot update this member profile.');
      if (!principal(session) && existing.membershipStatus === 'pending') {
        fail(403, 'Only the configured administrator can review membership applications.');
      }
      if (
        !allowedFields(data, new Set([
          'displayName', 'role', 'membershipStatus', 'officerPosition', 'officerPermissions',
          'department', 'yearLevel', 'phone', 'bio', 'updatedAt',
        ]))
      ) {
        fail(400, 'The profile update includes protected fields.');
      }
      if (!principal(session) && parts[1] === session.uid &&
          ['role', 'membershipStatus', 'officerPermissions'].some((field) => data[field] !== undefined)) {
        fail(403, 'You cannot change your own role, membership status, or permissions.');
      }
      if (
        !principal(session) &&
        ['role', 'membershipStatus', 'officerPermissions'].some((field) => data[field] !== undefined)
      ) {
        fail(403, 'Only the configured administrator can change membership status or privileges.');
      }
      if (!principal(session) && ['principal', 'adviser', 'org_admin'].includes(String(existing.role))) {
        fail(403, 'Only the configured administrator can manage organization leadership accounts.');
      }
      if (data.role !== undefined && (typeof data.role !== 'string' || !VALID_ROLES.has(data.role))) {
        fail(400, 'Invalid member role.');
      }
      if (
        data.membershipStatus !== undefined &&
        !['active', 'pending', 'inactive', 'suspended'].includes(String(data.membershipStatus))
      ) {
        fail(400, 'Invalid membership status.');
      }
      if (
        data.officerPermissions !== undefined &&
        (!Array.isArray(data.officerPermissions) ||
          data.officerPermissions.length > MODULES.size + 1 ||
          data.officerPermissions.some(
            (permission) => !MODULES.has(String(permission)) && permission !== 'website',
          ) ||
          (data.officerPermissions.includes('website') &&
            (!principal(session) || data.role !== 'adviser')))
      ) {
        fail(400, 'Invalid officer permissions.');
      }
      if (!principal(session) && data.role !== undefined &&
          ['principal', 'adviser', 'org_admin'].includes(data.role)) {
        fail(403, 'Only the configured administrator can assign that role.');
      }
      if (!leadership(session) && data.officerPermissions !== undefined) {
        fail(403, 'Only organization leadership can grant officer permissions.');
      }
      for (const [field, maxLength] of Object.entries({
        displayName: 120,
        officerPosition: 100,
        department: 120,
        yearLevel: 60,
        phone: 40,
        bio: 1000,
      })) {
        if (data[field] !== undefined && !validString(data[field], maxLength)) {
          fail(400, `Invalid member profile field: ${field}.`);
        }
      }
      return;
    }
    fail(403, 'This member profile cannot be changed.');
  }

  if (root === 'directory') {
    if (parts.length !== 2) fail(400, 'Invalid directory document path.');
    if (!hasPermission(session, 'members')) fail(403, 'Member management permission is required.');
    if (operation.operation === 'delete') return;
    if (
      !allowedFields(data, new Set([
        'fullName', 'role', 'officerPosition', 'department', 'yearLevel', 'bio',
        'membershipStatus', 'joinedTerm', 'isFeaturedOfficer', 'avatarUrl', 'updatedAt',
      ])) ||
      data.membershipStatus !== 'active' ||
      !validString(data.fullName, 120) ||
      typeof data.role !== 'string' ||
      !VALID_ROLES.has(data.role) ||
      (!principal(session) && ['principal', 'adviser', 'org_admin'].includes(data.role)) ||
      !validString(data.officerPosition, 100) ||
      !validString(data.department, 120) ||
      !validString(data.yearLevel, 60) ||
      !validString(data.bio, 600) ||
      !validString(data.joinedTerm, 60) ||
      typeof data.isFeaturedOfficer !== 'boolean' ||
      !validString(data.avatarUrl, 500)
    ) {
      fail(400, 'The directory record is invalid.');
    }
    return;
  }

  if (root === 'settings' && parts.length === 2 && parts[1] === 'organization') {
    if (!principal(session)) fail(403, 'Only the configured administrator can change governance settings.');
    if (operation.operation === 'delete') fail(403, 'Organization settings cannot be deleted.');
    if (data.updatedBy !== session.uid) fail(403, 'Organization settings must identify the editor.');
    if (!allowedFields(data, new Set([
      'allowPublicRegistration', 'defaultPollDurationDays', 'seeded', 'updatedAt', 'updatedBy',
    ]))) {
      fail(403, 'Public website settings must be changed through Website Management.');
    }
    if (data.allowPublicRegistration !== undefined && typeof data.allowPublicRegistration !== 'boolean') {
      fail(400, 'Invalid public registration setting.');
    }
    if (data.defaultPollDurationDays !== undefined &&
        (!Number.isInteger(data.defaultPollDurationDays) ||
          Number(data.defaultPollDurationDays) < 1 ||
          Number(data.defaultPollDurationDays) > 90)) {
      fail(400, 'Invalid default poll duration.');
    }
    return;
  }

  if (root === 'announcements' || root === 'activities') {
    if (parts.length !== 2) fail(400, 'Invalid content document path.');
    if (!hasPermission(session, 'announcements')) fail(403, 'Announcement permission is required.');
    const authorField = root === 'announcements' ? 'authorId' : 'createdBy';
    if (!isCreate && !['update', 'delete'].includes(operation.operation)) {
      fail(403, 'Existing content must be updated without replacing its author metadata.');
    }
    if (operation.operation === 'delete') {
      if (!principal(session) && existing?.[authorField] !== session.uid) {
        fail(403, 'You can only remove your own content.');
      }
      return;
    }
    if (isCreate && data[authorField] !== session.uid) fail(403, 'Content must identify its author.');
    if (!principal(session) && !isCreate && existing?.[authorField] !== session.uid) {
      fail(403, 'You can only edit your own content.');
    }
    const fields = root === 'announcements'
      ? new Set([
          'title', 'body', 'type', 'memoNumber', 'category', 'targetRoles', 'visibility',
          'status', 'publishedAt', 'authorId', 'authorName', 'authorRole', 'createdAt',
          'updatedAt',
        ])
      : new Set([
          'title', 'description', 'category', 'date', 'location', 'impactMetric', 'status',
          'visibility', 'imageUrl', 'leadOfficer', 'createdBy', 'createdAt', 'updatedAt',
        ]);
    if (!allowedFields(data, fields)) fail(400, 'The content contains unsupported fields.');
    if (
      typeof data.title !== 'string' ||
      data.title.length > 200 ||
      (root === 'announcements' && (typeof data.body !== 'string' || data.body.length > 8000)) ||
      (root === 'activities' &&
        ((isCreate && !validString(data.description, 3000)) ||
          (data.description !== undefined && !validString(data.description, 3000)) ||
          (data.location !== undefined && !validString(data.location, 160)) ||
          (data.imageUrl !== undefined && !validString(data.imageUrl, 1000))))
    ) {
      fail(400, 'The content is invalid.');
    }
    if (root === 'announcements') {
      if (
        (data.type !== undefined && !['announcement', 'memorandum'].includes(String(data.type))) ||
        (data.targetRoles !== undefined && !validRoleList(data.targetRoles)) ||
        (data.visibility !== undefined && !['public', 'internal'].includes(String(data.visibility))) ||
        (data.status !== undefined && !['published', 'archived', 'draft'].includes(String(data.status))) ||
        (data.memoNumber !== undefined && !validString(data.memoNumber, 60)) ||
        (data.category !== undefined && !validString(data.category, 80)) ||
        (data.authorId !== undefined && data.authorId !== session.uid) ||
        (data.authorName !== undefined && !validString(data.authorName, 120)) ||
        (data.authorRole !== undefined && !validString(data.authorRole, 100))
      ) {
        fail(400, 'The announcement is invalid.');
      }
    } else if (
      (data.category !== undefined && !validString(data.category, 80)) ||
      (data.date !== undefined && !validString(data.date, 40)) ||
      (data.status !== undefined && !['upcoming', 'completed'].includes(String(data.status))) ||
      (data.visibility !== undefined && !['public', 'internal'].includes(String(data.visibility))) ||
      (data.leadOfficer !== undefined && !validString(data.leadOfficer, 120)) ||
      (data.createdBy !== undefined && data.createdBy !== session.uid)
    ) {
      fail(400, 'The activity is invalid.');
    }
    return;
  }

  if (root === 'polls' && parts.length === 2) {
    if (!hasPermission(session, 'voting')) fail(403, 'Voting management permission is required.');
    if (operation.operation === 'delete') fail(403, 'Poll records cannot be deleted.');
    if (!isCreate) {
      if (
        operation.operation !== 'update' ||
        !allowedFields(data, new Set(['status', 'updatedAt'])) ||
        !['active', 'closed'].includes(String(data.status))
      ) {
        fail(403, 'Poll results and ballot configuration cannot be changed after creation.');
      }
      if (!principal(session) && existing?.createdBy !== session.uid) {
        fail(403, 'You can only manage polls that you created.');
      }
      return;
    }
    if (isCreate && data.createdBy !== session.uid) fail(403, 'Polls must identify their creator.');
    if (
      !allowedFields(data, new Set([
        'title', 'description', 'category', 'status', 'eligibleRoles', 'options', 'startAt',
        'endAt', 'totalVotes', 'createdBy', 'createdByName', 'createdAt', 'updatedAt',
      ])) ||
      (data.title !== undefined && (typeof data.title !== 'string' || data.title.length > 200)) ||
      (data.description !== undefined && (typeof data.description !== 'string' || data.description.length > 2000)) ||
      (data.eligibleRoles !== undefined &&
        !validRoleList(data.eligibleRoles)) ||
      (isCreate &&
        (typeof data.startAt !== 'string' ||
          Number.isNaN(Date.parse(data.startAt)) ||
          typeof data.endAt !== 'string' ||
          Number.isNaN(Date.parse(data.endAt)) ||
          Date.parse(data.endAt) < Date.parse(data.startAt) ||
          !validRoleList(data.eligibleRoles) ||
          !Array.isArray(data.options) ||
          data.options.length < 2 ||
          data.options.length > 20 ||
          data.options.some((option) => {
            if (!option || typeof option !== 'object' || Array.isArray(option)) return true;
            const value = option as Record<string, unknown>;
            return typeof value.id !== 'string' || typeof value.label !== 'string' ||
              value.id.length > 100 || value.label.length > 200;
          }) ||
          data.totalVotes !== 0 ||
          !['active', 'draft'].includes(String(data.status))))
    ) {
      fail(400, 'The poll data is invalid.');
    }
    return;
  }

  if (root === 'polls' && parts.length === 4 && parts[2] === 'tallies') {
    if (!hasPermission(session, 'voting')) fail(403, 'Voting management permission is required.');
    if (operation.operation !== 'set' || !isCreate) {
      fail(403, 'Poll tallies can only be initialized when a poll is created.');
    }
    if (
      !allowedFields(data, new Set(['optionId', 'label', 'count', 'updatedAt'])) ||
      data.optionId !== parts[3] ||
      !validString(data.label, 200) ||
      data.count !== 0
    ) {
      fail(400, 'The poll tally is invalid.');
    }
    return;
  }

  if (root === 'polls' && parts.length === 4 && parts[2] === 'ballots') {
    fail(403, 'Ballots must be submitted with the complete atomic voting operation.');
  }

  if (root === 'transactions') {
    if (parts.length !== 2) fail(400, 'Invalid financial record path.');
    if (!hasPermission(session, 'finance')) fail(403, 'Finance permission is required.');
    if (operation.operation === 'set' && !isCreate) {
      fail(403, 'Existing financial records cannot be replaced.');
    }
    if (operation.operation === 'update' &&
        !allowedFields(data, new Set(['isHighlight', 'updatedAt']))) {
      fail(403, 'Financial records can only be updated through their supported controls.');
    }
    if (operation.operation === 'update' && data.isHighlight !== undefined &&
        typeof data.isHighlight !== 'boolean') {
      fail(400, 'Invalid financial highlight value.');
    }
    if (operation.operation === 'delete' && !leadership(session)) {
      fail(403, 'Only organization leadership can remove financial records.');
    }
    if (
      operation.operation !== 'delete' &&
      (!allowedFields(data, new Set([
        'title', 'type', 'amount', 'category', 'fundName', 'referenceNumber', 'description',
        'date', 'recordedBy', 'recordedByName', 'status', 'isHighlight', 'createdAt', 'updatedAt',
      ])) ||
        (data.title !== undefined && (typeof data.title !== 'string' || data.title.length > 180)) ||
        (data.amount !== undefined &&
          (typeof data.amount !== 'number' || !Number.isFinite(data.amount) || data.amount < 0)) ||
        (isCreate && (typeof data.title !== 'string' || typeof data.amount !== 'number' || data.recordedBy !== session.uid)))
    ) {
      fail(400, 'The financial transaction is invalid.');
    }
    return;
  }
  if (root === 'inventory' || root === 'inventoryMovements') {
    if (parts.length !== 2) fail(400, 'Invalid inventory document path.');
    if (!hasPermission(session, 'inventory')) fail(403, 'Inventory permission is required.');
    if (root === 'inventory' && operation.operation === 'set' && !isCreate) {
      fail(403, 'Existing inventory records cannot be replaced.');
    }
    if (root === 'inventory' && operation.operation === 'delete' && !leadership(session)) {
      fail(403, 'Only organization leadership can remove inventory items.');
    }
    if (root === 'inventoryMovements' && (!isCreate || operation.operation !== 'set')) {
      fail(403, 'Inventory movement records are immutable.');
    }
    if (
      operation.operation !== 'delete' &&
      root === 'inventory' &&
      (!allowedFields(data, new Set([
        'sku', 'name', 'category', 'quantity', 'unit', 'minThreshold', 'location', 'condition',
        'notes', 'updatedBy', 'createdAt', 'updatedAt',
      ])) ||
        typeof data.name !== 'string' ||
        data.name.length > 160 ||
        typeof data.quantity !== 'number' ||
        !Number.isFinite(data.quantity) ||
        data.quantity < 0 ||
        data.quantity > 1_000_000_000 ||
        typeof data.minThreshold !== 'number' ||
        !Number.isFinite(data.minThreshold) ||
        data.minThreshold < 0 ||
        data.updatedBy !== session.uid ||
        !validString(data.sku, 40) ||
        !validString(data.category, 80) ||
        !validString(data.unit, 40) ||
        !validString(data.location, 160) ||
        !validString(data.notes, 600))
    ) {
      fail(400, 'The inventory item is invalid.');
    }
    if (
      root === 'inventoryMovements' &&
      (!allowedFields(data, new Set([
        'itemId', 'itemName', 'sku', 'type', 'quantityDelta', 'previousQuantity', 'newQuantity',
        'recipientOrSource', 'notes', 'recordedBy', 'recordedByName', 'createdAt',
      ])) ||
        data.recordedBy !== session.uid)
    ) {
      fail(400, 'The inventory movement is invalid.');
    }
    return;
  }
  if (root === 'notifications') {
    if (parts.length !== 2) fail(400, 'Invalid notification path.');
    const notificationPermission =
      data.category === 'membership'
        ? 'members'
        : data.category === 'voting'
        ? 'voting'
        : data.category === 'finance'
        ? 'finance'
        : data.category === 'inventory'
        ? 'inventory'
        : ['announcement', 'memorandum'].includes(String(data.category))
        ? 'announcements'
        : '';
    if (
      operation.operation === 'set' &&
      isCreate &&
      data.createdBy === session.uid &&
      notificationPermission &&
      hasPermission(session, notificationPermission) &&
      allowedFields(data, new Set([
        'title', 'message', 'category', 'targetRoles', 'targetUid', 'linkModule', 'createdBy', 'createdAt',
      ])) &&
      typeof data.title === 'string' &&
      data.title.length <= 160 &&
      typeof data.message === 'string' &&
      data.message.length <= 600 &&
      Array.isArray(data.targetRoles) &&
      data.targetRoles.length <= 6 &&
      data.targetRoles.every((role) => VALID_ROLES.has(String(role)) && role !== 'pending')
    ) {
      return;
    }
    if (leadership(session) && (operation.operation === 'update' || operation.operation === 'delete')) return;
    fail(403, 'You cannot change this notification.');
  }
  if (root === 'readNotifications') {
    if (parts.length >= 4 && parts[1] === session.uid && operation.operation !== 'delete') return;
    fail(403, 'You can only update your own notification receipt.');
  }
  if (root === 'activityLogs') {
    if (parts.length !== 2) fail(400, 'Invalid audit record path.');
    if (
      operation.operation === 'set' &&
      isCreate &&
      data.actorUid === session.uid &&
      approved(session) &&
      allowedFields(data, new Set([
        'actorUid', 'actorName', 'actorRole', 'action', 'module', 'targetId', 'summary', 'createdAt',
      ]))
    ) {
      return;
    }
    fail(403, 'Audit records are immutable.');
  }
  if (root === 'contactMessages' && leadership(session)) {
    if (parts.length !== 2) fail(400, 'Invalid contact message path.');
    if (
      operation.operation === 'update' &&
      allowedFields(data, new Set(['status'])) &&
      data.status === 'reviewed'
    ) {
      return;
    }
    fail(403, 'Contact messages cannot be deleted or otherwise changed.');
  }
  fail(403, 'You do not have permission to change this data.');
}

function sendError(response: Response, error: unknown): void {
  if (error instanceof ApiError) {
    response.status(error.status).json({ error: error.message });
    return;
  }
  console.error('Local data API request failed:', error);
  response.status(500).json({ error: 'The data service is temporarily unavailable.' });
}

function applyServerTimestamps(operation: WriteOperation, exists: boolean): void {
  if (operation.operation === 'delete' || !operation.data) return;
  const parts = operation.path.split('/');
  if ('updatedAt' in operation.data) {
    operation.data.updatedAt = { __op: 'serverTimestamp' };
  }
  if (
    !exists &&
    parts.length === 2 &&
    [
      'users',
      'announcements',
      'activities',
      'polls',
      'transactions',
      'inventory',
      'inventoryMovements',
      'notifications',
      'activityLogs',
      'contactMessages',
    ].includes(parts[0])
  ) {
    operation.data.createdAt = { __op: 'serverTimestamp' };
  }
}

function readConstraints(value: unknown): Constraint[] {
  if (!Array.isArray(value) || value.length > 12) fail(400, 'Invalid query constraints.');
  return value.map((item) => {
    const constraint = asRecord(item);
    if (constraint.kind === 'where') {
      if (
        typeof constraint.field !== 'string' ||
        !/^[A-Za-z][A-Za-z0-9_.]{0,100}$/.test(constraint.field) ||
        typeof constraint.operator !== 'string' ||
        !['==', '!=', '<', '<=', '>', '>=', 'array-contains', 'in', 'array-contains-any'].includes(constraint.operator)
      ) {
        fail(400, 'Invalid query filter.');
      }
      return {
        kind: 'where' as const,
        field: constraint.field,
        operator: constraint.operator,
        value: decodeValue(constraint.value),
      };
    }
    if (constraint.kind === 'orderBy') {
      if (
        typeof constraint.field !== 'string' ||
        !/^[A-Za-z][A-Za-z0-9_.]{0,100}$/.test(constraint.field) ||
        !['asc', 'desc'].includes(String(constraint.direction))
      ) {
        fail(400, 'Invalid sort order.');
      }
      return {
        kind: 'orderBy' as const,
        field: constraint.field,
        direction: constraint.direction as 'asc' | 'desc',
      };
    }
    if (constraint.kind === 'limit') {
      if (typeof constraint.value !== 'number' || !Number.isInteger(constraint.value) || constraint.value < 1) {
        fail(400, 'Invalid query limit.');
      }
      return { kind: 'limit' as const, value: Math.min(constraint.value, 500) };
    }
    fail(400, 'Invalid query constraint.');
  });
}

function getFieldValue(data: DocumentData, field: string): unknown {
  return field.split('.').reduce<unknown>((current, segment) => {
    if (!current || typeof current !== 'object' || Array.isArray(current)) return undefined;
    return (current as Record<string, unknown>)[segment];
  }, data);
}

function comparable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(comparable);
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (
      record.__type === 'timestamp' &&
      typeof record.seconds === 'number' &&
      typeof record.nanoseconds === 'number'
    ) {
      return record.seconds * 1000 + record.nanoseconds / 1_000_000;
    }
    if (record.__type === 'date' && typeof record.value === 'string') {
      return Date.parse(record.value);
    }
  }
  return value;
}

function equalValues(left: unknown, right: unknown): boolean {
  return JSON.stringify(comparable(left)) === JSON.stringify(comparable(right));
}

function compareValues(left: unknown, right: unknown): number {
  const a = comparable(left);
  const b = comparable(right);
  if (a === b) return 0;
  if (a === undefined || a === null) return -1;
  if (b === undefined || b === null) return 1;
  if (typeof a === 'number' && typeof b === 'number') return a < b ? -1 : 1;
  if (typeof a === 'string' && typeof b === 'string') return a.localeCompare(b);
  return JSON.stringify(a).localeCompare(JSON.stringify(b));
}

function matchesWhere(data: DocumentData, constraint: Extract<Constraint, { kind: 'where' }>): boolean {
  const actual = getFieldValue(data, constraint.field);
  const expected = constraint.value;
  switch (constraint.operator) {
    case '==':
      return equalValues(actual, expected);
    case '!=':
      return actual !== undefined && !equalValues(actual, expected);
    case '<':
      return actual !== undefined && compareValues(actual, expected) < 0;
    case '<=':
      return actual !== undefined && compareValues(actual, expected) <= 0;
    case '>':
      return actual !== undefined && compareValues(actual, expected) > 0;
    case '>=':
      return actual !== undefined && compareValues(actual, expected) >= 0;
    case 'array-contains':
      return Array.isArray(actual) && actual.some((value) => equalValues(value, expected));
    case 'in':
      return Array.isArray(expected) && expected.some((value) => equalValues(actual, value));
    case 'array-contains-any':
      return Array.isArray(actual) &&
        Array.isArray(expected) &&
        actual.some((value) => expected.some((candidate) => equalValues(value, candidate)));
    default:
      return false;
  }
}

function matchesConstraints(data: DocumentData, constraints: Constraint[]): boolean {
  return constraints
    .filter((constraint): constraint is Extract<Constraint, { kind: 'where' }> => constraint.kind === 'where')
    .every((constraint) => matchesWhere(data, constraint));
}

function applyOrdering(documents: StoredDocument[], constraints: Constraint[]): StoredDocument[] {
  const orders = constraints.filter(
    (constraint): constraint is Extract<Constraint, { kind: 'orderBy' }> =>
      constraint.kind === 'orderBy',
  );
  if (orders.length === 0) return documents;
  return documents.sort((left, right) => {
    for (const order of orders) {
      const compared = compareValues(
        getFieldValue(left.data, order.field),
        getFieldValue(right.data, order.field),
      );
      if (compared !== 0) return order.direction === 'desc' ? -compared : compared;
    }
    return left.id.localeCompare(right.id);
  });
}

export function registerDataApi(
  app: Express,
  db: AppDatabase,
  readSession: SessionReader,
): void {
  app.post('/api/data/get', async (request, response) => {
    try {
      const session = await readSession(request);
      const parts = validatePath(request.body?.path, true);
      const data = await db.getDocument(parts.join('/'));
      if (!canReadDocument(session, parts, data)) fail(403, 'You cannot read this data.');
      response.json({ exists: data !== undefined, ...(data ? { data: serializeValue(data) } : {}) });
    } catch (error) {
      sendError(response, error);
    }
  });

  app.post('/api/data/query', async (request, response) => {
    try {
      const session = await readSession(request);
      const parts = validatePath(request.body?.path, false);
      const constraints = readConstraints(request.body?.constraints);
      if (!canReadCollection(session, parts, constraints)) fail(403, 'You cannot list this data.');

      const effectiveConstraints = [...constraints];
      if (!canManageWebsite(session) && parts[0] === 'directory') {
        effectiveConstraints.push({
          kind: 'where',
          field: 'membershipStatus',
          operator: '==',
          value: 'active',
        });
      } else if (!canManageWebsite(session) && parts[0] === 'announcements') {
        if (!hasWhere(constraints, 'visibility', '==', 'public')) {
          effectiveConstraints.push({
            kind: 'where',
            field: 'visibility',
            operator: '==',
            value: 'public',
          });
        }
        if (!hasWhere(constraints, 'status', '==', 'published')) {
          effectiveConstraints.push({
            kind: 'where',
            field: 'status',
            operator: '==',
            value: 'published',
          });
        }
        effectiveConstraints.push({
          kind: 'where',
          field: 'publishedAt',
          operator: '<=',
          value: new Date().toISOString().slice(0, 10),
        });
      } else if (!canManageWebsite(session) && parts[0] === 'activities') {
        if (!hasWhere(constraints, 'visibility', '==', 'public')) {
          effectiveConstraints.push({
            kind: 'where',
            field: 'visibility',
            operator: '==',
            value: 'public',
          });
        }
      }
      const limitConstraint = constraints.find(
        (constraint): constraint is Extract<Constraint, { kind: 'limit' }> =>
          constraint.kind === 'limit',
      );
      const requestedLimit = limitConstraint?.value || 500;
      const documents = applyOrdering(
        (await db.listDocuments(parts.join('/')))
          .filter((document) => canReadDocument(session, [...parts, document.id], document.data))
          .filter((document) =>
            parts[0] !== 'users' ||
            principal(session) ||
            document.data.membershipStatus !== 'pending',
          )
          .filter((document) => matchesConstraints(document.data, effectiveConstraints)),
        effectiveConstraints,
      )
        .slice(0, requestedLimit)
        .map((document) => ({ id: document.id, data: serializeValue(document.data) }));
      response.json({ documents });
    } catch (error) {
      sendError(response, error);
    }
  });

  const commit = async (operationsInput: unknown, session: ApiSession | null): Promise<void> => {
    if (!Array.isArray(operationsInput) || operationsInput.length === 0 || operationsInput.length > 500) {
      fail(400, 'A batch must contain between 1 and 500 operations.');
    }
    const operations = operationsInput.map((item) => {
      const raw = asRecord(item);
      if (!['set', 'update', 'delete'].includes(String(raw.operation))) {
        fail(400, 'Invalid write operation.');
      }
      return {
        operation: raw.operation as WriteOperation['operation'],
        path: String(raw.path || ''),
        data: raw.data === undefined ? undefined : asRecord(raw.data),
        merge: raw.merge === true,
      };
    });

    const seenPaths = new Set<string>();
    const ballot = operations.find((operation) => operation.path.includes('/ballots/'));
    if (ballot) validateVoteBatch(session, operations);
    for (const operation of operations) {
      const parts = validatePath(operation.path, true);
      if (seenPaths.has(operation.path)) fail(400, 'A batch cannot write the same document more than once.');
      seenPaths.add(operation.path);
      if (operation.data) operation.data = decodeValue(operation.data) as Record<string, unknown>;
    }

    await db.withTransaction(async (tx) => {
      const snapshots = new Map<string, DocumentData | undefined>();
      for (const operation of operations) {
        snapshots.set(operation.path, await tx.getDocument(operation.path));
      }
      for (const operation of operations) {
        if (!ballot) {
          validateWrite(
            session,
            operation,
            validatePath(operation.path, true),
            snapshots.get(operation.path),
          );
        }
        applyServerTimestamps(operation, Boolean(snapshots.get(operation.path)));
      }

      for (const operation of operations) {
        if (!operation.path.startsWith('inventoryMovements/')) continue;
        const movement = asRecord(operation.data);
        const inventoryUpdate = operations.find(
          (candidate) =>
            candidate.path === `inventory/${String(movement.itemId)}` &&
            candidate.operation === 'update',
        );
        const currentItem = snapshots.get(`inventory/${String(movement.itemId)}`);
        const currentQuantity = currentItem?.quantity;
        const nextQuantity = inventoryUpdate?.data?.quantity;
        if (
          !inventoryUpdate ||
          !currentItem ||
          typeof currentQuantity !== 'number' ||
          typeof nextQuantity !== 'number' ||
          movement.previousQuantity !== currentQuantity ||
          movement.newQuantity !== nextQuantity ||
          nextQuantity < 0 ||
          nextQuantity > 1_000_000_000 ||
          movement.quantityDelta !== nextQuantity - currentQuantity ||
          movement.itemName !== currentItem.name ||
          movement.sku !== currentItem.sku ||
          (movement.type === 'incoming' && movement.quantityDelta <= 0) ||
          (movement.type === 'released' && movement.quantityDelta >= 0) ||
          !['incoming', 'released'].includes(String(movement.type))
        ) {
          fail(400, 'The inventory movement must match its atomic stock update.');
        }
      }

      if (ballot) {
        if (!session) fail(401, 'Sign in is required to vote.');
        const parts = validatePath(ballot.path, true);
        const poll = snapshots.get(`polls/${parts[1]}`);
        const priorBallot = snapshots.get(ballot.path);
        if (priorBallot) fail(409, 'You have already submitted a ballot for this poll.');
        const now = Date.now();
        const startsAt = typeof poll?.startAt === 'string' ? Date.parse(poll.startAt) : Number.NaN;
        const endsAt = typeof poll?.endAt === 'string' ? Date.parse(poll.endAt) : Number.NaN;
        if (
          !poll ||
          poll.status !== 'active' ||
          !Number.isFinite(startsAt) ||
          !Number.isFinite(endsAt) ||
          startsAt > now ||
          endsAt < now ||
          !Array.isArray(poll.eligibleRoles) ||
          !poll.eligibleRoles.includes(roleOf(session))) {
          fail(403, 'This poll is closed or your role is not eligible.');
        }
        const pollUpdate = operations.find((operation) => operation.path === `polls/${parts[1]}`);
        const tallyUpdate = operations.find((operation) => operation.path.includes('/tallies/'));
        const ballotData = asRecord(ballot.data);
        const optionId = ballotData.optionId;
        const tallyPath = `polls/${parts[1]}/tallies/${String(optionId)}`;
        const tally = snapshots.get(tallyPath);
        if (
          !pollUpdate ||
          !tallyUpdate ||
          !tally ||
          !Array.isArray(poll.options) ||
          !poll.options.some((option) => (option as Record<string, unknown>).id === optionId)
        ) {
          fail(400, 'The selected poll option is invalid.');
        }
        const selectedOption = poll.options.find(
          (option) => (option as Record<string, unknown>).id === optionId,
        ) as Record<string, unknown>;
        await tx.setDocument(ballot.path, {
          voterUid: session.uid,
          voterName: String(session.profile?.displayName || session.username).slice(0, 120),
          optionId,
          optionLabel: String(selectedOption.label || '').slice(0, 200),
          castAt: { __op: 'serverTimestamp' },
        });
        await tx.updateDocument(pollUpdate.path, {
          totalVotes: { __op: 'increment', amount: 1 },
          updatedAt: { __op: 'serverTimestamp' },
        });
        await tx.updateDocument(tallyUpdate.path, {
          count: { __op: 'increment', amount: 1 },
          updatedAt: { __op: 'serverTimestamp' },
        });
        return;
      }

      for (const operation of operations) {
        if (operation.operation === 'delete') await tx.deleteDocument(operation.path);
        else if (operation.operation === 'update') {
          await tx.updateDocument(operation.path, operation.data || {});
        } else {
          await tx.setDocument(operation.path, operation.data || {}, operation.merge === true);
        }
      }
    });
  };

  app.post('/api/data/write', async (request, response) => {
    try {
      const session = await readSession(request);
      await commit([request.body], session);
      response.json({ ok: true });
    } catch (error) {
      sendError(response, error);
    }
  });

  app.post('/api/data/batch', async (request, response) => {
    try {
      const session = await readSession(request);
      await commit(request.body?.operations, session);
      response.json({ ok: true });
    } catch (error) {
      sendError(response, error);
    }
  });
}
