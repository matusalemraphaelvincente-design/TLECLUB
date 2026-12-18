import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from '../lib/dataApi';
import {
  Bell,
  Boxes,
  Globe,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Settings,
  Users,
  Vote,
  Wallet,
  X,
} from 'lucide-react';
import { db } from '../lib/dataApi';
import { logOut } from '../lib/auth';
import { THEME_PRESETS } from '../lib/theme';
import { useAuth } from '../context/AuthContext';
import {
  isLeadershipRole,
  hasWebsiteManagementPermission,
  type NotificationItem,
  ROLE_LABELS,
  type WorkspaceModule,
} from '../types';
import { LuminariesCrest } from './LuminariesCrest';
import { DashboardOverview } from './workspace/DashboardOverview';
import { AnnouncementsModule } from './workspace/AnnouncementsModule';
import { MembershipModule } from './workspace/MembershipModule';
import { VotingModule } from './workspace/VotingModule';
import { FinanceModule } from './workspace/FinanceModule';
import { InventoryModule } from './workspace/InventoryModule';
import { NotificationsModule } from './workspace/NotificationsModule';
import { ProfileAndSettingsModule } from './workspace/ProfileAndSettingsModule';
import { WebsiteManagementModule } from './workspace/WebsiteManagementModule';

interface WorkspaceShellProps {
  onViewPublicSite: () => void;
}

const NAV_ITEMS: { id: WorkspaceModule; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'overview', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'announcements', label: 'Announcements', icon: Megaphone },
  { id: 'membership', label: 'Members', icon: Users },
  { id: 'voting', label: 'Voting & Polls', icon: Vote },
  { id: 'finance', label: 'Finances', icon: Wallet },
  { id: 'inventory', label: 'Inventory', icon: Boxes },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'settings', label: 'Profile & Settings', icon: Settings },
  { id: 'website', label: 'Website Management', icon: Globe },
];

