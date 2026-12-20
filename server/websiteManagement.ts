import { randomUUID } from 'node:crypto';
import path from 'node:path';
import express, { type Express, type Request, type Response } from 'express';
import multer from 'multer';
import type {
  PublicWebsiteContent,
  WebsiteContent,
  WebsiteContentVersion,
  WebsiteManagementState,
} from '../src/types';
import type { AppDatabase } from './databaseTypes';
import type { MediaStore } from './mediaStore';
import { canManageWebsite, type ApiSession } from './dataApi';

const DRAFT_KEY = 'websiteDraft';
const PUBLISHED_KEY = 'websitePublished';
const HISTORY_KEY = 'websiteHistory';
const MAX_VERSIONS = 10;
const MAX_RECORDS = 500;
const MAX_MODEL_PACKAGE_BYTES = 25 * 1024 * 1024;
const MAX_MODEL_FILES = 8;

const SETTING_FIELDS = new Set([
  'organizationName',
  'institutionSubtitle',
  'heroGreeting',
  'tagline',
  'mission',
  'vision',
  'aboutSummary',
  'history',
  'coreValues',
  'showcaseDescription',
  'newsDescription',
  'heroImageUrl',
  'coverPhotoUrl',
  'logoUrl',
  'contactEmail',
  'contactPhone',
  'officeLocation',
  'officeHours',
  'academicTerm',
  'announcementCategories',
  'displayFont',
  'bodyFont',
  'themePreset',
  'accentColor',
  'cornerStyle',
  'typeScale',
  'enable3DShowcase',
  'threeDModelStyle',
  'threeDMetalFinish',
  'threeDModelUrl',
  'enableCard3DTilt',
  'showShowcaseSection',
  'showDirectorySection',
  'showAnnouncementsSection',
  'showStoriesSection',
  'showDocumentsSection',
  'showFinancialHighlightsSection',
]);

class WebsiteApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function fail(status: number, message: string): never {
  throw new WebsiteApiError(status, message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function boundedString(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.length <= maxLength;
}

function onlyFields(value: Record<string, unknown>, fields: string[]): boolean {
  const allowed = new Set(fields);
  return Object.keys(value).every((field) => allowed.has(field));
}

function validImageUrl(value: unknown): value is string {
  return boundedString(value, 1200) &&
    (value === '' ||
      (value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\')) ||
      /^https:\/\/[^\s]+$/i.test(value));
}

function validMediaId(value: unknown): value is string {
  return typeof value === 'string' &&
    /^[0-9a-f-]{36}\.(?:png|jpe?g|webp)$/.test(value);
}

function validModelId(value: unknown): value is string {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function isSafeModelAssetPath(value: string): boolean {
  return value.length > 0 &&
    value.length <= 240 &&
    !value.includes('\\') &&
    !path.posix.isAbsolute(value) &&
    path.posix.normalize(value) === value &&
    value.split('/').every((part) =>
      part !== '.' &&
      part !== '..' &&
      part.length <= 100 &&
      !/[<>:"|?*\u0000-\u001f]/.test(part) &&
      !/[. ]$/.test(part));
}

function safeModelAssetPath(value: unknown): string {
  if (typeof value !== 'string' || !isSafeModelAssetPath(value)) {
    fail(400, 'The 3D model package contains an unsafe file path.');
  }
  return value;
}

function validModelUrl(value: unknown): value is string {
  if (!boundedString(value, 1200)) return false;
  if (value === '') return true;
  const match = value.match(/^\/api\/(?:admin|public)\/website\/models\/([0-9a-f-]{36})\/(.+)$/i);
  if (!match || !validModelId(match[1])) return false;
  let assetPath: string;
  try {
    assetPath = match[2].split('/').map(decodeURIComponent).join('/');
  } catch {
    return false;
  }
  return isSafeModelAssetPath(assetPath) &&
    ['.glb', '.gltf'].includes(path.posix.extname(assetPath).toLowerCase());
}

function modelPackagePrefix(modelId: string): string {
  if (!validModelId(modelId)) fail(404, 'The requested 3D model was not found.');
  return `models/${modelId}`;
}

function modelAssetKey(modelId: string, assetPath: unknown): string {
  const safePath = safeModelAssetPath(assetPath);
  return `${modelPackagePrefix(modelId)}/${safePath}`;
}

function modelAssetUrl(prefix: 'admin' | 'public', modelId: string, assetPath: string): string {
  const encodedPath = assetPath.split('/').map(encodeURIComponent).join('/');
  return `/api/${prefix}/website/models/${modelId}/${encodedPath}`;
}

function mediaKey(mediaId: string): string {
  if (!validMediaId(mediaId)) fail(404, 'The requested image was not found.');
  return mediaId;
}

function isImageBuffer(type: string, buffer: Buffer): boolean {
  if (type === 'image/png') {
    return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  }
  if (type === 'image/jpeg') {
    return buffer.length >= 3 && buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255;
  }
  return type === 'image/webp' &&
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP';
}

function validateGltfUris(
  value: unknown,
  rootDirectory: string,
  availableAssets: Set<string>,
): boolean {
  if (Array.isArray(value)) {
    return value.every((item) => validateGltfUris(item, rootDirectory, availableAssets));
  }
  if (!isRecord(value)) return true;
  for (const [key, child] of Object.entries(value)) {
    if (key === 'uri') {
      if (typeof child !== 'string' || child.length > 1200) return false;
      if (/^data:[^,]+,/i.test(child)) continue;
      let decoded: string;
      try {
        decoded = decodeURIComponent(child);
      } catch {
        return false;
      }
      if (
        !decoded ||
        decoded.includes('\\') ||
        decoded.startsWith('/') ||
        /^[a-z][a-z0-9+.-]*:/i.test(decoded) ||
        /[?#]/.test(decoded)
      ) {
        return false;
      }
      const resolved = path.posix.normalize(path.posix.join(rootDirectory, decoded));
      if (resolved === '..' || resolved.startsWith('../') || !availableAssets.has(resolved)) {
        return false;
      }
    } else if (!validateGltfUris(child, rootDirectory, availableAssets)) {
      return false;
    }
  }
  return true;
}

function validateModelPackage(files: Express.Multer.File[]): string {
  if (files.length < 1 || files.length > MAX_MODEL_FILES) {
    fail(400, 'Upload one GLB model or a glTF folder with up to 8 files.');
  }
  const totalSize = files.reduce((total, file) => total + file.size, 0);
  if (totalSize > MAX_MODEL_PACKAGE_BYTES) {
    fail(413, 'The complete 3D model package must be 25 MB or smaller.');
  }

  const assetPaths = files.map((file) => safeModelAssetPath(file.originalname));
  const allowedExtensions = new Set(['.glb', '.gltf', '.bin', '.png', '.jpg', '.jpeg', '.webp']);
  if (assetPaths.some((assetPath) =>
    !allowedExtensions.has(path.posix.extname(assetPath).toLowerCase()))) {
    fail(400, 'The package may contain only glTF, binary, PNG, JPEG, or WebP files.');
  }
  const uniquePaths = new Set(assetPaths.map((assetPath) => assetPath.toLowerCase()));
  if (uniquePaths.size !== assetPaths.length) {
    fail(400, 'The 3D model package contains duplicate file paths.');
  }
  const availableAssets = new Set(assetPaths);
  const rootAssets = assetPaths.filter((assetPath) =>
    ['.glb', '.gltf'].includes(path.posix.extname(assetPath).toLowerCase()));
  if (rootAssets.length !== 1) {
    fail(400, 'The package must contain exactly one .glb or .gltf model file.');
  }

  const rootPath = rootAssets[0];
  const rootFile = files[assetPaths.indexOf(rootPath)];
  const extension = path.posix.extname(rootPath).toLowerCase();
  if (extension === '.glb') {
    if (
      files.length !== 1 ||
      rootFile.buffer.length < 12 ||
      rootFile.buffer.toString('ascii', 0, 4) !== 'glTF' ||
      rootFile.buffer.readUInt32LE(4) !== 2 ||
      rootFile.buffer.readUInt32LE(8) !== rootFile.buffer.length
    ) {
      fail(400, 'Upload a valid standalone glTF 2.0 binary (.glb) file.');
    }
    return rootPath;
  }

  let document: unknown;
  try {
    document = JSON.parse(rootFile.buffer.toString('utf8'));
  } catch {
    fail(400, 'The glTF model file is not valid JSON.');
  }
  if (
    !isRecord(document) ||
    !isRecord(document.asset) ||
    document.asset.version !== '2.0' ||
    !validateGltfUris(document, path.posix.dirname(rootPath), availableAssets)
  ) {
    fail(400, 'The glTF package must use version 2.0 and reference only included local assets.');
  }
  return rootPath;
}

function modelContentType(filename: string): string {
  switch (path.extname(filename).toLowerCase()) {
    case '.gltf': return 'model/gltf+json; charset=utf-8';
    case '.glb': return 'model/gltf-binary';
    case '.png': return 'image/png';
    case '.jpg':
    case '.jpeg': return 'image/jpeg';
    case '.webp': return 'image/webp';
    default: return 'application/octet-stream';
  }
}

function promoteImageUrl(value: string): string {
  return value.replace('/api/admin/website/media/', '/api/public/website/media/');
}

function promoteModelUrl(value: string): string {
  return value.replace('/api/admin/website/models/', '/api/public/website/models/');
}

function publishedContent(content: WebsiteContent): WebsiteContent {
  return {
    ...content,
    settings: {
      ...content.settings,
      heroImageUrl: promoteImageUrl(content.settings.heroImageUrl),
      coverPhotoUrl: promoteImageUrl(content.settings.coverPhotoUrl),
      logoUrl: promoteImageUrl(content.settings.logoUrl),
      threeDModelUrl: promoteModelUrl(content.settings.threeDModelUrl),
    },
    activities: content.activities.map((item) => ({
      ...item,
      imageUrl: promoteImageUrl(item.imageUrl),
    })),
    announcements: content.announcements.map((item) => ({
      ...item,
      imageUrl: promoteImageUrl(item.imageUrl || ''),
    })),
    directory: content.directory.map((item) => ({
      ...item,
      avatarUrl: promoteImageUrl(item.avatarUrl),
    })),
    stories: content.stories.map((item) => ({
      ...item,
      coverImageUrl: promoteImageUrl(item.coverImageUrl),
    })),
  };
}

function contentReferencesMedia(content: WebsiteContent, mediaId: string): boolean {
  const mediaUrl = `/api/public/website/media/${mediaId}`;
  return content.settings.heroImageUrl === mediaUrl ||
    content.settings.coverPhotoUrl === mediaUrl ||
  content.settings.logoUrl === mediaUrl ||
    content.activities.some((item) => item.visibility === 'public' && item.imageUrl === mediaUrl) ||
    content.announcements.some((item) =>
      item.visibility === 'public' && item.status === 'published' && item.imageUrl === mediaUrl) ||
    content.directory.some((item) =>
      item.membershipStatus === 'active' && item.avatarUrl === mediaUrl) ||
    content.stories.some((item) => item.status === 'published' && item.coverImageUrl === mediaUrl);
}

function contentReferencesModel(content: WebsiteContent, modelId: string): boolean {
  return typeof content.settings.threeDModelUrl === 'string' &&
    content.settings.threeDModelUrl.startsWith(`/api/public/website/models/${modelId}/`);
}

function requireWebsiteManager(session: ApiSession | null): asserts session is ApiSession {
  if (!session) fail(401, 'Sign in is required to manage the public website.');
  if (!canManageWebsite(session)) fail(403, 'Website administrator access is required.');
}

function validateRecordArray(
  value: unknown,
  name: string,
  validator: (item: Record<string, unknown>) => boolean,
): Record<string, unknown>[] {
  if (!Array.isArray(value) || value.length > MAX_RECORDS) {
    fail(400, `The ${name} list is invalid.`);
  }
  const ids = new Set<string>();
  return value.map((item) => {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      !/^[A-Za-z0-9._-]{1,150}$/.test(item.id) ||
      ids.has(item.id) ||
      !validator(item)
    ) {
      fail(400, `A ${name} record is invalid.`);
    }
    ids.add(item.id);
    return item;
  });
}

function validateWebsiteContent(value: unknown): WebsiteContent {
  if (!isRecord(value) || !isRecord(value.settings)) {
    fail(400, 'Website content is invalid.');
  }
  const settings: Record<string, unknown> = {
    threeDModelUrl: '',
    ...value.settings,
  };
  if (Object.keys(settings).some((key) => !SETTING_FIELDS.has(key))) {
    fail(400, 'Website settings contain unsupported fields.');
  }
  if (Array.from(SETTING_FIELDS).some((field) => !(field in settings))) {
    fail(400, 'Website settings are incomplete.');
  }
  const stringLimits: Record<string, number> = {
    organizationName: 120,
    institutionSubtitle: 200,
    heroGreeting: 120,
    tagline: 200,
    mission: 2000,
    vision: 2000,
    aboutSummary: 2500,
    history: 5000,
    coreValues: 2000,
    showcaseDescription: 500,
    newsDescription: 500,
    contactEmail: 160,
    contactPhone: 60,
    officeLocation: 240,
    officeHours: 120,
    academicTerm: 80,
    threeDModelUrl: 1200,
  };
  for (const [field, maxLength] of Object.entries(stringLimits)) {
    if (settings[field] !== undefined && !boundedString(settings[field], maxLength)) {
      fail(400, `Invalid website setting: ${field}.`);
    }
  }
  if (
    (settings.displayFont !== undefined &&
      !['Crimson Pro', 'Playfair Display', 'Cormorant Garamond', 'Fraunces', 'Bodoni Moda', 'Cinzel', 'Plus Jakarta Sans'].includes(String(settings.displayFont))) ||
    (settings.bodyFont !== undefined &&
      !['Atkinson Hyperlegible', 'Plus Jakarta Sans', 'DM Sans', 'Manrope', 'Public Sans', 'Source Serif 4', 'Lora'].includes(String(settings.bodyFont))) ||
    (settings.themePreset !== undefined &&
      !['emerald', 'alabaster', 'ivory', 'oxford', 'obsidian'].includes(String(settings.themePreset))) ||
    (settings.cornerStyle !== undefined &&
      !['sharp', 'refined', 'soft'].includes(String(settings.cornerStyle))) ||
    (settings.typeScale !== undefined &&
      !['compact', 'standard', 'editorial'].includes(String(settings.typeScale))) ||
    (settings.threeDModelStyle !== undefined &&
      !['gear_crest', 'torch_crest', 'astrolabe', 'monument'].includes(String(settings.threeDModelStyle))) ||
    (settings.threeDMetalFinish !== undefined &&
      !['antique_brass', 'brushed_gold', 'platinum', 'oxford_bronze'].includes(String(settings.threeDMetalFinish))) ||
    (settings.threeDModelUrl !== undefined && !validModelUrl(settings.threeDModelUrl)) ||
    (settings.heroImageUrl !== undefined && !validImageUrl(settings.heroImageUrl)) ||
    (settings.coverPhotoUrl !== undefined && !validImageUrl(settings.coverPhotoUrl)) ||
    (settings.logoUrl !== undefined && !validImageUrl(settings.logoUrl)) ||
    (settings.accentColor !== undefined &&
      (typeof settings.accentColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(settings.accentColor))) ||
    (settings.announcementCategories !== undefined &&
      (!Array.isArray(settings.announcementCategories) ||
        settings.announcementCategories.length > 12 ||
        settings.announcementCategories.some((category) => !boundedString(category, 80)))) ||
    [
      'enable3DShowcase',
      'enableCard3DTilt',
      'showShowcaseSection',
      'showDirectorySection',
      'showAnnouncementsSection',
      'showStoriesSection',
      'showDocumentsSection',
      'showFinancialHighlightsSection',
    ]
      .some((field) => settings[field] !== undefined && typeof settings[field] !== 'boolean')
  ) {
    fail(400, 'Website appearance or image settings are invalid.');
  }

  const activities = validateRecordArray(value.activities, 'showcase', (item) =>
    onlyFields(item, [
      'id', 'title', 'description', 'category', 'date', 'location', 'impactMetric', 'status',
      'visibility', 'imageUrl', 'leadOfficer', 'createdBy', 'createdAt', 'updatedAt',
      'featured', 'sortOrder',
    ]) &&
    boundedString(item.title, 200) &&
    boundedString(item.description, 3000) &&
    boundedString(item.category, 80) &&
    boundedString(item.date, 80) &&
    boundedString(item.location, 160) &&
    boundedString(item.impactMetric, 160) &&
    ['upcoming', 'completed'].includes(String(item.status)) &&
    ['public', 'internal'].includes(String(item.visibility)) &&
    validImageUrl(item.imageUrl) &&
    boundedString(item.leadOfficer, 120) &&
    boundedString(item.createdBy, 150) &&
    (item.sortOrder === undefined ||
      (Number.isInteger(item.sortOrder) && Number(item.sortOrder) >= 0 && Number(item.sortOrder) < MAX_RECORDS)));

  const announcements = validateRecordArray(value.announcements, 'announcement', (item) =>
    onlyFields(item, [
      'id', 'title', 'body', 'type', 'memoNumber', 'category', 'targetRoles', 'visibility',
      'status', 'publishedAt', 'imageUrl', 'featured', 'sortOrder', 'authorId', 'authorName',
      'authorRole', 'createdAt', 'updatedAt',
    ]) &&
    boundedString(item.title, 200) &&
    boundedString(item.body, 8000) &&
    ['announcement', 'memorandum'].includes(String(item.type)) &&
    boundedString(item.memoNumber, 60) &&
    boundedString(item.category, 80) &&
    Array.isArray(item.targetRoles) &&
    item.targetRoles.length > 0 &&
    item.targetRoles.length <= 6 &&
    item.targetRoles.every((role) =>
      ['principal', 'adviser', 'org_admin', 'officer', 'member'].includes(String(role))) &&
    ['public', 'internal'].includes(String(item.visibility)) &&
    ['published', 'archived', 'draft'].includes(String(item.status)) &&
    boundedString(item.publishedAt, 80) &&
    validImageUrl(item.imageUrl ?? '') &&
    (item.featured === undefined || typeof item.featured === 'boolean') &&
    (item.sortOrder === undefined ||
      (Number.isInteger(item.sortOrder) && Number(item.sortOrder) >= 0 && Number(item.sortOrder) < MAX_RECORDS)));

  const directory = validateRecordArray(value.directory, 'directory', (item) =>
    onlyFields(item, [
      'id', 'fullName', 'role', 'officerPosition', 'department', 'yearLevel', 'bio',
      'membershipStatus', 'joinedTerm', 'isFeaturedOfficer', 'avatarUrl', 'updatedAt', 'sortOrder',
    ]) &&
    boundedString(item.fullName, 120) &&
    ['principal', 'adviser', 'org_admin', 'officer', 'member'].includes(String(item.role)) &&
    boundedString(item.officerPosition, 100) &&
    boundedString(item.department, 120) &&
    boundedString(item.yearLevel, 60) &&
    boundedString(item.bio, 600) &&
    ['active', 'inactive'].includes(String(item.membershipStatus)) &&
    boundedString(item.joinedTerm, 60) &&
    typeof item.isFeaturedOfficer === 'boolean' &&
    validImageUrl(item.avatarUrl) &&
    (item.sortOrder === undefined ||
      (Number.isInteger(item.sortOrder) && Number(item.sortOrder) >= 0 && Number(item.sortOrder) < MAX_RECORDS)));

  const stories = validateRecordArray(value.stories, 'story', (item) =>
    onlyFields(item, [
      'id', 'title', 'summary', 'body', 'category', 'coverImageUrl', 'publishedAt', 'status',
      'featured', 'sortOrder',
    ]) &&
    boundedString(item.title, 200) &&
    boundedString(item.summary, 500) &&
    boundedString(item.body, 10000) &&
    boundedString(item.category, 80) &&
    validImageUrl(item.coverImageUrl) &&
    boundedString(item.publishedAt, 80) &&
    ['draft', 'published'].includes(String(item.status)) &&
    typeof item.featured === 'boolean' &&
    (item.sortOrder === undefined ||
      (Number.isInteger(item.sortOrder) && Number(item.sortOrder) >= 0 && Number(item.sortOrder) < MAX_RECORDS)));

  const documents = validateRecordArray(value.documents, 'document', (item) =>
    onlyFields(item, ['id', 'title', 'description', 'category', 'url', 'visibility']) &&
    boundedString(item.title, 200) &&
    boundedString(item.description, 1000) &&
    boundedString(item.category, 80) &&
    boundedString(item.url, 1200) &&
    (item.url === '' ||
      (item.url.startsWith('/') && !item.url.startsWith('//') && !item.url.startsWith('/\\')) ||
      /^https:\/\/[^\s]+$/i.test(item.url)) &&
    ['public', 'hidden'].includes(String(item.visibility)));

  const financialHighlights = validateRecordArray(
    value.financialHighlights,
    'financial highlight',
    (item) =>
      onlyFields(item, ['id', 'title', 'description', 'amount', 'period', 'visible']) &&
      boundedString(item.title, 200) &&
      boundedString(item.description, 1000) &&
      typeof item.amount === 'number' &&
      Number.isFinite(item.amount) &&
      item.amount >= 0 &&
      boundedString(item.period, 80) &&
      typeof item.visible === 'boolean',
  );

  if (!Array.isArray(value.navigation) || value.navigation.length > 20) {
    fail(400, 'Website navigation is invalid.');
  }
  const navigation = validateRecordArray(value.navigation, 'navigation', (item) =>
    onlyFields(item, ['id', 'label', 'href', 'visible']) &&
    boundedString(item.label, 60) &&
    boundedString(item.href, 300) &&
    (/^#[a-z0-9_-]+$/i.test(String(item.href)) || /^https?:\/\/[^\s]+$/i.test(String(item.href))) &&
    typeof item.visible === 'boolean');
  if (!boundedString(value.footerText, 500)) fail(400, 'Website footer text is invalid.');

  return {
    settings: settings as WebsiteContent['settings'],
    activities: activities as unknown as WebsiteContent['activities'],
    announcements: announcements as unknown as WebsiteContent['announcements'],
    directory: directory as unknown as WebsiteContent['directory'],
    stories: stories as unknown as WebsiteContent['stories'],
    documents: documents as unknown as WebsiteContent['documents'],
    financialHighlights: financialHighlights as unknown as WebsiteContent['financialHighlights'],
    navigation: navigation as unknown as WebsiteContent['navigation'],
    footerText: value.footerText,
  };
}

async function readVersion(db: AppDatabase): Promise<WebsiteContentVersion | null> {
  const published = await db.getConfig(PUBLISHED_KEY);
  if (!published || !isRecord(published.content) || typeof published.id !== 'string') return null;
  return {
    id: published.id,
    publishedAt: typeof published.publishedAt === 'string' ? published.publishedAt : '',
    publishedBy: typeof published.publishedBy === 'string' ? published.publishedBy : '',
    content: published.content as unknown as WebsiteContent,
  };
}

async function readState(db: AppDatabase): Promise<WebsiteManagementState> {
  const draft = await db.getConfig(DRAFT_KEY);
  const history = await db.getConfig(HISTORY_KEY);
  return {
    draft: draft && isRecord(draft.content)
      ? draft.content as unknown as WebsiteContent
      : null,
    published: await readVersion(db),
    history: Array.isArray(history?.versions)
      ? history.versions
          .filter((version): version is Record<string, unknown> =>
            isRecord(version) &&
            typeof version.id === 'string' &&
            typeof version.publishedAt === 'string' &&
            typeof version.publishedBy === 'string')
          .map(({ id, publishedAt, publishedBy }) => ({
            id: id as string,
            publishedAt: publishedAt as string,
            publishedBy: publishedBy as string,
          }))
      : [],
  };
}

async function currentContent(db: AppDatabase, content: WebsiteContent, session: ApiSession): Promise<void> {
  await syncCollection(db, 'activities', content.activities, session);
  await syncCollection(db, 'announcements', content.announcements, session);
  await syncCollection(db, 'directory', content.directory, session);
  await syncCollection(
    db,
    'websiteStories',
    content.stories.map((story) => ({
      ...story,
      visibility: story.status === 'published' ? 'public' : 'hidden',
    })),
    session,
  );
  await syncCollection(db, 'publicDocuments', content.documents, session);
  await syncCollection(db, 'financialHighlights', content.financialHighlights, session);
  const oldSettings = (await db.getDocument('settings/organization')) || {};
  await db.setDocument(
    'settings/organization',
    {
      ...oldSettings,
      ...content.settings,
      updatedAt: { __op: 'serverTimestamp' },
      updatedBy: session.uid,
    },
  );
}

async function syncCollection<T extends { id: string }>(
  db: AppDatabase,
  collection: string,
  records: T[],
  session: ApiSession,
): Promise<void> {
  const keep = new Set(records.map((record) => record.id));
  for (const existing of await db.listDocuments(collection)) {
    if (!keep.has(existing.id)) await db.deleteDocument(`${collection}/${existing.id}`);
  }
  for (const record of records) {
    const data = { ...record } as Record<string, unknown>;
    delete data.id;
    const existing = await db.getDocument(`${collection}/${record.id}`);
    if (collection === 'activities') {
      data.createdBy = existing?.createdBy || session.uid;
      data.createdAt = existing?.createdAt || { __op: 'serverTimestamp' };
    } else if (collection === 'announcements') {
      data.authorId = existing?.authorId || session.uid;
      data.authorName = existing?.authorName ||
        String(session.profile?.displayName || session.username).slice(0, 120);
      data.authorRole = existing?.authorRole || String(session.profile?.role || '');
      data.createdAt = existing?.createdAt || { __op: 'serverTimestamp' };
    } else if ('updatedAt' in data) {
      data.updatedAt = { __op: 'serverTimestamp' };
    }
    await db.setDocument(`${collection}/${record.id}`, data);
  }
}

async function recordAudit(
  db: AppDatabase,
  session: ApiSession,
  action: string,
  summary: string,
): Promise<void> {
  const profile = session.profile || {};
  await db.setDocument(`activityLogs/${randomUUID()}`, {
    actorUid: session.uid,
    actorName: String(profile.displayName || session.username).slice(0, 120),
    actorRole: String(profile.role || '').slice(0, 40),
    action,
    module: 'website',
    targetId: 'public-site',
    summary: summary.slice(0, 500),
    createdAt: { __op: 'serverTimestamp' },
  });
}

function publicContent(version: WebsiteContentVersion | null): PublicWebsiteContent | null {
  if (!version) return null;
  const content = version.content;
  const today = new Date().toISOString().slice(0, 10);
  return {
    stories: content.stories.filter((story) =>
      story.status === 'published' && /^\d{4}-\d{2}-\d{2}$/.test(story.publishedAt.slice(0, 10)) &&
      story.publishedAt.slice(0, 10) <= today),
    documents: content.documents.filter((document) => document.visibility === 'public'),
    financialHighlights: content.financialHighlights.filter((highlight) => highlight.visible),
    navigation: content.navigation.filter((item) => item.visible),
    footerText: content.footerText,
  };
}

function sendError(response: Response, error: unknown): void {
  if (error instanceof WebsiteApiError) {
    response.status(error.status).json({ error: error.message });
    return;
  }
  console.error('Website management request failed:', error);
  response.status(500).json({ error: 'The website management service is unavailable.' });
}

type SessionReader = (request: Request) => Promise<ApiSession | null>;

export function registerWebsiteManagement(
  app: Express,
  db: AppDatabase,
  readSession: SessionReader,
  mediaStore: MediaStore,
): void {
  const parseModelAssets = multer({
    storage: multer.memoryStorage(),
    preservePath: true,
    limits: { fileSize: MAX_MODEL_PACKAGE_BYTES, files: MAX_MODEL_FILES },
  }).array('assets', MAX_MODEL_FILES);

  app.post('/api/admin/website/models', async (request, response) => {
    let uploadPrefix: string | null = null;
    try {
      const session = await readSession(request);
      requireWebsiteManager(session);
      await new Promise<void>((resolve, reject) => {
        parseModelAssets(request, response, (error) => error ? reject(error) : resolve());
      });
      const files = Array.isArray(request.files) ? request.files : [];
      const rootAsset = validateModelPackage(files);
      const modelId = randomUUID();
      uploadPrefix = modelPackagePrefix(modelId);
      for (const file of files) {
        const key = modelAssetKey(modelId, file.originalname);
        await mediaStore.put(key, file.buffer, modelContentType(file.originalname));
      }
      await db.withTransaction(async (tx) => {
        await recordAudit(
          tx,
          session,
          'UPLOAD_WEBSITE_MODEL',
          `Uploaded unpublished 3D website model ${modelId}.`,
        );
      });
      response.status(201).json({
        modelId,
        url: modelAssetUrl('admin', modelId, rootAsset),
      });
    } catch (error) {
      if (uploadPrefix) {
        try {
          await mediaStore.deletePrefix(uploadPrefix);
        } catch {
          // Best-effort cleanup of partially uploaded model files.
        }
      }
      if (error instanceof multer.MulterError) {
        const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
        response.status(status).json({
          error: error.code === 'LIMIT_FILE_SIZE'
            ? 'Each model file must be 25 MB or smaller.'
            : 'Upload one GLB model or a glTF folder with up to 8 files.',
        });
        return;
      }
      sendError(response, error);
    }
  });

  app.get('/api/admin/website/models/:modelId/:assetPath(*)', async (request, response) => {
    try {
      requireWebsiteManager(await readSession(request));
      const key = modelAssetKey(request.params.modelId, request.params.assetPath);
      const data = await mediaStore.get(key);
      if (!data) fail(404, 'The requested 3D model file was not found.');
      response.setHeader('Content-Type', modelContentType(key));
      response.setHeader('Cache-Control', 'private, no-store');
      response.setHeader('X-Content-Type-Options', 'nosniff');
      response.send(data);
    } catch (error) {
      sendError(response, error);
    }
  });

  app.get('/api/public/website/models/:modelId/:assetPath(*)', async (request, response) => {
    try {
      const published = await readVersion(db);
      if (!published || !contentReferencesModel(published.content, request.params.modelId)) {
        fail(404, 'The requested 3D model file was not found.');
      }
      const key = modelAssetKey(request.params.modelId, request.params.assetPath);
      const data = await mediaStore.get(key);
      if (!data) fail(404, 'The requested 3D model file was not found.');
      response.setHeader('Content-Type', modelContentType(key));
      response.setHeader('Cache-Control', 'public, max-age=3600');
      response.setHeader('X-Content-Type-Options', 'nosniff');
      response.send(data);
    } catch (error) {
      sendError(response, error);
    }
  });

  app.post(
    '/api/admin/website/media',
    express.raw({ type: ['image/png', 'image/jpeg', 'image/webp'], limit: '3mb' }),
    async (request, response) => {
      try {
        const session = await readSession(request);
        requireWebsiteManager(session);
        const type = request.get('content-type')?.split(';')[0].trim();
        const extension = type === 'image/jpeg' ? 'jpg' : type === 'image/png' ? 'png' : 'webp';
        const body = request.body;
        if (
          !Buffer.isBuffer(body) ||
          !type ||
          !isImageBuffer(type, body)
        ) {
          fail(400, 'Upload a valid PNG, JPEG, or WebP image.');
        }
        const mediaId = `${randomUUID()}.${extension}`;
        const key = mediaKey(mediaId);
        await mediaStore.put(key, body, type);
        try {
          await db.withTransaction(async (tx) => {
            await recordAudit(
              tx,
              session,
              'UPLOAD_WEBSITE_IMAGE',
              `Uploaded unpublished website image ${mediaId}.`,
            );
          });
        } catch (error) {
          try {
            await mediaStore.delete(key);
          } catch {
            // Best-effort cleanup if the audit log write fails.
          }
          throw error;
        }
        response.status(201).json({
          mediaId,
          url: `/api/admin/website/media/${mediaId}`,
        });
      } catch (error) {
        sendError(response, error);
      }
    },
  );

  app.get('/api/admin/website/media/:mediaId', async (request, response) => {
    try {
      requireWebsiteManager(await readSession(request));
      const key = mediaKey(request.params.mediaId);
      const data = await mediaStore.get(key);
      if (!data) fail(404, 'The requested image was not found.');
      const type = path.posix.extname(key) === '.png'
        ? 'image/png'
        : path.posix.extname(key) === '.webp'
        ? 'image/webp'
        : 'image/jpeg';
      response.setHeader('Content-Type', type);
      response.setHeader('Cache-Control', 'private, no-store');
      response.setHeader('X-Content-Type-Options', 'nosniff');
      response.send(data);
    } catch (error) {
      sendError(response, error);
    }
  });

  app.get('/api/public/website/media/:mediaId', async (request, response) => {
    try {
      const published = await readVersion(db);
      if (!published || !contentReferencesMedia(published.content, request.params.mediaId)) {
        fail(404, 'The requested image was not found.');
      }
      const key = mediaKey(request.params.mediaId);
      const data = await mediaStore.get(key);
      if (!data) fail(404, 'The requested image was not found.');
      const type = path.posix.extname(key) === '.png'
        ? 'image/png'
        : path.posix.extname(key) === '.webp'
        ? 'image/webp'
        : 'image/jpeg';
      response.setHeader('Content-Type', type);
      response.setHeader('Cache-Control', 'public, max-age=3600');
      response.setHeader('X-Content-Type-Options', 'nosniff');
      response.send(data);
    } catch (error) {
      sendError(response, error);
    }
  });

  app.get('/api/public/website', async (_request, response) => {
    try {
      response.json({ content: publicContent(await readVersion(db)) });
    } catch (error) {
      sendError(response, error);
    }
  });

  app.get('/api/admin/website', async (request, response) => {
    try {
      requireWebsiteManager(await readSession(request));
      response.json(await readState(db));
    } catch (error) {
      sendError(response, error);
    }
  });

  app.post('/api/admin/website/draft', async (request, response) => {
    try {
      const session = await readSession(request);
      requireWebsiteManager(session);
      const content = validateWebsiteContent(request.body?.content);
      await db.withTransaction(async (tx) => {
        await tx.saveConfig(DRAFT_KEY, { content, updatedAt: Date.now() });
        await recordAudit(tx, session, 'SAVE_WEBSITE_DRAFT', 'Saved an unpublished website draft.');
      });
      response.json({ ok: true });
    } catch (error) {
      sendError(response, error);
    }
  });

  app.post('/api/admin/website/publish', async (request, response) => {
    try {
      const session = await readSession(request);
      requireWebsiteManager(session);
      const storedDraft = await db.getConfig(DRAFT_KEY);
      if (!storedDraft || !isRecord(storedDraft.content)) {
        fail(409, 'Save a website draft before publishing.');
      }
      const content = publishedContent(validateWebsiteContent(storedDraft.content));
      const previous = await readVersion(db);
      const publishedAt = new Date().toISOString();
      const publishedBy = String(session.profile?.displayName || session.username);
      const nextVersion: WebsiteContentVersion = {
        id: randomUUID(),
        publishedAt,
        publishedBy,
        content,
      };
      await db.withTransaction(async (tx) => {
        await currentContent(tx, content, session);
        const history = await tx.getConfig(HISTORY_KEY);
        const priorVersions = Array.isArray(history?.versions)
          ? history.versions.filter(isRecord)
          : [];
        if (previous) {
          priorVersions.unshift({
            id: previous.id,
            publishedAt: previous.publishedAt,
            publishedBy: previous.publishedBy,
            content: previous.content,
          });
        }
        await tx.saveConfig(HISTORY_KEY, {
          versions: priorVersions.slice(0, MAX_VERSIONS),
        });
        await tx.saveConfig(PUBLISHED_KEY, nextVersion);
        await recordAudit(
          tx,
          session,
          'PUBLISH_WEBSITE',
          `Published website version ${nextVersion.id}.`,
        );
      });
      response.json({ ok: true, version: nextVersion.id });
    } catch (error) {
      sendError(response, error);
    }
  });

  app.post('/api/admin/website/restore', async (request, response) => {
    try {
      const session = await readSession(request);
      requireWebsiteManager(session);
      const versionId = request.body?.versionId;
      if (typeof versionId !== 'string') fail(400, 'Choose a website version to restore.');
      const history = await db.getConfig(HISTORY_KEY);
      const version = Array.isArray(history?.versions)
        ? history.versions.find((item) => isRecord(item) && item.id === versionId)
        : undefined;
      if (!isRecord(version) || !isRecord(version.content)) {
        fail(404, 'That website version is no longer available.');
      }
      const content = validateWebsiteContent(version.content);
      await db.withTransaction(async (tx) => {
        await tx.saveConfig(DRAFT_KEY, { content, updatedAt: Date.now() });
        await recordAudit(
          tx,
          session,
          'RESTORE_WEBSITE_DRAFT',
          `Restored website version ${versionId} to the unpublished draft.`,
        );
      });
      response.json({ ok: true });
    } catch (error) {
      sendError(response, error);
    }
  });
}
