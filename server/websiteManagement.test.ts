import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express from 'express';
import test from 'node:test';
import { LocalDatabase } from './localDatabase';
import { LocalMediaStore } from './mediaStore';
import { registerWebsiteManagement } from './websiteManagement';
import type { ApiSession } from './dataApi';

const baseSettings = {
  institutionSubtitle: 'School',
  heroGreeting: 'Welcome',
  tagline: 'A tagline',
  mission: '',
  vision: '',
  aboutSummary: '',
  history: '',
  coreValues: '',
  showcaseDescription: '',
  newsDescription: '',
  heroImageUrl: '',
  coverPhotoUrl: '',
  logoUrl: '',
  contactEmail: '',
  contactPhone: '',
  officeLocation: '',
  officeHours: '',
  academicTerm: '2026',
  announcementCategories: ['General'],
  displayFont: 'Crimson Pro',
  bodyFont: 'Atkinson Hyperlegible',
  themePreset: 'emerald',
  accentColor: '#059669',
  cornerStyle: 'refined',
  typeScale: 'standard',
  enable3DShowcase: false,
  threeDModelStyle: 'gear_crest',
  threeDMetalFinish: 'brushed_gold',
  threeDModelUrl: '',
  enableCard3DTilt: false,
  showShowcaseSection: true,
  showDirectorySection: true,
  showAnnouncementsSection: true,
  showStoriesSection: true,
  showDocumentsSection: true,
  showFinancialHighlightsSection: true,
};

const memberSession: ApiSession = {
  uid: 'member-1',
  username: 'member',
  authVersion: 0,
  isAdmin: false,
  profile: {
    role: 'member',
    membershipStatus: 'active',
    displayName: 'Member One',
    officerPermissions: [],
  },
};

const adminSession: ApiSession = {
  uid: 'admin-1',
  username: 'admin',
  authVersion: 0,
  isAdmin: true,
  profile: {
    role: 'principal',
    membershipStatus: 'active',
    displayName: 'Principal',
    officerPermissions: [],
  },
};

function websiteContent(storyTitle: string) {
  return {
    settings: { ...baseSettings, organizationName: storyTitle },
    activities: [],
    announcements: [],
    directory: [],
    stories: [
      {
        id: 'public-story',
        title: storyTitle,
        summary: 'A public story',
        body: 'Published body',
        category: 'News',
        coverImageUrl: '',
        publishedAt: `${new Date().getUTCFullYear() - 1}-01-01`,
        status: 'published',
        featured: false,
      },
      {
        id: 'draft-story',
        title: 'Private draft story',
        summary: '',
        body: '',
        category: 'News',
        coverImageUrl: '',
        publishedAt: '2026-01-02',
        status: 'draft',
        featured: false,
      },
      {
        id: 'scheduled-story',
        title: 'Scheduled story',
        summary: '',
        body: '',
        category: 'News',
        coverImageUrl: '',
        publishedAt: `${new Date().getUTCFullYear() + 1}-01-01`,
        status: 'published',
        featured: false,
      },
    ],
    documents: [
      {
        id: 'public-doc',
        title: 'Bylaws',
        description: '',
        category: 'Governance',
        url: 'https://example.org/bylaws',
        visibility: 'public',
      },
      {
        id: 'private-doc',
        title: 'Unpublished bylaws',
        description: '',
        category: 'Governance',
        url: '',
        visibility: 'hidden',
      },
    ],
    financialHighlights: [
      {
        id: 'visible-highlight',
        title: 'Approved summary',
        description: '',
        amount: 100,
        period: '2026',
        visible: true,
      },
      {
        id: 'hidden-highlight',
        title: 'Private summary',
        description: '',
        amount: 200,
        period: '2026',
        visible: false,
      },
    ],
    navigation: [{ id: 'home', label: 'Home', href: '#top', visible: true }],
    footerText: 'Public footer',
  };
}

