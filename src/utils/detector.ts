import { Platform, VideoMetadata, VideoResolution, DownloadProgressInfo, DownloadPhase } from '../types';
import { fetchVideoFromApi, detectPlatform, isValidUrl } from '../services/api';
import { formatDuration } from './formatters';

export { detectPlatform, isValidUrl, formatDuration };

export interface DownloadResult {
  success: boolean;
  filename: string;
  blob?: Blob;
  sizeBytes?: number;
  mimeType?: string;
  actualResolution?: string;
  usedFallback?: boolean;
}

export interface VideoQualityOption {
  q: string;
  label: string;
  badge?: string;
  height: number;
  res: VideoResolution;
}

export function parseResolutionHeight(raw?: string): number {
  if (!raw) return 0;
  const lower = raw.toLowerCase();
  if (lower.includes('4k') || lower.includes('2160')) return 2160;
  if (lower.includes('2k') || lower.includes('1440')) return 1440;
  const m = lower.match(/(\d{3,4})\s*p/);
  if (m) return Number(m[1]) || 0;
  const x = lower.match(/(\d{3,4})\s*x\s*(\d{3,4})/);
  if (x) return Math.min(Number(x[1]) || 0, Number(x[2]) || 0);
  return 0;
}

function getQualityOptionSubtitle(resolution: string, noWatermark: boolean): string {
  const h = parseResolutionHeight(resolution);
  if (!noWatermark) return 'Watermarked MP4';
  if (h >= 2160) return '4K Ultra HD';
  if (h >= 1440) return '2K QHD';
  if (h >= 1080) return 'Full HD (Clean)';
  if (h >= 720) return 'HD Clean Stream';
  if (h >= 540) return 'High SD MP4';
  if (h >= 480) return 'Standard MP4';
  if (h >= 360) return 'Fast Download';
  if (h > 0) return 'Compact MP4';
  return 'Clean HD MP4';
}

export function getAvailableVideoQualities(resolutions?: VideoResolution[]): VideoQualityOption[] {
  if (!resolutions || resolutions.length === 0) return [];
  const videoResolutions = resolutions.filter(
    (r) =>
      r.format !== 'mp3' &&
      r.resolution.toUpperCase() !== 'MP3' &&
      !r.resolution.toLowerCase().includes('kbps')
  );

  // Deduplicate by normalized resolution key, preferring noWatermark + mp4 over watermarked/webm
  const bestByKey = new Map<string, VideoResolution>();
  for (const r of videoResolutions) {
    const height = parseResolutionHeight(r.resolution);
    const key = height > 0 ? `${height}p` : r.resolution.trim().toLowerCase();
    const existing = bestByKey.get(key);
    if (!existing) {
      bestByKey.set(key, r);
      continue;
    }
    const existingRank = (existing.noWatermark ? 10 : 0) + (existing.format === 'mp4' ? 5 : 0);
    const candidateRank = (r.noWatermark ? 10 : 0) + (r.format === 'mp4' ? 5 : 0);
    if (candidateRank > existingRank) {
      bestByKey.set(key, r);
    }
  }

  const sorted: VideoQualityOption[] = Array.from(bestByKey.values())
    .map((res): VideoQualityOption => {
      const height = parseResolutionHeight(res.resolution);
      const q = height > 0 ? `${height}p` : res.resolution;
      return {
        q,
        label: getQualityOptionSubtitle(q, res.noWatermark),
        height,
        res,
      };
    })
    .sort((a, b) => {
      if (b.height !== a.height) return b.height - a.height;
      if (a.res.noWatermark !== b.res.noWatermark) return a.res.noWatermark ? -1 : 1;
      return 0;
    });

  // Show up to 4 top clean options so the grid stays crisp and matches real available streams
  const capped = sorted.slice(0, 4);
  if (capped.length > 0) {
    capped[0].badge = 'BEST';
  }
  return capped;
}

class ServerDownloadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ServerDownloadError';
  }
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const blobUrl = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.style.display = 'none';
  a.href = blobUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    window.URL.revokeObjectURL(blobUrl);
    if (a.parentNode) {
      a.parentNode.removeChild(a);
    }
  }, 1500);
}

