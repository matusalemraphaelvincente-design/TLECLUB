import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Eye,
  FileText,
  Globe,
  Image as ImageIcon,
  Megaphone,
  Plus,
  RotateCcw,
  Save,
  Send,
  Shield,
  Users,
  X,
} from 'lucide-react';
import {
  collection,
  db,
  getDocs,
  getWebsiteManagementState,
  limit,
  publishWebsiteDraft,
  query,
  restoreWebsiteDraft,
  saveWebsiteDraft,
  uploadWebsiteImage,
  uploadWebsiteModelPackage,
} from '../../lib/dataApi';
import {
  BODY_FONT_OPTIONS,
  DISPLAY_FONT_OPTIONS,
  THREE_D_FINISH_OPTIONS,
  THREE_D_MODEL_OPTIONS,
  THEME_PRESETS,
} from '../../lib/theme';
import { useAuth } from '../../context/AuthContext';
import { Luminaries3DShowcase } from '../three/Luminaries3DShowcase';
import {
  hasWebsiteManagementPermission,
  type ActivityRecord,
  type AnnouncementItem,
  type DirectoryMember,
  type OrganizationSettings,
  type WebsiteContent,
  type WebsiteDocument,
  type WebsiteFinancialHighlight,
  type WebsiteManagementState,
  type WebsiteSettings,
  type WebsiteStory,
  UserRole,
} from '../../types';

type PanelId =
  | 'homepage'
  | 'showcase'
  | 'announcements'
  | 'stories'
  | 'organization'
  | 'officers'
  | 'appearance'
  | 'governance'
  | 'documents';

const PANELS: { id: PanelId; title: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'homepage', title: 'Homepage', icon: Globe },
  { id: 'showcase', title: 'Showcase', icon: ImageIcon },
  { id: 'announcements', title: 'Announcements', icon: Megaphone },
  { id: 'stories', title: 'News & Stories', icon: FileText },
  { id: 'organization', title: 'Organization', icon: Shield },
  { id: 'officers', title: 'Officers & Members', icon: Users },
  { id: 'appearance', title: 'Appearance & Navigation', icon: Globe },
  { id: 'governance', title: 'Constitution & Bylaws', icon: BookOpen },
  { id: 'documents', title: 'Documents & Finance', icon: FileText },
];

const TARGET_ROLES: Exclude<UserRole, UserRole.PENDING>[] = [
  UserRole.PRINCIPAL,
  UserRole.ADVISER,
  UserRole.ORG_ADMIN,
  UserRole.OFFICER,
  UserRole.MEMBER,
];

function getWebsiteSettings(settings: OrganizationSettings): WebsiteSettings {
  return {
    organizationName: settings.organizationName,
    institutionSubtitle: settings.institutionSubtitle,
    heroGreeting: settings.heroGreeting,
    tagline: settings.tagline,
    mission: settings.mission,
    vision: settings.vision,
    aboutSummary: settings.aboutSummary,
    history: settings.history,
    coreValues: settings.coreValues,
    showcaseDescription: settings.showcaseDescription,
    newsDescription: settings.newsDescription,
    heroImageUrl: settings.heroImageUrl,
    coverPhotoUrl: settings.coverPhotoUrl,
    logoUrl: settings.logoUrl,
    contactEmail: settings.contactEmail,
    contactPhone: settings.contactPhone,
    officeLocation: settings.officeLocation,
    officeHours: settings.officeHours,
    academicTerm: settings.academicTerm,
    announcementCategories: settings.announcementCategories,
    displayFont: settings.displayFont,
    bodyFont: settings.bodyFont,
    themePreset: settings.themePreset,
    accentColor: settings.accentColor,
    cornerStyle: settings.cornerStyle,
    typeScale: settings.typeScale,
    enable3DShowcase: settings.enable3DShowcase,
    threeDModelStyle: settings.threeDModelStyle,
    threeDMetalFinish: settings.threeDMetalFinish,
    threeDModelUrl: settings.threeDModelUrl,
    enableCard3DTilt: settings.enableCard3DTilt,
    showShowcaseSection: settings.showShowcaseSection,
    showDirectorySection: settings.showDirectorySection,
    showAnnouncementsSection: settings.showAnnouncementsSection,
    showStoriesSection: settings.showStoriesSection,
    showDocumentsSection: settings.showDocumentsSection,
    showFinancialHighlightsSection: settings.showFinancialHighlightsSection,
  };
}

function defaultNavigation() {
  return [
    { id: 'home', label: 'Home', href: '#top', visible: true },
    { id: 'about', label: 'About', href: '#about', visible: true },
    { id: 'directory', label: 'Officers', href: '#directory', visible: true },
    { id: 'announcements', label: 'News', href: '#announcements', visible: true },
    { id: 'showcase', label: 'Explore', href: '#showcase', visible: true },
    { id: 'governance', label: 'Constitution & Bylaws', href: '#constitution-bylaws', visible: true },
    { id: 'contact', label: 'Contact', href: '#contact', visible: true },
  ];
}

function isGovernanceDocument(document: WebsiteDocument): boolean {
  return /constitution|by[\s-]?laws?|charter/i.test(`${document.title} ${document.category}`);
}

function reorderMatching<T extends { id: string }>(
  records: T[],
  id: string,
  direction: -1 | 1,
  matches: (record: T) => boolean,
): T[] {
  const positions = records.flatMap((record, index) => matches(record) ? [index] : []);
  const subset = positions.map((position) => records[position]);
  const reordered = reorder(subset, id, direction);
  const next = [...records];
  positions.forEach((position, index) => {
    next[position] = reordered[index];
  });
  return next;
}

