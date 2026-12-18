import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
} from '../../lib/dataApi';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Database,
  DollarSign,
  Megaphone,
  Plus,
  Trophy,
  UserCheck,
  Users,
  Vote,
  Wallet,
} from 'lucide-react';
import { db, handleDataApiError, OperationType } from '../../lib/dataApi';
import {
  seedOrganizationWorkspace,
} from '../../lib/seedData';
import { useAuth } from '../../context/AuthContext';
import {
  type ActivityLogItem,
  type ActivityRecord,
  type AnnouncementItem,
  type FinancialTransaction,
  formatCurrency,
  formatTimestamp,
  hasModuleWritePermission,
  hasWebsiteManagementPermission,
  type InventoryItem,
  MembershipStatus,
  type PollItem,
  ROLE_LABELS,
  UserRole,
  type UserProfile,
  type WorkspaceModule,
} from '../../types';
import { CategoryBreakdownChart, FinancialTrendChart } from '../Charts';

interface DashboardOverviewProps {
  onNavigate: (mod: WorkspaceModule) => void;
}

export function DashboardOverview({ onNavigate }: DashboardOverviewProps) {
  const { profile, orgSettings, effectiveTheme, refreshOrgSettings } = useAuth();

  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [seedMessage, setSeedMessage] = useState('');

  const [members, setMembers] = useState<UserProfile[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [activities, setActivities] = useState<ActivityRecord[]>([]);
  const [transactions, setTransactions] = useState<FinancialTransaction[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [polls, setPolls] = useState<PollItem[]>([]);
  const [logs, setLogs] = useState<ActivityLogItem[]>([]);

  const [carouselIdx, setCarouselIdx] = useState(0);
  const [highlightSlideOffset, setHighlightSlideOffset] = useState(0);

  const loadDashboard = async () => {
    if (!profile) return;
    setLoading(true);
    try {
      const canReadRoster = hasModuleWritePermission(profile, 'members');
      const canReadLogs =
        profile.role === UserRole.PRINCIPAL ||
        profile.role === UserRole.ADVISER ||
        profile.role === UserRole.ORG_ADMIN ||
        profile.role === UserRole.OFFICER;

      const [annSnap, actSnap, txSnap, invSnap, pollSnap, dirSnap] = await Promise.all([
        getDocs(query(collection(db, 'announcements'), orderBy('publishedAt', 'desc'), limit(6))),
        getDocs(query(collection(db, 'activities'), limit(10))),
        getDocs(query(collection(db, 'transactions'), orderBy('date', 'desc'), limit(40))),
        getDocs(query(collection(db, 'inventory'), limit(50))),
        getDocs(query(collection(db, 'polls'), limit(20))),
        getDocs(query(collection(db, 'directory'), limit(50))),
      ]);

      setAnnouncements(
        annSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AnnouncementItem, 'id'>) })),
      );
      setActivities(
        actSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ActivityRecord, 'id'>) })),
      );
      setTransactions(
        txSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FinancialTransaction, 'id'>) })),
      );
      setInventory(
        invSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InventoryItem, 'id'>) })),
      );
      setPolls(
        pollSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PollItem, 'id'>) })),
      );

      if (canReadRoster) {
        const usersSnap = await getDocs(query(collection(db, 'users'), limit(100)));
        setMembers(
          usersSnap.docs
            .map((d) => d.data() as UserProfile)
            .filter((member) => typeof member.username === 'string' && typeof member.authVersion === 'number'),
        );
      } else {
        setMembers(
          dirSnap.docs.map((d) => {
            const data = d.data();
            return {
              uid: d.id,
              username: '',
              displayName: data.fullName,
              role: data.role,
              membershipStatus: data.membershipStatus,
              officerPosition: data.officerPosition,
              officerPermissions: [],
              department: data.department,
              yearLevel: data.yearLevel,
              phone: '',
              bio: data.bio,
              authVersion: 0,
            } as UserProfile;
          }),
        );
      }

      if (canReadLogs) {
        const logsSnap = await getDocs(
          query(collection(db, 'activityLogs'), orderBy('createdAt', 'desc'), limit(8)),
        );
        setLogs(
          logsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ActivityLogItem, 'id'>) })),
        );
      }
    } catch (error) {
      handleDataApiError(error, OperationType.LIST, 'dashboard_overview');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDashboard();
  }, [profile?.uid]);

  const metrics = useMemo(() => {
    const activeMembers = members.filter((m) => m.membershipStatus === MembershipStatus.ACTIVE);
    const activeOfficers = activeMembers.filter(
      (m) =>
        m.role === UserRole.OFFICER ||
        m.role === UserRole.ORG_ADMIN ||
        m.role === UserRole.ADVISER ||
        m.role === UserRole.PRINCIPAL,
    );
    const pendingCount = members.filter((m) => m.membershipStatus === MembershipStatus.PENDING).length;

    const totalIncome = transactions
      .filter((t) => t.type === 'income')
      .reduce((acc, t) => acc + t.amount, 0);
    const totalExpense = transactions
      .filter((t) => t.type === 'expense')
      .reduce((acc, t) => acc + t.amount, 0);
    const balance = totalIncome - totalExpense;

    const lowStockCount = inventory.filter((item) => item.quantity <= item.minThreshold).length;
    const totalUnits = inventory.reduce((acc, item) => acc + item.quantity, 0);

    const activePolls = polls.filter((p) => p.status === 'active').length;
    const totalBallots = polls.reduce((acc, p) => acc + (p.totalVotes || 0), 0);

    return {
      totalRegistered: members.length,
      totalMembers: activeMembers.length,
      activeOfficers: activeOfficers.length,
      pendingCount,
      totalIncome,
      totalExpense,
      balance,
      lowStockCount,
      totalUnits,
      activePolls,
      totalBallots,
    };
  }, [members, transactions, inventory, polls]);

  const monthlyFinancialData = useMemo(() => {
    const buckets = new Map<string, { income: number; expense: number }>();
    for (const tx of transactions) {
      const key = (tx.date || '').slice(0, 7) || '2026-12';
      const curr = buckets.get(key) || { income: 0, expense: 0 };
      if (tx.type === 'income') curr.income += tx.amount;
      else curr.expense += tx.amount;
      buckets.set(key, curr);
    }
    return Array.from(buckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-6)
      .map(([label, vals]) => ({ label, ...vals }));
  }, [transactions]);

  const fundDistribution = useMemo(() => {
    const colors = ['#059669', '#D97706', '#0F766E', '#334155'];
    const map = new Map<string, number>();
    for (const tx of transactions) {
      const curr = map.get(tx.fundName) || 0;
      map.set(tx.fundName, curr + (tx.type === 'income' ? tx.amount : 0));
    }
    return Array.from(map.entries()).map(([label, value], i) => ({
      label,
      value,
      color: colors[i % colors.length],
    }));
  }, [transactions]);

  const highlights = useMemo(() => {
    const flagged = transactions.filter((t) => t.isHighlight);
    return flagged.length > 0 ? flagged : transactions.slice(0, 3);
  }, [transactions]);

  const slideshowActivities = useMemo(
    () => activities,
    [activities],
  );

  const visibleHighlights = useMemo(() => {
    if (slideshowActivities.length <= 4) return slideshowActivities;
    const out: ActivityRecord[] = [];
    for (let i = 0; i < 4; i++) {
      out.push(slideshowActivities[(highlightSlideOffset + i) % slideshowActivities.length]);
    }
    return out;
  }, [slideshowActivities, highlightSlideOffset]);

  const handleSeedWorkspace = async () => {
    if (!profile) return;
    setSeeding(true);
    setSeedMessage('');
    try {
      await seedOrganizationWorkspace(profile.uid, profile.displayName);
      await refreshOrgSettings();
      await loadDashboard();
      setSeedMessage('Organization baseline records initialized across all modules.');
    } catch (err) {
      setSeedMessage(err instanceof Error ? err.message : 'Unable to seed workspace.');
    } finally {
      setSeeding(false);
    }
  };

  const canManageWebsite = hasWebsiteManagementPermission(profile);
  const firstName = (profile?.displayName || 'Member').trim().split(/\s+/)[0];

  return (
    <div className="space-y-7">
      {/* Greeting Header matching Reference Dashboard */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold tracking-tight text-slate-900">
            Welcome, {firstName}
          </h2>
          <p className="text-sm font-medium text-emerald-700 mt-1">
            {profile?.officerPosition || (profile ? ROLE_LABELS[profile.role] : 'Member')} ·{' '}
            {orgSettings.organizationName}
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-500 font-mono">
          <span>{orgSettings.academicTerm}</span>
          {metrics.lowStockCount > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 font-sans font-medium"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              {metrics.lowStockCount} Low Stock
            </button>
          )}
        </div>
      </div>

      {/* Principal Baseline Initializer Banner */}
      {profile?.role === UserRole.PRINCIPAL && !orgSettings.seeded && (
        <div className="p-5 rounded-2xl border border-emerald-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-2xs">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-slate-900">
              Initialize Organization Baseline Records
            </h3>
            <p className="text-xs text-slate-600 max-w-2xl">
              Populate starter directory profiles, sample announcements, an active spring poll, audited ledger entries, and inventory stock so every module is immediately ready for review.
            </p>
          </div>
          <button
            type="button"
            disabled={seeding}
            onClick={handleSeedWorkspace}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white rounded-xl transition-colors whitespace-nowrap shrink-0"
            style={{ backgroundColor: effectiveTheme.accentColor }}
          >
            <Database className="w-3.5 h-3.5" />
            {seeding ? 'Initializing...' : 'Initialize Workspace Data'}
          </button>
        </div>
      )}

      {seedMessage && (
        <div className="p-3.5 text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-xl">
          {seedMessage}
        </div>
      )}

      {/* 6-Card KPI Grid (3x2 on desktop matching Reference Style) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('voting')}
          className="text-left p-5 bg-white border border-[#DCE6E1] rounded-2xl shadow-2xs hover:border-emerald-300 transition-all flex items-center gap-4"
        >
          <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <Vote className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">Active Polls</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-0.5">
              {loading ? '—' : metrics.activePolls}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('finance')}
          className="text-left p-5 bg-white border border-[#DCE6E1] rounded-2xl shadow-2xs hover:border-amber-300 transition-all flex items-center gap-4"
        >
          <div className="w-11 h-11 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">Club Funds</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-0.5 truncate">
              {loading ? '—' : formatCurrency(metrics.balance)}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('membership')}
          className="text-left p-5 bg-white border border-[#DCE6E1] rounded-2xl shadow-2xs hover:border-sky-300 transition-all flex items-center gap-4"
        >
          <div className="w-11 h-11 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">Total Registered</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-0.5">
              {loading ? '—' : metrics.totalRegistered}
            </p>
            <p className="text-[11px] text-slate-400">
              {metrics.pendingCount} pending approvals
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('membership')}
          className="text-left p-5 bg-white border border-[#DCE6E1] rounded-2xl shadow-2xs hover:border-teal-300 transition-all flex items-center gap-4"
        >
          <div className="w-11 h-11 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center shrink-0">
            <UserCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">Active Members</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-0.5">
              {loading ? '—' : metrics.totalMembers}
            </p>
            <p className="text-[11px] text-slate-400">
              {metrics.activeOfficers} active officers
            </p>
          </div>
        </button>

        <button
          type="button"
          disabled={!canManageWebsite}
          onClick={() => onNavigate('website')}
          className="text-left p-5 bg-white border border-[#DCE6E1] rounded-2xl shadow-2xs hover:border-violet-300 transition-all flex items-center gap-4"
        >
          <div className="w-11 h-11 rounded-xl bg-violet-50 text-violet-600 flex items-center justify-center shrink-0">
            <Trophy className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">Accomplishments</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-0.5">
              {loading ? '—' : activities.length}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('voting')}
          className="text-left p-5 bg-white border border-[#DCE6E1] rounded-2xl shadow-2xs hover:border-emerald-300 transition-all flex items-center gap-4"
        >
          <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">Votes Cast</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-0.5">
              {loading ? '—' : metrics.totalBallots}
            </p>
            <p className="text-[11px] text-slate-400">{metrics.activePolls} open polls</p>
          </div>
        </button>
      </div>

      {/* Quick Actions Colorful Gradient Strip */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">Quick Actions</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <button
            type="button"
            onClick={() => onNavigate('announcements')}
            className="text-left p-5 rounded-2xl text-white bg-gradient-to-r from-[#0F9D8A] to-[#0D7A6B] hover:brightness-105 transition-all shadow-sm"
          >
            <Megaphone className="w-5 h-5 mb-2.5 text-white/90" />
            <p className="text-sm font-semibold">Post Announcement</p>
            <p className="text-[11px] text-emerald-100 mt-0.5">Publish notices & memoranda</p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('finance')}
            className="text-left p-5 rounded-2xl text-white bg-gradient-to-r from-[#F59E0B] to-[#D97706] hover:brightness-105 transition-all shadow-sm"
          >
            <DollarSign className="w-5 h-5 mb-2.5 text-white/90" />
            <p className="text-sm font-semibold">Record Transaction</p>
            <p className="text-[11px] text-amber-100 mt-0.5">Update audited club ledger</p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('voting')}
            className="text-left p-5 rounded-2xl text-white bg-gradient-to-r from-[#3B82F6] to-[#2563EB] hover:brightness-105 transition-all shadow-sm"
          >
            <Vote className="w-5 h-5 mb-2.5 text-white/90" />
            <p className="text-sm font-semibold">Open Voting</p>
            <p className="text-[11px] text-sky-100 mt-0.5">Manage ballots & quorum</p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('inventory')}
            className="text-left p-5 rounded-2xl text-white bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] hover:brightness-105 transition-all shadow-sm"
          >
            <Boxes className="w-5 h-5 mb-2.5 text-white/90" />
            <p className="text-sm font-semibold">Inventory & Gear</p>
            <p className="text-[11px] text-violet-100 mt-0.5">{metrics.totalUnits} units tracked</p>
          </button>
        </div>
      </div>

      {/* Club Highlights Slideshow Strip */}
      <div className="bg-white border border-[#DCE6E1] rounded-2xl p-5 shadow-2xs space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Trophy className="w-4 h-4 text-amber-600" />
            <h3 className="text-sm font-semibold text-slate-900">Club Highlights Slideshow</h3>
          </div>
          <div className="flex items-center gap-2">
            {slideshowActivities.length > 4 && (
              <>
                <button
                  type="button"
                  aria-label="Previous club highlight"
                  onClick={() =>
                    setHighlightSlideOffset(
                      (i) => (i - 1 + slideshowActivities.length) % slideshowActivities.length,
                    )
                  }
                  className="p-1.5 rounded-lg border border-stone-200 hover:bg-stone-50 text-slate-600"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label="Next club highlight"
                  onClick={() =>
                    setHighlightSlideOffset((i) => (i + 1) % slideshowActivities.length)
                  }
                  className="p-1.5 rounded-lg border border-stone-200 hover:bg-stone-50 text-slate-600"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </>
            )}
            {canManageWebsite && (
              <button
                type="button"
                onClick={() => onNavigate('website')}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white rounded-lg"
                style={{ backgroundColor: effectiveTheme.accentColor }}
              >
                <Plus className="w-3.5 h-3.5" />
                Manage website
              </button>
            )}
          </div>
        </div>

        {visibleHighlights.length === 0 ? (
          <div className="rounded-xl border border-dashed border-stone-300 bg-stone-50 p-6 text-sm text-slate-600">
            No activities or accomplishments have been added yet.
            {canManageWebsite && (
              <button
                type="button"
                onClick={() => onNavigate('website')}
                className="ml-1 font-semibold text-emerald-800 underline underline-offset-2"
              >
                Add them in Website Management.
              </button>
            )}
          </div>
        ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {visibleHighlights.map((act) => (
            <div
              key={act.id}
              className="group rounded-xl overflow-hidden border border-[#DCE6E1] bg-[#F8FAF9] flex flex-col"
            >
              <div className="relative h-36 overflow-hidden bg-emerald-950">
                {act.imageUrl ? (
                  <img
                    src={act.imageUrl}
                    alt={act.title}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-emerald-100/70">
                    No photograph
                  </div>
                )}
                <span className="absolute top-2.5 left-2.5 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider rounded bg-black/55 text-white backdrop-blur-xs">
                  {act.category}
                </span>
              </div>
              <div className="p-3.5 flex-1 flex flex-col justify-between">
                <div>
                  <p className="text-[11px] font-mono text-emerald-700">{act.date}</p>
                  <h4 className="text-xs font-semibold text-slate-900 mt-1 line-clamp-2 leading-snug">
                    {act.title}
                  </h4>
                </div>
                <p className="text-[11px] text-amber-700 font-medium mt-2 truncate">
                  {act.impactMetric}
                </p>
              </div>
            </div>
          ))}
        </div>
        )}
      </div>

      {/* Financial Highlights Carousel + Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-[#DCE6E1] rounded-2xl p-6 shadow-2xs">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Financial Activity Overview
              </h3>
              <p className="text-xs text-slate-500">Monthly income vs. expenditure</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('finance')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"
            >
              Open Ledger
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <FinancialTrendChart data={monthlyFinancialData} />
        </div>

        <div className="lg:col-span-5 flex flex-col gap-6">
          <div className="bg-gradient-to-br from-[#0E3A2F] via-[#0B2D24] to-[#071F18] text-white rounded-2xl p-6 border border-emerald-900 flex-1 flex flex-col justify-between shadow-sm">
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="text-xs font-semibold tracking-wider uppercase text-amber-400">
                Financial Highlights
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Previous highlight"
                  onClick={() =>
                    setCarouselIdx((i) =>
                      highlights.length ? (i - 1 + highlights.length) % highlights.length : 0,
                    )
                  }
                  className="p-1 rounded border border-white/15 hover:bg-white/10"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Next highlight"
                  onClick={() =>
                    setCarouselIdx((i) => (highlights.length ? (i + 1) % highlights.length : 0))
                  }
                  className="p-1 rounded border border-white/15 hover:bg-white/10"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {highlights[carouselIdx] ? (
              <div>
                <p className="text-xs text-emerald-200/80 font-mono tabular-nums">
                  {highlights[carouselIdx].referenceNumber || 'AUDITED'} ·{' '}
                  {highlights[carouselIdx].date}
                </p>
                <h4 className="text-lg font-serif font-medium mt-1 text-white">
                  {highlights[carouselIdx].title}
                </h4>
                <p className="font-mono tabular-nums text-2xl font-semibold mt-2 text-amber-300">
                  {highlights[carouselIdx].type === 'income' ? '+' : '-'}
                  {formatCurrency(highlights[carouselIdx].amount)}
                </p>
                <p className="text-xs text-emerald-100/80 mt-2 line-clamp-2">
                  {highlights[carouselIdx].description}
                </p>
              </div>
            ) : (
              <p className="text-sm text-emerald-200/75">No highlighted financial records yet.</p>
            )}

            <div className="mt-4 pt-3 border-t border-white/10 flex items-center justify-between text-xs text-emerald-100/75">
              <span>Income: {formatCurrency(metrics.totalIncome)}</span>
              <span>Expenses: {formatCurrency(metrics.totalExpense)}</span>
            </div>
          </div>

          <div className="bg-white border border-[#DCE6E1] rounded-2xl p-6 shadow-2xs">
            <h3 className="text-sm font-semibold text-slate-900 mb-4">
              Income by Organizational Fund
            </h3>
            <CategoryBreakdownChart slices={fundDistribution} />
          </div>
        </div>
      </div>

      {/* Recent Announcements, Activities, & Audit Trail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 bg-white border border-[#DCE6E1] rounded-2xl p-6 shadow-2xs">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-slate-900">Recent Announcements</h3>
            <button
              type="button"
              onClick={() => onNavigate('announcements')}
              className="text-xs font-semibold text-emerald-700 hover:underline"
            >
              View All
            </button>
          </div>
          {announcements.length === 0 ? (
            <p className="text-sm text-slate-500 py-6">No announcements published yet.</p>
          ) : (
            <div className="divide-y divide-stone-100">
              {announcements.slice(0, 4).map((ann) => (
                <div key={ann.id} className="py-3 first:pt-0 last:pb-0">
                  <p className="text-xs text-slate-500">
                    {ann.type === 'memorandum' ? ann.memoNumber || 'Memo' : ann.category} ·{' '}
                    <span className="font-mono tabular-nums">{ann.publishedAt}</span>
                  </p>
                  <p className="text-sm font-medium text-slate-900 mt-0.5 line-clamp-2">
                    {ann.title}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-4 bg-white border border-[#DCE6E1] rounded-2xl p-6 shadow-2xs">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-slate-900">Organizational Activities</h3>
            {canManageWebsite && (
              <button
                type="button"
                onClick={() => onNavigate('website')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"
              >
                <Plus className="w-3.5 h-3.5" />
                Manage
              </button>
            )}
          </div>
          {activities.length === 0 ? (
            <p className="text-sm text-slate-500 py-6">No activities recorded yet.</p>
          ) : (
            <div className="divide-y divide-stone-100">
              {activities.slice(0, 4).map((act) => (
                <div key={act.id} className="py-3 first:pt-0 last:pb-0">
                  <p className="text-xs text-slate-500">
                    {act.category} · <span className="font-mono tabular-nums">{act.date}</span> ·{' '}
                    <span className="capitalize">{act.status}</span>
                  </p>
                  <p className="text-sm font-medium text-slate-900 mt-0.5">{act.title}</p>
                  <p className="text-xs text-amber-800 mt-0.5">{act.impactMetric}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-4 bg-white border border-[#DCE6E1] rounded-2xl p-6 shadow-2xs">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-slate-900">Administrative Audit Log</h3>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="text-xs font-semibold text-emerald-700 hover:underline"
            >
              Details
            </button>
          </div>
          {logs.length === 0 ? (
            <div className="text-sm text-slate-500 py-6">
              {profile?.role === UserRole.MEMBER
                ? `Signed in as ${ROLE_LABELS[profile.role]}. Administrative logs are visible to Council & Officers.`
                : 'No administrative activities logged yet.'}
            </div>
          ) : (
            <div className="divide-y divide-stone-100">
              {logs.slice(0, 5).map((log) => (
                <div key={log.id} className="py-2.5 first:pt-0 last:pb-0">
                  <p className="text-xs text-slate-800 font-medium">{log.summary}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {log.actorName} · {log.module} · {formatTimestamp(log.createdAt)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

    </div>
  );
}
