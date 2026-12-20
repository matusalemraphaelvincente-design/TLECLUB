import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { createServer as createHttpServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { createServer as createViteServer } from 'vite';
import { isDuplicateKeyError, type AppDatabase } from './server/databaseTypes';
import { LocalDatabase } from './server/localDatabase';
import { LocalMediaStore, PostgresMediaStore, SupabaseMediaStore, type MediaStore } from './server/mediaStore';
import { PostgresDatabase } from './server/postgresDatabase';
import { registerDataApi, type ApiSession } from './server/dataApi';
import { registerWebsiteManagement } from './server/websiteManagement';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(ROOT, '.env.local') });
dotenv.config({ path: path.join(ROOT, '.env') });
const databaseUrl = process.env.DATABASE_URL?.trim();
const supabaseUrl = process.env.SUPABASE_URL?.trim();
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
const supabaseBucket = process.env.SUPABASE_STORAGE_BUCKET?.trim() || 'luminaries-media';
const databaseFilename = process.env.DATABASE_PATH
  ? path.resolve(ROOT, process.env.DATABASE_PATH)
  : path.join(
      process.env.LOCALAPPDATA || path.join(ROOT, 'data'),
      'The Luminaries',
      'luminaries.sqlite',
    );
let db: AppDatabase;
let mediaStore: MediaStore;
if (databaseUrl) {
  const postgresDb = new PostgresDatabase(databaseUrl);
  db = postgresDb;
  mediaStore =
    supabaseUrl && supabaseServiceRoleKey
      ? new SupabaseMediaStore(supabaseUrl, supabaseServiceRoleKey, supabaseBucket)
      : new PostgresMediaStore(postgresDb.getPool());
} else {
  db = new LocalDatabase(databaseFilename);
  mediaStore = new LocalMediaStore(path.join(path.dirname(databaseFilename), 'website-media'));
}
const ADMIN_UID = 'luminaries-admin';
const ADMIN_CONFIG_KEY = 'usernameAdmin';
const SESSION_COOKIE = 'luminaries_session';
const SESSION_LIFETIME_MS = 12 * 60 * 60 * 1000;
const PASSWORD_MIN_LENGTH = 10;

class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function normalizeUsername(value: unknown): string {
  if (typeof value !== 'string') {
    throw new HttpError(400, 'Enter a username using 3–32 letters, numbers, dots, underscores, or hyphens.');
  }
  const username = value.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(username)) {
    throw new HttpError(400, 'Enter a username using 3–32 letters, numbers, dots, underscores, or hyphens.');
  }
  return username;
}

function validatePassword(value: unknown, minLength = PASSWORD_MIN_LENGTH): string {
  if (
    typeof value !== 'string' ||
    value.length < minLength ||
    value.length > 128 ||
    Buffer.byteLength(value, 'utf8') > 1024
  ) {
    throw new HttpError(400, `Password must be between ${minLength} and 128 characters.`);
  }
  return value;
}

function derivePassword(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, (error, key) => {
      if (error) reject(error);
      else resolve(key as Buffer);
    });
  });
}

function hashesMatch(candidate: Buffer, saved: unknown): boolean {
  if (typeof saved !== 'string') return false;
  const savedHash = Buffer.from(saved, 'base64');
  return candidate.length === savedHash.length && timingSafeEqual(candidate, savedHash);
}

function makeProfile(username: string, authVersion: number, createdAt: unknown) {
  return {
    uid: ADMIN_UID,
    username,
    authVersion,
    displayName: 'School Administrator',
    role: 'principal',
    membershipStatus: 'active',
    officerPosition: 'School Administrator / Principal',
    officerPermissions: ['announcements', 'members', 'voting', 'finance', 'inventory', 'settings'],
    department: 'Office of the Principal',
    yearLevel: 'Administration',
    phone: '',
    bio: 'Chief Academic and Organizational Authority for THE LUMINARIES.',
    createdAt,
    updatedAt: { __op: 'serverTimestamp' },
  };
}

