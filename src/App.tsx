/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  Menu, Zap, CheckCircle2, Shield, Lock, Gift, Link2, Clipboard, ArrowRight, 
  Play, Heart, MessageCircle, Share2, Music, Home, Clock, Download, Settings, 
  Sparkles, Check, ChevronRight, X, Layers, RefreshCw, AlertCircle, Eye,
  Volume2, ExternalLink, Trash2, CheckCircle, Copy, LogIn, LogOut, Search, User,
  FolderOpen
} from 'lucide-react';
import {
  Platform,
  VideoMetadata,
  VideoResolution,
  DownloadHistoryItem,
  UserAccount,
  ActiveDownloadTask,
  DownloadedFileRecord,
  DownloadProgressInfo,
} from './types';
import { 
  fetchVideoMetadata, 
  downloadMediaFile, 
  downloadAudio as downloadAudioUtil, 
  downloadVideo as downloadVideoUtil, 
  getAvailableVideoQualities,
  isValidUrl, 
  detectPlatform 
} from './utils/detector';
import {
  clearCloudHistory,
  deleteCloudHistoryItem,
  fetchCloudFavorites,
  fetchCloudHistory,
  logoutFromFirebase,
  saveCloudHistoryItem,
  setCloudFavorite,
  subscribeAuthChanges,
} from './services/firebaseAuth';
import {
  clearAllDownloadedFiles,
  deleteDownloadedFile,
  formatFileSize,
  formatSpeed,
  listDownloadedFiles,
  saveDownloadedFile,
} from './services/downloadStore';
import AuthPage from './components/AuthPage';
import DownloadsModal from './components/DownloadsModal';

