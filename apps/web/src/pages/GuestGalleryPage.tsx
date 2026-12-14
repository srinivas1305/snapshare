import { ApiError } from '@snapshare/api-client';
import { formatEventDate } from '@snapshare/shared';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, Lock, Play, Share2, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import BrandMark from '@/components/BrandMark';
import FaceScanSection from '@/components/FaceScanSection';
import VenueLocationCard from '@/components/VenueLocationCard';
import { api } from '@/lib/api';

export default function GuestGalleryPage() {
  const { code = '' } = useParams();
  const [searchParams] = useSearchParams();
  const accessCode = code.trim().toUpperCase();
  const highlightedPhotoId = searchParams.get('photo');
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
  const isForbidden =
    galleryQuery.error instanceof ApiError && galleryQuery.error.status === 403;
  if (!gallery) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <div className="surface-card p-8 text-center space-y-3">
          {(isExpired || isForbidden) && (
            <div className="w-11 h-11 rounded-full bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto">
              {isForbidden ? (
                <Lock className="w-5 h-5" />
              ) : (
                <CalendarClock className="w-5 h-5" />
              )}
            </div>
          )}
          <h1 className="text-xl font-display font-bold text-neutral-900">
            {isForbidden ? 'Group members only' : isExpired ? 'Gallery expired' : 'Gallery unavailable'}
          </h1>
          <p className="text-xs text-neutral-500 max-w-sm mx-auto leading-relaxed">
            {isForbidden
              ? galleryQuery.error instanceof Error
                ? galleryQuery.error.message
                : 'This occasion is private to its group members. Please sign in with an approved group account.'
              : isExpired
              ? 'Guest access to this event gallery has ended after its scheduled window. Contact the photographer if you still need your photos.'
              : 'This event code was not found or the photographer disabled public access.'}
          </p>
          <div className="pt-1 flex flex-wrap justify-center gap-2">
            {isForbidden && (
              <Link
                to={`/login?redirect=${encodeURIComponent(`/gallery/${accessCode}`)}`}
                className="btn-primary text-xs py-2 px-4"
              >
                Sign in with group account
              </Link>
            )}
            <Link to="/" className="btn-secondary">
              Return home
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
      <div className="relative max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10 pb-24 space-y-8">
        <header className="surface-card overflow-hidden shadow-[0_24px_60px_-28px_rgba(24,20,16,0.16)]">
          <div className="h-1.5 w-full" style={{ backgroundColor: gallery.accentColor }} />
          <div className="p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4 bg-white">
          <div className="flex items-center gap-4 min-w-0">
            <BrandMark
              logoUrl={gallery.logoUrl}
              name={gallery.brandName || gallery.name}
              accentColor={gallery.accentColor}
              size="lg"
            />
            <div className="min-w-0">
              {gallery.brandName && <p className="section-kicker mb-0.5">{gallery.brandName}</p>}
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
              onClick={() => void handleShareGallery()}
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
        {(gallery.venueName || gallery.venueAddress) && (
          <div className="px-5 sm:px-6 pb-5 bg-white">
            <VenueLocationCard
              venueName={gallery.venueName}
              venueAddress={gallery.venueAddress}
              venueLat={gallery.venueLat}
              venueLng={gallery.venueLng}
              venuePlaceId={gallery.venuePlaceId}
              venueMapUrl={gallery.venueMapUrl}
              variant="card"
            />
          </div>
        )}
        <div className="bg-neutral-950 text-white px-5 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs border-t border-neutral-800/80">
          <span className="inline-flex items-center gap-1.5 text-neutral-200 tabular-nums">
            <Sparkles className="w-3.5 h-3.5 text-[#FF9B71]" />
            {gallery.photoCount} Photos · {gallery.faceProcessedCount} AI-indexed
          </span>
          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-neutral-400">
            <Lock className="w-3 h-3" />
            Private selfie-only unlock
          </span>
        </div>
      </header>

      {shareToast && (
        <div className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-2.5">
          {shareToast}
        </div>
      )}

      <FaceScanSection
        accessCode={accessCode}
        accentColor={gallery.accentColor}
        indexedPhotoCount={gallery.faceProcessedCount}
        initialPhotoId={highlightedPhotoId}
        onSharePhoto={(photoId) => void handleShareGallery(photoId)}
      />
      </div>
    </div>
  );
}
