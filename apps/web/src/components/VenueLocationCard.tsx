import { buildGoogleMapsUrl, buildOsmEmbedUrl } from '@snapshare/shared';
import { ExternalLink, MapPin } from 'lucide-react';
import { useState } from 'react';

interface VenueLocationCardProps {
  venueName?: string | null;
  venueAddress?: string | null;
  venueLat?: number | null;
  venueLng?: number | null;
  venuePlaceId?: string | null;
  venueMapUrl?: string | null;
  accentColor?: string;
  variant?: 'inline' | 'card';
}

export default function VenueLocationCard({
  venueName,
  venueAddress,
  venueLat,
  venueLng,
  venuePlaceId,
  venueMapUrl,
  variant = 'inline',
}: VenueLocationCardProps) {
  const [showMap, setShowMap] = useState(false);

  const label = (venueName || venueAddress || '').trim();
  const subLabel =
    venueName && venueAddress && venueAddress.trim() !== venueName.trim()
      ? venueAddress.trim()
      : null;

  const mapsUrl =
    venueMapUrl ||
    buildGoogleMapsUrl({
      venueName,
      venueAddress,
      venueLat,
      venueLng,
      venuePlaceId,
    });

  if (!label || !mapsUrl) return null;

  const hasCoords =
    typeof venueLat === 'number' &&
    Number.isFinite(venueLat) &&
    typeof venueLng === 'number' &&
    Number.isFinite(venueLng);

  if (variant === 'inline') {
    return (
      <a
        href={mapsUrl}
        target="_blank"
        rel="noopener noreferrer"
        title={subLabel ? `${label} — ${subLabel} (Open in Google Maps)` : 'Open in Google Maps'}
        className="inline-flex items-center gap-1.5 text-xs text-neutral-600 hover:text-neutral-900 underline-offset-4 hover:underline transition-colors max-w-full"
      >
        <MapPin className="w-3.5 h-3.5 text-accent shrink-0" />
        <span className="truncate">{label}</span>
        <ExternalLink className="w-3 h-3 text-neutral-400 shrink-0" />
      </a>
    );
  }

  return (
    <div className="rounded-xl border border-neutral-200/90 bg-stone-50/75 overflow-hidden">
      <div className="p-3.5 sm:px-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-white border border-neutral-200 flex items-center justify-center shrink-0 mt-0.5">
            <MapPin className="w-4 h-4 text-accent" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-neutral-900 truncate">{label}</p>
            {subLabel && <p className="text-[11px] text-neutral-500 line-clamp-2">{subLabel}</p>}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {hasCoords && (
            <button
              type="button"
              onClick={() => setShowMap((prev) => !prev)}
              className="btn-secondary text-xs py-1.5 px-3"
            >
              {showMap ? 'Hide map' : 'View map'}
            </button>
          )}
          <a
            href={mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-secondary text-xs py-1.5 px-3"
          >
            Open in Google Maps
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {showMap && hasCoords && venueLat !== null && venueLng !== null && (
        <div className="h-44 border-t border-neutral-200/80 bg-stone-100">
          <iframe
            title={`Venue map for ${label}`}
            src={buildOsmEmbedUrl(venueLat, venueLng)}
            className="w-full h-full border-0"
            loading="lazy"
          />
        </div>
      )}
    </div>
  );
}
