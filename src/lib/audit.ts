import { db, doc, serverTimestamp, setDoc } from './dataApi';
import { type NotificationItem, type UserProfile, UserRole } from '../types';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function recordActivityLog(
  profile: UserProfile,
  action: string,
  module: string,
  targetId: string,
  summary: string,
): Promise<void> {
  try {
    const id = makeId('log');
    await setDoc(doc(db, 'activityLogs', id), {
      actorUid: profile.uid,
      actorName: profile.displayName,
      actorRole: profile.role,
      action: action.slice(0, 120),
      module: module.slice(0, 60),
      targetId: targetId.slice(0, 128),
      summary: summary.slice(0, 400),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Audit log write skipped:', err);
  }
}

export async function dispatchNotification(
  actorUid: string,
  input: {
    title: string;
    message: string;
    category: NotificationItem['category'];
    targetRoles: UserRole[];
    targetUid?: string;
    linkModule: string;
  },
): Promise<void> {
  try {
    const id = makeId('notif');
    await setDoc(doc(db, 'notifications', id), {
      title: input.title.slice(0, 160),
      message: input.message.slice(0, 600),
      category: input.category,
      targetRoles: input.targetRoles.slice(0, 6),
      targetUid: (input.targetUid || '').slice(0, 128),
      linkModule: input.linkModule.slice(0, 60),
      createdBy: actorUid,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Notification dispatch skipped:', err);
  }
}
