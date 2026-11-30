import type { FaceMatchResponse, MatchedPhotoItem } from '@snapshare/api-client';
import {
  formatEventDate,
  SENSITIVITY_OPTIONS,
  type SensitivityLevel,
} from '@snapshare/shared';
import { useQuery } from '@tanstack/react-query';
import {
  CheckSquare,
  Download,
  Lock,
  Play,
  ScanFace,
  Share2,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import BrandMark from '@/components/BrandMark';
import CameraCapture from '@/components/CameraCapture';
import DeliveryPanel from '@/components/DeliveryPanel';
import { api, resolveMediaUrl, triggerBlobDownload } from '@/lib/api';

export default function GuestGalleryPage() {
  const { code = '' } = useParams();
  const [searchParams] = useSearchParams();
  const accessCode = code.trim().toUpperCase();

  const [sensitivity, setSensitivity] = useState<SensitivityLevel>('balanced');
  const [lastSelfieFile, setLastSelfieFile] = useState<File | null>(null);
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

  const runMatch = async (file: File, level: SensitivityLevel) => {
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
      <div className="max-w-4xl mx-auto px-4 py-16 text-sm text-neutral-500 font-mono">
        Loading gallery...
      </div>
    );
  }

  const gallery = galleryQuery.data;
  if (!gallery) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 space-y-3 text-center">
        <h1 className="text-xl font-display font-bold text-neutral-900">Gallery unavailable</h1>
        <p className="text-xs text-neutral-500">
          This event code was not found or the photographer disabled access.
        </p>
        <Link to="/" className="btn-secondary">
          Return home
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <header className="border-b border-neutral-200 pb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <BrandMark
            logoUrl={gallery.logoUrl}
            name={gallery.brandName || gallery.name}
            accentColor={gallery.accentColor}
            size="lg"
          />
          <div>
            {gallery.brandName && (
              <p className="text-[11px] font-mono uppercase tracking-wider text-neutral-500">
                {gallery.brandName}
              </p>
            )}
            <h1 className="text-2xl sm:text-3xl font-display font-bold text-neutral-900">
              {gallery.name}
            </h1>
            <p className="text-xs text-neutral-500 mt-0.5">
              {formatEventDate(gallery.date)} · {gallery.photoCount} event photos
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
              className="btn-primary text-xs py-1.5 px-3"
              style={{ backgroundColor: gallery.accentColor }}
            >
              <Play className="w-3.5 h-3.5" />
              Live slideshow
            </Link>
          )}
        </div>
      </header>

      {shareToast && (
        <div className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-3 py-2">
          {shareToast}
        </div>
      )}

      <section className="border border-neutral-200 rounded-xl p-6 bg-white space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-mono text-neutral-500">
              <Lock className="w-3.5 h-3.5" />
              <span>Private Face-Matched Access</span>
            </div>
            <h2 className="text-lg font-display font-semibold text-neutral-900">
              Find your photos with a quick selfie
            </h2>
            <p className="text-xs text-neutral-500 max-w-xl">
              To protect every guest&apos;s privacy, only photos containing your matched face are
              unlocked for viewing and downloading.
            </p>
          </div>

          <div className="space-y-1">
            <span className="label mb-1">Match Sensitivity</span>
            <div className="inline-flex rounded border border-neutral-200 bg-neutral-50 p-0.5 text-xs">
              {SENSITIVITY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => handleSensitivityChange(opt.value)}
                  title={opt.hint}
                  className={`px-2.5 py-1 rounded transition-colors ${
                    sensitivity === opt.value
                      ? 'bg-neutral-900 text-white font-medium'
                      : 'text-neutral-600 hover:text-neutral-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <CameraCapture
          disabled={matching}
          onSelfieCaptured={(file) => void runMatch(file, sensitivity)}
        />

        {matching && (
          <p className="text-xs font-mono text-neutral-600 flex items-center gap-2">
            <ScanFace className="w-4 h-4 animate-pulse" />
            Matching against {gallery.faceProcessedCount} indexed event photos...
          </p>
        )}
        {matchError && <p className="text-xs text-red-600">{matchError}</p>}
      </section>

      {matchResult && (
        <section className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-display font-semibold text-neutral-900">
                Your Matched Photos ({matchResult.matches.length})
              </h2>
              <p className="text-xs text-neutral-500">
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
                  className="btn-primary text-xs py-1.5 px-3"
                  style={{ backgroundColor: gallery.accentColor }}
                >
                  <Download className="w-3.5 h-3.5" />
                  {downloading
                    ? 'Preparing...'
                    : `Download (${selectedIds.size})`}
                </button>
              </div>
            )}
          </div>

          {matchResult.matches.length === 0 ? (
            <div className="border border-neutral-200 rounded-lg p-8 text-center text-xs text-neutral-500">
              No photos matched at &ldquo;{matchResult.sensitivity}&rdquo; sensitivity. Try{' '}
              <strong>Broad</strong> mode or re-take a well-lit front-facing selfie.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {matchResult.matches.map((photo) => {
                  const isSelected = selectedIds.has(photo.id);
                  return (
                    <div
                      key={photo.id}
                      className={`rounded-lg border overflow-hidden bg-white ${
                        isSelected
                          ? 'border-neutral-900 ring-1 ring-neutral-900'
                          : 'border-neutral-200'
                      }`}
                    >
                      <div className="relative aspect-square bg-neutral-100">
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
                            className="w-full h-full object-cover"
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
                          className={`absolute top-2 left-2 w-6 h-6 rounded border text-xs flex items-center justify-center ${
                            isSelected
                              ? 'bg-neutral-900 border-neutral-900 text-white'
                              : 'bg-white/90 border-neutral-300 text-transparent'
                          }`}
                        >
                          ✓
                        </button>
                        <span className="absolute bottom-2 right-2 text-[10px] font-mono px-1.5 py-0.5 rounded bg-black/70 text-white">
                          {photo.confidence}% match
                        </span>
                      </div>

                      <div className="p-2 flex items-center justify-between text-[11px]">
                        <button
                          type="button"
                          onClick={() => handleDownload([photo.id])}
                          className="text-neutral-700 hover:text-neutral-900 font-medium inline-flex items-center gap-1"
                        >
                          <Download className="w-3 h-3" />
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => handleShareGallery(photo.id)}
                          className="text-neutral-500 hover:text-neutral-900 inline-flex items-center gap-1"
                        >
                          <Share2 className="w-3 h-3" />
                          Share
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <DeliveryPanel
                accessCode={accessCode}
                photoIds={Array.from(selectedIds)}
                matchToken={matchResult.matchToken}
                accentColor={gallery.accentColor}
              />
            </>
          )}
        </section>
      )}

      {lightboxPhoto && matchResult && (
        <div
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
          onClick={() => setLightboxPhoto(null)}
        >
          <div className="max-w-4xl w-full space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between text-white text-xs font-mono">
              <span>
                {lightboxPhoto.fileName} · {lightboxPhoto.confidence}% match
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleDownload([lightboxPhoto.id])}
                  className="px-2.5 py-1 rounded bg-white text-neutral-900 font-sans font-medium"
                >
                  Download Original
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxPhoto(null)}
                  className="p-1.5 rounded bg-white/10 hover:bg-white/20"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <img
              src={resolveMediaUrl(lightboxPhoto.serveUrl, matchResult.matchToken)}
              alt={lightboxPhoto.fileName}
              className="max-h-[82vh] mx-auto rounded object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
