import React, { useEffect, useState } from 'react';
import {
  X,
  Download,
  Music,
  Film,
  Play,
  Trash2,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  HardDrive,
  FolderOpen,
} from 'lucide-react';
import { ActiveDownloadTask, DownloadedFileRecord } from '../types';
import { formatFileSize, formatSpeed, getDownloadedFileBlob } from '../services/downloadStore';
import { triggerBlobDownload } from '../utils/detector';

interface DownloadsModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeDownloads: ActiveDownloadTask[];
  savedDownloads: DownloadedFileRecord[];
  onDismissTask: (id: string) => void;
  onDeleteSaved: (id: string) => Promise<void>;
  onClearAllSaved: () => Promise<void>;
  onReDownloadFromSource: (url: string) => void;
  onNotify: (msg: string) => void;
}

function getPhaseLabel(phase: ActiveDownloadTask['phase'], format: 'mp4' | 'mp3'): string {
  switch (phase) {
    case 'connecting':
      return 'Connecting...';
    case 'preparing':
      return format === 'mp3' ? 'Preparing MP3...' : 'Preparing MP4...';
    case 'downloading':
      return 'Downloading';
    case 'saving':
      return 'Saving to app...';
    case 'completed':
      return 'Completed';
    case 'failed':
      return 'Failed';
    default:
      return 'Processing';
  }
}

