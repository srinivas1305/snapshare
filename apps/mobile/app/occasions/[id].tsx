import type {
  OccasionPhotoListResponse,
  OccasionSummary,
  PhotoPublic,
  PhotoReactionSummary,
} from '@snapshare/api-client';
import {
  combineDateAndTimeToIso,
  formatBytes,
  formatChatTime,
  formatEventDate,
  toDateInputValue,
  toTimeInputValue,
} from '@snapshare/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  BarChart3,
  Bell,
  Camera,
  Check,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FolderHeart,
  Image as ImageIcon,
  Lock,
  MessageSquare,
  Palette,
  RefreshCw,
  ScanFace,
  Send,
  Share2,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import BrandMark from '@/components/BrandMark';
import DurationPicker from '@/components/DurationPicker';
import CameraFtpCard from '@/components/CameraFtpCard';
import { FaceReticleOverlay, projectFaceBoxForCover } from '@/components/FaceReticleOverlay';
import LiveAlbumSyncCard, { type LiveAlbumSyncState } from '@/components/LiveAlbumSyncCard';
import LocationAutocompleteField, { type MobileVenueValue } from '@/components/LocationAutocompleteField';
import OccasionRsvpCard from '@/components/OccasionRsvpCard';
import PeopleFilterStrip, { type MobilePeopleFilterMode } from '@/components/PeopleFilterStrip';
import PhotoLightboxModal from '@/components/PhotoLightboxModal';
import PhotoReactionsBar from '@/components/PhotoReactionsBar';
import VenueLocationCard from '@/components/VenueLocationCard';
import { api, resolveMediaUrl, resolveWebBaseUrl } from '@/lib/api';
import { uploadMobilePhotos } from '@/lib/uploadPhoto';
import { colors, monoFont, ui } from '@/theme';

type StudioTab = 'catalog' | 'albums' | 'group' | 'branding' | 'team' | 'analytics';
const ACCENT_PRESETS = ['#18181b', '#c2410c', '#0f766e', '#1d4ed8', '#6d28d9', '#be185d'];

