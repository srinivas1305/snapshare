import {
  ApiError,
  type GroupGalleryPhotoItem,
  type PhotoReactionSummary,
  type SmartAlbumPublic,
} from '@snapshare/api-client';
import { formatEventDate } from '@snapshare/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  BellOff,
  CalendarClock,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  Heart,
  Images,
  Lock,
  MessageCircle,
  ScanFace,
  Search,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import BrandMark from '@/components/BrandMark';
import DeliveryPanel from '@/components/DeliveryPanel';
import {
  FaceReticleBox,
  projectFaceBoxToObjectCover,
} from '@/components/FaceReticleBox';
import FaceScanSection from '@/components/FaceScanSection';
import GroupChatPanel from '@/components/GroupChatPanel';
import OccasionRsvpWidget from '@/components/OccasionRsvpWidget';
import PeopleFilterBar, { type PeopleFilterMode } from '@/components/PeopleFilterBar';
import PhotoReactionsBar from '@/components/PhotoReactionsBar';
import VenueLocationCard from '@/components/VenueLocationCard';
import { api, resolveDisplayMediaUrl, resolveMediaUrl, triggerBlobDownload } from '@/lib/api';

type GroupTab = 'all' | 'scan' | 'chat';

export default function GroupGalleryPage() {
  const { occasionId = '' } = useParams();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const deliveryRef = useRef<HTMLDivElement>(null);

  const requestedTab = searchParams.get('tab');
  const initialTab: GroupTab =
    requestedTab === 'chat' ? 'chat' : requestedTab === 'scan' ? 'scan' : 'all';

  const [tab, setTab] = useState<GroupTab>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [likedOnly, setLikedOnly] = useState(false);
  const [selectedPersonId, setSelectedPersonId] = useState<string | null>(null);
  const [peopleFilterMode, setPeopleFilterMode] = useState<PeopleFilterMode>('highlight');
  const [showFaceBoxes, setShowFaceBoxes] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [downloading, setDownloading] = useState(false);
  const [lightboxPhoto, setLightboxPhoto] = useState<GroupGalleryPhotoItem | null>(null);
  const [reactionOverrides, setReactionOverrides] = useState<Record<string, PhotoReactionSummary>>(
    {}
  );
  const [liveMessageCount, setLiveMessageCount] = useState<number | null>(null);
  const [localMuted, setLocalMuted] = useState<boolean | null>(null);
  const [togglingMute, setTogglingMute] = useState(false);
  const lastClickedIdxRef = useRef<number | null>(null);

  useEffect(() => {
    if (requestedTab === 'chat') setTab('chat');
    else if (requestedTab === 'scan') setTab('scan');
  }, [requestedTab]);

  const galleryQuery = useQuery({
    queryKey: ['group-gallery', occasionId],
    queryFn: () => api.groups.getGallery(occasionId),
    enabled: Boolean(occasionId),
    retry: (failureCount, err) =>
      !(err instanceof ApiError && err.status >= 400 && err.status < 500) && failureCount < 2,
  });

  const group = galleryQuery.data;
  const photos = group?.photos ?? [];
  const smartAlbums = group?.smartAlbums ?? [];
  const personAlbums = useMemo(
    () => smartAlbums.filter((a) => a.type === 'PERSON' && a.photoCount > 0),
    [smartAlbums]
  );
  const selectedPerson: SmartAlbumPublic | null = useMemo(
    () => personAlbums.find((a) => a.id === selectedPersonId) ?? null,
    [personAlbums, selectedPersonId]
  );
  const selectedPersonPhotoIds = useMemo(
    () => new Set(selectedPerson?.photoIds ?? []),
    [selectedPerson]
  );
  const muted = localMuted ?? Boolean(group?.notificationsMuted);

  useEffect(() => {
    if (group?.notificationsMuted !== undefined) {
      setLocalMuted(group.notificationsMuted);
    }
  }, [group?.notificationsMuted]);

  const handleToggleMute = async () => {
    const nextMuted = !muted;
    setTogglingMute(true);
    setLocalMuted(nextMuted);
    try {
      const res = await api.groups.setNotificationPreference(occasionId, nextMuted);
      setLocalMuted(res.muted);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['group-gallery', occasionId] }),
        queryClient.invalidateQueries({ queryKey: ['group-chat', occasionId] }),
        queryClient.invalidateQueries({ queryKey: ['notifications'] }),
      ]);
    } catch {
      setLocalMuted(!nextMuted);
    } finally {
      setTogglingMute(false);
    }
  };

  const summaryFor = (photo: GroupGalleryPhotoItem): PhotoReactionSummary | undefined =>
    reactionOverrides[photo.id] ?? photo.reactionSummary;

  const filteredPhotos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return photos.filter((p) => {
      if (selectedPerson && peopleFilterMode === 'only' && !selectedPersonPhotoIds.has(p.id)) {
        return false;
      }
      if (likedOnly && ((reactionOverrides[p.id] ?? p.reactionSummary)?.totalCount ?? 0) === 0) {
        return false;
      }
      if (q && !p.fileName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [
    photos,
    searchQuery,
    likedOnly,
    reactionOverrides,
    selectedPerson,
    peopleFilterMode,
    selectedPersonPhotoIds,
  ]);

  useEffect(() => {
    lastClickedIdxRef.current = null;
  }, [searchQuery, likedOnly, tab, selectedPersonId, peopleFilterMode]);

  useEffect(() => {
    if (!lightboxPhoto || filteredPhotos.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxPhoto(null);
        return;
      }
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const idx = filteredPhotos.findIndex((p) => p.id === lightboxPhoto.id);
      if (idx === -1) return;
      const step = e.key === 'ArrowRight' ? 1 : -1;
      const next = filteredPhotos[(idx + step + filteredPhotos.length) % filteredPhotos.length];
      if (next) setLightboxPhoto(next);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxPhoto, filteredPhotos]);

  const toggleSelect = (photoId: string, index: number, shiftKey = false) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (shiftKey && lastClickedIdxRef.current !== null && filteredPhotos.length > 0) {
        const start = Math.min(lastClickedIdxRef.current, index);
        const end = Math.max(lastClickedIdxRef.current, index);
        for (let i = start; i <= end; i += 1) {
          const item = filteredPhotos[i];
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

  const handleDownload = async (photoIds: string[]) => {
    if (!group || photoIds.length === 0) return;
    setDownloading(true);
    try {
      const res = await api.gallery.download(group.accessCode, { photoIds }, true);
      triggerBlobDownload(res.blob, res.fileName);
    } finally {
      setDownloading(false);
    }
  };

  if (galleryQuery.isLoading) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-6 animate-pulse">
        <div className="surface-card p-6 h-28" />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
          {[1, 2, 3, 4].map((slot) => (
            <div key={slot} className="surface-card aspect-square" />
          ))}
        </div>
      </div>
    );
  }

  if (!group) {
    const err = galleryQuery.error;
    const isExpired = err instanceof ApiError && err.status === 410;
    const isForbidden = err instanceof ApiError && err.status === 403;

    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <div className="surface-card p-8 text-center space-y-3">
          <div className="w-11 h-11 rounded-full bg-stone-100 border border-neutral-200 text-neutral-700 flex items-center justify-center mx-auto">
            {isExpired ? <CalendarClock className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
          </div>
          <h1 className="text-xl font-display font-bold text-neutral-900">
            {isExpired
              ? 'Group gallery expired'
              : isForbidden
              ? 'Host approval required'
              : 'Group gallery unavailable'}
          </h1>
          <p className="text-xs text-neutral-500 max-w-sm mx-auto leading-relaxed">
            {isExpired
              ? 'Guest access to this occasion ended after its scheduled window.'
              : isForbidden
              ? 'Your join request must be accepted by the occasion creator before you can view all photos.'
              : 'This occasion group could not be loaded.'}
          </p>
          <div className="pt-1">
            <Link to="/dashboard" className="btn-secondary">
              Back to dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative overflow-x-clip">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(ellipse_at_top,rgba(200,90,50,0.09),transparent_70%)]"
        aria-hidden="true"
      />
      <div className="relative max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10 pb-24 space-y-6">
        <header className="surface-card overflow-hidden shadow-[0_24px_60px_-28px_rgba(24,20,16,0.16)]">
          <div className="h-1.5 w-full" style={{ backgroundColor: group.accentColor }} />
          <div className="p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <BrandMark
              logoUrl={group.logoUrl}
              name={group.brandName || group.name}
              accentColor={group.accentColor}
              size="lg"
            />
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                {group.brandName && <span className="section-kicker">{group.brandName}</span>}
                {group.circleId && (
                  <Link
                    to={`/circles/${group.circleId}`}
                    className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-stone-100 text-neutral-800 border border-neutral-200 hover:border-neutral-300"
                  >
                    Group · {group.circleName || 'Back to group'}
                  </Link>
                )}
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                  {group.membership ? `Joined as ${group.membership.requestedName}` : 'Group access'}
                </span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-display font-bold text-neutral-900 truncate">
                {group.name}
              </h1>
              <p className="text-xs text-neutral-500 tabular-nums">
                {formatEventDate(group.date)} · {group.photoCount} occasion photos
                {group.expiresAt ? ` · Open until ${formatEventDate(group.expiresAt)}` : ''}
              </p>
            </div>
          </div>

          <div className="inline-flex flex-wrap rounded-xl border border-neutral-200 bg-stone-50 p-1 text-xs">
            <button
              type="button"
              onClick={() => setTab('all')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg transition-all duration-150 ${
                tab === 'all'
                  ? 'bg-neutral-900 text-white font-medium shadow-xs'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              <Images className="w-3.5 h-3.5" />
              All photos ({photos.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('scan')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg transition-all duration-150 ${
                tab === 'scan'
                  ? 'bg-neutral-900 text-white font-medium shadow-xs'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              <ScanFace className="w-3.5 h-3.5" />
              Find my photos
            </button>
            {group.circleId ? (
              <Link
                to={`/circles/${group.circleId}?tab=chat`}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-neutral-700 hover:text-neutral-900 hover:bg-white transition-all duration-150"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                {group.circleName ? `Chat in ${group.circleName}` : 'Open Group Chat'}
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => setTab('chat')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg transition-all duration-150 tabular-nums ${
                  tab === 'chat'
                    ? 'bg-neutral-900 text-white font-medium shadow-xs'
                    : 'text-neutral-600 hover:text-neutral-900'
                }`}
              >
                <MessageCircle className="w-3.5 h-3.5" />
                Group chat
                {(liveMessageCount ?? group.messageCount ?? 0) > 0 && (
                  <span
                    className={`px-1.5 py-0 rounded-full text-[10px] font-mono ${
                      tab === 'chat'
                        ? 'bg-white/20 text-white'
                        : 'bg-neutral-200/80 text-neutral-700'
                    }`}
                  >
                    {liveMessageCount ?? group.messageCount}
                  </span>
                )}
              </button>
            )}
          </div>
        </div>
        {(group.venueName || group.venueAddress) && (
          <div className="px-5 sm:px-6 pb-4">
            <VenueLocationCard
              venueName={group.venueName}
              venueAddress={group.venueAddress}
              venueLat={group.venueLat}
              venueLng={group.venueLng}
              venuePlaceId={group.venuePlaceId}
              venueMapUrl={group.venueMapUrl}
              variant="card"
            />
          </div>
        )}
        <div className="bg-neutral-950 text-white px-5 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-4 tabular-nums">
            <span className="inline-flex items-center gap-1.5 text-neutral-200">
              <Sparkles className="w-3.5 h-3.5 text-[#FF9B71]" />
              <span>{group.photoCount} Photos</span>
            </span>
            <span className="text-neutral-600">·</span>
            <span className="text-neutral-300">{group.faceProcessedCount} AI-indexed</span>
            {personAlbums.length > 0 && (
              <>
                <span className="text-neutral-600">·</span>
                <span className="text-neutral-300">{personAlbums.length} People clustered</span>
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden md:inline text-[11px] text-neutral-400">
              {muted ? 'Alerts muted' : 'Chat notifications on'}
            </span>
            <button
              type="button"
              disabled={togglingMute}
              onClick={() => void handleToggleMute()}
              aria-pressed={muted}
              className={`text-xs py-1 px-2.5 rounded-lg border inline-flex items-center gap-1.5 transition-colors ${
                muted
                  ? 'bg-amber-500/20 border-amber-400/40 text-amber-200 font-medium'
                  : 'bg-white/10 border-white/15 text-neutral-100 hover:bg-white/15'
              }`}
            >
              {muted ? <BellOff className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
              {muted ? 'Unmute notifications' : 'Mute notifications'}
            </button>
          </div>
        </div>
      </header>

      {group.rsvp && <OccasionRsvpWidget occasionId={group.id} rsvp={group.rsvp} />}

      {tab === 'all' ? (
        <section className="space-y-5">
          {personAlbums.length > 0 && (
            <PeopleFilterBar
              albums={smartAlbums}
              mediaToken={group.mediaToken}
              totalPhotoCount={photos.length}
              selectedPersonId={selectedPersonId}
              onSelectPerson={(album) => setSelectedPersonId(album?.id ?? null)}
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
            />
          )}

          {photos.length > 0 && (
            <div className="surface-card p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[200px] sm:max-w-xs">
                <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter filename..."
                  className="input-field pl-8 py-1.5 text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {selectedPerson && (
                  <button
                    type="button"
                    onClick={() => setShowFaceBoxes((prev) => !prev)}
                    className={`text-xs py-1.5 px-3 rounded-lg border inline-flex items-center gap-1.5 transition-colors ${
                      showFaceBoxes
                        ? 'bg-neutral-900 border-neutral-900 text-white font-medium'
                        : 'bg-white border-neutral-200 text-neutral-700 hover:border-neutral-300'
                    }`}
                  >
                    {showFaceBoxes ? (
                      <Eye className="w-3.5 h-3.5" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5" />
                    )}
                    Face boxes
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setLikedOnly((prev) => !prev)}
                  className={`text-xs py-1.5 px-3 rounded-lg border inline-flex items-center gap-1.5 transition-colors ${
                    likedOnly
                      ? 'bg-rose-50 border-rose-200 text-rose-700 font-medium'
                      : 'bg-white border-neutral-200 text-neutral-700 hover:border-neutral-300'
                  }`}
                >
                  <Heart className={`w-3.5 h-3.5 ${likedOnly ? 'fill-current' : ''}`} />
                  Reacted
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedIds(
                      selectedIds.size === filteredPhotos.length && filteredPhotos.length > 0
                        ? new Set()
                        : new Set(filteredPhotos.map((p) => p.id))
                    )
                  }
                  className="btn-secondary text-xs py-1.5 px-3 tabular-nums"
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  {selectedIds.size === filteredPhotos.length && filteredPhotos.length > 0
                    ? 'Clear selection'
                    : `Select all (${filteredPhotos.length})`}
                </button>
                <button
                  type="button"
                  onClick={() => setTab('scan')}
                  className="btn-secondary text-xs py-1.5 px-3"
                >
                  <ScanFace className="w-3.5 h-3.5" />
                  Scan selfie to filter
                </button>
              </div>
            </div>
          )}

          {filteredPhotos.length === 0 ? (
            <div className="surface-well p-12 text-center text-xs text-neutral-500">
              {photos.length === 0
                ? 'No photos have been uploaded to this occasion yet.'
                : 'No photos match your search.'}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
              {filteredPhotos.map((photo, index) => {
                const isSelected = selectedIds.has(photo.id);
                const isPersonMatch = selectedPerson ? selectedPersonPhotoIds.has(photo.id) : true;
                const dimUnmatched = Boolean(
                  selectedPerson && peopleFilterMode === 'highlight' && !isPersonMatch
                );
                const rawFaceBox =
                  isPersonMatch && selectedPerson
                    ? selectedPerson.faceBoxesByPhoto?.[photo.id]
                    : undefined;
                const projectedFace = projectFaceBoxToObjectCover(
                  rawFaceBox,
                  photo.width,
                  photo.height,
                  1
                );
                const matchConf =
                  isPersonMatch && selectedPerson
                    ? selectedPerson.confidenceByPhoto?.[photo.id]
                    : undefined;

                return (
                  <div
                    key={photo.id}
                    className={`group rounded-2xl border overflow-hidden bg-white transition-all duration-200 ${
                      isSelected
                        ? 'border-neutral-900 ring-2 ring-neutral-900/15 shadow-sm'
                        : selectedPerson && isPersonMatch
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
                          src={resolveMediaUrl(photo.thumbnailUrl, group.mediaToken)}
                          alt={photo.fileName}
                          style={
                            projectedFace
                              ? { objectPosition: projectedFace.objectPosition }
                              : undefined
                          }
                          className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                          loading="lazy"
                        />
                      </button>

                      {showFaceBoxes && projectedFace && (
                        <FaceReticleBox box={projectedFace} tone="white" animated={true} />
                      )}

                      <button
                        type="button"
                        onClick={(e) => toggleSelect(photo.id, index, e.shiftKey)}
                        className={`absolute top-2.5 left-2.5 w-6 h-6 rounded-md border text-xs flex items-center justify-center transition-all duration-150 ${
                          isSelected
                            ? 'bg-neutral-900 border-neutral-900 text-white'
                            : 'bg-white/90 backdrop-blur-sm border-neutral-300 text-transparent hover:border-neutral-700'
                        }`}
                        aria-label={`Select ${photo.fileName}`}
                      >
                        ✓
                      </button>

                      {typeof matchConf === 'number' && (
                        <span className="absolute bottom-2.5 right-2.5 text-[10px] font-mono tabular-nums px-2 py-0.5 rounded-full bg-neutral-950/85 backdrop-blur-sm text-white border border-white/15 shadow-sm">
                          {matchConf}% match
                        </span>
                      )}
                    </div>

                    <div className="px-3 py-2 flex items-center justify-between gap-2 text-[11px] border-t border-neutral-100">
                      <span className="truncate text-neutral-600">{photo.fileName}</span>
                      <button
                        type="button"
                        onClick={() => void handleDownload([photo.id])}
                        className="text-neutral-700 hover:text-neutral-900 font-medium inline-flex items-center gap-1 shrink-0 transition-colors"
                      >
                        <Download className="w-3 h-3" />
                        Save
                      </button>
                    </div>
                    <div className="px-3 pb-2.5">
                      <PhotoReactionsBar
                        photoId={photo.id}
                        summary={summaryFor(photo)}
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
            <>
              <div ref={deliveryRef}>
                <DeliveryPanel
                  accessCode={group.accessCode}
                  photoIds={Array.from(selectedIds)}
                  useAuth={true}
                  accentColor={group.accentColor}
                />
              </div>

              <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 max-w-[94vw] bg-neutral-900 text-white rounded-full shadow-2xl border border-white/15 px-4 py-2 flex items-center gap-2.5 text-xs">
                <span className="font-medium tabular-nums pl-1 whitespace-nowrap">
                  {selectedIds.size} selected
                </span>
                <div className="h-4 w-px bg-white/15" />
                <button
                  type="button"
                  disabled={downloading}
                  onClick={() => void handleDownload(Array.from(selectedIds))}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white text-neutral-900 font-medium hover:bg-stone-100 transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  {downloading ? 'Preparing...' : `Save ZIP (${selectedIds.size})`}
                </button>
                <button
                  type="button"
                  onClick={() => deliveryRef.current?.scrollIntoView({ behavior: 'smooth' })}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  WhatsApp / Email
                </button>
              </div>
            </>
          )}
        </section>
      ) : tab === 'scan' ? (
        <FaceScanSection
          accessCode={group.accessCode}
          accentColor={group.accentColor}
          indexedPhotoCount={group.faceProcessedCount}
          badgeLabel="Group Member Face Search"
          title="Scan your face to search your individual photos"
          description="Take a quick selfie or upload a portrait to pull out the photos in this group that feature you."
          deliveryUseAuth={true}
        />
      ) : group.circleId ? (
        <section className="surface-card p-8 text-center space-y-3">
          <MessageCircle className="w-8 h-8 text-neutral-400 mx-auto" />
          <h2 className="text-base font-display font-semibold text-neutral-900">
            Conversations moved to {group.circleName || 'your Group Chat'}
          </h2>
          <p className="text-xs text-neutral-500 max-w-md mx-auto">
            Your group has one unified chat for everything — talk about outfits, arrivals, photos,
            and RSVP party invites together.
          </p>
          <Link to={`/circles/${group.circleId}?tab=chat`} className="btn-primary inline-flex text-xs">
            Open Group Chat
          </Link>
        </section>
      ) : (
        <GroupChatPanel
          occasionId={occasionId}
          accentColor={group.accentColor}
          onMessageCountChange={setLiveMessageCount}
          onMutedChange={setLocalMuted}
        />
      )}

      {lightboxPhoto && (
        <div
          className="fixed inset-0 z-50 bg-neutral-950/95 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxPhoto(null)}
        >
          <div className="max-w-5xl w-full space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-white text-xs bg-white/5 border border-white/10 rounded-lg px-4 py-2.5">
              <div className="flex items-center gap-3 min-w-0">
                <span className="truncate font-mono tabular-nums">{lightboxPhoto.fileName}</span>
                {filteredPhotos.length > 1 && (
                  <span className="text-neutral-400 font-mono tabular-nums shrink-0">
                    {filteredPhotos.findIndex((p) => p.id === lightboxPhoto.id) + 1} of{' '}
                    {filteredPhotos.length}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {selectedPerson?.faceBoxesByPhoto?.[lightboxPhoto.id] && (
                  <button
                    type="button"
                    onClick={() => setShowFaceBoxes((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                      showFaceBoxes
                        ? 'bg-[#C85A32] text-white'
                        : 'bg-white/10 text-neutral-200 hover:bg-white/20'
                    }`}
                  >
                    {showFaceBoxes ? (
                      <Eye className="w-3.5 h-3.5" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5" />
                    )}
                    {showFaceBoxes ? 'Hide Face Box' : 'Show Face Box'}
                  </button>
                )}
                {filteredPhotos.length > 1 && (
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        const idx = filteredPhotos.findIndex((p) => p.id === lightboxPhoto.id);
                        const prev =
                          filteredPhotos[(idx - 1 + filteredPhotos.length) % filteredPhotos.length];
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
                        const idx = filteredPhotos.findIndex((p) => p.id === lightboxPhoto.id);
                        const next = filteredPhotos[(idx + 1) % filteredPhotos.length];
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
                  onClick={() => void handleDownload([lightboxPhoto.id])}
                  className="px-3 py-1 rounded-md bg-white text-neutral-900 font-sans font-medium hover:bg-stone-100 transition-colors"
                >
                  Download Original
                </button>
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
                  src={resolveDisplayMediaUrl(lightboxPhoto.serveUrl, group.mediaToken)}
                  alt={lightboxPhoto.fileName}
                  width={lightboxPhoto.width ?? undefined}
                  height={lightboxPhoto.height ?? undefined}
                  onError={(e) => {
                    if (e.currentTarget.dataset.fallbackUsed) return;
                    e.currentTarget.dataset.fallbackUsed = '1';
                    e.currentTarget.src = resolveMediaUrl(
                      lightboxPhoto.thumbnailUrl,
                      group.mediaToken
                    );
                  }}
                  className="block max-h-[78vh] max-w-[92vw] w-auto h-auto rounded-lg object-contain"
                />
                {showFaceBoxes &&
                  selectedPerson?.faceBoxesByPhoto?.[lightboxPhoto.id] && (
                    <FaceReticleBox
                      box={{
                        leftPct: selectedPerson.faceBoxesByPhoto[lightboxPhoto.id].x * 100,
                        topPct: selectedPerson.faceBoxesByPhoto[lightboxPhoto.id].y * 100,
                        widthPct: selectedPerson.faceBoxesByPhoto[lightboxPhoto.id].width * 100,
                        heightPct:
                          selectedPerson.faceBoxesByPhoto[lightboxPhoto.id].height * 100,
                      }}
                      tone="accent"
                      label={
                        typeof selectedPerson.confidenceByPhoto?.[lightboxPhoto.id] === 'number'
                          ? `${selectedPerson.confidenceByPhoto[lightboxPhoto.id]}% ${selectedPerson.name}`
                          : selectedPerson.name
                      }
                      animated={true}
                    />
                  )}
              </div>
            </div>
            <div className="flex justify-center">
              <PhotoReactionsBar
                photoId={lightboxPhoto.id}
                summary={summaryFor(lightboxPhoto)}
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