function safeError(res: Response, error: unknown) {
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  console.error('Username authentication request failed:', error);
  res.status(500).json({ error: 'Authentication service is temporarily unavailable.' });
}

function tokenDigest(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function getCookie(req: Request, name: string): string | null {
  const cookieHeader = req.get('cookie');
  if (!cookieHeader) return null;
  for (const item of cookieHeader.split(';')) {
    const separator = item.indexOf('=');
    if (separator < 0 || item.slice(0, separator).trim() !== name) continue;
    return item.slice(separator + 1).trim();
  }
  return null;
}

function setSessionCookie(res: Response, token: string): void {
  const secure =
    process.env.NODE_ENV === 'production' || process.argv.includes('--production')
      ? '; Secure'
      : '';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_LIFETIME_MS / 1000}${secure}`,
  );
}

function clearSessionCookie(res: Response): void {
  const secure =
    process.env.NODE_ENV === 'production' || process.argv.includes('--production')
      ? '; Secure'
      : '';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`,
  );
}

async function createSession(uid: string, username: string, authVersion: number): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db.createSession({
    tokenHash: tokenDigest(token),
    uid,
    username,
    authVersion,
    expiresAt: Date.now() + SESSION_LIFETIME_MS,
  });
  return token;
}

async function readSession(req: Request): Promise<ApiSession | null> {
  const token = getCookie(req, SESSION_COOKIE);
  if (!token || !/^[A-Za-z0-9_-]{40,60}$/.test(token)) return null;

  const tokenHash = tokenDigest(token);
  const storedSession = await db.getSession(tokenHash);
  if (!storedSession) return null;
  if (
    typeof storedSession.uid !== 'string' ||
    typeof storedSession.username !== 'string' ||
    typeof storedSession.authVersion !== 'number' ||
    !Number.isFinite(storedSession.expiresAt) ||
    storedSession.expiresAt <= Date.now()
  ) {
    await db.deleteSession(tokenHash);
    return null;
  }

  const credential = await db.getCredential(storedSession.username);
  if (
    !credential ||
    credential.uid !== storedSession.uid ||
    credential?.status !== 'active' ||
    credential?.authVersion !== storedSession.authVersion
  ) {
    await db.deleteSession(tokenHash);
    return null;
  }

  const profile = (await db.getDocument(`users/${storedSession.uid}`)) || null;
  if (profile && profile.authVersion !== storedSession.authVersion) {
    await db.deleteSession(tokenHash);
    return null;
  }

  const adminConfig = await db.getConfig(ADMIN_CONFIG_KEY);
  const isAdmin = Boolean(
    credential.isAdmin === true &&
      storedSession.uid === adminConfig?.adminUid &&
      storedSession.username === adminConfig?.username &&
      storedSession.authVersion === adminConfig?.authVersion &&
      profile?.role === 'principal' &&
      profile?.membershipStatus === 'active',
  );
  if (profile?.role === 'principal' && !isAdmin) {
    await db.deleteSession(tokenHash);
    return null;
  }
  if (credential.isAdmin === true && !isAdmin) {
    await db.deleteSession(tokenHash);
    return null;
  }

  return {
    uid: storedSession.uid,
    username: storedSession.username,
    authVersion: storedSession.authVersion,
    isAdmin,
    profile,
  };
}

async function requireSession(req: Request): Promise<ApiSession> {
  const session = await readSession(req);
  if (!session) throw new HttpError(401, 'Please sign in to continue.');
  return session;
}

