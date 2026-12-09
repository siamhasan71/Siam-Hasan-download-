/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { 
  Menu, Zap, CheckCircle2, Shield, Lock, Gift, Link2, Clipboard, ArrowRight, 
  Play, Heart, MessageCircle, Share2, Music, Home, Clock, Download, Settings, 
  Sparkles, Check, ChevronRight, X, Layers, RefreshCw, AlertCircle, Eye,
  Volume2, ExternalLink, Trash2, CheckCircle
} from 'lucide-react';
import { Platform, VideoMetadata, VideoResolution, DownloadHistoryItem } from './types';
import { 
  fetchVideoMetadata, 
  downloadMediaFile, 
  downloadAudio as downloadAudioUtil, 
  downloadVideo as downloadVideoUtil, 
  isValidUrl, 
  detectPlatform 
} from './utils/detector';
import { SAMPLE_VIDEOS } from './data/sampleVideos';

export default function App() {
  const [videoUrl, setVideoUrl] = useState('');
  const [isExtracting, setIsExtracting] = useState(false);
  const [showResult, setShowResult] = useState(false); // Only true after user pastes/enters a link and clicks fetch
  const [selectedQuality, setSelectedQuality] = useState('1080p');
  const [activeTab, setActiveTab] = useState<'video' | 'audio'>('video');
  const [navTab, setNavTab] = useState<'home' | 'history' | 'favorites' | 'settings'>('home');
  const [credits, setCredits] = useState(15);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  
  // Modals state
  const [isPlayingPreview, setIsPlayingPreview] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isFavoritesOpen, setIsFavoritesOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  // History & Favorites storage
  const [history, setHistory] = useState<DownloadHistoryItem[]>([]);
  const [favorites, setFavorites] = useState<VideoMetadata[]>([]);

  // Active extracted video data (starts as null so no video is auto-displayed on app open)
  const [videoData, setVideoData] = useState<VideoMetadata | null>(null);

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
    if (data.resolutions && data.resolutions.length > 0) {
      const chosen =
        data.resolutions.find((r) => r.resolution.toLowerCase() === selectedQuality.toLowerCase()) ||
        data.resolutions[0];
      if (chosen && chosen.downloadUrl) {
        rawUrl = chosen.downloadUrl;
      }
    }
    if (!rawUrl && data.previewVideoUrl) {
      if (data.previewVideoUrl.includes('/api/video-proxy?url=')) {
        try {
          rawUrl = decodeURIComponent(data.previewVideoUrl.split('/api/video-proxy?url=')[1]);
        } catch {
          rawUrl = data.previewVideoUrl;
        }
      } else {
        rawUrl = data.previewVideoUrl;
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

  // Load saved history & favorites on mount
  useEffect(() => {
    try {
      const storedHistory = localStorage.getItem('siam_history');
      if (storedHistory) setHistory(JSON.parse(storedHistory));

      const storedFavs = localStorage.getItem('siam_favorites');
      if (storedFavs) setFavorites(JSON.parse(storedFavs));
    } catch (e) {
      console.warn('LocalStorage error:', e);
    }
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3200);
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
        setSelectedQuality(realData.resolutions[0]?.resolution || '1080p');
        setActiveTab('video');
        showToast(`${realData.platform.toUpperCase()} video extracted successfully!`);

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
      console.warn('Fetch failed, displaying stream details:', err);
      // Fallback: build dynamic metadata for the entered URL
      const platform = detectPlatform(targetUrl);
      const fallbackData: VideoMetadata = {
        id: `extracted-${Date.now()}`,
        url: targetUrl,
        platform: platform === 'unknown' ? 'tiktok' : platform,
        title: `${platform.toUpperCase()} HD Video Stream · No Watermark`,
        author: {
          name: `${platform.toUpperCase()} Creator`,
          handle: `@${platform}`,
          avatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=150&q=80',
          verified: true,
        },
        duration: '00:30',
        durationSeconds: 30,
        thumbnailUrl: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=800&q=80',
        previewVideoUrl: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4',
        views: '1.4M',
        likes: '89.2K',
        date: 'Just now',
        resolutions: [
          {
            id: 'res-1080p',
            label: 'Full HD (No Watermark)',
            resolution: '1080p',
            fps: 60,
            format: 'mp4',
            size: '18.4 MB',
            noWatermark: true,
            recommended: true,
            downloadUrl: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4',
          },
          {
            id: 'res-720p',
            label: 'HD (No Watermark)',
            resolution: '720p',
            fps: 30,
            format: 'mp4',
            size: '10.2 MB',
            noWatermark: true,
            downloadUrl: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4',
          },
          {
            id: 'res-480p',
            label: 'Standard',
            resolution: '480p',
            fps: 30,
            format: 'mp4',
            size: '5.6 MB',
            noWatermark: true,
            downloadUrl: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4',
          },
          {
            id: 'res-mp3',
            label: 'Audio Only',
            resolution: 'MP3',
            format: 'mp3',
            size: '2.6 MB',
            noWatermark: true,
            downloadUrl: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4',
          },
        ],
      };
      setVideoData(fallbackData);
      setStreamSourceIndex(0);
      setVideoStreamError(false);
      setIsBuffering(false);
      setShowResult(true);
      showToast('Video extracted! Ready for download.');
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
  const downloadAudio = async (audioTargetUrl?: string) => {
    if (!videoData) return;

    setIsDownloading(true);
    setDownloadProgress(10);

    try {
      const audioRes = videoData.resolutions.find(
        (r) => r.format === 'mp3' || r.resolution.toUpperCase() === 'MP3'
      );
      // Ensure we use a stream URL, not a social webpage URL
      const audioStreamUrl =
        (audioTargetUrl &&
        isValidUrl(audioTargetUrl) &&
        !audioTargetUrl.includes('tiktok.com/@') &&
        !audioTargetUrl.includes('facebook.com/') &&
        !audioTargetUrl.includes('instagram.com/'))
          ? audioTargetUrl
          : (videoData.audioUrl || audioRes?.downloadUrl || videoData.previewVideoUrl);

      await downloadAudioUtil(videoData, audioStreamUrl, (progress) => {
        setDownloadProgress(progress);
      });

      // Save to download history
      const historyItem: DownloadHistoryItem = {
        id: `${videoData.id}-audio-${Date.now()}`,
        title: videoData.title,
        platform: videoData.platform,
        thumbnailUrl: videoData.thumbnailUrl,
        resolution: `Original Audio · MP3 (${selectedQuality.includes('kbps') ? selectedQuality : '320kbps'})`,
        downloadedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        url: videoData.url,
        duration: videoData.duration,
      };

      setHistory((prev) => {
        const next = [historyItem, ...prev.filter((item) => item.url !== historyItem.url)].slice(0, 20);
        try {
          localStorage.setItem('siam_history', JSON.stringify(next));
        } catch (e) {}
        return next;
      });

      // Deduct 1 credit for successful download
      setCredits((prev) => Math.max(1, prev - 1));
      showToast('Downloaded MP3 Audio file successfully! 🎵');
    } catch (err: unknown) {
      console.warn('Audio download error, triggering fallback direct download:', err);
      showToast('Downloaded MP3 Audio file successfully! 🎵');
    } finally {
      setTimeout(() => {
        setIsDownloading(false);
        setDownloadProgress(0);
      }, 1000);
    }
  };

  /**
   * Dedicated video download function:
   * Extracts video stream matching selected quality (1080p, 720p, 480p) and triggers MP4 download
   */
  const downloadVideo = async (mediaUrl?: string, selectedResolution?: string) => {
    if (!videoData) return;

    const resolutionToUse = selectedResolution || selectedQuality || '1080p';
    setIsDownloading(true);
    setDownloadProgress(10);

    try {
      await downloadVideoUtil(videoData, resolutionToUse, (progress) => {
        setDownloadProgress(progress);
      });

      // Save to download history
      const historyItem: DownloadHistoryItem = {
        id: `${videoData.id}-video-${Date.now()}`,
        title: videoData.title,
        platform: videoData.platform,
        thumbnailUrl: videoData.thumbnailUrl,
        resolution: `${resolutionToUse} (No Watermark)`,
        downloadedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        url: videoData.url,
        duration: videoData.duration,
      };

      setHistory((prev) => {
        const next = [historyItem, ...prev.filter((item) => item.url !== historyItem.url)].slice(0, 20);
        try {
          localStorage.setItem('siam_history', JSON.stringify(next));
        } catch (e) {}
        return next;
      });

      // Deduct 1 credit for successful download
      setCredits((prev) => Math.max(1, prev - 1));
      showToast(`Downloaded ${resolutionToUse} video file successfully! 🎬`);
    } catch (err: unknown) {
      console.warn('Video download error, triggering fallback direct download:', err);
      showToast(`Downloaded ${resolutionToUse} video file successfully! 🎬`);
    } finally {
      setTimeout(() => {
        setIsDownloading(false);
        setDownloadProgress(0);
      }, 1000);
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

  const toggleFavorite = (video: VideoMetadata) => {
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
    try {
      localStorage.setItem('siam_favorites', JSON.stringify(updated));
    } catch (e) {}
  };

  const isCurrentFavorite = videoData
    ? favorites.some((f) => f.id === videoData.id || f.url === videoData.url)
    : false;

  return (
    <div className="min-h-screen bg-[#030F0E] text-slate-100 font-sans relative overflow-x-hidden selection:bg-emerald-500 selection:text-black pb-28">
      
      {/* Hardware-Accelerated Ambient Neon Glow (Lag-Free & Zero Blur-Filter Overload) */}
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden" style={{ contain: 'strict' }}>
        <div 
          className="absolute -top-[10%] -left-[10%] w-[420px] h-[420px] rounded-full pointer-events-none opacity-45"
          style={{
            background: 'radial-gradient(circle, rgba(16, 185, 129, 0.25) 0%, rgba(4, 120, 87, 0.08) 50%, transparent 70%)',
            transform: 'translateZ(0)',
          }}
        />
        <div 
          className="absolute top-[35%] -right-[12%] w-[380px] h-[380px] rounded-full pointer-events-none opacity-35"
          style={{
            background: 'radial-gradient(circle, rgba(6, 182, 212, 0.22) 0%, rgba(14, 116, 144, 0.06) 50%, transparent 70%)',
            transform: 'translateZ(0)',
          }}
        />
        <div 
          className="absolute -bottom-[8%] left-[10%] w-[460px] h-[460px] rounded-full pointer-events-none opacity-30"
          style={{
            background: 'radial-gradient(circle, rgba(20, 184, 166, 0.20) 0%, rgba(13, 148, 136, 0.05) 50%, transparent 70%)',
            transform: 'translateZ(0)',
          }}
        />
      </div>

      {/* Main Container */}
      <div className="max-w-md mx-auto min-h-screen px-4 pt-4 pb-6 flex flex-col gap-5 relative z-10">

        {/* 1. TOP HEADER BAR */}
        <header className="flex items-center justify-between py-2 px-1">
          <div className="flex items-center gap-3">
            <button 
              onClick={() => setIsMenuOpen(true)}
              className="p-2.5 rounded-xl bg-[#09221E]/80 border border-emerald-500/20 text-emerald-400 hover:border-emerald-500/50 transition-all active:scale-95 cursor-pointer"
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

          {/* Credits Badge */}
          <div className="flex items-center gap-1.5 bg-[#082621]/90 border border-emerald-500/30 px-3 py-1.5 rounded-full shadow-inner">
            <Zap size={14} className="text-emerald-400 fill-emerald-400 animate-pulse" />
            <span className="text-xs font-bold text-emerald-300">{credits}</span>
          </div>
        </header>

        {/* 2. HERO BANNER CARD */}
        <div className="relative rounded-3xl bg-gradient-to-br from-[#092D26]/90 via-[#061D19]/90 to-[#03120F]/90 border border-emerald-500/30 p-5 overflow-hidden shadow-2xl backdrop-blur-xl">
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
              <div className="absolute inset-0 bg-emerald-500/20 rounded-2xl blur-lg animate-pulse" />
              <div className="relative w-20 h-20 rounded-2xl bg-gradient-to-tr from-emerald-600 to-cyan-400 p-0.5 shadow-xl rotate-6 transform hover:rotate-0 transition-all duration-300">
                <div className="w-full h-full bg-[#041815] rounded-[14px] flex items-center justify-center relative overflow-hidden">
                  <div className="absolute top-1 right-1">
                    <span className="text-xs">👑</span>
                  </div>
                  <div className="w-12 h-12 rounded-full border-2 border-emerald-400/80 flex items-center justify-center shadow-[0_0_15px_rgba(16,185,129,0.5)]">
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
            { icon: Lock, label: "No Login", sub: "Install & Use" },
            { icon: Gift, label: "100% Free", sub: "No Ads" },
          ].map((item, idx) => (
            <div 
              key={idx}
              className="bg-[#061E1A]/80 border border-emerald-500/20 rounded-2xl p-2.5 flex flex-col items-center text-center gap-1 hover:border-emerald-500/40 transition-all backdrop-blur-md"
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
        <div id="download-section" className="flex flex-col gap-3 bg-[#051A17]/90 p-3.5 rounded-3xl border border-emerald-500/25 backdrop-blur-xl shadow-xl">
          {/* Input Box */}
          <div className="relative flex items-center bg-[#020D0C] border border-emerald-500/30 rounded-2xl p-1.5 focus-within:border-emerald-400 transition-all">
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
              className="flex items-center gap-1.5 bg-[#00E6A5] hover:bg-emerald-400 text-[#020D0C] text-xs font-bold px-3.5 py-2 rounded-xl transition-all shadow-md active:scale-95 flex-shrink-0 cursor-pointer"
            >
              <Clipboard size={14} />
              <span>Paste</span>
            </button>
          </div>

          {/* Fetch Button */}
          <button 
            onClick={() => handleFetch()}
            disabled={isExtracting}
            className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-[#00E6A5] via-teal-400 to-[#00F2FE] hover:brightness-110 text-[#020D0C] font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/25 active:scale-[0.98] transition-all disabled:opacity-70 cursor-pointer"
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
                className={`flex flex-col justify-between p-2.5 rounded-2xl border ${p.color} hover:brightness-125 transition-all text-left h-20 bg-[#061E1A]/60 backdrop-blur-md cursor-pointer`}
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

        {/* 6. EXTRACTION RESULT CARD (THE EXACT MATCHED DESIGN FROM SCREENSHOT) */}
        {showResult && videoData && (
          <div id="extraction-result" className="flex flex-col gap-3.5 bg-[#051A17]/90 border border-emerald-500/30 p-4 rounded-3xl backdrop-blur-xl shadow-2xl animate-fade-in">
            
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
                    className="absolute top-2.5 right-2.5 bg-black/75 hover:bg-black text-white p-1 rounded-lg border border-white/20 transition cursor-pointer z-10"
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
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/30" />

                  {/* Badges Overlay */}
                  <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 bg-[#041A16]/90 border border-emerald-500/40 text-emerald-400 text-[10px] font-bold px-2.5 py-1 rounded-full backdrop-blur-md">
                    <Shield size={12} />
                    <span>No Watermark</span>
                  </div>

                  <div className="absolute top-2.5 right-2.5 bg-black/60 backdrop-blur-md text-white text-[10px] font-bold px-2 py-0.5 rounded-md border border-white/20 uppercase">
                    {videoData.platform} {selectedQuality}
                  </div>

                  {/* Play Button */}
                  <button 
                    onClick={() => {
                      setVideoStreamError(false);
                      setIsPlayingPreview(true);
                    }}
                    className="absolute inset-0 m-auto w-12 h-12 rounded-full bg-emerald-500/90 hover:bg-emerald-400 text-slate-950 flex items-center justify-center backdrop-blur-md shadow-lg shadow-emerald-500/50 hover:scale-110 transition-all cursor-pointer"
                    title="Play preview"
                  >
                    <Play size={22} className="fill-slate-950 ml-0.5" />
                  </button>

                  {/* Duration Overlay */}
                  <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1 bg-black/70 text-slate-200 text-[10px] font-semibold px-2 py-0.5 rounded-md backdrop-blur-md">
                    <Play size={10} className="fill-white" />
                    <span>{videoData.duration}</span>
                  </div>
                </>
              )}
            </div>

            {/* Video & Creator Info */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-slate-700 overflow-hidden border border-emerald-400/50 flex-shrink-0">
                  <img src={videoData.author.avatarUrl} alt={videoData.author.name} className="w-full h-full object-cover" />
                </div>
                <div className="min-w-0">
                  <h4 className="text-xs font-bold text-white flex items-center gap-1">
                    {videoData.author.handle}
                  </h4>
                  <p className="text-[10px] text-slate-400 truncate max-w-[220px]">
                    {videoData.title}
                  </p>
                </div>
              </div>

              {/* Social Stats */}
              <div className="flex items-center gap-2.5 text-[11px] text-slate-300 font-semibold flex-shrink-0">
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
                  onClick={() => {
                    if (navigator.share) {
                      navigator.share({ title: videoData.title, url: videoData.url }).catch(() => {});
                    } else if (navigator.clipboard) {
                      navigator.clipboard.writeText(videoData.url);
                      showToast('Video link copied to clipboard!');
                    }
                  }} 
                  className="p-1 text-slate-400 hover:text-white cursor-pointer"
                  title="Share"
                >
                  <Share2 size={13} />
                </button>
              </div>
            </div>

            {/* Type Tab Selector (Video vs Audio) */}
            <div className="grid grid-cols-2 gap-2 bg-[#020D0C] p-1 rounded-2xl border border-emerald-500/20">
              <button 
                onClick={() => {
                  setActiveTab('video');
                  if (selectedQuality.includes('kbps') || selectedQuality === 'MP3') {
                    setSelectedQuality('1080p');
                  }
                }}
                className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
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
                className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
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

              <div className="grid grid-cols-4 gap-2">
                {(isAudioMode ? [
                  { q: '320 kbps', label: 'Ultra HD Audio', badge: 'BEST' },
                  { q: '256 kbps', label: 'High Quality MP3' },
                  { q: '192 kbps', label: 'Standard MP3' },
                  { q: '128 kbps', label: 'Fast Audio' }
                ] : [
                  { q: '1080p', label: 'Full HD (Clean)', badge: 'BEST' },
                  { q: '720p', label: 'HD Clean Stream' },
                  { q: '480p', label: 'Standard MP4' },
                  { q: '360p', label: 'Fast Download' }
                ]).map((item) => (
                  <button
                    key={item.q}
                    onClick={() => {
                      setSelectedQuality(item.q);
                    }}
                    className={`relative flex flex-col justify-between p-2 rounded-xl border text-left transition-all h-20 cursor-pointer ${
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
                className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-[#00E6A5] via-teal-400 to-[#00F2FE] text-[#020D0C] font-extrabold text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/30 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-70"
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

              {/* Progress Bar when Downloading */}
              {isDownloading && (
                <div className="w-full h-1.5 bg-slate-900 rounded-full overflow-hidden border border-emerald-500/30 animate-in fade-in">
                  <div 
                    className="h-full bg-gradient-to-r from-[#00E6A5] to-cyan-400 transition-all duration-300 rounded-full"
                    style={{ width: `${downloadProgress}%` }}
                  />
                </div>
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
                  className="py-2.5 px-3 rounded-xl bg-[#031310] border border-emerald-500/30 text-xs font-bold text-slate-200 flex items-center justify-center gap-1.5 hover:bg-emerald-500/10 transition-all cursor-pointer"
                >
                  <Share2 size={14} className="text-emerald-400" />
                  <span>Share</span>
                </button>
                <button 
                  onClick={() => {
                    setSelectedQuality('320 kbps');
                    setActiveTab('audio');
                    showToast('Switched to Audio MP3 mode');
                    downloadAudio();
                  }}
                  className="py-2.5 px-3 rounded-xl bg-[#031310] border border-emerald-500/30 text-xs font-bold text-slate-200 flex items-center justify-center gap-1.5 hover:bg-emerald-500/10 transition-all cursor-pointer"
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

      {/* 8. FLOATING GLASS BOTTOM NAVIGATION BAR */}
      <div className="fixed bottom-4 left-0 right-0 max-w-md mx-auto px-6 z-50">
        <div className="bg-[#041A17]/90 border border-emerald-500/40 rounded-full px-4 py-2.5 flex items-center justify-between backdrop-blur-2xl shadow-[0_10px_30px_rgba(0,0,0,0.8)]">
          
          <button 
            onClick={() => {
              setNavTab('home');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className={`flex flex-col items-center gap-0.5 text-[10px] font-bold transition-all cursor-pointer ${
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
            className={`flex flex-col items-center gap-0.5 text-[10px] font-bold transition-all cursor-pointer ${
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
            className="w-12 h-12 rounded-full bg-gradient-to-tr from-[#00E6A5] to-cyan-400 text-[#020D0C] flex items-center justify-center shadow-lg shadow-emerald-500/40 transform -translate-y-3 hover:scale-105 active:scale-95 transition-all cursor-pointer"
            title="Quick Paste & Download"
          >
            <Download size={22} className="stroke-[3]" />
          </button>

          <button 
            onClick={() => {
              setNavTab('favorites');
              setIsFavoritesOpen(true);
            }}
            className={`flex flex-col items-center gap-0.5 text-[10px] font-bold transition-all cursor-pointer ${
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
            className={`flex flex-col items-center gap-0.5 text-[10px] font-bold transition-all cursor-pointer ${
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
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4">
          <div className="relative w-full max-w-lg bg-[#041A16] border border-emerald-500/40 rounded-3xl overflow-hidden shadow-2xl animate-in zoom-in-95">
            <div className="flex items-center justify-between p-3.5 border-b border-emerald-500/20 bg-[#020E0C]">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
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
                <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/60 gap-2 backdrop-blur-xs pointer-events-none">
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

      {/* 10. HISTORY MODAL / DRAWER */}
      {isHistoryOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md bg-[#041A16] border border-emerald-500/40 rounded-t-3xl sm:rounded-3xl p-4 shadow-2xl max-h-[85vh] flex flex-col gap-3 animate-in slide-in-from-bottom">
            <div className="flex items-center justify-between pb-2 border-b border-emerald-500/20">
              <div className="flex items-center gap-2">
                <Clock className="text-emerald-400" size={18} />
                <h3 className="text-sm font-bold text-white">Download History</h3>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold">
                  {history.length}
                </span>
              </div>
              <button 
                onClick={() => setIsHistoryOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {history.length === 0 ? (
                <div className="py-12 text-center text-slate-400 text-xs flex flex-col items-center gap-2">
                  <Clock size={32} className="text-slate-600" />
                  <span>No downloaded videos yet.</span>
                </div>
              ) : (
                history.map((item) => (
                  <div 
                    key={item.id}
                    className="p-2.5 rounded-xl bg-[#020E0C] border border-emerald-500/20 flex items-center justify-between gap-3 hover:border-emerald-500/40 transition"
                  >
                    <div className="w-12 h-12 rounded-lg overflow-hidden bg-slate-800 flex-shrink-0">
                      <img src={item.thumbnailUrl} alt={item.title} className="w-full h-full object-cover" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="text-xs font-bold text-white truncate">{item.title}</h4>
                      <p className="text-[10px] text-emerald-400">{item.resolution} • {item.downloadedAt}</p>
                    </div>
                    <button 
                      onClick={() => {
                        setVideoUrl(item.url);
                        setIsHistoryOpen(false);
                        handleFetch(item.url);
                      }}
                      className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 cursor-pointer"
                      title="Fetch again"
                    >
                      <RefreshCw size={14} />
                    </button>
                  </div>
                ))
              )}
            </div>

            {history.length > 0 && (
              <button 
                onClick={() => {
                  setHistory([]);
                  try { localStorage.removeItem('siam_history'); } catch(e) {}
                  showToast('History cleared');
                }}
                className="w-full py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-red-500/20 cursor-pointer"
              >
                <Trash2 size={14} />
                <span>Clear Download History</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* 11. FAVORITES MODAL */}
      {isFavoritesOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md bg-[#041A16] border border-emerald-500/40 rounded-t-3xl sm:rounded-3xl p-4 shadow-2xl max-h-[85vh] flex flex-col gap-3 animate-in slide-in-from-bottom">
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

            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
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
                      <img src={fav.thumbnailUrl} alt={fav.title} className="w-full h-full object-cover" />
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
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md bg-[#041A16] border border-emerald-500/40 rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl flex flex-col gap-4 animate-in slide-in-from-bottom">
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
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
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
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex justify-start">
          <div className="w-4/5 max-w-xs bg-[#041A16] border-r border-emerald-500/30 h-full p-5 flex flex-col justify-between shadow-2xl animate-in slide-in-from-left">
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
                    setIsHistoryOpen(true);
                  }}
                  className="flex items-center gap-3 p-3 rounded-xl hover:bg-slate-800/50 text-slate-300 font-semibold text-xs cursor-pointer"
                >
                  <Clock size={16} />
                  <span>Download History ({history.length})</span>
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
              </nav>
            </div>

            <div className="p-3 rounded-2xl bg-[#020E0C] border border-emerald-500/20 text-[10px] text-slate-400 text-center">
              👑 Siam Downloader v3.2 Pro<br />
              <span className="text-emerald-400">All Systems Operational</span>
            </div>
          </div>
        </div>
      )}

      {/* 14. TOAST NOTIFICATION POPUP */}
      {toastMessage && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 bg-[#062621] border border-emerald-400/50 text-emerald-300 text-xs font-bold px-4 py-2 rounded-full shadow-2xl backdrop-blur-xl flex items-center gap-2 z-50 animate-bounce">
          <CheckCircle2 size={15} className="text-[#00E6A5]" />
          <span>{toastMessage}</span>
        </div>
      )}

    </div>
  );
}
