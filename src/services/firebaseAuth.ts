import {
  User,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  onAuthStateChanged,
} from 'firebase/auth';
import {
  get,
  ref,
  remove,
  set,
} from 'firebase/database';
import {
  auth,
  authPersistenceReady,
  googleProvider,
  rtdb,
} from '../firebase';
import { DownloadHistoryItem, Platform, UserAccount, VideoMetadata, VideoResolution } from '../types';

export function mapFirebaseUser(user: User): UserAccount {
  const fallbackName = user.email ? user.email.split('@')[0] : 'User';
  return {
    id: user.uid,
    name: (user.displayName || fallbackName).trim(),
    email: user.email || '',
    createdAt: user.metadata?.creationTime || new Date().toISOString(),
  };
}

function mapFirebaseAuthError(err: unknown): Error {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';

  switch (code) {
    case 'auth/email-already-in-use':
      return new Error('An account with this email already exists. Please sign in instead.');
    case 'auth/invalid-email':
      return new Error('Please enter a valid email address.');
    case 'auth/weak-password':
      return new Error('Password must be at least 6 characters long.');
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return new Error('Invalid email or password.');
    case 'auth/too-many-requests':
      return new Error('Too many attempts. Please wait a moment and try again.');
    case 'auth/operation-not-allowed':
      return new Error(
        'This sign-in method is not enabled in Firebase Console (Authentication -> Sign-in method).'
      );
    case 'auth/unauthorized-domain':
      return new Error(
        'This app domain needs to be added under Firebase Console -> Authentication -> Settings -> Authorized domains.'
      );
    case 'auth/popup-closed-by-user':
      return new Error('Sign-in popup was closed before completing.');
    case 'auth/popup-blocked':
      return new Error('Sign-in popup was blocked by your browser. Please allow popups or use email login.');
    case 'auth/network-request-failed':
      return new Error('Network error while contacting Firebase. Please check your connection.');
    default:
      return err instanceof Error
        ? err
        : new Error('Authentication failed. Please try again.');
  }
}