async function bootstrapAdmin(adminUsername: string, adminPassword: string) {
  const previousConfig = await db.getConfig(ADMIN_CONFIG_KEY);
  const previousUsername =
    typeof previousConfig?.username === 'string' ? previousConfig.username : '';
  const previousAuthVersion =
    typeof previousConfig?.authVersion === 'number' ? previousConfig.authVersion : 0;
  const previousCredentials = previousUsername ? await db.getCredential(previousUsername) : undefined;
  const currentCredentials = await db.getCredential(adminUsername);
  if (currentCredentials && currentCredentials.uid !== ADMIN_UID) {
    throw new Error('ADMIN_USERNAME is already assigned to a member account.');
  }

  const salt =
    currentCredentials && typeof currentCredentials.passwordSalt === 'string'
      ? Buffer.from(currentCredentials.passwordSalt, 'base64')
      : randomBytes(16);
  const passwordHash = await derivePassword(adminPassword, salt);
  const passwordUnchanged =
    currentCredentials !== undefined &&
    hashesMatch(passwordHash, currentCredentials.passwordHash);
  const authVersion =
    previousConfig?.adminUid === ADMIN_UID && previousUsername === adminUsername
      ? previousAuthVersion + (passwordUnchanged ? 0 : 1)
      : previousAuthVersion + 1;

  const existingProfile = await db.getDocument(`users/${ADMIN_UID}`);
  const createdAt = existingProfile?.createdAt || { __op: 'serverTimestamp' };
  await db.withTransaction(async (tx) => {
    if (previousUsername && previousUsername !== adminUsername && previousCredentials?.isAdmin) {
      await tx.deleteCredential(previousUsername);
    }
    await tx.saveCredential({
      username: adminUsername,
      uid: ADMIN_UID,
      passwordSalt: salt.toString('base64'),
      passwordHash: passwordHash.toString('base64'),
      authVersion,
      isAdmin: true,
      status: 'active',
    });
    await tx.saveConfig(ADMIN_CONFIG_KEY, {
      adminUid: ADMIN_UID,
      username: adminUsername,
      authVersion,
      updatedAt: Date.now(),
    });
    await tx.setDocument(`users/${ADMIN_UID}`, makeProfile(adminUsername, authVersion, createdAt));
  });
}