async function readResponseWithProgress(
  res: Response,
  defaultMimeType: string,
  emit: (info: DownloadProgressInfo) => void
): Promise<Blob> {
  const contentLengthHeader = res.headers.get('content-length');
  const totalBytes = contentLengthHeader ? parseInt(contentLengthHeader, 10) : 0;
  const safeTotal = Number.isFinite(totalBytes) && totalBytes > 0 ? totalBytes : 0;
  const mimeType = (res.headers.get('content-type') || defaultMimeType).split(';')[0].trim() || defaultMimeType;

  if (!res.body || typeof res.body.getReader !== 'function') {
    const blob = await res.blob();
    emit({
      percent: 100,
      loadedBytes: blob.size,
      totalBytes: safeTotal || blob.size,
      speedBps: 0,
      phase: 'saving',
    });
    return blob;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loadedBytes = 0;
  const startTime = Date.now();
  let lastEmitTime = 0;

  emit({
    percent: safeTotal > 0 ? 1 : 10,
    loadedBytes: 0,
    totalBytes: safeTotal,
    speedBps: 0,
    phase: 'downloading',
  });

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.byteLength > 0) {
      chunks.push(value);
      loadedBytes += value.byteLength;

      const now = Date.now();
      if (now - lastEmitTime >= 100) {
        const elapsedSec = Math.max(0.1, (now - startTime) / 1000);
        const speedBps = loadedBytes / elapsedSec;
        const percent =
          safeTotal > 0
            ? Math.min(99, Math.max(1, Math.round((loadedBytes / safeTotal) * 100)))
            : Math.min(95, Math.max(10, Math.round(10 + 85 * (1 - Math.exp(-loadedBytes / (3 * 1024 * 1024))))));

        emit({
          percent,
          loadedBytes,
          totalBytes: safeTotal,
          speedBps,
          phase: 'downloading',
        });
        lastEmitTime = now;
      }
    }
  }

  const blob = new Blob(chunks as BlobPart[], { type: mimeType });
  const totalElapsedSec = Math.max(0.1, (Date.now() - startTime) / 1000);
  emit({
    percent: 99,
    loadedBytes: blob.size,
    totalBytes: safeTotal || blob.size,
    speedBps: blob.size / totalElapsedSec,
    phase: 'saving',
  });

  return blob;
}

export function unwrapProxyUrl(rawUrl?: string): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('/api/video-proxy')) {
    try {
      const parsed = new URL(trimmed, 'http://localhost');
      const inner = parsed.searchParams.get('url');
      if (inner && isValidUrl(inner)) return inner.trim();
    } catch {
      return '';
    }
  }
  return trimmed;
}

function isSocialWebpageUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase();

    if (host.includes('tiktok.com') && (path.includes('/@') || path.includes('/video/'))) {
      return true;
    }
    if (host.includes('instagram.com') && (path.includes('/reel') || path.includes('/p/') || path.includes('/tv/'))) {
      return true;
    }
    if (
      (host.includes('facebook.com') || host === 'fb.watch' || host === 'fb.com') &&
      !host.includes('fbcdn.net')
    ) {
      return true;
    }
    if ((host.includes('youtube.com') || host === 'youtu.be') && !host.includes('googlevideo.com')) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function normalizeBitrate(raw?: string): string {
  if (!raw) return '320k';
  const match = raw.toLowerCase().match(/\b(320|256|192|128)(?:k|kbps)?\b/);
  return match ? `${match[1]}k` : '320k';
}

/**
 * Dynamically fetch video metadata via API with real URL parsing
 */
export async function fetchVideoMetadata(url: string): Promise<VideoMetadata> {
  const cleanUrl = url.trim();
  if (!cleanUrl) {
    throw new Error('Please provide a valid video link.');
  }

  try {
    return await fetchVideoFromApi(cleanUrl);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to fetch video stream. Please check the URL or API Key.';
    throw new Error(msg);
  }
}

/**
 * Client-side download handler:
 * Forces the browser to start an immediate file download directly
 * (using stream blob or same-origin proxy with Content-Disposition: attachment).
 * Never opens video in a new tab or plays inline.
 */
