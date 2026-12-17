import type {
  OccasionPhotoListResponse,
  OccasionSummary,
  PhotoPublic,
  PhotoReactionSummary,
  ServerIndexJobItem,
  SmartAlbumPublic,
} from '@snapshare/api-client';
import {
  combineDateAndTimeToIso,
  computeExpiryIso,
  formatBytes,
  formatEventDate,
  formatEventDateTime,
  toDateInputValue,
  toTimeInputValue,
} from '@snapshare/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  CalendarClock,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Images,
  Link2,
  Palette,
  Printer,
  QrCode,
  RefreshCw,
  ScanFace,
  Search,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import AnalyticsPanel from '@/components/AnalyticsPanel';
import BrandMark from '@/components/BrandMark';
import CameraFtpPanel from '@/components/CameraFtpPanel';
import DurationPicker from '@/components/DurationPicker';
import LocationAutocompleteInput, { type VenueLocationValue } from '@/components/LocationAutocompleteInput';
import LiveFolderSyncPanel, { type LiveFolderSyncState } from '@/components/LiveFolderSyncPanel';
import OccasionGroupPanel from '@/components/OccasionGroupPanel';
import OccasionRsvpWidget from '@/components/OccasionRsvpWidget';
import PeopleFilterBar, { type PeopleFilterMode } from '@/components/PeopleFilterBar';
import PhotoReactionsBar from '@/components/PhotoReactionsBar';
import PhotoUploader from '@/components/PhotoUploader';
import SmartAlbumsSection from '@/components/SmartAlbumsSection';
import VenueLocationCard from '@/components/VenueLocationCard';
import {
  FaceReticleBox,
  projectFaceBoxToObjectCover,
} from '@/components/FaceReticleBox';
import { useServerIndexProgress } from '@/hooks/useServerIndexProgress';
import { api, resolveDisplayMediaUrl, resolveMediaUrl, triggerBlobDownload } from '@/lib/api';

type StudioTab = 'catalog' | 'albums' | 'group' | 'branding' | 'team' | 'analytics';
type CatalogFilter = 'all' | 'people' | 'groups' | 'scenery' | 'pending';