test('website management enforces access and keeps drafts private through publish and restore', async (context) => {
  const directory = mkdtempSync(path.join(tmpdir(), 'luminaries-website-test-'));
  const db = new LocalDatabase(path.join(directory, 'test.sqlite'));
  const app = express();
  app.use(express.json());
  registerWebsiteManagement(
    app,
    db,
    async (request) => {
      const identity = request.get('x-test-user');
      if (identity === 'member') return memberSession;
      if (identity === 'admin') return adminSession;
      return null;
    },
    new LocalMediaStore(path.join(directory, 'media')),
  );
  const server = createServer(app);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  context.after(async () => {
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
    await db.close();
    rmSync(directory, { recursive: true, force: true });
  });

  const request = async (url: string, options: RequestInit = {}) =>
    fetch(`${baseUrl}${url}`, {
      ...options,
      headers: {
        ...(options.body ? { 'content-type': 'application/json' } : {}),
        ...options.headers,
      },
    });

  assert.equal((await request('/api/admin/website')).status, 401);
  assert.equal((await request('/api/admin/website', {
    headers: { 'x-test-user': 'member' },
  })).status, 403);
  assert.equal((await request('/api/admin/website/draft', {
    method: 'POST',
    headers: { 'x-test-user': 'member' },
    body: JSON.stringify({ content: websiteContent('Member draft') }),
  })).status, 403);

  const adminHeaders = { 'x-test-user': 'admin' };
  const firstDraft = await request('/api/admin/website/draft', {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ content: websiteContent('Published v1') }),
  });
  assert.equal(firstDraft.status, 200);
  assert.equal((await request('/api/public/website')).status, 200);
  const beforePublish = await (await request('/api/public/website')).json() as { content: unknown };
  assert.equal(beforePublish.content, null);

  const publishFirst = await request('/api/admin/website/publish', {
    method: 'POST',
    headers: adminHeaders,
  });
  assert.equal(publishFirst.status, 200);
  const firstVersion = await publishFirst.json() as { version: string };
  const firstPublic = await (await request('/api/public/website')).json() as {
    content: { stories: Array<{ title: string }>; documents: Array<{ title: string }>; financialHighlights: Array<{ title: string }> };
  };
  assert.deepEqual(firstPublic.content.stories.map((story) => story.title), ['Published v1']);
  assert.deepEqual(firstPublic.content.documents.map((document) => document.title), ['Bylaws']);
  assert.deepEqual(firstPublic.content.financialHighlights.map((item) => item.title), ['Approved summary']);

  assert.equal((await request('/api/admin/website/draft', {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ content: websiteContent('Draft v2') }),
  })).status, 200);
  const stillFirst = await (await request('/api/public/website')).json() as {
    content: { stories: Array<{ title: string }> };
  };
  assert.deepEqual(stillFirst.content.stories.map((story) => story.title), ['Published v1']);

  assert.equal((await request('/api/admin/website/publish', {
    method: 'POST',
    headers: adminHeaders,
  })).status, 200);
  const historyResponse = await request('/api/admin/website', { headers: adminHeaders });
  const historyState = await historyResponse.json() as {
    history: Array<{ id: string }>;
  };
  assert.equal(historyState.history[0].id, firstVersion.version);

  assert.equal((await request('/api/admin/website/restore', {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ versionId: firstVersion.version }),
  })).status, 200);
  const restoredDraft = await (await request('/api/admin/website', {
    headers: adminHeaders,
  })).json() as { draft: { stories: Array<{ title: string }> } };
  assert.deepEqual(restoredDraft.draft.stories.map((story) => story.title), [
    'Published v1',
    'Private draft story',
    'Scheduled story',
  ]);
  const afterRestore = await (await request('/api/public/website')).json() as {
    content: { stories: Array<{ title: string }> };
  };
  assert.deepEqual(afterRestore.content.stories.map((story) => story.title), ['Draft v2']);

  const auditActions = (await db.listDocuments('activityLogs')).map((document) => document.data.action);
  assert.deepEqual(new Set(auditActions), new Set([
    'SAVE_WEBSITE_DRAFT',
    'PUBLISH_WEBSITE',
    'SAVE_WEBSITE_DRAFT',
    'PUBLISH_WEBSITE',
    'RESTORE_WEBSITE_DRAFT',
  ]));
});