export default function App() {
  // Persistent Firebase Authentication state (survives browser & server restarts)
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [isGuestMode, setIsGuestMode] = useState(false);
  const [showAuthPage, setShowAuthPage] = useState(true);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);

  const [videoUrl, setVideoUrl] = useState('');
  const [isExtracting, setIsExtracting] = useState(false);
  const [showResult, setShowResult] = useState(false); // Only true after user pastes/enters a link and clicks fetch
  const [selectedQuality, setSelectedQuality] = useState('1080p');
  const [activeTab, setActiveTab] = useState<'video' | 'audio'>('video');
  const [navTab, setNavTab] = useState<'home' | 'history' | 'favorites' | 'settings'>('home');
  const [credits, setCredits] = useState(15);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [downloadProgressInfo, setDownloadProgressInfo] = useState<DownloadProgressInfo | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  
  // Modals state
  const [isPlayingPreview, setIsPlayingPreview] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isDownloadsOpen, setIsDownloadsOpen] = useState(false);
  const [isFavoritesOpen, setIsFavoritesOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isClearHistoryConfirmOpen, setIsClearHistoryConfirmOpen] = useState(false);
  const [isClearingHistory, setIsClearingHistory] = useState(false);
  const [copiedCaption, setCopiedCaption] = useState(false);
  const [isCaptionExpanded, setIsCaptionExpanded] = useState(false);

  // Active live downloads & saved in-app downloads (IndexedDB)
  const [activeDownloads, setActiveDownloads] = useState<ActiveDownloadTask[]>([]);
  const [savedDownloads, setSavedDownloads] = useState<DownloadedFileRecord[]>([]);

  useEffect(() => {
    listDownloadedFiles()
      .then((items) => setSavedDownloads(items))
      .catch(() => {});
  }, []);

  const runningDownloads = useMemo(
    () => activeDownloads.filter((t) => t.phase !== 'completed' && t.phase !== 'failed'),
    [activeDownloads]
  );

  const upsertActiveDownload = (task: ActiveDownloadTask) => {
    setActiveDownloads((prev) => {
      const idx = prev.findIndex((t) => t.id === task.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = task;
        return next;
      }
      return [task, ...prev].slice(0, 10);
    });
  };

  const patchActiveDownload = (id: string, patch: Partial<ActiveDownloadTask>) => {
    setActiveDownloads((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  };

  const dismissActiveDownload = (id: string) => {
    setActiveDownloads((prev) => prev.filter((t) => t.id !== id));
  };

  const handleDeleteSavedDownload = async (id: string) => {
    await deleteDownloadedFile(id);
    setSavedDownloads((prev) => prev.filter((item) => item.id !== id));
    showToast('Removed from downloads');
  };

  const handleClearAllSavedDownloads = async () => {
    await clearAllDownloadedFiles();
    setSavedDownloads([]);
    showToast('All downloaded files cleared');
  };

  const copyTextToClipboard = async (text: string): Promise<boolean> => {
    const cleanText = text.trim();
    if (!cleanText) return false;

    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(cleanText);
        return true;
      }
    } catch {
      // Fallback below for WebView / iframe clipboard restrictions
    }

    try {
      const textArea = document.createElement('textarea');
      textArea.value = cleanText;
      textArea.setAttribute('readonly', '');
      textArea.style.position = 'fixed';
      textArea.style.top = '-9999px';
      textArea.style.left = '-9999px';
      document.body.appendChild(textArea);
      textArea.focus();
      textArea.select();
      textArea.setSelectionRange(0, cleanText.length);
      const ok = document.execCommand('copy');
      document.body.removeChild(textArea);
      return ok;
    } catch {
      return false;
    }
  };

  const handleCopyCaption = async (captionText: string, isCurrentCard = false) => {
    const ok = await copyTextToClipboard(captionText);
    if (ok) {
      if (isCurrentCard) {
        setCopiedCaption(true);
        setTimeout(() => setCopiedCaption(false), 2000);
      }
      showToast('Caption copied!');
    } else {
      showToast('Unable to copy caption. Please select and copy manually.');
    }
  };

  // History & Favorites storage
  const [history, setHistory] = useState<DownloadHistoryItem[]>([]);
  const [favorites, setFavorites] = useState<VideoMetadata[]>([]);
  const [historySearch, setHistorySearch] = useState('');
  const [isSyncingHistory, setIsSyncingHistory] = useState(false);

  useEffect(() => {
    if (!isClearHistoryConfirmOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isClearingHistory) {
        setIsClearHistoryConfirmOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isClearHistoryConfirmOpen, isClearingHistory]);

  const handleConfirmClearHistory = async () => {
    if (isClearingHistory) return;
    setIsClearingHistory(true);
    try {
      if (currentUser) {
        await clearCloudHistory(currentUser.id);
      } else {
        try {
          localStorage.removeItem('siam_history');
        } catch (_) {}
      }
      setHistory([]);
      setHistorySearch('');
      setIsClearHistoryConfirmOpen(false);
      showToast('History cleared');
    } catch (_) {
      showToast('Failed to clear history. Please try again.');
    } finally {
      setIsClearingHistory(false);
    }
  };

  // Active extracted video data (starts as null so no video is auto-displayed on app open)
  const [videoData, setVideoData] = useState<VideoMetadata | null>(null);

  useEffect(() => {
    setCopiedCaption(false);
    setIsCaptionExpanded(false);
  }, [videoData?.id, videoData?.url]);

  const availableVideoQualities = useMemo(
    () => getAvailableVideoQualities(videoData?.resolutions),
    [videoData?.resolutions]
  );

  // Video player performance, CORS proxy fallback, and streaming states
  const [isBuffering, setIsBuffering] = useState(false);
  const [videoStreamError, setVideoStreamError] = useState(false);
  const [inlinePlayerActive, setInlinePlayerActive] = useState(false);
  const [streamSourceIndex, setStreamSourceIndex] = useState(0);
  const videoPlayerRef = useRef<HTMLVideoElement>(null);
  const modalVideoRef = useRef<HTMLVideoElement>(null);

  const inputRef = useRef<HTMLInputElement>(null);

  /**
   * Resilient Video Stream Resolving Architecture:
   * 1. Local Range-Aware Express Proxy (/api/video-proxy?url=...)
   *    -> Primary stream: handles HTTP 206 Partial Content byte ranges, bypasses CORS,
   *       forwards appropriate upstream headers (tikwm, tiktok, meta cdn), and enables continuous playback past 3s.
   * 2. Direct Video CDN URL
   *    -> Fallback stream if the proxy is unavailable.
   */
  const getStreamCandidates = (data: VideoMetadata | null): string[] => {
    if (!data) return [];
    let rawUrl = '';

    // For YouTube, data.previewVideoUrl is the muxed H.264+AAC stream with audio;
    // avoid selecting adaptive video-only 1080p/720p DASH streams for inline preview playback
    if (data.platform === 'youtube' && data.previewVideoUrl) {
      rawUrl = data.previewVideoUrl;
    } else if (data.resolutions && data.resolutions.length > 0) {
      const chosen =
        data.resolutions.find((r) => r.format === 'mp4' && r.resolution.toLowerCase() === selectedQuality.toLowerCase()) ||
        data.resolutions.find((r) => r.format !== 'mp3') ||
        data.resolutions[0];
      if (chosen && chosen.downloadUrl) {
        rawUrl = chosen.downloadUrl;
      }
    }
    if (!rawUrl && data.previewVideoUrl) {
      rawUrl = data.previewVideoUrl;
    }

    if (rawUrl.includes('/api/video-proxy?url=')) {
      try {
        rawUrl = decodeURIComponent(rawUrl.split('/api/video-proxy?url=')[1]);
      } catch {
        // Keep rawUrl as fallback
      }
    }

    if (!rawUrl) return [];

    const proxyUrl = `/api/video-proxy?url=${encodeURIComponent(rawUrl)}`;
    const directUrl = rawUrl;

    // Local /api/video-proxy is Candidate #1 for all platforms because it supports
    // full HTTP 206 Range headers, proper platform headers, and bypasses CORS without stalling.
    const list: string[] = [proxyUrl, directUrl];
    return Array.from(new Set(list.filter(Boolean)));
  };

  const activeCandidates = getStreamCandidates(videoData);
  const currentActiveStream =
    activeCandidates[streamSourceIndex] || videoData?.previewVideoUrl || '';

  /**
   * Automatic stream fallback handler:
   * Progressively shifts to the next stream candidate ONLY upon real error event
   */
  const handleStreamError = () => {
    const candidates = getStreamCandidates(videoData);
    if (streamSourceIndex < candidates.length - 1) {
      const nextIdx = streamSourceIndex + 1;
      console.log(
        `[Stream Fallback] Stream source #${streamSourceIndex} error. Auto-switching to candidate #${nextIdx}:`,
        candidates[nextIdx]
      );
      setStreamSourceIndex(nextIdx);
      setIsBuffering(true);
      const v = modalVideoRef.current || videoPlayerRef.current;
      if (v) {
        v.src = candidates[nextIdx];
        v.load();
        v.play().catch(() => {});
      }
    } else {
      setIsBuffering(false);
      setVideoStreamError(true);
    }
  };

  const syncRealVideoDuration = (mediaDuration: number) => {
    if (!Number.isFinite(mediaDuration) || mediaDuration <= 0) return;
    const rounded = Math.round(mediaDuration);
    setVideoData((prev) => {
      if (!prev) return prev;
      if (prev.durationSeconds > 0 && Math.abs(prev.durationSeconds - rounded) <= 1) {
        return prev;
      }
      const hrs = Math.floor(rounded / 3600);
      const mins = Math.floor((rounded % 3600) / 60);
      const secs = rounded % 60;
      const formatted =
        hrs > 0
          ? `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
          : `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
      return {
        ...prev,
        duration: formatted,
        durationSeconds: rounded,
      };
    });
  };

  // Gentle buffering recovery: If the stream remains stalled in buffering for > 12s, attempt play()
  useEffect(() => {
    let timer: NodeJS.Timeout | null = null;
    if (isBuffering && videoData) {
      timer = setTimeout(() => {
        const v = modalVideoRef.current || videoPlayerRef.current;
        if (v && v.paused) {
          v.play().catch(() => {});
        }
      }, 12000);
    }
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [isBuffering, videoData]);

  // Restore persistent Firebase Auth session automatically when reopening the app
  useEffect(() => {
    let active = true;
    const unsubscribe = subscribeAuthChanges(async (user) => {
      if (!active) return;

      if (user) {
        setCurrentUser(user);
        setIsGuestMode(false);
        setShowAuthPage(false);
        setIsCheckingAuth(false);
        setIsSyncingHistory(true);
        try {
          const [histRes, favRes] = await Promise.allSettled([
            fetchCloudHistory(user.id),
            fetchCloudFavorites(user.id),
          ]);
          if (!active) return;
          if (histRes.status === 'fulfilled') {
            setHistory(histRes.value);
          } else {
            console.warn('Cloud history sync notice:', histRes.reason);
          }
          if (favRes.status === 'fulfilled') {
            setFavorites(favRes.value);
          } else {
            console.warn('Cloud favorites sync notice:', favRes.reason);
          }
        } finally {
          if (active) setIsSyncingHistory(false);
        }
      } else {
        setCurrentUser(null);
        setIsCheckingAuth(false);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  // Load guest history & favorites only when in guest mode
  const loadGuestStorage = () => {
    try {
      const storedHistory = localStorage.getItem('siam_history');
      setHistory(storedHistory ? JSON.parse(storedHistory) : []);

      const storedFavs = localStorage.getItem('siam_favorites');
      setFavorites(storedFavs ? JSON.parse(storedFavs) : []);
    } catch (e) {
      console.warn('LocalStorage error:', e);
    }
  };

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3200);
  };

  /**
   * Persist searched or downloaded video link to Firestore (when logged in)
   * or guest browser storage.
   */
  const recordHistoryEntry = async (item: DownloadHistoryItem) => {
    const snapshotHistory = history;
    setHistory((prev) => {
      const existing = prev.find((h) => h.url === item.url);
      const merged: DownloadHistoryItem = {
        ...item,
        id: existing?.id || item.id,
        type: item.type === 'download' ? 'download' : existing?.type === 'download' ? 'download' : 'search',
        resolution:
          item.type === 'download'
            ? item.resolution
            : existing?.type === 'download'
              ? existing.resolution
              : item.resolution,
      };
      const next = [merged, ...prev.filter((h) => h.url !== item.url)].slice(0, 100);
      if (!currentUser) {
        try {
          localStorage.setItem('siam_history', JSON.stringify(next));
        } catch (_) {}
      }
      return next;
    });

    if (currentUser) {
      try {
        await saveCloudHistoryItem(currentUser.id, item, snapshotHistory);
      } catch (err) {
        console.warn('Failed to sync history item to Firebase:', err);
      }
    }
  };

  const handleAuthSuccess = async (user: UserAccount, mode: 'login' | 'register') => {
    setCurrentUser(user);
    setIsGuestMode(false);
    setShowAuthPage(false);
    setIsSyncingHistory(true);
    try {
      const [histRes, favRes] = await Promise.allSettled([
        fetchCloudHistory(user.id),
        fetchCloudFavorites(user.id),
      ]);
      const acctHistory = histRes.status === 'fulfilled' ? histRes.value : [];
      const acctFavs = favRes.status === 'fulfilled' ? favRes.value : [];
      setHistory(acctHistory);
      setFavorites(acctFavs);
      showToast(
        mode === 'register'
          ? `Welcome, ${user.name}! Account created.`
          : `Welcome back, ${user.name}! Loaded ${acctHistory.length} saved items.`
      );
    } catch {
      showToast(`Signed in as ${user.name}`);
    } finally {
      setIsSyncingHistory(false);
    }
  };

  const handleContinueGuest = () => {
    setIsGuestMode(true);
    setShowAuthPage(false);
    loadGuestStorage();
  };

  const handleLogout = () => {
    void logoutFromFirebase().catch(() => {});
    setCurrentUser(null);
    setIsGuestMode(false);
    setVideoData(null);
    setShowResult(false);
    setVideoUrl('');
    setHistory([]);
    setFavorites([]);
    setHistorySearch('');
    setIsMenuOpen(false);
    setIsHistoryOpen(false);
    setIsFavoritesOpen(false);
    setIsSettingsOpen(false);
    setShowAuthPage(true);
    showToast('Signed out from your account');
  };

  /**
   * Safe Clipboard Paste:
   * Only reads clipboard on explicit user click, with fallback for iframe policy blocks
   */
  const handlePaste = async () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
      try {
        const text = await navigator.clipboard.readText();
        if (text && text.trim()) {
          setVideoUrl(text.trim());
          showToast('Link pasted from clipboard!');
          return;
        }
      } catch (err) {
        // Fallback if browser/iframe permissions policy blocks readText
        console.warn('Clipboard readText restricted by permissions policy:', err);
      }
    }

    // Gentle fallback
    if (inputRef.current) {
      inputRef.current.focus();
    }
    showToast('Clipboard access restricted. Please press Ctrl+V or long-press.');
  };

  /**
   * Fetches real video stream and metadata from the extraction engine
   */
  const handleFetch = async (urlToFetch?: string) => {
    const targetUrl = (urlToFetch || videoUrl).trim();
    if (!targetUrl) {
      showToast('Please enter or paste a video link first');
      return;
    }

    setIsExtracting(true);
    setShowResult(false);

    try {
      // Connect to real backend extractor endpoint
      const realData = await fetchVideoMetadata(targetUrl);
      if (realData && realData.title) {
        setVideoData(realData);
        setStreamSourceIndex(0);
        setVideoStreamError(false);
        setIsBuffering(false);
        setShowResult(true);
        const bestVideoQ = getAvailableVideoQualities(realData.resolutions)[0]?.q || 'HD';
        setSelectedQuality(bestVideoQ);
        setActiveTab('video');
        showToast(`${realData.platform.toUpperCase()} video extracted & saved to history!`);

        // Automatically save pasted & searched link to history (account-synced when logged in)
        void recordHistoryEntry({
          id: `search-${Date.now()}`,
          title: realData.title,
          platform: realData.platform,
          thumbnailUrl: realData.thumbnailUrl,
          resolution: bestVideoQ,
          downloadedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          url: targetUrl,
          duration: realData.duration,
          type: 'search',
          savedAt: new Date().toISOString(),
        });

        // Smooth scroll to extraction result section
        setTimeout(() => {
          const element = document.getElementById('extraction-result');
          if (element) {
            element.scrollIntoView({ behavior: 'smooth' });
          }
        }, 150);
      } else {
        throw new Error('Failed to find downloadable stream for this video.');
      }
    } catch (err: unknown) {
      console.warn('Fetch failed:', err);
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Could not extract video from this link. Please check that the post is public and try again.';
      setShowResult(false);
      setVideoData(null);
      showToast(msg);
    } finally {
      setIsExtracting(false);
    }
  };

  // Determine active audio mode
  const isAudioMode =
    activeTab === 'audio' ||
    selectedQuality.toUpperCase() === 'MP3' ||
    selectedQuality.includes('kbps');

  /**
   * Dedicated audio/MP3 download function:
   * Extracts audio track or MP3 resolution and triggers immediate MP3 download
   */
  const downloadAudio = async (audioTargetUrl?: string, bitrateOverride?: string) => {
    if (!videoData) return;

    const bitrateToUse =
      bitrateOverride ||
      (selectedQuality.includes('kbps') ? selectedQuality : '320 kbps');
    const taskId = `dl-audio-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    setIsDownloading(true);
    setDownloadProgress(3);
    setDownloadProgressInfo({
      percent: 3,
      loadedBytes: 0,
      totalBytes: 0,
      speedBps: 0,
      phase: 'connecting',
    });
    upsertActiveDownload({
      id: taskId,
      title: videoData.title,
      platform: videoData.platform,
      thumbnailUrl: videoData.thumbnailUrl,
      format: 'mp3',
      qualityLabel: `MP3 · ${bitrateToUse}`,
      filename: `${videoData.title}.mp3`,
      url: videoData.url,
      duration: videoData.duration,
      phase: 'connecting',
      percent: 3,
      loadedBytes: 0,
      totalBytes: 0,
      speedBps: 0,
      startedAt: Date.now(),
    });

    try {
      const audioRes = videoData.resolutions.find(
        (r) => r.format === 'mp3' || r.resolution.toUpperCase() === 'MP3'
      );
      const audioStreamUrl =
        audioTargetUrl ||
        videoData.audioUrl ||
        audioRes?.downloadUrl ||
        videoData.previewVideoUrl;

      const dlResult = await downloadAudioUtil(
        videoData,
        audioStreamUrl,
        (progress) => {
          setDownloadProgress(progress);
        },
        bitrateToUse,
        (info) => {
          setDownloadProgress(info.percent);
          setDownloadProgressInfo(info);
          patchActiveDownload(taskId, {
            percent: info.percent,
            loadedBytes: info.loadedBytes,
            totalBytes: info.totalBytes,
            speedBps: info.speedBps,
            phase: info.phase,
          });
        }
      );

      // Persist downloaded file & metadata inside the app (IndexedDB)
      const savedRecord = await saveDownloadedFile(
        {
          id: taskId,
          title: videoData.title,
          platform: videoData.platform,
          thumbnailUrl: videoData.thumbnailUrl,
          format: 'mp3',
          qualityLabel: `MP3 · ${bitrateToUse}`,
          filename: dlResult.filename,
          sourceUrl: videoData.url,
          duration: videoData.duration,
          sizeBytes: dlResult.sizeBytes || 0,
          mimeType: dlResult.mimeType || 'audio/mpeg',
          savedAt: new Date().toISOString(),
        },
        dlResult.blob
      );
      setSavedDownloads((prev) => [savedRecord, ...prev.filter((i) => i.id !== savedRecord.id)]);

      patchActiveDownload(taskId, {
        filename: dlResult.filename,
        phase: 'completed',
        percent: 100,
        loadedBytes: dlResult.sizeBytes || 0,
        totalBytes: dlResult.sizeBytes || 0,
        speedBps: 0,
      });

      // Save to download history
      const historyItem: DownloadHistoryItem = {
        id: `${videoData.id}-audio-${Date.now()}`,
        title: videoData.title,
        platform: videoData.platform,
        thumbnailUrl: videoData.thumbnailUrl,
        resolution: `Original Audio · MP3 (${bitrateToUse})`,
        downloadedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        url: videoData.url,
        duration: videoData.duration,
        type: 'download',
        savedAt: new Date().toISOString(),
      };

      await recordHistoryEntry(historyItem);

      setCredits((prev) => Math.max(1, prev - 1));
      showToast('MP3 saved! View it in Downloads.');
    } catch (err: unknown) {
      console.error('Audio download failed:', err);
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Audio download failed. Please check the link or try again.';
      patchActiveDownload(taskId, {
        phase: 'failed',
        error: message,
        speedBps: 0,
      });
      showToast(message);
    } finally {
      setTimeout(() => {
        setIsDownloading(false);
        setDownloadProgress(0);
        setDownloadProgressInfo(null);
      }, 900);
    }
  };

  /**
   * Dedicated video download function:
   * Extracts video stream matching selected quality (1080p, 720p, 480p) and triggers MP4 download
   */
  const downloadVideo = async (mediaUrl?: string, selectedResolution?: string) => {
    if (!videoData) return;

    const resolutionToUse = selectedResolution || selectedQuality || '1080p';
    const taskId = `dl-video-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    setIsDownloading(true);
    setDownloadProgress(3);
    setDownloadProgressInfo({
      percent: 3,
      loadedBytes: 0,
      totalBytes: 0,
      speedBps: 0,
      phase: 'connecting',
    });
    upsertActiveDownload({
      id: taskId,
      title: videoData.title,
      platform: videoData.platform,
      thumbnailUrl: videoData.thumbnailUrl,
      format: 'mp4',
      qualityLabel: `${resolutionToUse} MP4`,
      filename: `${videoData.title}.mp4`,
      url: videoData.url,
      duration: videoData.duration,
      phase: 'connecting',
      percent: 3,
      loadedBytes: 0,
      totalBytes: 0,
      speedBps: 0,
      startedAt: Date.now(),
    });

    try {
      const dlResult = await downloadVideoUtil(
        videoData,
        resolutionToUse,
        (progress) => {
          setDownloadProgress(progress);
        },
        (info) => {
          setDownloadProgress(info.percent);
          setDownloadProgressInfo(info);
          patchActiveDownload(taskId, {
            percent: info.percent,
            loadedBytes: info.loadedBytes,
            totalBytes: info.totalBytes,
            speedBps: info.speedBps,
            phase: info.phase,
          });
        }
      );

      const finalResolution = dlResult.actualResolution || resolutionToUse;
      const didDowngrade =
        finalResolution.toLowerCase() !== resolutionToUse.toLowerCase() || Boolean(dlResult.usedFallback);

      // Persist downloaded file & metadata inside the app (IndexedDB)
      const savedRecord = await saveDownloadedFile(
        {
          id: taskId,
          title: videoData.title,
          platform: videoData.platform,
          thumbnailUrl: videoData.thumbnailUrl,
          format: 'mp4',
          qualityLabel: `${finalResolution} MP4`,
          filename: dlResult.filename,
          sourceUrl: videoData.url,
          duration: videoData.duration,
          sizeBytes: dlResult.sizeBytes || 0,
          mimeType: dlResult.mimeType || 'video/mp4',
          savedAt: new Date().toISOString(),
        },
        dlResult.blob
      );
      setSavedDownloads((prev) => [savedRecord, ...prev.filter((i) => i.id !== savedRecord.id)]);

      patchActiveDownload(taskId, {
        filename: dlResult.filename,
        qualityLabel: `${finalResolution} MP4`,
        phase: 'completed',
        percent: 100,
        loadedBytes: dlResult.sizeBytes || 0,
        totalBytes: dlResult.sizeBytes || 0,
        speedBps: 0,
      });

      // Save to download history
      const historyItem: DownloadHistoryItem = {
        id: `${videoData.id}-video-${Date.now()}`,
        title: videoData.title,
        platform: videoData.platform,
        thumbnailUrl: videoData.thumbnailUrl,
        resolution: `${finalResolution} (No Watermark)`,
        downloadedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        url: videoData.url,
        duration: videoData.duration,
        type: 'download',
        savedAt: new Date().toISOString(),
      };

      await recordHistoryEntry(historyItem);

      setCredits((prev) => Math.max(1, prev - 1));
      if (didDowngrade && finalResolution.toLowerCase() !== resolutionToUse.toLowerCase()) {
        showToast(`${resolutionToUse} unavailable — saved in ${finalResolution} instead.`);
      } else {
        showToast(`${finalResolution} video saved! View it in Downloads.`);
      }
    } catch (err: unknown) {
      console.error('Video download failed:', err);
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Video download failed. Please check the link or try again.';
      patchActiveDownload(taskId, {
        phase: 'failed',
        error: message,
        speedBps: 0,
      });
      showToast(message);
    } finally {
      setTimeout(() => {
        setIsDownloading(false);
        setDownloadProgress(0);
        setDownloadProgressInfo(null);
      }, 900);
    }
  };

  /**
   * Master Download Click Handler matching requested architecture:
   * if (isAudioMode) { downloadAudio(mediaUrl); } else { downloadVideo(mediaUrl, selectedResolution); }
   */
  const handleDownloadClick = async () => {
    if (!videoData) {
      showToast('Please enter or paste a video link first');
      return;
    }

    if (isAudioMode) {
      // শুধু অডিও বা MP3 ডাউনলোডের ফাংশন বা এপিআই কল করুন
      await downloadAudio();
    } else {
      // ভিডিও ডাউনলোডের ফাংশন কল করুন
      await downloadVideo(videoData.url, selectedQuality);
    }
  };

  // Keep handleDownload as alias for backward compatibility across modals
  const handleDownload = handleDownloadClick;

  const setSamplePlatform = (platform: string, sampleUrl: string) => {
    setVideoUrl(sampleUrl);
    handleFetch(sampleUrl);
  };

  const toggleFavorite = async (video: VideoMetadata) => {
    const isFav = favorites.some((f) => f.id === video.id || f.url === video.url);
    let updated: VideoMetadata[];
    if (isFav) {
      updated = favorites.filter((f) => f.id !== video.id && f.url !== video.url);
      showToast('Removed from favorites');
    } else {
      updated = [video, ...favorites];
      showToast('Added to favorites! ❤️');
    }
    setFavorites(updated);

    if (currentUser) {
      try {
        await setCloudFavorite(currentUser.id, video, !isFav);
      } catch (err) {
        console.warn('Favorite sync error:', err);
      }
    } else {
      try {
        localStorage.setItem('siam_favorites', JSON.stringify(updated));
      } catch (_) {}
    }
  };

  const isCurrentFavorite = videoData
    ? favorites.some((f) => f.id === videoData.id || f.url === videoData.url)
    : false;

  const filteredHistory = useMemo(() => {
    if (!historySearch.trim()) return history;
    const q = historySearch.toLowerCase();
    return history.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.url.toLowerCase().includes(q) ||
        item.platform.toLowerCase().includes(q)
    );
  }, [history, historySearch]);

  if (isCheckingAuth) {
    return (
      <div className="min-h-screen bg-[#030F0E] text-slate-100 flex flex-col items-center justify-center gap-4">
        <div className="w-12 h-12 rounded-2xl bg-[#00E6A5]/15 border border-[#00E6A5]/40 flex items-center justify-center shadow-[0_0_24px_rgba(0,230,165,0.2)]">
          <Zap size={24} className="text-[#00E6A5] animate-pulse" />
        </div>
        <p className="text-xs font-bold tracking-wider uppercase text-emerald-300/80">
          Restoring your session...
        </p>
      </div>
    );
  }

  if (showAuthPage) {
    return (
      <>
        <AuthPage
          onAuthSuccess={handleAuthSuccess}
          onContinueGuest={handleContinueGuest}
          canGoBack={isGuestMode || Boolean(currentUser)}
          onBack={() => setShowAuthPage(false)}
        />
        {toastMessage && (
          <div className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-[#062621] border border-emerald-400/50 text-emerald-300 text-xs font-bold px-4 py-2 rounded-full shadow-xl flex items-center gap-2 z-50">
            <CheckCircle2 size={15} className="text-[#00E6A5]" />
            <span>{toastMessage}</span>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#030F0E] text-slate-100 font-sans relative overflow-x-clip selection:bg-emerald-500 selection:text-black pb-28">
      
      {/* Static GPU-composited ambient backdrop (zero per-frame scroll repaint) */}
      <div
        className="fixed inset-0 pointer-events-none z-0 overflow-hidden"
        style={{
          contain: 'strict',
          transform: 'translate3d(0, 0, 0)',
          willChange: 'transform',
          background:
            'radial-gradient(420px circle at 10% 8%, rgba(16, 185, 129, 0.14), transparent 70%), radial-gradient(380px circle at 92% 45%, rgba(6, 182, 212, 0.10), transparent 70%), radial-gradient(440px circle at 25% 92%, rgba(20, 184, 166, 0.09), transparent 70%)',
        }}
      />

      {/* Main Container */}
      <div className="max-w-md mx-auto min-h-screen px-4 pt-4 pb-6 flex flex-col gap-5 relative z-10">

        {/* 1. TOP HEADER BAR */}
        <header className="flex items-center justify-between py-2 px-1">
          <div className="flex items-center gap-3">
            <button 
              onClick={() => setIsMenuOpen(true)}
              className="p-2.5 rounded-xl bg-[#09221E] border border-emerald-500/20 text-emerald-400 hover:border-emerald-500/50 transition-colors active:scale-95 cursor-pointer"
              title="Menu"
            >
              <Menu size={20} />
            </button>
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-400 to-teal-600 flex items-center justify-center shadow-lg shadow-emerald-500/30 p-0.5">
                <div className="w-full h-full bg-[#041715] rounded-[10px] flex items-center justify-center">
                  <Download className="text-emerald-400 stroke-[2.5]" size={20} />
                </div>
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <h1 className="font-extrabold text-lg tracking-tight bg-gradient-to-r from-white via-slate-100 to-emerald-300 bg-clip-text text-transparent">
                    Siam <span className="text-emerald-400">Downloader</span>
                  </h1>
                  <span className="text-xs">👑</span>
                </div>
                <p className="text-[10px] tracking-widest text-emerald-500/80 font-semibold uppercase">
                  HD SOCIAL VIDEO EXTRACTOR
                </p>
              </div>
            </div>
          </div>

          {/* Account & Credits Controls */}
          <div className="flex items-center gap-2 shrink-0">
            {currentUser ? (
              <button
                onClick={() => setIsMenuOpen(true)}
                className="flex items-center gap-1.5 bg-[#082621]/90 border border-emerald-500/35 hover:border-emerald-400 px-2.5 py-1.5 rounded-full text-xs font-bold text-emerald-200 transition-colors cursor-pointer whitespace-nowrap"
                title={`Signed in as ${currentUser.email}`}
              >
                <span className="w-5 h-5 rounded-full bg-[#00E6A5] text-[#020D0C] font-extrabold text-[11px] flex items-center justify-center uppercase">
                  {currentUser.name.charAt(0)}
                </span>
                <span className="max-w-[72px] truncate">{currentUser.name.split(' ')[0]}</span>
              </button>
            ) : (
              <button
                onClick={() => setShowAuthPage(true)}
                className="flex items-center gap-1.5 bg-[#00E6A5] hover:bg-emerald-400 text-[#020D0C] px-3 py-1.5 rounded-full text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap shadow-md shadow-emerald-500/20"
              >
                <LogIn size={13} className="stroke-[2.5]" />
                <span>Login</span>
              </button>
            )}

            <button
              onClick={() => setIsDownloadsOpen(true)}
              className="relative flex items-center justify-center w-8 h-8 rounded-full bg-[#082621]/90 border border-emerald-500/35 hover:border-emerald-400 text-emerald-300 transition-colors cursor-pointer shrink-0"
              title="Open Downloads"
              aria-label="Open Downloads"
            >
              {runningDownloads.length > 0 ? (
                <RefreshCw size={14} className="animate-spin text-[#00E6A5]" />
              ) : (
                <FolderOpen size={14} />
              )}
              {(runningDownloads.length > 0 || savedDownloads.length > 0) && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#00E6A5] text-[#020D0C] text-[9px] font-extrabold flex items-center justify-center tabular-nums">
                  {runningDownloads.length > 0
                    ? `${runningDownloads[0].percent}%`
                    : savedDownloads.length}
                </span>
              )}
            </button>

            <div className="flex items-center gap-1 bg-[#082621]/90 border border-emerald-500/30 px-2.5 py-1.5 rounded-full shadow-inner">
              <Zap size={13} className="text-emerald-400 fill-emerald-400" />
              <span className="text-xs font-bold text-emerald-300 tabular-nums">{credits}</span>
            </div>
          </div>
        </header>

        {/* 2. HERO BANNER CARD */}
        <div className="relative rounded-3xl bg-gradient-to-br from-[#092D26] via-[#061D19] to-[#03120F] border border-emerald-500/30 p-5 overflow-hidden shadow-xl">
          {/* Subtle Grid Pattern Overlay */}
          <div 
            className="absolute inset-0 opacity-10 pointer-events-none"
            style={{
              backgroundImage: `radial-gradient(#00E6A5 1px, transparent 1px)`,
              backgroundSize: '16px 16px'
            }}
          />

          <div className="flex justify-between items-start gap-3 relative z-10">
            <div className="flex-1">
              {/* Badge Tags */}
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[11px] font-bold tracking-wider mb-3">
                <span>FAST</span>
                <span>•</span>
                <span>SECURE</span>
                <span>•</span>
                <span>FREE</span>
              </div>

              <h2 className="text-xl font-extrabold text-white leading-tight tracking-tight mb-2">
                Download HD Videos <br />
                <span className="bg-gradient-to-r from-emerald-300 via-teal-200 to-cyan-400 bg-clip-text text-transparent">
                  Without Watermark
                </span>
              </h2>

              <p className="text-xs text-slate-300/80 leading-relaxed font-normal pr-2">
                Save high-quality videos from YouTube, Facebook, Instagram Reels, TikTok and more — in just a few taps.
              </p>
            </div>

            {/* 3D Glowing App Icon Visual */}
            <div className="relative flex-shrink-0 w-24 h-24 flex items-center justify-center">
              <div className="absolute inset-0 bg-emerald-500/15 rounded-2xl" />
              <div className="relative w-20 h-20 rounded-2xl bg-gradient-to-tr from-emerald-600 to-cyan-400 p-0.5 shadow-xl rotate-6 transform hover:rotate-0 transition-transform duration-200">
                <div className="w-full h-full bg-[#041815] rounded-[14px] flex items-center justify-center relative overflow-hidden">
                  <div className="absolute top-1 right-1">
                    <span className="text-xs">👑</span>
                  </div>
                  <div className="w-12 h-12 rounded-full border-2 border-emerald-400/80 flex items-center justify-center shadow-[0_0_15px_rgba(16,185,129,0.4)]">
                    <Download className="text-emerald-400 stroke-[3]" size={24} />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 3. FEATURE SPEC HIGHLIGHTS GRID */}
        <div className="grid grid-cols-4 gap-2">
          {[
            { icon: Zap, label: "Ultra Fast", sub: "60FPS Streams" },
            { icon: Shield, label: "No Watermark", sub: "Clean & Original" },
            { icon: Lock, label: "Account Sync", sub: "Saved Links" },
            { icon: Gift, label: "100% Free", sub: "No Ads" },
          ].map((item, idx) => (
            <div 
              key={idx}
              className="bg-[#061E1A]/95 border border-emerald-500/20 rounded-2xl p-2.5 flex flex-col items-center text-center gap-1 hover:border-emerald-500/40 transition-colors"
            >
              <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 mb-0.5">
                <item.icon size={16} />
              </div>
              <span className="text-[11px] font-bold text-slate-100 leading-tight">
                {item.label}
              </span>
              <span className="text-[9px] text-slate-400 font-medium leading-tight">
                {item.sub}
              </span>
            </div>
          ))}
        </div>

        {/* 4. INPUT & EXTRACTION ACTION SECTION */}
        <div id="download-section" className="flex flex-col gap-3 bg-[#051A17] p-3.5 rounded-3xl border border-emerald-500/25 shadow-xl">
          {/* Input Box */}
          <div className="relative flex items-center bg-[#020D0C] border border-emerald-500/30 rounded-2xl p-1.5 focus-within:border-emerald-400 transition-colors">
            <div className="pl-3 pr-2 text-slate-400">
              <Link2 size={18} />
            </div>
            <input 
              ref={inputRef}
              type="text"
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleFetch();
              }}
              placeholder="Paste video link here..."
              className="w-full bg-transparent text-xs text-slate-100 placeholder-slate-500 outline-none pr-2 font-medium"
            />
            {videoUrl && (
              <button 
                onClick={() => {
                  setVideoUrl('');
                  setShowResult(false);
                  setVideoData(null);
                }}
                className="p-1 text-slate-400 hover:text-white mr-1 cursor-pointer"
                title="Clear"
              >
                <X size={14} />
              </button>
            )}
            <button 
              onClick={handlePaste}
              className="flex items-center gap-1.5 bg-[#00E6A5] hover:bg-emerald-400 text-[#020D0C] text-xs font-bold px-3.5 py-2 rounded-xl transition-colors shadow-md active:scale-95 flex-shrink-0 cursor-pointer"
            >
              <Clipboard size={14} />
              <span>Paste</span>
            </button>
          </div>

          {/* Fetch Button */}
          <button 
            onClick={() => handleFetch()}
            disabled={isExtracting}
            className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-[#00E6A5] via-teal-400 to-[#00F2FE] hover:brightness-110 text-[#020D0C] font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/25 active:scale-[0.98] transition-transform disabled:opacity-70 cursor-pointer"
          >
            {isExtracting ? (
              <>
                <RefreshCw size={18} className="animate-spin" />
                <span>Extracting Video...</span>
              </>
            ) : (
              <>
                <Download size={18} className="stroke-[2.5]" />
                <span>Fetch Video</span>
                <ArrowRight size={18} className="stroke-[2.5]" />
              </>
            )}
          </button>
        </div>

        {/* 5. QUICK ACCESS PLATFORMS */}
        <div className="flex flex-col gap-2.5">
          <div className="flex justify-between items-baseline px-1">
            <h3 className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
              <Zap size={14} className="text-emerald-400 fill-emerald-400" />
              Quick Access
            </h3>
            <span className="text-[10px] text-slate-400">Download directly from popular apps</span>
          </div>

          <div className="grid grid-cols-4 gap-2">
            {[
              { name: 'YouTube', sub: '4K & Shorts', color: 'bg-red-500/20 text-red-500 border-red-500/30', sample: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
              { name: 'TikTok', sub: 'No Watermark', color: 'bg-slate-800/80 text-white border-slate-700', sample: 'https://www.tiktok.com/@tiktok/video/7106594312292453675' },
              { name: 'Instagram', sub: 'Reels & Audio', color: 'bg-pink-500/20 text-pink-400 border-pink-500/30', sample: 'https://www.instagram.com/reel/C3x9kLmPA4b/' },
              { name: 'Facebook', sub: 'Watch & Clips', color: 'bg-blue-500/20 text-blue-400 border-blue-500/30', sample: 'https://www.facebook.com/watch/?v=10153231379946729' }
            ].map((p, i) => (
              <button 
                key={i}
                onClick={() => setSamplePlatform(p.name, p.sample)}
                className={`flex flex-col justify-between p-2.5 rounded-2xl border ${p.color} hover:brightness-125 transition-colors text-left h-20 bg-[#061E1A]/90 cursor-pointer`}
              >
                <div className="flex justify-between items-center w-full">
                  <div className="w-6 h-6 rounded-lg flex items-center justify-center font-black text-xs">
                    {p.name === 'YouTube' && '▶'}
                    {p.name === 'TikTok' && '🎵'}
                    {p.name === 'Instagram' && '📷'}
                    {p.name === 'Facebook' && 'f'}
                  </div>
                  <ChevronRight size={12} className="opacity-60" />
                </div>
                <div>
                  <div className="text-[11px] font-bold text-white leading-tight">{p.name}</div>
                  <div className="text-[9px] text-slate-400 font-medium leading-tight">{p.sub}</div>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* 6. EXTRACTION RESULT CARD */}
        {showResult && videoData && (
          <div id="extraction-result" className="flex flex-col gap-3.5 bg-[#051A17] border border-emerald-500/30 p-4 rounded-3xl shadow-xl">
            
            {/* Thumbnail Box with Play Action / Inline Player */}
            <div className="relative rounded-2xl overflow-hidden aspect-video border border-emerald-500/20 shadow-lg group bg-black">
              {inlinePlayerActive ? (
                <div className="relative w-full h-full flex items-center justify-center bg-black">
                  {isBuffering && (
                    <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/60 gap-1.5 pointer-events-none">
                      <div className="w-8 h-8 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin" />
                      <span className="text-[10px] text-emerald-300 font-medium">Buffering HD Stream...</span>
                    </div>
                  )}
                  <video 
                    ref={videoPlayerRef}
                    src={currentActiveStream}
                    controls
                    autoPlay
                    preload="auto"
                    playsInline
                    onLoadedMetadata={(e) => syncRealVideoDuration(e.currentTarget.duration)}
                    onWaiting={() => setIsBuffering(true)}
                    onPlaying={() => setIsBuffering(false)}
                    onCanPlay={() => setIsBuffering(false)}
                    onTimeUpdate={() => {
                      if (isBuffering) setIsBuffering(false);
                    }}
                    onError={handleStreamError}
                    className="w-full h-full object-contain"
                  >
                    Your browser does not support HTML5 video playback.
                  </video>
                  <button 
                    onClick={() => {
                      setInlinePlayerActive(false);
                      setIsPlayingPreview(true);
                    }}
                    className="absolute top-2.5 right-2.5 bg-black/75 hover:bg-black text-white p-1 rounded-lg border border-white/20 transition-colors cursor-pointer z-10"
                    title="Open Full Player"
                  >
                    <Layers size={13} />
                  </button>
                </div>
              ) : (
                <>
                  <img 
                    src={videoData.thumbnailUrl} 
                    alt={videoData.title}
                    decoding="async"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/30" />

                  {/* Badges Overlay */}
                  <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 bg-[#041A16]/95 border border-emerald-500/40 text-emerald-400 text-[10px] font-bold px-2.5 py-1 rounded-full">
                    <Shield size={12} />
                    <span>No Watermark</span>
                  </div>

                  <div className="absolute top-2.5 right-2.5 bg-black/80 text-white text-[10px] font-bold px-2 py-0.5 rounded-md border border-white/20 uppercase">
                    {videoData.platform} {selectedQuality}
                  </div>

                  {/* Play Button */}
                  <button 
                    onClick={() => {
                      setVideoStreamError(false);
                      setIsPlayingPreview(true);
                    }}
                    className="absolute inset-0 m-auto w-12 h-12 rounded-full bg-emerald-500/95 hover:bg-emerald-400 text-slate-950 flex items-center justify-center shadow-lg shadow-emerald-500/40 hover:scale-105 transition-transform cursor-pointer"
                    title="Play preview"
                  >
                    <Play size={22} className="fill-slate-950 ml-0.5" />
                  </button>

                  {/* Duration Overlay */}
                  <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1 bg-black/80 text-slate-200 text-[10px] font-semibold px-2 py-0.5 rounded-md">
                    <Play size={10} className="fill-white" />
                    <span>{videoData.duration}</span>
                  </div>
                </>
              )}
            </div>

            {/* Video & Creator Info */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="w-8 h-8 rounded-full bg-slate-700 overflow-hidden border border-emerald-400/50 flex-shrink-0">
                  <img src={videoData.author.avatarUrl} alt={videoData.author.name} decoding="async" className="w-full h-full object-cover" />
                </div>
                <div className="min-w-0 flex-1">
                  <h4 className="text-xs font-bold text-white flex items-center gap-1 truncate">
                    {videoData.author.handle}
                  </h4>
                  <p className="text-[10px] text-slate-400 truncate">
                    {videoData.platform.toUpperCase()} · {videoData.duration}
                  </p>
                </div>
              </div>

              {/* Social Stats */}
              <div className="flex items-center gap-2 text-[11px] text-slate-300 font-semibold flex-shrink-0">
                <button 
                  onClick={() => toggleFavorite(videoData)}
                  className={`flex items-center gap-1 p-1 rounded hover:bg-slate-800/60 transition cursor-pointer ${
                    isCurrentFavorite ? 'text-pink-400' : 'text-slate-300'
                  }`}
                  title="Favorite"
                >
                  <Heart size={13} className={isCurrentFavorite ? 'fill-pink-500 text-pink-500' : 'text-pink-500'} />
                  <span>{videoData.likes}</span>
                </button>
                <span className="flex items-center gap-1">
                  <Eye size={13} className="text-cyan-400" />
                  <span>{videoData.views}</span>
                </span>
                <button 
                  onClick={async () => {
                    if (navigator.share) {
                      navigator.share({ title: videoData.title, url: videoData.url }).catch(() => {});
                    } else {
                      const ok = await copyTextToClipboard(videoData.url);
                      if (ok) showToast('Video link copied to clipboard!');
                    }
                  }} 
                  className="p-1 text-slate-400 hover:text-white cursor-pointer"
                  title="Share"
                >
                  <Share2 size={13} />
                </button>
              </div>
            </div>

            {/* Caption Box with One-Tap Copy Caption Button */}
            {videoData.title && (
              <div className="rounded-2xl bg-[#020E0C] border border-emerald-500/25 p-3 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                    Video Caption
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyCaption(videoData.title, true)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold flex items-center gap-1 transition-colors cursor-pointer shrink-0 ${
                      copiedCaption
                        ? 'bg-emerald-500 text-[#020D0C]'
                        : 'bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/25'
                    }`}
                  >
                    {copiedCaption ? <Check size={11} className="stroke-[3]" /> : <Copy size={11} />}
                    <span>{copiedCaption ? 'Copied!' : 'Copy Caption'}</span>
                  </button>
                </div>

                <p
                  className={`text-xs text-slate-200 leading-relaxed break-words select-text ${
                    !isCaptionExpanded && videoData.title.length > 110 ? 'line-clamp-3' : ''
                  }`}
                >
                  {videoData.title}
                </p>

                {videoData.title.length > 110 && (
                  <button
                    type="button"
                    onClick={() => setIsCaptionExpanded((prev) => !prev)}
                    className="self-start text-[10px] font-bold text-emerald-400 hover:text-emerald-300 cursor-pointer"
                  >
                    {isCaptionExpanded ? 'Show less' : 'Show full caption'}
                  </button>
                )}
              </div>
            )}

            {/* Type Tab Selector (Video vs Audio) */}
            <div className="grid grid-cols-2 gap-2 bg-[#020D0C] p-1 rounded-2xl border border-emerald-500/20">
              <button 
                onClick={() => {
                  setActiveTab('video');
                  if (selectedQuality.includes('kbps') || selectedQuality === 'MP3') {
                    setSelectedQuality(availableVideoQualities[0]?.q || 'HD');
                  }
                }}
                className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  !isAudioMode 
                    ? 'bg-[#00E6A5] text-[#020D0C] shadow-md' 
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Download size={14} />
                <span>Video (MP4)</span>
              </button>
              <button 
                onClick={() => {
                  setActiveTab('audio');
                  setSelectedQuality('320 kbps');
                }}
                className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  isAudioMode 
                    ? 'bg-[#00E6A5] text-[#020D0C] shadow-md' 
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Music size={14} />
                <span>Audio Only (MP3)</span>
              </button>
            </div>

            {/* Quality Options Grid (Dedicated for Video Resolution or Audio Bitrate) */}
            <div className="flex flex-col gap-1.5">
              <div className="flex justify-between items-center px-0.5">
                <div className="text-[10px] font-bold text-emerald-400 tracking-wider uppercase">
                  {isAudioMode ? 'Select Audio Quality (MP3)' : 'Select Video Resolution'}
                </div>
                <span className="text-[9px] text-slate-400">
                  {isAudioMode ? 'Pure MP3 Audio · No Video' : 'HD Clean Stream · No Watermark'}
                </span>
              </div>

              <div
                className={`grid gap-2 ${
                  isAudioMode
                    ? 'grid-cols-4'
                    : availableVideoQualities.length <= 1
                      ? 'grid-cols-1'
                      : availableVideoQualities.length === 2
                        ? 'grid-cols-2'
                        : availableVideoQualities.length === 3
                          ? 'grid-cols-3'
                          : 'grid-cols-4'
                }`}
              >
                {(isAudioMode ? [
                  { q: '320 kbps', label: 'Ultra HD Audio', badge: 'BEST' },
                  { q: '256 kbps', label: 'High Quality MP3' },
                  { q: '192 kbps', label: 'Standard MP3' },
                  { q: '128 kbps', label: 'Fast Audio' }
                ] : availableVideoQualities.length > 0 ? (
                  availableVideoQualities.map((v) => ({ q: v.q, label: v.label, badge: v.badge }))
                ) : [
                  { q: 'HD', label: 'Best Available MP4', badge: 'BEST' }
                ]).map((item) => (
                  <button
                    key={item.q}
                    onClick={() => {
                      setSelectedQuality(item.q);
                    }}
                    className={`relative flex flex-col justify-between p-2 rounded-xl border text-left transition-colors h-20 cursor-pointer ${
                      selectedQuality === item.q
                        ? 'bg-emerald-500/15 border-[#00E6A5] shadow-[0_0_12px_rgba(0,230,165,0.2)]'
                        : 'bg-[#031310]/80 border-emerald-500/20 hover:border-emerald-500/40'
                    }`}
                  >
                    {item.badge && (
                      <span className="absolute top-1.5 right-1.5 bg-[#00E6A5] text-[#020D0C] text-[8px] font-black px-1.5 py-0.5 rounded">
                        {item.badge}
                      </span>
                    )}

                    {selectedQuality === item.q && (
                      <div className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-[#00E6A5] text-[#020D0C] flex items-center justify-center">
                        <Check size={10} className="stroke-[3]" />
                      </div>
                    )}

                    <div className="text-xs font-black text-white">{item.q}</div>
                    <div className="text-[9px] text-slate-400 leading-tight line-clamp-2">
                      {item.label}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Primary Download Button */}
            <div className="flex flex-col gap-2 pt-1">
              <button 
                onClick={handleDownloadClick}
                disabled={isDownloading}
                className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-[#00E6A5] via-teal-400 to-[#00F2FE] text-[#020D0C] font-extrabold text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/30 active:scale-[0.98] transition-transform cursor-pointer disabled:opacity-70"
              >
                {isAudioMode ? (
                  <Music size={16} className="stroke-[2.5]" />
                ) : (
                  <Download size={16} className="stroke-[3]" />
                )}
                <span>
                  {isDownloading 
                    ? `Downloading (${downloadProgress}%)...` 
                    : isAudioMode 
                      ? `Download Audio · MP3 (${selectedQuality})` 
                      : `Download Video · ${selectedQuality} (No Watermark)`}
                </span>
                <ArrowRight size={16} className="stroke-[3]" />
              </button>

              {/* Progress Bar & Live Details when Downloading */}
              {isDownloading && (
                <button
                  type="button"
                  onClick={() => setIsDownloadsOpen(true)}
                  className="w-full p-2.5 rounded-xl bg-[#020E0C] border border-emerald-500/35 flex flex-col gap-1.5 text-left cursor-pointer hover:border-emerald-400/60 transition-colors"
                >
                  <div className="flex items-center justify-between text-[11px] font-bold">
                    <span className="text-emerald-300 flex items-center gap-1.5">
                      <RefreshCw size={11} className="animate-spin" />
                      {downloadProgressInfo?.phase === 'preparing'
                        ? isAudioMode
                          ? 'Preparing MP3 on server...'
                          : 'Preparing MP4 on server...'
                        : downloadProgressInfo?.phase === 'saving'
                          ? 'Saving to app...'
                          : downloadProgressInfo?.phase === 'connecting'
                            ? 'Connecting...'
                            : 'Downloading...'}
                    </span>
                    <span className="text-[#00E6A5] tabular-nums">{downloadProgress}%</span>
                  </div>
                  <div className="w-full h-2 bg-slate-900 rounded-full overflow-hidden border border-emerald-500/30">
                    <div
                      className="h-full bg-gradient-to-r from-[#00E6A5] to-cyan-400 transition-[width] duration-150 rounded-full"
                      style={{ width: `${Math.max(3, downloadProgress)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-slate-400 tabular-nums">
                    <span>
                      {downloadProgressInfo && downloadProgressInfo.totalBytes > 0
                        ? `${formatFileSize(downloadProgressInfo.loadedBytes)} / ${formatFileSize(downloadProgressInfo.totalBytes)}`
                        : downloadProgressInfo && downloadProgressInfo.loadedBytes > 0
                          ? formatFileSize(downloadProgressInfo.loadedBytes)
                          : 'Tap to open Downloads'}
                    </span>
                    <span>
                      {downloadProgressInfo && downloadProgressInfo.speedBps > 0
                        ? formatSpeed(downloadProgressInfo.speedBps)
                        : 'Live status'}
                    </span>
                  </div>
                </button>
              )}

              {/* Action Secondary Buttons */}
              <div className="grid grid-cols-2 gap-2 mt-1">
                <button 
                  onClick={() => {
                    if (navigator.clipboard) {
                      navigator.clipboard.writeText(videoData.url);
                      showToast('Share link copied!');
                    }
                  }}
                  className="py-2.5 px-3 rounded-xl bg-[#031310] border border-emerald-500/30 text-xs font-bold text-slate-200 flex items-center justify-center gap-1.5 hover:bg-emerald-500/10 transition-colors cursor-pointer"
                >
                  <Share2 size={14} className="text-emerald-400" />
                  <span>Share</span>
                </button>
                <button 
                  onClick={() => {
                    setSelectedQuality('320 kbps');
                    setActiveTab('audio');
                    showToast('Switched to Audio MP3 mode');
                    downloadAudio(undefined, '320 kbps');
                  }}
                  className="py-2.5 px-3 rounded-xl bg-[#031310] border border-emerald-500/30 text-xs font-bold text-slate-200 flex items-center justify-center gap-1.5 hover:bg-emerald-500/10 transition-colors cursor-pointer"
                >
                  <Music size={14} className="text-emerald-400" />
                  <span>Get MP3</span>
                </button>
              </div>
            </div>

            {/* Trust Badges */}
            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-emerald-500/15 text-[10px] text-slate-400 font-medium">
              <div className="flex items-center gap-1.5">
                <Shield size={13} className="text-emerald-400" />
                <span>Direct SSL Encrypted & Private</span>
              </div>
              <div className="flex items-center gap-1.5 justify-end">
                <Zap size={13} className="text-emerald-400" />
                <span>Max Speed CDN</span>
              </div>
            </div>

          </div>
        )}

        {/* 7. FOOTER BRANDING MARK */}
        <footer className="flex flex-col items-center justify-center py-4 text-center gap-1">
          <div className="flex items-center gap-1 text-[11px] font-bold text-emerald-400/80 tracking-widest uppercase">
            <span>👑 Siam Downloader</span>
          </div>
          <p className="text-[9px] text-slate-500 font-semibold tracking-wider">
            FAST • SIMPLE • POWERFUL
          </p>
        </footer>

      </div>

      {/* 7B. FLOATING LIVE DOWNLOAD PROGRESS BAR (shows exact % anywhere in app) */}
      {runningDownloads.length > 0 && !isDownloadsOpen && (
        <button
          type="button"
          onClick={() => setIsDownloadsOpen(true)}
          className="fixed bottom-24 left-4 right-4 max-w-md mx-auto z-40 p-3 rounded-2xl bg-[#041A17] border border-emerald-400/50 shadow-[0_10px_28px_rgba(0,0,0,0.85)] flex flex-col gap-1.5 text-left cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <RefreshCw size={13} className="text-[#00E6A5] animate-spin shrink-0" />
              <span className="text-xs font-bold text-white truncate">
                {runningDownloads[0].title}
              </span>
            </div>
            <span className="text-xs font-extrabold text-[#00E6A5] tabular-nums shrink-0">
              {runningDownloads[0].percent}%
            </span>
          </div>
          <div className="w-full h-1.5 bg-slate-900 rounded-full overflow-hidden border border-emerald-500/30">
            <div
              className="h-full bg-gradient-to-r from-[#00E6A5] to-cyan-400 rounded-full transition-[width] duration-150"
              style={{ width: `${Math.max(3, runningDownloads[0].percent)}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[10px] text-slate-300 tabular-nums">
            <span>
              {runningDownloads[0].totalBytes > 0
                ? `${formatFileSize(runningDownloads[0].loadedBytes)} / ${formatFileSize(runningDownloads[0].totalBytes)}`
                : runningDownloads[0].phase === 'preparing'
                  ? 'Preparing stream...'
                  : runningDownloads[0].loadedBytes > 0
                    ? formatFileSize(runningDownloads[0].loadedBytes)
                    : 'Starting download...'}
            </span>
            <span>
              {runningDownloads[0].speedBps > 0
                ? formatSpeed(runningDownloads[0].speedBps)
                : 'Tap to view'}
            </span>
          </div>
        </button>
      )}

      {/* 8. FLOATING BOTTOM NAVIGATION BAR (GPU-promoted, zero backdrop-blur jank) */}
      <div
        className="fixed bottom-4 left-0 right-0 max-w-md mx-auto px-6 z-50"
        style={{ transform: 'translate3d(0, 0, 0)', willChange: 'transform' }}
      >
        <div className="bg-[#041A17]/95 border border-emerald-500/40 rounded-full px-4 py-2.5 flex items-center justify-between shadow-[0_10px_28px_rgba(0,0,0,0.85)]">
          
          <button 
            onClick={() => {
              setNavTab('home');
              window.scrollTo({ top: 0, behavior: 'auto' });
            }}
            className={`flex flex-col items-center gap-0.5 text-[10px] font-bold transition-colors cursor-pointer ${
              navTab === 'home' ? 'text-[#00E6A5]' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Home size={18} />
            <span>Home</span>
          </button>

          <button 
            onClick={() => {
              setNavTab('history');
              setIsHistoryOpen(true);
            }}
            className={`flex flex-col items-center gap-0.5 text-[10px] font-bold transition-colors cursor-pointer ${
              navTab === 'history' ? 'text-[#00E6A5]' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Clock size={18} />
            <span>History</span>
          </button>

          {/* Center FAB Button */}
          <button 
            onClick={() => {
              handlePaste();
              const el = document.getElementById('download-section');
              if (el) el.scrollIntoView({ behavior: 'smooth' });
            }}
            className="w-12 h-12 rounded-full bg-gradient-to-tr from-[#00E6A5] to-cyan-400 text-[#020D0C] flex items-center justify-center shadow-lg shadow-emerald-500/35 transform -translate-y-3 hover:scale-105 active:scale-95 transition-transform cursor-pointer"
            title="Quick Paste & Download"
          >
            <Download size={22} className="stroke-[3]" />
          </button>

          <button 
            onClick={() => {
              setNavTab('favorites');
              setIsFavoritesOpen(true);
            }}
            className={`flex flex-col items-center gap-0.5 text-[10px] font-bold transition-colors cursor-pointer ${
              navTab === 'favorites' ? 'text-[#00E6A5]' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Heart size={18} />
            <span>Favorites</span>
          </button>

          <button 
            onClick={() => {
              setNavTab('settings');
              setIsSettingsOpen(true);
            }}
            className={`flex flex-col items-center gap-0.5 text-[10px] font-bold transition-colors cursor-pointer ${
              navTab === 'settings' ? 'text-[#00E6A5]' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Settings size={18} />
            <span>Settings</span>
          </button>

        </div>
      </div>

      {/* 9. IN-APP VIDEO PREVIEW PLAYER MODAL */}
      {isPlayingPreview && videoData && (
        <div className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4">
          <div className="relative w-full max-w-lg bg-[#041A16] border border-emerald-500/40 rounded-3xl overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between p-3.5 border-b border-emerald-500/20 bg-[#020E0C]">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                <span className="text-xs font-bold text-white truncate max-w-[260px]">
                  {videoData.title}
                </span>
              </div>
              <button 
                onClick={() => setIsPlayingPreview(false)}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="relative aspect-video bg-black flex items-center justify-center">
              {isBuffering && (
                <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/70 gap-2 pointer-events-none">
                  <div className="w-10 h-10 border-3 border-emerald-400 border-t-transparent rounded-full animate-spin" />
                  <span className="text-xs font-semibold text-emerald-300">Streaming HD Quality...</span>
                </div>
              )}

              {videoStreamError ? (
                <div className="flex flex-col items-center justify-center text-center p-6 gap-3 z-10">
                  <AlertCircle size={36} className="text-amber-400" />
                  <p className="text-xs text-slate-300 max-w-xs leading-relaxed">
                    Provider's primary CDN was restricted. Auto-switching to high-speed CORS Proxy stream...
                  </p>
                  <div className="flex items-center gap-2 mt-1">
                    <button
                      onClick={() => {
                        setVideoStreamError(false);
                        setIsBuffering(true);
                        setStreamSourceIndex((prev) => (prev + 1) % Math.max(1, activeCandidates.length));
                        if (modalVideoRef.current) {
                          modalVideoRef.current.load();
                          modalVideoRef.current.play().catch(() => {});
                        }
                      }}
                      className="px-3.5 py-2 rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-xs font-bold hover:bg-emerald-500/30 transition cursor-pointer flex items-center gap-1.5"
                    >
                      <RefreshCw size={13} />
                      <span>Retry with CORS Proxy</span>
                    </button>
                    <button
                      onClick={() => {
                        setIsPlayingPreview(false);
                        handleDownloadClick();
                      }}
                      className="px-3.5 py-2 rounded-xl bg-[#00E6A5] text-[#020D0C] text-xs font-bold hover:brightness-110 transition cursor-pointer flex items-center gap-1.5 shadow-md shadow-emerald-500/20"
                    >
                      {isAudioMode ? <Music size={13} /> : <Download size={13} />}
                      <span>{isAudioMode ? 'Download MP3 Directly' : 'Download Video Directly'}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <video 
                  ref={modalVideoRef}
                  src={currentActiveStream}
                  controls
                  autoPlay
                  preload="auto"
                  playsInline
                  controlsList="nodownload"
                  onLoadedMetadata={(e) => syncRealVideoDuration(e.currentTarget.duration)}
                  onWaiting={() => setIsBuffering(true)}
                  onPlaying={() => setIsBuffering(false)}
                  onCanPlay={() => setIsBuffering(false)}
                  onTimeUpdate={() => {
                    if (isBuffering) setIsBuffering(false);
                  }}
                  onError={handleStreamError}
                  className="w-full h-full object-contain"
                >
                  Your browser does not support HTML5 video streaming.
                </video>
              )}
            </div>

            <div className="p-3.5 flex items-center justify-between bg-[#041A16]">
              <div className="text-[11px] text-slate-400">
                Playing in <span className="text-emerald-400 font-semibold">{videoData.platform.toUpperCase()}</span> player
              </div>
              <button 
                onClick={() => {
                  setIsPlayingPreview(false);
                  handleDownloadClick();
                }}
                className="px-3.5 py-1.5 rounded-xl bg-[#00E6A5] text-[#020D0C] text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-md"
              >
                {isAudioMode ? <Music size={14} /> : <Download size={14} />}
                <span>{isAudioMode ? 'Download Audio (MP3)' : `Download Video (${selectedQuality})`}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 10. SEARCH & DOWNLOAD HISTORY MODAL / DRAWER */}
      {isHistoryOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md bg-[#041A16] border border-emerald-500/40 rounded-t-3xl sm:rounded-3xl p-4 shadow-2xl max-h-[85vh] flex flex-col gap-3">
            <div className="flex items-center justify-between pb-2 border-b border-emerald-500/20">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Clock className="text-emerald-400 shrink-0" size={18} />
                  <h3 className="text-sm font-bold text-white truncate">Search & Download History</h3>
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold tabular-nums">
                    {history.length}
                  </span>
                </div>
                <p className="text-[10px] text-slate-400 mt-0.5 truncate">
                  {currentUser
                    ? `Synced to ${currentUser.email}`
                    : 'Guest mode · Sign in to save links to your account'}
                </p>
              </div>
              <button 
                onClick={() => setIsHistoryOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer shrink-0"
              >
                <X size={18} />
              </button>
            </div>

            {!currentUser && (
              <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-2">
                <div className="text-[11px] text-emerald-200 leading-snug">
                  Log in to save every searched link to your account permanently.
                </div>
                <button
                  onClick={() => {
                    setIsHistoryOpen(false);
                    setShowAuthPage(true);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-[#00E6A5] text-[#020D0C] text-[11px] font-extrabold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Login
                </button>
              </div>
            )}

            <button
              onClick={() => {
                setIsHistoryOpen(false);
                setIsDownloadsOpen(true);
              }}
              className="w-full py-2 px-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-bold flex items-center justify-between hover:bg-emerald-500/20 cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <FolderOpen size={14} />
                <span>View Downloaded Files</span>
              </span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/25 text-[10px] font-extrabold tabular-nums">
                {savedDownloads.length}
              </span>
            </button>

            {history.length > 0 && (
              <div className="relative flex items-center bg-[#020E0C] border border-emerald-500/25 rounded-xl px-3">
                <Search size={14} className="text-slate-400 shrink-0 mr-2" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Search saved links or titles..."
                  className="w-full py-2 bg-transparent text-xs text-white placeholder-slate-500 outline-none"
                />
                {historySearch && (
                  <button
                    onClick={() => setHistorySearch('')}
                    className="p-1 text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            )}

            <div className="flex-1 overflow-y-auto overscroll-contain space-y-2.5 pr-1">
              {isSyncingHistory ? (
                <div className="py-12 text-center text-slate-400 text-xs flex flex-col items-center gap-2">
                  <RefreshCw size={24} className="text-emerald-400 animate-spin" />
                  <span>Loading your saved history...</span>
                </div>
              ) : filteredHistory.length === 0 ? (
                <div className="py-12 text-center text-slate-400 text-xs flex flex-col items-center gap-2">
                  <Clock size={32} className="text-slate-600" />
                  <span>
                    {history.length === 0
                      ? 'No searched or downloaded links yet. Paste a link and tap Fetch Video!'
                      : 'No saved items match your search.'}
                  </span>
                </div>
              ) : (
                filteredHistory.map((item) => (
                  <div 
                    key={item.id}
                    className="p-3 rounded-2xl bg-[#020E0C] border border-emerald-500/20 flex flex-col gap-2.5 hover:border-emerald-500/40 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="w-12 h-12 rounded-xl overflow-hidden bg-slate-800 flex-shrink-0 flex items-center justify-center">
                        {item.thumbnailUrl ? (
                          <img
                            src={item.thumbnailUrl}
                            alt={item.title}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Link2 size={18} className="text-emerald-400" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <h4 className="text-xs font-bold text-white truncate">{item.title}</h4>
                        <p className="text-[10px] text-slate-400 mt-0.5 truncate">
                          <span className="text-emerald-400 font-semibold uppercase">{item.platform}</span>
                          {' · '}
                          <span>{item.type === 'download' ? 'Downloaded' : 'Searched'}</span>
                          {' · '}
                          <span>{item.resolution}</span>
                          {' · '}
                          <span>{item.downloadedAt}</span>
                        </p>
                      </div>
                      <button
                        onClick={() => handleCopyCaption(item.title, false)}
                        className="p-2 rounded-lg text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/10 cursor-pointer shrink-0"
                        title="Copy caption"
                      >
                        <Copy size={14} />
                      </button>
                      <button
                        onClick={async () => {
                          setHistory((prev) => {
                            const next = prev.filter((h) => h.id !== item.id);
                            if (!currentUser) {
                              try { localStorage.setItem('siam_history', JSON.stringify(next)); } catch (_) {}
                            }
                            return next;
                          });
                          if (currentUser) {
                            try {
                              await deleteCloudHistoryItem(currentUser.id, item.id, item.url);
                            } catch (_) {}
                          }
                          showToast('Removed from history');
                        }}
                        className="p-2 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10 cursor-pointer shrink-0"
                        title="Delete item"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>

                    {/* Saved Original Link Row + Action Buttons */}
                    <div className="flex items-center gap-2 bg-[#041715] border border-emerald-500/15 rounded-xl px-2.5 py-1.5">
                      <Link2 size={12} className="text-emerald-400 shrink-0" />
                      <span className="text-[10px] text-slate-300 font-mono truncate flex-1">
                        {item.url}
                      </span>
                      <button
                        onClick={() => {
                          if (navigator.clipboard) {
                            navigator.clipboard.writeText(item.url);
                            showToast('Saved link copied!');
                          }
                        }}
                        className="px-2 py-1 rounded-lg bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 text-[10px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                        title="Copy link"
                      >
                        <Copy size={11} />
                        <span>Copy</span>
                      </button>
                      <button 
                        onClick={() => {
                          setVideoUrl(item.url);
                          setIsHistoryOpen(false);
                          handleFetch(item.url);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#00E6A5] text-[#020D0C] hover:brightness-110 text-[10px] font-extrabold flex items-center gap-1 cursor-pointer shrink-0"
                        title="Fetch & Download Again"
                      >
                        <Download size={11} />
                        <span>Download</span>
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {history.length > 0 && (
              <button
                onClick={() => setIsClearHistoryConfirmOpen(true)}
                className="w-full py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-red-500/20 cursor-pointer"
              >
                <Trash2 size={14} />
                <span>Clear Search & Download History</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* 10B. CLEAR HISTORY CONFIRMATION MODAL */}
      {isClearHistoryConfirmOpen && (
        <div
          className="fixed inset-0 z-[60] bg-black/85 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-history-dialog-title"
          onClick={() => {
            if (!isClearingHistory) setIsClearHistoryConfirmOpen(false);
          }}
        >
          <div
            className="w-full max-w-sm bg-[#041A16] border border-red-500/40 rounded-3xl p-5 shadow-2xl flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-red-500/15 border border-red-500/30 flex items-center justify-center shrink-0">
                <AlertCircle className="text-red-400" size={20} />
              </div>
              <div className="flex flex-col gap-1">
                <h4
                  id="clear-history-dialog-title"
                  className="text-sm font-extrabold text-white"
                >
                  Clear All History?
                </h4>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Are you sure you want to delete all{' '}
                  <span className="font-bold text-white">{history.length}</span>{' '}
                  saved {history.length === 1 ? 'item' : 'items'} from your search
                  and download history? This action cannot be undone.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={isClearingHistory}
                onClick={() => setIsClearHistoryConfirmOpen(false)}
                className="py-2.5 rounded-xl bg-slate-800/80 border border-slate-600/40 text-slate-200 text-xs font-bold hover:bg-slate-700/80 transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isClearingHistory}
                onClick={handleConfirmClearHistory}
                className="py-2.5 rounded-xl bg-red-500 hover:bg-red-400 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
              >
                {isClearingHistory ? (
                  <RefreshCw size={14} className="animate-spin" />
                ) : (
                  <Trash2 size={14} />
                )}
                <span>{isClearingHistory ? 'Clearing...' : 'Yes, Clear All'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 11. FAVORITES MODAL */}
      {isFavoritesOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md bg-[#041A16] border border-emerald-500/40 rounded-t-3xl sm:rounded-3xl p-4 shadow-2xl max-h-[85vh] flex flex-col gap-3">
            <div className="flex items-center justify-between pb-2 border-b border-emerald-500/20">
              <div className="flex items-center gap-2">
                <Heart className="text-pink-400 fill-pink-400" size={18} />
                <h3 className="text-sm font-bold text-white">Favorite Videos</h3>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-pink-500/20 text-pink-300 font-bold">
                  {favorites.length}
                </span>
              </div>
              <button 
                onClick={() => setIsFavoritesOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain space-y-2 pr-1">
              {favorites.length === 0 ? (
                <div className="py-12 text-center text-slate-400 text-xs flex flex-col items-center gap-2">
                  <Heart size={32} className="text-slate-600" />
                  <span>No favorites added yet. Tap the heart icon on any video!</span>
                </div>
              ) : (
                favorites.map((fav) => (
                  <div 
                    key={fav.id}
                    className="p-2.5 rounded-xl bg-[#020E0C] border border-emerald-500/20 flex items-center justify-between gap-3"
                  >
                    <div className="w-12 h-12 rounded-lg overflow-hidden bg-slate-800 flex-shrink-0">
                      <img src={fav.thumbnailUrl} alt={fav.title} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="text-xs font-bold text-white truncate">{fav.title}</h4>
                      <p className="text-[10px] text-slate-400">{fav.author.handle} • {fav.views} views</p>
                    </div>
                    <button 
                      onClick={() => {
                        setVideoData(fav);
                        setIsFavoritesOpen(false);
                        showToast('Loaded favorite video!');
                      }}
                      className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 cursor-pointer"
                    >
                      <Download size={14} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* 12. SETTINGS MODAL */}
      {isSettingsOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md bg-[#041A16] border border-emerald-500/40 rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl flex flex-col gap-4">
            <div className="flex items-center justify-between pb-2 border-b border-emerald-500/20">
              <div className="flex items-center gap-2">
                <Settings className="text-emerald-400" size={18} />
                <h3 className="text-sm font-bold text-white">Downloader Settings</h3>
              </div>
              <button 
                onClick={() => setIsSettingsOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between p-3 rounded-2xl bg-[#020E0C] border border-emerald-500/20">
                <div>
                  <div className="font-bold text-white">Default Video Quality</div>
                  <div className="text-[10px] text-slate-400">Prefer maximum resolution</div>
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 font-bold">
                  1080p 60FPS
                </span>
              </div>

              <div className="flex items-center justify-between p-3 rounded-2xl bg-[#020E0C] border border-emerald-500/20">
                <div>
                  <div className="font-bold text-white">Extraction Engine</div>
                  <div className="text-[10px] text-slate-400">TikTok, FB, Insta, YouTube Direct</div>
                </div>
                <span className="flex items-center gap-1 text-[11px] text-emerald-400 font-bold">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  Online
                </span>
              </div>

              <div className="flex items-center justify-between p-3 rounded-2xl bg-[#020E0C] border border-emerald-500/20">
                <div>
                  <div className="font-bold text-white">Watermark Removal</div>
                  <div className="text-[10px] text-slate-400">Automatic clean stream bypass</div>
                </div>
                <span className="text-emerald-400 font-bold">Enabled</span>
              </div>
            </div>

            <button 
              onClick={() => {
                setIsSettingsOpen(false);
                showToast('Settings saved!');
              }}
              className="w-full py-3 rounded-2xl bg-[#00E6A5] text-[#020D0C] font-extrabold text-xs cursor-pointer shadow-lg"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {/* 13. SIDE MENU DRAWER */}
      {isMenuOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 flex justify-start">
          <div className="w-4/5 max-w-xs bg-[#041A16] border-r border-emerald-500/30 h-full p-5 flex flex-col justify-between shadow-2xl">
            <div className="flex flex-col gap-5">
              <div className="flex items-center justify-between pb-3 border-b border-emerald-500/20">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center">
                    <Download className="text-emerald-400" size={16} />
                  </div>
                  <span className="font-extrabold text-sm text-white">Siam Downloader</span>
                </div>
                <button 
                  onClick={() => setIsMenuOpen(false)}
                  className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <nav className="flex flex-col gap-2">
                {currentUser ? (
                  <div className="p-3 rounded-2xl bg-[#020E0C] border border-emerald-500/25 mb-1 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-[#00E6A5] text-[#020D0C] font-extrabold text-sm flex items-center justify-center uppercase shrink-0">
                      {currentUser.name.charAt(0)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-white truncate">{currentUser.name}</div>
                      <div className="text-[10px] text-emerald-400 truncate">{currentUser.email}</div>
                    </div>
                  </div>
                ) : (
                  <button
                    onClick={() => {
                      setIsMenuOpen(false);
                      setShowAuthPage(true);
                    }}
                    className="flex items-center justify-center gap-2 p-3 rounded-xl bg-[#00E6A5] text-[#020D0C] font-extrabold text-xs cursor-pointer mb-1"
                  >
                    <LogIn size={15} />
                    <span>Sign In / Create Account</span>
                  </button>
                )}

                <button 
                  onClick={() => {
                    setIsMenuOpen(false);
                    setNavTab('home');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="flex items-center gap-3 p-3 rounded-xl bg-emerald-500/10 text-emerald-300 font-bold text-xs cursor-pointer"
                >
                  <Home size={16} />
                  <span>Home Dashboard</span>
                </button>

                <button 
                  onClick={() => {
                    setIsMenuOpen(false);
                    setIsDownloadsOpen(true);
                  }}
                  className="flex items-center justify-between gap-3 p-3 rounded-xl hover:bg-slate-800/50 text-slate-300 font-semibold text-xs cursor-pointer"
                >
                  <span className="flex items-center gap-3">
                    <FolderOpen size={16} className="text-emerald-400" />
                    <span>Downloads</span>
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-bold tabular-nums">
                    {runningDownloads.length > 0 ? `${runningDownloads[0].percent}%` : savedDownloads.length}
                  </span>
                </button>

                <button 
                  onClick={() => {
                    setIsMenuOpen(false);
                    setIsHistoryOpen(true);
                  }}
                  className="flex items-center gap-3 p-3 rounded-xl hover:bg-slate-800/50 text-slate-300 font-semibold text-xs cursor-pointer"
                >
                  <Clock size={16} />
                  <span>Search & Download History ({history.length})</span>
                </button>

                <button 
                  onClick={() => {
                    setIsMenuOpen(false);
                    setIsFavoritesOpen(true);
                  }}
                  className="flex items-center gap-3 p-3 rounded-xl hover:bg-slate-800/50 text-slate-300 font-semibold text-xs cursor-pointer"
                >
                  <Heart size={16} />
                  <span>Favorites ({favorites.length})</span>
                </button>

                <button 
                  onClick={() => {
                    setIsMenuOpen(false);
                    setIsSettingsOpen(true);
                  }}
                  className="flex items-center gap-3 p-3 rounded-xl hover:bg-slate-800/50 text-slate-300 font-semibold text-xs cursor-pointer"
                >
                  <Settings size={16} />
                  <span>Preferences & Settings</span>
                </button>

                {currentUser && (
                  <button
                    onClick={handleLogout}
                    className="flex items-center gap-3 p-3 rounded-xl hover:bg-red-500/15 text-red-400 font-semibold text-xs cursor-pointer mt-1"
                  >
                    <LogOut size={16} />
                    <span>Sign Out</span>
                  </button>
                )}
              </nav>
            </div>

            <div className="p-3 rounded-2xl bg-[#020E0C] border border-emerald-500/20 text-[10px] text-slate-400 text-center">
              👑 Siam Downloader<br />
              <span className="text-emerald-400">
                {currentUser ? 'Account Sync Enabled' : 'Guest Mode Active'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* 13B. DOWNLOADS MANAGER & LIVE PROGRESS MODAL */}
      <DownloadsModal
        isOpen={isDownloadsOpen}
        onClose={() => setIsDownloadsOpen(false)}
        activeDownloads={activeDownloads}
        savedDownloads={savedDownloads}
        onDismissTask={dismissActiveDownload}
        onDeleteSaved={handleDeleteSavedDownload}
        onClearAllSaved={handleClearAllSavedDownloads}
        onReDownloadFromSource={(url) => {
          setVideoUrl(url);
          handleFetch(url);
        }}
        onNotify={showToast}
      />

      {/* 14. TOAST NOTIFICATION POPUP */}
      {toastMessage && (
        <div
          className={`fixed left-1/2 -translate-x-1/2 bg-[#062621] border border-emerald-400/50 text-emerald-300 text-xs font-bold px-4 py-2 rounded-full shadow-xl flex items-center gap-2 z-[60] ${
            runningDownloads.length > 0 && !isDownloadsOpen ? 'bottom-44' : 'bottom-20'
          }`}
        >
          <CheckCircle2 size={15} className="text-[#00E6A5]" />
          <span>{toastMessage}</span>
        </div>
      )}

    </div>
  );
}