export function WorkspaceShell({ onViewPublicSite }: WorkspaceShellProps) {
  const { profile, orgSettings, effectiveTheme } = useAuth();
  const [activeModule, setActiveModule] = useState<WorkspaceModule>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const canManageWebsite = hasWebsiteManagementPermission(profile);
  const visibleNavItems = NAV_ITEMS.filter(
    (item) => item.id !== 'website' || canManageWebsite,
  );

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [readIds, setReadIds] = useState<Set<string>>(new Set());

  const palette = THEME_PRESETS[effectiveTheme.themePreset] || THEME_PRESETS.emerald;
  const isEmeraldSidebar = effectiveTheme.themePreset === 'emerald';
  const isDarkSidebar = isEmeraldSidebar || palette.isDark;

  const sidebarStyle: React.CSSProperties = isEmeraldSidebar
    ? {
        background: 'linear-gradient(180deg, #0E3A2F 0%, #092B22 58%, #061E17 100%)',
      }
    : {
        backgroundColor: palette.sidebarBg,
      };

  const loadNotifications = useCallback(async () => {
    if (!profile) return;
    try {
      let loadedNotifs: NotificationItem[] = [];
      if (isLeadershipRole(profile.role)) {
        const snap = await getDocs(
          query(collection(db, 'notifications'), orderBy('createdAt', 'desc'), limit(40)),
        );
        loadedNotifs = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<NotificationItem, 'id'>),
        }));
      } else {
        const [roleSnap, personalSnap] = await Promise.all([
          getDocs(
            query(
              collection(db, 'notifications'),
              where('targetRoles', 'array-contains', profile.role),
              limit(30),
            ),
          ),
          getDocs(
            query(
              collection(db, 'notifications'),
              where('targetUid', '==', profile.uid),
              limit(20),
            ),
          ),
        ]);
        const map = new Map<string, NotificationItem>();
        for (const d of [...roleSnap.docs, ...personalSnap.docs]) {
          map.set(d.id, { id: d.id, ...(d.data() as Omit<NotificationItem, 'id'>) });
        }
        loadedNotifs = Array.from(map.values());
      }

      const readSnap = await getDocs(
        query(collection(db, 'users', profile.uid, 'readNotifications'), limit(120)),
      );
      const nextRead = new Set(readSnap.docs.map((d) => d.id));

      setNotifications(loadedNotifs);
      setReadIds(nextRead);
    } catch (err) {
      console.warn('Notifications fetch note:', err);
    }
  }, [profile]);

  useEffect(() => {
    if (!canManageWebsite && activeModule === 'website') setActiveModule('overview');
  }, [activeModule, canManageWebsite]);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications, activeModule]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !readIds.has(n.id)).length,
    [notifications, readIds],
  );

  const handleMarkRead = async (notifId: string) => {
    if (!profile || readIds.has(notifId)) return;
    setReadIds((prev) => new Set(prev).add(notifId));
    await setDoc(doc(db, 'users', profile.uid, 'readNotifications', notifId), {
      notificationId: notifId,
      readAt: serverTimestamp(),
    });
  };

  const handleMarkAllRead = async () => {
    if (!profile) return;
    const unread = notifications.filter((n) => !readIds.has(n.id));
    if (unread.length === 0) return;
    const batch = writeBatch(db);
    for (const n of unread) {
      batch.set(doc(db, 'users', profile.uid, 'readNotifications', n.id), {
        notificationId: n.id,
        readAt: serverTimestamp(),
      });
    }
    await batch.commit();
    setReadIds((prev) => {
      const next = new Set(prev);
      unread.forEach((n) => next.add(n.id));
      return next;
    });
  };

  const currentModuleTitle =
    visibleNavItems.find((n) => n.id === activeModule)?.label || 'Dashboard';

  const initials = useMemo(() => {
    const parts = (profile?.displayName || 'L').trim().split(/\s+/);
    return parts.slice(0, 2).map((p) => p[0]?.toUpperCase() || '').join('') || 'L';
  }, [profile?.displayName]);

  const renderSidebarNav = (closeMobile?: () => void) => (
    <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
      {visibleNavItems.map((item) => {
        const Icon = item.icon;
        const active = activeModule === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setActiveModule(item.id);
              closeMobile?.();
            }}
            style={
              !isDarkSidebar && active
                ? { backgroundColor: effectiveTheme.accentColor, color: '#FFFFFF' }
                : undefined
            }
            className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-[13px] font-medium rounded-xl transition-all whitespace-nowrap ${
              isDarkSidebar
                ? active
                  ? 'bg-white/15 text-white border border-white/15 shadow-xs'
                  : 'text-emerald-100/80 hover:bg-white/10 hover:text-white border border-transparent'
                : active
                  ? 'text-white'
                  : 'text-slate-600 hover:bg-stone-100 hover:text-slate-900'
            }`}
          >
            <span className="inline-flex items-center gap-3">
              <Icon
                className={`w-4 h-4 shrink-0 ${
                  isDarkSidebar
                    ? active
                      ? 'text-emerald-300'
                      : 'text-emerald-200/70'
                    : ''
                }`}
              />
              <span>{item.label}</span>
            </span>
            {item.id === 'notifications' && unreadCount > 0 && (
              <span
                className={`font-mono tabular-nums text-[11px] font-semibold px-1.5 py-0.5 rounded-md ${
                  isDarkSidebar
                    ? 'bg-amber-400 text-[#06291E]'
                    : active
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-emerald-700 text-white'
                }`}
              >
                {unreadCount}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );

  return (
    <div
      className="min-h-screen flex"
      style={{ backgroundColor: palette.bg, color: palette.ink }}
    >
      {/* Desktop Sidebar */}
      <aside
        style={sidebarStyle}
        className={`hidden lg:flex lg:flex-col w-64 shrink-0 sticky top-0 h-screen ${
          isDarkSidebar ? 'border-r border-white/10 text-white' : 'border-r border-stone-200'
        }`}
      >
        {/* Top Portal Brand */}
        <div
          className={`h-16 px-4 flex items-center gap-3 border-b ${
            isDarkSidebar ? 'border-white/10' : 'border-stone-200'
          }`}
        >
          <LuminariesCrest className="w-9 h-9 rounded-xl border border-emerald-400/30 shadow-xs shrink-0" />
          <div className="min-w-0 leading-tight">
            <p
              className={`font-serif font-bold text-sm tracking-tight truncate ${
                isDarkSidebar ? 'text-white' : 'text-slate-900'
              }`}
            >
              {orgSettings.organizationName}
            </p>
            <p
              className={`text-[11px] font-medium ${
                isDarkSidebar ? 'text-emerald-300' : 'text-emerald-700'
              }`}
            >
              Portal
            </p>
          </div>
        </div>

        {renderSidebarNav()}

        {/* Bottom User Card */}
        {profile && (
          <div
            className={`p-3.5 border-t ${
              isDarkSidebar ? 'border-white/10 bg-black/15' : 'border-stone-200 bg-stone-50/70'
            }`}
          >
            <div className="flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold shrink-0 ${
                    isDarkSidebar
                      ? 'bg-emerald-700/80 text-emerald-100 border border-emerald-400/30'
                      : 'bg-emerald-100 text-emerald-900 border border-emerald-200'
                  }`}
                >
                  {initials}
                </div>
                <div className="min-w-0">
                  <p
                    className={`text-xs font-semibold truncate ${
                      isDarkSidebar ? 'text-white' : 'text-slate-900'
                    }`}
                  >
                    {profile.displayName}
                  </p>
                  <p
                    className={`text-[11px] truncate ${
                      isDarkSidebar ? 'text-emerald-300/90' : 'text-emerald-800'
                    }`}
                  >
                    {profile.officerPosition || ROLE_LABELS[profile.role]}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveModule('notifications')}
                aria-label="Open notifications"
                className={`relative p-1.5 rounded-lg transition-colors shrink-0 ${
                  isDarkSidebar
                    ? 'text-emerald-200 hover:text-white hover:bg-white/10'
                    : 'text-slate-600 hover:bg-stone-200'
                }`}
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-amber-400" />
                )}
              </button>
            </div>

            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={onViewPublicSite}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-lg transition-colors ${
                  isDarkSidebar
                    ? 'bg-white/10 text-emerald-50 border border-white/15 hover:bg-white/15'
                    : 'text-slate-700 bg-white border border-stone-200 hover:bg-stone-50'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                Public Site
              </button>
              <button
                type="button"
                onClick={() => void logOut()}
                aria-label="Sign out"
                title="Sign Out"
                className={`p-1.5 rounded-lg transition-colors ${
                  isDarkSidebar
                    ? 'bg-white/10 text-emerald-100 border border-white/15 hover:bg-red-500/20 hover:text-white'
                    : 'text-slate-600 bg-white border border-stone-200 hover:text-red-700 hover:border-red-200'
                }`}
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside
            style={sidebarStyle}
            className={`relative w-72 max-w-[85vw] h-full flex flex-col z-10 ${
              isDarkSidebar ? 'text-white border-r border-white/10' : 'border-r border-stone-200'
            }`}
          >
            <div
              className={`h-16 px-4 border-b flex items-center justify-between ${
                isDarkSidebar ? 'border-white/10' : 'border-stone-200'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <LuminariesCrest
                  className={`w-6 h-6 shrink-0 ${isDarkSidebar ? 'text-white' : 'text-emerald-800'}`}
                />
                <span className="font-serif font-bold text-base truncate">
                  {orgSettings.organizationName}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className={isDarkSidebar ? 'p-1.5 text-emerald-100' : 'p-1.5 text-slate-500'}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {renderSidebarNav(() => setMobileNavOpen(false))}

            <div
              className={`p-4 border-t flex items-center gap-2 ${
                isDarkSidebar ? 'border-white/10' : 'border-stone-200'
              }`}
            >
              <button
                type="button"
                onClick={onViewPublicSite}
                className={`flex-1 px-3 py-2 text-xs font-medium rounded-lg ${
                  isDarkSidebar
                    ? 'bg-white/10 text-white border border-white/15'
                    : 'border border-stone-200 text-slate-700'
                }`}
              >
                Public Website
              </button>
              <button
                type="button"
                onClick={() => void logOut()}
                className={`px-3 py-2 text-xs font-medium rounded-lg ${
                  isDarkSidebar
                    ? 'bg-red-500/20 text-red-100 border border-red-400/30'
                    : 'text-red-700 border border-red-200'
                }`}
              >
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header
          className="sticky top-0 z-30 h-16 backdrop-blur-md border-b px-6 flex items-center justify-between gap-4"
          style={{
            backgroundColor: palette.isDark ? 'rgba(13, 18, 33, 0.9)' : 'rgba(242, 246, 244, 0.92)',
            borderColor: palette.border,
          }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open workspace navigation"
              className="lg:hidden p-2 text-slate-700 border border-stone-200 bg-white rounded-lg"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="opacity-65 hidden sm:inline">Portal</span>
              <span className="opacity-40 hidden sm:inline">/</span>
              <h1 className="font-serif font-semibold text-lg truncate">
                {currentModuleTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {canManageWebsite && (
              <button
                type="button"
                onClick={() => setActiveModule('website')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-xl shadow-2xs whitespace-nowrap"
              >
                <Globe className="w-3.5 h-3.5 text-emerald-700" />
                <span className="hidden sm:inline">Website Management</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveModule('notifications')}
              className="relative inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-xl shadow-2xs whitespace-nowrap"
            >
              <Bell className="w-4 h-4 text-slate-600" />
              <span className="hidden sm:inline">Alerts</span>
              {unreadCount > 0 && (
                <span
                  className="font-mono tabular-nums text-[11px] font-semibold px-1.5 py-0.5 rounded-md text-white"
                  style={{ backgroundColor: effectiveTheme.accentColor }}
                >
                  {unreadCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={onViewPublicSite}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white rounded-xl shadow-2xs whitespace-nowrap"
              style={{ backgroundColor: effectiveTheme.accentColor }}
            >
              <Globe className="w-3.5 h-3.5" />
              Public Website
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-7xl w-full mx-auto">
          {activeModule === 'overview' && <DashboardOverview onNavigate={setActiveModule} />}
          {activeModule === 'announcements' && <AnnouncementsModule />}
          {activeModule === 'membership' && <MembershipModule />}
          {activeModule === 'voting' && <VotingModule />}
          {activeModule === 'finance' && <FinanceModule />}
          {activeModule === 'inventory' && <InventoryModule />}
          {activeModule === 'notifications' && (
            <NotificationsModule
              notifications={notifications}
              readIds={readIds}
              onMarkRead={handleMarkRead}
              onMarkAllRead={handleMarkAllRead}
              onNavigate={setActiveModule}
            />
          )}
          {activeModule === 'settings' && <ProfileAndSettingsModule />}
          {activeModule === 'website' && canManageWebsite && <WebsiteManagementModule />}
        </main>
      </div>
    </div>
  );
}
