import type { PhotoPublic, ServerIndexJobItem, SmartAlbumPublic } from '@snapshare/api-client';
import { formatBytes, formatEventDate } from '@snapshare/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  CheckSquare,
  Copy,
  Download,
  ExternalLink,
  Images,
  Palette,
  QrCode,
  RefreshCw,
  ScanFace,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import AnalyticsPanel from '@/components/AnalyticsPanel';
import BrandMark from '@/components/BrandMark';
import PhotoUploader from '@/components/PhotoUploader';
import SmartAlbumsSection from '@/components/SmartAlbumsSection';
import { useServerIndexProgress } from '@/hooks/useServerIndexProgress';
import { api, resolveMediaUrl, triggerBlobDownload } from '@/lib/api';

type StudioTab = 'catalog' | 'albums' | 'branding' | 'team' | 'analytics';

export default function OccasionDetailPage() {
  const { id: occasionId = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<StudioTab>('catalog');
  const [autoIndex, setAutoIndex] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectedAlbum, setSelectedAlbum] = useState<SmartAlbumPublic | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<PhotoPublic | null>(null);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [generatingAlbums, setGeneratingAlbums] = useState(false);

  // Branding & Settings form state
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
  const photos = photosQuery.data?.photos ?? [];
  const mediaToken = photosQuery.data?.mediaToken ?? occasion?.mediaToken ?? null;

  useEffect(() => {
    if (!occasion) return;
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

  const handlePhotoUploaded = useCallback(() => {
    invalidateCatalog();
    if (autoIndex) {
      void api.faces
        .getIndexStatus(occasionId)
        .then((status) => setIndexSnapshot(status))
        .catch(() => {});
    }
  }, [autoIndex, invalidateCatalog, occasionId, setIndexSnapshot]);

  const displayedPhotos = useMemo(() => {
    if (!selectedAlbum) return photos;
    const allowed = new Set(selectedAlbum.photoIds);
    return photos.filter((p) => allowed.has(p.id));
  }, [photos, selectedAlbum]);

  const toggleSelect = (photoId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(photoId)) next.delete(photoId);
      else next.add(photoId);
      return next;
    });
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
      await api.occasions.update(occasion.id, {
        brandName: brandName.trim() || null,
        accentColor,
        photographerBio: photographerBio.trim() || null,
        slideshowEnabled,
        slideshowInterval,
      });
      await queryClient.invalidateQueries({ queryKey: ['occasion', occasionId] });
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

  const tabs: Array<{ id: StudioTab; label: string; icon: typeof Images }> = [
    { id: 'catalog', label: `Catalog (${photos.length})`, icon: Images },
    { id: 'albums', label: 'Smart Albums', icon: Sparkles },
    { id: 'branding', label: 'Branding & QR', icon: Palette },
    { id: 'team', label: 'Collaborators', icon: Users },
    { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  ];

  const unindexedCount = photos.filter((p) => !p.faceProcessed).length;
  const indexedTotal = photosQuery.data?.indexedCount ?? occasion.faceProcessedCount;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
      <div className="surface-card overflow-hidden">
        <div className="h-1 w-full" style={{ backgroundColor: occasion.accentColor }} />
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
              </div>
              <p className="text-xs text-neutral-500 tabular-nums">
                {formatEventDate(occasion.date)} · <span className="font-mono">{occasion.role}</span>{' '}
                · {indexedTotal} of {photos.length} face-indexed
              </p>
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

        <nav
          className="flex items-center gap-1 overflow-x-auto border-t border-neutral-200/80 px-4 sm:px-6 bg-stone-50/60"
          aria-label="Occasion sections"
        >
          {tabs.map(({ id, label, icon: Icon }) => (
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
            </button>
          ))}
        </nav>
      </div>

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

      {activeTab === 'catalog' && (
        <div className="space-y-6">
          <PhotoUploader
            occasionId={occasion.id}
            autoIndex={autoIndex}
            onAutoIndexChange={setAutoIndex}
            onPhotoUploaded={handlePhotoUploaded}
            onUploadBatchFinished={() => invalidateCatalog()}
          />

          <div className="surface-card p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="text-xs space-y-1 flex-1 min-w-[240px]">
              <div className="flex items-center gap-2 font-medium text-neutral-900 tabular-nums">
                <ScanFace className="w-4 h-4 text-neutral-700 shrink-0" />
                <span>
                  {isIndexingRunning && indexSnapshot
                    ? `Server AI indexing: ${indexSnapshot.indexedPhotos}/${indexSnapshot.totalPhotos} done (${
                        indexSnapshot.runningJobs + indexSnapshot.queuedJobs
                      } in queue)...`
                    : indexSnapshot && indexSnapshot.failedJobs > 0
                    ? `${indexSnapshot.indexedPhotos}/${indexSnapshot.totalPhotos} indexed · ${indexSnapshot.failedJobs} failed job${indexSnapshot.failedJobs === 1 ? '' : 's'}`
                    : `${unindexedCount} photo${unindexedCount === 1 ? '' : 's'} pending indexing`}
                </span>
                {sseConnected && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    Live
                  </span>
                )}
              </div>
              {indexSnapshot && indexSnapshot.totalPhotos > 0 && (
                <div className="max-w-md h-1.5 rounded-full bg-stone-100 overflow-hidden">
                  <div
                    className="h-full bg-neutral-900 rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.round(
                        (indexSnapshot.indexedPhotos / indexSnapshot.totalPhotos) * 100
                      )}%`,
                    }}
                  />
                </div>
              )}
              {selectedAlbum && (
                <p className="text-neutral-500 pt-0.5">
                  Filtered by album: <strong className="text-neutral-800">{selectedAlbum.name}</strong>{' '}
                  <span className="font-mono tabular-nums">({displayedPhotos.length})</span>
                </p>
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
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedIds(
                      selectedIds.size === displayedPhotos.length
                        ? new Set()
                        : new Set(displayedPhotos.map((p) => p.id))
                    )
                  }
                  className="btn-secondary text-xs py-1.5 px-3 tabular-nums"
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  {selectedIds.size === displayedPhotos.length && displayedPhotos.length > 0
                    ? 'Clear selection'
                    : `Select all (${displayedPhotos.length})`}
                </button>
                {selectedAlbum && (
                  <button
                    type="button"
                    onClick={() => setSelectedAlbum(null)}
                    className="btn-secondary text-xs py-1.5 px-3"
                  >
                    <X className="w-3.5 h-3.5" />
                    Clear album filter
                  </button>
                )}
              </div>

              {selectedIds.size > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadSelected}
                    className="btn-secondary text-xs py-1.5 px-3 tabular-nums"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download ({selectedIds.size})
                  </button>
                  <button
                    type="button"
                    onClick={handleBulkDelete}
                    className="btn-danger text-xs py-1.5 px-3 tabular-nums"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete selected ({selectedIds.size})
                  </button>
                </div>
              )}
            </div>
          )}

          {displayedPhotos.length === 0 ? (
            <div className="surface-well p-12 text-center text-xs text-neutral-500">
              No photos in this view yet. Upload photos above to populate the catalog.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
              {displayedPhotos.map((photo) => {
                const live = serverJobByPhotoId.get(photo.id);
                const isSelected = selectedIds.has(photo.id);
                return (
                  <div
                    key={photo.id}
                    className={`group rounded-xl border overflow-hidden bg-white transition-all duration-150 ${
                      isSelected
                        ? 'border-neutral-900 ring-2 ring-neutral-900/15'
                        : 'border-neutral-200/90 hover:border-neutral-300'
                    }`}
                  >
                    <div className="relative aspect-square bg-stone-100 overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setLightboxPhoto(photo)}
                        className="block w-full h-full"
                      >
                        <img
                          src={resolveMediaUrl(photo.thumbnailUrl, mediaToken)}
                          alt={photo.fileName}
                          className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                          loading="lazy"
                        />
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleSelect(photo.id)}
                        className={`absolute top-2.5 left-2.5 w-6 h-6 rounded-md border flex items-center justify-center text-xs transition-all duration-150 ${
                          isSelected
                            ? 'bg-neutral-900 border-neutral-900 text-white'
                            : 'bg-white/90 backdrop-blur-sm border-neutral-300 text-transparent hover:border-neutral-700'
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

                    <div className="px-3 py-2.5 flex items-center justify-between gap-2 text-[11px]">
                      <span className="truncate font-mono text-neutral-600">{photo.fileName}</span>
                      <span
                        className={`font-mono shrink-0 px-1.5 py-0.5 rounded tabular-nums ${
                          live?.status === 'RUNNING'
                            ? 'bg-amber-50 text-amber-700'
                            : live?.status === 'QUEUED'
                            ? 'bg-stone-100 text-neutral-600'
                            : live?.status === 'FAILED' && !photo.faceProcessed
                            ? 'bg-red-50 text-red-600'
                            : photo.faceProcessed
                            ? 'bg-stone-100 text-neutral-800 font-medium'
                            : 'text-neutral-400'
                        }`}
                      >
                        {live?.status === 'RUNNING'
                          ? 'Indexing…'
                          : live?.status === 'QUEUED'
                          ? 'Queued'
                          : live?.status === 'FAILED' && !photo.faceProcessed
                          ? 'Failed'
                          : photo.faceProcessed
                          ? `${photo.faceCount}f`
                          : 'Raw'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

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

      {activeTab === 'branding' && (
        <div className="grid md:grid-cols-12 gap-6">
          <div className="md:col-span-5 surface-card p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
              <div className="flex items-center gap-2">
                <QrCode className="w-4 h-4 text-neutral-700" />
                <h2 className="text-sm font-display font-semibold text-neutral-900">
                  Event QR Code
                </h2>
              </div>
              <span className="badge-mono">{occasion.accessCode}</span>
            </div>
            {qrQuery.data ? (
              <div className="space-y-4 text-center">
                <div className="surface-well p-5 inline-flex items-center justify-center mx-auto">
                  <img
                    src={qrQuery.data.qrDataUrl}
                    alt="Gallery QR Code"
                    className="w-48 h-48 rounded-lg bg-white p-2 border border-neutral-200/80"
                  />
                </div>
                <p className="text-xs font-mono text-neutral-500 break-all bg-stone-50 border border-neutral-200/80 rounded-lg px-3 py-2">
                  {qrQuery.data.guestUrl}
                </p>
                <a
                  href={qrQuery.data.qrDataUrl}
                  download={`${occasion.accessCode}-qr.png`}
                  className="btn-secondary text-xs w-full"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download PNG
                </a>
              </div>
            ) : (
              <div className="surface-well p-10 text-center text-xs text-neutral-400 font-mono">
                Generating QR...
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
            <div className="flex items-center justify-between text-white text-xs font-mono bg-white/5 border border-white/10 rounded-lg px-4 py-2.5">
              <span className="truncate tabular-nums">
                {lightboxPhoto.fileName} ({formatBytes(lightboxPhoto.fileSize)})
              </span>
              <button
                type="button"
                onClick={() => setLightboxPhoto(null)}
                className="p-1.5 rounded-md bg-white/10 hover:bg-white/20 transition-colors"
                aria-label="Close lightbox"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={resolveMediaUrl(lightboxPhoto.serveUrl, mediaToken)}
              alt={lightboxPhoto.fileName}
              className="max-h-[82vh] mx-auto rounded-lg object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
