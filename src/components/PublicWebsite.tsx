import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  getPublicWebsiteContent,
} from '../lib/dataApi';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  Image as ImageIcon,
  Mail,
  MapPin,
  Megaphone,
  Menu,
  Phone,
  Search,
  Send,
  Users,
  X,
} from 'lucide-react';
import { db } from '../lib/dataApi';
import { THEME_PRESETS } from '../lib/theme';
import { useAuth } from '../context/AuthContext';
import {
  type ActivityRecord,
  type AnnouncementItem,
  type DirectoryMember,
  isApprovedMemberProfile,
  ROLE_LABELS,
  type PublicWebsiteContent,
  type WebsiteDocument,
  UserRole,
} from '../types';
import { EditorialImage, LuminariesCrest } from './LuminariesCrest';
import { Luminaries3DShowcase } from './three/Luminaries3DShowcase';

interface PublicWebsiteProps {
  onOpenAuth: () => void;
  onEnterWorkspace: () => void;
}

function isGovernanceDocument(document: WebsiteDocument): boolean {
  return /constitution|by[\s-]?laws?|charter/i.test(`${document.title} ${document.category}`);
}

export function PublicWebsite({ onOpenAuth, onEnterWorkspace }: PublicWebsiteProps) {
  const { orgSettings, profile, effectiveTheme } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [pavilionMode, setPavilionMode] = useState<'3d' | 'photo'>(
    effectiveTheme.enable3DShowcase ? '3d' : 'photo',
  );

  const [activities, setActivities] = useState<ActivityRecord[]>([]);
  const [collectionsLoading, setCollectionsLoading] = useState(true);
  const [collectionsLoadError, setCollectionsLoadError] = useState('');
  const [directory, setDirectory] = useState<DirectoryMember[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [siteContent, setSiteContent] = useState<PublicWebsiteContent | null>(null);

  const [activityFilter, setActivityFilter] = useState<'all' | 'upcoming' | 'completed'>('all');
  const [directoryFilter, setDirectoryFilter] = useState<'all' | 'leadership' | 'officer' | 'member'>('all');
  const [directorySearch, setDirectorySearch] = useState('');

  const [selectedActivity, setSelectedActivity] = useState<ActivityRecord | null>(null);
  const [selectedAnnouncement, setSelectedAnnouncement] = useState<AnnouncementItem | null>(null);

  // Contact form
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactSubject, setContactSubject] = useState('');
  const [contactMessage, setContactMessage] = useState('');
  const [sendingContact, setSendingContact] = useState(false);
  const [contactSent, setContactSent] = useState(false);
  const [contactError, setContactError] = useState('');

  useEffect(() => {
    setPavilionMode(effectiveTheme.enable3DShowcase ? '3d' : 'photo');
  }, [effectiveTheme.enable3DShowcase]);

  useEffect(() => {
    const motionRoot = document.getElementById('main-content')?.parentElement;
    if (
      !motionRoot ||
      !('IntersectionObserver' in window) ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const observedElements = new WeakSet<HTMLElement>();
    const observer = new IntersectionObserver(
      (entries, currentObserver) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('motion-visible');
            currentObserver.unobserve(entry.target);
          }
        });
      },
      { rootMargin: '0px 0px -48px 0px', threshold: 0.08 },
    );
    const observeElement = (element: HTMLElement) => {
      if (observedElements.has(element)) return;
      observedElements.add(element);
      observer.observe(element);
    };
    const observeTree = (node: Node) => {
      if (!(node instanceof HTMLElement)) return;
      if (node.matches('[data-motion="reveal"]')) observeElement(node);
      node.querySelectorAll<HTMLElement>('[data-motion="reveal"]').forEach(observeElement);
    };

    document.documentElement.classList.add('motion-ready');
    observeTree(motionRoot);

    const mutationObserver = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        mutation.addedNodes.forEach(observeTree);
      });
    });
    mutationObserver.observe(motionRoot, { childList: true, subtree: true });

    return () => {
      mutationObserver.disconnect();
      observer.disconnect();
      document.documentElement.classList.remove('motion-ready');
    };
  }, []);

  useEffect(() => {
    let active = true;

    async function loadPublicCollections() {
      try {
        const [dirSnap, actSnap, annSnap] = await Promise.all([
          getDocs(query(collection(db, 'directory'), limit(40))),
          getDocs(
            query(
              collection(db, 'activities'),
              where('visibility', '==', 'public'),
              limit(20),
            ),
          ),
          getDocs(
            query(
              collection(db, 'announcements'),
              where('visibility', '==', 'public'),
              where('status', '==', 'published'),
              where('publishedAt', '<=', new Date().toISOString().slice(0, 10)),
              limit(20),
            ),
          ),
        ]);

        if (!active) return;

        setDirectory(
          dirSnap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<DirectoryMember, 'id'>) }))
            .sort((a, b) => Number(Boolean(b.isFeaturedOfficer)) - Number(Boolean(a.isFeaturedOfficer)) ||
              (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
        );
        setActivities(
          actSnap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<ActivityRecord, 'id'>) }))
            .sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)) ||
              (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
        );
        const loadedAnns = annSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<AnnouncementItem, 'id'>) }))
          .sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)) ||
            (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
            (b.publishedAt || '').localeCompare(a.publishedAt || ''));
        setAnnouncements(loadedAnns);
        setCollectionsLoadError('');
      } catch (err) {
        if (active) {
          setCollectionsLoadError('Public records could not be loaded. Please try again later.');
        }
        console.error('Failed to load public website records:', err);
      } finally {
        if (active) setCollectionsLoading(false);
      }
    }

    void loadPublicCollections();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void getPublicWebsiteContent()
      .then(({ content }) => {
        if (active) setSiteContent(content);
      })
      .catch((error) => console.warn('Using default public website sections:', error));
    return () => {
      active = false;
    };
  }, []);

  const filteredActivities = useMemo(() => {
    if (activityFilter === 'all') return activities;
    return activities.filter((a) => a.status === activityFilter);
  }, [activities, activityFilter]);

  const filteredDirectory = useMemo(() => {
    return directory.filter((member) => {
      if (member.membershipStatus !== 'active') return false;
      if (directoryFilter === 'leadership') {
        if (
          member.role !== UserRole.PRINCIPAL &&
          member.role !== UserRole.ADVISER &&
          member.role !== UserRole.ORG_ADMIN
        ) {
          return false;
        }
      } else if (directoryFilter === 'officer' && member.role !== UserRole.OFFICER) {
        return false;
      } else if (directoryFilter === 'member' && member.role !== UserRole.MEMBER) {
        return false;
      }

      if (directorySearch.trim()) {
        const q = directorySearch.toLowerCase();
        return (
          member.fullName.toLowerCase().includes(q) ||
          member.officerPosition.toLowerCase().includes(q) ||
          member.department.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [directory, directoryFilter, directorySearch]);
  const activeFellowCount = useMemo(
    () => directory.filter((member) => member.membershipStatus === 'active').length,
    [directory],
  );

  const handleCardMouseMove = (e: React.MouseEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    e.currentTarget.style.setProperty('--mouse-x', `${x}px`);
    e.currentTarget.style.setProperty('--mouse-y', `${y}px`);
    if (effectiveTheme.enableCard3DTilt) {
      const px = (x / rect.width - 0.5) * 2;
      const py = (y / rect.height - 0.5) * 2;
      e.currentTarget.style.setProperty('--tilt-x', `${(-py * 2.4).toFixed(2)}deg`);
      e.currentTarget.style.setProperty('--tilt-y', `${(px * 2.8).toFixed(2)}deg`);
    }
  };

  const handleCardMouseLeave = (e: React.MouseEvent<HTMLElement>) => {
    e.currentTarget.style.setProperty('--tilt-x', '0deg');
    e.currentTarget.style.setProperty('--tilt-y', '0deg');
  };

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactError('');
    setContactSent(false);
    if (!contactName.trim() || !contactEmail.includes('@') || !contactSubject.trim() || !contactMessage.trim()) {
      setContactError('Please complete all fields with a valid email address.');
      return;
    }

    setSendingContact(true);
    try {
      const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      await setDoc(doc(db, 'contactMessages', msgId), {
        senderName: contactName.trim().slice(0, 120),
        senderEmail: contactEmail.trim().slice(0, 200),
        subject: contactSubject.trim().slice(0, 200),
        message: contactMessage.trim().slice(0, 2000),
        status: 'unread',
        createdAt: serverTimestamp(),
      });
      setContactSent(true);
      setContactName('');
      setContactEmail('');
      setContactSubject('');
      setContactMessage('');
    } catch (err) {
      setContactError(
        err instanceof Error ? err.message : 'Unable to send inquiry right now. Please email us directly.',
      );
    } finally {
      setSendingContact(false);
    }
  };

  const canEnterWorkspace = isApprovedMemberProfile(profile);
  const palette = THEME_PRESETS[effectiveTheme.themePreset] || THEME_PRESETS.emerald;
  const sectionVisibility: Record<string, boolean> = {
    directory: effectiveTheme.showDirectorySection,
    announcements: effectiveTheme.showAnnouncementsSection,
    showcase: effectiveTheme.showShowcaseSection,
    stories: orgSettings.showStoriesSection,
    documents: orgSettings.showDocumentsSection,
    'financial-highlights': orgSettings.showFinancialHighlightsSection,
  };
  const configuredNavigation = siteContent?.navigation || [
    { id: 'home', label: 'Home', href: '#top', visible: true },
    { id: 'about', label: 'About', href: '#about', visible: true },
    { id: 'directory', label: 'Officers', href: '#directory', visible: effectiveTheme.showDirectorySection },
    { id: 'announcements', label: 'News', href: '#announcements', visible: effectiveTheme.showAnnouncementsSection },
    { id: 'showcase', label: 'Explore', href: '#showcase', visible: effectiveTheme.showShowcaseSection },
    { id: 'governance', label: 'Constitution & Bylaws', href: '#constitution-bylaws', visible: true },
    { id: 'stories', label: 'Stories', href: '#stories', visible: orgSettings.showStoriesSection },
    { id: 'documents', label: 'Documents', href: '#documents', visible: orgSettings.showDocumentsSection },
    { id: 'contact', label: 'Contact', href: '#contact', visible: true },
  ];
  const requiredGovernanceLink = {
    id: 'governance',
    label: 'Constitution & Bylaws',
    href: '#constitution-bylaws',
    visible: true,
  };
  const navigationWithoutGovernance = configuredNavigation.filter(
    (item) => item.id !== requiredGovernanceLink.id && item.href !== requiredGovernanceLink.href,
  );
  const showcaseIndex = navigationWithoutGovernance.findIndex((item) => item.id === 'showcase');
  const navigationWithGovernance = [...navigationWithoutGovernance];
  navigationWithGovernance.splice(showcaseIndex < 0 ? 0 : showcaseIndex + 1, 0, requiredGovernanceLink);
  const navItems = navigationWithGovernance.filter(
    (item) => item.visible && sectionVisibility[item.id] !== false,
  );
  const governanceDocuments = (siteContent?.documents || []).filter(isGovernanceDocument);

  // Split greeting so the last word gets the luminous emerald-to-gold gradient highlight
  const greetingParts = useMemo(() => {
    const raw = (orgSettings.heroGreeting || 'Welcome, Matthiasians').trim();
    const parts = raw.split(/\s+/);
    if (parts.length <= 1) return { prefix: '', highlight: raw };
    const highlight = parts.pop() || '';
    return { prefix: parts.join(' '), highlight };
  }, [orgSettings.heroGreeting]);

  const heroBackgroundStyle = useMemo(() => {
    if (effectiveTheme.themePreset === 'emerald') {
      return 'linear-gradient(135deg, #092C22 0%, #124E3D 48%, #0B3227 100%)';
    }
    if (effectiveTheme.themePreset === 'oxford') {
      return 'linear-gradient(135deg, #070E1C 0%, #13254A 52%, #0B152A 100%)';
    }
    if (effectiveTheme.themePreset === 'obsidian') {
      return 'linear-gradient(135deg, #090A0D 0%, #1A1D24 52%, #0D0E12 100%)';
    }
    return palette.bg;
  }, [effectiveTheme.themePreset, palette.bg]);

  return (
    <div className="lum-public-site min-h-screen lum-canvas">
      <a
        href="#main-content"
        className="sr-only fixed left-4 top-4 z-50 rounded-lg bg-emerald-950 px-4 py-3 text-sm font-semibold text-white focus:not-sr-only focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
      >
        Skip to main content
      </a>
      <header
        className="public-site-header sticky top-0 z-40 border-b lum-border shadow-[0_8px_24px_-18px_rgba(15,23,42,0.35)] backdrop-blur-xl"
        style={{
          backgroundColor: `color-mix(in srgb, ${palette.surface} 92%, transparent)`,
        }}
      >
        <div className="mx-auto flex h-[76px] max-w-7xl items-center justify-between gap-5 px-5 sm:px-6">
          <a
            href="#top"
            className="inline-flex min-h-11 shrink-0 items-center gap-3 whitespace-nowrap rounded-lg text-base font-serif font-bold tracking-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
          >
            {orgSettings.logoUrl
              ? <EditorialImage src={orgSettings.logoUrl} alt="" className="h-10 w-10 shrink-0 rounded-xl object-cover shadow-sm" />
              : <LuminariesCrest className="h-10 w-10 shrink-0 rounded-xl border border-emerald-200/60 shadow-sm" />}
            <span>{orgSettings.organizationName}</span>
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-1 rounded-full border border-stone-200/80 bg-white/60 p-1 text-sm font-medium text-slate-600 shadow-sm xl:flex"
          >
            {navItems.map((item) => (
              <a
                key={item.id}
                href={item.href}
                className="shrink-0 whitespace-nowrap rounded-full px-3.5 py-2 transition-colors hover:bg-stone-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={canEnterWorkspace ? onEnterWorkspace : onOpenAuth}
              className="hidden min-h-11 whitespace-nowrap rounded-full px-5 text-xs font-semibold text-white shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2 sm:inline-flex sm:items-center sm:justify-center"
              style={{
                backgroundColor: effectiveTheme.accentColor,
              }}
            >
              {canEnterWorkspace ? 'Open Workspace' : 'Member Portal'}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-navigation"
              className="flex h-11 w-11 items-center justify-center rounded-full border border-stone-200 text-slate-700 transition-colors hover:bg-stone-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 xl:hidden"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        <nav
          id="mobile-navigation"
          aria-label="Mobile navigation"
          hidden={!mobileMenuOpen}
          className="border-t border-stone-200 px-5 py-4 text-sm font-medium text-slate-700 xl:hidden"
        >
          <div className="mx-auto flex max-w-7xl flex-col gap-1">
            {navItems.map((item) => (
              <a
                key={item.id}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-11 items-center rounded-lg px-3 transition-colors hover:bg-stone-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
              >
                {item.label}
              </a>
            ))}
          </div>
        </nav>
      </header>

      <main id="main-content" tabIndex={-1} className="outline-none">
      <section
        id="top"
        className="public-site-hero relative isolate overflow-hidden border-b lum-border"
        data-motion="reveal"
        style={{ background: heroBackgroundStyle }}
      >
        <div
          aria-hidden="true"
          className="public-site-hero-wash pointer-events-none absolute inset-0"
        />

        <div className="relative z-10 mx-auto grid min-h-[600px] max-w-7xl grid-cols-1 items-center gap-10 px-6 py-16 sm:py-20 lg:min-h-[660px] lg:grid-cols-12 lg:gap-12 lg:py-24">
          <div className="lg:col-span-7">
            {orgSettings.institutionSubtitle && (
              <div className="public-site-location mb-7 flex max-w-full items-center gap-3 text-xs font-medium leading-relaxed text-emerald-50/85 sm:text-sm">
                <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-300" />
                <span>{orgSettings.institutionSubtitle}</span>
              </div>
            )}

            <h1
              className="public-site-title max-w-4xl font-serif font-semibold leading-[1.04] tracking-tight text-white"
              style={{ fontSize: 'clamp(3rem, 6.2vw, 5.5rem)' }}
            >
              {greetingParts.prefix ? `${greetingParts.prefix} ` : ''}
              <span className="public-site-title-accent">
                {greetingParts.highlight}
              </span>
            </h1>

            <p className="mt-7 max-w-2xl text-base leading-8 text-emerald-50/90 sm:text-lg">
              {orgSettings.aboutSummary}
            </p>

            <div className="mt-9 flex flex-wrap items-center gap-3 sm:gap-4">
              <a
                href="#showcase"
                className="public-site-primary-action group inline-flex min-h-12 items-center gap-2 rounded-full px-6 text-sm font-semibold shadow-lg transition duration-200 hover:-translate-y-0.5 hover:shadow-xl active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200 focus-visible:ring-offset-2 focus-visible:ring-offset-emerald-950 sm:px-7"
                style={{
                  backgroundColor: '#F3D58C',
                  color: '#092C22',
                }}
              >
                Explore the club
                <ArrowRight aria-hidden="true" className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" />
              </a>
              <button
                type="button"
                onClick={canEnterWorkspace ? onEnterWorkspace : onOpenAuth}
                className="inline-flex min-h-12 items-center justify-center rounded-full border border-white/30 bg-white/10 px-6 text-sm font-semibold text-white backdrop-blur-sm transition duration-200 hover:-translate-y-0.5 hover:bg-white/20 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200 sm:px-7"
              >
                {canEnterWorkspace ? 'Open Workspace' : 'Member Portal'}
              </button>
            </div>

            <p className="public-site-hero-signoff mt-8 text-xs font-medium tracking-wide text-emerald-100/85 sm:text-sm">
              {orgSettings.organizationName} <span aria-hidden="true">·</span> {orgSettings.tagline}
            </p>
          </div>

          <div
            aria-hidden="true"
            data-motion="reveal"
            data-motion-delay="1"
            className="public-site-hero-art relative mx-auto w-full max-w-[38rem] lg:col-span-5 lg:max-w-none"
          >
            <div className="public-site-hero-art-frame aspect-[4/3] overflow-hidden">
              <img
                src={orgSettings.coverPhotoUrl}
                alt=""
                className="h-full w-full object-cover"
                fetchPriority="high"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Interactive 3D Emblem Pavilion & Quick Proof Strip */}
      {effectiveTheme.enable3DShowcase && (
        <section data-motion="reveal" className="py-16 border-b lum-border lum-surface">
          <div className="max-w-7xl mx-auto px-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
              <div className="lg:col-span-5 space-y-5">
                <p className="text-xs font-semibold tracking-widest uppercase text-amber-800">
                  Interactive 3D Institutional Emblem
                </p>
                <h2 className="text-3xl font-serif font-semibold text-slate-900 leading-tight">
                  Explore the emblem of {orgSettings.organizationName} in 3D
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Drag to orbit and scroll to zoom to inspect the emblem.
                </p>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => setPavilionMode((mode) => mode === '3d' ? 'photo' : '3d')}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-stone-200 px-3 py-1.5 text-xs font-medium text-slate-600 transition-all duration-200 hover:-translate-y-0.5 hover:border-emerald-700/40 hover:text-slate-900 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 active:scale-[0.98]"
                    >
                      <ImageIcon aria-hidden="true" className="h-3.5 w-3.5" />
                      {pavilionMode === '3d' ? 'Campus Photo' : '3D Emblem'}
                    </button>
                </div>
              </div>

              <div className="lg:col-span-7">
                {pavilionMode === '3d' ? (
                  <Luminaries3DShowcase
                    modelStyle={effectiveTheme.threeDModelStyle}
                    metalFinish={effectiveTheme.threeDMetalFinish}
                    modelUrl={effectiveTheme.threeDModelUrl}
                    themePreset={effectiveTheme.themePreset}
                    accentColor={effectiveTheme.accentColor}
                    allowStyleChanges={false}
                    heightClassName="h-[400px] lg:h-[440px]"
                  />
                ) : (
                  <div
                    className="h-[400px] lg:h-[440px] overflow-hidden border border-stone-200 bg-stone-200"
                    style={{ borderRadius: 'var(--lum-radius-lg)' }}
                  >
                    <EditorialImage
                    src={orgSettings.heroImageUrl}
                      alt="The Luminaries Campus Leadership Hall"
                      className="w-full h-full object-cover"
                      fallbackTitle="The Luminaries Leadership Hall"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* About Us, Mission & Vision */}
      <section id="about" className="border-b border-stone-200 py-24 lum-canvas">
        <div className="max-w-7xl mx-auto px-6">
          <div className="grid grid-cols-1 items-start gap-12 lg:grid-cols-12 lg:gap-16">
            <div data-motion="reveal" className="lg:col-span-5">
              <p className="public-section-kicker mb-4 text-xs font-semibold uppercase tracking-[0.18em] text-amber-800">
                Institutional Identity
              </p>
              <h2 className="mb-6 font-serif text-4xl font-semibold leading-tight text-slate-900 sm:text-5xl">
                Scholarship anchored in accountable service.
              </h2>
              <blockquote className="border-y border-stone-200 py-5 font-serif text-xl italic leading-relaxed text-slate-800">
                “{orgSettings.tagline}”
              </blockquote>

              {(activeFellowCount > 0 || announcements.length > 0) && (
                <div className="mt-8 grid grid-cols-2 gap-3">
                  {activeFellowCount > 0 && (
                    <div className="rounded-xl border border-stone-200 bg-white/70 p-4">
                      <p className="font-mono text-2xl font-semibold tabular-nums text-slate-900">
                        {activeFellowCount}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">Active fellows</p>
                    </div>
                  )}
                  {announcements.length > 0 && (
                    <div className="rounded-xl border border-stone-200 bg-white/70 p-4">
                      <p className="font-mono text-2xl font-semibold tabular-nums text-slate-900">
                        {announcements.length}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">Public releases</p>
                    </div>
                  )}
                </div>
              )}

              {(orgSettings.history || orgSettings.coreValues) && (
                <div className="mt-8 space-y-5 border-t border-stone-200 pt-6">
                    {orgSettings.history && (
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-amber-800">Our History</p>
                        <p className="mt-2 text-sm leading-relaxed text-slate-600 whitespace-pre-line">{orgSettings.history}</p>
                      </div>
                    )}
                    {orgSettings.coreValues && (
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-amber-800">Core Values</p>
                        <p className="mt-2 text-sm leading-relaxed text-slate-600 whitespace-pre-line">{orgSettings.coreValues}</p>
                      </div>
                    )}
                </div>
              )}
            </div>

            <div data-motion="reveal" data-motion-delay="1" className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:col-span-7 lg:gap-6">
              <div
                onMouseMove={handleCardMouseMove}
                onMouseLeave={handleCardMouseLeave}
                className="reactive-card rounded-2xl border border-stone-200 bg-white p-7 shadow-sm"
              >
                <p className="mb-4 text-xs font-semibold uppercase tracking-[0.18em] text-amber-800">
                  Our Mission
                </p>
                <p className="text-base leading-7 text-slate-700">
                  {orgSettings.mission}
                </p>
              </div>
              <div
                onMouseMove={handleCardMouseMove}
                onMouseLeave={handleCardMouseLeave}
                className="reactive-card rounded-2xl border border-stone-200 bg-white p-7 shadow-sm"
              >
                <p className="mb-4 text-xs font-semibold uppercase tracking-[0.18em] text-amber-800">
                  Our Vision
                </p>
                <p className="text-base leading-7 text-slate-700">
                  {orgSettings.vision}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Organizational Showcase & Activities */}
      {effectiveTheme.showShowcaseSection && (
        <section id="showcase" data-motion="reveal" className="border-b border-stone-200 bg-white py-24">
          <div className="max-w-7xl mx-auto px-6">
            <div className="mb-12 flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
              <div>
                <p className="public-section-kicker mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-amber-800">
                  Organizational Showcase
                </p>
                <h2 className="font-serif text-4xl font-semibold text-slate-900 sm:text-5xl">
                  Activities & Verified Accomplishments
                </h2>
                <p className="mt-4 max-w-2xl text-base leading-7 text-slate-600">{orgSettings.showcaseDescription}</p>
              </div>

              <div
                role="group"
                aria-label="Filter activities"
                className="inline-flex self-start items-center gap-1 rounded-full border border-stone-200 bg-stone-100 p-1 shadow-sm"
              >
                {(['all', 'upcoming', 'completed'] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setActivityFilter(status)}
                    aria-pressed={activityFilter === status}
                    className={`min-h-11 whitespace-nowrap rounded-full px-4 text-xs font-semibold capitalize transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 ${
                      activityFilter === status
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:bg-white/70 hover:text-slate-900'
                    }`}
                  >
                    {status === 'all' ? 'All Initiatives' : status}
                  </button>
                ))}
              </div>
            </div>

            {collectionsLoading ? (
              <p className="rounded-2xl border border-stone-200 bg-[#F8F7F4] p-8 text-base text-slate-600">
                Loading published website content...
              </p>
            ) : collectionsLoadError ? (
              <p role="status" className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
                {collectionsLoadError}
              </p>
            ) : filteredActivities.length === 0 ? (
              <div className="public-site-empty-state mx-auto max-w-3xl rounded-2xl border border-dashed border-stone-300 bg-[#F8F7F4] px-6 py-12 text-center sm:px-10">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-white text-emerald-800 shadow-sm">
                  <ImageIcon aria-hidden="true" className="h-5 w-5" />
                </div>
                <h3 className="mt-5 font-serif text-2xl font-semibold text-slate-900">
                  {activities.length > 0
                    ? `No ${activityFilter} initiatives to show`
                    : 'No published activities yet'}
                </h3>
                <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-slate-600">
                  {activities.length > 0
                    ? 'Choose another filter to see more organizational work.'
                    : 'Published accomplishments and activities will appear here.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
                {filteredActivities.map((act) => (
                  <button
                    key={act.id}
                    type="button"
                    onMouseMove={handleCardMouseMove}
                    onMouseLeave={handleCardMouseLeave}
                    onClick={() => setSelectedActivity(act)}
                    className="reactive-card group cursor-pointer overflow-hidden rounded-2xl border border-stone-200 bg-[#F8F7F4] text-left transition duration-200 hover:-translate-y-1 hover:border-emerald-700/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
                  >
                    <div className="aspect-[4/3] overflow-hidden border-b border-stone-200 bg-stone-100">
                      <EditorialImage
                        src={act.imageUrl}
                        alt={act.title}
                        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                        fallbackTitle={act.title}
                      />
                    </div>
                    <div className="flex h-full flex-col justify-between p-6">
                      <div>
                        <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span>{act.category}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{act.date}</span>
                          <span aria-hidden="true">·</span>
                          <span className="capitalize">{act.status}</span>
                        </div>
                        <h3 className="mb-2 font-serif text-xl font-semibold leading-snug text-slate-900">
                          {act.title}
                        </h3>
                        <p className="line-clamp-3 text-sm leading-6 text-slate-600">
                          {act.description}
                        </p>
                      </div>
                      <div className="mt-5 flex items-center justify-between gap-3 border-t border-stone-200/80 pt-4 text-xs text-slate-600">
                        <span className="font-semibold text-slate-900">{act.impactMetric}</span>
                        <span className="text-right">Lead: {act.leadOfficer}</span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      <section id="constitution-bylaws" data-motion="reveal" className="border-b border-stone-200 bg-[#F8F7F4] py-20">
        <div className="mx-auto max-w-7xl px-6">
          <p className="public-section-kicker mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-amber-800">Organizational Governance</p>
          <h2 className="mb-4 font-serif text-4xl font-semibold text-slate-900 sm:text-5xl">Constitution & Bylaws</h2>
          <p className="mb-8 max-w-2xl text-sm leading-6 text-slate-600">
            Read the official governing documents published by The Luminaries.
          </p>
          {governanceDocuments.length ? (
            <div className="grid gap-3 md:grid-cols-2">
              {governanceDocuments.map((document, index) => {
                const cardClassName = 'block rounded-2xl border border-stone-200 bg-white p-6 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-md';
                return document.url ? (
                  <a
                    key={document.id}
                    data-motion="reveal"
                    data-motion-delay={index % 2 ? '1' : undefined}
                    href={document.url}
                    target="_blank"
                    rel="noreferrer"
                    className={`${cardClassName} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700`}
                  >
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-800">{document.category}</p>
                    <h3 className="mt-1 font-serif text-xl font-semibold text-slate-900">{document.title}</h3>
                    {document.description && <p className="mt-2 text-sm leading-6 text-slate-600">{document.description}</p>}
                    <span className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
                      Open document <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                    </span>
                  </a>
                ) : (
                  <article
                    key={document.id}
                    data-motion="reveal"
                    data-motion-delay={index % 2 ? '1' : undefined}
                    className={cardClassName}
                  >
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-800">{document.category}</p>
                    <h3 className="mt-1 font-serif text-xl font-semibold text-slate-900">{document.title}</h3>
                    {document.description && <p className="mt-2 text-sm leading-6 text-slate-600">{document.description}</p>}
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="public-site-empty-state flex flex-col items-center rounded-2xl border border-dashed border-stone-300 bg-white px-6 py-12 text-center">
              <div className="public-site-empty-icon flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-800">
                <BookOpen aria-hidden="true" className="h-5 w-5" />
              </div>
              <h3 className="mt-5 font-serif text-2xl font-semibold text-slate-900">
                Governing documents will appear here
              </h3>
              <p className="mt-2 max-w-xl text-sm leading-6 text-slate-600">
                The constitution and bylaws will be available after an authorized administrator publishes them.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Officers & Members Directory */}
      {effectiveTheme.showDirectorySection && (
        <section id="directory" data-motion="reveal" className="border-b border-stone-200 py-24 lum-canvas">
          <div className="max-w-7xl mx-auto px-6">
            <div className="mb-10 flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
              <div>
                <p className="public-section-kicker mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-amber-800">
                  Leadership & Fellowship
                </p>
                <h2 className="font-serif text-4xl font-semibold text-slate-900 sm:text-5xl">
                  Officers & Members Directory
                </h2>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={directorySearch}
                    onChange={(e) => setDirectorySearch(e.target.value)}
                    aria-label="Search officers and members by name or department"
                    placeholder="Search name or department..."
                    className="min-h-11 w-full rounded-xl border border-stone-200 bg-white py-2 pl-9 pr-3.5 text-sm focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 sm:w-64"
                  />
                </div>

                <div
                  role="group"
                  aria-label="Filter directory"
                  className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-white p-1 shadow-sm"
                >
                  {(
                    [
                      ['all', 'All'],
                      ['leadership', 'Council'],
                      ['officer', 'Officers'],
                      ['member', 'Members'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setDirectoryFilter(key)}
                      aria-pressed={directoryFilter === key}
                      className={`min-h-11 whitespace-nowrap rounded-full px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 ${
                        directoryFilter === key
                          ? 'text-white shadow-sm'
                          : 'text-slate-600 hover:bg-stone-100 hover:text-slate-900'
                      }`}
                      style={
                        directoryFilter === key
                          ? { backgroundColor: effectiveTheme.accentColor }
                          : undefined
                      }
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {filteredDirectory.length === 0 ? (
              <div className="public-site-empty-state mx-auto flex max-w-3xl flex-col items-center rounded-2xl border border-dashed border-stone-300 bg-white/70 px-6 py-12 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-800">
                  <Users aria-hidden="true" className="h-5 w-5" />
                </div>
                <h3 className="mt-5 font-serif text-2xl font-semibold text-slate-900">
                  {collectionsLoading
                    ? 'Loading directory'
                    : collectionsLoadError
                      ? 'Directory unavailable'
                      : directory.length === 0
                        ? 'No public profiles yet'
                        : 'No matching profiles'}
                </h3>
                <p role={collectionsLoadError ? 'status' : undefined} className="mt-2 max-w-xl text-sm leading-6 text-slate-600">
                  {collectionsLoading
                    ? 'Published officers and members will appear here.'
                    : collectionsLoadError
                      ? collectionsLoadError
                      : directory.length === 0
                        ? 'Authorized administrators can publish officer and member profiles here.'
                        : 'Try another filter or search term to find a profile.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
                {filteredDirectory.map((member) => (
                  <div
                    key={member.id}
                    onMouseMove={handleCardMouseMove}
                    onMouseLeave={handleCardMouseLeave}
                    className="reactive-card flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-6 shadow-sm"
                  >
                    <div>
                      <div className="flex items-start gap-4 mb-4">
                        {member.avatarUrl ? (
                          <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-stone-200">
                            <EditorialImage
                              src={member.avatarUrl}
                              alt={member.fullName}
                              className="w-full h-full object-cover"
                              fallbackTitle={member.fullName}
                            />
                          </div>
                        ) : (
                          <div
                            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl font-serif text-lg font-semibold text-white"
                            style={{ backgroundColor: effectiveTheme.accentColor }}
                          >
                            {member.fullName
                              .split(' ')
                              .map((p) => p[0])
                              .slice(0, 2)
                              .join('')}
                          </div>
                        )}
                        <div className="min-w-0">
                          <h3 className="text-base font-semibold text-slate-900 truncate">
                            {member.fullName}
                          </h3>
                          <p className="text-xs font-medium text-amber-800 mt-0.5">
                            {member.officerPosition || ROLE_LABELS[member.role]}
                          </p>
                          <p className="text-xs text-slate-500 mt-1 truncate">
                            {member.department} · {member.yearLevel}
                          </p>
                        </div>
                      </div>
                      <p className="text-sm text-slate-600 leading-relaxed">{member.bio}</p>
                    </div>
                    <div className="mt-5 pt-3 border-t border-stone-200/80 flex items-center justify-between text-xs text-slate-500">
                      <span>{ROLE_LABELS[member.role]}</span>
                      <span className="font-mono tabular-nums">{member.joinedTerm}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Public Announcements & Memoranda */}
      {effectiveTheme.showAnnouncementsSection && (
        <section id="announcements" data-motion="reveal" className="border-b border-stone-200 bg-white py-24">
          <div className="max-w-7xl mx-auto px-6">
            <div className="mb-10">
              <p className="public-section-kicker mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-amber-800">
                Official Secretariat Releases
              </p>
              <h2 className="font-serif text-4xl font-semibold text-slate-900 sm:text-5xl">
                Announcements & Public Memoranda
              </h2>
              <p className="mt-4 max-w-2xl text-base leading-7 text-slate-600">{orgSettings.newsDescription}</p>
            </div>

            <div
              className="overflow-hidden rounded-2xl border border-stone-200 bg-[#F8F7F4] shadow-sm"
            >
              {collectionsLoading ? (
                <p className="p-8 text-base text-slate-600">Loading published announcements and memoranda...</p>
              ) : collectionsLoadError ? (
                <p role="status" className="p-8 text-sm text-red-800">{collectionsLoadError}</p>
              ) : announcements.length === 0 ? (
                <div className="public-site-empty-state flex flex-col items-center px-6 py-12 text-center">
                  <div className="public-site-empty-icon flex h-12 w-12 items-center justify-center rounded-full bg-white text-emerald-800 shadow-sm">
                    <Megaphone aria-hidden="true" className="h-5 w-5" />
                  </div>
                  <h3 className="mt-5 font-serif text-2xl font-semibold text-slate-900">
                    No public releases yet
                  </h3>
                  <p className="mt-2 max-w-xl text-sm leading-6 text-slate-600">
                    Official announcements and memoranda will appear here after publication.
                  </p>
                </div>
              ) : announcements.map((ann) => (
                <button
                  key={ann.id}
                  type="button"
                  onClick={() => setSelectedAnnouncement(ann)}
                  aria-label={`Read ${ann.type === 'memorandum' ? 'memorandum' : 'announcement'}: ${ann.title}`}
                  className="flex w-full cursor-pointer flex-col justify-between gap-4 border-b border-stone-200 p-6 text-left transition-colors last:border-b-0 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-700 md:flex-row md:items-center md:gap-8 md:p-7"
                >
                  {ann.imageUrl && (
                    <img src={ann.imageUrl} alt="" loading="lazy" className="mb-2 h-40 w-full rounded-xl object-cover md:mb-0 md:h-24 md:w-40" />
                  )}
                  <div className="max-w-3xl space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-medium text-amber-800 uppercase tracking-wide">
                        {ann.type === 'memorandum' ? ann.memoNumber || 'Memorandum' : 'Announcement'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{ann.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{ann.publishedAt}</span>
                      <span aria-hidden="true">·</span>
                      <span>Issued by {ann.authorName}</span>
                    </div>
                    <h3 className="text-lg font-serif font-semibold text-slate-900">
                      {ann.title}
                    </h3>
                    <p className="line-clamp-2 text-sm leading-6 text-slate-600">{ann.body}</p>
                  </div>
                  <span
                    className="inline-flex min-h-11 shrink-0 items-center gap-1.5 self-start text-xs font-semibold md:self-auto"
                    style={{ color: palette.isDark ? palette.warm : effectiveTheme.accentColor }}
                  >
                    Read Full Release
                    <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                  </span>
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {orgSettings.showStoriesSection && Boolean(siteContent?.stories.length) && (
        <section id="stories" data-motion="reveal" className="border-b border-stone-200 bg-[#F8F7F4] py-24">
          <div className="mx-auto max-w-7xl px-6">
            <p className="public-section-kicker mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-amber-800">News & Stories</p>
            <h2 className="mb-10 font-serif text-4xl font-semibold text-slate-900 sm:text-5xl">Stories from our community</h2>
            <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {siteContent?.stories.map((story) => (
                <article key={story.id} className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm transition duration-200 hover:-translate-y-1 hover:shadow-md">
                  {story.coverImageUrl && <EditorialImage src={story.coverImageUrl} alt={story.title} className="aspect-[3/2] w-full object-cover" />}
                  <div className="space-y-3 p-5">
                    <p className="text-xs font-semibold uppercase tracking-wider text-amber-800">{story.category} · {story.publishedAt}</p>
                    <h3 className="font-serif text-xl font-semibold text-slate-900">{story.title}</h3>
                    <p className="text-sm leading-relaxed text-slate-600">{story.summary}</p>
                    <details>
                      <summary className="cursor-pointer text-xs font-semibold text-emerald-800">Read story</summary>
                      <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-slate-600">{story.body}</p>
                    </details>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>
      )}

      {orgSettings.showDocumentsSection && Boolean(siteContent?.documents.some((document) => !isGovernanceDocument(document))) && (
        <section id="documents" data-motion="reveal" className="border-b border-stone-200 bg-white py-24">
          <div className="mx-auto max-w-7xl px-6">
            <p className="public-section-kicker mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-amber-800">Public Records</p>
            <h2 className="mb-8 font-serif text-4xl font-semibold text-slate-900 sm:text-5xl">Public documents</h2>
            <div className="grid gap-3 md:grid-cols-2">
              {siteContent?.documents.filter((document) => !isGovernanceDocument(document)).map((document) => (
                <a key={document.id} href={document.url} target="_blank" rel="noreferrer" className="rounded-2xl border border-stone-200 bg-[#F8F7F4] p-6 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:bg-white hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-800">{document.category}</p>
                  <h3 className="mt-1 font-serif text-lg font-semibold text-slate-900">{document.title}</h3>
                  <p className="mt-2 text-sm text-slate-600">{document.description}</p>
                </a>
              ))}
            </div>
          </div>
        </section>
      )}

      {orgSettings.showFinancialHighlightsSection && Boolean(siteContent?.financialHighlights.length) && (
        <section id="financial-highlights" data-motion="reveal" className="border-b border-stone-200 bg-[#F8F7F4] py-24">
          <div className="mx-auto max-w-7xl px-6">
            <p className="public-section-kicker mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-amber-800">Public Stewardship</p>
            <h2 className="mb-8 font-serif text-4xl font-semibold text-slate-900 sm:text-5xl">Financial highlights</h2>
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {siteContent?.financialHighlights.map((item) => (
                <article key={item.id} className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
                  <p className="text-xs text-slate-500">{item.period}</p>
                  <h3 className="mt-1 font-serif text-lg font-semibold text-slate-900">{item.title}</h3>
                  <p className="mt-3 font-mono text-2xl font-semibold text-emerald-800">
                    ₱{item.amount.toLocaleString('en-PH', { maximumFractionDigits: 2 })}
                  </p>
                  <p className="mt-2 text-sm text-slate-600">{item.description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Contact Information & Inquiry Form */}
      <section id="contact" data-motion="reveal" className="py-24 lum-canvas">
        <div className="max-w-7xl mx-auto px-6">
          <div className="grid grid-cols-1 items-start gap-12 lg:grid-cols-12 lg:gap-16">
            <div className="lg:col-span-5 space-y-6">
              <div>
                <p className="public-section-kicker mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-amber-800">
                  Secretariat Contact
                </p>
                <h2 className="mb-4 font-serif text-4xl font-semibold text-slate-900 sm:text-5xl">
                  Connect with {orgSettings.organizationName}
                </h2>
                <p className="text-base leading-7 text-slate-600">
                  Reach the Executive Council and Faculty Adviser for institutional partnerships, academic inquiries, or membership verification.
                </p>
              </div>

              <div className="space-y-4 pt-2 text-sm leading-6 text-slate-700">
                <div className="flex items-start gap-3">
                  <MapPin className="w-4 h-4 text-amber-800 shrink-0 mt-1" />
                  <span>{orgSettings.officeLocation}</span>
                </div>
                <div className="flex items-start gap-3">
                  <Calendar className="w-4 h-4 text-amber-800 shrink-0 mt-1" />
                  <span>{orgSettings.officeHours}</span>
                </div>
                <div className="flex items-start gap-3">
                  <Mail className="w-4 h-4 text-amber-800 shrink-0 mt-1" />
                  <span>{orgSettings.contactEmail}</span>
                </div>
                <div className="flex items-start gap-3">
                  <Phone className="w-4 h-4 text-amber-800 shrink-0 mt-1" />
                  <span className="font-mono tabular-nums">{orgSettings.contactPhone}</span>
                </div>
              </div>
            </div>

            <div
              className="rounded-2xl border border-stone-200 bg-white p-6 shadow-[0_20px_60px_-40px_rgba(15,23,42,0.35)] sm:p-8 lg:col-span-7"
            >
              <h3 className="mb-5 font-serif text-2xl font-semibold text-slate-900">
                Send an Official Inquiry
              </h3>

              {contactSent && (
                <div role="status" className="mb-5 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-900">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>Inquiry received by {orgSettings.organizationName} Secretariat.</span>
                </div>
              )}
              {contactError && (
                <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                  {contactError}
                </div>
              )}

              <form onSubmit={handleContactSubmit} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Your Name</label>
                    <input
                      type="text"
                      required
                      autoComplete="name"
                      value={contactName}
                      onChange={(e) => setContactName(e.target.value)}
                      placeholder="Full Name"
                      className="min-h-12 w-full rounded-xl border border-stone-200 bg-[#F8F7F4] px-4 py-3 text-base focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Email Address</label>
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      placeholder="you@school.edu"
                      className="min-h-12 w-full rounded-xl border border-stone-200 bg-[#F8F7F4] px-4 py-3 text-base focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Subject</label>
                  <input
                    type="text"
                    required
                    value={contactSubject}
                    onChange={(e) => setContactSubject(e.target.value)}
                    placeholder="Academic Partnership / Membership Question"
                    className="min-h-12 w-full rounded-xl border border-stone-200 bg-[#F8F7F4] px-4 py-3 text-base focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Message</label>
                  <textarea
                    rows={4}
                    required
                    value={contactMessage}
                    onChange={(e) => setContactMessage(e.target.value)}
                    placeholder="Write your message to the organization..."
                    className="w-full rounded-xl border border-stone-200 bg-[#F8F7F4] px-4 py-3 text-base focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                  />
                </div>
                <button
                  type="submit"
                  disabled={sendingContact}
                  className="inline-flex min-h-12 items-center gap-2 rounded-full px-6 text-sm font-semibold text-white transition duration-200 hover:-translate-y-0.5 hover:opacity-95 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
                  style={{
                    backgroundColor: effectiveTheme.accentColor,
                  }}
                >
                  <Send className="w-4 h-4" />
                  {sendingContact ? 'Sending...' : 'Submit Inquiry'}
                </button>
              </form>
            </div>
          </div>
        </div>
      </section>
      </main>

      <footer
        data-motion="reveal"
        className="border-t py-10 text-emerald-50"
        style={{
          backgroundColor: palette.heroDark ? palette.sidebarBg : '#0C3529',
          borderColor: 'rgba(255,255,255,0.12)',
        }}
      >
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-7 px-6 md:flex-row md:items-center">
          <div>
            <div className="inline-flex items-center gap-3 text-base font-serif font-bold text-white">
              {orgSettings.logoUrl
                ? <EditorialImage src={orgSettings.logoUrl} alt="" className="h-9 w-9 rounded-lg object-cover" />
                : <LuminariesCrest className="h-9 w-9 rounded-lg" />}
              {orgSettings.organizationName}
            </div>
            <p className="mt-2 text-xs text-emerald-100/70">{orgSettings.tagline}</p>
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-xs text-emerald-50/80">
            {navItems.map((item) => (
              <a key={`footer-${item.id}`} href={item.href} className="rounded-sm transition-colors hover:text-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300">
                {item.label}
              </a>
            ))}
            <a href="/admin" className="rounded-sm transition-colors hover:text-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300">Admin portal</a>
          </div>
          <p className="max-w-sm text-xs leading-5 text-emerald-100/60">
            {siteContent?.footerText || `© ${new Date().getFullYear()} ${orgSettings.organizationName}. All rights reserved.`}
          </p>
        </div>
      </footer>

      {/* Activity Detail Modal */}
      {selectedActivity && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-stone-200 bg-white shadow-2xl">
            <div className="aspect-16/9 bg-stone-100 relative">
              <EditorialImage
                src={selectedActivity.imageUrl}
                alt={selectedActivity.title}
                className="w-full h-full object-cover"
              />
              <button
                type="button"
                onClick={() => setSelectedActivity(null)}
                aria-label="Close activity details"
                className="absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full border border-stone-200 bg-white/95 text-slate-900 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>
            <div className="p-6 space-y-3">
              <p className="text-xs text-slate-500">
                {selectedActivity.category} · {selectedActivity.date} · {selectedActivity.location}
              </p>
              <h3 className="text-2xl font-serif font-semibold text-slate-900">
                {selectedActivity.title}
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">{selectedActivity.description}</p>
              <div className="pt-3 border-t border-stone-100 flex items-center justify-between text-xs text-slate-600">
                <span>Outcome: <strong className="text-slate-900">{selectedActivity.impactMetric}</strong></span>
                <span>Lead Officer: {selectedActivity.leadOfficer}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Announcement Reader Modal */}
      {selectedAnnouncement && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
          <div className="relative max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-stone-200 bg-white p-6 shadow-2xl sm:p-8">
            <button
              type="button"
              onClick={() => setSelectedAnnouncement(null)}
              aria-label="Close announcement details"
              className="absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full border border-stone-200 bg-white text-slate-500 shadow-sm hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
            >
              <X aria-hidden="true" className="h-5 w-5" />
            </button>
            <p className="text-xs font-medium text-amber-800 uppercase tracking-wide mb-2">
              {selectedAnnouncement.type === 'memorandum'
                ? selectedAnnouncement.memoNumber || 'Official Memorandum'
                : 'Official Announcement'}{' '}
              · {selectedAnnouncement.category}
            </p>
            <h3 className="text-2xl font-serif font-semibold text-slate-900 mb-3">
              {selectedAnnouncement.title}
            </h3>
            <p className="text-xs text-slate-500 pb-4 border-b border-stone-200 mb-5">
              Published {selectedAnnouncement.publishedAt} · Issued by {selectedAnnouncement.authorName} ({selectedAnnouncement.authorRole})
            </p>
            <div className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
              {selectedAnnouncement.body}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
