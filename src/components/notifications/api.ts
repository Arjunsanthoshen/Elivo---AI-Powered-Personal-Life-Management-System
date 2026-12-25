import { API_BASE_URL } from '@/lib/api-url';
import { supabase } from '@/lib/supabase';
import { isAllowedNotificationRoute, type AppNotification, type AppNotificationType, type NewAppNotification } from './types';

export type ApiNotification = {
  id: string;
  event_key: string;
  type: AppNotificationType;
  title: string;
  message: string;
  document_id: string | null;
  action_label: string | null;
  action_route: string | null;
  read_at: string | null;
  created_at: string;
};

export type ApiNotificationList = {
  items: ApiNotification[];
  unread_count: number;
};

export class NotificationApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function mapApiNotification(row: ApiNotification): AppNotification {
  return {
    id: row.id,
    eventKey: row.event_key,
    type: row.type,
    title: row.title,
    message: row.message,
    documentId: row.document_id ?? null,
    actionLabel: row.action_label ?? null,
    actionRoute: isAllowedNotificationRoute(row.action_route) ? row.action_route : null,
    readAt: row.read_at ?? null,
    createdAt: row.created_at,
    synced: true,
  };
}

async function request<T>(
  owner: string,
  path: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'GET',
  body?: object,
): Promise<T> {
  const getToken = async (refresh = false) => {
    const result = refresh ? await supabase.auth.refreshSession() : await supabase.auth.getSession();
    if (result.error || result.data.session?.user.id !== owner) {
      throw new NotificationApiError(401, 'Sign in to view notifications.');
    }
    return result.data.session.access_token;
  };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  const send = (token: string) =>
    fetch(`${API_BASE_URL}/api/notifications${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
      signal: controller.signal,
    });

  try {
    let response = await send(await getToken());
    if (response.status === 401) {
      response = await send(await getToken(true));
    }
    if (!response.ok) {
      throw new NotificationApiError(response.status, 'Could not sync notifications.');
    }
    if (response.status === 204) {
      return undefined as T;
    }
    return (await response.json()) as T;
  } catch (error) {
    if (error instanceof NotificationApiError) throw error;
    throw new NotificationApiError(0, 'Couldn’t reach the notifications server.');
  } finally {
    clearTimeout(timeout);
  }
}

export async function listNotifications(owner: string, limit = 50): Promise<AppNotification[]> {
  const data = await request<ApiNotificationList>(owner, `?limit=${encodeURIComponent(String(limit))}`, 'GET');
  return Array.isArray(data?.items) ? data.items.map(mapApiNotification) : [];
}

export async function createNotification(owner: string, input: NewAppNotification): Promise<AppNotification> {
  const data = await request<ApiNotification>(owner, '', 'POST', {
    event_key: input.eventKey,
    type: input.type,
    title: input.title,
    message: input.message,
    document_id: input.documentId ?? null,
    action_label: input.actionLabel ?? null,
    action_route: input.actionRoute ?? null,
  });
  return mapApiNotification(data);
}

export async function markNotificationReadRemote(owner: string, id: string): Promise<AppNotification> {
  const data = await request<ApiNotification>(owner, `/${encodeURIComponent(id)}/read`, 'PATCH');
  return mapApiNotification(data);
}

export async function markAllNotificationsReadRemote(owner: string): Promise<AppNotification[]> {
  const data = await request<ApiNotificationList>(owner, '/read-all', 'POST');
  return Array.isArray(data?.items) ? data.items.map(mapApiNotification) : [];
}

export async function markDocumentNotificationsReadRemote(owner: string, documentId: string): Promise<AppNotification[]> {
  const data = await request<ApiNotificationList>(
    owner,
    `/documents/${encodeURIComponent(documentId)}/read`,
    'POST',
  );
  return Array.isArray(data?.items) ? data.items.map(mapApiNotification) : [];
}

export async function deleteNotificationRemote(owner: string, id: string): Promise<void> {
  await request<void>(owner, `/${encodeURIComponent(id)}`, 'DELETE');
}

export async function clearNotificationsRemote(owner: string): Promise<void> {
  await request<void>(owner, '', 'DELETE');
}
