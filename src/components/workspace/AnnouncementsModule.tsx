import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from '../../lib/dataApi';
import { Archive, Edit3, FileText, Plus, Search, Trash2, X } from 'lucide-react';
import { db, handleDataApiError, OperationType } from '../../lib/dataApi';
import { dispatchNotification, recordActivityLog } from '../../lib/audit';
import { useAuth } from '../../context/AuthContext';
import {
  type AnnouncementItem,
  hasWebsiteManagementPermission,
  hasModuleWritePermission,
  ROLE_LABELS,
  UserRole,
} from '../../types';

const ALL_TARGET_ROLES: Exclude<UserRole, UserRole.PENDING>[] = [
  UserRole.PRINCIPAL,
  UserRole.ADVISER,
  UserRole.ORG_ADMIN,
  UserRole.OFFICER,
  UserRole.MEMBER,
];

export function AnnouncementsModule() {
  const { profile, orgSettings } = useAuth();
  const canManage = hasModuleWritePermission(profile, 'announcements');
  const canManageWebsite = hasWebsiteManagementPermission(profile);

  const [items, setItems] = useState<AnnouncementItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'published' | 'archived' | 'draft' | 'all'>('published');
  const [typeFilter, setTypeFilter] = useState<'all' | 'announcement' | 'memorandum'>('all');
  const [search, setSearch] = useState('');

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [type, setType] = useState<'announcement' | 'memorandum'>('announcement');
  const [memoNumber, setMemoNumber] = useState('');
  const [category, setCategory] = useState('General');
  const [visibility, setVisibility] = useState<'public' | 'internal'>('public');
  const [status, setStatus] = useState<'published' | 'archived' | 'draft'>('published');
  const [publishedAt, setPublishedAt] = useState(new Date().toISOString().slice(0, 10));
  const [targetRoles, setTargetRoles] = useState<Exclude<UserRole, UserRole.PENDING>[]>(ALL_TARGET_ROLES);

  const loadAnnouncements = async () => {
    setLoading(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'announcements'), orderBy('publishedAt', 'desc'), limit(60)),
      );
      setItems(
        snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AnnouncementItem, 'id'>) })),
      );
    } catch (error) {
      handleDataApiError(error, OperationType.LIST, 'announcements');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAnnouncements();
  }, []);

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      // Members only see targeted announcements unless leadership/author
      if (!canManage && profile) {
        if (item.status === 'draft') return false;
        if (!item.targetRoles.includes(profile.role as Exclude<UserRole, UserRole.PENDING>)) {
          return false;
        }
      }
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (typeFilter !== 'all' && item.type !== typeFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          item.title.toLowerCase().includes(q) ||
          item.body.toLowerCase().includes(q) ||
          item.memoNumber.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [items, canManage, profile, statusFilter, typeFilter, search]);

  const openCreateModal = () => {
    setEditingId(null);
    setTitle('');
    setBody('');
    setType('announcement');
    setMemoNumber(`MEMO-${new Date().getFullYear()}-${String(items.length + 1).padStart(3, '0')}`);
    setCategory(orgSettings.announcementCategories[0] || 'General');
    setVisibility('public');
    setStatus('published');
    setPublishedAt(new Date().toISOString().slice(0, 10));
    setTargetRoles(ALL_TARGET_ROLES);
    setFormError('');
    setEditorOpen(true);
  };

  const openEditModal = (item: AnnouncementItem) => {
    setEditingId(item.id);
    setTitle(item.title);
    setBody(item.body);
    setType(item.type);
    setMemoNumber(item.memoNumber);
    setCategory(item.category);
    setVisibility(item.visibility);
    setStatus(item.status);
    setPublishedAt(item.publishedAt);
    setTargetRoles(item.targetRoles);
    setFormError('');
    setEditorOpen(true);
  };

  const toggleRole = (role: Exclude<UserRole, UserRole.PENDING>) => {
    setTargetRoles((prev) =>
      prev.includes(role)
        ? prev.length > 1
          ? prev.filter((r) => r !== role)
          : prev
        : [...prev, role],
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    if (!title.trim() || !body.trim()) {
      setFormError('Title and content body are required.');
      return;
    }

    setSaving(true);
    setFormError('');
    try {
      const cleanMemo = type === 'memorandum' ? memoNumber.trim().slice(0, 60) : '';
      if (editingId) {
        await updateDoc(doc(db, 'announcements', editingId), {
          title: title.trim().slice(0, 200),
          body: body.trim().slice(0, 8000),
          type,
          memoNumber: cleanMemo,
          category,
          targetRoles,
          visibility,
          status,
          publishedAt,
          updatedAt: serverTimestamp(),
        });
        await recordActivityLog(
          profile,
          'UPDATE_ANNOUNCEMENT',
          'announcements',
          editingId,
          `Updated ${type}: ${title.trim()}`,
        );
      } else {
        const newId = `ann_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        await setDoc(doc(db, 'announcements', newId), {
          title: title.trim().slice(0, 200),
          body: body.trim().slice(0, 8000),
          type,
          memoNumber: cleanMemo,
          category,
          targetRoles,
          visibility,
          status,
          publishedAt,
          authorId: profile.uid,
          authorName: profile.displayName,
          authorRole: ROLE_LABELS[profile.role],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        if (status === 'published') {
          await dispatchNotification(profile.uid, {
            title:
              type === 'memorandum'
                ? `New Memorandum: ${cleanMemo || title.trim()}`
                : `New Announcement: ${title.trim()}`,
            message: body.trim().slice(0, 240),
            category: type === 'memorandum' ? 'memorandum' : 'announcement',
            targetRoles,
            linkModule: 'announcements',
          });
        }

        await recordActivityLog(
          profile,
          'PUBLISH_ANNOUNCEMENT',
          'announcements',
          newId,
          `Published ${type}: ${title.trim()}`,
        );
      }

      setEditorOpen(false);
      await loadAnnouncements();
    } catch (error) {
      handleDataApiError(error, editingId ? OperationType.UPDATE : OperationType.CREATE, 'announcements');
    } finally {
      setSaving(false);
    }
  };

  const handleArchiveToggle = async (item: AnnouncementItem) => {
    if (!profile) return;
    const nextStatus = item.status === 'archived' ? 'published' : 'archived';
    try {
      await updateDoc(doc(db, 'announcements', item.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      await recordActivityLog(
        profile,
        nextStatus === 'archived' ? 'ARCHIVE_ANNOUNCEMENT' : 'RESTORE_ANNOUNCEMENT',
        'announcements',
        item.id,
        `${nextStatus === 'archived' ? 'Archived' : 'Restored'} ${item.title}`,
      );
      await loadAnnouncements();
    } catch (error) {
      handleDataApiError(error, OperationType.UPDATE, `announcements/${item.id}`);
    }
  };

  const handleDelete = async (item: AnnouncementItem) => {
    if (!profile) return;
    try {
      await deleteDoc(doc(db, 'announcements', item.id));
      await recordActivityLog(
        profile,
        'DELETE_ANNOUNCEMENT',
        'announcements',
        item.id,
        `Deleted ${item.type}: ${item.title}`,
      );
      await loadAnnouncements();
    } catch (error) {
      handleDataApiError(error, OperationType.DELETE, `announcements/${item.id}`);
    }
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white border border-stone-200 rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search announcements or memo no..."
              className="pl-9 pr-3.5 py-2 text-xs border border-stone-200 rounded-lg bg-[#F8F7F4] w-64 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20"
            />
          </div>

          <div className="inline-flex items-center gap-1 p-1 bg-stone-100 rounded-lg">
            {(['all', 'announcement', 'memorandum'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors ${
                  typeFilter === t ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {t === 'all' ? 'All Types' : `${t}s`}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center gap-1 p-1 bg-stone-100 rounded-lg">
            {(['published', 'archived', 'draft', 'all'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors ${
                  statusFilter === st ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

      </div>

      {/* List */}
      {loading ? (
        <div className="p-10 text-center bg-white border border-stone-200 rounded-xl text-sm text-slate-500">
          Loading announcements and memoranda...
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="p-12 text-center bg-white border border-stone-200 rounded-xl">
          <FileText className="w-8 h-8 text-slate-400 mx-auto mb-2" />
          <p className="text-sm text-slate-600">No announcements or memoranda match this filter.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredItems.map((item) => (
            <article
              key={item.id}
              className="bg-white border border-stone-200 rounded-xl p-6 flex flex-col lg:flex-row lg:items-start justify-between gap-6"
            >
              <div className="space-y-2 max-w-4xl">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="font-semibold text-amber-800 uppercase tracking-wide">
                    {item.type === 'memorandum' ? item.memoNumber || 'Memorandum' : 'Announcement'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{item.category}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{item.publishedAt}</span>
                  <span aria-hidden="true">·</span>
                  <span className="capitalize">{item.visibility}</span>
                  <span aria-hidden="true">·</span>
                  <span className="capitalize">{item.status}</span>
                </div>
                <h3 className="text-lg font-serif font-semibold text-slate-900">{item.title}</h3>
                <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-wrap">
                  {item.body}
                </p>
                <p className="text-xs text-slate-500 pt-1">
                  Issued by {item.authorName} · Target Roles:{' '}
                  {item.targetRoles.map((r) => r.replace('_', ' ')).join(', ')}
                </p>
              </div>

            </article>
          ))}
        </div>
      )}

      {/* Create / Edit Modal */}
      {canManageWebsite && (
        <p className="text-xs text-slate-500">
          Website announcements are edited and published in the Website Management section.
        </p>
      )}
      {editorOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="bg-white border border-stone-200 rounded-xl max-w-2xl w-full p-6 relative max-h-[90vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="absolute top-5 right-5 p-1.5 text-slate-500 hover:text-slate-900"
            >
              <X className="w-5 h-5" />
            </button>
            <h3 className="text-xl font-serif font-semibold text-slate-900 mb-4">
              {editingId ? 'Edit Official Release' : 'Publish Announcement or Memorandum'}
            </h3>

            {formError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 mb-4">
                {formError}
              </p>
            )}

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Type</label>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as 'announcement' | 'memorandum')}
                    className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg bg-white"
                  >
                    <option value="announcement">Announcement</option>
                    <option value="memorandum">Memorandum</option>
                  </select>
                </div>
                {type === 'memorandum' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Memo Number</label>
                    <input
                      type="text"
                      value={memoNumber}
                      onChange={(e) => setMemoNumber(e.target.value)}
                      placeholder="MEMO-2026-015"
                      className="w-full px-3 py-2 text-sm font-mono border border-stone-200 rounded-lg"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg bg-white"
                  >
                    {orgSettings.announcementCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Title</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Body Content</label>
                <textarea
                  rows={5}
                  required
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Publication Date</label>
                  <input
                    type="date"
                    required
                    value={publishedAt}
                    onChange={(e) => setPublishedAt(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-stone-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Visibility</label>
                  <select
                    value={visibility}
                    onChange={(e) => setVisibility(e.target.value as 'public' | 'internal')}
                    className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg bg-white"
                  >
                    <option value="public">Public Website + Portal</option>
                    <option value="internal">Internal Members Only</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as 'published' | 'archived' | 'draft')}
                    className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg bg-white"
                  >
                    <option value="published">Published</option>
                    <option value="draft">Draft</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-2">
                  Target User Roles (receives automatic notification)
                </label>
                <div className="flex flex-wrap gap-2">
                  {ALL_TARGET_ROLES.map((role) => {
                    const checked = targetRoles.includes(role);
                    return (
                      <button
                        key={role}
                        type="button"
                        onClick={() => toggleRole(role)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                          checked
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-stone-200 hover:border-slate-300'
                        }`}
                      >
                        {ROLE_LABELS[role]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-xs font-medium text-white bg-[#1E3A8A] hover:bg-[#1E40AF] rounded-lg"
                >
                  {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Publish & Notify'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
