import type { PhotoPublic } from '@snapshare/api-client';
import { MAX_UPLOAD_BYTES, resolveSupportedPhotoMimeType } from '@snapshare/shared';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  FolderOpen,
  Pause,
  Play,
  RefreshCw,
  Square,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { uploadWebEventPhoto } from '@/lib/uploadPhoto';

export interface BrowserFileHandleLike {
  kind: 'file';
  name: string;
  getFile: () => Promise<File>;
}

export interface BrowserDirectoryHandleLike {
  kind: 'directory';
  name: string;
  values: () => AsyncIterable<BrowserFileHandleLike | BrowserDirectoryHandleLike>;
}

type WindowWithDirectoryPicker = Window & {
  showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<BrowserDirectoryHandleLike>;
};

interface QueuedFolderFile {
  signature: string;
  file: File;
  retries: number;
  lastError?: string;
}

export interface LiveFolderSyncState {
  watching: boolean;
  paused: boolean;
  folderName: string | null;
  syncedCount: number;
  queuedCount: number;
  failedCount: number;
}

interface LiveFolderSyncPanelProps {
  occasionId: string;
  autoIndex: boolean;
  existingFileNames: string[];
  onPhotoUploaded: (photo: PhotoPublic, sourceFile: File, mediaToken?: string | null) => void;
  onSyncBatchFinished: () => void;
  onSyncStateChange?: (state: LiveFolderSyncState) => void;
}

function makeFileSignature(file: File): string {
  return `${file.name}::${file.size}`;
}

async function collectFileEntries(
  dir: BrowserDirectoryHandleLike,
  depth = 0
): Promise<BrowserFileHandleLike[]> {
  const results: BrowserFileHandleLike[] = [];
  for await (const entry of dir.values()) {
    if (entry.name.startsWith('.')) continue;
    if (entry.kind === 'file') {
      results.push(entry);
    } else if (entry.kind === 'directory' && depth < 2) {
      try {
        const nested = await collectFileEntries(entry, depth + 1);
        results.push(...nested);
      } catch {
        // Skip unreadable subdirectory
      }
    }
  }
  return results;
}

