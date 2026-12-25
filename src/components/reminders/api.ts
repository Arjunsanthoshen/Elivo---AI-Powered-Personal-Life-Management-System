import { API_BASE_URL } from '@/lib/api-url';
import { supabase } from '@/lib/supabase';

export const DUPLICATE_REMINDER_MESSAGE = 'Reminder already exists.';

export type ApiReminderState = 'upcoming' | 'overdue' | 'completed';
export type ApiReminder = {
  id: string;
  title: string;
  due_date: string;
  reminder_at: string | null;
  description: string | null;
  status: 'active' | 'completed' | string;
  family_profile_id: string | null;
  source_document_id: string | null;
  reminder_type: string;
  state: ApiReminderState;
};

export type CreateReminderInput = {
  title: string;
  due_date: string;
  reminder_at: string | null;
  description: string | null;
  family_profile_id: string | null;
  reminder_type?: string;
};

export type UpdateReminderInput = {
  title?: string;
  due_date?: string;
  reminder_at?: string | null;
  description?: string | null;
  status?: 'active' | 'completed';
};

export class ReminderApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function request<T>(owner: string, path: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'GET', body?: object): Promise<T> {
  const getToken = async (refresh = false) => {
    const result = refresh ? await supabase.auth.refreshSession() : await supabase.auth.getSession();
    if (result.error || result.data.session?.user.id !== owner) {
      throw new ReminderApiError(401, 'Sign in to manage your reminders.');
    }
    return result.data.session.access_token;
  };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  const send = (token: string) =>
    fetch(`${API_BASE_URL}/api/reminders${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'X-Elivo-Time-Zone': Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC',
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
      const payload = await response.json().catch(() => ({}));
      const detail = typeof payload?.detail === 'string' ? payload.detail : undefined;
      if (response.status === 409) {
        throw new ReminderApiError(409, detail === DUPLICATE_REMINDER_MESSAGE ? DUPLICATE_REMINDER_MESSAGE : DUPLICATE_REMINDER_MESSAGE);
      }
      if (response.status === 404) {
        throw new ReminderApiError(404, detail ?? 'Reminder not found.');
      }
      if (response.status === 422) {
        throw new ReminderApiError(422, detail ?? 'Check the reminder details and try again.');
      }
      throw new ReminderApiError(response.status, detail ?? 'Could not complete reminder request. Try again.');
    }
    if (response.status === 204) {
      return undefined as T;
    }
    return await response.json() as T;
  } catch (error) {
    if (error instanceof ReminderApiError) throw error;
    throw new ReminderApiError(0, 'Couldn’t reach the reminders server. Check your connection and try again.');
  } finally {
    clearTimeout(timeout);
  }
}

export function listReminders(owner: string, state?: ApiReminderState) {
  const query = state ? `?state=${encodeURIComponent(state)}` : '';
  return request<ApiReminder[]>(owner, query, 'GET');
}

export function createReminder(owner: string, input: CreateReminderInput) {
  return request<ApiReminder>(owner, '', 'POST', input);
}

export function updateReminder(owner: string, id: string, patch: UpdateReminderInput) {
  return request<ApiReminder>(owner, `/${encodeURIComponent(id)}`, 'PATCH', patch);
}

export function deleteReminder(owner: string, id: string) {
  return request<void>(owner, `/${encodeURIComponent(id)}`, 'DELETE');
}
