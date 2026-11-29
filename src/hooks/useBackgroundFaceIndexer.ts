'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  detectAllFacesInImage,
  fileToImageElement,
  loadFaceModels,
} from '@/lib/face-client';

export type IndexTaskStatus = 'queued' | 'indexing' | 'indexed' | 'failed';

export interface IndexTaskInput {
  photoId: string;
  fileName: string;
  file?: File;
  originalPath?: string;
}

export interface IndexStatusEntry {
  status: IndexTaskStatus;
  faceCount?: number;
  error?: string;
}

interface InternalTask extends IndexTaskInput {
  key: string;
}

function loadImageFromPath(originalPath: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = document.createElement('img');
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = `/api/photos/serve?path=${encodeURIComponent(
      originalPath
    )}&type=original`;
  });
}

/**
 * Runs face detection and /api/photos/[id]/faces persistence in an asynchronous
 * background queue so bulk uploads finish immediately without waiting on ML inference.
 */
export function useBackgroundFaceIndexer(
  onPhotoIndexed?: (photoId: string, faceCount: number) => void,
  onQueueDrained?: () => void
) {
  const queueRef = useRef<InternalTask[]>([]);
  const queuedIdsRef = useRef<Set<string>>(new Set());
  const runningRef = useRef(false);
  const cancelledRef = useRef(false);

  const onPhotoIndexedRef = useRef(onPhotoIndexed);
  const onQueueDrainedRef = useRef(onQueueDrained);
  onPhotoIndexedRef.current = onPhotoIndexed;
  onQueueDrainedRef.current = onQueueDrained;

  const [statusMap, setStatusMap] = useState<Record<string, IndexStatusEntry>>({});
  const [isRunning, setIsRunning] = useState(false);
  const [modelStage, setModelStage] = useState<string | null>(null);
  const [activeFileName, setActiveFileName] = useState<string | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const [completedCount, setCompletedCount] = useState(0);
  const [totalFacesFound, setTotalFacesFound] = useState(0);
  const [lastSummary, setLastSummary] = useState<string | null>(null);

  useEffect(() => {
    cancelledRef.current = false;
    return () => {
      cancelledRef.current = true;
    };
  }, []);

  const syncPendingCount = useCallback(() => {
    setPendingCount(queueRef.current.length);
  }, []);

  const processQueue = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    setIsRunning(true);
    setLastSummary(null);

    let batchFaces = 0;
    let batchProcessed = 0;

    try {
      setModelStage('Loading face detection models...');
      await loadFaceModels((msg) => {
        if (!cancelledRef.current) setModelStage(msg);
      });
      if (!cancelledRef.current) setModelStage(null);

      // Preload next image cleanly while GPU analyzes current image
      let prefetchedNext: Promise<HTMLImageElement | null> | null = null;
      let prefetchedForId: string | null = null;

      const decodeTask = async (task: InternalTask): Promise<HTMLImageElement | null> => {
        if (task.file) {
          return fileToImageElement(task.file).catch(() => null);
        }
        if (task.originalPath) {
          return loadImageFromPath(task.originalPath);
        }
        return null;
      };

      while (queueRef.current.length > 0 && !cancelledRef.current) {
        const task = queueRef.current.shift()!;
        syncPendingCount();
        setActiveFileName(task.fileName);
        setStatusMap((prev) => ({
          ...prev,
          [task.photoId]: { status: 'indexing' },
        }));

        // Overlap decoding the upcoming image with inference on the current photo
        const nextTask = queueRef.current[0];
        let imgPromise: Promise<HTMLImageElement | null>;
        if (prefetchedNext && prefetchedForId === task.photoId) {
          imgPromise = prefetchedNext;
        } else {
          imgPromise = decodeTask(task);
        }
        prefetchedNext = null;
        prefetchedForId = null;

        if (nextTask) {
          prefetchedForId = nextTask.photoId;
          prefetchedNext = decodeTask(nextTask);
        }

        try {
          const img = await imgPromise;
          if (!img || cancelledRef.current) {
            throw new Error('Could not decode image');
          }

          const faces = await detectAllFacesInImage(img);
          const res = await fetch(`/api/photos/${task.photoId}/faces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ faces }),
          });

          if (!res.ok) {
            throw new Error(`Indexing request failed (${res.status})`);
          }

          batchFaces += faces.length;
          batchProcessed++;

          if (!cancelledRef.current) {
            setCompletedCount((c) => c + 1);
            setTotalFacesFound((t) => t + faces.length);
            setStatusMap((prev) => ({
              ...prev,
              [task.photoId]: { status: 'indexed', faceCount: faces.length },
            }));
            onPhotoIndexedRef.current?.(task.photoId, faces.length);
          }
        } catch (err: any) {
          if (!cancelledRef.current) {
            setStatusMap((prev) => ({
              ...prev,
              [task.photoId]: {
                status: 'failed',
                error: err?.message || 'Indexing failed',
              },
            }));
          }
        } finally {
          queuedIdsRef.current.delete(task.photoId);
        }

        // Yield a short tick so UI remains responsive during large batches
        await new Promise((r) => setTimeout(r, 15));
      }

      if (!cancelledRef.current && batchProcessed > 0) {
        setLastSummary(
          `Indexed ${batchFaces} face(s) across ${batchProcessed} photo(s)`
        );
        onQueueDrainedRef.current?.();
      }
    } catch {
      if (!cancelledRef.current) {
        setLastSummary('Background face indexing failed');
      }
    } finally {
      runningRef.current = false;
      if (!cancelledRef.current) {
        setIsRunning(false);
        setActiveFileName(null);
        setModelStage(null);
        syncPendingCount();
      }
    }
  }, [syncPendingCount]);

  const enqueuePhotos = useCallback(
    (tasks: IndexTaskInput[]) => {
      let added = 0;
      for (const task of tasks) {
        if (!task.photoId || queuedIdsRef.current.has(task.photoId)) continue;
        queuedIdsRef.current.add(task.photoId);
        queueRef.current.push({ ...task, key: task.photoId });
        added++;
        setStatusMap((prev) => ({
          ...prev,
          [task.photoId]: { status: 'queued' },
        }));
      }
      if (added > 0) {
        syncPendingCount();
        void processQueue();
      }
    },
    [processQueue, syncPendingCount]
  );

  const resetSummary = useCallback(() => {
    setLastSummary(null);
    setCompletedCount(0);
    setTotalFacesFound(0);
  }, []);

  return {
    enqueuePhotos,
    resetSummary,
    statusMap,
    isRunning,
    modelStage,
    activeFileName,
    pendingCount,
    completedCount,
    totalFacesFound,
    lastSummary,
  };
}
