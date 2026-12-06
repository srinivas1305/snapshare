import { ApiError, type FaceMatchResponse, type MatchedPhotoItem } from '@snapshare/api-client';
import {
  formatEventDate,
  SENSITIVITY_OPTIONS,
  type SensitivityLevel,
} from '@snapshare/shared';
import { useQuery } from '@tanstack/react-query';
import {
  CalendarClock,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Download,
  Lock,
  Play,
  ScanFace,
  Send,
  Share2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import BrandMark from '@/components/BrandMark';
import CameraCapture from '@/components/CameraCapture';
import DeliveryPanel from '@/components/DeliveryPanel';
import { api, resolveMediaUrl, triggerBlobDownload } from '@/lib/api';

export default function GuestGalleryPage() {
  const { code = '' } = useParams();
  const [searchParams] = useSearchParams();
  const accessCode = code.trim().toUpperCase();
  const deliveryRef = useRef<HTMLDivElement>(null);

  const [sensitivity, setSensitivity] = useState<SensitivityLevel>('balanced');
  const [lastSelfieFile, setLastSelfieFile] = useState<File | null>(null);
  const [scanningFile, setScanningFile] = useState<File | null>(null);
  const [selfiePreviewUrl, setSelfiePreviewUrl] = useState<string | null>(null);
  const [matchResult, setMatchResult] = useState<FaceMatchResponse | null>(null);
  const [matching, setMatching] = useState(false);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [downloading, setDownloading] = useState(false);
  const [lightboxPhoto, setLightboxPhoto] = useState<MatchedPhotoItem | null>(null);
  const [shareToast, setShareToast] = useState<string | null>(null);

  const galleryQuery = useQuery({
    queryKey: ['public-gallery', accessCode],
    queryFn: () => api.gallery.get(accessCode),
    enabled: Boolean(accessCode),
    retry: (failureCount, err) =>
      !(err instanceof ApiError && err.status >= 400 && err.status < 500) && failureCount < 2,
  });

  useEffect(() => {
    if (!galleryQuery.data) return;
    void api.gallery.recordEvent(accessCode, { eventType: 'GALLERY_VIEW' }).catch(() => {});
  }, [accessCode, galleryQuery.data]);

  // Honor ?photo= deep-link after match unlocks the photo
  const highlightedPhotoId = searchParams.get('photo');
  useEffect(() => {
    if (!highlightedPhotoId || !matchResult) return;
    const found = matchResult.matches.find((m) => m.id === highlightedPhotoId);
    if (found) setLightboxPhoto(found);
  }, [highlightedPhotoId, matchResult]);

  const previewSourceFile = scanningFile ?? lastSelfieFile;
  useEffect(() => {
    if (!previewSourceFile || typeof URL.createObjectURL !== 'function') {
      setSelfiePreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(previewSourceFile);
    setSelfiePreviewUrl(url);
    return () => {
      if (typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(url);
      }
    };
  }, [previewSourceFile]);

  const matchedPhotos = matchResult?.matches ?? [];
  useEffect(() => {
    if (!lightboxPhoto || matchedPhotos.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxPhoto(null);
        return;
      }
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const idx = matchedPhotos.findIndex((p) => p.id === lightboxPhoto.id);
      if (idx === -1) return;
      const step = e.key === 'ArrowRight' ? 1 : -1;
      const next = matchedPhotos[(idx + step + matchedPhotos.length) % matchedPhotos.length];
      if (next) setLightboxPhoto(next);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxPhoto, matchedPhotos]);

  const runMatch = async (file: File, level: SensitivityLevel) => {
    setScanningFile(file);
    setMatching(true);
    setMatchError(null);
    try {
      const res = await api.faces.matchGuestSelfieImage({
        accessCode,
        file,
        fileName: file.name || 'selfie.jpg',
        sensitivity: level,
      });
      setLastSelfieFile(file);
      setMatchResult(res);
      setSelectedIds(new Set(res.matches.map((m) => m.id)));
    } catch (err) {
      setMatchError(err instanceof Error ? err.message : 'Face matching failed');
    } finally {
      setScanningFile(null);
      setMatching(false);
    }
  };

  const handleSensitivityChange = (level: SensitivityLevel) => {
    setSensitivity(level);
    if (lastSelfieFile) {
      void runMatch(lastSelfieFile, level);
    }
  };

  const handleDownload = async (ids: string[]) => {
    if (!matchResult || ids.length === 0) return;
    setDownloading(true);
    try {
      const res = await api.gallery.download(accessCode, {
        photoIds: ids,
        token: matchResult.matchToken,
      });
      triggerBlobDownload(res.blob, res.fileName);
    } finally {
      setDownloading(false);
    }
  };

  const handleShareGallery = async (photoId?: string) => {
    const url = photoId
      ? `${window.location.origin}/gallery/${accessCode}?photo=${photoId}`
      : `${window.location.origin}/gallery/${accessCode}`;
    const title = galleryQuery.data?.name || 'SnapShare Gallery';

    void api.gallery.recordEvent(accessCode, { eventType: 'SHARE', photoId }).catch(() => {});

    if (navigator.share) {
      try {
        await navigator.share({ title, url });
        return;
      } catch {
        // Fallback to clipboard copy
      }
    }
    await navigator.clipboard.writeText(url);
    setShareToast('Share link copied to clipboard');
    setTimeout(() => setShareToast(null), 2000);
  };

  if (galleryQuery.isLoading) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-6 animate-pulse">
        <div className="surface-card p-6 h-24" />
        <div className="surface-card p-6 h-48" />
      </div>
    );
  }

  const gallery = galleryQuery.data;
  const isExpired =
    galleryQuery.error instanceof ApiError && galleryQuery.error.status === 410;
  if (!gallery) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <div className="surface-card p-8 text-center space-y-3">
          {isExpired && (
            <div className="w-11 h-11 rounded-full bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto">
              <CalendarClock className="w-5 h-5" />
            </div>
          )}
          <h1 className="text-xl font-display font-bold text-neutral-900">
            {isExpired ? 'Gallery expired' : 'Gallery unavailable'}
          </h1>
          <p className="text-xs text-neutral-500 max-w-sm mx-auto leading-relaxed">
            {isExpired
              ? 'Guest access to this event gallery has ended after its scheduled window. Contact the photographer if you still need your photos.'
              : 'This event code was not found or the photographer disabled public access.'}
          </p>
          <div className="pt-1">
            <Link to="/" className="btn-secondary">
              Return home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10 pb-24 space-y-8">
      <header className="surface-card overflow-hidden">
        <div className="h-1 w-full" style={{ backgroundColor: gallery.accentColor }} />
        <div className="p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <BrandMark
              logoUrl={gallery.logoUrl}
              name={gallery.brandName || gallery.name}
              accentColor={gallery.accentColor}
              size="lg"
            />
            <div className="min-w-0">
              {gallery.brandName && (
                <p className="section-kicker mb-0.5">{gallery.brandName}</p>
              )}
              <h1 className="text-2xl sm:text-3xl font-display font-bold text-neutral-900 truncate">
                {gallery.name}
              </h1>
              <p className="text-xs text-neutral-500 mt-0.5 tabular-nums">
                {formatEventDate(gallery.date)} · {gallery.photoCount} event photos
                {gallery.expiresAt ? ` · Open until ${formatEventDate(gallery.expiresAt)}` : ''}
                {gallery.photographerBio ? ` · ${gallery.photographerBio}` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleShareGallery()}
              className="btn-secondary text-xs py-1.5 px-3"
            >
              <Share2 className="w-3.5 h-3.5" />
              Share event
            </button>
            {gallery.slideshowEnabled && (
              <Link
                to={`/gallery/${accessCode}/slideshow`}
                className="btn-primary text-xs py-1.5 px-3.5"
                style={{ backgroundColor: gallery.accentColor }}
              >
                <Play className="w-3.5 h-3.5" />
                Live slideshow
              </Link>
            )}
          </div>
        </div>
      </header>

      {shareToast && (
        <div className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-2.5">
          {shareToast}
        </div>
      )}

      <section className="surface-card p-6 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-5 border-b border-neutral-100 pb-5">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 badge-mono">
              <Lock className="w-3 h-3" />
              <span>Private Face-Matched Access</span>
            </div>
            <h2 className="text-xl font-display font-semibold text-neutral-900">
              Find your photos with a quick selfie
            </h2>
            <p className="text-xs text-neutral-500 max-w-prose leading-relaxed">
              To protect every guest&apos;s privacy, only photos containing your matched face are
              unlocked for viewing and downloading.
            </p>
          </div>

          <div className="space-y-1.5">
            <span className="label mb-1">Match Sensitivity</span>
            <div className="inline-flex rounded-lg border border-neutral-200 bg-stone-50 p-1 text-xs">
              {SENSITIVITY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => handleSensitivityChange(opt.value)}
                  title={opt.hint}
                  className={`px-3 py-1 rounded-md transition-all duration-150 ${
                    sensitivity === opt.value
                      ? 'bg-neutral-900 text-white font-medium shadow-sm'
                      : 'text-neutral-600 hover:text-neutral-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-neutral-500 max-w-[240px]">
              {SENSITIVITY_OPTIONS.find((opt) => opt.value === sensitivity)?.hint}
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          {selfiePreviewUrl && (
            <div className="relative w-20 h-20 rounded-xl overflow-hidden border border-neutral-200 bg-stone-100 shrink-0 shadow-xs">
              <img
                src={selfiePreviewUrl}
                alt="Your portrait"
                className="w-full h-full object-cover"
              />
              {matching && (
                <>
                  <div className="absolute inset-0 bg-neutral-950/25" />
                  <div
                    className="animate-scan-sweep absolute left-0 right-0 h-0.5 bg-[#C85A32] shadow-[0_0_10px_2px_rgba(200,90,50,0.8)]"
                    aria-hidden="true"
                  />
                </>
              )}
            </div>
          )}
          <div className="flex-1 min-w-0">
            <CameraCapture
              disabled={matching}
              onSelfieCaptured={(file) => void runMatch(file, sensitivity)}
            />
          </div>
        </div>

        {matching && (
          <p className="text-xs font-mono text-neutral-600 flex items-center gap-2 bg-stone-50 border border-neutral-200/80 rounded-lg px-3.5 py-2.5 tabular-nums">
            <ScanFace className="w-4 h-4 animate-pulse text-accent" />
            Scanning {gallery.faceProcessedCount} indexed event photos for your portrait...
          </p>
        )}
        {matchError && (
          <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
            {matchError}
          </p>
        )}
      </section>

      {matchResult && (
        <section className="space-y-6">
          <div className="surface-card p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-display font-semibold text-neutral-900 tabular-nums">
                Your Matched Photos ({matchResult.matches.length})
              </h2>
              <p className="text-xs text-neutral-500 mt-0.5 tabular-nums">
                Sensitivity: <span className="font-mono">{matchResult.sensitivity}</span> (threshold{' '}
                {matchResult.threshold}) · searched {matchResult.indexedPhotoCount} indexed photos
              </p>
            </div>

            {matchResult.matches.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedIds(
                      selectedIds.size === matchResult.matches.length
                        ? new Set()
                        : new Set(matchResult.matches.map((m) => m.id))
                    )
                  }
                  className="btn-secondary text-xs py-1.5 px-3"
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  {selectedIds.size === matchResult.matches.length ? 'Clear all' : 'Select all'}
                </button>
                <button
                  type="button"
                  disabled={downloading || selectedIds.size === 0}
                  onClick={() => handleDownload(Array.from(selectedIds))}
                  className="btn-primary text-xs py-1.5 px-3.5 tabular-nums"
                  style={{ backgroundColor: gallery.accentColor }}
                >
                  <Download className="w-3.5 h-3.5" />
                  {downloading ? 'Preparing...' : `Download (${selectedIds.size})`}
                </button>
              </div>
            )}
          </div>

          {matchResult.matches.length === 0 ? (
            <div className="surface-well p-10 text-center text-xs text-neutral-600 max-w-prose mx-auto leading-relaxed">
              No photos matched at &ldquo;{matchResult.sensitivity}&rdquo; sensitivity. Try{' '}
              <strong className="text-neutral-900">Broad</strong> mode or retake a well-lit
              front-facing selfie.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
                {matchResult.matches.map((photo) => {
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
                          onClick={() => {
                            setLightboxPhoto(photo);
                            void api.gallery
                              .recordEvent(accessCode, { eventType: 'PHOTO_VIEW', photoId: photo.id })
                              .catch(() => {});
                          }}
                          className="block w-full h-full"
                        >
                          <img
                            src={resolveMediaUrl(photo.thumbnailUrl, matchResult.matchToken)}
                            alt={photo.fileName}
                            className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                            loading="lazy"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(photo.id)) next.delete(photo.id);
                              else next.add(photo.id);
                              return next;
                            })
                          }
                          className={`absolute top-2.5 left-2.5 w-6 h-6 rounded-md border text-xs flex items-center justify-center transition-all duration-150 ${
                            isSelected
                              ? 'bg-neutral-900 border-neutral-900 text-white'
                              : 'bg-white/90 backdrop-blur-sm border-neutral-300 text-transparent hover:border-neutral-700'
                          }`}
                        >
                          ✓
                        </button>
                        <span className="absolute bottom-2.5 right-2.5 text-[10px] font-mono tabular-nums px-2 py-0.5 rounded-md bg-neutral-950/75 backdrop-blur-sm text-white">
                          {photo.confidence}% match
                        </span>
                      </div>

                      <div className="px-3 py-2.5 flex items-center justify-between text-[11px] border-t border-neutral-100">
                        <button
                          type="button"
                          onClick={() => handleDownload([photo.id])}
                          className="text-neutral-700 hover:text-neutral-900 font-medium inline-flex items-center gap-1 transition-colors"
                        >
                          <Download className="w-3 h-3" />
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => handleShareGallery(photo.id)}
                          className="text-neutral-500 hover:text-neutral-900 inline-flex items-center gap-1 transition-colors"
                        >
                          <Share2 className="w-3 h-3" />
                          Share
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div ref={deliveryRef}>
                <DeliveryPanel
                  accessCode={accessCode}
                  photoIds={Array.from(selectedIds)}
                  matchToken={matchResult.matchToken}
                  accentColor={gallery.accentColor}
                />
              </div>

              {selectedIds.size > 0 && (
                <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 max-w-[94vw] bg-neutral-900 text-white rounded-full shadow-2xl border border-white/15 px-4 py-2 flex items-center gap-2.5 text-xs">
                  <span className="font-medium tabular-nums pl-1 whitespace-nowrap">
                    {selectedIds.size} selected
                  </span>
                  <div className="h-4 w-px bg-white/15" />
                  <button
                    type="button"
                    disabled={downloading}
                    onClick={() => handleDownload(Array.from(selectedIds))}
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
              )}
            </>
          )}
        </section>
      )}

      {lightboxPhoto && matchResult && (
        <div
          className="fixed inset-0 z-50 bg-neutral-950/95 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxPhoto(null)}
        >
          <div className="max-w-5xl w-full space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-white text-xs bg-white/5 border border-white/10 rounded-lg px-4 py-2.5">
              <div className="flex items-center gap-3 min-w-0">
                <span className="truncate font-mono tabular-nums">
                  {lightboxPhoto.fileName} · {lightboxPhoto.confidence}% match
                </span>
                {matchedPhotos.length > 1 && (
                  <span className="text-neutral-400 font-mono tabular-nums shrink-0">
                    {matchedPhotos.findIndex((p) => p.id === lightboxPhoto.id) + 1} of{' '}
                    {matchedPhotos.length}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {matchedPhotos.length > 1 && (
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        const idx = matchedPhotos.findIndex((p) => p.id === lightboxPhoto.id);
                        const prev =
                          matchedPhotos[
                            (idx - 1 + matchedPhotos.length) % matchedPhotos.length
                          ];
                        if (prev) setLightboxPhoto(prev);
                      }}
                      className="p-1.5 rounded-md bg-white/10 hover:bg-white/20 transition-colors"
                      aria-label="Previous matched photo"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const idx = matchedPhotos.findIndex((p) => p.id === lightboxPhoto.id);
                        const next = matchedPhotos[(idx + 1) % matchedPhotos.length];
                        if (next) setLightboxPhoto(next);
                      }}
                      className="p-1.5 rounded-md bg-white/10 hover:bg-white/20 transition-colors"
                      aria-label="Next matched photo"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => handleDownload([lightboxPhoto.id])}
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
            <img
              src={resolveMediaUrl(lightboxPhoto.serveUrl, matchResult.matchToken)}
              alt={lightboxPhoto.fileName}
              className="max-h-[82vh] mx-auto rounded-lg object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