function reorder<T extends { id: string }>(records: T[], id: string, direction: -1 | 1): T[] {
  const index = records.findIndex((record) => record.id === id);
  const nextIndex = index + direction;
  if (index < 0 || nextIndex < 0 || nextIndex >= records.length) return records;
  const next = [...records];
  [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
  return next;
}

async function loadCurrentContent(settings: OrganizationSettings): Promise<WebsiteContent> {
  const [activitySnap, announcementSnap, directorySnap, storySnap, documentSnap, financeSnap] =
    await Promise.all([
      getDocs(query(collection(db, 'activities'), limit(500))),
      getDocs(query(collection(db, 'announcements'), limit(500))),
      getDocs(query(collection(db, 'directory'), limit(500))),
      getDocs(query(collection(db, 'websiteStories'), limit(500))),
      getDocs(query(collection(db, 'publicDocuments'), limit(500))),
      getDocs(query(collection(db, 'financialHighlights'), limit(500))),
    ]);

  const read = <T,>(snap: typeof activitySnap): T[] =>
    snap.docs.map((document) => ({
      id: document.id,
      ...document.data(),
    }) as T);

  return {
    settings: getWebsiteSettings(settings),
    activities: read<ActivityRecord>(activitySnap),
    announcements: read<AnnouncementItem>(announcementSnap),
    directory: read<DirectoryMember>(directorySnap),
    stories: read<WebsiteStory>(storySnap),
    documents: read<WebsiteDocument>(documentSnap),
    financialHighlights: read<WebsiteFinancialHighlight>(financeSnap),
    navigation: defaultNavigation(),
    footerText: 'Driven by Skill. Defined by Leadership.',
  };
}

function normalizeWebsiteContent(
  content: WebsiteContent,
  fallbackSettings: OrganizationSettings,
): WebsiteContent {
  const legacyFontPair =
    content.settings.displayFont === 'Plus Jakarta Sans' &&
    content.settings.bodyFont === 'Plus Jakarta Sans';
  return {
    ...content,
    settings: {
      ...content.settings,
      displayFont: legacyFontPair ? 'Crimson Pro' : content.settings.displayFont,
      bodyFont: legacyFontPair ? 'Atkinson Hyperlegible' : content.settings.bodyFont,
      threeDModelUrl: typeof content.settings.threeDModelUrl === 'string'
        ? content.settings.threeDModelUrl
        : fallbackSettings.threeDModelUrl,
    },
  };
}

function createId(): string {
  return crypto.randomUUID();
}

function TextField({
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
  maxLength,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
  maxLength?: number;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-medium text-slate-700">{label}</span>
      <input
        type={type}
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-700/15"
      />
    </label>
  );
}

function TextAreaField({
  label,
  value,
  onChange,
  rows = 4,
  maxLength,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  maxLength?: number;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-medium text-slate-700">{label}</span>
      <textarea
        rows={rows}
        value={value}
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
        className="w-full resize-y rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-700/15"
      />
    </label>
  );
}

function ToggleField({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-4 rounded-lg border border-stone-200 bg-white px-3 py-2.5 text-sm text-slate-700">
      <span>{label}</span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="h-4 w-4 accent-emerald-700"
      />
    </label>
  );
}

function ImageField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  const handleUpload = async (file?: File) => {
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const uploaded = await uploadWebsiteImage(file);
      onChange(uploaded.url);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'The image upload failed.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-2">
      <TextField
        label={`${label} image URL`}
        value={value}
        onChange={onChange}
        placeholder="https://... or upload an image"
        maxLength={1200}
      />
      <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-stone-50">
        <ImageIcon className="h-4 w-4" aria-hidden="true" />
        {uploading ? 'Uploading…' : 'Upload PNG, JPEG, or WebP'}
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          disabled={uploading}
          onChange={(event) => {
            void handleUpload(event.target.files?.[0]);
            event.currentTarget.value = '';
          }}
          className="sr-only"
        />
      </label>
      <p className="text-[11px] text-slate-500">Uploads are private until the draft is published. Maximum file size: 3 MB.</p>
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      {value && (
        <img
          src={value}
          alt={`${label} preview`}
          className="h-32 w-full rounded-lg border border-stone-200 bg-stone-100 object-cover"
        />
      )}
    </div>
  );
}

function ModelPackageField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  const handleUpload = async (files: FileList | null) => {
    const selectedFiles = Array.from(files || []);
    if (!selectedFiles.length) return;
    setUploading(true);
    setError('');
    try {
      const uploaded = await uploadWebsiteModelPackage(selectedFiles);
      onChange(uploaded.url);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'The 3D model upload failed.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-2 sm:col-span-2">
      <TextField
        label="Custom GLB / glTF model URL"
        value={value}
        onChange={onChange}
        placeholder="Upload a model package to select it"
        maxLength={1200}
      />
      <div className="flex flex-wrap gap-2">
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-stone-50">
          <ImageIcon className="h-4 w-4" aria-hidden="true" />
          {uploading ? 'Uploading…' : 'Upload GLB'}
          <input
            type="file"
            accept=".glb,model/gltf-binary"
            disabled={uploading}
            onChange={(event) => {
              void handleUpload(event.currentTarget.files);
              event.currentTarget.value = '';
            }}
            className="sr-only"
          />
        </label>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-stone-50">
          <BookOpen className="h-4 w-4" aria-hidden="true" />
          {uploading ? 'Uploading…' : 'Upload glTF folder'}
          <input
            ref={(input) => input?.setAttribute('webkitdirectory', '')}
            type="file"
            multiple
            accept=".gltf,.bin,.png,.jpg,.jpeg,.webp"
            disabled={uploading}
            onChange={(event) => {
              void handleUpload(event.currentTarget.files);
              event.currentTarget.value = '';
            }}
            className="sr-only"
          />
        </label>
        {value && (
          <button
            type="button"
            onClick={() => onChange('')}
            className="rounded-lg border border-stone-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-stone-50"
          >
            Use procedural emblem
          </button>
        )}
      </div>
      <p className="text-[11px] leading-relaxed text-slate-500">
        Choose one GLB, or a glTF folder containing its local textures and binary files. Maximum package size is 25 MB; remote and unsafe asset paths are rejected. Uploaded files stay private until the website draft is published.
      </p>
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    </div>
  );
}

function RecordCard({
  title,
  index,
  count,
  onMove,
  onRemove,
  children,
}: {
  title: string;
  index: number;
  count: number;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
  children: React.ReactNode;
}) {
  return (
    <details className="group rounded-xl border border-stone-200 bg-white" open={index === 0}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4">
        <span className="min-w-0 truncate text-sm font-semibold text-slate-800">
          {index + 1}. {title || 'Untitled item'}
        </span>
        <span className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            aria-label={`Move ${title || 'item'} up`}
            disabled={index === 0}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onMove(-1);
            }}
            className="rounded-md p-1.5 text-slate-500 hover:bg-stone-100 disabled:opacity-30"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label={`Move ${title || 'item'} down`}
            disabled={index === count - 1}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onMove(1);
            }}
            className="rounded-md p-1.5 text-slate-500 hover:bg-stone-100 disabled:opacity-30"
          >
            <ArrowDown className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label={`Remove ${title || 'item'}`}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onRemove();
            }}
            className="rounded-md px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
          >
            Remove
          </button>
        </span>
      </summary>
      <div className="grid gap-4 border-t border-stone-100 p-4">{children}</div>
    </details>
  );
}

