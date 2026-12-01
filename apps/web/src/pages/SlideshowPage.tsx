import type { GalleryPhotoItem, GalleryResponse } from '@snapshare/api-client';
import { ChevronLeft, ChevronRight, Maximize2, Pause, Play, QrCode, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import BrandMark from '@/components/BrandMark';
import { api, resolveMediaUrl } from '@/lib/api';

interface SlideItem {
  photo: GalleryPhotoItem;
  token: string | null;
}

export default function SlideshowPage() {
  const { code = '' } = useParams();
  const accessCode = code.trim().toUpperCase();

  const [gallery, setGallery] = useState<GalleryResponse | null>(null);
  const [slides, setSlides] = useState<SlideItem[]>([]);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [showQrOverlay, setShowQrOverlay] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lastTimestampRef = useRef<string | null>(null);

  const loadInitial = useCallback(async () => {
    try {
      const data = await api.gallery.get(accessCode, { mode: 'slideshow' });
      setGallery(data);
      if (!data.slideshowEnabled && data.photos.length === 0) {
        setError('Live slideshow is disabled for this event.');
        return;
      }
      const nextSlides = data.photos.map((photo) => ({ photo, token: data.slideshowToken }));
      setSlides(nextSlides);
      if (data.photos.length > 0) {
        lastTimestampRef.current = data.photos[data.photos.length - 1].createdAt;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load slideshow');
    }
  }, [accessCode]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  // Incremental 8-second polling for live uploads during the event
  useEffect(() => {
    if (!gallery?.slideshowEnabled) return;
    const pollId = window.setInterval(async () => {
      try {
        const delta = await api.gallery.get(accessCode, {
          mode: 'slideshow',
          since: lastTimestampRef.current ?? undefined,
        });
        if (delta.photos.length > 0) {
          setSlides((prev) => {
            const seen = new Set(prev.map((s) => s.photo.id));
            const additions = delta.photos
              .filter((p) => !seen.has(p.id))
              .map((photo) => ({ photo, token: delta.slideshowToken }));
            return additions.length > 0 ? [...prev, ...additions] : prev;
          });
          lastTimestampRef.current = delta.photos[delta.photos.length - 1].createdAt;
        }
      } catch {
        // Ignore transient network hiccups during venue polling
      }
    }, 8000);
    return () => window.clearInterval(pollId);
  }, [accessCode, gallery?.slideshowEnabled]);

  const intervalSec = gallery?.slideshowInterval ?? 5;
  useEffect(() => {
    if (paused || slides.length <= 1) return;
    const timer = window.setInterval(() => {
      setIndex((i) => (i + 1) % slides.length);
    }, intervalSec * 1000);
    return () => window.clearInterval(timer);
  }, [paused, slides.length, intervalSec]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        setPaused((p) => !p);
      } else if (e.code === 'ArrowRight' && slides.length > 0) {
        setIndex((i) => (i + 1) % slides.length);
      } else if (e.code === 'ArrowLeft' && slides.length > 0) {
        setIndex((i) => (i - 1 + slides.length) % slides.length);
      } else if (e.key.toLowerCase() === 'q') {
        setShowQrOverlay((v) => !v);
      } else if (e.key.toLowerCase() === 'f') {
        if (!document.fullscreenElement) {
          void document.documentElement.requestFullscreen?.();
        } else {
          void document.exitFullscreen?.();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [slides.length]);

  if (error) {
    return (
      <div className="min-h-screen bg-neutral-950 text-white flex flex-col items-center justify-center p-6 text-center space-y-4">
        <p className="text-sm text-neutral-300">{error}</p>
        <Link to={`/gallery/${accessCode}`} className="btn-secondary">
          Back to gallery
        </Link>
      </div>
    );
  }

  const current = slides[index];

  return (
    <div className="min-h-screen bg-neutral-950 text-white flex flex-col justify-between select-none relative">
      <div className="flex items-center justify-between px-5 py-4 z-10">
        <div className="flex items-center gap-3">
          {gallery && (
            <BrandMark
              logoUrl={gallery.logoUrl}
              name={gallery.brandName || gallery.name}
              accentColor={gallery.accentColor}
              size="sm"
            />
          )}
          <div>
            <p className="text-sm font-display font-semibold">{gallery?.name || 'Slideshow'}</p>
            <p className="text-[11px] font-mono text-neutral-400">
              {slides.length > 0 ? `${index + 1} / ${slides.length}` : 'Waiting for photos...'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            className="p-2 rounded bg-white/10 hover:bg-white/20"
            title="Play / Pause (Space)"
          >
            {paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => setShowQrOverlay((v) => !v)}
            className="p-2 rounded bg-white/10 hover:bg-white/20"
            title="Toggle Join Info (Q)"
          >
            <QrCode className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() =>
              document.fullscreenElement
                ? document.exitFullscreen?.()
                : document.documentElement.requestFullscreen?.()
            }
            className="p-2 rounded bg-white/10 hover:bg-white/20"
            title="Fullscreen (F)"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
          <Link to={`/gallery/${accessCode}`} className="p-2 rounded bg-white/10 hover:bg-white/20">
            <X className="w-4 h-4" />
          </Link>
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center px-4 relative">
        {current ? (
          <img
            src={resolveMediaUrl(current.photo.serveUrl, current.token)}
            alt={current.photo.fileName}
            className="max-h-[82vh] max-w-full object-contain rounded"
          />
        ) : (
          <p className="text-xs font-mono text-neutral-500">Waiting for uploaded photos...</p>
        )}

        {slides.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => setIndex((i) => (i - 1 + slides.length) % slides.length)}
              className="absolute left-4 p-2 rounded-full bg-black/50 hover:bg-black/80"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => setIndex((i) => (i + 1) % slides.length)}
              className="absolute right-4 p-2 rounded-full bg-black/50 hover:bg-black/80"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </>
        )}

        {showQrOverlay && gallery && (
          <div className="absolute bottom-6 right-6 bg-white/95 backdrop-blur-md text-neutral-900 rounded-xl p-5 shadow-xl border border-neutral-200 max-w-xs space-y-1.5">
            <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-neutral-500">
              Find your photos
            </p>
            <p className="text-sm font-display font-semibold">{gallery.name}</p>
            <p className="text-xs font-mono">
              Code:{' '}
              <span className="font-bold px-1.5 py-0.5 rounded bg-stone-100 border border-neutral-200">
                {gallery.accessCode}
              </span>
            </p>
            <p className="text-[11px] font-mono text-neutral-500 break-all">
              {window.location.origin}/gallery/{gallery.accessCode}
            </p>
          </div>
        )}
      </div>

      <footer className="px-5 py-3 text-[11px] font-mono text-neutral-500 flex justify-between">
        <span>Space: Pause · Arrows: Navigate · Q: Code Overlay · F: Fullscreen</span>
        <span>Live polling enabled</span>
      </footer>
    </div>
  );
}
