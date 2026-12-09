import { Platform, VideoMetadata, VideoResolution } from '../types';
import { fetchVideoFromApi, detectPlatform, isValidUrl } from '../services/api';
import { formatDuration } from './formatters';

export { detectPlatform, isValidUrl, formatDuration };

export interface DownloadResult {
  success: boolean;
  filename: string;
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
  onProgress?: (percent: number) => void
): Promise<DownloadResult> {
  const directVideoUrl = resolution.downloadUrl || video.previewVideoUrl;

  if (!directVideoUrl || !isValidUrl(directVideoUrl)) {
    throw new Error('Failed to fetch video stream. Please check the URL or API Key.');
  }

  const safeTitle = (video.title || 'video')
    .replace(/[^a-zA-Z0-9]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 32);
  const ext = resolution.format === 'mp3' ? 'mp3' : 'mp4';
  const cleanRes = resolution.resolution.replace(/[^a-zA-Z0-9]/g, '');
  const filename = `SiamDownloader_${video.platform.toUpperCase()}_${cleanRes}_${safeTitle}.${ext}`;

  if (onProgress) onProgress(15);

  const isCORSConstrained =
    video.platform === 'tiktok' ||
    video.platform === 'instagram' ||
    video.platform === 'facebook' ||
    directVideoUrl.includes('tiktok') ||
    directVideoUrl.includes('tikwm') ||
    directVideoUrl.includes('byteoversea') ||
    directVideoUrl.includes('cdninstagram') ||
    directVideoUrl.includes('facebook') ||
    directVideoUrl.includes('fbcdn.net');

  const isAudioFormat = resolution.format === 'mp3' || ext === 'mp3';
  const isUpstreamPureAudio = directVideoUrl.endsWith('.mp3') || directVideoUrl.includes('/music/');

  // Strategy 1: Attempt direct client-side blob fetching first ONLY for non-audio or genuine audio streams
  // If user wants MP3 from a video stream, NEVER fetch raw video blob directly; always route to /api/download-stream for FFmpeg MP3 transcoding!
  if (!isCORSConstrained && (!isAudioFormat || isUpstreamPureAudio)) {
    try {
      if (onProgress) onProgress(30);
      const directRes = await fetch(directVideoUrl, { mode: 'cors' });
      if (directRes.ok) {
        if (onProgress) onProgress(65);
        const blob = await directRes.blob();
        if (blob.size > 1024) {
          const blobUrl = window.URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.style.display = 'none';
          a.href = blobUrl;
          a.download = filename;
          document.body.appendChild(a);
          a.click();

          setTimeout(() => {
            window.URL.revokeObjectURL(blobUrl);
            document.body.removeChild(a);
          }, 1500);

          if (onProgress) onProgress(100);
          return { success: true, filename };
        }
      }
    } catch (corsErr) {
      console.warn('Direct client blob fetch restricted by CORS, routing via streaming proxy with Content-Disposition headers', corsErr);
    }
  }

  // Strategy 2: Proxy through server streaming endpoint (/api/download-stream)
  // Sends format and isAudio flags so server can extract genuine MP3 audio via FFmpeg
  const proxyUrl = `/api/download-stream?url=${encodeURIComponent(directVideoUrl)}&filename=${encodeURIComponent(filename)}&format=${isAudioFormat ? 'mp3' : 'mp4'}&isAudio=${isAudioFormat}`;

  try {
    if (onProgress) onProgress(50);
    const proxyRes = await fetch(proxyUrl);
    if (proxyRes.ok) {
      if (onProgress) onProgress(80);
      const blob = await proxyRes.blob();
      if (blob.size > 1024) {
        const blobUrl = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.style.display = 'none';
        a.href = blobUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();

        setTimeout(() => {
          window.URL.revokeObjectURL(blobUrl);
          document.body.removeChild(a);
        }, 1500);

        if (onProgress) onProgress(100);
        return { success: true, filename };
      }
    }
  } catch (proxyBlobErr) {
    console.warn('Proxy blob in-memory fetch failed, triggering direct proxy download link', proxyBlobErr);
  }

  // Strategy 3: Trigger hidden <a> tag pointing directly to /api/download-stream
  // The server sends Content-Disposition: attachment; filename="${filename}"
  // which forces the browser to trigger a native file download directly without opening a new tab
  try {
    if (onProgress) onProgress(90);
    const a = document.createElement('a');
    a.style.display = 'none';
    a.href = proxyUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();

    setTimeout(() => {
      document.body.removeChild(a);
    }, 1000);

    if (onProgress) onProgress(100);
    return { success: true, filename };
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
  onProgress?: (percent: number) => void
): Promise<DownloadResult> {
  // Find dedicated audio resolution or construct one
  let audioRes = video.resolutions.find(
    (r) => r.format === 'mp3' || r.resolution.toUpperCase() === 'MP3' || r.label.toLowerCase().includes('audio')
  );

  // If audioTargetUrl is a webpage URL (like tiktok.com/@...), do not use it; use the actual audioUrl or streamUrl
  const isValidMediaStream =
    audioTargetUrl &&
    isValidUrl(audioTargetUrl) &&
    !audioTargetUrl.includes('tiktok.com/@') &&
    !audioTargetUrl.includes('facebook.com/') &&
    !audioTargetUrl.includes('instagram.com/reel') &&
    !audioTargetUrl.includes('instagram.com/p/');

  const streamToUse =
    (isValidMediaStream ? audioTargetUrl : '') ||
    video.audioUrl ||
    audioRes?.downloadUrl ||
    video.previewVideoUrl;

  const resolvedAudioRes: VideoResolution = {
    id: audioRes?.id || `audio-${Date.now()}`,
    label: audioRes?.label || 'Original Audio · MP3 (320kbps)',
    resolution: 'MP3',
    format: 'mp3',
    size: audioRes?.size || '3.5 MB',
    noWatermark: true,
    downloadUrl: streamToUse,
  };

  return await downloadMediaFile(video, resolvedAudioRes, onProgress);
}

/**
 * Dedicated Video/MP4 Download Function:
 * Resolves requested resolution (1080p, 720p, 480p) and triggers native video file download
 */
export async function downloadVideo(
  video: VideoMetadata,
  selectedResolutionOrQuality: string | VideoResolution = '1080p',
  onProgress?: (percent: number) => void
): Promise<DownloadResult> {
  let targetRes: VideoResolution | undefined;

  if (typeof selectedResolutionOrQuality === 'object') {
    targetRes = selectedResolutionOrQuality;
  } else {
    const qualityStr = selectedResolutionOrQuality.toLowerCase();
    targetRes =
      video.resolutions.find(
        (r) => r.format !== 'mp3' && r.resolution.toLowerCase().includes(qualityStr)
      ) ||
      video.resolutions.find((r) => r.format !== 'mp3') ||
      video.resolutions[0];
  }

  if (!targetRes) {
    targetRes = {
      id: `video-${Date.now()}`,
      label: '1080p Full HD (Clean Stream)',
      resolution: '1080p',
      format: 'mp4',
      size: 'HD Video',
      noWatermark: true,
      downloadUrl: video.previewVideoUrl,
    };
  }

  return await downloadMediaFile(video, targetRes, onProgress);
}