function makeStableDocId(prefix: string, rawKey: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < rawKey.length; i++) {
    const ch = rawKey.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${prefix}_${part1}${part2}`;
}

function sanitizePlatform(val: unknown): Platform {
  if (val === 'youtube' || val === 'tiktok' || val === 'instagram' || val === 'facebook') {
    return val;
  }
  return 'unknown';
}

function isSafeHttpUrl(val: unknown): val is string {
  if (typeof val !== 'string' || !val.trim() || val.length > 2048) return false;
  try {
    const parsed = new URL(val.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function sanitizeResolution(res: VideoResolution): Record<string, string | number | boolean> {
  const clean: Record<string, string | number | boolean> = {
    id: String(res.id || 'res'),
    label: String(res.label || 'Stream'),
    resolution: String(res.resolution || 'HD'),
    format: res.format === 'mp3' || res.format === 'webm' ? res.format : 'mp4',
    size: String(res.size || 'HD Stream'),
    noWatermark: Boolean(res.noWatermark),
  };
  if (typeof res.fps === 'number' && Number.isFinite(res.fps)) clean.fps = res.fps;
  if (typeof res.bitrate === 'string' && res.bitrate) clean.bitrate = res.bitrate;
  if (typeof res.recommended === 'boolean') clean.recommended = res.recommended;
  if (typeof res.downloadUrl === 'string' && res.downloadUrl) clean.downloadUrl = res.downloadUrl.slice(0, 2048);
  return clean;
}

export async function ensureUserProfile(user: User, preferredName?: string): Promise<UserAccount> {
  const account = mapFirebaseUser(user);
  const resolvedName = (preferredName || account.name || 'User').trim().slice(0, 80);
  try {
    await set(ref(rtdb, `users/${user.uid}/profile`), {
      uid: user.uid,
      name: resolvedName,
      email: account.email,
      createdAt: account.createdAt,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.warn('Could not update RTDB profile:', err);
  }
  return { ...account, name: resolvedName };
}

export async function registerWithFirebase(
  name: string,
  email: string,
  password: string
): Promise<UserAccount> {
  await authPersistenceReady;
  try {
    const credential = await createUserWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
    const trimmedName = name.trim().slice(0, 80);
    if (trimmedName) {
      await updateProfile(credential.user, { displayName: trimmedName });
    }
    return await ensureUserProfile(credential.user, trimmedName);
  } catch (err) {
    throw mapFirebaseAuthError(err);
  }
}

export async function loginWithFirebase(email: string, password: string): Promise<UserAccount> {
  await authPersistenceReady;
  try {
    const credential = await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
    return await ensureUserProfile(credential.user);
  } catch (err) {
    throw mapFirebaseAuthError(err);
  }
}

export async function loginWithGoogleFirebase(): Promise<UserAccount> {
  await authPersistenceReady;
  try {
    const credential = await signInWithPopup(auth, googleProvider);
    return await ensureUserProfile(credential.user);
  } catch (err) {
    throw mapFirebaseAuthError(err);
  }
}

export async function logoutFromFirebase(): Promise<void> {
  await signOut(auth);
}

export function subscribeAuthChanges(callback: (user: UserAccount | null) => void): () => void {
  let active = true;
  let unsubscribe = () => {};
  void authPersistenceReady.finally(() => {
    if (!active) return;
    unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      if (!active) return;
      callback(fbUser ? mapFirebaseUser(fbUser) : null);
    });
  });
  return () => {
    active = false;
    unsubscribe();
  };
}

export async function fetchCloudHistory(uid: string): Promise<DownloadHistoryItem[]> {
  const snap = await get(ref(rtdb, `users/${uid}/history`));
  if (!snap.exists()) return [];

  const rawMap = snap.val() as Record<string, Partial<DownloadHistoryItem>>;
  const items: DownloadHistoryItem[] = Object.entries(rawMap).map(([key, data]) => ({
    id: typeof data.id === 'string' ? data.id : key,
    title: typeof data.title === 'string' ? data.title : 'Saved Social Video',
    platform: sanitizePlatform(data.platform),
    thumbnailUrl: typeof data.thumbnailUrl === 'string' ? data.thumbnailUrl : '',
    resolution: typeof data.resolution === 'string' ? data.resolution : 'HD Stream',
    downloadedAt: typeof data.downloadedAt === 'string' ? data.downloadedAt : 'Saved',
    url: typeof data.url === 'string' ? data.url : '',
    duration: typeof data.duration === 'string' && data.duration ? data.duration : undefined,
    type: data.type === 'download' ? 'download' : 'search',
    savedAt: typeof data.savedAt === 'string' ? data.savedAt : '',
  }));

  return items
    .sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''))
    .slice(0, 100);
}

export async function saveCloudHistoryItem(
  uid: string,
  item: DownloadHistoryItem,
  existingList: DownloadHistoryItem[]
): Promise<void> {
  if (!isSafeHttpUrl(item.url)) return;
  const cleanUrl = item.url.trim();
  const docId = makeStableDocId('hist', cleanUrl);
  const prev = existingList.find((h) => h.url === cleanUrl);
  const isDownload = item.type === 'download';
  const resolvedType: 'search' | 'download' =
    isDownload ? 'download' : prev?.type === 'download' ? 'download' : 'search';

  const payload = {
    id: docId,
    uid,
    title: (item.title || 'Saved Social Video').trim().slice(0, 300),
    platform: sanitizePlatform(item.platform),
    thumbnailUrl: isSafeHttpUrl(item.thumbnailUrl)
      ? item.thumbnailUrl.trim()
      : prev?.thumbnailUrl || '',
    resolution: isDownload
      ? (item.resolution || 'HD').slice(0, 100)
      : prev?.type === 'download'
        ? prev.resolution.slice(0, 100)
        : (item.resolution || 'Searched Link').slice(0, 100),
    downloadedAt: (item.downloadedAt || '').slice(0, 40),
    url: cleanUrl,
    duration: (item.duration || prev?.duration || '').slice(0, 32),
    type: resolvedType,
    savedAt: item.savedAt || new Date().toISOString(),
  };

  await set(ref(rtdb, `users/${uid}/history/${docId}`), payload);
}

export async function deleteCloudHistoryItem(
  uid: string,
  itemId: string,
  itemUrl?: string
): Promise<void> {
  const candidates = new Set<string>();
  if (itemId && /^[a-zA-Z0-9_-]+$/.test(itemId)) candidates.add(itemId);
  if (itemUrl) candidates.add(makeStableDocId('hist', itemUrl.trim()));

  for (const docId of candidates) {
    await remove(ref(rtdb, `users/${uid}/history/${docId}`));
  }
}

export async function clearCloudHistory(uid: string): Promise<void> {
  await remove(ref(rtdb, `users/${uid}/history`));
}

export async function fetchCloudFavorites(uid: string): Promise<VideoMetadata[]> {
  const snap = await get(ref(rtdb, `users/${uid}/favorites`));
  if (!snap.exists()) return [];

  const rawMap = snap.val() as Record<string, VideoMetadata & { savedAt?: string }>;
  const list = Object.entries(rawMap)
    .sort(([, a], [, b]) => (b.savedAt || '').localeCompare(a.savedAt || ''))
    .slice(0, 100)
    .map(([key, data]) => ({
      id: data.id || key,
      url: data.url || '',
      platform: sanitizePlatform(data.platform),
      title: data.title || 'Favorite Video',
      author: data.author || { name: 'Creator', handle: '@creator', avatarUrl: '', verified: false },
      duration: data.duration || '00:30',
      durationSeconds: typeof data.durationSeconds === 'number' ? data.durationSeconds : 30,
      thumbnailUrl: data.thumbnailUrl || '',
      previewVideoUrl: data.previewVideoUrl || '',
      audioUrl: data.audioUrl || undefined,
      views: data.views || '0',
      likes: data.likes || '0',
      date: data.date || 'Saved',
      resolutions: Array.isArray(data.resolutions) ? data.resolutions : [],
    }));

  return list;
}

export async function setCloudFavorite(
  uid: string,
  video: VideoMetadata,
  shouldSave: boolean
): Promise<void> {
  if (!isSafeHttpUrl(video.url)) return;
  const docId = makeStableDocId('fav', video.url.trim());
  const targetRef = ref(rtdb, `users/${uid}/favorites/${docId}`);

  if (shouldSave) {
    await set(targetRef, {
      uid,
      id: String(video.id || docId),
      url: video.url.trim().slice(0, 2048),
      platform: sanitizePlatform(video.platform),
      title: (video.title || 'Favorite Video').slice(0, 300),
      author: {
        name: (video.author?.name || 'Creator').slice(0, 100),
        handle: (video.author?.handle || '@creator').slice(0, 100),
        avatarUrl: isSafeHttpUrl(video.author?.avatarUrl) ? video.author.avatarUrl : '',
        verified: Boolean(video.author?.verified),
      },
      duration: (video.duration || '00:30').slice(0, 32),
      durationSeconds: Number.isFinite(video.durationSeconds) ? video.durationSeconds : 0,
      thumbnailUrl: isSafeHttpUrl(video.thumbnailUrl) ? video.thumbnailUrl : '',
      previewVideoUrl: (video.previewVideoUrl || '').slice(0, 2048),
      audioUrl: isSafeHttpUrl(video.audioUrl) ? video.audioUrl : '',
      views: (video.views || '0').slice(0, 32),
      likes: (video.likes || '0').slice(0, 32),
      date: (video.date || 'Saved').slice(0, 32),
      resolutions: Array.isArray(video.resolutions)
        ? video.resolutions.slice(0, 16).map(sanitizeResolution)
        : [],
      savedAt: new Date().toISOString(),
    });
  } else {
    await remove(targetRef);
  }
}
