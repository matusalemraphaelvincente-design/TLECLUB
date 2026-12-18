import React, { useState } from 'react';
import { Bell, CheckCheck, ExternalLink } from 'lucide-react';
import { formatTimestamp, type NotificationItem, type WorkspaceModule } from '../../types';

interface NotificationsModuleProps {
  notifications: NotificationItem[];
  readIds: Set<string>;
  onMarkRead: (id: string) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  onNavigate: (mod: WorkspaceModule) => void;
}

export function NotificationsModule({
  notifications,
  readIds,
  onMarkRead,
  onMarkAllRead,
  onNavigate,
}: NotificationsModuleProps) {
  const [catFilter, setCatFilter] = useState<'all' | NotificationItem['category']>('all');

  const filtered = notifications.filter((n) =>
    catFilter === 'all' ? true : n.category === catFilter,
  );
  const unreadCount = notifications.filter((n) => !readIds.has(n.id)).length;

  return (
    <div className="space-y-6">
      <div className="bg-white border border-stone-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['all', 'announcement', 'memorandum', 'membership', 'voting', 'finance', 'inventory'] as const).map(
            (cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCatFilter(cat)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg capitalize transition-colors ${
                  catFilter === cat
                    ? 'bg-slate-900 text-white'
                    : 'bg-stone-100 text-slate-600 hover:text-slate-900'
                }`}
              >
                {cat}
              </button>
            ),
          )}
        </div>

        <button
          type="button"
          disabled={unreadCount === 0}
          onClick={() => void onMarkAllRead()}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 border border-stone-200 hover:bg-stone-50 rounded-lg disabled:opacity-40 whitespace-nowrap"
        >
          <CheckCheck className="w-4 h-4" />
          Mark All Read ({unreadCount})
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-xl p-12 text-center">
          <Bell className="w-8 h-8 text-slate-400 mx-auto mb-2" />
          <p className="text-sm text-slate-600">No notifications in this category.</p>
        </div>
      ) : (
        <div className="bg-white border border-stone-200 rounded-xl divide-y divide-stone-100">
          {filtered.map((notif) => {
            const isRead = readIds.has(notif.id);
            return (
              <div
                key={notif.id}
                className={`p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                  isRead ? 'bg-white' : 'bg-[#1E3A8A]/[0.03]'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span className="font-semibold uppercase tracking-wide text-amber-800">
                      {notif.category}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{formatTimestamp(notif.createdAt)}</span>
                    {!isRead && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-[#1E3A8A]">Unread</span>
                      </>
                    )}
                  </div>
                  <h4 className="text-sm font-semibold text-slate-900">{notif.title}</h4>
                  <p className="text-sm text-slate-600">{notif.message}</p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {!isRead && (
                    <button
                      type="button"
                      onClick={() => void onMarkRead(notif.id)}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-stone-200 hover:bg-stone-50 rounded-lg"
                    >
                      Mark Read
                    </button>
                  )}
                  {notif.linkModule && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!isRead) void onMarkRead(notif.id);
                        onNavigate(notif.linkModule as WorkspaceModule);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                    >
                      Open
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
