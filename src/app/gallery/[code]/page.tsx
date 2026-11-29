'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import PhotoGallery, { GalleryPhoto } from '@/components/PhotoGallery';
import CameraCapture from '@/components/CameraCapture';
import DeliveryPanel from '@/components/DeliveryPanel';
import BrandMark from '@/components/BrandMark';
import { formatDate } from '@/lib/utils';
import type { MatchSensitivity } from '@/lib/face-vector';

interface GalleryData {
  id: string;
  name: string;
  description: string | null;
  date: string;
  accessCode: string;
  photographerName: string;
  brandName: string | null;
  accentColor: string;
  logoUrl: string | null;
  photographerBio: string | null;
  slideshowEnabled: boolean;
  photoCount: number;
  indexedCount: number;
}

interface MatchDiagnostics {
  sensitivity: MatchSensitivity;
  threshold: number;
  scannedFaces: number;
  skippedLegacy: number;
  unindexedPhotos: number;
}

type View = 'scan' | 'results';

function GalleryContent() {
  const params = useParams();
  const code = params.code as string;

  const [gallery, setGallery] = useState<GalleryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>('scan');

  const [matched, setMatched] = useState<GalleryPhoto[]>([]);
  const [matchToken, setMatchToken] = useState<string | null>(null);
  const [matching, setMatching] = useState(false);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [lastDescriptor, setLastDescriptor] = useState<number[] | null>(null);
  const [sensitivity, setSensitivity] = useState<MatchSensitivity>('balanced');
  const [diagnostics, setDiagnostics] = useState<MatchDiagnostics | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const viewRecordedRef = useRef(false);

  useEffect(() => {
    fetch(`/api/gallery/${code}`)
      .then((r) => r.json())
      .then((galleryData) => {
        if (galleryData?.id) {
          setGallery(galleryData);
          if (!viewRecordedRef.current) {
            viewRecordedRef.current = true;
            fetch(`/api/gallery/${code}/events`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ eventType: 'GALLERY_VIEW' }),
            }).catch(() => {});
          }
        } else {
          setError(galleryData?.error || 'Gallery not found');
        }
      })
      .catch(() => setError('Could not load gallery'))
      .finally(() => setLoading(false));
  }, [code]);

  const runDescriptorMatch = async (
    descriptor: number[],
    targetSensitivity: MatchSensitivity
  ) => {
    setMatching(true);
    setMatchError(null);
    try {
      const res = await fetch('/api/face/match', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accessCode: code,
          descriptor,
          sensitivity: targetSensitivity,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setMatched(data.matches || []);
        setMatchToken(data.matchToken || null);
        setDiagnostics(data.diagnostics || null);
        setView('results');
      } else {
        setMatchError(data.error || 'Matching failed');
      }
    } catch {
      setMatchError('Something went wrong. Please try again.');
    } finally {
      setMatching(false);
    }
  };

  const handleSelfie = async (_blob: Blob, descriptor?: number[]) => {
    if (!descriptor || descriptor.length !== 128) {
      setMatchError('No clear face detected. Please try again or upload a clearer photo.');
      return;
    }
    setLastDescriptor(descriptor);
    await runDescriptorMatch(descriptor, sensitivity);
  };

  const changeSensitivity = async (next: MatchSensitivity) => {
    setSensitivity(next);
    if (lastDescriptor) {
      await runDescriptorMatch(lastDescriptor, next);
    }
  };

  const shareGalleryLink = async () => {
    const url = window.location.href.split('?')[0];
    fetch(`/api/gallery/${code}/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventType: 'SHARE' }),
    }).catch(() => {});

    if (navigator.share) {
      try {
        await navigator.share({
          title: gallery?.name || 'Event Gallery',
          text: `Find your photos from ${gallery?.name}`,
          url,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    await navigator.clipboard.writeText(url);
    setShareCopied(true);
    setTimeout(() => setShareCopied(false), 2000);
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh]">
        <div className="w-5 h-5 border-2 border-neutral-200 border-t-neutral-900 rounded-full animate-spin" />
        <p className="text-xs font-mono text-neutral-400 mt-3">Loading gallery...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] px-4 text-center">
        <p className="text-sm font-medium text-neutral-800">{error}</p>
        <p className="text-xs text-neutral-400 mt-1">Verify your QR code or access code.</p>
      </div>
    );
  }

  if (!gallery) return null;

  const accent = gallery.accentColor || '#18181b';

  return (
    <div>
      <div className="h-[3px] w-full" style={{ backgroundColor: accent }} />

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-8 mb-8 border-b border-neutral-200">
          <div className="flex items-start gap-4">
            <BrandMark
              logoUrl={gallery.logoUrl}
              name={gallery.photographerName}
              accentColor={accent}
              size="lg"
            />
            <div>
              <p className="text-[11px] font-mono text-neutral-400 uppercase tracking-wider">
                {gallery.photographerName} · {formatDate(gallery.date)}
              </p>
              <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tighter text-neutral-900 mt-1">
                {gallery.name}
              </h1>
              {gallery.description && (
                <p className="text-sm text-neutral-600 mt-2 max-w-prose">
                  {gallery.description}
                </p>
              )}
              {gallery.photographerBio && (
                <p className="text-xs text-neutral-400 mt-1.5">{gallery.photographerBio}</p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              onClick={() => setView('scan')}
              className="text-xs font-medium py-2 px-4 rounded transition-opacity duration-150"
              style={{ backgroundColor: accent, color: '#ffffff' }}
            >
              {view === 'results' ? 'New selfie scan' : 'Find my photos'}
            </button>
            {gallery.slideshowEnabled && (
              <Link
                href={`/gallery/${code}/slideshow`}
                className="btn-secondary text-xs py-2 px-3"
              >
                Live slideshow ↗
              </Link>
            )}
            <button
              onClick={shareGalleryLink}
              className="btn-secondary text-xs py-2 px-3"
            >
              {shareCopied ? 'Link copied' : 'Share invite'}
            </button>
          </div>
        </div>

        {/* Face Scan (Only guest entry point — keeps un-matched guests private) */}
        {view === 'scan' && (
          <div className="max-w-md mx-auto py-4">
            <div className="text-center mb-6">
              <p className="text-[11px] font-mono text-neutral-400 uppercase tracking-wider">
                Private photo lookup · {gallery.indexedCount} / {gallery.photoCount} indexed
              </p>
              <h2 className="text-xl font-display font-semibold text-neutral-900 tracking-tight mt-1">
                Find only the photos you appear in
              </h2>
              <p className="text-xs text-neutral-500 mt-1.5">
                Take a selfie or choose a portrait from your camera roll to unlock and download your photos.
              </p>
            </div>

            {gallery.photoCount > 0 && gallery.indexedCount === 0 && (
              <div className="border border-amber-200 bg-amber-50/70 rounded px-3.5 py-2.5 text-xs text-amber-900 mb-4 text-center">
                The photographer has uploaded {gallery.photoCount} photo(s) and is still indexing faces. Check back shortly.
              </div>
            )}

            {matchError && (
              <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2 mb-4">
                {matchError}
              </div>
            )}

            <CameraCapture
              onCapture={handleSelfie}
              loading={matching}
              accentColor={accent}
            />
          </div>
        )}

        {/* Face Match Results + Delivery */}
        {view === 'results' && (
          <div className="space-y-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <p className="text-[11px] font-mono text-neutral-400 uppercase tracking-wider">
                  Your matched photos
                </p>
                <h2 className="text-lg font-display font-semibold text-neutral-900 mt-0.5">
                  {matched.length} photo{matched.length === 1 ? '' : 's'} matched your face
                </h2>
                {diagnostics && (
                  <p className="text-[11px] font-mono text-neutral-400 mt-0.5">
                    Searched {diagnostics.scannedFaces} indexed faces · threshold{' '}
                    {diagnostics.threshold.toFixed(2)}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {lastDescriptor && (
                  <div className="inline-flex border border-neutral-200 rounded p-0.5 bg-white">
                    {([
                      ['strict', 'Strict'],
                      ['balanced', 'Balanced'],
                      ['broad', 'Broad'],
                    ] as [MatchSensitivity, string][]).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        disabled={matching}
                        onClick={() => changeSensitivity(key)}
                        className={`text-xs px-2.5 py-1 rounded transition-colors ${
                          sensitivity === key
                            ? 'bg-neutral-900 text-white font-medium'
                            : 'text-neutral-500 hover:text-neutral-900'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
                <button
                  onClick={() => setView('scan')}
                  className="btn-secondary text-xs py-1.5 px-3"
                >
                  New selfie
                </button>
              </div>
            </div>

            {diagnostics &&
              (diagnostics.skippedLegacy > 0 || diagnostics.unindexedPhotos > 0) && (
                <div className="border border-amber-200 bg-amber-50/70 rounded px-3.5 py-2.5 text-xs text-amber-900">
                  {diagnostics.unindexedPhotos > 0 && (
                    <span>
                      {diagnostics.unindexedPhotos} photo
                      {diagnostics.unindexedPhotos === 1 ? '' : 's'} haven&apos;t been indexed yet.{' '}
                    </span>
                  )}
                  {diagnostics.skippedLegacy > 0 && (
                    <span>
                      {diagnostics.skippedLegacy} older face entries still need photographer re-indexing.
                    </span>
                  )}
                </div>
              )}

            {matched.length > 0 ? (
              <>
                <DeliveryPanel
                  accessCode={code}
                  occasionName={gallery.name}
                  photoIds={matched.map((p) => p.id)}
                  matchToken={matchToken}
                  accentColor={accent}
                />
                <PhotoGallery
                  photos={matched}
                  selectable={true}
                  accessCode={code}
                  accentColor={accent}
                  downloadQuerySuffix={
                    matchToken ? `token=${encodeURIComponent(matchToken)}` : undefined
                  }
                />
              </>
            ) : (
              <div className="border border-dashed border-neutral-200 rounded py-14 text-center px-4">
                <p className="text-sm font-medium text-neutral-800">
                  No matching photos found at &ldquo;{sensitivity}&rdquo; sensitivity
                </p>
                <p className="text-xs text-neutral-500 mt-1.5 max-w-md mx-auto">
                  {sensitivity !== 'broad'
                    ? 'Try switching to Broad sensitivity above, or try another selfie with even front lighting.'
                    : 'Try uploading a clear front-facing portrait from your camera roll.'}
                </p>
                <div className="flex flex-wrap justify-center gap-2.5 mt-5">
                  {sensitivity !== 'broad' && lastDescriptor && (
                    <button
                      onClick={() => changeSensitivity('broad')}
                      className="text-white text-xs font-medium px-4 py-2 rounded"
                      style={{ backgroundColor: accent }}
                    >
                      Retry with Broad matching
                    </button>
                  )}
                  <button
                    onClick={() => setView('scan')}
                    className="btn-secondary text-xs"
                  >
                    Try another selfie
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function GalleryPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center min-h-[60vh]">
          <div className="w-5 h-5 border-2 border-neutral-200 border-t-neutral-900 rounded-full animate-spin" />
        </div>
      }
    >
      <GalleryContent />
    </Suspense>
  );
}