export async function downloadMediaFile(
  video: VideoMetadata,
  resolution: VideoResolution,
  onProgress?: (percent: number) => void,
  fallbackUrl?: string,
  bitrate?: string,
  onProgressDetail?: (info: DownloadProgressInfo) => void
): Promise<DownloadResult> {
  const emit = (info: DownloadProgressInfo) => {
    if (onProgress) onProgress(info.percent);
    if (onProgressDetail) onProgressDetail(info);
  };

  let directVideoUrl = unwrapProxyUrl(resolution.downloadUrl || video.previewVideoUrl);
  const distinctFallbackRes =
    video.resolutions.find((r) => {
      const u = unwrapProxyUrl(r.downloadUrl);
      return r.format !== 'mp3' && isValidUrl(u) && u !== directVideoUrl;
    }) ||
    video.resolutions.find((r) => r.format !== 'mp3' && isValidUrl(unwrapProxyUrl(r.downloadUrl)));

  const resolvedFallbackUrl =
    (unwrapProxyUrl(fallbackUrl) && unwrapProxyUrl(fallbackUrl) !== directVideoUrl
      ? unwrapProxyUrl(fallbackUrl)
      : '') ||
    (unwrapProxyUrl(video.previewVideoUrl) && unwrapProxyUrl(video.previewVideoUrl) !== directVideoUrl
      ? unwrapProxyUrl(video.previewVideoUrl)
      : '') ||
    unwrapProxyUrl(distinctFallbackRes?.downloadUrl);

  if ((!directVideoUrl || !isValidUrl(directVideoUrl)) && resolvedFallbackUrl && isValidUrl(resolvedFallbackUrl)) {
    directVideoUrl = resolvedFallbackUrl;
  }

  if (!directVideoUrl || !isValidUrl(directVideoUrl)) {
    throw new Error('Failed to fetch video stream. Please check the URL or API Key.');
  }

  const safeTitle = (video.title || 'video')
    .replace(/[^a-zA-Z0-9]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 32);
  const ext = resolution.format === 'mp3' ? 'mp3' : 'mp4';
  const isAudioFormat = resolution.format === 'mp3' || ext === 'mp3';
  const defaultMimeType = isAudioFormat ? 'audio/mpeg' : 'video/mp4';
  const bitrateParam = normalizeBitrate(bitrate || resolution.bitrate || resolution.label);
  const cleanRes = isAudioFormat
    ? `MP3_${bitrateParam}bps`
    : resolution.resolution.replace(/[^a-zA-Z0-9]/g, '');
  const filename = `SiamDownloader_${video.platform.toUpperCase()}_${cleanRes}_${safeTitle}.${ext}`;

  emit({ percent: 3, loadedBytes: 0, totalBytes: 0, speedBps: 0, phase: 'connecting' });

  const isGoogleVideo = directVideoUrl.includes('googlevideo.com');
  const resolvedAudioUrl = unwrapProxyUrl(video.audioUrl);
  const needsServerMux =
    !isAudioFormat &&
    (isGoogleVideo ||
      resolution.format === 'webm' ||
      (Boolean(resolvedAudioUrl) && isValidUrl(resolvedAudioUrl) && resolvedAudioUrl !== directVideoUrl && isGoogleVideo));

  const isCORSConstrained =
    isGoogleVideo ||
    needsServerMux ||
    video.platform === 'tiktok' ||
    video.platform === 'instagram' ||
    video.platform === 'facebook' ||
    directVideoUrl.includes('tiktok') ||
    directVideoUrl.includes('tikwm') ||
    directVideoUrl.includes('byteoversea') ||
    directVideoUrl.includes('cdninstagram') ||
    directVideoUrl.includes('facebook') ||
    directVideoUrl.includes('fbcdn.net');

  const isUpstreamPureAudio =
    directVideoUrl.toLowerCase().includes('.mp3') || directVideoUrl.includes('/music/');

  // Strategy 1: Attempt direct client-side blob fetching first ONLY for non-audio or exact-bitrate pure MP3 streams
  if (!isCORSConstrained && (!isAudioFormat || (isUpstreamPureAudio && bitrateParam === '320k'))) {
    try {
      emit({ percent: 5, loadedBytes: 0, totalBytes: 0, speedBps: 0, phase: 'preparing' });
      const directRes = await fetch(directVideoUrl, { mode: 'cors' });
      const directType = (directRes.headers.get('content-type') || '').toLowerCase();
      if (directRes.ok && !directType.includes('text/html') && !directType.includes('application/json')) {
        const blob = await readResponseWithProgress(directRes, defaultMimeType, emit);
        if (blob.size > 1024) {
          triggerBlobDownload(blob, filename);
          emit({
            percent: 100,
            loadedBytes: blob.size,
            totalBytes: blob.size,
            speedBps: 0,
            phase: 'completed',
          });
          return {
            success: true,
            filename,
            blob,
            sizeBytes: blob.size,
            mimeType: blob.type || defaultMimeType,
            actualResolution: isAudioFormat ? 'MP3' : resolution.resolution,
            usedFallback: false,
          };
        }
      }
    } catch (corsErr) {
      console.warn('Direct client blob fetch restricted by CORS, routing via streaming proxy with Content-Disposition headers', corsErr);
    }
  }

  // Strategy 2: Proxy through server streaming endpoint (/api/download-stream)
  const params = new URLSearchParams({
    url: directVideoUrl,
    filename,
    format: isAudioFormat ? 'mp3' : 'mp4',
    isAudio: String(isAudioFormat),
  });
  if (resolvedFallbackUrl && isValidUrl(resolvedFallbackUrl) && resolvedFallbackUrl !== directVideoUrl) {
    params.set('fallbackUrl', resolvedFallbackUrl);
  }
  if (!isAudioFormat && resolvedAudioUrl && isValidUrl(resolvedAudioUrl) && resolvedAudioUrl !== directVideoUrl) {
    params.set('audioUrl', resolvedAudioUrl);
  }
  if (isAudioFormat) {
    params.set('bitrate', bitrateParam);
  }
  const proxyUrl = `/api/download-stream?${params.toString()}`;

  try {
    emit({ percent: 6, loadedBytes: 0, totalBytes: 0, speedBps: 0, phase: 'preparing' });
    const proxyRes = await fetch(proxyUrl);
    if (!proxyRes.ok) {
      const errData = await proxyRes.json().catch(() => null);
      throw new ServerDownloadError(
        errData?.error || `Server download failed with status ${proxyRes.status}`
      );
    }

    const proxyType = (proxyRes.headers.get('content-type') || '').toLowerCase();
    if (proxyType.includes('text/html') || proxyType.includes('application/json')) {
      throw new ServerDownloadError('Upstream returned an invalid HTML/JSON response instead of media');
    }

    const serverActualRes = (proxyRes.headers.get('x-actual-resolution') || '').trim();
    const serverUsedFallback = proxyRes.headers.get('x-used-fallback') === 'true';

    const blob = await readResponseWithProgress(proxyRes, defaultMimeType, emit);
    if (blob.size > 512) {
      triggerBlobDownload(blob, filename);
      emit({
        percent: 100,
        loadedBytes: blob.size,
        totalBytes: blob.size,
        speedBps: 0,
        phase: 'completed',
      });
      return {
        success: true,
        filename,
        blob,
        sizeBytes: blob.size,
        mimeType: blob.type || defaultMimeType,
        actualResolution: isAudioFormat ? 'MP3' : serverActualRes || resolution.resolution,
        usedFallback: serverUsedFallback,
      };
    }
    throw new ServerDownloadError('Downloaded media stream was empty');
  } catch (proxyBlobErr) {
    if (proxyBlobErr instanceof ServerDownloadError) {
      throw proxyBlobErr;
    }
    console.warn('Proxy blob in-memory fetch failed, triggering direct proxy download link', proxyBlobErr);
  }

  // Strategy 3: Trigger hidden <a> tag pointing directly to /api/download-stream
  try {
    emit({ percent: 90, loadedBytes: 0, totalBytes: 0, speedBps: 0, phase: 'saving' });
    const a = document.createElement('a');
    a.style.display = 'none';
    a.href = proxyUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();

    setTimeout(() => {
      if (a.parentNode) {
        a.parentNode.removeChild(a);
      }
    }, 1000);

    emit({ percent: 100, loadedBytes: 0, totalBytes: 0, speedBps: 0, phase: 'completed' });
    return { success: true, filename, mimeType: defaultMimeType };
  } catch (err: unknown) {
    console.error('All download mechanisms failed:', err);
    throw new Error('Failed to download media file. Please check connection or source URL.');
  }
}