test('custom 3D model packages are admin-only and remain private until publication', async (context) => {
  const directory = mkdtempSync(path.join(tmpdir(), 'luminaries-model-test-'));
  const db = new LocalDatabase(path.join(directory, 'test.sqlite'));
  const app = express();
  app.use(express.json());
  registerWebsiteManagement(
    app,
    db,
    async (request) => {
      const identity = request.get('x-test-user');
      if (identity === 'member') return memberSession;
      if (identity === 'admin') return adminSession;
      return null;
    },
    new LocalMediaStore(path.join(directory, 'media')),
  );
  const server = createServer(app);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  context.after(async () => {
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
    await db.close();
    rmSync(directory, { recursive: true, force: true });
  });

  const unauthorizedForm = new FormData();
  assert.equal((await fetch(`${baseUrl}/api/admin/website/models`, {
    method: 'POST',
    headers: { 'x-test-user': 'member' },
    body: unauthorizedForm,
  })).status, 403);

  const gltf = JSON.stringify({
    asset: { version: '2.0' },
    buffers: [{ uri: 'textures/scene.bin', byteLength: 4 }],
  });
  const form = new FormData();
  form.append('assets', new Blob([gltf], { type: 'model/gltf+json' }), 'Governing Crest/scene.gltf');
  form.append('assets', new Blob([new Uint8Array([0, 1, 2, 3])]), 'Governing Crest/textures/scene.bin');
  const uploadResponse = await fetch(`${baseUrl}/api/admin/website/models`, {
    method: 'POST',
    headers: { 'x-test-user': 'admin' },
    body: form,
  });
  assert.equal(uploadResponse.status, 201);
  const upload = await uploadResponse.json() as { modelId: string; url: string };
  assert.match(upload.url, /^\/api\/admin\/website\/models\/[0-9a-f-]{36}\/Governing%20Crest\/scene\.gltf$/);

  assert.equal((await fetch(`${baseUrl}${upload.url}`, {
    headers: { 'x-test-user': 'admin' },
  })).status, 200);
  assert.equal((await fetch(`${baseUrl}${upload.url}`, {
    headers: { 'x-test-user': 'member' },
  })).status, 403);
  const publicUrl = upload.url.replace('/api/admin/website/models/', '/api/public/website/models/');
  assert.equal((await fetch(`${baseUrl}${publicUrl}`)).status, 404);

  const content = websiteContent('Custom emblem');
  content.settings.threeDModelUrl = upload.url;
  assert.equal((await fetch(`${baseUrl}/api/admin/website/draft`, {
    method: 'POST',
    headers: { 'x-test-user': 'admin', 'content-type': 'application/json' },
    body: JSON.stringify({ content }),
  })).status, 200);
  assert.equal((await fetch(`${baseUrl}/api/admin/website/publish`, {
    method: 'POST',
    headers: { 'x-test-user': 'admin' },
  })).status, 200);

  const publicResponse = await fetch(`${baseUrl}${publicUrl}`);
  assert.equal(publicResponse.status, 200);
  assert.equal(publicResponse.headers.get('content-type'), 'model/gltf+json; charset=utf-8');
  assert.equal(await publicResponse.text(), gltf);
  const publicBinary = await fetch(`${baseUrl}${publicUrl.replace('scene.gltf', 'textures/scene.bin')}`);
  assert.equal(publicBinary.status, 200);
  assert.deepEqual(new Uint8Array(await publicBinary.arrayBuffer()), new Uint8Array([0, 1, 2, 3]));

  const unsafeForm = new FormData();
  unsafeForm.append(
    'assets',
    new Blob([JSON.stringify({ asset: { version: '2.0' }, buffers: [{ uri: 'https://example.org/remote.bin' }] })]),
    'unsafe.gltf',
  );
  const unsafeResponse = await fetch(`${baseUrl}/api/admin/website/models`, {
    method: 'POST',
    headers: { 'x-test-user': 'admin' },
    body: unsafeForm,
  });
  assert.equal(unsafeResponse.status, 400);
  assert.equal((await unsafeResponse.json() as { error: string }).error.includes('local assets'), true);

  const auditActions = (await db.listDocuments('activityLogs')).map((document) => document.data.action);
  assert.deepEqual(new Set(auditActions), new Set([
    'UPLOAD_WEBSITE_MODEL',
    'SAVE_WEBSITE_DRAFT',
    'PUBLISH_WEBSITE',
  ]));
});
