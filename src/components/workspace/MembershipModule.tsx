import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
} from '../../lib/dataApi';
import { Check, KeyRound, Search, Shield, UserCheck, UserX, X } from 'lucide-react';
import { db, handleDataApiError, OperationType } from '../../lib/dataApi';
import { resetMemberPassword } from '../../lib/auth';
import { dispatchNotification, recordActivityLog } from '../../lib/audit';
import { useAuth } from '../../context/AuthContext';
import {
  type DirectoryMember,
  hasModuleWritePermission,
  MembershipStatus,
  OFFICER_PERMISSION_LABELS,
  type OfficerPermission,
  ROLE_LABELS,
  type UserProfile,
  UserRole,
} from '../../types';

const ALL_PERMISSIONS: OfficerPermission[] = [
  'announcements',
  'members',
  'voting',
  'finance',
  'inventory',
  'settings',
];

export function MembershipModule() {
  const { profile } = useAuth();
  const canManageMembers = hasModuleWritePermission(profile, 'members');
  const isPrincipal = profile?.role === UserRole.PRINCIPAL;

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [directoryList, setDirectoryList] = useState<DirectoryMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | MembershipStatus>('all');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');

  const [selectedUser, setSelectedUser] = useState<UserProfile | null>(null);
  const [editRole, setEditRole] = useState<UserRole>(UserRole.MEMBER);
  const [editStatus, setEditStatus] = useState<MembershipStatus>(MembershipStatus.ACTIVE);
  const [editPosition, setEditPosition] = useState('');
  const [editPermissions, setEditPermissions] = useState<OfficerPermission[]>([]);
  const [editWebsiteAccess, setEditWebsiteAccess] = useState(false);
  const [editDepartment, setEditDepartment] = useState('');
  const [editYearLevel, setEditYearLevel] = useState('');
  const [saving, setSaving] = useState(false);
  const [resetPassword, setResetPassword] = useState('');
  const [resetFeedback, setResetFeedback] = useState('');
  const [resettingPassword, setResettingPassword] = useState(false);

  const loadMembership = async () => {
    setLoading(true);
    try {
      if (canManageMembers) {
        const snap = await getDocs(query(collection(db, 'users'), limit(120)));
        setUsers(
          snap.docs
            .map((d) => d.data() as UserProfile)
            .filter((user) => typeof user.username === 'string' && typeof user.authVersion === 'number'),
        );
      } else {
        const dirSnap = await getDocs(query(collection(db, 'directory'), limit(100)));
        setDirectoryList(
          dirSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DirectoryMember, 'id'>) })),
        );
      }
    } catch (error) {
      handleDataApiError(error, OperationType.LIST, canManageMembers ? 'users' : 'directory');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadMembership();
  }, [canManageMembers]);

  const pendingApplicants = useMemo(
    () => users.filter((u) => u.membershipStatus === MembershipStatus.PENDING),
    [users],
  );

  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      if (statusFilter !== 'all' && u.membershipStatus !== statusFilter) return false;
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          u.displayName.toLowerCase().includes(q) ||
          u.username.toLowerCase().includes(q) ||
          u.department.toLowerCase().includes(q) ||
          u.officerPosition.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [users, statusFilter, roleFilter, search]);

  const openManageDrawer = (u: UserProfile) => {
    setSelectedUser(u);
    setEditRole(u.role);
    setEditStatus(u.membershipStatus);
    setEditPosition(u.officerPosition);
    setEditPermissions(u.officerPermissions || []);
    setEditWebsiteAccess(u.officerPermissions?.includes('website') || false);
    setEditDepartment(u.department);
    setEditYearLevel(u.yearLevel);
    setResetPassword('');
    setResetFeedback('');
  };

  const handleQuickApprove = async (applicant: UserProfile, approve: boolean) => {
    if (!profile) return;
    setSaving(true);
    try {
      const nextRole = approve ? UserRole.MEMBER : UserRole.PENDING;
      const nextStatus = approve ? MembershipStatus.ACTIVE : MembershipStatus.SUSPENDED;
      const nextPosition = approve ? 'Active Member' : '';
      await updateDoc(doc(db, 'users', applicant.uid), {
        role: nextRole,
        membershipStatus: nextStatus,
        officerPosition: nextPosition,
        updatedAt: serverTimestamp(),
      });

      if (approve) {
        await dispatchNotification(profile.uid, {
          title: 'Membership Application Approved',
          message: `Welcome to THE LUMINARIES, ${applicant.displayName}. Your active member access is now enabled.`,
          category: 'membership',
          targetRoles: [UserRole.MEMBER],
          targetUid: applicant.uid,
          linkModule: 'overview',
        });
      }

      await recordActivityLog(
        profile,
        approve ? 'APPROVE_MEMBER' : 'DECLINE_MEMBER',
        'membership',
        applicant.uid,
        `${approve ? 'Approved' : 'Suspended'} membership for ${applicant.displayName}`,
      );
      await loadMembership();
    } catch (error) {
      handleDataApiError(error, OperationType.UPDATE, `users/${applicant.uid}`);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveMemberUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !selectedUser) return;
    if (selectedUser.role === UserRole.PRINCIPAL && !isPrincipal) {
      return;
    }

    setSaving(true);
    try {
      const cleanPerms =
        editRole === UserRole.OFFICER
          ? editPermissions
          : editRole === UserRole.PRINCIPAL || editRole === UserRole.ADVISER || editRole === UserRole.ORG_ADMIN
          ? ALL_PERMISSIONS
          : [];

      await updateDoc(doc(db, 'users', selectedUser.uid), {
        role: editRole,
        membershipStatus: editStatus,
        officerPosition: editPosition.trim().slice(0, 100),
        officerPermissions:
          editRole === UserRole.ADVISER && isPrincipal
            ? [...cleanPerms, ...(editWebsiteAccess ? ['website' as const] : [])]
            : cleanPerms,
        department: editDepartment.trim().slice(0, 120),
        yearLevel: editYearLevel.trim().slice(0, 60),
        updatedAt: serverTimestamp(),
      });

      await recordActivityLog(
        profile,
        'UPDATE_MEMBER_ROLE',
        'membership',
        selectedUser.uid,
        `Updated ${selectedUser.displayName} to ${ROLE_LABELS[editRole]} (${editStatus})${
          editRole === UserRole.ADVISER &&
          Boolean(selectedUser.officerPermissions?.includes('website')) !== editWebsiteAccess
            ? editWebsiteAccess
              ? '; granted Website Management access'
              : '; revoked Website Management access'
            : ''
        }`,
      );

      setSelectedUser(null);
      await loadMembership();
    } catch (error) {
      handleDataApiError(error, OperationType.UPDATE, `users/${selectedUser.uid}`);
    } finally {
      setSaving(false);
    }
  };

  const handleResetMemberPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !isPrincipal || !selectedUser || selectedUser.uid === profile.uid) return;

    setResettingPassword(true);
    setResetFeedback('');
    try {
      await resetMemberPassword(selectedUser.username, resetPassword);
      setResetPassword('');
      setResetFeedback('Password reset. Share the temporary password with the member privately.');
      try {
        await recordActivityLog(
          profile,
          'RESET_MEMBER_PASSWORD',
          'membership',
          selectedUser.uid,
          `Reset password for @${selectedUser.username}`,
        );
      } catch (error) {
        setResetFeedback(
          `Password reset, but its activity log could not be saved: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    } catch (error) {
      setResetFeedback(error instanceof Error ? error.message : String(error));
    } finally {
      setResettingPassword(false);
    }
  };

  // Standard Member View (Non-PII Directory Read Only)
  if (!canManageMembers) {
    const filteredPublic = directoryList.filter((m) =>
      search.trim()
        ? m.fullName.toLowerCase().includes(search.toLowerCase()) ||
          m.department.toLowerCase().includes(search.toLowerCase())
        : true,
    );

    return (
      <div className="space-y-6">
        <div className="bg-white border border-stone-200 rounded-xl p-4 flex items-center justify-between gap-4">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search officers & fellow members..."
              className="pl-9 pr-3.5 py-2 text-xs border border-stone-200 rounded-lg bg-[#F8F7F4] w-72"
            />
          </div>
          <p className="text-xs text-slate-500">
            Showing {filteredPublic.length} active directory members
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredPublic.map((m) => (
            <div key={m.id} className="p-5 bg-white border border-stone-200 rounded-xl">
              <p className="text-xs font-medium text-amber-800">{m.officerPosition || ROLE_LABELS[m.role]}</p>
              <h4 className="text-base font-semibold text-slate-900 mt-1">{m.fullName}</h4>
              <p className="text-xs text-slate-500 mt-0.5">
                {m.department} · {m.yearLevel}
              </p>
              <p className="text-sm text-slate-600 mt-3 leading-relaxed">{m.bio}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Pending Registration Approvals Queue */}
      {pendingApplicants.length > 0 && (
        <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Pending Membership Applications ({pendingApplicants.length})
            </h3>
            <span className="text-xs text-amber-900">Requires Administrative Approval</span>
          </div>
          <div className="divide-y divide-amber-200/70">
            {pendingApplicants.map((app) => (
              <div
                key={app.uid}
                className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    {app.displayName}{' '}
                    <span className="text-xs font-normal text-slate-600">(@{app.username})</span>
                  </p>
                  <p className="text-xs text-slate-600">
                    {app.department} · {app.yearLevel}
                  </p>
                  {app.bio && <p className="text-xs text-slate-500 mt-1">{app.bio}</p>}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleQuickApprove(app, true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleQuickApprove(app, false)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 border border-red-200 bg-white hover:bg-red-50 rounded-lg"
                  >
                    <UserX className="w-3.5 h-3.5" />
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <div className="bg-white border border-stone-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, username, department..."
              className="pl-9 pr-3.5 py-2 text-xs border border-stone-200 rounded-lg bg-[#F8F7F4] w-64"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | MembershipStatus)}
            className="px-3 py-2 text-xs border border-stone-200 rounded-lg bg-white"
          >
            <option value="all">All Statuses</option>
            <option value={MembershipStatus.ACTIVE}>Active</option>
            <option value={MembershipStatus.PENDING}>Pending</option>
            <option value={MembershipStatus.INACTIVE}>Inactive</option>
            <option value={MembershipStatus.SUSPENDED}>Suspended</option>
          </select>

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'all' | UserRole)}
            className="px-3 py-2 text-xs border border-stone-200 rounded-lg bg-white"
          >
            <option value="all">All Roles</option>
            {Object.values(UserRole).map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>
        </div>

        <p className="text-xs font-mono tabular-nums text-slate-500">
          {filteredUsers.length} member records
        </p>
      </div>

      {/* Member Directory Table */}
      <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-stone-200 bg-[#F8F7F4] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">Member</th>
                <th className="py-3 px-4">Role & Position</th>
                <th className="py-3 px-4">Department</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    Loading membership roster...
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    No members match the selected criteria.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => (
                  <tr key={u.uid} className="hover:bg-[#F8F7F4]/60 transition-colors">
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{u.displayName}</p>
                      <p className="text-xs text-slate-500">@{u.username}</p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="text-xs font-medium text-slate-800">{ROLE_LABELS[u.role]}</p>
                      {u.officerPosition && (
                        <p className="text-xs text-amber-800">{u.officerPosition}</p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      <p>{u.department || '—'}</p>
                      <p className="text-slate-400">{u.yearLevel}</p>
                    </td>
                    <td className="py-3 px-4 text-xs capitalize font-medium">
                      <span
                        className={
                          u.membershipStatus === MembershipStatus.ACTIVE
                            ? 'text-emerald-700'
                            : u.membershipStatus === MembershipStatus.PENDING
                            ? 'text-amber-700'
                            : 'text-red-700'
                        }
                      >
                        {u.membershipStatus}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        disabled={u.role === UserRole.PRINCIPAL && !isPrincipal}
                        onClick={() => openManageDrawer(u)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-stone-200 hover:bg-stone-50 rounded-lg disabled:opacity-40"
                      >
                        <Shield className="w-3.5 h-3.5" />
                        Manage
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Officer Designation & Member Management Modal */}
      {selectedUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="bg-white border border-stone-200 rounded-xl max-w-lg w-full p-6 relative max-h-[90vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setSelectedUser(null)}
              className="absolute top-5 right-5 p-1.5 text-slate-500 hover:text-slate-900"
            >
              <X className="w-5 h-5" />
            </button>
            <h3 className="text-xl font-serif font-semibold text-slate-900 mb-1">
              {selectedUser.displayName}
            </h3>
            <p className="text-xs text-slate-500 mb-5">@{selectedUser.username}</p>

            <form onSubmit={handleSaveMemberUpdate} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Assigned Role</label>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as UserRole)}
                    className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg bg-white"
                  >
                    {isPrincipal && (
                      <option value={UserRole.PRINCIPAL}>{ROLE_LABELS[UserRole.PRINCIPAL]}</option>
                    )}
                    <option value={UserRole.ADVISER}>{ROLE_LABELS[UserRole.ADVISER]}</option>
                    <option value={UserRole.ORG_ADMIN}>{ROLE_LABELS[UserRole.ORG_ADMIN]}</option>
                    <option value={UserRole.OFFICER}>{ROLE_LABELS[UserRole.OFFICER]}</option>
                    <option value={UserRole.MEMBER}>{ROLE_LABELS[UserRole.MEMBER]}</option>
                    <option value={UserRole.PENDING}>{ROLE_LABELS[UserRole.PENDING]}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Membership Status</label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as MembershipStatus)}
                    className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg bg-white"
                  >
                    <option value={MembershipStatus.ACTIVE}>Active</option>
                    <option value={MembershipStatus.PENDING}>Pending</option>
                    <option value={MembershipStatus.INACTIVE}>Inactive</option>
                    <option value={MembershipStatus.SUSPENDED}>Suspended</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Official Designation / Position Title
                </label>
                <input
                  type="text"
                  value={editPosition}
                  onChange={(e) => setEditPosition(e.target.value)}
                  placeholder="e.g., Treasurer & Finance Steward"
                  className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Department</label>
                  <input
                    type="text"
                    value={editDepartment}
                    onChange={(e) => setEditDepartment(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Standing</label>
                  <input
                    type="text"
                    value={editYearLevel}
                    onChange={(e) => setEditYearLevel(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg"
                  />
                </div>
              </div>

              {editRole === UserRole.OFFICER && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-2">
                    Officer Position Permissions
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {ALL_PERMISSIONS.filter((p) => p !== 'settings').map((perm) => {
                      const active = editPermissions.includes(perm);
                      return (
                        <button
                          key={perm}
                          type="button"
                          onClick={() =>
                            setEditPermissions((prev) =>
                              prev.includes(perm) ? prev.filter((x) => x !== perm) : [...prev, perm],
                            )
                          }
                          className={`flex items-center justify-between px-3 py-2 text-xs rounded-lg border text-left ${
                            active
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-stone-200'
                          }`}
                        >
                          <span>{OFFICER_PERMISSION_LABELS[perm]}</span>
                          {active && <Check className="w-3.5 h-3.5" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {isPrincipal && editRole === UserRole.ADVISER && (
                <label className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={editWebsiteAccess}
                    onChange={(event) => setEditWebsiteAccess(event.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    <span className="block font-semibold text-slate-900">Grant Website Management</span>
                    Allows this adviser to edit drafts and publish public website changes.
                  </span>
                </label>
              )}

              <div className="flex justify-end gap-3 pt-3 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setSelectedUser(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-xs font-medium text-white bg-[#1E3A8A] hover:bg-[#1E40AF] rounded-lg"
                >
                  {saving ? 'Updating...' : 'Save designation'}
                </button>
              </div>
            </form>

            {isPrincipal && selectedUser.uid !== profile?.uid && selectedUser.role !== UserRole.PRINCIPAL && (
              <form onSubmit={handleResetMemberPassword} className="mt-5 space-y-3 border-t border-stone-100 pt-4">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">Reset member password</h4>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    Set a temporary password of at least 10 characters and share it with the member privately.
                  </p>
                </div>
                <label htmlFor="member-temporary-password" className="block text-xs font-medium text-slate-700">
                  Temporary password
                </label>
                <input
                  id="member-temporary-password"
                  type="password"
                  required
                  minLength={10}
                  autoComplete="new-password"
                  value={resetPassword}
                  onChange={(event) => setResetPassword(event.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg"
                />
                {resetFeedback && (
                  <p role="status" className="text-xs text-slate-700" aria-live="polite">
                    {resetFeedback}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={resettingPassword || resetPassword.length < 10}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  {resettingPassword ? 'Resetting...' : 'Reset Password'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