export default function DownloadsModal({
  isOpen,
  onClose,
  activeDownloads,
  savedDownloads,
  onDismissTask,
  onDeleteSaved,
  onClearAllSaved,
  onReDownloadFromSource,
  onNotify,
}: DownloadsModalProps) {
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [playingRecord, setPlayingRecord] = useState<DownloadedFileRecord | null>(null);
  const [playingObjectUrl, setPlayingObjectUrl] = useState<string | null>(null);
  const [isLoadingMedia, setIsLoadingMedia] = useState(false);

  // Clean up object URL when closing preview player or modal
  useEffect(() => {
    return () => {
      if (playingObjectUrl) {
        window.URL.revokeObjectURL(playingObjectUrl);
      }
    };
  }, [playingObjectUrl]);

  useEffect(() => {
    if (!isOpen) {
      setConfirmClearAll(false);
      if (playingObjectUrl) {
        window.URL.revokeObjectURL(playingObjectUrl);
      }
      setPlayingObjectUrl(null);
      setPlayingRecord(null);
    }
  }, [isOpen, playingObjectUrl]);

  if (!isOpen) return null;

  const totalSavedBytes = savedDownloads.reduce((sum, item) => sum + (item.sizeBytes || 0), 0);

  const handlePlayInApp = async (item: DownloadedFileRecord) => {
    if (!item.hasLocalBlob) {
      onNotify('Local file not cached. Tap fetch icon to download again.');
      return;
    }
    setIsLoadingMedia(true);
    try {
      const blob = await getDownloadedFileBlob(item.id);
      if (!blob) {
        onNotify('Saved media file not found in app storage.');
        return;
      }
      if (playingObjectUrl) {
        window.URL.revokeObjectURL(playingObjectUrl);
      }
      const nextUrl = window.URL.createObjectURL(blob);
      setPlayingRecord(item);
      setPlayingObjectUrl(nextUrl);
    } catch {
      onNotify('Unable to play this file right now.');
    } finally {
      setIsLoadingMedia(false);
    }
  };

  const handleSaveAgain = async (item: DownloadedFileRecord) => {
    if (!item.hasLocalBlob) {
      onReDownloadFromSource(item.sourceUrl);
      onClose();
      return;
    }
    try {
      const blob = await getDownloadedFileBlob(item.id);
      if (!blob) {
        onReDownloadFromSource(item.sourceUrl);
        onClose();
        return;
      }
      triggerBlobDownload(blob, item.filename);
      onNotify(`Saved ${item.format.toUpperCase()} again!`);
    } catch {
      onNotify('Failed to re-save file.');
    }
  };

  const handleClosePlayer = () => {
    if (playingObjectUrl) {
      window.URL.revokeObjectURL(playingObjectUrl);
    }
    setPlayingObjectUrl(null);
    setPlayingRecord(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md bg-[#041A16] border border-emerald-500/40 rounded-t-3xl sm:rounded-3xl p-4 shadow-2xl max-h-[88vh] flex flex-col gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-2 border-b border-emerald-500/20">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <FolderOpen className="text-emerald-400 shrink-0" size={18} />
              <h3 className="text-sm font-bold text-white truncate">Downloads</h3>
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold tabular-nums">
                {savedDownloads.length}
              </span>
            </div>
            <p className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-1">
              <HardDrive size={11} className="text-emerald-400/80" />
              <span>Stored in app: {formatFileSize(totalSavedBytes)}</span>
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer shrink-0"
            aria-label="Close downloads"
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto overscroll-contain space-y-3 pr-1">
          {/* Active & Recent Tasks */}
          {activeDownloads.length > 0 && (
            <div className="space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                Active Progress ({activeDownloads.length})
              </div>
              {activeDownloads.map((task) => {
                const isFailed = task.phase === 'failed';
                const isCompleted = task.phase === 'completed';
                const isRunning = !isFailed && !isCompleted;
                const speedText = formatSpeed(task.speedBps);
                const bytesText =
                  task.totalBytes > 0
                    ? `${formatFileSize(task.loadedBytes)} / ${formatFileSize(task.totalBytes)}`
                    : task.loadedBytes > 0
                      ? formatFileSize(task.loadedBytes)
                      : '';

                return (
                  <div
                    key={task.id}
                    className={`p-3 rounded-2xl border flex flex-col gap-2 ${
                      isFailed
                        ? 'bg-red-950/30 border-red-500/40'
                        : isCompleted
                          ? 'bg-emerald-950/40 border-emerald-400/40'
                          : 'bg-[#020E0C] border-emerald-500/30'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <div className="w-10 h-10 rounded-lg overflow-hidden bg-slate-800 shrink-0 flex items-center justify-center">
                        {task.thumbnailUrl ? (
                          <img
                            src={task.thumbnailUrl}
                            alt={task.title}
                            className="w-full h-full object-cover"
                          />
                        ) : task.format === 'mp3' ? (
                          <Music size={16} className="text-emerald-400" />
                        ) : (
                          <Film size={16} className="text-emerald-400" />
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-xs font-bold text-white truncate">{task.title}</h4>
                          <span
                            className={`text-xs font-extrabold tabular-nums shrink-0 ${
                              isFailed
                                ? 'text-red-400'
                                : isCompleted
                                  ? 'text-emerald-300'
                                  : 'text-[#00E6A5]'
                            }`}
                          >
                            {isFailed ? 'ERR' : `${task.percent}%`}
                          </span>
                        </div>
                        <div className="flex items-center flex-wrap gap-1.5 mt-0.5 text-[10px]">
                          <span
                            className={`px-1.5 py-0.5 rounded font-bold uppercase ${
                              task.format === 'mp3'
                                ? 'bg-cyan-500/20 text-cyan-300'
                                : 'bg-emerald-500/20 text-emerald-300'
                            }`}
                          >
                            {task.format}
                          </span>
                          <span className="text-slate-400">{task.qualityLabel}</span>
                          <span className="text-slate-500">•</span>
                          <span
                            className={`font-semibold flex items-center gap-1 ${
                              isFailed
                                ? 'text-red-300'
                                : isCompleted
                                  ? 'text-emerald-300'
                                  : 'text-emerald-400'
                            }`}
                          >
                            {isRunning && <RefreshCw size={10} className="animate-spin" />}
                            {isCompleted && <CheckCircle2 size={10} />}
                            {isFailed && <AlertCircle size={10} />}
                            {getPhaseLabel(task.phase, task.format)}
                          </span>
                        </div>
                      </div>

                      {!isRunning && (
                        <button
                          onClick={() => onDismissTask(task.id)}
                          className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer shrink-0"
                          title="Dismiss"
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>

                    {/* Progress Bar */}
                    {!isFailed && (
                      <div className="w-full h-2 bg-slate-900 rounded-full overflow-hidden border border-emerald-500/25">
                        <div
                          className={`h-full rounded-full transition-[width] duration-150 ${
                            isCompleted
                              ? 'bg-emerald-400'
                              : 'bg-gradient-to-r from-[#00E6A5] to-cyan-400'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(2, task.percent))}%` }}
                        />
                      </div>
                    )}

                    {/* Bytes / Speed or Error message */}
                    {isFailed && task.error ? (
                      <p className="text-[10px] text-red-300 leading-snug break-words">
                        {task.error}
                      </p>
                    ) : (
                      (bytesText || speedText) && (
                        <div className="flex items-center justify-between text-[10px] text-slate-400 tabular-nums">
                          <span>{bytesText || 'Preparing stream...'}</span>
                          <span>{isCompleted ? 'Saved' : speedText}</span>
                        </div>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Completed Saved Downloads */}
          <div className="space-y-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Downloaded Files ({savedDownloads.length})
            </div>

            {savedDownloads.length === 0 ? (
              <div className="py-10 text-center text-slate-400 text-xs flex flex-col items-center gap-2 bg-[#020E0C] border border-emerald-500/15 rounded-2xl">
                <Download size={30} className="text-slate-600" />
                <span className="max-w-[230px] leading-relaxed">
                  No downloaded files yet. When you download a video or MP3, it will appear here with live progress.
                </span>
              </div>
            ) : (
              savedDownloads.map((item) => {
                const isAudio = item.format === 'mp3';
                const savedTime = item.savedAt
                  ? new Date(item.savedAt).toLocaleString([], {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : '';

                return (
                  <div
                    key={item.id}
                    className="p-2.5 rounded-2xl bg-[#020E0C] border border-emerald-500/20 flex flex-col gap-2"
                  >
                    <div className="flex items-center gap-2.5">
                      <button
                        onClick={() => handlePlayInApp(item)}
                        className="relative w-14 h-12 rounded-xl overflow-hidden bg-slate-800 shrink-0 cursor-pointer group"
                        title={item.hasLocalBlob ? 'Play inside app' : 'Not cached locally'}
                      >
                        {item.thumbnailUrl ? (
                          <img
                            src={item.thumbnailUrl}
                            alt={item.title}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center bg-emerald-950/60">
                            {isAudio ? (
                              <Music size={18} className="text-emerald-400" />
                            ) : (
                              <Film size={18} className="text-emerald-400" />
                            )}
                          </div>
                        )}
                        {item.hasLocalBlob && (
                          <span className="absolute inset-0 bg-black/45 flex items-center justify-center">
                            <Play size={16} className="text-white fill-white" />
                          </span>
                        )}
                      </button>

                      <div className="flex-1 min-w-0">
                        <h4 className="text-xs font-bold text-white truncate">{item.title}</h4>
                        <div className="flex items-center flex-wrap gap-1.5 mt-0.5 text-[10px]">
                          <span
                            className={`px-1.5 py-0.5 rounded font-bold uppercase ${
                              isAudio
                                ? 'bg-cyan-500/20 text-cyan-300'
                                : 'bg-emerald-500/20 text-emerald-300'
                            }`}
                          >
                            {item.format}
                          </span>
                          <span className="text-slate-300 font-semibold tabular-nums">
                            {formatFileSize(item.sizeBytes)}
                          </span>
                          <span className="text-slate-500">•</span>
                          <span className="text-slate-400">{item.qualityLabel}</span>
                        </div>
                        <p className="text-[10px] text-slate-500 mt-0.5 truncate">
                          {item.platform.toUpperCase()} · {savedTime}
                          {!item.hasLocalBlob ? ' · Link only' : ''}
                        </p>
                      </div>

                      <button
                        onClick={() => onDeleteSaved(item.id)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-red-400 hover:bg-red-500/10 cursor-pointer shrink-0"
                        title="Delete downloaded file"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>

                    <div className="flex items-center justify-end gap-1.5 pt-1.5 border-t border-emerald-500/10">
                      {item.hasLocalBlob && (
                        <button
                          onClick={() => handlePlayInApp(item)}
                          disabled={isLoadingMedia}
                          className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Play size={11} className="fill-current" />
                          <span>Play</span>
                        </button>
                      )}
                      <button
                        onClick={() => handleSaveAgain(item)}
                        className="px-2.5 py-1 rounded-lg bg-[#00E6A5] text-[#020D0C] hover:brightness-110 text-[10px] font-extrabold flex items-center gap-1 cursor-pointer"
                      >
                        <Download size={11} />
                        <span>{item.hasLocalBlob ? 'Save Again' : 'Fetch Again'}</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Footer Clear All */}
        {savedDownloads.length > 0 && (
          confirmClearAll ? (
            <div className="p-3 rounded-2xl bg-red-950/40 border border-red-500/40 flex flex-col gap-2">
              <p className="text-[11px] text-red-200 font-semibold text-center">
                Delete all {savedDownloads.length} downloaded files from the app?
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => setConfirmClearAll(false)}
                  className="py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={async () => {
                    await onClearAllSaved();
                    setConfirmClearAll(false);
                  }}
                  className="py-2 rounded-xl bg-red-500 text-white text-xs font-extrabold cursor-pointer"
                >
                  Yes, Delete All
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={() => setConfirmClearAll(true)}
              className="w-full py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-red-500/20 cursor-pointer"
            >
              <Trash2 size={14} />
              <span>Clear Downloaded Files</span>
            </button>
          )
        )}
      </div>

      {/* Inline Offline Player Modal for Saved Downloads */}
      {playingRecord && playingObjectUrl && (
        <div
          className="fixed inset-0 z-[70] bg-black/92 flex items-center justify-center p-4"
          onClick={(e) => {
            e.stopPropagation();
            handleClosePlayer();
          }}
        >
          <div
            className="w-full max-w-md bg-[#041A16] border border-emerald-500/40 rounded-3xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-3.5 border-b border-emerald-500/20 bg-[#020E0C]">
              <div className="flex items-center gap-2 min-w-0">
                {playingRecord.format === 'mp3' ? (
                  <Music size={15} className="text-cyan-400 shrink-0" />
                ) : (
                  <Film size={15} className="text-emerald-400 shrink-0" />
                )}
                <span className="text-xs font-bold text-white truncate">
                  {playingRecord.title}
                </span>
              </div>
              <button
                onClick={handleClosePlayer}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            {playingRecord.format === 'mp3' ? (
              <div className="p-5 flex flex-col items-center gap-4 bg-[#031310]">
                <div className="w-36 h-36 rounded-2xl overflow-hidden border border-emerald-500/30 bg-slate-900 shadow-lg">
                  {playingRecord.thumbnailUrl ? (
                    <img
                      src={playingRecord.thumbnailUrl}
                      alt={playingRecord.title}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <Music size={40} className="text-emerald-400" />
                    </div>
                  )}
                </div>
                <div className="text-center">
                  <div className="text-xs font-bold text-white">{playingRecord.qualityLabel}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    MP3 Audio · {formatFileSize(playingRecord.sizeBytes)}
                  </div>
                </div>
                <audio
                  src={playingObjectUrl}
                  controls
                  autoPlay
                  className="w-full"
                />
              </div>
            ) : (
              <div className="bg-black aspect-video flex items-center justify-center">
                <video
                  src={playingObjectUrl}
                  controls
                  autoPlay
                  playsInline
                  className="w-full h-full object-contain"
                />
              </div>
            )}

            <div className="p-3 bg-[#041A16] flex items-center justify-between border-t border-emerald-500/20">
              <span className="text-[10px] text-emerald-400 font-semibold">
                Playing offline from app
              </span>
              <button
                onClick={() => handleSaveAgain(playingRecord)}
                className="px-3 py-1.5 rounded-xl bg-[#00E6A5] text-[#020D0C] text-[11px] font-extrabold flex items-center gap-1 cursor-pointer"
              >
                <Download size={12} />
                <span>Save Again</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