export default function LiveFolderSyncPanel({
  occasionId,
  autoIndex,
  existingFileNames,
  onPhotoUploaded,
  onSyncBatchFinished,
  onSyncStateChange,
}: LiveFolderSyncPanelProps) {
  const supportsDirectoryPicker =
    typeof window !== 'undefined' &&
    typeof (window as WindowWithDirectoryPicker).showDirectoryPicker === 'function';

  const [dirHandle, setDirHandle] = useState<BrowserDirectoryHandleLike | null>(null);
  const [watching, setWatching] = useState(false);
  const [paused, setPaused] = useState(false);
  const [onlyNewAfterStart, setOnlyNewAfterStart] = useState(true);
  const [syncedCount, setSyncedCount] = useState(0);
  const [queuedCount, setQueuedCount] = useState(0);
  const [skippedRawCount, setSkippedRawCount] = useState(0);
  const [alreadyCatalogCount, setAlreadyCatalogCount] = useState(0);
  const [failedItems, setFailedItems] = useState<QueuedFolderFile[]>([]);
  const [lastSyncedName, setLastSyncedName] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const existingNameSet = useMemo(
    () => new Set(existingFileNames.map((n) => n.toLowerCase())),
    [existingFileNames]
  );

  const baselineSignaturesRef = useRef<Set<string>>(new Set());
  const processedSignaturesRef = useRef<Set<string>>(new Set());
  const queuedSignaturesRef = useRef<Set<string>>(new Set());
  const failedSignaturesRef = useRef<Set<string>>(new Set());
  const pendingSizesRef = useRef<Map<string, { size: number; firstSeenAt: number }>>(new Map());
  const uploadQueueRef = useRef<QueuedFolderFile[]>([]);
  const activeWorkersRef = useRef(0);
  const useMultipartFallbackRef = useRef(false);
  const onlyNewRef = useRef(onlyNewAfterStart);
  const autoIndexRef = useRef(autoIndex);
  const existingNamesRef = useRef(existingNameSet);
  const onSyncStateChangeRef = useRef(onSyncStateChange);
  onSyncStateChangeRef.current = onSyncStateChange;

  useEffect(() => {
    onSyncStateChangeRef.current?.({
      watching: watching && Boolean(dirHandle),
      paused,
      folderName: dirHandle?.name ?? null,
      syncedCount,
      queuedCount,
      failedCount: failedItems.length,
    });
  }, [watching, paused, dirHandle, syncedCount, queuedCount, failedItems.length]);

  useEffect(() => {
    onlyNewRef.current = onlyNewAfterStart;
  }, [onlyNewAfterStart]);

  useEffect(() => {
    autoIndexRef.current = autoIndex;
  }, [autoIndex]);

  useEffect(() => {
    existingNamesRef.current = existingNameSet;
  }, [existingNameSet]);

  const flushUploadQueue = useCallback(async () => {
    if (activeWorkersRef.current >= 2 || uploadQueueRef.current.length === 0) return;

    const runWorker = async () => {
      activeWorkersRef.current += 1;
      let uploadedAny = false;
      try {
        while (uploadQueueRef.current.length > 0) {
          const nextItem = uploadQueueRef.current.shift()!;
          queuedSignaturesRef.current.delete(nextItem.signature);
          setQueuedCount(uploadQueueRef.current.length);
          try {
            const res = await uploadWebEventPhoto({
              occasionId,
              file: nextItem.file,
              autoIndex: autoIndexRef.current,
              preferMultipart: useMultipartFallbackRef.current,
            });
            useMultipartFallbackRef.current = res.usedMultipartFallback;
            processedSignaturesRef.current.add(nextItem.signature);
            failedSignaturesRef.current.delete(nextItem.signature);
            onPhotoUploaded(res.photo, nextItem.file, res.mediaToken);
            uploadedAny = true;
            setSyncedCount((c) => c + 1);
            setLastSyncedName(nextItem.file.name);
            setErrorMsg(null);
            setStatusNote(null);
          } catch (err) {
            const msg = err instanceof Error ? err.message : `${nextItem.file.name}: upload failed`;
            if (nextItem.retries < 1) {
              // Transparent single auto-retry before surfacing in the manual Retry bar
              await new Promise((resolve) => setTimeout(resolve, 900));
              queuedSignaturesRef.current.add(nextItem.signature);
              uploadQueueRef.current.push({
                ...nextItem,
                retries: nextItem.retries + 1,
                lastError: msg,
              });
              setQueuedCount(uploadQueueRef.current.length);
            } else {
              failedSignaturesRef.current.add(nextItem.signature);
              setFailedItems((prev) => {
                if (prev.some((p) => p.signature === nextItem.signature)) return prev;
                return [...prev, { ...nextItem, retries: nextItem.retries + 1, lastError: msg }];
              });
              setErrorMsg(msg);
            }
          }
        }
      } finally {
        activeWorkersRef.current -= 1;
        setQueuedCount(uploadQueueRef.current.length);
        if (uploadedAny) {
          onSyncBatchFinished();
        }
      }
    };

    const workersNeeded = Math.min(2 - activeWorkersRef.current, uploadQueueRef.current.length);
    await Promise.all(Array.from({ length: workersNeeded }, () => runWorker()));
  }, [occasionId, onPhotoUploaded, onSyncBatchFinished]);

  const scanDirectory = useCallback(async () => {
    if (!dirHandle || paused) return;
    try {
      let skippedRaw = 0;
      let alreadyPresent = 0;
      const now = Date.now();
      const nextQueued: QueuedFolderFile[] = [];
      const entries = await collectFileEntries(dirHandle);

      for (const entry of entries) {
        const mime = resolveSupportedPhotoMimeType(entry.name);
        if (!mime) {
          skippedRaw += 1;
          continue;
        }

        let file: File;
        try {
          file = await entry.getFile();
        } catch {
          continue;
        }

        if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) continue;

        const signature = makeFileSignature(file);
        if (
          processedSignaturesRef.current.has(signature) ||
          queuedSignaturesRef.current.has(signature) ||
          failedSignaturesRef.current.has(signature)
        ) {
          continue;
        }

        const lowerName = file.name.toLowerCase();
        if (existingNamesRef.current.has(lowerName)) {
          alreadyPresent += 1;
          continue;
        }

        // Only compare against folder baseline snapshot — never reject copied/SD shots with older capture timestamps.
        if (onlyNewRef.current && baselineSignaturesRef.current.has(signature)) {
          continue;
        }

        // Wait for camera tether / Lightroom export write size to stabilize before reading bytes.
        const prevSnap = pendingSizesRef.current.get(signature);
        if (!prevSnap) {
          pendingSizesRef.current.set(signature, { size: file.size, firstSeenAt: now });
          if (now - (file.lastModified || now) < 1200) {
            continue;
          }
        } else if (prevSnap.size !== file.size) {
          pendingSizesRef.current.set(signature, { size: file.size, firstSeenAt: now });
          continue;
        }

        pendingSizesRef.current.delete(signature);
        queuedSignaturesRef.current.add(signature);
        nextQueued.push({ signature, file, retries: 0 });
      }

      setSkippedRawCount(skippedRaw);
      setAlreadyCatalogCount(alreadyPresent);
      if (nextQueued.length > 0) {
        uploadQueueRef.current.push(...nextQueued);
        setQueuedCount(uploadQueueRef.current.length);
        void flushUploadQueue();
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Lost access to the selected camera folder.'
      );
      setPaused(true);
    }
  }, [dirHandle, flushUploadQueue, paused]);

  useEffect(() => {
    if (!watching || paused || !dirHandle) return;
    void scanDirectory();
    const timer = window.setInterval(() => {
      void scanDirectory();
    }, 1500);
    return () => window.clearInterval(timer);
  }, [watching, paused, dirHandle, scanDirectory]);

  const handleConnectFolder = async () => {
    setErrorMsg(null);
    const picker = (window as WindowWithDirectoryPicker).showDirectoryPicker;
    if (typeof picker !== 'function') {
      setErrorMsg('Live folder sync requires Chrome or Edge desktop.');
      return;
    }

    try {
      const handle = await picker({ mode: 'read' });
      const baseline = new Set<string>();
      const initialEntries = await collectFileEntries(handle);
      for (const entry of initialEntries) {
        if (!resolveSupportedPhotoMimeType(entry.name)) continue;
        try {
          const f = await entry.getFile();
          baseline.add(makeFileSignature(f));
        } catch {
          // Ignore transient unreadable file during initial snapshot
        }
      }

      baselineSignaturesRef.current = baseline;
      processedSignaturesRef.current = new Set();
      queuedSignaturesRef.current = new Set();
      failedSignaturesRef.current = new Set();
      pendingSizesRef.current.clear();
      uploadQueueRef.current = [];

      setDirHandle(handle);
      setSyncedCount(0);
      setQueuedCount(0);
      setAlreadyCatalogCount(0);
      setFailedItems([]);
      setPaused(false);
      setWatching(true);
      setStatusNote(
        onlyNewAfterStart && baseline.size > 0
          ? `Watching "${handle.name}" — ignoring ${baseline.size} older file(s); any photo added or saved now will upload live.`
          : `Watching "${handle.name}" — scanning & uploading shots live.`
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setErrorMsg(err instanceof Error ? err.message : 'Could not open folder.');
    }
  };

  const handleRetryFailed = () => {
    if (failedItems.length === 0) return;
    const toRetry = [...failedItems];
    setFailedItems([]);
    setErrorMsg(null);
    for (const item of toRetry) {
      failedSignaturesRef.current.delete(item.signature);
      queuedSignaturesRef.current.add(item.signature);
    }
    uploadQueueRef.current.push(...toRetry.map((item) => ({ ...item, retries: 0 })));
    setQueuedCount(uploadQueueRef.current.length);
    void flushUploadQueue();
  };

  const handleStopWatching = () => {
    setWatching(false);
    setPaused(false);
    setDirHandle(null);
    uploadQueueRef.current = [];
    queuedSignaturesRef.current.clear();
    failedSignaturesRef.current.clear();
    setQueuedCount(0);
    setStatusNote(null);
  };

  if (!watching || !dirHandle) {
    return (
      <div className="surface-card px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-white/95">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-neutral-950 text-white flex items-center justify-center shrink-0">
            <Camera className="w-4 h-4 text-[#FF9B71]" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-display font-semibold text-neutral-900 flex flex-wrap items-center gap-2">
              <span>DSLR / Mirrorless Live Folder Sync</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-stone-100 text-neutral-600 border border-neutral-200">
                Zero install
              </span>
            </p>
            <p className="text-[11px] text-neutral-500">
              Point at your Lightroom Auto-Import, Canon EOS Utility, Sony Imaging Edge, or SD export
              folder so every shot uploads immediately.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <label className="inline-flex items-center gap-1.5 text-[11px] text-neutral-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={onlyNewAfterStart}
              onChange={(e) => setOnlyNewAfterStart(e.target.checked)}
              className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900"
            />
            New shots only
          </label>
          {supportsDirectoryPicker ? (
            <button
              type="button"
              onClick={() => void handleConnectFolder()}
              className="btn-primary text-xs py-1.5 px-3.5"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Watch camera folder
            </button>
          ) : (
            <span className="text-[11px] font-mono text-neutral-500 bg-stone-100 border border-neutral-200 px-2.5 py-1 rounded-lg">
              Use Chrome / Edge desktop for folder watch
            </span>
          )}
        </div>
        {errorMsg && (
          <p className="w-full text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {errorMsg}
          </p>
        )}
      </div>
    );
  }

  return (
    <div
      data-testid="live-folder-sync-active"
      className="rounded-2xl bg-neutral-950 text-white border border-neutral-800 shadow-lg p-4 sm:p-5 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-mono uppercase tracking-wider border ${
              paused
                ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                : 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                paused ? 'bg-amber-400' : 'bg-emerald-400 animate-pulse'
              }`}
            />
            {paused ? 'Paused' : 'Live sync'}
          </span>
          <div className="min-w-0">
            <p className="text-xs font-display font-semibold text-white truncate">
              Watching folder: <span className="font-mono text-[#FF9B71]">{dirHandle.name}</span>
            </p>
            <p className="text-[11px] text-neutral-400 tabular-nums">
              {syncedCount} uploaded · {queuedCount} queued
              {alreadyCatalogCount > 0 ? ` · ${alreadyCatalogCount} already in catalog` : ''}
              {skippedRawCount > 0 ? ` · ${skippedRawCount} RAW/sidecar kept local` : ''}
              {lastSyncedName ? ` · Latest: ${lastSyncedName}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {failedItems.length > 0 && (
            <button
              type="button"
              onClick={handleRetryFailed}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500 text-neutral-950 font-semibold text-xs hover:bg-amber-400 transition-colors"
            >
              <AlertCircle className="w-3.5 h-3.5" />
              Retry ({failedItems.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => void scanDirectory()}
            disabled={paused}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/10 border border-white/15 text-xs text-white hover:bg-white/15 disabled:opacity-40 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Scan now
          </button>
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/10 border border-white/15 text-xs text-white hover:bg-white/15 transition-colors"
          >
            {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            {paused ? 'Resume' : 'Pause'}
          </button>
          <button
            type="button"
            onClick={handleStopWatching}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-red-500/20 border border-red-400/30 text-xs text-red-200 hover:bg-red-500/30 transition-colors"
          >
            <Square className="w-3 h-3 fill-current" />
            Stop
          </button>
        </div>
      </div>

      {(statusNote || errorMsg) && (
        <div
          className={`flex items-center gap-2 text-[11px] rounded-lg px-3 py-2 border ${
            errorMsg
              ? 'bg-red-500/15 border-red-400/30 text-red-200'
              : 'bg-white/5 border-white/10 text-neutral-300'
          }`}
        >
          {errorMsg ? (
            <AlertCircle className="w-3.5 h-3.5 shrink-0 text-red-300" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
          )}
          <span>{errorMsg || statusNote}</span>
        </div>
      )}
    </div>
  );
}