export default function OccasionDetailPage() {
  const { id: occasionId = '' } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const requestedTab = searchParams.get('tab');
  const requestedPhotoId = searchParams.get('photo');
  const initialTab: StudioTab =
    requestedTab === 'group' ||
    requestedTab === 'albums' ||
    requestedTab === 'branding' ||
    requestedTab === 'team' ||
    requestedTab === 'analytics'
      ? requestedTab
      : 'catalog';

  const [activeTab, setActiveTab] = useState<StudioTab>(initialTab);
  const handledPhotoRef = useRef<string | null>(null);
  const [autoIndex, setAutoIndex] = useState(true);
  const [catalogFilter, setCatalogFilter] = useState<CatalogFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showFaceBoxes, setShowFaceBoxes] = useState(true);
  const [peopleFilterMode, setPeopleFilterMode] = useState<PeopleFilterMode>('highlight');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectedAlbum, setSelectedAlbum] = useState<SmartAlbumPublic | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<PhotoPublic | null>(null);
  const [reactionOverrides, setReactionOverrides] = useState<Record<string, PhotoReactionSummary>>(
    {}
  );
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedGuestUrl, setCopiedGuestUrl] = useState(false);
  const [generatingAlbums, setGeneratingAlbums] = useState(false);
  const [liveSyncState, setLiveSyncState] = useState<LiveFolderSyncState>({
    watching: false,
    paused: false,
    folderName: null,
    syncedCount: 0,
    queuedCount: 0,
    failedCount: 0,
  });
  const [cameraFtpEnabled, setCameraFtpEnabled] = useState(false);
  const lastClickedIdxRef = useRef<number | null>(null);

  // Branding & Settings form state
  const [eventDateInput, setEventDateInput] = useState('');
  const [eventTimeInput, setEventTimeInput] = useState('18:00');
  const [durationDays, setDurationDays] = useState<number | null>(null);
  const [venue, setVenue] = useState<VenueLocationValue>({
    venueName: '',
    venueAddress: '',
    venueLat: null,
    venueLng: null,
    venuePlaceId: null,
  });
  const [brandName, setBrandName] = useState('');
  const [accentColor, setAccentColor] = useState('#18181b');
  const [photographerBio, setPhotographerBio] = useState('');
  const [slideshowEnabled, setSlideshowEnabled] = useState(false);
  const [slideshowInterval, setSlideshowInterval] = useState(5);
  const [savingBrand, setSavingBrand] = useState(false);

  // Collaborator invite state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'EDITOR' | 'OWNER'>('EDITOR');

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

  const albumsQuery = useQuery({
    queryKey: ['occasion-albums', occasionId],
    queryFn: () => api.albums.list(occasionId),
    enabled: Boolean(occasionId),
  });

  const qrQuery = useQuery({
    queryKey: ['occasion-qr', occasionId, window.location.origin],
    queryFn: () => api.occasions.qr(occasionId, window.location.origin),
    enabled: Boolean(occasionId) && activeTab === 'branding',
  });

  const collaboratorsQuery = useQuery({
    queryKey: ['occasion-collaborators', occasionId],
    queryFn: () => api.occasions.listCollaborators(occasionId),
    enabled: Boolean(occasionId) && activeTab === 'team',
  });

  const analyticsQuery = useQuery({
    queryKey: ['occasion-analytics', occasionId],
    queryFn: () => api.analytics.get(occasionId),
    enabled: Boolean(occasionId) && activeTab === 'analytics',
  });

  const occasion = occasionQuery.data;

  const rsvpsQuery = useQuery({
    queryKey: ['occasion-rsvps', occasionId],
    queryFn: () => api.occasions.getRsvps(occasionId),
    enabled: Boolean(occasionId) && Boolean(occasion?.circleId) && activeTab === 'group',
  });
  const photos = photosQuery.data?.photos ?? [];
  const mediaToken = photosQuery.data?.mediaToken ?? occasion?.mediaToken ?? null;

  useEffect(() => {
    if (
      requestedTab === 'group' ||
      requestedTab === 'albums' ||
      requestedTab === 'branding' ||
      requestedTab === 'team' ||
      requestedTab === 'analytics'
    ) {
      setActiveTab(requestedTab);
    }
  }, [requestedTab]);

  useEffect(() => {
    if (!requestedPhotoId || handledPhotoRef.current === requestedPhotoId || photos.length === 0) {
      return;
    }
    const target = photos.find((p) => p.id === requestedPhotoId);
    if (target) {
      handledPhotoRef.current = requestedPhotoId;
      setActiveTab('catalog');
      setLightboxPhoto(target);
    }
  }, [requestedPhotoId, photos]);

  useEffect(() => {
    if (!occasion) return;
    const parsedDate = new Date(occasion.date);
    setEventDateInput(toDateInputValue(parsedDate));
    setEventTimeInput(toTimeInputValue(parsedDate));
    setDurationDays(occasion.durationDays ?? null);
    setVenue({
      venueName: occasion.venueName ?? '',
      venueAddress: occasion.venueAddress ?? '',
      venueLat: occasion.venueLat ?? null,
      venueLng: occasion.venueLng ?? null,
      venuePlaceId: occasion.venuePlaceId ?? null,
    });
    setBrandName(occasion.brandName ?? '');
    setAccentColor(occasion.accentColor || '#18181b');
    setPhotographerBio(occasion.photographerBio ?? '');
    setSlideshowEnabled(occasion.slideshowEnabled);
    setSlideshowInterval(occasion.slideshowInterval);
  }, [occasion]);

  const invalidateCatalog = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['occasion-photos', occasionId] });
    void queryClient.invalidateQueries({ queryKey: ['occasion', occasionId] });
    void queryClient.invalidateQueries({ queryKey: ['occasions'] });
  }, [occasionId, queryClient]);

  const handleServerIndexUpdate = useCallback(() => {
    invalidateCatalog();
    void queryClient.invalidateQueries({ queryKey: ['occasion-albums', occasionId] });
    void queryClient.invalidateQueries({ queryKey: ['occasion-ftp', occasionId] });
  }, [invalidateCatalog, occasionId, queryClient]);

  const {
    snapshot: indexSnapshot,
    setSnapshot: setIndexSnapshot,
    isRunning: isIndexingRunning,
    connected: sseConnected,
  } = useServerIndexProgress(occasionId, mediaToken, handleServerIndexUpdate);

  const serverJobByPhotoId = useMemo(() => {
    const map = new Map<string, ServerIndexJobItem>();
    for (const job of indexSnapshot?.jobs ?? []) {
      if (!map.has(job.photoId)) {
        map.set(job.photoId, job);
      }
    }
    return map;
  }, [indexSnapshot]);

  const handlePhotoUploaded = useCallback(
    (uploadedPhoto?: PhotoPublic, _sourceFile?: File, nextMediaToken?: string | null) => {
      if (!uploadedPhoto) {
        invalidateCatalog();
      } else {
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
      }

      if (autoIndex) {
        void api.faces
          .getIndexStatus(occasionId)
          .then((status) => setIndexSnapshot(status))
          .catch(() => {});
      }
    },
    [autoIndex, invalidateCatalog, occasionId, queryClient, setIndexSnapshot]
  );

  const smartAlbums = albumsQuery.data ?? [];
  const personAlbums = useMemo(
    () => smartAlbums.filter((a) => a.type === 'PERSON' && a.photoCount > 0),
    [smartAlbums]
  );
  const activePersonAlbum =
    selectedAlbum && selectedAlbum.type === 'PERSON' ? selectedAlbum : null;
  const activePersonPhotoIds = useMemo(
    () => new Set(activePersonAlbum?.photoIds ?? []),
    [activePersonAlbum]
  );

  const albumScopedPhotos = useMemo(() => {
    if (!selectedAlbum) return photos;
    if (selectedAlbum.type === 'PERSON' && peopleFilterMode === 'highlight') {
      return photos;
    }
    const allowed = new Set(selectedAlbum.photoIds);
    return photos.filter((p) => allowed.has(p.id));
  }, [photos, selectedAlbum, peopleFilterMode]);

  const filterCounts = useMemo(() => {
    let people = 0;
    let groups = 0;
    let scenery = 0;
    let pending = 0;
    for (const p of albumScopedPhotos) {
      if (!p.faceProcessed) {
        pending += 1;
      } else if (p.faceCount === 0) {
        scenery += 1;
      } else {
        people += 1;
        if (p.faceCount >= 3) groups += 1;
      }
    }
    return {
      all: albumScopedPhotos.length,
      people,
      groups,
      scenery,
      pending,
    };
  }, [albumScopedPhotos]);

  const displayedPhotos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return albumScopedPhotos.filter((p) => {
      if (catalogFilter === 'people' && (!p.faceProcessed || p.faceCount <= 0)) return false;
      if (catalogFilter === 'groups' && (!p.faceProcessed || p.faceCount < 3)) return false;
      if (catalogFilter === 'scenery' && (!p.faceProcessed || p.faceCount !== 0)) return false;
      if (catalogFilter === 'pending' && p.faceProcessed) return false;
      if (q && !p.fileName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [albumScopedPhotos, catalogFilter, searchQuery]);

  useEffect(() => {
    lastClickedIdxRef.current = null;
  }, [catalogFilter, searchQuery, selectedAlbum]);

  useEffect(() => {
    if (!lightboxPhoto || displayedPhotos.length === 0) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxPhoto(null);
        return;
      }
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const idx = displayedPhotos.findIndex((p) => p.id === lightboxPhoto.id);
      if (idx === -1) return;
      const step = e.key === 'ArrowRight' ? 1 : -1;
      const nextIdx = (idx + step + displayedPhotos.length) % displayedPhotos.length;
      setLightboxPhoto(displayedPhotos[nextIdx]);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [lightboxPhoto, displayedPhotos]);

  const toggleSelect = (photoId: string, index: number, shiftKey = false) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (shiftKey && lastClickedIdxRef.current !== null && displayedPhotos.length > 0) {
        const start = Math.min(lastClickedIdxRef.current, index);
        const end = Math.max(lastClickedIdxRef.current, index);
        for (let i = start; i <= end; i += 1) {
          const item = displayedPhotos[i];
          if (item) next.add(item.id);
        }
      } else if (next.has(photoId)) {
        next.delete(photoId);
      } else {
        next.add(photoId);
      }
      return next;
    });
    lastClickedIdxRef.current = index;
  };

  const handleIndexUnindexed = async () => {
    setActionError(null);
    setBusyMessage('Queuing server-side face indexing...');
    try {
      const res = await api.faces.enqueueServerIndex(occasionId, { reindexAll: false });
      setIndexSnapshot(res.snapshot);
      invalidateCatalog();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to queue face indexing');
    } finally {
      setBusyMessage(null);
    }
  };

  const handleReindexAll = async () => {
    setActionError(null);
    setBusyMessage('Re-queuing all photos for InsightFace indexing...');
    try {
      const res = await api.faces.enqueueServerIndex(occasionId, { reindexAll: true });
      setIndexSnapshot(res.snapshot);
      invalidateCatalog();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to queue full re-index');
    } finally {
      setBusyMessage(null);
    }
  };

  const handleDeleteSingle = async (photoId: string) => {
    setActionError(null);
    try {
      await api.photos.deleteSingle(photoId);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(photoId);
        return next;
      });
      if (lightboxPhoto?.id === photoId) setLightboxPhoto(null);
      invalidateCatalog();
      void queryClient.invalidateQueries({ queryKey: ['occasion-albums', occasionId] });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to delete photo');
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    setActionError(null);
    setBusyMessage(`Deleting ${selectedIds.size} selected photo(s)...`);
    try {
      await api.photos.bulkDelete(Array.from(selectedIds));
      setSelectedIds(new Set());
      invalidateCatalog();
      void queryClient.invalidateQueries({ queryKey: ['occasion-albums', occasionId] });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Bulk delete failed');
    } finally {
      setBusyMessage(null);
    }
  };

  const handleDownloadSelected = async () => {
    if (!occasion || selectedIds.size === 0) return;
    setActionError(null);
    try {
      const res = await api.gallery.download(
        occasion.accessCode,
        { photoIds: Array.from(selectedIds) },
        true
      );
      triggerBlobDownload(res.blob, res.fileName);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Download failed');
    }
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!occasion) return;
    setSavingBrand(true);
    setActionError(null);
    try {
      const parsedOccDate = new Date(occasion.date);
      const initialDateYmd = toDateInputValue(parsedOccDate);
      const initialTimeHm = toTimeInputValue(parsedOccDate);
      const dateChanged = Boolean(
        eventDateInput && (eventDateInput !== initialDateYmd || eventTimeInput !== initialTimeHm)
      );
      await api.occasions.update(occasion.id, {
        ...(dateChanged
          ? { date: combineDateAndTimeToIso(eventDateInput, eventTimeInput) }
          : {}),
        durationDays,
        venueName: venue.venueName.trim() || null,
        venueAddress: venue.venueAddress.trim() || null,
        venueLat: venue.venueLat,
        venueLng: venue.venueLng,
        venuePlaceId: venue.venuePlaceId,
        brandName: brandName.trim() || null,
        accentColor,
        photographerBio: photographerBio.trim() || null,
        slideshowEnabled,
        slideshowInterval,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['occasion', occasionId] }),
        queryClient.invalidateQueries({ queryKey: ['occasions'] }),
      ]);
      setBusyMessage('Studio settings saved');
      setTimeout(() => setBusyMessage(null), 2000);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to save branding');
    } finally {
      setSavingBrand(false);
    }
  };

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !occasion) return;
    setActionError(null);
    try {
      await api.occasions.uploadLogo(occasion.id, file, file.name);
      await queryClient.invalidateQueries({ queryKey: ['occasion', occasionId] });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Logo upload failed');
    }
  };

  const handleInviteCollaborator = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!occasion || !inviteEmail.trim()) return;
    setActionError(null);
    try {
      await api.occasions.inviteCollaborator(occasion.id, {
        email: inviteEmail.trim(),
        role: inviteRole,
      });
      setInviteEmail('');
      await queryClient.invalidateQueries({ queryKey: ['occasion-collaborators', occasionId] });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Invite failed');
    }
  };

  const handleDeleteOccasion = async () => {
    if (!occasion || !window.confirm(`Delete "${occasion.name}" and all photos permanently?`)) {
      return;
    }
    await api.occasions.remove(occasion.id);
    navigate('/dashboard', { replace: true });
  };

  if (occasionQuery.isLoading) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-6 animate-pulse">
        <div className="surface-card p-6 h-28" />
        <div className="surface-card p-6 h-48" />
      </div>
    );
  }

  if (!occasion) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16">
        <div className="surface-card p-8 text-center space-y-3">
          <p className="text-sm text-red-600 font-medium">
            Occasion not found or you do not have access.
          </p>
          <Link to="/dashboard" className="btn-secondary">
            Back to dashboard
          </Link>
        </div>
      </div>
    );
  }

  const tabs: Array<{ id: StudioTab; label: string; icon: typeof Images; badge?: number }> = [
    { id: 'catalog', label: `Catalog (${photos.length})`, icon: Images },
    { id: 'albums', label: 'Smart Albums', icon: Sparkles },
    {
      id: 'group',
      label: 'Guest Group',
      icon: Link2,
      badge: occasion.pendingGroupRequestCount ?? 0,
    },
    { id: 'branding', label: 'Branding & QR', icon: Palette },
    { id: 'team', label: 'Collaborators', icon: Users },
    { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  ];

  const unindexedCount = photos.filter((p) => !p.faceProcessed).length;
  const indexedTotal = photosQuery.data?.indexedCount ?? occasion.faceProcessedCount;
  const parsedOccDate = new Date(occasion.date);
  const initialDateYmd = toDateInputValue(parsedOccDate);
  const initialTimeHm = toTimeInputValue(parsedOccDate);
  const previewBaseIso =
    eventDateInput && (eventDateInput !== initialDateYmd || eventTimeInput !== initialTimeHm)
      ? combineDateAndTimeToIso(eventDateInput, eventTimeInput)
      : occasion.date;
  const previewExpiresIso = computeExpiryIso(previewBaseIso, durationDays);

  return (
    <div className="relative overflow-x-clip">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(ellipse_at_top,rgba(200,90,50,0.08),transparent_70%)]"
        aria-hidden="true"
      />
      <div className="relative max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
        <div className="surface-card overflow-hidden shadow-[0_24px_60px_-28px_rgba(24,20,16,0.16)]">
          <div className="h-1.5 w-full" style={{ backgroundColor: occasion.accentColor }} />
          <div className="p-5 sm:p-6 flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <BrandMark
              logoUrl={occasion.logoUrl}
              name={occasion.brandName || occasion.name}
              accentColor={occasion.accentColor}
              size="lg"
            />
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-display font-bold text-neutral-900 truncate">
                  {occasion.name}
                </h1>
                <span className="badge-mono">{occasion.accessCode}</span>
                {occasion.circleId && (
                  <Link
                    to={`/circles/${occasion.circleId}`}
                    className="inline-flex items-center gap-1 text-[11px] font-mono px-2.5 py-0.5 rounded-full bg-stone-100 text-neutral-800 border border-neutral-200 hover:border-neutral-300"
                  >
                    Group Only · {occasion.circleName || 'Group'}
                  </Link>
                )}
                {occasion.isExpired && (
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200">
                    Expired
                  </span>
                )}
              </div>
              <p className="text-xs text-neutral-500 tabular-nums">
                {formatEventDateTime(occasion.date)} ·{' '}
                <span className="font-mono">{occasion.role}</span> · {indexedTotal} of{' '}
                {photos.length} face-indexed
                {occasion.expiresAt && (
                  <span className={occasion.isExpired ? 'text-amber-700 font-medium' : ''}>
                    {' '}
                    · {occasion.isExpired ? 'Expired' : 'Expires'}{' '}
                    {formatEventDate(occasion.expiresAt)}
                    {occasion.durationDays ? ` (${occasion.durationDays}d)` : ''}
                  </span>
                )}
              </p>
              <VenueLocationCard
                venueName={occasion.venueName}
                venueAddress={occasion.venueAddress}
                venueLat={occasion.venueLat}
                venueLng={occasion.venueLng}
                venuePlaceId={occasion.venuePlaceId}
                venueMapUrl={occasion.venueMapUrl}
                variant="inline"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(occasion.accessCode);
                setCopiedCode(true);
                setTimeout(() => setCopiedCode(false), 1500);
              }}
              className="btn-secondary text-xs py-1.5 px-3"
            >
              <Copy className="w-3.5 h-3.5" />
              {copiedCode ? 'Copied code' : 'Copy code'}
            </button>
            <Link
              to={`/gallery/${occasion.accessCode}`}
              className="btn-secondary text-xs py-1.5 px-3"
            >
              Guest view
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
            {occasion.slideshowEnabled && (
              <Link
                to={`/gallery/${occasion.accessCode}/slideshow`}
                className="btn-primary text-xs py-1.5 px-3"
              >
                Slideshow
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            )}
            {occasion.isOwner && (
              <button
                type="button"
                onClick={handleDeleteOccasion}
                className="btn-danger text-xs py-1.5 px-3"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            )}
          </div>
        </div>

        <div className="bg-neutral-950 text-white px-5 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs border-t border-neutral-800/80">
          <div className="flex flex-wrap items-center gap-4 tabular-nums">
            <span className="inline-flex items-center gap-1.5 text-neutral-200">
              <Sparkles className="w-3.5 h-3.5 text-[#FF9B71]" />
              {photos.length} Photos
            </span>
            <span className="text-neutral-600">·</span>
            <span className="text-neutral-300">{indexedTotal} AI-indexed</span>
            <span className="text-neutral-600">·</span>
            <span className="text-neutral-300">
              {personAlbums.length} {personAlbums.length === 1 ? 'Person' : 'People'} clustered
            </span>
          </div>
          <span className="font-mono text-[11px] text-neutral-400">
            {occasion.durationDays ? `${occasion.durationDays}-day guest window` : 'Open guest window'}
          </span>
        </div>

        <nav
          className="flex items-center gap-1 overflow-x-auto border-t border-neutral-200/80 px-4 sm:px-6 bg-stone-50/70"
          aria-label="Occasion sections"
        >
          {tabs.map(({ id, label, icon: Icon, badge }) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`px-3 py-3 text-xs font-medium inline-flex items-center gap-1.5 border-b-2 -mb-px whitespace-nowrap transition-colors duration-150 ${
                activeTab === id
                  ? 'border-neutral-900 text-neutral-900'
                  : 'border-transparent text-neutral-500 hover:text-neutral-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="tabular-nums">{label}</span>
              {id === 'catalog' && liveSyncState.watching && (
                <span
                  data-testid="catalog-tab-live-indicator"
                  className={`ml-0.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums border ${
                    liveSyncState.paused
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  }`}
                  title={
                    liveSyncState.folderName
                      ? `Live sync ${liveSyncState.paused ? 'paused' : 'active'} (${liveSyncState.folderName})`
                      : 'Live folder sync active'
                  }
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      liveSyncState.paused ? 'bg-amber-500' : 'bg-emerald-500 animate-pulse'
                    }`}
                  />
                  {liveSyncState.paused
                    ? 'Paused'
                    : liveSyncState.queuedCount > 0
                    ? `Live · ${liveSyncState.queuedCount}`
                    : 'Live'}
                </span>
              )}
              {id === 'catalog' && cameraFtpEnabled && (
                <span
                  data-testid="catalog-tab-ftp-indicator"
                  className="ml-0.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-mono border bg-stone-100 text-neutral-800 border-neutral-300"
                  title="Camera Direct FTP ingest enabled"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  FTP
                </span>
              )}
              {badge !== undefined && badge > 0 && (
                <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-amber-100 text-amber-900 border border-amber-200 tabular-nums">
                  {badge}
                </span>
              )}
            </button>
          ))}
        </nav>
      </div>

      {occasion.isExpired && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900">
          <div className="flex items-center gap-2.5">
            <CalendarClock className="w-4 h-4 shrink-0 text-amber-700" />
            <span>
              Guest gallery access expired on{' '}
              <strong>
                {occasion.expiresAt ? formatEventDate(occasion.expiresAt) : 'its scheduled date'}
              </strong>
              {occasion.durationDays ? ` (${occasion.durationDays} days from event date)` : ''}.
              Studio catalog &amp; ZIP exports remain available.
            </span>
          </div>
          {occasion.isOwner && (
            <button
              type="button"
              onClick={() => setActiveTab('branding')}
              className="btn-secondary text-xs py-1 px-3 bg-white border-amber-300 text-amber-900 hover:bg-amber-100/60"
            >
              Extend duration
            </button>
          )}
        </div>
      )}

      {(busyMessage || actionError) && (
        <div
          className={`text-xs rounded-lg px-4 py-2.5 border ${
            actionError
              ? 'bg-red-50 border-red-200 text-red-700'
              : 'bg-white border-neutral-200 text-neutral-700'
          }`}
        >
          {actionError || busyMessage}
        </div>
      )}

      <div
        hidden={activeTab !== 'catalog'}
        className={activeTab === 'catalog' ? 'space-y-5 pb-16' : 'hidden'}
      >
        {activeTab === 'catalog' && (
          <PhotoUploader
            occasionId={occasion.id}
            compact={photos.length > 0}
            autoIndex={autoIndex}
            onAutoIndexChange={setAutoIndex}
            onPhotoUploaded={handlePhotoUploaded}
            onUploadBatchFinished={() => invalidateCatalog()}
          />
        )}

        <LiveFolderSyncPanel
          occasionId={occasion.id}
          autoIndex={autoIndex}
          existingFileNames={photos.map((p) => p.fileName)}
          onPhotoUploaded={handlePhotoUploaded}
          onSyncBatchFinished={() => invalidateCatalog()}
          onSyncStateChange={setLiveSyncState}
        />

        {activeTab === 'catalog' && (
          <>
          <CameraFtpPanel
            occasionId={occasion.id}
            onNewCameraPhotos={() => invalidateCatalog()}
            onFtpStateChange={(s) => setCameraFtpEnabled(s.enabled)}
          />

          <div className="surface-card p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs space-y-1.5 flex-1 min-w-[240px]">
                <div className="flex flex-wrap items-center gap-2 font-medium text-neutral-900 tabular-nums">
                  <ScanFace className="w-4 h-4 text-neutral-700 shrink-0" />
                  <span>
                    {isIndexingRunning && indexSnapshot
                      ? `Indexing faces: ${indexSnapshot.indexedPhotos}/${indexSnapshot.totalPhotos} (${
                          indexSnapshot.runningJobs + indexSnapshot.queuedJobs
                        } queued)`
                      : unindexedCount > 0
                      ? `${unindexedCount} photo${unindexedCount === 1 ? '' : 's'} waiting for face indexing`
                      : photos.length > 0
                      ? `All ${photos.length} photos indexed & guest-searchable`
                      : 'Upload photos to begin indexing'}
                  </span>
                  {!isIndexingRunning &&
                    indexSnapshot &&
                    indexSnapshot.failedJobs > 0 &&
                    unindexedCount > 0 && (
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200/80">
                        {indexSnapshot.failedJobs} retryable
                      </span>
                    )}
                  {sseConnected && isIndexingRunning && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      Syncing
                    </span>
                  )}
                </div>
                {photos.length > 0 && (
                  <div className="max-w-md h-1.5 rounded-full bg-stone-100 overflow-hidden">
                    <div
                      className="h-full bg-neutral-900 rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.round((indexedTotal / Math.max(photos.length, 1)) * 100)}%`,
                      }}
                    />
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleIndexUnindexed()}
                  disabled={unindexedCount === 0 || isIndexingRunning}
                  className="btn-primary text-xs py-1.5 px-3 tabular-nums"
                >
                  <ScanFace className="w-3.5 h-3.5" />
                  Index new ({unindexedCount})
                </button>
                <button
                  type="button"
                  onClick={() => void handleReindexAll()}
                  disabled={photos.length === 0 || isIndexingRunning}
                  className="btn-secondary text-xs py-1.5 px-3"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Re-index all
                </button>
              </div>
            </div>

            {photos.length > 0 && (
              <div className="pt-3 border-t border-neutral-100 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter catalog">
                  {(
                    [
                      { id: 'all', label: `All (${filterCounts.all})` },
                      { id: 'people', label: `People (${filterCounts.people})` },
                      { id: 'groups', label: `Groups 3+ (${filterCounts.groups})` },
                      { id: 'scenery', label: `Scenery (${filterCounts.scenery})` },
                      { id: 'pending', label: `Pending (${filterCounts.pending})` },
                    ] as Array<{ id: CatalogFilter; label: string }>
                  ).map((chip) => {
                    const active = catalogFilter === chip.id;
                    return (
                      <button
                        key={chip.id}
                        type="button"
                        onClick={() => setCatalogFilter(chip.id)}
                        className={`px-3 py-1.5 rounded-full text-xs font-medium tabular-nums transition-all duration-150 ${
                          active
                            ? 'bg-neutral-900 text-white shadow-sm'
                            : 'bg-stone-100/90 text-neutral-600 hover:bg-stone-200/80 hover:text-neutral-900'
                        }`}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                  {selectedAlbum && selectedAlbum.type !== 'PERSON' && (
                    <button
                      type="button"
                      onClick={() => setSelectedAlbum(null)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs bg-[#C85A32]/10 text-[#A84724] border border-[#C85A32]/25 hover:bg-[#C85A32]/15 transition-colors"
                    >
                      <span>Album: {selectedAlbum.name}</span>
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 w-full sm:w-auto">
                  {activePersonAlbum && (
                    <button
                      type="button"
                      onClick={() => setShowFaceBoxes((prev) => !prev)}
                      className={`text-xs py-1.5 px-2.5 rounded-lg border inline-flex items-center gap-1.5 transition-colors shrink-0 ${
                        showFaceBoxes
                          ? 'bg-neutral-900 border-neutral-900 text-white'
                          : 'bg-white border-neutral-200 text-neutral-700 hover:border-neutral-300'
                      }`}
                    >
                      {showFaceBoxes ? (
                        <Eye className="w-3.5 h-3.5" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5" />
                      )}
                      Reticles
                    </button>
                  )}
                  <div className="relative flex-1 sm:w-48">
                    <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter filename..."
                      className="input-field pl-8 py-1.5 text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedIds(
                        selectedIds.size === displayedPhotos.length && displayedPhotos.length > 0
                          ? new Set()
                          : new Set(displayedPhotos.map((p) => p.id))
                      )
                    }
                    className="btn-secondary text-xs py-1.5 px-3 tabular-nums shrink-0"
                    title="Tip: Shift+Click thumbnails to select a range"
                  >
                    <CheckSquare className="w-3.5 h-3.5" />
                    {selectedIds.size === displayedPhotos.length && displayedPhotos.length > 0
                      ? 'Clear'
                      : `Select all (${displayedPhotos.length})`}
                  </button>
                </div>
              </div>
            )}
          </div>

          {photos.length > 0 && (indexedTotal > 0 || personAlbums.length > 0) && (
            <PeopleFilterBar
              albums={smartAlbums}
              mediaToken={mediaToken}
              totalPhotoCount={photos.length}
              selectedPersonId={activePersonAlbum?.id ?? null}
              onSelectPerson={(album) => setSelectedAlbum(album)}
              filterMode={peopleFilterMode}
              onFilterModeChange={setPeopleFilterMode}
              selectedPhotoIds={selectedIds}
              onToggleSelectPersonPhotos={(ids) =>
                setSelectedIds((prev) => {
                  const next = new Set(prev);
                  const allIn = ids.length > 0 && ids.every((id) => next.has(id));
                  for (const id of ids) {
                    if (allIn) next.delete(id);
                    else next.add(id);
                  }
                  return next;
                })
              }
              onSelectMatchedPhotos={(ids) => setSelectedIds(new Set(ids))}
              onGenerate={async () => {
                setGeneratingAlbums(true);
                setActionError(null);
                try {
                  await api.albums.generate(occasion.id);
                  await queryClient.invalidateQueries({ queryKey: ['occasion-albums', occasionId] });
                } catch (err) {
                  setActionError(
                    err instanceof Error ? err.message : 'Unable to generate smart albums'
                  );
                } finally {
                  setGeneratingAlbums(false);
                }
              }}
              onRename={async (albumId, name) => {
                await api.albums.rename(occasion.id, albumId, name);
                await queryClient.invalidateQueries({ queryKey: ['occasion-albums', occasionId] });
              }}
              generating={generatingAlbums}
            />
          )}

          {displayedPhotos.length === 0 ? (
            <div className="surface-well p-12 text-center space-y-2 text-xs text-neutral-500">
              <p>
                {photos.length === 0
                  ? 'No photos uploaded yet. Drop images above to populate the catalog.'
                  : 'No photos match this filter.'}
              </p>
              {photos.length > 0 && (catalogFilter !== 'all' || searchQuery || selectedAlbum) && (
                <button
                  type="button"
                  onClick={() => {
                    setCatalogFilter('all');
                    setSearchQuery('');
                    setSelectedAlbum(null);
                  }}
                  className="btn-secondary text-xs py-1.5 px-3"
                >
                  Reset filters
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
              {displayedPhotos.map((photo, index) => {
                const live = serverJobByPhotoId.get(photo.id);
                const isSelected = selectedIds.has(photo.id);
                const isPersonMatch = activePersonAlbum
                  ? activePersonPhotoIds.has(photo.id)
                  : true;
                const dimUnmatched = Boolean(
                  activePersonAlbum && peopleFilterMode === 'highlight' && !isPersonMatch
                );
                const rawPersonBox =
                  activePersonAlbum && isPersonMatch
                    ? activePersonAlbum.faceBoxesByPhoto?.[photo.id] ?? photo.faces?.[0]
                    : undefined;
                const projectedFace = projectFaceBoxToObjectCover(
                  rawPersonBox,
                  photo.width,
                  photo.height,
                  1
                );
                const personConfidence =
                  activePersonAlbum && isPersonMatch
                    ? activePersonAlbum.confidenceByPhoto?.[photo.id]
                    : undefined;
                const statusLabel =
                  live?.status === 'RUNNING'
                    ? 'Indexing…'
                    : live?.status === 'QUEUED'
                    ? 'Queued'
                    : live?.status === 'FAILED' && !photo.faceProcessed
                    ? 'Retry'
                    : photo.faceProcessed
                    ? photo.faceCount === 0
                      ? 'Scenery'
                      : `${photo.faceCount} ${photo.faceCount === 1 ? 'person' : 'people'}`
                    : 'Pending';

                return (
                  <div
                    key={photo.id}
                    className={`group rounded-2xl border overflow-hidden bg-white transition-all duration-200 ${
                      isSelected
                        ? 'border-neutral-900 ring-2 ring-neutral-900/15 shadow-sm'
                        : activePersonAlbum && isPersonMatch
                        ? 'border-neutral-900/70 ring-1 ring-neutral-900/10 shadow-sm'
                        : 'border-neutral-200/90 hover:border-neutral-300'
                    } ${dimUnmatched ? 'opacity-30 grayscale contrast-75 hover:opacity-70' : ''}`}
                  >
                    <div className="relative aspect-square bg-stone-100 overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setLightboxPhoto(photo)}
                        className="block w-full h-full cursor-zoom-in"
                      >
                        <img
                          src={resolveMediaUrl(photo.thumbnailUrl, mediaToken)}
                          alt={photo.fileName}
                          style={
                            projectedFace
                              ? { objectPosition: projectedFace.objectPosition }
                              : undefined
                          }
                          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                          loading="lazy"
                        />
                      </button>

                      {showFaceBoxes && projectedFace && (
                        <FaceReticleBox box={projectedFace} tone="white" animated={true} />
                      )}

                      {typeof personConfidence === 'number' && (
                        <span className="absolute bottom-2.5 right-2.5 text-[10px] font-mono tabular-nums px-2 py-0.5 rounded-full bg-neutral-950/85 backdrop-blur-sm text-white border border-white/15 shadow-sm">
                          {personConfidence}% match
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={(e) => toggleSelect(photo.id, index, e.shiftKey)}
                        title="Click to select (Shift+Click for range)"
                        className={`absolute top-2.5 left-2.5 w-6 h-6 rounded-md border flex items-center justify-center text-xs transition-all duration-150 ${
                          isSelected
                            ? 'bg-neutral-900 border-neutral-900 text-white shadow-sm'
                            : 'bg-white/90 backdrop-blur-sm border-neutral-300 text-transparent hover:border-neutral-800 opacity-85 group-hover:opacity-100'
                        }`}
                        aria-label={`Select ${photo.fileName}`}
                      >
                        ✓
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteSingle(photo.id)}
                        className="absolute top-2.5 right-2.5 p-1.5 rounded-md bg-white/90 backdrop-blur-sm text-neutral-600 hover:text-red-600 border border-neutral-200/90 opacity-0 group-hover:opacity-100 transition-opacity duration-150"
                        title="Delete photo"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
                      <span className="truncate text-neutral-600">{photo.fileName}</span>
                      <span
                        className={`shrink-0 px-1.5 py-0.5 rounded-md font-mono text-[10px] tabular-nums inline-flex items-center gap-1 ${
                          live?.status === 'RUNNING'
                            ? 'bg-amber-50 text-amber-800 border border-amber-200/70'
                            : live?.status === 'QUEUED'
                            ? 'bg-stone-100 text-neutral-600'
                            : live?.status === 'FAILED' && !photo.faceProcessed
                            ? 'bg-red-50 text-red-600'
                            : photo.faceProcessed
                            ? 'bg-stone-100 text-neutral-800 font-medium'
                            : 'text-neutral-400'
                        }`}
                      >
                        {live?.status === 'RUNNING' && (
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                        )}
                        {statusLabel}
                      </span>
                    </div>
                    <div className="px-3 pb-2.5">
                      <PhotoReactionsBar
                        photoId={photo.id}
                        summary={reactionOverrides[photo.id] ?? photo.reactionSummary}
                        useAuth={true}
                        compact={true}
                        onSummaryUpdated={(pid, next) =>
                          setReactionOverrides((prev) => ({ ...prev, [pid]: next }))
                        }
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {selectedIds.size > 0 && (
            <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 max-w-[92vw] bg-neutral-900 text-white rounded-full shadow-2xl border border-white/15 px-4 py-2 flex items-center gap-3 text-xs">
              <span className="font-medium tabular-nums pl-1 whitespace-nowrap">
                {selectedIds.size} selected
              </span>
              <div className="h-4 w-px bg-white/15" />
              <button
                type="button"
                onClick={handleDownloadSelected}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white text-neutral-900 font-medium hover:bg-stone-100 transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Download ZIP
              </button>
              <button
                type="button"
                onClick={handleBulkDelete}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-red-500/20 text-red-200 hover:bg-red-500/30 transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="p-1 rounded-full text-neutral-400 hover:text-white transition-colors"
                aria-label="Clear selection"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          </>
        )}
      </div>

      {activeTab === 'albums' && (
        <SmartAlbumsSection
          albums={albumsQuery.data ?? []}
          mediaToken={mediaToken}
          indexedPhotoCount={photos.filter((p) => p.faceProcessed).length}
          selectedAlbumId={selectedAlbum?.id ?? null}
          onSelectAlbum={(album) => {
            setSelectedAlbum(album);
            if (album) setActiveTab('catalog');
          }}
          onGenerate={async () => {
            setGeneratingAlbums(true);
            setActionError(null);
            try {
              await api.albums.generate(occasion.id);
              await queryClient.invalidateQueries({ queryKey: ['occasion-albums', occasionId] });
            } catch (err) {
              setActionError(
                err instanceof Error ? err.message : 'Unable to generate smart albums'
              );
            } finally {
              setGeneratingAlbums(false);
            }
          }}
          onRename={async (albumId, name) => {
            await api.albums.rename(occasion.id, albumId, name);
            await queryClient.invalidateQueries({ queryKey: ['occasion-albums', occasionId] });
          }}
          generating={generatingAlbums}
        />
      )}

      {activeTab === 'group' && (
        <div className="space-y-6">
          {occasion.circleId && rsvpsQuery.data && (
            <section className="surface-card p-5 space-y-3">
              <div>
                <h2 className="text-sm font-display font-semibold text-neutral-900">
                  Group Invitations & Attending Guests
                </h2>
                <p className="text-xs text-neutral-500 mt-0.5">
                  Everyone in {occasion.circleName || 'this group'} was invited automatically when
                  this occasion was created.
                </p>
              </div>
              <OccasionRsvpWidget occasionId={occasion.id} rsvp={rsvpsQuery.data} />
            </section>
          )}
          <OccasionGroupPanel
            occasionId={occasion.id}
            occasionDate={occasion.date}
            accentColor={occasion.accentColor}
            isOwner={occasion.isOwner}
            circleId={occasion.circleId}
            circleName={occasion.circleName}
          />
        </div>
      )}

      {activeTab === 'branding' && (
        <div className="grid md:grid-cols-12 gap-6">
          <div className="md:col-span-5 surface-card p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
              <div className="flex items-center gap-2">
                <QrCode className="w-4 h-4 text-neutral-700" />
                <h2 className="text-sm font-display font-semibold text-neutral-900">
                  Live Venue Standee Preview
                </h2>
              </div>
              <span className="badge-mono">{occasion.accessCode}</span>
            </div>

            {qrQuery.data ? (
              <div className="space-y-4">
                {/* Live-reactive printable venue standee mockup */}
                <div className="rounded-2xl border border-neutral-200/90 bg-[#FCFBF9] overflow-hidden shadow-sm print:shadow-none">
                  <div className="h-2 w-full" style={{ backgroundColor: accentColor }} />
                  <div className="p-5 text-center space-y-3.5">
                    <div className="flex flex-col items-center gap-1.5">
                      <BrandMark
                        logoUrl={occasion.logoUrl}
                        name={brandName || occasion.name}
                        accentColor={accentColor}
                        size="md"
                      />
                      {brandName.trim() && (
                        <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-neutral-500">
                          {brandName}
                        </p>
                      )}
                      <h3 className="text-lg font-display font-bold text-neutral-900 leading-tight">
                        {occasion.name}
                      </h3>
                      <p className="text-[11px] text-neutral-500 tabular-nums">
                        {formatEventDate(previewBaseIso)}
                        {previewExpiresIso && ` · Open until ${formatEventDate(previewExpiresIso)}`}
                      </p>
                    </div>

                    <div className="inline-flex flex-col items-center p-3 rounded-xl bg-white border border-neutral-200/90 shadow-xs">
                      <img
                        src={qrQuery.data.qrDataUrl}
                        alt="Gallery QR Code"
                        className="w-40 h-40 rounded"
                      />
                    </div>

                    <div className="space-y-1">
                      <p className="text-xs font-medium text-neutral-800">
                        Scan with your phone camera to find your photos
                      </p>
                      <p className="text-[11px] text-neutral-500">
                        {photographerBio.trim() ||
                          `Or visit the gallery page and enter code ${occasion.accessCode}`}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    readOnly
                    value={qrQuery.data.guestUrl}
                    aria-label="Guest gallery URL"
                    className="input-field font-mono text-[11px] text-neutral-600 bg-stone-50"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(qrQuery.data!.guestUrl);
                      setCopiedGuestUrl(true);
                      setTimeout(() => setCopiedGuestUrl(false), 1600);
                    }}
                    className="btn-secondary text-xs py-2 px-3 shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    {copiedGuestUrl ? 'Copied' : 'Copy'}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <a
                    href={qrQuery.data.qrDataUrl}
                    download={`${occasion.accessCode}-qr.png`}
                    className="btn-secondary text-xs"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download QR PNG
                  </a>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="btn-primary text-xs"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print table card
                  </button>
                </div>
              </div>
            ) : (
              <div className="surface-well p-10 text-center text-xs text-neutral-400 font-mono">
                Generating venue QR card...
              </div>
            )}
          </div>

          <form
            onSubmit={handleSaveBranding}
            className="md:col-span-7 surface-card p-6 space-y-5"
          >
            <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
              <h2 className="text-sm font-display font-semibold text-neutral-900">
                Studio Identity & Projector Settings
              </h2>
              <span
                className="w-3 h-3 rounded-full border border-neutral-200"
                style={{ backgroundColor: accentColor }}
                aria-hidden="true"
              />
            </div>

            {!occasion.isOwner && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2.5">
                Only occasion owners can edit branding or slideshow settings.
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3.5">
              <BrandMark
                logoUrl={occasion.logoUrl}
                name={brandName || occasion.name}
                accentColor={accentColor}
                size="lg"
              />
              {occasion.isOwner && (
                <div className="flex flex-wrap items-center gap-2">
                  <label className="btn-secondary text-xs py-1.5 px-3 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    Upload Logo (PNG/WebP)
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleLogoFileChange}
                      className="hidden"
                    />
                  </label>
                  {occasion.logoUrl && (
                    <button
                      type="button"
                      onClick={async () => {
                        await api.occasions.deleteLogo(occasion.id);
                        await queryClient.invalidateQueries({ queryKey: ['occasion', occasionId] });
                      }}
                      className="btn-danger text-xs py-1.5 px-3"
                    >
                      Remove Logo
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="label">Studio Name</label>
                <input
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  disabled={!occasion.isOwner}
                  className="input-field"
                />
              </div>
              <div>
                <label className="label">Accent Color</label>
                <div className="flex gap-2">
                  <input
                    type="color"
                    value={accentColor}
                    onChange={(e) => setAccentColor(e.target.value)}
                    disabled={!occasion.isOwner}
                    className="h-9 w-11 rounded-lg border border-neutral-200 p-0.5 bg-white cursor-pointer"
                  />
                  <input
                    value={accentColor}
                    onChange={(e) => setAccentColor(e.target.value)}
                    disabled={!occasion.isOwner}
                    className="input-field font-mono"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="label">Photographer Bio</label>
              <input
                value={photographerBio}
                onChange={(e) => setPhotographerBio(e.target.value)}
                disabled={!occasion.isOwner}
                className="input-field"
              />
            </div>

            <div className="border-t border-neutral-100 pt-4 space-y-4">
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="edit-occ-date" className="label">
                    Event Date
                  </label>
                  <input
                    id="edit-occ-date"
                    type="date"
                    value={eventDateInput}
                    onChange={(e) => setEventDateInput(e.target.value)}
                    disabled={!occasion.isOwner}
                    className="input-field font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="edit-occ-time" className="label">
                    Planned Time
                  </label>
                  <input
                    id="edit-occ-time"
                    type="time"
                    value={eventTimeInput}
                    onChange={(e) => setEventTimeInput(e.target.value)}
                    disabled={!occasion.isOwner}
                    className="input-field font-mono"
                  />
                </div>
              </div>
              <DurationPicker
                eventDate={previewBaseIso}
                value={durationDays}
                onChange={setDurationDays}
                disabled={!occasion.isOwner}
                idPrefix="edit-occ-duration"
              />
              <LocationAutocompleteInput
                id="edit-occ-venue"
                value={venue}
                onChange={setVenue}
                disabled={!occasion.isOwner}
              />
            </div>

            <div className="surface-well p-3.5 flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-neutral-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={slideshowEnabled}
                  onChange={(e) => setSlideshowEnabled(e.target.checked)}
                  disabled={!occasion.isOwner}
                  className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900"
                />
                Enable Live Projector Slideshow
              </label>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-neutral-500">Interval (s)</span>
                <input
                  type="number"
                  min={2}
                  max={30}
                  value={slideshowInterval}
                  onChange={(e) => setSlideshowInterval(Number(e.target.value) || 5)}
                  disabled={!occasion.isOwner}
                  className="input-field w-20 font-mono tabular-nums"
                />
              </div>
            </div>

            {occasion.isOwner && (
              <div className="pt-1">
                <button type="submit" disabled={savingBrand} className="btn-primary">
                  {savingBrand ? 'Saving...' : 'Save Studio Settings'}
                </button>
              </div>
            )}
          </form>
        </div>
      )}

      {activeTab === 'team' && (
        <div className="surface-card p-6 space-y-5">
          <div className="border-b border-neutral-100 pb-4">
            <h2 className="text-base font-display font-semibold text-neutral-900">
              Multi-Photographer Team
            </h2>
            <p className="text-xs text-neutral-500 mt-0.5">
              Invite second shooters to upload and index directly into this occasion.
            </p>
          </div>

          {occasion.isOwner && (
            <form onSubmit={handleInviteCollaborator} className="flex flex-wrap gap-2">
              <input
                type="email"
                required
                placeholder="photographer@studio.com"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                className="input-field flex-1 min-w-[220px]"
              />
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as 'EDITOR' | 'OWNER')}
                className="input-field w-32 font-mono"
              >
                <option value="EDITOR">EDITOR</option>
                <option value="OWNER">OWNER</option>
              </select>
              <button type="submit" className="btn-primary">
                <UserPlus className="w-3.5 h-3.5" />
                Send Invite
              </button>
            </form>
          )}

          <div className="divide-y divide-neutral-100">
            {(collaboratorsQuery.data ?? []).length === 0 ? (
              <p className="text-xs text-neutral-400 py-6 text-center">
                No collaborators invited yet.
              </p>
            ) : (
              (collaboratorsQuery.data ?? []).map((collab) => (
                <div
                  key={collab.id}
                  className="py-3.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5">
                    <p className="font-medium text-neutral-900">
                      {collab.userName || collab.invitedEmail}
                    </p>
                    <p className="font-mono text-neutral-500 flex flex-wrap items-center gap-2">
                      <span>{collab.invitedEmail}</span>
                      <span className="badge-mono text-[10px] py-0">{collab.role}</span>
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded font-mono ${
                          collab.status === 'ACCEPTED'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80'
                            : 'bg-amber-50 text-amber-700 border border-amber-200/80'
                        }`}
                      >
                        {collab.status}
                      </span>
                    </p>
                  </div>
                  {occasion.isOwner && (
                    <button
                      type="button"
                      onClick={async () => {
                        await api.occasions.removeCollaborator(occasion.id, collab.id);
                        await queryClient.invalidateQueries({
                          queryKey: ['occasion-collaborators', occasionId],
                        });
                      }}
                      className="btn-danger text-xs py-1 px-2.5"
                    >
                      Remove
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {activeTab === 'analytics' && analyticsQuery.data && (
        <AnalyticsPanel analytics={analyticsQuery.data} />
      )}

      {lightboxPhoto && (
        <div
          className="fixed inset-0 z-50 bg-neutral-950/95 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxPhoto(null)}
        >
          <div className="max-w-5xl w-full space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-white text-xs bg-white/5 border border-white/10 rounded-lg px-4 py-2.5">
              <div className="flex items-center gap-3 min-w-0">
                <span className="truncate font-mono tabular-nums">
                  {lightboxPhoto.fileName} ({formatBytes(lightboxPhoto.fileSize)})
                </span>
                {displayedPhotos.length > 1 && (
                  <span className="text-neutral-400 font-mono tabular-nums shrink-0">
                    {displayedPhotos.findIndex((p) => p.id === lightboxPhoto.id) + 1} of{' '}
                    {displayedPhotos.length}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {(lightboxPhoto.faces?.length ?? 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowFaceBoxes((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                      showFaceBoxes
                        ? 'bg-[#C85A32] text-white'
                        : 'bg-white/10 text-neutral-200 hover:bg-white/20'
                    }`}
                  >
                    {showFaceBoxes ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    Face boxes ({lightboxPhoto.faces?.length})
                  </button>
                )}
                {displayedPhotos.length > 1 && (
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        const idx = displayedPhotos.findIndex((p) => p.id === lightboxPhoto.id);
                        const prev =
                          displayedPhotos[
                            (idx - 1 + displayedPhotos.length) % displayedPhotos.length
                          ];
                        if (prev) setLightboxPhoto(prev);
                      }}
                      className="p-1.5 rounded-md bg-white/10 hover:bg-white/20 transition-colors"
                      aria-label="Previous photo"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const idx = displayedPhotos.findIndex((p) => p.id === lightboxPhoto.id);
                        const next = displayedPhotos[(idx + 1) % displayedPhotos.length];
                        if (next) setLightboxPhoto(next);
                      }}
                      className="p-1.5 rounded-md bg-white/10 hover:bg-white/20 transition-colors"
                      aria-label="Next photo"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setLightboxPhoto(null)}
                  className="p-1.5 rounded-md bg-white/10 hover:bg-white/20 transition-colors"
                  aria-label="Close lightbox"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="relative flex items-center justify-center min-h-[240px]">
              <div className="relative inline-block rounded-lg overflow-hidden bg-neutral-900/70">
                <img
                  key={lightboxPhoto.id}
                  src={resolveDisplayMediaUrl(lightboxPhoto.serveUrl, mediaToken)}
                  alt={lightboxPhoto.fileName}
                  width={lightboxPhoto.width ?? undefined}
                  height={lightboxPhoto.height ?? undefined}
                  onError={(e) => {
                    if (e.currentTarget.dataset.fallbackUsed) return;
                    e.currentTarget.dataset.fallbackUsed = '1';
                    e.currentTarget.src = resolveMediaUrl(lightboxPhoto.thumbnailUrl, mediaToken);
                  }}
                  className="block max-h-[78vh] max-w-[92vw] w-auto h-auto rounded-lg object-contain"
                />
                {showFaceBoxes &&
                  (lightboxPhoto.faces ?? []).map((face, idx) => {
                    const personMatchedBox = activePersonAlbum?.faceBoxesByPhoto?.[lightboxPhoto.id];
                    const isActivePersonFace =
                      Boolean(personMatchedBox) &&
                      Math.abs(face.x - personMatchedBox!.x) < 0.03 &&
                      Math.abs(face.y - personMatchedBox!.y) < 0.03;
                    return (
                      <FaceReticleBox
                        key={`${lightboxPhoto.id}-face-${idx}`}
                        box={{
                          leftPct: Math.max(0, Math.min(1, face.x)) * 100,
                          topPct: Math.max(0, Math.min(1, face.y)) * 100,
                          widthPct: Math.max(0.02, Math.min(1, face.width)) * 100,
                          heightPct: Math.max(0.02, Math.min(1, face.height)) * 100,
                        }}
                        tone={isActivePersonFace ? 'accent' : 'white'}
                        label={
                          isActivePersonFace && activePersonAlbum
                            ? `${activePersonAlbum.confidenceByPhoto?.[lightboxPhoto.id] ?? 99}% ${activePersonAlbum.name}`
                            : `Face ${idx + 1}`
                        }
                        animated={isActivePersonFace}
                      />
                    );
                  })}
              </div>
            </div>

            <div className="flex justify-center">
              <PhotoReactionsBar
                photoId={lightboxPhoto.id}
                summary={reactionOverrides[lightboxPhoto.id] ?? lightboxPhoto.reactionSummary}
                useAuth={true}
                variant="dark"
                onSummaryUpdated={(pid, next) =>
                  setReactionOverrides((prev) => ({ ...prev, [pid]: next }))
                }
              />
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