async function start() {
  const adminUsername = normalizeUsername(process.env.ADMIN_USERNAME);
  const adminPassword = validatePassword(process.env.ADMIN_PASSWORD, 12);
  await db.init();
  await mediaStore.init();
  await bootstrapAdmin(adminUsername, adminPassword);

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '256kb' }));
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      next();
      return;
    }
    const origin = req.get('origin');
    const expectedOrigin = `${req.protocol}://${req.get('host')}`;
    if (!origin || origin !== expectedOrigin) {
      res.status(403).json({ error: 'This request did not come from the application website.' });
      return;
    }
    next();
  });

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 12,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many attempts. Wait a little and try again.' },
  });
  const dataLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 240,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many data requests. Wait a moment and try again.' },
  });
  app.use('/api/data', dataLimiter);
  app.use('/api/admin/website', dataLimiter);
  app.use('/api/public/website', dataLimiter);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/auth/session', async (req, res) => {
    try {
      const session = await readSession(req);
      if (!session) {
        res.json({ user: null, profile: null });
        return;
      }
      res.json({
        user: {
          uid: session.uid,
          username: session.username,
          displayName: session.profile?.displayName || session.username,
          authVersion: session.authVersion,
        },
        profile: session.profile,
      });
    } catch (error) {
      safeError(res, error);
    }
  });

  app.post('/api/auth/logout', async (req, res) => {
    try {
      const token = getCookie(req, SESSION_COOKIE);
      if (token && /^[A-Za-z0-9_-]{40,60}$/.test(token)) {
        await db.deleteSession(tokenDigest(token));
      }
      clearSessionCookie(res);
      res.json({ ok: true });
    } catch (error) {
      safeError(res, error);
    }
  });

  app.post('/api/auth/register', authLimiter, async (req, res) => {
    try {
      const username = normalizeUsername(req.body?.username);
      const password = validatePassword(req.body?.password);
      if (username === adminUsername) throw new HttpError(409, 'That username is unavailable.');

      const settings = await db.getDocument('settings/organization');
      if (settings?.allowPublicRegistration === false) {
        throw new HttpError(403, 'Public registration is currently closed.');
      }

      const salt = randomBytes(16);
      const passwordHash = await derivePassword(password, salt);
      const uid = randomUUID();
      try {
        await db.createCredential({
          username,
          uid,
          passwordSalt: salt.toString('base64'),
          passwordHash: passwordHash.toString('base64'),
          authVersion: 0,
          isAdmin: false,
          status: 'active',
        });
      } catch (error) {
        if (isDuplicateKeyError(error, 'UNIQUE constraint failed: auth_credentials.username')) {
          throw new HttpError(409, 'That username is unavailable.');
        }
        throw error;
      }
      try {
        const token = await createSession(uid, username, 0);
        setSessionCookie(res, token);
        res.status(201).json({ ok: true });
      } catch (error) {
        await db.deleteCredential(username);
        throw error;
      }
    } catch (error) {
      safeError(res, error);
    }
  });

  app.post('/api/auth/login', authLimiter, async (req, res) => {
    try {
      const username = normalizeUsername(req.body?.username);
      const password = validatePassword(req.body?.password, 1);
      const credential = await db.getCredential(username);
      if (
        !credential ||
        credential.status !== 'active' ||
        typeof credential.passwordSalt !== 'string'
      ) {
        await derivePassword(password, randomBytes(16));
        throw new HttpError(401, 'Username or password is incorrect.');
      }

      const candidate = await derivePassword(
        password,
        Buffer.from(credential.passwordSalt, 'base64'),
      );
      if (!hashesMatch(candidate, credential.passwordHash)) {
        throw new HttpError(401, 'Username or password is incorrect.');
      }

      const authVersion = Number(credential.authVersion) || 0;
      const token = await createSession(credential.uid, username, authVersion);
      setSessionCookie(res, token);
      res.json({ ok: true });
    } catch (error) {
      safeError(res, error);
    }
  });

  app.post('/api/admin/reset-password', async (req, res) => {
    try {
      const session = await requireSession(req);
      if (!session.isAdmin) throw new HttpError(403, 'Administrator access is required.');

      const username = normalizeUsername(req.body?.username);
      const password = validatePassword(req.body?.password, 12);
      if (username === adminUsername) {
        throw new HttpError(400, 'Use the configured administrator secret to change the admin password.');
      }

      const credential = await db.getCredential(username);
      if (!credential || credential.isAdmin === true || credential.status !== 'active') {
        throw new HttpError(404, 'Member account not found.');
      }

      const profilePath = `users/${credential.uid}`;
      const profile = await db.getDocument(profilePath);
      const newAuthVersion = credential.authVersion + 1;
      const salt = randomBytes(16);
      const passwordHash = await derivePassword(password, salt);
      await db.withTransaction(async (tx) => {
        await tx.updateCredential(username, {
          passwordSalt: salt.toString('base64'),
          passwordHash: passwordHash.toString('base64'),
          authVersion: newAuthVersion,
        });
        if (profile) {
          await tx.updateDocument(profilePath, {
            authVersion: newAuthVersion,
            updatedAt: { __op: 'serverTimestamp' },
          });
        }
        await tx.deleteSessionsForUser(credential.uid);
      });
      res.json({ message: 'Password reset. Give the new password to the member securely.' });
    } catch (error) {
      safeError(res, error);
    }
  });

  registerDataApi(app, db, readSession);
  registerWebsiteManagement(app, db, readSession, mediaStore);

  const httpServer = createHttpServer(app);
  const isProduction = process.argv.includes('--production');
  if (isProduction) {
    const distPath = path.join(ROOT, 'dist');
    app.use(express.static(distPath, { index: false }));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT) || 3000;
  httpServer.listen(port, '0.0.0.0', () => {
    const mode = databaseUrl
      ? supabaseUrl && supabaseServiceRoleKey
        ? 'Supabase Postgres + Storage'
        : 'Postgres (database + media)'
      : 'Local SQLite';
    console.log(`THE LUMINARIES server listening on port ${port} (${mode}).`);
  });

  const shutdown = () => {
    httpServer.close(() => {
      void db.close().finally(() => process.exit(0));
    });
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

start().catch((error: unknown) => {
  console.error(
    'Server startup failed. Check local database access and ADMIN_USERNAME / ADMIN_PASSWORD settings.',
    error,
  );
  process.exitCode = 1;
});
