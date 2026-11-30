import type { ServerIndexStatusResponse } from '@snapshare/api-client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

interface SseProgressPayload extends ServerIndexStatusResponse {
  type: 'snapshot' | 'progress' | 'completed';
}

/**
 * Tracks real-time server-side InsightFace indexing progress via SSE + initial status fetch.
 */
export function useServerIndexProgress(
  occasionId: string,
  mediaToken: string | null | undefined,
  onCompletedOrProgressed?: () => void
) {
  const [snapshot, setSnapshot] = useState<ServerIndexStatusResponse | null>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!occasionId) return;
    let active = true;

    void api.faces
      .getIndexStatus(occasionId)
      .then((res) => {
        if (active) setSnapshot(res);
      })
      .catch(() => {});

    if (!mediaToken || typeof EventSource === 'undefined') {
      return () => {
        active = false;
      };
    }

    const url = api.faces.getIndexStreamUrl(occasionId, mediaToken);
    const source = new EventSource(url);

    source.onopen = () => {
      if (active) setConnected(true);
    };

    source.onmessage = (event) => {
      if (!active) return;
      try {
        const parsed = JSON.parse(event.data) as SseProgressPayload;
        setSnapshot(parsed);
        if (parsed.type === 'progress' || parsed.type === 'completed') {
          onCompletedOrProgressed?.();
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
  }, [mediaToken, occasionId, onCompletedOrProgressed]);

  const isRunning =
    snapshot !== null && (snapshot.queuedJobs > 0 || snapshot.runningJobs > 0);

  return {
    snapshot,
    setSnapshot,
    isRunning,
    connected,
  };
}
