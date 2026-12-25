import { formatDisplayDate } from '@/lib/date';

export const TOAST_DURATION_MS = 5000;
export const MAX_CACHED_NOTIFICATIONS = 100;

export type AppNotificationType =
  | 'document_processing_started'
  | 'document_ready_for_review'
  | 'document_analyzed'
  | 'document_processing_failed';

export type NotificationActionRoute = '/documents' | '/documents/review' | '/documents/viewer';

export type AppNotification = {
  id: string;
  eventKey: string;
  type: AppNotificationType;
  title: string;
  message: string;
  documentId?: string | null;
  actionLabel?: string | null;
  actionRoute?: NotificationActionRoute | null;
  readAt?: string | null;
  createdAt: string;
  synced?: boolean;
};

export type NewAppNotification = {
  eventKey: string;
  type: AppNotificationType;
  title: string;
  message: string;
  documentId?: string | null;
  actionLabel?: string | null;
  actionRoute?: NotificationActionRoute | null;
};

export function isAllowedNotificationRoute(route: string | null | undefined): route is NotificationActionRoute {
  return route === '/documents' || route === '/documents/review' || route === '/documents/viewer';
}

export function resolveNotificationTarget(
  notification: Pick<AppNotification, 'actionRoute' | 'documentId'>,
): { pathname: NotificationActionRoute; params?: { id: string } } | null {
  if (!isAllowedNotificationRoute(notification.actionRoute)) return null;
  if ((notification.actionRoute === '/documents/review' || notification.actionRoute === '/documents/viewer') && notification.documentId) {
    return { pathname: notification.actionRoute, params: { id: notification.documentId } };
  }
  return { pathname: '/documents' };
}

export function countUnreadNotifications(items: AppNotification[]): number {
  let count = 0;
  for (const item of items) {
    if (!item.readAt) count++;
  }
  return count;
}

export function formatNotificationBadge(count: number): string {
  if (count <= 0) return '';
  return count > 9 ? '9+' : String(count);
}

export function formatNotificationTime(iso: string, now = new Date()): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  const diffSeconds = Math.floor((now.getTime() - parsed.getTime()) / 1000);
  if (diffSeconds < 45) return 'Just now';
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  return formatDisplayDate(iso);
}

/**
 * Insert or keep an existing notification keyed by eventKey so duplicate
 * processing events never create duplicate rows or popups.
 */
export function upsertNotification(
  list: AppNotification[],
  incoming: AppNotification,
): { items: AppNotification[]; inserted: boolean } {
  const existingIndex = list.findIndex(item => item.eventKey === incoming.eventKey);
  if (existingIndex >= 0) {
    const existing = list[existingIndex];
    const merged: AppNotification = {
      ...existing,
      ...incoming,
      readAt: existing.readAt ?? incoming.readAt ?? null,
      createdAt: existing.createdAt,
      synced: existing.synced || incoming.synced,
    };
    const next = list.slice();
    next[existingIndex] = merged;
    return { items: next, inserted: false };
  }
  return {
    items: [incoming, ...list].slice(0, MAX_CACHED_NOTIFICATIONS),
    inserted: true,
  };
}

export function mergeNotificationLists(
  remote: AppNotification[],
  local: AppNotification[],
  preserveReadEventKeys?: Set<string>,
): AppNotification[] {
  const byEventKey = new Map<string, AppNotification>();
  for (const item of remote) {
    byEventKey.set(item.eventKey, { ...item, synced: true });
  }
  for (const item of local) {
    const existing = byEventKey.get(item.eventKey);
    if (!existing) {
      byEventKey.set(item.eventKey, item);
    } else if (!existing.readAt && item.readAt && (!preserveReadEventKeys || preserveReadEventKeys.has(item.eventKey))) {
      byEventKey.set(item.eventKey, { ...existing, readAt: item.readAt });
    }
  }
  return Array.from(byEventKey.values())
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, MAX_CACHED_NOTIFICATIONS);
}

export function markNotificationReadLocal(list: AppNotification[], id: string, readAt = new Date().toISOString()): AppNotification[] {
  return list.map(item => (item.id === id && !item.readAt ? { ...item, readAt } : item));
}

export function markDocumentNotificationsReadLocal(
  list: AppNotification[],
  documentId: string,
  readAt = new Date().toISOString(),
): AppNotification[] {
  return list.map(item => (item.documentId === documentId && !item.readAt ? { ...item, readAt } : item));
}

export function rollbackNotificationsReadLocal(list: AppNotification[], ids: Iterable<string>): AppNotification[] {
  const targets = new Set(ids);
  if (!targets.size) return list;
  return list.map(item => (targets.has(item.id) ? { ...item, readAt: null } : item));
}

export function markAllNotificationsReadLocal(list: AppNotification[], readAt = new Date().toISOString()): AppNotification[] {
  return list.map(item => (item.readAt ? item : { ...item, readAt }));
}

export function removeNotificationLocal(list: AppNotification[], id: string): AppNotification[] {
  return list.filter(item => item.id !== id);
}

/**
 * Pure FIFO toast queue helpers preventing overlapping banners or lost events.
 */
export function enqueueToast(queue: AppNotification[], next: AppNotification): AppNotification[] {
  if (queue.some(item => item.eventKey === next.eventKey)) return queue;
  return [...queue, next];
}

export function dequeueToast(queue: AppNotification[], eventKey?: string): AppNotification[] {
  if (!queue.length) return queue;
  if (!eventKey) return queue.slice(1);
  return queue.filter(item => item.eventKey !== eventKey);
}

export function documentProcessingStartedNotification(documentId: string, runKey: string): NewAppNotification {
  return {
    eventKey: `document_processing:${documentId}:started:${runKey}`,
    type: 'document_processing_started',
    title: 'Document processing started',
    message: 'Your document is being analysed.',
    documentId,
    actionLabel: 'View Document',
    actionRoute: '/documents/viewer',
  };
}

export function documentReadyForReviewNotification(documentId: string, runKey: string): NewAppNotification {
  return {
    eventKey: `document_processing:${documentId}:review_ready:${runKey}`,
    type: 'document_ready_for_review',
    title: 'Document ready for review',
    message: 'Your document has been analysed. Some information needs your review.',
    documentId,
    actionLabel: 'Open Review',
    actionRoute: '/documents/review',
  };
}

export function documentAnalyzedNotification(documentId: string, runKey: string): NewAppNotification {
  return {
    eventKey: `document_processing:${documentId}:completed:${runKey}`,
    type: 'document_analyzed',
    title: 'Document analysed',
    message: 'Your document has been successfully analysed.',
    documentId,
    actionLabel: 'View Document',
    actionRoute: '/documents/viewer',
  };
}

export function documentProcessingFailedNotification(documentId: string, runKey: string): NewAppNotification {
  return {
    eventKey: `document_processing:${documentId}:failed:${runKey}`,
    type: 'document_processing_failed',
    title: 'Document processing failed',
    message: "We couldn't analyse your document. Please try again.",
    documentId,
    actionLabel: 'Retry',
    actionRoute: '/documents/review',
  };
}