/**
 * Dedicated Audio/MP3 Download Function:
 * Extracts audio track or MP3 resolution and triggers native audio file download
 */
export async function downloadAudio(
  video: VideoMetadata,
  audioTargetUrl?: string,
  onProgress?: (percent: number) => void,
  audioQuality?: string,
  onProgressDetail?: (info: DownloadProgressInfo) => void
): Promise<DownloadResult> {
  const audioRes = video.resolutions.find(
    (r) => r.format === 'mp3' || r.resolution.toUpperCase() === 'MP3' || r.label.toLowerCase().includes('audio')
  );

  const fallbackVideoRes = video.resolutions.find(
    (r) => r.format !== 'mp3' && isValidUrl(unwrapProxyUrl(r.downloadUrl))
  );
  const fallbackVideoUrl =
    unwrapProxyUrl(fallbackVideoRes?.downloadUrl) || unwrapProxyUrl(video.previewVideoUrl);

  const unwrappedTarget = unwrapProxyUrl(audioTargetUrl);
  const unwrappedVideoAudio = unwrapProxyUrl(video.audioUrl);
  const unwrappedAudioRes = unwrapProxyUrl(audioRes?.downloadUrl);

  const streamToUse =
    (unwrappedTarget && isValidUrl(unwrappedTarget) && !isSocialWebpageUrl(unwrappedTarget) ? unwrappedTarget : '') ||
    (unwrappedVideoAudio && isValidUrl(unwrappedVideoAudio) ? unwrappedVideoAudio : '') ||
    (unwrappedAudioRes && isValidUrl(unwrappedAudioRes) ? unwrappedAudioRes : '') ||
    fallbackVideoUrl;

  const requestedBitrate = audioQuality || audioRes?.bitrate || '320 kbps';
  const normalizedBitrate = normalizeBitrate(requestedBitrate);

  const resolvedAudioRes: VideoResolution = {
    id: audioRes?.id || `audio-${Date.now()}`,
    label: audioRes?.label || `Original Audio · MP3 (${normalizedBitrate}bps)`,
    resolution: 'MP3',
    format: 'mp3',
    bitrate: requestedBitrate,
    size: audioRes?.size || '3.5 MB',
    noWatermark: true,
    downloadUrl: streamToUse,
  };

  return await downloadMediaFile(
    video,
    resolvedAudioRes,
    onProgress,
    fallbackVideoUrl,
    requestedBitrate,
    onProgressDetail
  );
}

