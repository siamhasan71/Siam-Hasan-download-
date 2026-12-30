import { DownloadedFileRecord } from '../types';

const DB_NAME = 'siam_downloads_db';
const DB_VERSION = 1;
const META_STORE = 'files';
const BLOB_STORE = 'blobs';

function isIndexedDbSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openDownloadsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isIndexedDbSupported()) {
      reject(new Error('IndexedDB is not supported in this browser'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(BLOB_STORE)) {
        db.createObjectStore(BLOB_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open downloads database'));
  });
}

const FALLBACK_META_KEY = 'siam_saved_downloads_meta';

function readFallbackMeta(): DownloadedFileRecord[] {
  try {
    const raw = localStorage.getItem(FALLBACK_META_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeFallbackMeta(items: DownloadedFileRecord[]): void {
  try {
    localStorage.setItem(FALLBACK_META_KEY, JSON.stringify(items.slice(0, 100)));
  } catch {
    // Ignore storage quota errors
  }
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  if (bytes >= 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }
  return `${Math.round(bytes)} B`;
}

export function formatSpeed(bps?: number): string {
  if (!bps || !Number.isFinite(bps) || bps <= 0) return '';
  if (bps >= 1024 * 1024) {
    return `${(bps / (1024 * 1024)).toFixed(1)} MB/s`;
  }
  if (bps >= 1024) {
    return `${Math.round(bps / 1024)} KB/s`;
  }
  return `${Math.round(bps)} B/s`;
}

export async function saveDownloadedFile(
  record: Omit<DownloadedFileRecord, 'hasLocalBlob'>,
  blob?: Blob
): Promise<DownloadedFileRecord> {
  // Store binary blob up to 150 MB in IndexedDB so files stay playable offline in the app
  const MAX_LOCAL_BLOB_BYTES = 150 * 1024 * 1024;
  const shouldStoreBlob = Boolean(blob && blob.size > 0 && blob.size <= MAX_LOCAL_BLOB_BYTES);

  const finalRecord: DownloadedFileRecord = {
    ...record,
    hasLocalBlob: shouldStoreBlob,
  };

  if (!isIndexedDbSupported()) {
    const fallbackRecord = { ...finalRecord, hasLocalBlob: false };
    const existing = readFallbackMeta().filter((item) => item.id !== fallbackRecord.id);
    writeFallbackMeta([fallbackRecord, ...existing]);
    return fallbackRecord;
  }

  let db: IDBDatabase | null = null;
  try {
    db = await openDownloadsDb();

    // First try storing metadata + blob together
    if (shouldStoreBlob && blob) {
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db!.transaction([META_STORE, BLOB_STORE], 'readwrite');
          tx.objectStore(META_STORE).put(finalRecord);
          tx.objectStore(BLOB_STORE).put({ id: finalRecord.id, blob });
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        });
        return finalRecord;
      } catch (quotaErr) {
        console.warn('[DownloadStore] Blob storage failed (likely quota), saving metadata only:', quotaErr);
      }
    }

    // Fallback: store metadata only
    const metaOnlyRecord: DownloadedFileRecord = { ...finalRecord, hasLocalBlob: false };
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction([META_STORE], 'readwrite');
      tx.objectStore(META_STORE).put(metaOnlyRecord);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return metaOnlyRecord;
  } catch (err) {
    console.warn('[DownloadStore] IndexedDB save error, falling back to localStorage metadata:', err);
    const fallbackRecord = { ...finalRecord, hasLocalBlob: false };
    const existing = readFallbackMeta().filter((item) => item.id !== fallbackRecord.id);
    writeFallbackMeta([fallbackRecord, ...existing]);
    return fallbackRecord;
  } finally {
    db?.close();
  }
}

export async function listDownloadedFiles(): Promise<DownloadedFileRecord[]> {
  if (!isIndexedDbSupported()) {
    return readFallbackMeta();
  }

  let db: IDBDatabase | null = null;
  try {
    db = await openDownloadsDb();
    const items = await new Promise<DownloadedFileRecord[]>((resolve, reject) => {
      const tx = db!.transaction([META_STORE], 'readonly');
      const req = tx.objectStore(META_STORE).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => reject(req.error);
    });
    return items.sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''));
  } catch (err) {
    console.warn('[DownloadStore] Failed to list IndexedDB downloads:', err);
    return readFallbackMeta();
  } finally {
    db?.close();
  }
}

export async function getDownloadedFileBlob(id: string): Promise<Blob | null> {
  if (!isIndexedDbSupported()) return null;
  let db: IDBDatabase | null = null;
  try {
    db = await openDownloadsDb();
    const entry = await new Promise<{ id: string; blob?: Blob } | undefined>((resolve, reject) => {
      const tx = db!.transaction([BLOB_STORE], 'readonly');
      const req = tx.objectStore(BLOB_STORE).get(id);
      req.onsuccess = () => resolve(req.result as { id: string; blob?: Blob } | undefined);
      req.onerror = () => reject(req.error);
    });
    return entry?.blob instanceof Blob ? entry.blob : null;
  } catch (err) {
    console.warn('[DownloadStore] Failed to load blob:', err);
    return null;
  } finally {
    db?.close();
  }
}

export async function deleteDownloadedFile(id: string): Promise<void> {
  const existing = readFallbackMeta().filter((item) => item.id !== id);
  writeFallbackMeta(existing);

  if (!isIndexedDbSupported()) return;
  let db: IDBDatabase | null = null;
  try {
    db = await openDownloadsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction([META_STORE, BLOB_STORE], 'readwrite');
      tx.objectStore(META_STORE).delete(id);
      tx.objectStore(BLOB_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('[DownloadStore] Failed to delete item:', err);
  } finally {
    db?.close();
  }
}

export async function clearAllDownloadedFiles(): Promise<void> {
  writeFallbackMeta([]);
  if (!isIndexedDbSupported()) return;
  let db: IDBDatabase | null = null;
  try {
    db = await openDownloadsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction([META_STORE, BLOB_STORE], 'readwrite');
      tx.objectStore(META_STORE).clear();
      tx.objectStore(BLOB_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('[DownloadStore] Failed to clear downloads:', err);
  } finally {
    db?.close();
  }
}
