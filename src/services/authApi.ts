import { DownloadHistoryItem, UserAccount, VideoMetadata } from '../types';

export interface AuthResponse {
  token: string;
  user: UserAccount;
}

function authHeaders(token?: string | null, withJsonBody = false): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (withJsonBody) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

export async function registerAccount(
  name: string,
  email: string,
  password: string
): Promise<AuthResponse> {
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(null, true),
    body: JSON.stringify({ name, email, password }),
  });

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.error || 'Could not create account. Please check your details.');
  }
  return data as AuthResponse;
}

export async function loginAccount(
  email: string,
  password: string
): Promise<AuthResponse> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(null, true),
    body: JSON.stringify({ email, password }),
  });

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.error || 'Invalid email or password.');
  }
  return data as AuthResponse;
}

export async function logoutAccount(token?: string | null): Promise<void> {
  await fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(token, false),
  }).catch(() => {});
}

export async function fetchCurrentUser(token?: string | null): Promise<UserAccount> {
  const res = await fetch('/api/auth/me', {
    credentials: 'include',
    headers: authHeaders(token, false),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.user) {
    throw new Error(data?.error || 'Session expired.');
  }
  return data.user as UserAccount;
}

export async function fetchAccountHistory(token?: string | null): Promise<DownloadHistoryItem[]> {
  const res = await fetch('/api/history', {
    credentials: 'include',
    headers: authHeaders(token, false),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.error || 'Failed to load account history.');
  }
  return Array.isArray(data?.items) ? (data.items as DownloadHistoryItem[]) : [];
}

export async function saveAccountHistoryItem(
  token: string | null | undefined,
  item: Omit<DownloadHistoryItem, 'id'> & { id?: string }
): Promise<DownloadHistoryItem[]> {
  const res = await fetch('/api/history', {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(token, true),
    body: JSON.stringify(item),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.error || 'Failed to save history item.');
  }
  return Array.isArray(data?.items) ? (data.items as DownloadHistoryItem[]) : [];
}

export async function deleteAccountHistoryItem(
  token: string | null | undefined,
  id: string
): Promise<DownloadHistoryItem[]> {
  const res = await fetch(`/api/history/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: authHeaders(token, false),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.error || 'Failed to delete history item.');
  }
  return Array.isArray(data?.items) ? (data.items as DownloadHistoryItem[]) : [];
}

export async function clearAccountHistory(token?: string | null): Promise<void> {
  const res = await fetch('/api/history', {
    method: 'DELETE',
    credentials: 'include',
    headers: authHeaders(token, false),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(data?.error || 'Failed to clear account history.');
  }
}

export async function fetchAccountFavorites(token?: string | null): Promise<VideoMetadata[]> {
  const res = await fetch('/api/favorites', {
    credentials: 'include',
    headers: authHeaders(token, false),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.error || 'Failed to load favorites.');
  }
  return Array.isArray(data?.items) ? (data.items as VideoMetadata[]) : [];
}

export async function toggleAccountFavorite(
  token: string | null | undefined,
  video: VideoMetadata
): Promise<{ isFavorite: boolean; items: VideoMetadata[] }> {
  const res = await fetch('/api/favorites/toggle', {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(token, true),
    body: JSON.stringify({ video }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.error || 'Failed to update favorite.');
  }
  return {
    isFavorite: Boolean(data?.isFavorite),
    items: Array.isArray(data?.items) ? (data.items as VideoMetadata[]) : [],
  };
}
