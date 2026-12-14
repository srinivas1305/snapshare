import { ApiError } from '@snapshare/api-client';
import { formatEventDate } from '@snapshare/shared';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, CheckSquare, Download, Sparkles, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import BrandMark from '@/components/BrandMark';
import { api, resolveDisplayMediaUrl, resolveMediaUrl, triggerBlobDownload } from '@/lib/api';

export default function DeliveryPackPage() {
  const { code = '', deliveryId = '' } = useParams();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [downloading, setDownloading] = useState(false);
  const [lightboxId, setLightboxId] = useState<string | null>(null);

  const packQuery = useQuery({
    queryKey: ['delivery-pack', deliveryId],
    queryFn: () => api.delivery.getPack(deliveryId),
    enabled: Boolean(deliveryId),
    retry: (failureCount, err) =>
      !(err instanceof ApiError && err.status >= 400 && err.status < 500) && failureCount < 2,
  });

  useEffect(() => {
    if (packQuery.data) {
      setSelectedIds(new Set(packQuery.data.photos.map((p) => p.id)));
    }
  }, [packQuery.data]);

  const handleDownload = async (photoIds: string[]) => {
    const pack = packQuery.data;
    if (!pack || photoIds.length === 0) return;
    setDownloading(true);
    try {
      const res = await api.gallery.download(pack.occasion.accessCode, {
        photoIds,
        token: pack.accessToken,
      });
      triggerBlobDownload(res.blob, res.fileName);
    } finally {
      setDownloading(false);
    }
  };

  if (packQuery.isLoading) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-6 animate-pulse">
        <div className="surface-card p-6 h-24" />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
          {[1, 2, 3, 4].map((slot) => (
            <div key={slot} className="surface-card aspect-square" />
          ))}
        </div>
      </div>
    );
  }

  const pack = packQuery.data;
  const isExpired = packQuery.error instanceof ApiError && packQuery.error.status === 410;
  if (!pack) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <div className="surface-card p-8 text-center space-y-3">
          {isExpired && (
            <div className="w-11 h-11 rounded-full bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto">
              <CalendarClock className="w-5 h-5" />
            </div>
          )}
          <h1 className="text-xl font-display font-bold text-neutral-900">
            {isExpired ? 'Photo pack expired' : 'Photo pack not found'}
          </h1>
          {isExpired && (
            <p className="text-xs text-neutral-500 max-w-sm mx-auto leading-relaxed">
              This event gallery has reached the end of its scheduled availability window. Contact
              your event photographer for access.
            </p>
          )}
          <div className="pt-1">
            <Link to={`/gallery/${code}`} className="btn-secondary">
              Open gallery
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const activePhoto = pack.photos.find((p) => p.id === lightboxId);

  return (
    <div className="relative overflow-x-clip">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_at_top,rgba(200,90,50,0.09),transparent_70%)]"
        aria-hidden="true"
      />
      <div className="relative max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
        <header className="surface-card overflow-hidden shadow-[0_24px_60px_-28px_rgba(24,20,16,0.16)]">
          <div className="h-1.5 w-full" style={{ backgroundColor: pack.occasion.accentColor }} />
          <div className="p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4 bg-white">
          <div className="flex items-center gap-4 min-w-0">
            <BrandMark
              logoUrl={pack.occasion.logoUrl}
              name={pack.occasion.brandName || pack.occasion.name}
              accentColor={pack.occasion.accentColor}
              size="lg"
            />
            <div className="min-w-0">
              <p className="section-kicker tabular-nums">
                Personal Photo Pack · {pack.photos.length} photos
              </p>
              <h1 className="text-2xl font-display font-bold text-neutral-900 truncate mt-0.5">
                {pack.occasion.name}
              </h1>
              <p className="text-xs text-neutral-500 mt-0.5">{formatEventDate(pack.occasion.date)}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setSelectedIds(
                  selectedIds.size === pack.photos.length
                    ? new Set()
                    : new Set(pack.photos.map((p) => p.id))
                )
              }
              className="btn-secondary text-xs py-1.5 px-3"
            >
              <CheckSquare className="w-3.5 h-3.5" />
              {selectedIds.size === pack.photos.length ? 'Clear all' : 'Select all'}
            </button>
            <button
              type="button"
              disabled={downloading || selectedIds.size === 0}
              onClick={() => handleDownload(Array.from(selectedIds))}
              className="btn-primary text-xs py-1.5 px-3.5 tabular-nums"
              style={{ backgroundColor: pack.occasion.accentColor }}
            >
              <Download className="w-3.5 h-3.5" />
              {downloading ? 'Preparing...' : `Download (${selectedIds.size})`}
            </button>
          </div>
        </div>
        <div className="bg-neutral-950 text-white px-5 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs border-t border-neutral-800/80">
          <span className="inline-flex items-center gap-1.5 text-neutral-200 tabular-nums">
            <Sparkles className="w-3.5 h-3.5 text-[#FF9B71]" />
            Curated full-resolution originals ({pack.photos.length} photos)
          </span>
          <span className="font-mono text-[11px] text-neutral-400 tabular-nums">
            {selectedIds.size} ready for ZIP download
          </span>
        </div>
      </header>

      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
        {pack.photos.map((photo) => {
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
                  onClick={() => setLightboxId(photo.id)}
                  className="block w-full h-full"
                >
                  <img
                    src={resolveMediaUrl(photo.thumbnailUrl)}
                    alt={photo.fileName}
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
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
              </div>
              <div className="px-3 py-2.5 flex items-center justify-between text-[11px] border-t border-neutral-100">
                <span className="truncate font-mono text-neutral-500 max-w-[110px]">
                  {photo.fileName}
                </span>
                <button
                  type="button"
                  onClick={() => handleDownload([photo.id])}
                  className="text-neutral-800 hover:text-neutral-950 font-medium inline-flex items-center gap-1 transition-colors"
                >
                  <Download className="w-3 h-3" />
                  Save
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {activePhoto && (
        <div
          className="fixed inset-0 z-50 bg-neutral-950/95 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxId(null)}
        >
          <div className="max-w-5xl w-full space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between text-white text-xs font-mono bg-white/5 border border-white/10 rounded-lg px-4 py-2.5">
              <span className="truncate">{activePhoto.fileName}</span>
              <button
                type="button"
                onClick={() => setLightboxId(null)}
                className="p-1.5 rounded-md bg-white/10 hover:bg-white/20 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="relative flex items-center justify-center min-h-[240px]">
              <img
                key={activePhoto.id}
                src={resolveDisplayMediaUrl(activePhoto.serveUrl)}
                alt={activePhoto.fileName}
                width={activePhoto.width ?? undefined}
                height={activePhoto.height ?? undefined}
                onError={(e) => {
                  if (e.currentTarget.dataset.fallbackUsed) return;
                  e.currentTarget.dataset.fallbackUsed = '1';
                  e.currentTarget.src = resolveMediaUrl(activePhoto.thumbnailUrl);
                }}
                className="max-h-[82vh] max-w-[92vw] mx-auto rounded-lg object-contain"
              />
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
