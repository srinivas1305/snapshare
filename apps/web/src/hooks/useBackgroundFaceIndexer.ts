import { useCallback, useEffect, useRef, useState } from 'react';
import { api, resolveMediaUrl } from '@/lib/api';
import { detectAllFacesInImage, fileToImageElement, loadFaceModels } from '@/lib/face-client';

export type IndexTaskStatus = 'queued' | 'indexing' | 'indexed' | 'failed';

export interface IndexTaskInput {
  photoId: string;
  fileName: string;
  file?: File;
  serveUrl?: string;
  mediaToken?: string | null;
}

export interface IndexStatusEntry {
  status: IndexTaskStatus;
  faceCount?: number;
  error?: string;
}

function loadImageFromServeUrl(serveUrl: string, token?: string | null): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = resolveMediaUrl(serveUrl, token);
  });
}

/**
 * Non-blocking parallel background face indexing queue calling Python /api/v1/photos/{id}/faces.
 */
export function useBackgroundFaceIndexer(
  onPhotoIndexed?: (photoId: string, faceCount: number) => void,
  onQueueDrained?: () => void
) {
  const queueRef = useRef<IndexTaskInput[]>([]);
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

      let prefetchedNext: Promise<HTMLImageElement | null> | null = null;
      let prefetchedForId: string | null = null;

      const decodeTask = async (task: IndexTaskInput): Promise<HTMLImageElement | null> => {
        if (task.file) {
          return fileToImageElement(task.file).catch(() => null);
        }
        if (task.serveUrl) {
          return loadImageFromServeUrl(task.serveUrl, task.mediaToken);
        }
        return null;
      };

      while (queueRef.current.length > 0 && !cancelledRef.current) {
        const task = queueRef.current.shift()!;
        setPendingCount(queueRef.current.length);
        setActiveFileName(task.fileName);
        setStatusMap((prev) => ({ ...prev, [task.photoId]: { status: 'indexing' } }));

        const nextTask = queueRef.current[0];
        const imgPromise =
          prefetchedNext && prefetchedForId === task.photoId ? prefetchedNext : decodeTask(task);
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

          const detected = await detectAllFacesInImage(img);
          await api.faces.saveForPhoto(
            task.photoId,
            detected.map((d) => ({
              descriptor: d.descriptor,
              x: d.box.x,
              y: d.box.y,
              width: d.box.width,
              height: d.box.height,
            }))
          );

          const faceCount = detected.length;
          batchFaces += faceCount;
          batchProcessed += 1;

          if (!cancelledRef.current) {
            setCompletedCount((c) => c + 1);
            setTotalFacesFound((f) => f + faceCount);
            setStatusMap((prev) => ({
              ...prev,
              [task.photoId]: { status: 'indexed', faceCount },
            }));
            onPhotoIndexedRef.current?.(task.photoId, faceCount);
          }
        } catch (err) {
          if (!cancelledRef.current) {
            setStatusMap((prev) => ({
              ...prev,
              [task.photoId]: {
                status: 'failed',
                error: err instanceof Error ? err.message : 'Indexing failed',
              },
            }));
          }
        } finally {
          queuedIdsRef.current.delete(task.photoId);
        }
      }

      if (!cancelledRef.current && batchProcessed > 0) {
        setLastSummary(
          `Indexed ${batchProcessed} photo${batchProcessed === 1 ? '' : 's'} — ${batchFaces} face${
            batchFaces === 1 ? '' : 's'
          } found`
        );
        onQueueDrainedRef.current?.();
      }
    } catch (err) {
      if (!cancelledRef.current) {
        setLastSummary(err instanceof Error ? err.message : 'Face engine failed to load');
      }
    } finally {
      runningRef.current = false;
      if (!cancelledRef.current) {
        setIsRunning(false);
        setActiveFileName(null);
        setModelStage(null);
        setPendingCount(queueRef.current.length);
      }
    }
  }, []);

  const enqueuePhotos = useCallback(
    (tasks: IndexTaskInput[]) => {
      const additions: IndexTaskInput[] = [];
      for (const task of tasks) {
        if (!task.photoId || queuedIdsRef.current.has(task.photoId)) continue;
        queuedIdsRef.current.add(task.photoId);
        additions.push(task);
      }
      if (additions.length === 0) return;

      queueRef.current.push(...additions);
      setPendingCount(queueRef.current.length);
      setStatusMap((prev) => {
        const next = { ...prev };
        for (const item of additions) {
          next[item.photoId] = { status: 'queued' };
        }
        return next;
      });
      void processQueue();
    },
    [processQueue]
  );

  const clearStatuses = useCallback((photoIds?: string[]) => {
    setCompletedCount(0);
    setTotalFacesFound(0);
    setLastSummary(null);
    if (!photoIds) {
      setStatusMap({});
      return;
    }
    setStatusMap((prev) => {
      const next = { ...prev };
      for (const id of photoIds) delete next[id];
      return next;
    });
  }, []);

  return {
    enqueuePhotos,
    clearStatuses,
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
