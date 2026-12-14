import type { ServerIndexStatusResponse } from '@snapshare/api-client';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';

interface SseProgressPayload extends ServerIndexStatusResponse {
  type: 'snapshot' | 'progress' | 'completed';
}

/**
 * Tracks real-time server-side InsightFace indexing progress via SSE with automatic polling fallback
 * whenever background jobs remain queued/running so UI progress never freezes if SSE drops.
 */
export function useServerIndexProgress(
  occasionId: string,
  mediaToken: string | null | undefined,
  onCompletedOrProgressed?: () => void
) {
  const [snapshot, setSnapshot] = useState<ServerIndexStatusResponse | null>(null);
  const [connected, setConnected] = useState(false);

  const mediaTokenRef = useRef(mediaToken);
  const callbackRef = useRef(onCompletedOrProgressed);
  const lastIndexedCountRef = useRef<number | null>(null);

  mediaTokenRef.current = mediaToken;
  callbackRef.current = onCompletedOrProgressed;

  const hasMediaToken = Boolean(mediaToken);
  const isRunning =
    snapshot !== null && (snapshot.queuedJobs > 0 || snapshot.runningJobs > 0);

  useEffect(() => {
    if (!occasionId) return;
    let active = true;
    lastIndexedCountRef.current = null;

    void api.faces
      .getIndexStatus(occasionId)
      .then((res) => {
        if (active) {
          lastIndexedCountRef.current = res.indexedPhotos;
          setSnapshot(res);
        }
      })
      .catch(() => {});

    const tokenForStream = mediaTokenRef.current;
    if (!tokenForStream || typeof EventSource === 'undefined') {
      return () => {
        active = false;
      };
    }

    const url = api.faces.getIndexStreamUrl(occasionId, tokenForStream);
    const source = new EventSource(url);

    source.onopen = () => {
      if (active) setConnected(true);
    };

    source.onmessage = (event) => {
      if (!active) return;
      try {
        const parsed = JSON.parse(event.data) as SseProgressPayload;
        const prevIndexed = lastIndexedCountRef.current;
        lastIndexedCountRef.current = parsed.indexedPhotos;
        setSnapshot(parsed);

        const indexedAdvanced =
          prevIndexed !== null && parsed.indexedPhotos > prevIndexed;
        if (parsed.type === 'completed' || indexedAdvanced) {
          callbackRef.current?.();
        }
      } catch {
        // Ignore heartbeat/malformed frames
      }
    };

    source.onerror = () => {
      if (active) setConnected(false);
    };

    return () => {
      active = false;
      setConnected(false);
      source.close();
    };
  }, [hasMediaToken, occasionId]);

  useEffect(() => {
    if (!occasionId || !isRunning) return;
    let cancelled = false;

    const timer = window.setInterval(() => {
      void api.faces
        .getIndexStatus(occasionId)
        .then((res) => {
          if (cancelled) return;
          const prevIndexed = lastIndexedCountRef.current;
          const finished = res.queuedJobs === 0 && res.runningJobs === 0;
          lastIndexedCountRef.current = res.indexedPhotos;
          setSnapshot(res);
          if (finished || (prevIndexed !== null && res.indexedPhotos > prevIndexed)) {
            callbackRef.current?.();
          }
        })
        .catch(() => {});
    }, connected ? 5000 : 2500);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [occasionId, isRunning, connected]);

  return {
    snapshot,
    setSnapshot,
    isRunning,
    connected,
  };
}
