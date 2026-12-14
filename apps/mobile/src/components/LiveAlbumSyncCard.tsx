import AsyncStorage from '@react-native-async-storage/async-storage';
import type { PhotoPublic } from '@snapshare/api-client';
import { resolveSupportedPhotoMimeType } from '@snapshare/shared';
import * as MediaLibrary from 'expo-media-library/legacy';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  FolderSync,
  Pause,
  Play,
  RefreshCw,
  Square,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { type MobilePhotoAssetInput, uploadMobilePhotos } from '@/lib/uploadPhoto';
import { colors, monoFont, ui } from '@/theme';

interface QueuedMobileAsset {
  assetId: string;
  input: MobilePhotoAssetInput;
}

export interface LiveAlbumSyncState {
  active: boolean;
  paused: boolean;
  syncedCount: number;
  queuedCount: number;
}

interface LiveAlbumSyncCardProps {
  occasionId: string;
  existingFileNames: string[];
  onPhotosSynced: (photo?: PhotoPublic, mediaToken?: string | null) => void;
  onSyncStateChange?: (state: LiveAlbumSyncState) => void;
}

const SYNCED_IDS_KEY_PREFIX = '@snapshare/live_album_synced_';

export default function LiveAlbumSyncCard({
  occasionId,
  existingFileNames,
  onPhotosSynced,
  onSyncStateChange,
}: LiveAlbumSyncCardProps) {
  const [albums, setAlbums] = useState<MediaLibrary.Album[]>([]);
  const [selectedAlbumId, setSelectedAlbumId] = useState<string>('ALL');
  const [onlyNewAfterStart, setOnlyNewAfterStart] = useState(true);
  const [active, setActive] = useState(false);
  const [paused, setPaused] = useState(false);
  const [syncedCount, setSyncedCount] = useState(0);
  const [queuedCount, setQueuedCount] = useState(0);
  const [skippedRawCount, setSkippedRawCount] = useState(0);
  const [failedItems, setFailedItems] = useState<QueuedMobileAsset[]>([]);
  const [lastSyncedName, setLastSyncedName] = useState<string | null>(null);
  const [loadingAlbums, setLoadingAlbums] = useState(false);

  const startedAtRef = useRef<number>(0);
  const syncedIdsRef = useRef<Set<string>>(new Set());
  const queuedIdsRef = useRef<Set<string>>(new Set());
  const uploadQueueRef = useRef<QueuedMobileAsset[]>([]);
  const uploadingRef = useRef(false);
  const selectedAlbumRef = useRef(selectedAlbumId);
  const onlyNewRef = useRef(onlyNewAfterStart);
  const onSyncStateChangeRef = useRef(onSyncStateChange);
  onSyncStateChangeRef.current = onSyncStateChange;

  useEffect(() => {
    onSyncStateChangeRef.current?.({
      active,
      paused,
      syncedCount,
      queuedCount,
    });
  }, [active, paused, syncedCount, queuedCount]);

  const existingNameSet = useMemo(
    () => new Set(existingFileNames.map((n) => n.toLowerCase())),
    [existingFileNames]
  );
  const existingNamesRef = useRef(existingNameSet);

  useEffect(() => {
    selectedAlbumRef.current = selectedAlbumId;
  }, [selectedAlbumId]);

  useEffect(() => {
    onlyNewRef.current = onlyNewAfterStart;
  }, [onlyNewAfterStart]);

  useEffect(() => {
    existingNamesRef.current = existingNameSet;
  }, [existingNameSet]);

  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(`${SYNCED_IDS_KEY_PREFIX}${occasionId}`)
      .then((raw) => {
        if (!mounted || !raw) return;
        try {
          const ids = JSON.parse(raw) as string[];
          if (Array.isArray(ids)) {
            syncedIdsRef.current = new Set(ids);
          }
        } catch {
          // Ignore malformed persisted list
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [occasionId]);

  const persistSyncedIds = useCallback(() => {
    const recent = Array.from(syncedIdsRef.current).slice(-500);
    void AsyncStorage.setItem(`${SYNCED_IDS_KEY_PREFIX}${occasionId}`, JSON.stringify(recent)).catch(
      () => {}
    );
  }, [occasionId]);

  const loadAlbums = async () => {
    if (Platform.OS === 'web') return;
    setLoadingAlbums(true);
    try {
      const perm = await MediaLibrary.requestPermissionsAsync(false);
      if (!perm.granted) {
        Alert.alert(
          'Photos access required',
          'Allow full Photos access so SnapShare can detect newly transferred DSLR/camera shots.'
        );
        return;
      }
      const list = await MediaLibrary.getAlbumsAsync({ includeSmartAlbums: true });
      const nonEmpty = list.filter((a) => a.assetCount > 0);
      nonEmpty.sort((a, b) => b.assetCount - a.assetCount);
      setAlbums(nonEmpty);
    } catch (err) {
      Alert.alert(
        'Could not load albums',
        err instanceof Error ? err.message : 'Unable to read device albums'
      );
    } finally {
      setLoadingAlbums(false);
    }
  };

  const flushQueue = useCallback(async () => {
    if (uploadingRef.current || uploadQueueRef.current.length === 0) return;
    uploadingRef.current = true;
    let uploadedAny = false;

    try {
      while (uploadQueueRef.current.length > 0) {
        const nextItem = uploadQueueRef.current.shift()!;
        setQueuedCount(uploadQueueRef.current.length);
        try {
          const res = await uploadMobilePhotos({
            occasionId,
            assets: [nextItem.input],
            autoIndex: true,
          });
          if (res.uploaded.length > 0) {
            syncedIdsRef.current.add(nextItem.assetId);
            persistSyncedIds();
            uploadedAny = true;
            setSyncedCount((c) => c + 1);
            setLastSyncedName(nextItem.input.fileName);
            onPhotosSynced(res.uploaded[0], res.mediaToken);
          }
        } catch {
          setFailedItems((prev) => {
            if (prev.some((f) => f.assetId === nextItem.assetId)) return prev;
            return [...prev, nextItem];
          });
        } finally {
          queuedIdsRef.current.delete(nextItem.assetId);
        }
      }
    } finally {
      uploadingRef.current = false;
      setQueuedCount(uploadQueueRef.current.length);
      if (uploadedAny) {
        onPhotosSynced();
      }
    }
  }, [occasionId, onPhotosSynced, persistSyncedIds]);

  const scanAlbumAssets = useCallback(async () => {
    if (paused || Platform.OS === 'web') return;
    try {
      const targetAlbumId = selectedAlbumRef.current;
      const queryOpts: MediaLibrary.AssetsOptions = {
        first: 30,
        mediaType: [MediaLibrary.MediaType.photo],
        sortBy: [[MediaLibrary.SortBy.creationTime, false]],
        ...(targetAlbumId !== 'ALL' ? { album: targetAlbumId } : {}),
        ...(onlyNewRef.current && startedAtRef.current > 0
          ? { createdAfter: Math.max(0, startedAtRef.current - 3000) }
          : {}),
      };

      const page = await MediaLibrary.getAssetsAsync(queryOpts);
      let rawSkipped = 0;
      const newlyQueued: QueuedMobileAsset[] = [];

      for (const asset of page.assets) {
        if (syncedIdsRef.current.has(asset.id) || queuedIdsRef.current.has(asset.id)) continue;

        const fileName = asset.filename || `shot_${asset.id.slice(-8)}.jpg`;
        if (existingNamesRef.current.has(fileName.toLowerCase())) {
          syncedIdsRef.current.add(asset.id);
          continue;
        }

        const mimeType = resolveSupportedPhotoMimeType(fileName);
        if (!mimeType) {
          rawSkipped += 1;
          continue;
        }

        if (
          onlyNewRef.current &&
          startedAtRef.current > 0 &&
          asset.creationTime > 0 &&
          asset.creationTime + 3000 < startedAtRef.current
        ) {
          continue;
        }

        const info = await MediaLibrary.getAssetInfoAsync(asset);
        const resolvedUri = info.localUri || asset.uri;
        if (!resolvedUri) continue;

        queuedIdsRef.current.add(asset.id);
        newlyQueued.push({
          assetId: asset.id,
          input: {
            uri: resolvedUri,
            fileName,
            mimeType,
          },
        });
      }

      if (rawSkipped > 0) {
        setSkippedRawCount((prev) => Math.max(prev, rawSkipped));
      }
      if (newlyQueued.length > 0) {
        // Upload chronologically so live feed advances naturally
        newlyQueued.reverse();
        uploadQueueRef.current.push(...newlyQueued);
        setQueuedCount(uploadQueueRef.current.length);
        void flushQueue();
      }
    } catch {
      // Ignore transient photo library busy errors on poll
    }
  }, [flushQueue, paused]);

  useEffect(() => {
    if (!active || paused || Platform.OS === 'web') return;
    void scanAlbumAssets();
    const sub = MediaLibrary.addListener(() => {
      void scanAlbumAssets();
    });
    const timer = setInterval(() => {
      void scanAlbumAssets();
    }, 4000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [active, paused, scanAlbumAssets]);

  const handleStartSync = async () => {
    if (Platform.OS === 'web') {
      Alert.alert(
        'Mobile Device Feature',
        'Live album sync watches iOS/Android photo libraries. On desktop browsers, use Hot Folder Sync in the web dashboard.'
      );
      return;
    }
    const perm = await MediaLibrary.requestPermissionsAsync(false);
    if (!perm.granted) {
      Alert.alert(
        'Photos access required',
        'Allow photo library access so SnapShare can upload camera imports automatically.'
      );
      return;
    }
    if (albums.length === 0) {
      await loadAlbums();
    }
    startedAtRef.current = Date.now();
    setPaused(false);
    setActive(true);
  };

  const handleRetryFailed = () => {
    if (failedItems.length === 0) return;
    const retryList = [...failedItems];
    setFailedItems([]);
    for (const item of retryList) {
      queuedIdsRef.current.add(item.assetId);
    }
    uploadQueueRef.current.push(...retryList);
    setQueuedCount(uploadQueueRef.current.length);
    void flushQueue();
  };

  const handleStopSync = () => {
    setActive(false);
    setPaused(false);
    uploadQueueRef.current = [];
    queuedIdsRef.current.clear();
    setQueuedCount(0);
  };

  const selectedAlbumName =
    selectedAlbumId === 'ALL'
      ? 'All Camera Roll'
      : albums.find((a) => a.id === selectedAlbumId)?.title || 'Selected Album';

  if (!active) {
    return (
      <View style={[ui.card, styles.card]}>
        <View style={styles.topRow}>
          <View style={styles.iconBox}>
            <Camera size={16} color="#FF9B71" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>DSLR / Camera Roll Live Sync</Text>
            <Text style={styles.sub}>
              Pair Canon Camera Connect, Sony Creators&apos; App, or a USB-C SD reader to upload new
              shots straight into Face AI as you shoot.
            </Text>
          </View>
        </View>

        <View style={styles.optionRow}>
          <Pressable
            onPress={() => setOnlyNewAfterStart((v) => !v)}
            style={[styles.filterPill, onlyNewAfterStart && styles.filterPillActive]}
          >
            <Text style={[styles.filterPillTxt, onlyNewAfterStart && { color: '#fff' }]}>
              {onlyNewAfterStart ? 'New shots after Start' : 'Include recent shots'}
            </Text>
          </Pressable>

          <Pressable
            disabled={loadingAlbums}
            onPress={() => void loadAlbums()}
            style={styles.filterPill}
          >
            <FolderSync size={12} color={colors.ink} />
            <Text style={styles.filterPillTxt}>
              {loadingAlbums ? 'Loading...' : albums.length > 0 ? 'Refresh albums' : 'Pick album'}
            </Text>
          </Pressable>
        </View>

        {albums.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.albumStrip}
          >
            <Pressable
              onPress={() => setSelectedAlbumId('ALL')}
              style={[styles.albumChip, selectedAlbumId === 'ALL' && styles.albumChipActive]}
            >
              <Text style={[styles.albumTxt, selectedAlbumId === 'ALL' && { color: '#fff' }]}>
                All Camera Roll
              </Text>
            </Pressable>
            {albums.map((alb) => {
              const sel = selectedAlbumId === alb.id;
              return (
                <Pressable
                  key={alb.id}
                  onPress={() => setSelectedAlbumId(alb.id)}
                  style={[styles.albumChip, sel && styles.albumChipActive]}
                >
                  <Text style={[styles.albumTxt, sel && { color: '#fff' }]}>
                    {alb.title} ({alb.assetCount})
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}

        <Pressable onPress={() => void handleStartSync()} style={ui.btnPrimary}>
          <Play size={14} color="#ffffff" />
          <Text style={ui.btnPrimaryText}>Start Live Sync ({selectedAlbumName})</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.obsidianCard}>
      <View style={styles.obsidianHead}>
        <View style={[styles.statusBadge, paused ? styles.statusPaused : styles.statusLive]}>
          <View
            style={[
              styles.dot,
              { backgroundColor: paused ? '#fbbf24' : '#34d399' },
            ]}
          />
          <Text style={[styles.statusTxt, { color: paused ? '#fde68a' : '#a7f3d0' }]}>
            {paused ? 'PAUSED' : 'LIVE SYNC'}
          </Text>
        </View>
        <Text style={styles.albumTarget} numberOfLines={1}>
          {selectedAlbumName}
        </Text>
      </View>

      <Text style={styles.statsLine}>
        {syncedCount} uploaded · {queuedCount} queued
        {skippedRawCount > 0 ? ` · ${skippedRawCount} non-JPEG skipped` : ''}
      </Text>
      {lastSyncedName ? (
        <View style={styles.latestRow}>
          <CheckCircle2 size={12} color="#34d399" />
          <Text style={styles.latestTxt} numberOfLines={1}>
            Latest: {lastSyncedName}
          </Text>
        </View>
      ) : null}

      <View style={styles.obsidianActions}>
        {failedItems.length > 0 && (
          <Pressable onPress={handleRetryFailed} style={styles.retryBtn}>
            <AlertCircle size={13} color="#171717" />
            <Text style={styles.retryTxt}>Retry ({failedItems.length})</Text>
          </Pressable>
        )}
        <Pressable
          disabled={paused}
          onPress={() => void scanAlbumAssets()}
          style={[styles.darkBtn, paused && { opacity: 0.45 }]}
        >
          <RefreshCw size={13} color="#ffffff" />
          <Text style={styles.darkBtnTxt}>Scan</Text>
        </Pressable>
        <Pressable onPress={() => setPaused((p) => !p)} style={styles.darkBtn}>
          {paused ? <Play size={13} color="#ffffff" /> : <Pause size={13} color="#ffffff" />}
          <Text style={styles.darkBtnTxt}>{paused ? 'Resume' : 'Pause'}</Text>
        </Pressable>
        <Pressable onPress={handleStopSync} style={styles.stopBtn}>
          <Square size={12} color="#fecaca" fill="#fecaca" />
          <Text style={styles.stopTxt}>Stop</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 14,
    gap: 11,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#0a0a0a',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  sub: {
    fontSize: 11,
    color: colors.muted,
    lineHeight: 16,
    marginTop: 2,
  },
  optionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  filterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.stone50,
  },
  filterPillActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  filterPillTxt: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkSoft,
  },
  albumStrip: {
    gap: 6,
  },
  albumChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  albumChipActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  albumTxt: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkSoft,
  },
  obsidianCard: {
    backgroundColor: '#0a0a0a',
    borderRadius: 14,
    padding: 14,
    gap: 9,
    borderWidth: 1,
    borderColor: '#262626',
  },
  obsidianHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusLive: {
    backgroundColor: 'rgba(16,185,129,0.18)',
    borderColor: 'rgba(52,211,153,0.4)',
  },
  statusPaused: {
    backgroundColor: 'rgba(245,158,11,0.18)',
    borderColor: 'rgba(251,191,36,0.4)',
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusTxt: {
    fontSize: 10,
    fontFamily: monoFont,
    fontWeight: '700',
  },
  albumTarget: {
    color: '#FF9B71',
    fontSize: 11,
    fontFamily: monoFont,
    flex: 1,
    textAlign: 'right',
  },
  statsLine: {
    color: '#d4d4d4',
    fontSize: 12,
    fontFamily: monoFont,
  },
  latestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  latestTxt: {
    color: '#a3a3a3',
    fontSize: 11,
    fontFamily: monoFont,
    flex: 1,
  },
  obsidianActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  darkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  darkBtnTxt: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '600',
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#f59e0b',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  retryTxt: {
    color: '#171717',
    fontSize: 11,
    fontWeight: '700',
  },
  stopBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(239,68,68,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(248,113,113,0.35)',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  stopTxt: {
    color: '#fecaca',
    fontSize: 11,
    fontWeight: '600',
  },
});
