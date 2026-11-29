import { formatEventDate } from '@snapshare/shared';
import { useQuery } from '@tanstack/react-query';
import { CheckSquare, Download, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import BrandMark from '@/components/BrandMark';
import { api, resolveMediaUrl, triggerBlobDownload } from '@/lib/api';

export default function DeliveryPackPage() {
  const { code = '', deliveryId = '' } = useParams();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [downloading, setDownloading] = useState(false);
  const [lightboxId, setLightboxId] = useState<string | null>(null);

  const packQuery = useQuery({
    queryKey: ['delivery-pack', deliveryId],
    queryFn: () => api.delivery.getPack(deliveryId),
    enabled: Boolean(deliveryId),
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
      <div className="max-w-4xl mx-auto px-4 py-16 text-sm font-mono text-neutral-500">
        Loading your personal photo pack...
      </div>
    );
  }

  const pack = packQuery.data;
  if (!pack) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-3">
        <h1 className="text-xl font-display font-bold text-neutral-900">Photo pack not found</h1>
        <Link to={`/gallery/${code}`} className="btn-secondary">
          Open gallery
        </Link>
      </div>
    );
  }

  const activePhoto = pack.photos.find((p) => p.id === lightboxId);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <header className="border-b border-neutral-200 pb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <BrandMark
            logoUrl={pack.occasion.logoUrl}
            name={pack.occasion.brandName || pack.occasion.name}
            accentColor={pack.occasion.accentColor}
            size="lg"
          />
          <div>
            <p className="text-[11px] font-mono uppercase tracking-wider text-neutral-500">
              Personal Photo Pack · {pack.photos.length} photos
            </p>
            <h1 className="text-2xl font-display font-bold text-neutral-900">
              {pack.occasion.name}
            </h1>
            <p className="text-xs text-neutral-500">{formatEventDate(pack.occasion.date)}</p>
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
            className="btn-primary text-xs py-1.5 px-3"
            style={{ backgroundColor: pack.occasion.accentColor }}
          >
            <Download className="w-3.5 h-3.5" />
            {downloading ? 'Preparing...' : `Download (${selectedIds.size})`}
          </button>
        </div>
      </header>

      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
        {pack.photos.map((photo) => {
          const isSelected = selectedIds.has(photo.id);
          return (
            <div
              key={photo.id}
              className={`rounded-lg border overflow-hidden bg-white ${
                isSelected ? 'border-neutral-900 ring-1 ring-neutral-900' : 'border-neutral-200'
              }`}
            >
              <div className="relative aspect-square bg-neutral-100">
                <button
                  type="button"
                  onClick={() => setLightboxId(photo.id)}
                  className="block w-full h-full"
                >
                  <img
                    src={resolveMediaUrl(photo.thumbnailUrl)}
                    alt={photo.fileName}
                    className="w-full h-full object-cover"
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
              </div>
              <div className="p-2 flex items-center justify-between text-[11px]">
                <span className="truncate font-mono text-neutral-500 max-w-[110px]">
                  {photo.fileName}
                </span>
                <button
                  type="button"
                  onClick={() => handleDownload([photo.id])}
                  className="text-neutral-800 font-medium inline-flex items-center gap-1"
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
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
          onClick={() => setLightboxId(null)}
        >
          <div className="max-w-4xl w-full space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between text-white text-xs font-mono">
              <span>{activePhoto.fileName}</span>
              <button
                type="button"
                onClick={() => setLightboxId(null)}
                className="p-1.5 rounded bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={resolveMediaUrl(activePhoto.serveUrl)}
              alt={activePhoto.fileName}
              className="max-h-[82vh] mx-auto rounded object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