export default function OccasionDetailScreen() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const occasionId = String(id);
  const router = useRouter();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<StudioTab>('catalog');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState('');
  const [selectedPersonId, setSelectedPersonId] = useState<string | null>(null);
  const [peopleFilterMode, setPeopleFilterMode] = useState<MobilePeopleFilterMode>('highlight');
  const [showFaceBoxes, setShowFaceBoxes] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [lightbox, setLightbox] = useState<PhotoPublic | null>(null);
  const [reactionOverrides, setReactionOverrides] = useState<Record<string, PhotoReactionSummary>>({});
  const [reactingId, setReactingId] = useState<string | null>(null);

  const [renameAlbumId, setRenameAlbumId] = useState<string | null>(null);
  const [renameAlbumText, setRenameAlbumText] = useState('');

  const [inviteEmail, setInviteEmail] = useState('');
  const [announceText, setAnnounceText] = useState('');
  const [chatText, setChatText] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [liveSyncState, setLiveSyncState] = useState<LiveAlbumSyncState>({
    active: false,
    paused: false,
    syncedCount: 0,
    queuedCount: 0,
  });
  const [cameraFtpEnabled, setCameraFtpEnabled] = useState(false);

  // Settings / Branding edit state
  const [editName, setEditName] = useState('');
  const [editDate, setEditDate] = useState(toDateInputValue());
  const [editTime, setEditTime] = useState(toTimeInputValue());
  const [editDuration, setEditDuration] = useState<number | null>(7);
  const [editVenue, setEditVenue] = useState<MobileVenueValue>({
    venueName: '',
    venueAddress: '',
    venueLat: null,
    venueLng: null,
    venuePlaceId: null,
  });
  const [editAccent, setEditAccent] = useState('#18181b');
  const [editBrand, setEditBrand] = useState('');
  const [editBio, setEditBio] = useState('');

  const occasionQuery = useQuery({
    queryKey: ['occasion', occasionId],
    queryFn: () => api.occasions.get(occasionId),
    enabled: Boolean(occasionId),
  });

  const photosQuery = useQuery({
    queryKey: ['occasion-photos', occasionId],
    queryFn: () => api.photos.list(occasionId, { limit: 500 }),
    enabled: Boolean(occasionId),
  });

  const indexStatusQuery = useQuery({
    queryKey: ['index-status', occasionId],
    queryFn: () => api.faces.getIndexStatus(occasionId),
    enabled: Boolean(occasionId),
    refetchInterval: (q) => {
      const d = q.state.data;
      if (d && (d.queuedJobs > 0 || d.runningJobs > 0)) return 2500;
      return false;
    },
  });

  const qrQuery = useQuery({
    queryKey: ['occasion-qr', occasionId],
    queryFn: () => api.occasions.qr(occasionId, resolveWebBaseUrl()),
    enabled: Boolean(occasionId),
  });

  const albumsQuery = useQuery({
    queryKey: ['occasion-albums', occasionId],
    queryFn: () => api.albums.list(occasionId),
    enabled: Boolean(occasionId),
  });

  const groupManageQuery = useQuery({
    queryKey: ['occasion-group', occasionId],
    queryFn: () => api.groups.manage(occasionId, { baseUrl: resolveWebBaseUrl() }),
    enabled: Boolean(occasionId) && tab === 'group',
  });

  const rsvpsQuery = useQuery({
    queryKey: ['occasion-rsvps', occasionId],
    queryFn: () => api.occasions.getRsvps(occasionId),
    enabled: Boolean(occasionId) && Boolean(occasionQuery.data?.circleId) && tab === 'group',
  });

  const chatQuery = useQuery({
    queryKey: ['group-chat', occasionId],
    queryFn: () => api.groups.listMessages(occasionId, { limit: 60 }),
    enabled: Boolean(occasionId) && tab === 'group' && !occasionQuery.data?.circleId,
    refetchInterval: tab === 'group' && !occasionQuery.data?.circleId ? 4500 : false,
  });

  const teamQuery = useQuery({
    queryKey: ['occasion-team', occasionId],
    queryFn: () => api.occasions.listCollaborators(occasionId),
    enabled: Boolean(occasionId) && tab === 'team',
  });

  const analyticsQuery = useQuery({
    queryKey: ['occasion-analytics', occasionId],
    queryFn: () => api.analytics.get(occasionId),
    enabled: Boolean(occasionId) && tab === 'analytics',
  });

  const occasion = occasionQuery.data;
  useEffect(() => {
    if (!occasion) return;
    setEditName(occasion.name);
    const dt = new Date(occasion.date);
    if (!Number.isNaN(dt.getTime())) {
      setEditDate(toDateInputValue(dt));
      setEditTime(toTimeInputValue(dt));
    }
    setEditDuration(occasion.durationDays ?? null);
    setEditVenue({
      venueName: occasion.venueName ?? '',
      venueAddress: occasion.venueAddress ?? '',
      venueLat: occasion.venueLat ?? null,
      venueLng: occasion.venueLng ?? null,
      venuePlaceId: occasion.venuePlaceId ?? null,
    });
    setEditAccent(occasion.accentColor || '#18181b');
    setEditBrand(occasion.brandName ?? '');
    setEditBio(occasion.photographerBio ?? '');
  }, [occasion]);

  const indexSnapshot = indexStatusQuery.data;
  useEffect(() => {
    if (indexSnapshot && indexSnapshot.queuedJobs === 0 && indexSnapshot.runningJobs === 0) {
      void queryClient.invalidateQueries({ queryKey: ['occasion-photos', occasionId] });
      void queryClient.invalidateQueries({ queryKey: ['occasion', occasionId] });
    }
  }, [indexSnapshot?.completedJobs, indexSnapshot?.queuedJobs, indexSnapshot?.runningJobs, occasionId, queryClient]);

  const uploadAssets = async (assets: ImagePicker.ImagePickerAsset[]) => {
    if (assets.length === 0) return;
    setUploading(true);
    try {
      await uploadMobilePhotos({
        occasionId,
        assets: assets.map((a, idx) => ({
          uri: a.uri,
          fileName: a.fileName || `photo_${Date.now()}_${idx}.jpg`,
          mimeType: a.mimeType,
          fileSize: a.fileSize ?? undefined,
        })),
        autoIndex: true,
        onProgress: setUploadProgress,
      });

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['occasion-photos', occasionId] }),
        queryClient.invalidateQueries({ queryKey: ['index-status', occasionId] }),
        queryClient.invalidateQueries({ queryKey: ['occasion', occasionId] }),
      ]);
      Alert.alert('Uploaded', `${assets.length} photo(s) added and queued for Face AI.`);
    } catch (err) {
      Alert.alert('Upload failed', err instanceof Error ? err.message : 'Unable to upload photos');
    } finally {
      setUploading(false);
      setUploadProgress('');
    }
  };

  const handlePickPhotos = async (fromCamera = false) => {
    if (fromCamera) {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Camera required', 'Allow camera access to shoot event photos directly.');
        return;
      }
      const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.95 });
      if (!res.canceled && res.assets.length > 0) void uploadAssets(res.assets);
      return;
    }

    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Photos permission required', 'Allow Photos access to upload event images.');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: 25,
      quality: 1,
    });
    if (!res.canceled && res.assets.length > 0) void uploadAssets(res.assets);
  };

  const handleUploadLogo = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return;
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
    if (res.canceled || !res.assets[0]) return;
    const asset = res.assets[0];
    try {
      await api.occasions.uploadLogo(
        occasionId,
        {
          uri: asset.uri,
          name: asset.fileName || 'logo.png',
          type: asset.mimeType || 'image/png',
        },
        asset.fileName || 'logo.png'
      );
      void queryClient.invalidateQueries({ queryKey: ['occasion', occasionId] });
    } catch (err) {
      Alert.alert('Logo failed', err instanceof Error ? err.message : 'Unable to upload logo');
    }
  };

  const indexMutation = useMutation({
    mutationFn: (reindexAll: boolean) => api.faces.enqueueServerIndex(occasionId, { reindexAll }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['index-status', occasionId] }),
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: (ids: string[]) => api.photos.bulkDelete(ids),
    onSuccess: () => {
      setSelectedIds(new Set());
      void queryClient.invalidateQueries({ queryKey: ['occasion-photos', occasionId] });
      void queryClient.invalidateQueries({ queryKey: ['occasion', occasionId] });
    },
  });

  const saveBrandingMutation = useMutation({
    mutationFn: () =>
      api.occasions.update(occasionId, {
        name: editName.trim(),
        date: combineDateAndTimeToIso(editDate, editTime),
        durationDays: editDuration,
        venueName: editVenue.venueName.trim() || null,
        venueAddress: editVenue.venueAddress.trim() || null,
        venueLat: editVenue.venueLat,
        venueLng: editVenue.venueLng,
        venuePlaceId: editVenue.venuePlaceId,
        accentColor: editAccent,
        brandName: editBrand.trim() || null,
        photographerBio: editBio.trim() || null,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['occasion', occasionId] });
      Alert.alert('Saved', 'Occasion settings updated.');
    },
    onError: (err) => Alert.alert('Update failed', err instanceof Error ? err.message : 'Error'),
  });

  const generateAlbumsMutation = useMutation({
    mutationFn: () => api.albums.generate(occasionId),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['occasion-albums', occasionId] }),
  });

  const renameAlbumMutation = useMutation({
    mutationFn: ({ albumId, name }: { albumId: string; name: string }) =>
      api.albums.rename(occasionId, albumId, name),
    onSuccess: () => {
      setRenameAlbumId(null);
      void queryClient.invalidateQueries({ queryKey: ['occasion-albums', occasionId] });
    },
  });

  const reviewReqMutation = useMutation({
    mutationFn: ({ memberId, action }: { memberId: string; action: 'approve' | 'decline' }) =>
      api.groups.reviewRequest(occasionId, memberId, action),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['occasion-group', occasionId] });
      void queryClient.invalidateQueries({ queryKey: ['occasion', occasionId] });
    },
  });

  const notifyGroupMutation = useMutation({
    mutationFn: (msg: string | null) =>
      api.groups.notify(occasionId, { message: msg }, resolveWebBaseUrl()),
    onSuccess: (res) => {
      setAnnounceText('');
      Alert.alert('Notification sent', `Delivered to ${res.sentCount} group member(s).`);
    },
  });

  const sendChatMutation = useMutation({
    mutationFn: (body: string) => api.groups.postMessage(occasionId, body),
    onSuccess: () => {
      setChatText('');
      void queryClient.invalidateQueries({ queryKey: ['group-chat', occasionId] });
    },
  });

  const inviteTeamMutation = useMutation({
    mutationFn: (email: string) => api.occasions.inviteCollaborator(occasionId, { email }),
    onSuccess: () => {
      setInviteEmail('');
      void queryClient.invalidateQueries({ queryKey: ['occasion-team', occasionId] });
    },
    onError: (err) => Alert.alert('Invite failed', err instanceof Error ? err.message : 'Error'),
  });

  const handleDeleteOccasion = () => {
    Alert.alert('Delete Occasion', 'Permanently delete this occasion and every photo?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await api.occasions.remove(occasionId);
          void queryClient.invalidateQueries({ queryKey: ['occasions'] });
          router.replace('/(tabs)/studio');
        },
      },
    ]);
  };

  const handleToggleReaction = async (photoId: string, emoji: string) => {
    setReactingId(photoId);
    try {
      const res = await api.photos.toggleReaction(photoId, { emoji }, true);
      setReactionOverrides((prev) => ({ ...prev, [photoId]: res.summary }));
    } finally {
      setReactingId(null);
    }
  };

  if (occasionQuery.isLoading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={colors.ink} />
      </View>
    );
  }

  if (!occasion) {
    return (
      <View style={styles.centered}>
        <Text style={styles.title}>Occasion not found</Text>
      </View>
    );
  }

  const photos = photosQuery.data?.photos ?? [];
  const smartAlbums = albumsQuery.data ?? [];
  const personAlbums = useMemo(
    () => smartAlbums.filter((a) => a.type === 'PERSON' && a.photoCount > 0),
    [smartAlbums]
  );
  const selectedPerson = useMemo(
    () => personAlbums.find((a) => a.id === selectedPersonId) ?? null,
    [personAlbums, selectedPersonId]
  );
  const selectedPersonPhotoIds = useMemo(
    () => new Set(selectedPerson?.photoIds ?? []),
    [selectedPerson]
  );
  const displayedPhotos = useMemo(() => {
    if (!selectedPerson || peopleFilterMode !== 'only') return photos;
    return photos.filter((p) => selectedPersonPhotoIds.has(p.id));
  }, [photos, selectedPerson, peopleFilterMode, selectedPersonPhotoIds]);
  const mediaToken = photosQuery.data?.mediaToken ?? occasion.mediaToken ?? undefined;
  const guestUrl = qrQuery.data?.guestUrl || `${resolveWebBaseUrl()}/gallery/${occasion.accessCode}`;

  const copyText = async (key: string, val: string) => {
    await Clipboard.setStringAsync(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  return (
    <ScrollView
      style={ui.screen}
      contentContainerStyle={ui.scrollContent}
      refreshControl={
        <RefreshControl
          refreshing={photosQuery.isRefetching}
          onRefresh={() => {
            void occasionQuery.refetch();
            void photosQuery.refetch();
            void indexStatusQuery.refetch();
          }}
        />
      }
    >
      {/* Top Header Card */}
      <View style={[ui.card, { overflow: 'hidden' }]}>
        <View style={{ height: 4, backgroundColor: occasion.accentColor }} />
        <View style={{ padding: 16, gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <BrandMark
              logoUrl={occasion.logoUrl}
              name={occasion.brandName || occasion.name}
              accentColor={occasion.accentColor}
              size="lg"
            />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={ui.kicker}>{occasion.role} · STUDIO</Text>
              <Text style={styles.title}>{occasion.name}</Text>
              {occasion.circleId ? (
                <Pressable
                  onPress={() => router.push(`/circles/${occasion.circleId}` as never)}
                  style={[ui.badgeMono, { alignSelf: 'flex-start', marginTop: 2 }]}
                >
                  <Lock size={10} color={colors.ink} />
                  <Text style={ui.badgeMonoText}>
                    Group Only · {occasion.circleName || 'Group'}
                  </Text>
                </Pressable>
              ) : null}
              <Text style={styles.sub}>
                {formatEventDate(occasion.date)} · {occasion.photoCount} photos
              </Text>
            </View>
            {qrQuery.data?.qrDataUrl && (
              <Image source={{ uri: qrQuery.data.qrDataUrl }} style={styles.qrImg} />
            )}
          </View>

          <VenueLocationCard
            venueName={occasion.venueName}
            venueAddress={occasion.venueAddress}
            venueLat={occasion.venueLat}
            venueLng={occasion.venueLng}
            venuePlaceId={occasion.venuePlaceId}
            venueMapUrl={occasion.venueMapUrl}
            variant="card"
          />

          <View style={styles.headerActions}>
            <Pressable
              onPress={() => void copyText('guest', guestUrl)}
              style={[ui.btnSecondary, { flex: 1 }]}
            >
              <Copy size={13} color={colors.ink} />
              <Text style={ui.btnSecondaryText}>
                {copiedKey === 'guest' ? 'Copied!' : occasion.accessCode}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => void Share.share({ message: `Scan or open gallery: ${guestUrl}`, url: guestUrl })}
              style={ui.btnSecondary}
            >
              <Share2 size={14} color={colors.ink} />
            </Pressable>
            <Pressable
              onPress={() => router.push(`/gallery/${occasion.accessCode}` as never)}
              style={[ui.btnPrimary, { flex: 1 }]}
            >
              <ExternalLink size={13} color="#fff" />
              <Text style={ui.btnPrimaryText}>Guest View</Text>
            </Pressable>
          </View>
        </View>
        <View style={styles.obsidianStrip}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
            <Sparkles size={13} color="#FF9B71" />
            <Text style={styles.obsidianText} numberOfLines={1}>
              {occasion.photoCount} Photos · {indexSnapshot?.indexedPhotos ?? occasion.faceProcessedCount}{' '}
              Indexed · {personAlbums.length} People
            </Text>
          </View>
          {selectedPerson ? (
            <Pressable
              onPress={() => setShowFaceBoxes((prev) => !prev)}
              style={styles.obsidianToggle}
            >
              {showFaceBoxes ? <Eye size={12} color="#fff" /> : <EyeOff size={12} color="#a3a3a3" />}
              <Text style={styles.obsidianToggleTxt}>Reticles</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* Studio Tabs */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabStrip}>
        {(
          [
            { key: 'catalog', label: 'Catalog', Icon: ImageIcon },
            { key: 'albums', label: 'Albums', Icon: FolderHeart },
            { key: 'group', label: 'Group', Icon: Users },
            { key: 'branding', label: 'Settings', Icon: Palette },
            { key: 'team', label: 'Team', Icon: UserPlus },
            { key: 'analytics', label: 'Analytics', Icon: BarChart3 },
          ] as const
        ).map(({ key, label, Icon }) => {
          const active = tab === key;
          return (
            <Pressable
              key={key}
              onPress={() => setTab(key)}
              style={[styles.tabChip, active && styles.tabChipActive]}
            >
              <Icon size={13} color={active ? '#fff' : colors.inkSoft} />
              <Text style={[styles.tabChipText, active && { color: '#fff' }]}>{label}</Text>
              {key === 'catalog' && liveSyncState.active && (
                <View style={styles.tabLivePill}>
                  <View
                    style={[
                      styles.tabLiveDot,
                      { backgroundColor: liveSyncState.paused ? '#f59e0b' : '#10b981' },
                    ]}
                  />
                  <Text style={styles.tabLiveTxt}>
                    {liveSyncState.paused
                      ? 'Paused'
                      : liveSyncState.queuedCount > 0
                      ? `Live · ${liveSyncState.queuedCount}`
                      : 'Live'}
                  </Text>
                </View>
              )}
              {key === 'catalog' && cameraFtpEnabled && (
                <View style={styles.tabLivePill}>
                  <View style={[styles.tabLiveDot, { backgroundColor: '#10b981' }]} />
                  <Text style={styles.tabLiveTxt}>FTP</Text>
                </View>
              )}
            </Pressable>
          );
        })}
      </ScrollView>

      {/* CATALOG TAB (kept mounted across tab switches so Live Sync keeps running) */}
      <View style={{ display: tab === 'catalog' ? 'flex' : 'none', gap: 14 }}>
          <View style={[ui.card, { padding: 14, gap: 10 }]}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable
                disabled={uploading}
                onPress={() => void handlePickPhotos(false)}
                style={[ui.btnPrimary, { flex: 1 }]}
              >
                {uploading ? <ActivityIndicator size="small" color="#fff" /> : <Upload size={15} color="#fff" />}
                <Text style={ui.btnPrimaryText}>
                  {uploading ? uploadProgress || 'Uploading...' : 'Upload Photos'}
                </Text>
              </Pressable>
              <Pressable
                disabled={uploading}
                onPress={() => void handlePickPhotos(true)}
                style={ui.btnSecondary}
              >
                <Camera size={16} color={colors.ink} />
              </Pressable>
            </View>

            <View style={[ui.well, { padding: 10, gap: 8 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={ui.badgeMonoText}>
                  <ScanFace size={12} color={colors.inkSoft} />{' '}
                  {indexSnapshot?.indexedPhotos ?? occasion.faceProcessedCount}/
                  {indexSnapshot?.totalPhotos ?? occasion.photoCount} indexed
                  {indexSnapshot && indexSnapshot.failedJobs > 0
                    ? ` · ${indexSnapshot.failedJobs} failed`
                    : ''}
                </Text>
                {(indexSnapshot?.queuedJobs || indexSnapshot?.runningJobs) ? (
                  <ActivityIndicator size="small" color={colors.accent} />
                ) : null}
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Pressable
                  onPress={() => indexMutation.mutate(false)}
                  style={[ui.btnSecondary, { flex: 1, paddingVertical: 7 }]}
                >
                  <ScanFace size={13} color={colors.ink} />
                  <Text style={ui.btnSecondaryText}>Index new</Text>
                </Pressable>
                <Pressable
                  onPress={() => indexMutation.mutate(true)}
                  style={[ui.btnSecondary, { flex: 1, paddingVertical: 7 }]}
                >
                  <RefreshCw size={13} color={colors.ink} />
                  <Text style={ui.btnSecondaryText}>Re-index all</Text>
                </Pressable>
              </View>
            </View>

            {selectedIds.size > 0 && (
              <Pressable
                disabled={bulkDeleteMutation.isPending}
                onPress={() => bulkDeleteMutation.mutate(Array.from(selectedIds))}
                style={ui.btnDanger}
              >
                <Trash2 size={14} color={colors.dangerText} />
                <Text style={ui.btnDangerText}>Delete Selected ({selectedIds.size})</Text>
              </Pressable>
            )}
          </View>

          <LiveAlbumSyncCard
            occasionId={occasion.id}
            existingFileNames={photos.map((p) => p.fileName)}
            onSyncStateChange={setLiveSyncState}
            onPhotosSynced={(uploadedPhoto, nextMediaToken) => {
              if (uploadedPhoto) {
                let added = false;
                void queryClient.cancelQueries({ queryKey: ['occasion-photos', occasionId] });
                queryClient.setQueryData<OccasionPhotoListResponse>(
                  ['occasion-photos', occasionId],
                  (prev) => {
                    if (!prev) {
                      added = true;
                      return {
                        photos: [uploadedPhoto],
                        total: 1,
                        indexedCount: uploadedPhoto.faceProcessed ? 1 : 0,
                        unindexedCount: uploadedPhoto.faceProcessed ? 0 : 1,
                        mediaToken: nextMediaToken ?? null,
                      };
                    }
                    const exists = prev.photos.some((p) => p.id === uploadedPhoto.id);
                    added = !exists;
                    const nextPhotos = exists
                      ? prev.photos.map((p) => (p.id === uploadedPhoto.id ? uploadedPhoto : p))
                      : [uploadedPhoto, ...prev.photos];
                    return {
                      ...prev,
                      photos: nextPhotos,
                      total: exists ? prev.total : prev.total + 1,
                      unindexedCount: exists
                        ? prev.unindexedCount
                        : prev.unindexedCount + (uploadedPhoto.faceProcessed ? 0 : 1),
                      mediaToken: nextMediaToken ?? prev.mediaToken,
                    };
                  }
                );
                queryClient.setQueryData<OccasionSummary>(['occasion', occasionId], (prev) =>
                  prev
                    ? {
                        ...prev,
                        photoCount: prev.photoCount + (added ? 1 : 0),
                        mediaToken: nextMediaToken ?? prev.mediaToken,
                      }
                    : prev
                );
              } else {
                void queryClient.invalidateQueries({ queryKey: ['occasion-photos', occasionId] });
                void queryClient.invalidateQueries({ queryKey: ['occasion', occasionId] });
              }
              void queryClient.invalidateQueries({ queryKey: ['index-status', occasionId] });
            }}
          />

          <CameraFtpCard
            occasionId={occasion.id}
            onFtpStateChange={setCameraFtpEnabled}
            onNewCameraPhotos={() => {
              void Promise.all([
                queryClient.invalidateQueries({ queryKey: ['occasion-photos', occasionId] }),
                queryClient.invalidateQueries({ queryKey: ['index-status', occasionId] }),
                queryClient.invalidateQueries({ queryKey: ['occasion', occasionId] }),
              ]);
            }}
          />

          {photos.length > 0 && ((indexSnapshot?.indexedPhotos ?? occasion.faceProcessedCount) > 0 || personAlbums.length > 0) && (
            <PeopleFilterStrip
              albums={smartAlbums}
              mediaToken={mediaToken}
              totalPhotoCount={photos.length}
              selectedPersonId={selectedPersonId}
              onSelectPerson={(album) => setSelectedPersonId(album?.id ?? null)}
              filterMode={peopleFilterMode}
              onFilterModeChange={setPeopleFilterMode}
              onGenerate={() => generateAlbumsMutation.mutate()}
              generating={generateAlbumsMutation.isPending}
            />
          )}

          {displayedPhotos.length === 0 ? (
            <View style={[ui.card, { padding: 28, alignItems: 'center', gap: 8 }]}>
              <ImageIcon size={24} color={colors.subtle} />
              <Text style={styles.sub}>
                {photos.length === 0
                  ? 'Tap "Upload Photos" to add images from your camera roll.'
                  : 'No photos match the active filter.'}
              </Text>
            </View>
          ) : (
            <View style={{ gap: 12 }}>
              {displayedPhotos.map((photo) => {
                const selected = selectedIds.has(photo.id);
                const isMatch = selectedPerson ? selectedPersonPhotoIds.has(photo.id) : true;
                const dimCard = Boolean(
                  selectedPerson && peopleFilterMode === 'highlight' && !isMatch
                );
                const rawBox =
                  selectedPerson && isMatch
                    ? selectedPerson.faceBoxesByPhoto?.[photo.id] ?? photo.faces?.[0]
                    : undefined;
                const projected = projectFaceBoxForCover(rawBox, photo.width, photo.height, 1.4);
                const conf =
                  selectedPerson && isMatch
                    ? selectedPerson.confidenceByPhoto?.[photo.id]
                    : undefined;
                return (
                  <View
                    key={photo.id}
                    style={[ui.card, { overflow: 'hidden' }, dimCard && { opacity: 0.32 }]}
                  >
                    <Pressable onPress={() => setLightbox(photo)} style={styles.photoWrap}>
                      <Image
                        source={{ uri: resolveMediaUrl(photo.thumbnailUrl, mediaToken) }}
                        style={{ width: '100%', height: '100%' }}
                        resizeMode="cover"
                      />
                      {showFaceBoxes && projected ? <FaceReticleOverlay rect={projected} /> : null}
                      {typeof conf === 'number' && (
                        <View style={styles.confBadge}>
                          <Text style={styles.confText}>{conf}% match</Text>
                        </View>
                      )}
                    </Pressable>
                    <View style={{ padding: 10, gap: 8 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                        <Text style={styles.monoSmall} numberOfLines={1}>
                          {photo.fileName} · {photo.faceProcessed ? `${photo.faceCount} face(s)` : 'Pending AI'}
                        </Text>
                        <Pressable
                          onPress={() =>
                            setSelectedIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(photo.id)) next.delete(photo.id);
                              else next.add(photo.id);
                              return next;
                            })
                          }
                          style={[styles.selectBtn, selected && styles.selectBtnActive]}
                        >
                          {selected && <Check size={11} color="#fff" />}
                          <Text style={[styles.selectTxt, selected && { color: '#fff' }]}>
                            {selected ? 'Selected' : 'Select'}
                          </Text>
                        </Pressable>
                      </View>
                      <PhotoReactionsBar
                        summary={reactionOverrides[photo.id] ?? photo.reactionSummary}
                        busy={reactingId === photo.id}
                        showReactorsButton
                        onToggle={(emoji) => void handleToggleReaction(photo.id, emoji)}
                      />
                    </View>
                  </View>
                );
              })}
            </View>
          )}
      </View>

      {/* ALBUMS TAB */}
      {tab === 'albums' && (
        <View style={{ gap: 12 }}>
          <Pressable
            disabled={generateAlbumsMutation.isPending}
            onPress={() => generateAlbumsMutation.mutate()}
            style={ui.btnPrimary}
          >
            {generateAlbumsMutation.isPending ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <FolderHeart size={15} color="#fff" />
            )}
            <Text style={ui.btnPrimaryText}>Generate / Refresh Smart Albums</Text>
          </Pressable>

          {(albumsQuery.data ?? []).map((album) => (
            <View key={album.id} style={[ui.card, { padding: 14, gap: 10 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                {album.coverUrl ? (
                  <Image
                    source={{ uri: resolveMediaUrl(album.coverUrl, mediaToken) }}
                    style={{ width: 52, height: 52, borderRadius: 10, backgroundColor: colors.well }}
                  />
                ) : (
                  <View style={{ width: 52, height: 52, borderRadius: 10, backgroundColor: colors.well }} />
                )}
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardHeading}>{album.name}</Text>
                  <Text style={styles.sub}>
                    {album.type} · {album.photoCount} photos
                  </Text>
                </View>
                <Pressable
                  onPress={() => {
                    setRenameAlbumId(album.id);
                    setRenameAlbumText(album.name);
                  }}
                  style={ui.btnSecondary}
                >
                  <Edit3 size={13} color={colors.ink} />
                </Pressable>
              </View>
              {renameAlbumId === album.id && (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TextInput
                    value={renameAlbumText}
                    onChangeText={setRenameAlbumText}
                    style={[ui.input, { flex: 1 }]}
                  />
                  <Pressable
                    onPress={() => renameAlbumMutation.mutate({ albumId: album.id, name: renameAlbumText })}
                    style={ui.btnPrimary}
                  >
                    <Text style={ui.btnPrimaryText}>Save</Text>
                  </Pressable>
                </View>
              )}
            </View>
          ))}
        </View>
      )}

      {/* GROUP TAB */}
      {tab === 'group' && (
        <View style={{ gap: 12 }}>
          {occasion.circleId && rsvpsQuery.data ? (
            <View style={[ui.card, { padding: 14, gap: 10 }]}>
              <Text style={ui.kicker}>Group Invitations & Attending Guests</Text>
              <OccasionRsvpCard occasionId={occasion.id} rsvp={rsvpsQuery.data} />
            </View>
          ) : null}
          {groupManageQuery.data && (
            <>
              <View style={[ui.card, { padding: 14, gap: 10 }]}>
                <Text style={ui.kicker}>Group Invite Code & Link</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Pressable
                    onPress={() => void copyText('inv', groupManageQuery.data!.inviteUrl)}
                    style={[ui.btnSecondary, { flex: 1 }]}
                  >
                    <Copy size={13} color={colors.ink} />
                    <Text style={ui.btnSecondaryText}>
                      {copiedKey === 'inv' ? 'Copied Invite URL!' : groupManageQuery.data.inviteCode}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() =>
                      void api.groups
                        .rotateInvite(occasionId, resolveWebBaseUrl())
                        .then(() => queryClient.invalidateQueries({ queryKey: ['occasion-group', occasionId] }))
                    }
                    style={ui.btnSecondary}
                  >
                    <RefreshCw size={14} color={colors.ink} />
                  </Pressable>
                </View>

                <Text style={ui.kicker}>Send Group Announcement</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TextInput
                    value={announceText}
                    onChangeText={setAnnounceText}
                    placeholder="Photos are ready or ceremony starts soon!"
                    placeholderTextColor={colors.subtle}
                    style={[ui.input, { flex: 1 }]}
                  />
                  <Pressable
                    disabled={notifyGroupMutation.isPending}
                    onPress={() => notifyGroupMutation.mutate(announceText.trim() || null)}
                    style={ui.btnAccent}
                  >
                    <Bell size={15} color="#fff" />
                  </Pressable>
                </View>
              </View>

              <View style={[ui.card, { padding: 14, gap: 10 }]}>
                <Text style={ui.kicker}>
                  Members ({groupManageQuery.data.approvedCount} approved · {groupManageQuery.data.pendingCount} pending)
                </Text>
                {groupManageQuery.data.members.map((m) => (
                  <View key={m.id} style={[ui.well, { padding: 10, gap: 6 }]}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <View>
                        <Text style={styles.cardHeading}>{m.requestedName || m.userName}</Text>
                        <Text style={styles.sub}>{m.userEmail} · {m.status}</Text>
                      </View>
                      {m.status === 'PENDING' ? (
                        <View style={{ flexDirection: 'row', gap: 6 }}>
                          <Pressable
                            onPress={() => reviewReqMutation.mutate({ memberId: m.id, action: 'approve' })}
                            style={[ui.btnPrimary, { paddingVertical: 6, paddingHorizontal: 10 }]}
                          >
                            <Check size={13} color="#fff" />
                          </Pressable>
                          <Pressable
                            onPress={() => reviewReqMutation.mutate({ memberId: m.id, action: 'decline' })}
                            style={[ui.btnSecondary, { paddingVertical: 6, paddingHorizontal: 10 }]}
                          >
                            <X size={13} color={colors.ink} />
                          </Pressable>
                        </View>
                      ) : (
                        <Pressable
                          onPress={() =>
                            void api.groups
                              .removeMember(occasionId, m.id)
                              .then(() => queryClient.invalidateQueries({ queryKey: ['occasion-group', occasionId] }))
                          }
                        >
                          <Trash2 size={14} color={colors.dangerText} />
                        </Pressable>
                      )}
                    </View>
                  </View>
                ))}
              </View>

              {occasion.circleId ? (
                <View style={[ui.card, { padding: 14, gap: 8 }]}>
                  <Text style={ui.kicker}>Unified Group Chat</Text>
                  <Text style={styles.sub}>
                    Member chat for this occasion shares the unified conversation in{' '}
                    {occasion.circleName || 'your group'}.
                  </Text>
                  <Pressable
                    onPress={() => router.push(`/circles/${occasion.circleId}?tab=chat` as never)}
                    style={ui.btnPrimary}
                  >
                    <MessageSquare size={14} color="#fff" />
                    <Text style={ui.btnPrimaryText}>Open Group Chat</Text>
                  </Pressable>
                </View>
              ) : (
                <View style={[ui.card, { padding: 14, gap: 10 }]}>
                  <Text style={ui.kicker}>Group Chat</Text>
                  {(chatQuery.data?.messages ?? []).map((msg) => (
                    <View key={msg.id} style={[ui.well, { padding: 10, gap: 2 }]}>
                      <Text style={styles.cardHeading}>
                        {msg.senderName} · {formatChatTime(msg.createdAt)}
                      </Text>
                      <Text style={styles.bodyText}>{msg.body}</Text>
                    </View>
                  ))}
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TextInput
                      value={chatText}
                      onChangeText={setChatText}
                      placeholder="Message group..."
                      placeholderTextColor={colors.subtle}
                      style={[ui.input, { flex: 1 }]}
                    />
                    <Pressable
                      disabled={!chatText.trim()}
                      onPress={() => sendChatMutation.mutate(chatText.trim())}
                      style={ui.btnPrimary}
                    >
                      <Send size={15} color="#fff" />
                    </Pressable>
                  </View>
                </View>
              )}
            </>
          )}
        </View>
      )}

      {/* BRANDING & SETTINGS TAB */}
      {tab === 'branding' && (
        <View style={[ui.card, { padding: 16, gap: 14 }]}>
          <Text style={ui.kicker}>Occasion Settings & Branding</Text>
          <View>
            <Text style={ui.label}>Event Name</Text>
            <TextInput
              editable={occasion.isOwner}
              value={editName}
              onChangeText={setEditName}
              style={ui.input}
            />
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={ui.label}>Date (YYYY-MM-DD)</Text>
              <TextInput editable={occasion.isOwner} value={editDate} onChangeText={setEditDate} style={ui.input} />
            </View>
            <View style={{ width: 110 }}>
              <Text style={ui.label}>Time</Text>
              <TextInput editable={occasion.isOwner} value={editTime} onChangeText={setEditTime} style={ui.input} />
            </View>
          </View>
          <DurationPicker
            eventDate={combineDateAndTimeToIso(editDate, editTime)}
            value={editDuration}
            onChange={setEditDuration}
            disabled={!occasion.isOwner}
          />
          <LocationAutocompleteField
            value={editVenue}
            onChange={setEditVenue}
            disabled={!occasion.isOwner}
          />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {ACCENT_PRESETS.map((hex) => (
              <Pressable
                key={hex}
                onPress={() => occasion.isOwner && setEditAccent(hex)}
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 9,
                  backgroundColor: hex,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {editAccent.toLowerCase() === hex.toLowerCase() && <Check size={14} color="#fff" />}
              </Pressable>
            ))}
          </View>
          <TextInput
            editable={occasion.isOwner}
            value={editBrand}
            onChangeText={setEditBrand}
            placeholder="Studio brand name"
            placeholderTextColor={colors.subtle}
            style={ui.input}
          />
          <TextInput
            editable={occasion.isOwner}
            value={editBio}
            onChangeText={setEditBio}
            placeholder="Short photographer bio"
            placeholderTextColor={colors.subtle}
            style={ui.input}
          />
          {occasion.isOwner && (
            <>
              <Pressable onPress={() => void handleUploadLogo()} style={ui.btnSecondary}>
                <Upload size={14} color={colors.ink} />
                <Text style={ui.btnSecondaryText}>Upload Studio Logo</Text>
              </Pressable>
              <Pressable
                disabled={saveBrandingMutation.isPending}
                onPress={() => saveBrandingMutation.mutate()}
                style={ui.btnPrimary}
              >
                <Text style={ui.btnPrimaryText}>
                  {saveBrandingMutation.isPending ? 'Saving...' : 'Save Settings'}
                </Text>
              </Pressable>
              <Pressable onPress={handleDeleteOccasion} style={ui.btnDanger}>
                <Trash2 size={14} color={colors.dangerText} />
                <Text style={ui.btnDangerText}>Delete Occasion</Text>
              </Pressable>
            </>
          )}
        </View>
      )}

      {/* TEAM TAB */}
      {tab === 'team' && (
        <View style={[ui.card, { padding: 16, gap: 12 }]}>
          <Text style={ui.kicker}>Photographer Collaborators</Text>
          {occasion.isOwner && (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TextInput
                value={inviteEmail}
                onChangeText={setInviteEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                placeholder="teammate@studio.com"
                placeholderTextColor={colors.subtle}
                style={[ui.input, { flex: 1 }]}
              />
              <Pressable
                disabled={!inviteEmail.trim() || inviteTeamMutation.isPending}
                onPress={() => inviteTeamMutation.mutate(inviteEmail.trim())}
                style={ui.btnPrimary}
              >
                <UserPlus size={15} color="#fff" />
              </Pressable>
            </View>
          )}
          {(teamQuery.data ?? []).map((c) => (
            <View key={c.id} style={[ui.well, { padding: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]}>
              <View>
                <Text style={styles.cardHeading}>{c.userName || c.invitedEmail}</Text>
                <Text style={styles.sub}>{c.invitedEmail} · {c.status}</Text>
              </View>
              {occasion.isOwner && (
                <Pressable
                  onPress={() =>
                    void api.occasions
                      .removeCollaborator(occasionId, c.id)
                      .then(() => queryClient.invalidateQueries({ queryKey: ['occasion-team', occasionId] }))
                  }
                >
                  <Trash2 size={14} color={colors.dangerText} />
                </Pressable>
              )}
            </View>
          ))}
        </View>
      )}

      {/* ANALYTICS TAB */}
      {tab === 'analytics' && analyticsQuery.data && (
        <View style={{ gap: 12 }}>
          <View style={styles.kpiGrid}>
            {[
              { label: 'Gallery Views', val: analyticsQuery.data.galleryViews },
              { label: 'Unique Guests', val: analyticsQuery.data.uniqueVisitors },
              { label: 'Selfie Matches', val: analyticsQuery.data.faceMatches },
              { label: 'Downloads', val: analyticsQuery.data.downloads },
              { label: 'Shares', val: analyticsQuery.data.shares },
              { label: 'Storage', val: formatBytes(analyticsQuery.data.totalStorageBytes) },
            ].map((kpi) => (
              <View key={kpi.label} style={[ui.card, styles.kpiCard]}>
                <Text style={ui.kicker}>{kpi.label}</Text>
                <Text style={styles.kpiVal}>{kpi.val}</Text>
              </View>
            ))}
          </View>
        </View>
      )}

      {lightbox && (
        <PhotoLightboxModal
          visible={Boolean(lightbox)}
          imageUrl={resolveMediaUrl(lightbox.serveUrl, mediaToken)}
          downloadUrl={resolveMediaUrl(lightbox.serveUrl, mediaToken)}
          fileName={lightbox.fileName}
          caption={`${lightbox.faceCount} face(s) · ${formatBytes(lightbox.fileSize)}`}
          photoWidth={lightbox.width}
          photoHeight={lightbox.height}
          faceBoxes={(lightbox.faces ?? []).map((f, idx) => {
            const pBox = selectedPerson?.faceBoxesByPhoto?.[lightbox.id];
            const isMatched =
              Boolean(pBox) &&
              Math.abs(f.x - pBox!.x) < 0.03 &&
              Math.abs(f.y - pBox!.y) < 0.03;
            return {
              box: { x: f.x, y: f.y, width: f.width, height: f.height },
              tone: isMatched ? 'accent' : 'white',
              label:
                isMatched && selectedPerson
                  ? `${selectedPerson.confidenceByPhoto?.[lightbox.id] ?? 99}% ${selectedPerson.name}`
                  : `Face ${idx + 1}`,
            };
          })}
          reactionSummary={reactionOverrides[lightbox.id] ?? lightbox.reactionSummary}
          reactionBusy={reactingId === lightbox.id}
          showReactorsButton
          onToggleReaction={(emoji) => void handleToggleReaction(lightbox.id, emoji)}
          onDelete={
            occasion.isOwner
              ? () => {
                  const idToDel = lightbox.id;
                  setLightbox(null);
                  void api.photos.deleteSingle(idToDel).then(() => {
                    void queryClient.invalidateQueries({ queryKey: ['occasion-photos', occasionId] });
                  });
                }
              : undefined
          }
          onClose={() => setLightbox(null)}
        />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    backgroundColor: colors.canvas,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  title: {
    fontSize: 19,
    fontWeight: '800',
    color: colors.ink,
  },
  sub: {
    fontSize: 12,
    color: colors.muted,
  },
  cardHeading: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  bodyText: {
    fontSize: 13,
    color: colors.inkSoft,
  },
  qrImg: {
    width: 56,
    height: 56,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  headerActions: {
    flexDirection: 'row',
    gap: 8,
  },
  photoWrap: {
    position: 'relative',
    aspectRatio: 1.4,
    width: '100%',
    backgroundColor: colors.well,
    overflow: 'hidden',
  },
  confBadge: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    backgroundColor: 'rgba(10,10,10,0.85)',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  confText: {
    color: '#ffffff',
    fontSize: 10,
    fontFamily: monoFont,
    fontWeight: '700',
  },
  obsidianStrip: {
    backgroundColor: '#0a0a0a',
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  obsidianText: {
    color: '#e5e5e5',
    fontSize: 11,
    fontFamily: monoFont,
  },
  obsidianToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  obsidianToggleTxt: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '600',
  },
  tabStrip: {
    gap: 8,
    paddingVertical: 2,
  },
  tabChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  tabChipActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  tabChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSoft,
  },
  tabLivePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#a7f3d0',
  },
  tabLiveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  tabLiveTxt: {
    fontSize: 10,
    fontFamily: monoFont,
    fontWeight: '700',
    color: '#047857',
  },
  monoSmall: {
    flex: 1,
    fontSize: 11,
    fontFamily: monoFont,
    color: colors.muted,
  },
  selectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 7,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  selectBtnActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  selectTxt: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkSoft,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  kpiCard: {
    width: '48.2%',
    padding: 14,
    gap: 4,
  },
  kpiVal: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.ink,
    fontFamily: monoFont,
  },
});