/**
 * Dedicated Video/MP4 Download Function:
 * Resolves requested resolution (1080p, 720p, 480p) and triggers native video file download
 */
export async function downloadVideo(
  video: VideoMetadata,
  selectedResolutionOrQuality: string | VideoResolution = '1080p',
  onProgress?: (percent: number) => void,
  onProgressDetail?: (info: DownloadProgressInfo) => void
): Promise<DownloadResult> {
  let targetRes: VideoResolution | undefined;
  const videoCandidates = video.resolutions.filter(
    (r) =>
      r.format !== 'mp3' &&
      r.resolution.toUpperCase() !== 'MP3' &&
      !r.resolution.toLowerCase().includes('kbps')
  );

  if (typeof selectedResolutionOrQuality === 'object') {
    targetRes = selectedResolutionOrQuality;
  } else {
    const requestedHeight = parseResolutionHeight(selectedResolutionOrQuality);
    const qualityStr = selectedResolutionOrQuality.toLowerCase().trim();

    if (requestedHeight > 0) {
      targetRes =
        videoCandidates.find(
          (r) => r.format === 'mp4' && r.noWatermark && parseResolutionHeight(r.resolution) === requestedHeight
        ) ||
        videoCandidates.find(
          (r) => r.format === 'mp4' && parseResolutionHeight(r.resolution) === requestedHeight
        ) ||
        videoCandidates.find(
          (r) => parseResolutionHeight(r.resolution) === requestedHeight
        );
    }

    if (!targetRes) {
      targetRes =
        videoCandidates.find(
          (r) => r.format === 'mp4' && r.resolution.toLowerCase() === qualityStr
        ) ||
        videoCandidates.find((r) => r.format === 'mp4' && r.noWatermark) ||
        videoCandidates.find((r) => r.format === 'mp4') ||
        videoCandidates[0] ||
        video.resolutions[0];
    }
  }

  if (!targetRes) {
    targetRes = {
      id: `video-${Date.now()}`,
      label: 'HD Clean Stream',
      resolution: 'HD',
      format: 'mp4',
      size: 'HD Video',
      noWatermark: true,
      downloadUrl: unwrapProxyUrl(video.previewVideoUrl),
    };
  }

  // Only pass previewVideoUrl as fallback when it's distinct; server signals X-Used-Fallback if used
  const result = await downloadMediaFile(
    video,
    targetRes,
    onProgress,
    unwrapProxyUrl(video.previewVideoUrl),
    undefined,
    onProgressDetail
  );

  return {
    ...result,
    actualResolution: result.actualResolution || targetRes.resolution,
  };
}

export type { DownloadPhase };