export function WebsiteManagementModule() {
  const { profile, orgSettings, refreshOrgSettings } = useAuth();
  const authorized = hasWebsiteManagementPermission(profile);
  const [panel, setPanel] = useState<PanelId>('homepage');
  const [management, setManagement] = useState<WebsiteManagementState | null>(null);
  const [content, setContent] = useState<WebsiteContent | null>(null);
  const [savedDraft, setSavedDraft] = useState<WebsiteContent | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!authorized) {
      setLoading(false);
      return;
    }
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const state = await getWebsiteManagementState();
        const loadedContent = state.draft || state.published?.content || await loadCurrentContent(orgSettings);
        const initial = normalizeWebsiteContent(loadedContent, orgSettings);
        if (!active) return;
        setManagement(state);
        setContent(initial);
        setSavedDraft(state.draft);
      } catch (loadError) {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : 'Unable to load website content.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [authorized, orgSettings]);

  const dirty = useMemo(
    () => Boolean(content && JSON.stringify(content) !== JSON.stringify(savedDraft)),
    [content, savedDraft],
  );
  const governanceDocuments = useMemo(
    () => (content?.documents || []).filter(isGovernanceDocument),
    [content?.documents],
  );
  const otherDocuments = useMemo(
    () => (content?.documents || []).filter((document) => !isGovernanceDocument(document)),
    [content?.documents],
  );

  const updateSettings = <K extends keyof WebsiteSettings>(
    key: K,
    value: WebsiteSettings[K],
  ) => {
    setContent((current) =>
      current ? { ...current, settings: { ...current.settings, [key]: value } } : current,
    );
  };

  const updateActivity = (id: string, patch: Partial<ActivityRecord>) => {
    setContent((current) => current && ({
      ...current,
      activities: current.activities.map((item) => item.id === id ? { ...item, ...patch } : item),
    }));
  };
  const updateAnnouncement = (id: string, patch: Partial<AnnouncementItem>) => {
    setContent((current) => current && ({
      ...current,
      announcements: current.announcements.map((item) => item.id === id ? { ...item, ...patch } : item),
    }));
  };
  const updateStory = (id: string, patch: Partial<WebsiteStory>) => {
    setContent((current) => current && ({
      ...current,
      stories: current.stories.map((item) => item.id === id ? { ...item, ...patch } : item),
    }));
  };
  const updateDirectory = (id: string, patch: Partial<DirectoryMember>) => {
    setContent((current) => current && ({
      ...current,
      directory: current.directory.map((item) => item.id === id ? { ...item, ...patch } : item),
    }));
  };
  const updateDocument = (id: string, patch: Partial<WebsiteDocument>) => {
    setContent((current) => current && ({
      ...current,
      documents: current.documents.map((item) => item.id === id ? { ...item, ...patch } : item),
    }));
  };
  const updateFinance = (id: string, patch: Partial<WebsiteFinancialHighlight>) => {
    setContent((current) => current && ({
      ...current,
      financialHighlights: current.financialHighlights.map((item) =>
        item.id === id ? { ...item, ...patch } : item),
    }));
  };

  const saveDraft = async (snapshot = content) => {
    if (!snapshot) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await saveWebsiteDraft(snapshot);
      setSavedDraft(snapshot);
      setManagement((current) => current ? { ...current, draft: snapshot } : current);
      setNotice('Draft saved privately. Visitors still see the published website.');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save the website draft.');
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = async () => {
    if (!content) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      if (dirty || !savedDraft) await saveWebsiteDraft(content);
      await publishWebsiteDraft();
      const nextState = await getWebsiteManagementState();
      setManagement(nextState);
      setContent(normalizeWebsiteContent(
        nextState.draft || nextState.published?.content || content,
        orgSettings,
      ));
      setSavedDraft(nextState.draft);
      await refreshOrgSettings();
      setNotice('Website published. The public website now shows this version.');
    } catch (publishError) {
      setError(publishError instanceof Error ? publishError.message : 'Unable to publish the website.');
    } finally {
      setSaving(false);
    }
  };

  const handleRestore = async (versionId: string) => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await restoreWebsiteDraft(versionId);
      const nextState = await getWebsiteManagementState();
      setManagement(nextState);
      setContent(nextState.draft ? normalizeWebsiteContent(nextState.draft, orgSettings) : null);
      setSavedDraft(nextState.draft);
      setNotice('Previous version restored to a private draft. Publish it when ready.');
    } catch (restoreError) {
      setError(restoreError instanceof Error ? restoreError.message : 'Unable to restore that version.');
    } finally {
      setSaving(false);
    }
  };

  if (!authorized) {
    return (
      <section className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-900">
        Website administrator access is required.
      </section>
    );
  }

  if (loading || !content) {
    return (
      <div className="rounded-xl border border-stone-200 bg-white p-8 text-sm text-slate-500" aria-live="polite">
        {error || 'Loading website management…'}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 rounded-2xl border border-stone-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Globe className="h-5 w-5 text-emerald-800" aria-hidden="true" />
            <h2 className="font-serif text-xl font-semibold text-slate-900">Website Management</h2>
          </div>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-600">
            Edit the existing public website, preview privately, save drafts, and publish when approved.
            Unpublished content is not returned to public visitors.
          </p>
          <p className="mt-2 text-[11px] text-slate-500">
            {management?.published
              ? `Published ${new Date(management.published.publishedAt).toLocaleString()} by ${management.published.publishedBy}`
              : 'No custom website version has been published yet.'}
            {dirty && <span className="ml-2 font-semibold text-amber-700">Unsaved changes</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setPreviewOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-stone-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-stone-50"
          >
            <Eye className="h-4 w-4" aria-hidden="true" />
            Preview & compare
          </button>
          <button
            type="button"
            disabled={saving || !dirty}
            onClick={() => void saveDraft()}
            className="inline-flex items-center gap-2 rounded-lg border border-emerald-800 px-3 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            {saving ? 'Saving…' : 'Save draft'}
          </button>
          <button
            type="button"
            disabled={saving || (!dirty && !savedDraft)}
            onClick={() => void handlePublish()}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-800 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            {saving ? 'Publishing…' : 'Publish'}
          </button>
        </div>
      </header>

      {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">{notice}</p>}
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">{error}</p>}

      <nav aria-label="Website content sections" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {PANELS.map(({ id, title, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-current={panel === id ? 'page' : undefined}
            onClick={() => setPanel(id)}
            className={`inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors ${
              panel === id
                ? 'border-emerald-800 bg-emerald-900 text-white'
                : 'border-stone-200 bg-white text-slate-700 hover:bg-stone-50'
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            {title}
          </button>
        ))}
      </nav>

      <section className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
        {panel === 'homepage' && (
          <div className="space-y-5">
            <SectionHeading title="Homepage" description="Edit the public hero, title, welcome message, and featured presentation." />
            <div className="grid gap-4 md:grid-cols-2">
              <TextField label="Homepage title / organization name" value={content.settings.organizationName} onChange={(value) => updateSettings('organizationName', value)} maxLength={120} />
              <TextField label="Welcome message" value={content.settings.heroGreeting} onChange={(value) => updateSettings('heroGreeting', value)} maxLength={120} />
              <TextField label="Institution subtitle" value={content.settings.institutionSubtitle} onChange={(value) => updateSettings('institutionSubtitle', value)} maxLength={200} />
              <TextField label="Tagline" value={content.settings.tagline} onChange={(value) => updateSettings('tagline', value)} maxLength={200} />
            </div>
            <TextAreaField label="Welcome / homepage description" value={content.settings.aboutSummary} onChange={(value) => updateSettings('aboutSummary', value)} rows={4} maxLength={2500} />
            <TextField label="Showcase section description" value={content.settings.showcaseDescription} onChange={(value) => updateSettings('showcaseDescription', value)} maxLength={500} />
            <TextField label="News section description" value={content.settings.newsDescription} onChange={(value) => updateSettings('newsDescription', value)} maxLength={500} />
            <div className="grid gap-5 lg:grid-cols-2">
              <ImageField label="Hero image" value={content.settings.heroImageUrl} onChange={(value) => updateSettings('heroImageUrl', value)} />
              <ImageField label="Background / cover photograph" value={content.settings.coverPhotoUrl} onChange={(value) => updateSettings('coverPhotoUrl', value)} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <ToggleField label="Show showcase section" checked={content.settings.showShowcaseSection} onChange={(value) => updateSettings('showShowcaseSection', value)} />
              <ToggleField label="Show directory section" checked={content.settings.showDirectorySection} onChange={(value) => updateSettings('showDirectorySection', value)} />
              <ToggleField label="Show announcements section" checked={content.settings.showAnnouncementsSection} onChange={(value) => updateSettings('showAnnouncementsSection', value)} />
            </div>
          </div>
        )}

        {panel === 'showcase' && (
          <div className="space-y-5">
            <SectionHeading title="Showcase cards" description="Edit the current activity records shown on the public website. Reorder cards with the arrows." />
            <div className="space-y-3">
              {content.activities.map((item, index) => (
                <RecordCard
                  key={item.id}
                  title={item.title}
                  index={index}
                  count={content.activities.length}
                  onMove={(direction) => setContent((current) => current && ({
                    ...current,
                    activities: reorder(current.activities, item.id, direction),
                  }))}
                  onRemove={() => setContent((current) => current && ({
                    ...current,
                    activities: current.activities.filter((record) => record.id !== item.id),
                  }))}
                >
                  <div className="grid gap-3 sm:grid-cols-2">
                    <TextField label="Title" value={item.title} onChange={(value) => updateActivity(item.id, { title: value })} maxLength={200} />
                    <TextField label="Category" value={item.category} onChange={(value) => updateActivity(item.id, { category: value })} maxLength={80} />
                    <TextField label="Date" value={item.date} onChange={(value) => updateActivity(item.id, { date: value })} maxLength={80} />
                    <TextField label="Location" value={item.location} onChange={(value) => updateActivity(item.id, { location: value })} maxLength={160} />
                  </div>
                  <TextAreaField label="Description" value={item.description} onChange={(value) => updateActivity(item.id, { description: value })} rows={3} maxLength={3000} />
                  <ImageField label="Showcase photograph" value={item.imageUrl} onChange={(value) => updateActivity(item.id, { imageUrl: value })} />
                  <div className="grid gap-3 sm:grid-cols-3">
                    <TextField label="Impact / highlight" value={item.impactMetric} onChange={(value) => updateActivity(item.id, { impactMetric: value })} maxLength={160} />
                    <TextField label="Lead officer" value={item.leadOfficer} onChange={(value) => updateActivity(item.id, { leadOfficer: value })} maxLength={120} />
                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-slate-700">Status</span>
                      <select value={item.status} onChange={(event) => updateActivity(item.id, { status: event.target.value as ActivityRecord['status'] })} className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm">
                        <option value="completed">Completed</option><option value="upcoming">Upcoming</option>
                      </select>
                    </label>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <ToggleField label="Visible on public website" checked={item.visibility === 'public'} onChange={(value) => updateActivity(item.id, { visibility: value ? 'public' : 'internal' })} />
                    <ToggleField label="Feature this card" checked={Boolean(item.featured)} onChange={(value) => updateActivity(item.id, { featured: value })} />
                  </div>
                </RecordCard>
              ))}
            </div>
            <button type="button" onClick={() => setContent((current) => current && ({
              ...current,
              activities: [...current.activities, {
                id: createId(), title: '', description: '', category: 'General', date: new Date().toISOString().slice(0, 10),
                location: '', impactMetric: '', status: 'completed', visibility: 'public', imageUrl: '',
                leadOfficer: profile?.displayName || '', createdBy: profile?.uid || '', featured: false,
              }],
            }))} className="inline-flex items-center gap-2 rounded-lg border border-dashed border-stone-300 px-4 py-2.5 text-xs font-medium text-slate-700 hover:bg-stone-50">
              <Plus className="h-4 w-4" /> Add showcase card
            </button>
          </div>
        )}

        {panel === 'announcements' && (
          <div className="space-y-5">
            <SectionHeading title="Announcements" description="Edit public notices here. Draft or archived announcements remain unavailable to public visitors." />
            <div className="space-y-3">
              {content.announcements.map((item, index) => (
                <RecordCard key={item.id} title={item.title} index={index} count={content.announcements.length}
                  onMove={(direction) => setContent((current) => current && ({ ...current, announcements: reorder(current.announcements, item.id, direction) }))}
                  onRemove={() => setContent((current) => current && ({ ...current, announcements: current.announcements.filter((record) => record.id !== item.id) }))}>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <TextField label="Title" value={item.title} onChange={(value) => updateAnnouncement(item.id, { title: value })} maxLength={200} />
                    <TextField label="Category" value={item.category} onChange={(value) => updateAnnouncement(item.id, { category: value })} maxLength={80} />
                    <TextField label="Publication date" value={item.publishedAt} onChange={(value) => updateAnnouncement(item.id, { publishedAt: value })} maxLength={80} />
                    <TextField label="Memo number (if applicable)" value={item.memoNumber} onChange={(value) => updateAnnouncement(item.id, { memoNumber: value })} maxLength={60} />
                  </div>
                  <TextAreaField label="Announcement description" value={item.body} onChange={(value) => updateAnnouncement(item.id, { body: value })} rows={4} maxLength={8000} />
                  <ImageField label="Announcement photograph" value={item.imageUrl || ''} onChange={(value) => updateAnnouncement(item.id, { imageUrl: value })} />
                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className="block space-y-1.5"><span className="text-xs font-medium text-slate-700">Status</span><select value={item.status} onChange={(event) => updateAnnouncement(item.id, { status: event.target.value as AnnouncementItem['status'] })} className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm"><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Unpublished / archived</option></select></label>
                    <label className="block space-y-1.5"><span className="text-xs font-medium text-slate-700">Visibility</span><select value={item.visibility} onChange={(event) => updateAnnouncement(item.id, { visibility: event.target.value as AnnouncementItem['visibility'] })} className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm"><option value="public">Public</option><option value="internal">Internal</option></select></label>
                    <ToggleField label="Feature this announcement" checked={Boolean(item.featured)} onChange={(value) => updateAnnouncement(item.id, { featured: value })} />
                  </div>
                </RecordCard>
              ))}
            </div>
            <button type="button" onClick={() => setContent((current) => current && ({
              ...current,
              announcements: [...current.announcements, {
                id: createId(), title: '', body: '', type: 'announcement', memoNumber: '', category: 'General',
                targetRoles: TARGET_ROLES, visibility: 'public', status: 'draft',
                publishedAt: new Date().toISOString().slice(0, 10), imageUrl: '', featured: false,
                authorId: profile?.uid || '', authorName: profile?.displayName || '', authorRole: 'website administrator',
              }],
            }))} className="inline-flex items-center gap-2 rounded-lg border border-dashed border-stone-300 px-4 py-2.5 text-xs font-medium text-slate-700 hover:bg-stone-50">
              <Plus className="h-4 w-4" /> Add announcement draft
            </button>
          </div>
        )}

        {panel === 'stories' && (
          <div className="space-y-5">
            <SectionHeading title="News & stories" description="Write articles, add cover images, and keep stories as drafts until they are ready." />
            <ToggleField label="Show news and stories section" checked={content.settings.showStoriesSection} onChange={(value) => updateSettings('showStoriesSection', value)} />
            <div className="space-y-3">
              {content.stories.map((item, index) => (
                <RecordCard key={item.id} title={item.title} index={index} count={content.stories.length}
                  onMove={(direction) => setContent((current) => current && ({ ...current, stories: reorder(current.stories, item.id, direction) }))}
                  onRemove={() => setContent((current) => current && ({ ...current, stories: current.stories.filter((record) => record.id !== item.id) }))}>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <TextField label="Article title" value={item.title} onChange={(value) => updateStory(item.id, { title: value })} maxLength={200} />
                    <TextField label="Category" value={item.category} onChange={(value) => updateStory(item.id, { category: value })} maxLength={80} />
                    <TextField label="Publication date" value={item.publishedAt} onChange={(value) => updateStory(item.id, { publishedAt: value })} maxLength={80} />
                    <label className="block space-y-1.5"><span className="text-xs font-medium text-slate-700">Publication state</span><select value={item.status} onChange={(event) => updateStory(item.id, { status: event.target.value as WebsiteStory['status'] })} className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm"><option value="draft">Unpublished draft</option><option value="published">Publish with website</option></select></label>
                  </div>
                  <TextField label="Summary" value={item.summary} onChange={(value) => updateStory(item.id, { summary: value })} maxLength={500} />
                  <TextAreaField label="Article content" value={item.body} onChange={(value) => updateStory(item.id, { body: value })} rows={5} maxLength={10000} />
                  <ImageField label="Cover photograph" value={item.coverImageUrl} onChange={(value) => updateStory(item.id, { coverImageUrl: value })} />
                  <ToggleField label="Feature this story" checked={item.featured} onChange={(value) => updateStory(item.id, { featured: value })} />
                </RecordCard>
              ))}
            </div>
            <button type="button" onClick={() => setContent((current) => current && ({
              ...current,
              stories: [...current.stories, {
                id: createId(), title: '', summary: '', body: '', category: 'News',
                coverImageUrl: '', publishedAt: new Date().toISOString().slice(0, 10),
                status: 'draft', featured: false,
              }],
            }))} className="inline-flex items-center gap-2 rounded-lg border border-dashed border-stone-300 px-4 py-2.5 text-xs font-medium text-slate-700 hover:bg-stone-50">
              <Plus className="h-4 w-4" /> Add news story
            </button>
          </div>
        )}

        {panel === 'organization' && (
          <div className="space-y-5">
            <SectionHeading title="Organizational information" description="Update the public About Us, mission, vision, history, core values, and contact details." />
            <div className="grid gap-4 md:grid-cols-2">
              <TextAreaField label="Mission" value={content.settings.mission} onChange={(value) => updateSettings('mission', value)} maxLength={2000} />
              <TextAreaField label="Vision" value={content.settings.vision} onChange={(value) => updateSettings('vision', value)} maxLength={2000} />
              <TextAreaField label="Organizational history" value={content.settings.history} onChange={(value) => updateSettings('history', value)} maxLength={5000} />
              <TextAreaField label="Core values" value={content.settings.coreValues} onChange={(value) => updateSettings('coreValues', value)} maxLength={2000} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField label="Public contact email" value={content.settings.contactEmail} onChange={(value) => updateSettings('contactEmail', value)} maxLength={160} />
              <TextField label="Public contact phone" value={content.settings.contactPhone} onChange={(value) => updateSettings('contactPhone', value)} maxLength={60} />
              <TextField label="Office location" value={content.settings.officeLocation} onChange={(value) => updateSettings('officeLocation', value)} maxLength={240} />
              <TextField label="Office hours" value={content.settings.officeHours} onChange={(value) => updateSettings('officeHours', value)} maxLength={120} />
              <TextField label="Academic year / term" value={content.settings.academicTerm} onChange={(value) => updateSettings('academicTerm', value)} maxLength={80} />
            </div>
          </div>
        )}

        {panel === 'officers' && (
          <div className="space-y-5">
            <SectionHeading title="Officers & members display" description="Control which profiles, photos, positions, academic years, and biographies appear in the public directory." />
            <div className="space-y-3">
              {content.directory.map((item, index) => (
                <RecordCard key={item.id} title={item.fullName} index={index} count={content.directory.length}
                  onMove={(direction) => setContent((current) => current && ({ ...current, directory: reorder(current.directory, item.id, direction) }))}
                  onRemove={() => setContent((current) => current && ({ ...current, directory: current.directory.filter((record) => record.id !== item.id) }))}>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <TextField label="Name" value={item.fullName} onChange={(value) => updateDirectory(item.id, { fullName: value })} maxLength={120} />
                    <TextField label="Position" value={item.officerPosition} onChange={(value) => updateDirectory(item.id, { officerPosition: value })} maxLength={100} />
                    <TextField label="Department" value={item.department} onChange={(value) => updateDirectory(item.id, { department: value })} maxLength={120} />
                    <TextField label="Academic year / standing" value={item.yearLevel} onChange={(value) => updateDirectory(item.id, { yearLevel: value })} maxLength={60} />
                  </div>
                  <TextAreaField label="Public profile description" value={item.bio} onChange={(value) => updateDirectory(item.id, { bio: value })} rows={3} maxLength={600} />
                  <ImageField label="Profile photograph" value={item.avatarUrl} onChange={(value) => updateDirectory(item.id, { avatarUrl: value })} />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <ToggleField label="Show in public directory" checked={item.membershipStatus === 'active'} onChange={(value) => updateDirectory(item.id, { membershipStatus: value ? 'active' : 'inactive' })} />
                    <ToggleField label="Feature this officer" checked={item.isFeaturedOfficer} onChange={(value) => updateDirectory(item.id, { isFeaturedOfficer: value })} />
                  </div>
                </RecordCard>
              ))}
            </div>
            <button type="button" onClick={() => setContent((current) => current && ({
              ...current,
              directory: [...current.directory, {
                id: createId(), fullName: '', role: UserRole.MEMBER, officerPosition: '', department: '',
                yearLevel: '', bio: '', membershipStatus: 'active', joinedTerm: content.settings.academicTerm,
                isFeaturedOfficer: false, avatarUrl: '',
              }],
            }))} className="inline-flex items-center gap-2 rounded-lg border border-dashed border-stone-300 px-4 py-2.5 text-xs font-medium text-slate-700 hover:bg-stone-50">
              <Plus className="h-4 w-4" /> Add public profile
            </button>
          </div>
        )}

        {panel === 'appearance' && (
          <div className="space-y-5">
            <SectionHeading title="Website appearance & navigation" description="Set public typography, colors, layout visibility, navigation labels, and footer content." />
            <div className="grid gap-3 sm:grid-cols-2">
              <ImageField label="Organization logo" value={content.settings.logoUrl} onChange={(value) => updateSettings('logoUrl', value)} />
              <label className="block space-y-1.5"><span className="text-xs font-medium text-slate-700">Display font</span><select value={content.settings.displayFont} onChange={(event) => updateSettings('displayFont', event.target.value as WebsiteSettings['displayFont'])} className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm">{DISPLAY_FONT_OPTIONS.map((font) => <option key={font.id} value={font.id}>{font.label}</option>)}</select></label>
              <label className="block space-y-1.5"><span className="text-xs font-medium text-slate-700">Body font</span><select value={content.settings.bodyFont} onChange={(event) => updateSettings('bodyFont', event.target.value as WebsiteSettings['bodyFont'])} className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm">{BODY_FONT_OPTIONS.map((font) => <option key={font.id} value={font.id}>{font.label}</option>)}</select></label>
              <label className="block space-y-1.5"><span className="text-xs font-medium text-slate-700">Color palette</span><select value={content.settings.themePreset} onChange={(event) => updateSettings('themePreset', event.target.value as WebsiteSettings['themePreset'])} className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm">{Object.entries(THEME_PRESETS).map(([id, preset]) => <option key={id} value={id}>{preset.label}</option>)}</select></label>
              <label className="block space-y-1.5"><span className="text-xs font-medium text-slate-700">Accent color</span><input type="color" value={content.settings.accentColor} onChange={(event) => updateSettings('accentColor', event.target.value)} className="h-10 w-full rounded-lg border border-stone-200 bg-white p-1" /></label>
              <label className="block space-y-1.5"><span className="text-xs font-medium text-slate-700">Corner style</span><select value={content.settings.cornerStyle} onChange={(event) => updateSettings('cornerStyle', event.target.value as WebsiteSettings['cornerStyle'])} className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm"><option value="sharp">Sharp</option><option value="refined">Refined</option><option value="soft">Soft</option></select></label>
              <label className="block space-y-1.5"><span className="text-xs font-medium text-slate-700">Typography scale</span><select value={content.settings.typeScale} onChange={(event) => updateSettings('typeScale', event.target.value as WebsiteSettings['typeScale'])} className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm"><option value="compact">Compact</option><option value="standard">Standard</option><option value="editorial">Editorial</option></select></label>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <ToggleField label="Show 3D emblem section" checked={content.settings.enable3DShowcase} onChange={(value) => updateSettings('enable3DShowcase', value)} />
              <ToggleField label="Enable 3D card perspective" checked={content.settings.enableCard3DTilt} onChange={(value) => updateSettings('enableCard3DTilt', value)} />
              <label className="block space-y-1.5"><span className="text-xs font-medium text-slate-700">3D emblem style</span><select value={content.settings.threeDModelStyle} onChange={(event) => updateSettings('threeDModelStyle', event.target.value as WebsiteSettings['threeDModelStyle'])} className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm">{THREE_D_MODEL_OPTIONS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>
              <label className="block space-y-1.5"><span className="text-xs font-medium text-slate-700">3D emblem finish</span><select value={content.settings.threeDMetalFinish} onChange={(event) => updateSettings('threeDMetalFinish', event.target.value as WebsiteSettings['threeDMetalFinish'])} className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm">{THREE_D_FINISH_OPTIONS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>
              <ToggleField label="Show news & stories" checked={content.settings.showStoriesSection} onChange={(value) => updateSettings('showStoriesSection', value)} />
              <ToggleField label="Show public documents" checked={content.settings.showDocumentsSection} onChange={(value) => updateSettings('showDocumentsSection', value)} />
              <ToggleField label="Show financial highlights" checked={content.settings.showFinancialHighlightsSection} onChange={(value) => updateSettings('showFinancialHighlightsSection', value)} />
            </div>
            <div className="space-y-3 rounded-xl border border-stone-200 bg-stone-50 p-4">
              <SectionHeading title="Administrator 3D emblem studio" description="Choose a procedural emblem or upload a custom GLB/glTF. The public website uses the selected model only after you publish the draft." />
              <ModelPackageField
                value={content.settings.threeDModelUrl}
                onChange={(value) => updateSettings('threeDModelUrl', value)}
              />
              <Luminaries3DShowcase
                modelStyle={content.settings.threeDModelStyle}
                metalFinish={content.settings.threeDMetalFinish}
                modelUrl={content.settings.threeDModelUrl}
                themePreset={content.settings.themePreset}
                accentColor={content.settings.accentColor}
                allowStyleChanges={false}
                compact
                heightClassName="h-[320px]"
              />
            </div>
            <div className="space-y-3 border-t border-stone-100 pt-4">
              <h3 className="text-sm font-semibold text-slate-800">Navigation links</h3>
              {content.navigation.map((item, index) => (
                <div key={item.id} className="grid gap-2 rounded-lg border border-stone-200 p-3 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end">
                  <TextField label="Label" value={item.label} onChange={(value) => setContent((current) => current && ({ ...current, navigation: current.navigation.map((link) => link.id === item.id ? { ...link, label: value } : link) }))} maxLength={60} />
                  <TextField label="Link (anchor or HTTPS)" value={item.href} onChange={(value) => setContent((current) => current && ({ ...current, navigation: current.navigation.map((link) => link.id === item.id ? { ...link, href: value } : link) }))} maxLength={300} />
                  <ToggleField label="Visible" checked={item.visible} onChange={(value) => setContent((current) => current && ({ ...current, navigation: current.navigation.map((link) => link.id === item.id ? { ...link, visible: value } : link) }))} />
                  <button type="button" onClick={() => setContent((current) => current && ({ ...current, navigation: current.navigation.filter((link) => link.id !== item.id) }))} className="rounded-lg border border-red-200 px-3 py-2 text-xs text-red-700">Remove</button>
                </div>
              ))}
              <button type="button" onClick={() => setContent((current) => current && ({ ...current, navigation: [...current.navigation, { id: createId(), label: 'New link', href: '#top', visible: true }] }))} className="inline-flex items-center gap-2 rounded-lg border border-dashed border-stone-300 px-3 py-2 text-xs text-slate-700">
                <Plus className="h-4 w-4" /> Add navigation link
              </button>
            </div>
            <TextAreaField label="Footer text" value={content.footerText} onChange={(value) => setContent((current) => current && ({ ...current, footerText: value }))} rows={2} maxLength={500} />
          </div>
        )}

        {panel === 'governance' && (
          <div className="space-y-5">
            <SectionHeading
              title="Constitution & Bylaws"
              description="Manage the official governing documents shown on the public website. Changes stay private in this draft until an authorized administrator publishes them."
            />
            <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs leading-relaxed text-emerald-950">
              Add a document title, an approved PDF or HTTPS link, and a short description. Hidden drafts are never exposed to visitors.
            </p>
            {governanceDocuments.length === 0 && (
              <p className="rounded-lg border border-dashed border-stone-300 bg-white p-5 text-sm text-slate-500">
                No constitution or bylaws have been added yet.
              </p>
            )}
            {governanceDocuments.map((item, index) => (
              <RecordCard
                key={item.id}
                title={item.title}
                index={index}
                count={governanceDocuments.length}
                onMove={(direction) => setContent((current) => current && ({
                  ...current,
                  documents: reorderMatching(current.documents, item.id, direction, isGovernanceDocument),
                }))}
                onRemove={() => setContent((current) => current && ({
                  ...current,
                  documents: current.documents.filter((record) => record.id !== item.id),
                }))}
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField label="Document title" value={item.title} onChange={(value) => updateDocument(item.id, { title: value })} maxLength={200} />
                  <TextField label="Category" value={item.category} onChange={(value) => updateDocument(item.id, { category: value })} maxLength={80} />
                  <TextField label="Approved document URL" value={item.url} onChange={(value) => updateDocument(item.id, { url: value })} placeholder="https://… or /documents/constitution.pdf" maxLength={1200} />
                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-slate-700">Publication visibility</span>
                    <select
                      value={item.visibility}
                      onChange={(event) => updateDocument(item.id, { visibility: event.target.value as WebsiteDocument['visibility'] })}
                      className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm"
                    >
                      <option value="hidden">Hidden draft</option>
                      <option value="public" disabled={!item.url.trim()}>Public after publish</option>
                    </select>
                  </label>
                </div>
                <TextAreaField label="Public description" value={item.description} onChange={(value) => updateDocument(item.id, { description: value })} rows={2} maxLength={1000} />
              </RecordCard>
            ))}
            <div className="flex flex-wrap gap-2">
              {([
                ['Constitution', 'Organization Constitution'],
                ['Bylaws', 'Organization Bylaws'],
              ] as const).map(([category, title]) => (
                <button
                  key={category}
                  type="button"
                  onClick={() => setContent((current) => current && ({
                    ...current,
                    documents: [...current.documents, {
                      id: createId(),
                      title,
                      description: '',
                      category,
                      url: '',
                      visibility: 'hidden',
                    }],
                  }))}
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-dashed border-stone-300 bg-white px-4 py-2.5 text-xs font-medium text-slate-700 hover:bg-stone-50"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Add {category.toLowerCase()}
                </button>
              ))}
            </div>
          </div>
        )}

        {panel === 'documents' && (
          <div className="space-y-8">
            <div className="space-y-4">
              <SectionHeading title="Public documents" description="Publish authorized organizational records as public links. Constitution and bylaws are managed separately." />
              <ToggleField label="Show documents section on the public website" checked={content.settings.showDocumentsSection} onChange={(value) => updateSettings('showDocumentsSection', value)} />
              {otherDocuments.map((item, index) => (
                <RecordCard key={item.id} title={item.title} index={index} count={otherDocuments.length}
                  onMove={(direction) => setContent((current) => current && ({ ...current, documents: reorderMatching(current.documents, item.id, direction, (document) => !isGovernanceDocument(document)) }))}
                  onRemove={() => setContent((current) => current && ({ ...current, documents: current.documents.filter((record) => record.id !== item.id) }))}>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <TextField label="Document title" value={item.title} onChange={(value) => updateDocument(item.id, { title: value })} maxLength={200} />
                    <TextField label="Category" value={item.category} onChange={(value) => updateDocument(item.id, { category: value })} maxLength={80} />
                    <TextField label="Document URL" value={item.url} onChange={(value) => updateDocument(item.id, { url: value })} maxLength={1200} />
                    <label className="block space-y-1.5"><span className="text-xs font-medium text-slate-700">Public visibility</span><select value={item.visibility} onChange={(event) => updateDocument(item.id, { visibility: event.target.value as WebsiteDocument['visibility'] })} className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm"><option value="hidden">Hidden draft</option><option value="public">Public</option></select></label>
                  </div>
                  <TextAreaField label="Description" value={item.description} onChange={(value) => updateDocument(item.id, { description: value })} rows={2} maxLength={1000} />
                </RecordCard>
              ))}
              <button type="button" onClick={() => setContent((current) => current && ({ ...current, documents: [...current.documents, { id: createId(), title: '', description: '', category: 'General Record', url: '', visibility: 'hidden' }] }))} className="inline-flex items-center gap-2 rounded-lg border border-dashed border-stone-300 px-4 py-2.5 text-xs font-medium text-slate-700 hover:bg-stone-50"><Plus className="h-4 w-4" /> Add public document</button>
            </div>
            <div className="space-y-4 border-t border-stone-100 pt-6">
              <SectionHeading title="Financial highlights" description="Curate approved public summaries. These are separate from the private financial ledger." />
              <ToggleField label="Show financial highlights section" checked={content.settings.showFinancialHighlightsSection} onChange={(value) => updateSettings('showFinancialHighlightsSection', value)} />
              {content.financialHighlights.map((item, index) => (
                <RecordCard key={item.id} title={item.title} index={index} count={content.financialHighlights.length}
                  onMove={(direction) => setContent((current) => current && ({ ...current, financialHighlights: reorder(current.financialHighlights, item.id, direction) }))}
                  onRemove={() => setContent((current) => current && ({ ...current, financialHighlights: current.financialHighlights.filter((record) => record.id !== item.id) }))}>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <TextField label="Highlight title" value={item.title} onChange={(value) => updateFinance(item.id, { title: value })} maxLength={200} />
                    <label className="block space-y-1.5"><span className="text-xs font-medium text-slate-700">Amount (PHP)</span><input type="number" min="0" step="0.01" value={item.amount} onChange={(event) => updateFinance(item.id, { amount: Number(event.target.value) })} className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm" /></label>
                    <TextField label="Reporting period" value={item.period} onChange={(value) => updateFinance(item.id, { period: value })} maxLength={80} />
                  </div>
                  <TextAreaField label="Public description" value={item.description} onChange={(value) => updateFinance(item.id, { description: value })} rows={2} maxLength={1000} />
                  <ToggleField label="Authorized for public display" checked={item.visible} onChange={(value) => updateFinance(item.id, { visible: value })} />
                </RecordCard>
              ))}
              <button type="button" onClick={() => setContent((current) => current && ({ ...current, financialHighlights: [...current.financialHighlights, { id: createId(), title: '', description: '', amount: 0, period: '', visible: false }] }))} className="inline-flex items-center gap-2 rounded-lg border border-dashed border-stone-300 px-4 py-2.5 text-xs font-medium text-slate-700 hover:bg-stone-50"><Plus className="h-4 w-4" /> Add financial highlight</button>
            </div>
          </div>
        )}
      </section>

      {management?.history.length ? (
        <section className="rounded-xl border border-stone-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-900">Published versions</h3>
          <p className="mt-1 text-xs text-slate-500">Restore a version to a private draft. It will not become public until published.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {management.history.map((version) => (
              <button key={version.id} type="button" disabled={saving} onClick={() => void handleRestore(version.id)} className="inline-flex items-center gap-2 rounded-lg border border-stone-200 px-3 py-2 text-xs text-slate-700 hover:bg-stone-50 disabled:opacity-50">
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                {new Date(version.publishedAt).toLocaleDateString()} · {version.publishedBy}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {previewOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true" aria-labelledby="website-preview-title">
          <section className="max-h-[92vh] w-full max-w-6xl overflow-y-auto rounded-2xl bg-[#F8F7F4] p-5 shadow-2xl">
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <h3 id="website-preview-title" className="font-serif text-xl font-semibold text-slate-900">Private website preview</h3>
                <p className="mt-1 text-xs text-slate-600">Compare the public version with this private draft across the homepage and managed website sections. Visitors continue to see only the published version.</p>
              </div>
              <button type="button" onClick={() => setPreviewOpen(false)} aria-label="Close preview" className="rounded-lg border border-stone-200 bg-white p-2 text-slate-600 hover:bg-stone-50"><X className="h-4 w-4" /></button>
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <PreviewCard title="Currently published" content={management?.published?.content || null} fallback={orgSettings} />
              <PreviewCard title="Unpublished draft" content={content} fallback={orgSettings} />
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function SectionHeading({ title, description }: { title: string; description: string }) {
  return (
    <div>
      <h3 className="font-serif text-lg font-semibold text-slate-900">{title}</h3>
      <p className="mt-1 text-xs leading-relaxed text-slate-500">{description}</p>
    </div>
  );
}

function PreviewCard({
  title,
  content,
  fallback,
}: {
  title: string;
  content: WebsiteContent | null;
  fallback: OrganizationSettings;
}) {
  const settings = content?.settings || getWebsiteSettings(fallback);
  return (
    <article className="overflow-hidden rounded-xl border border-stone-200 bg-white">
      <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3">
        <h4 className="text-xs font-semibold text-slate-800">{title}</h4>
        <span className={`rounded-full px-2 py-1 text-[10px] font-semibold uppercase ${
          title === 'Unpublished draft' ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800'
        }`}>{title === 'Unpublished draft' ? 'Private draft' : 'Public version'}</span>
      </div>
      <div className="relative min-h-52 overflow-hidden px-6 py-8 text-center text-white" style={{ backgroundColor: settings.accentColor }}>
        {settings.coverPhotoUrl && <img src={settings.coverPhotoUrl} alt="" className="absolute inset-0 h-full w-full object-cover opacity-30" />}
        <div className="relative">
          {settings.logoUrl && <img src={settings.logoUrl} alt="" className="mx-auto mb-3 h-12 w-12 rounded-lg object-cover" />}
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/80">{settings.institutionSubtitle}</p>
          <p className="mt-5 font-serif text-3xl font-bold">{settings.organizationName}</p>
          <p className="mt-2 text-lg font-semibold">{settings.heroGreeting}</p>
          <p className="mx-auto mt-3 max-w-lg text-xs leading-relaxed text-white/90">{settings.aboutSummary}</p>
        </div>
      </div>
      <div className="space-y-5 p-4">
        <p className="font-serif text-sm italic text-slate-700">{settings.tagline}</p>
        <section>
          <h5 className="font-serif text-lg font-semibold text-slate-900">About</h5>
          <p className="mt-1 text-xs text-slate-600"><strong>Mission:</strong> {settings.mission}</p>
          <p className="mt-1 text-xs text-slate-600"><strong>Vision:</strong> {settings.vision}</p>
          {settings.history && <p className="mt-1 text-xs text-slate-600"><strong>History:</strong> {settings.history}</p>}
          {settings.coreValues && <p className="mt-1 text-xs text-slate-600"><strong>Core values:</strong> {settings.coreValues}</p>}
        </section>
        {content?.navigation.length ? (
          <nav aria-label={`${title} navigation`} className="flex flex-wrap gap-2 border-y border-stone-200 py-3">
            {content.navigation.filter((item) => item.visible).map((item) => (
              <span key={item.id} className="rounded-full bg-stone-100 px-2.5 py-1 text-[10px] text-slate-600">{item.label}</span>
            ))}
          </nav>
        ) : null}
        {settings.showShowcaseSection && Boolean(content?.activities.some((item) => item.visibility === 'public')) && (
          <section>
            <h5 className="font-serif text-lg font-semibold text-slate-900">Showcase</h5>
            <p className="mb-2 text-xs text-slate-600">{settings.showcaseDescription}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {content?.activities.filter((item) => item.visibility === 'public').map((item) => (
                <div key={item.id} className="rounded-lg border border-stone-200 p-3">
                  {item.imageUrl && <img src={item.imageUrl} alt="" className="mb-2 h-24 w-full rounded object-cover" />}
                  <p className="text-xs font-semibold text-slate-800">{item.title}</p>
                  <p className="mt-1 line-clamp-2 text-[11px] text-slate-600">{item.description}</p>
                </div>
              ))}
            </div>
          </section>
        )}
        {settings.showAnnouncementsSection && Boolean(content?.announcements.some((item) => item.visibility === 'public' && item.status === 'published')) && (
          <section>
            <h5 className="font-serif text-lg font-semibold text-slate-900">Announcements</h5>
            <p className="mb-2 text-xs text-slate-600">{settings.newsDescription}</p>
            {content?.announcements.filter((item) => item.visibility === 'public' && item.status === 'published').map((item) => (
              <p key={item.id} className="border-t border-stone-100 py-2 text-xs text-slate-700"><strong>{item.title}</strong> · {item.publishedAt}</p>
            ))}
          </section>
        )}
        {settings.showDirectorySection && Boolean(content?.directory.some((item) => item.membershipStatus === 'active')) && (
          <section>
            <h5 className="font-serif text-lg font-semibold text-slate-900">Officers & members</h5>
            <div className="mt-2 flex flex-wrap gap-2">
              {content?.directory.filter((item) => item.membershipStatus === 'active').map((item) => (
                <span key={item.id} className="rounded-full bg-stone-100 px-2.5 py-1 text-[10px] text-slate-700">{item.fullName} · {item.officerPosition}</span>
              ))}
            </div>
          </section>
        )}
        {settings.showStoriesSection && Boolean(content?.stories.some((story) => story.status === 'published')) && (
          <section>
            <h5 className="font-serif text-lg font-semibold text-slate-900">News & stories</h5>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {content?.stories.filter((story) => story.status === 'published').map((story) => (
                <div key={story.id} className="rounded-lg border border-stone-200 p-3">
                  {story.coverImageUrl && <img src={story.coverImageUrl} alt="" className="mb-2 h-24 w-full rounded object-cover" />}
                  <p className="text-xs font-semibold text-slate-800">{story.title}</p>
                  <p className="mt-1 line-clamp-2 text-[11px] text-slate-600">{story.summary}</p>
                </div>
              ))}
            </div>
          </section>
        )}
        {content?.documents.some((document) => document.visibility === 'public') && (
          <section>
            <h5 className="font-serif text-lg font-semibold text-slate-900">Public documents</h5>
            <ul className="mt-2 list-inside list-disc text-xs text-slate-600">
              {content.documents.filter((document) => document.visibility === 'public').map((document) => <li key={document.id}>{document.title}</li>)}
            </ul>
          </section>
        )}
        {settings.showFinancialHighlightsSection && Boolean(content?.financialHighlights.some((item) => item.visible)) && (
          <section>
            <h5 className="font-serif text-lg font-semibold text-slate-900">Financial highlights</h5>
            <ul className="mt-2 list-inside list-disc text-xs text-slate-600">
              {content?.financialHighlights.filter((item) => item.visible).map((item) => <li key={item.id}>{item.title} · ₱{item.amount.toLocaleString('en-PH')}</li>)}
            </ul>
          </section>
        )}
        <div className="border-t border-stone-200 pt-3 text-[10px] text-slate-500">
          <p>{settings.contactEmail} · {settings.contactPhone}</p>
          <p className="mt-1">{content?.footerText || `${settings.organizationName} · ${settings.tagline}`}</p>
        </div>
      </div>
    </article>
  );
}
