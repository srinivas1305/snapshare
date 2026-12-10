import type { LocationSuggestion } from '@snapshare/api-client';
import { buildGoogleMapsUrl, buildOsmEmbedUrl } from '@snapshare/shared';
import { ExternalLink, Loader2, MapPin, X } from 'lucide-react';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';

export interface VenueLocationValue {
  venueName: string;
  venueAddress: string;
  venueLat: number | null;
  venueLng: number | null;
  venuePlaceId: string | null;
}

interface LocationAutocompleteInputProps {
  id?: string;
  value: VenueLocationValue;
  onChange: (next: VenueLocationValue) => void;
  disabled?: boolean;
  label?: string;
  placeholder?: string;
}

export default function LocationAutocompleteInput({
  id = 'occ-venue',
  value,
  onChange,
  disabled = false,
  label = 'Venue Location (optional)',
  placeholder = 'Search venue, hotel, or address (e.g. Taj Falaknuma Palace)',
}: LocationAutocompleteInputProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const skipSearchRef = useRef(false);

  const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [showMapPreview, setShowMapPreview] = useState(false);

  useEffect(() => {
    if (disabled) return;
    if (skipSearchRef.current) {
      skipSearchRef.current = false;
      return;
    }

    const q = value.venueName.trim();
    if (q.length < 2) {
      setSuggestions([]);
      setOpen(false);
      setLoading(false);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await api.locations.suggest(q, 6);
        if (!cancelled) {
          setSuggestions(res.suggestions ?? []);
          setOpen((res.suggestions ?? []).length > 0);
          setActiveIndex(-1);
        }
      } catch {
        if (!cancelled) {
          setSuggestions([]);
          setOpen(false);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [value.venueName, disabled]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  const handleSelectSuggestion = (item: LocationSuggestion) => {
    skipSearchRef.current = true;
    onChange({
      venueName: item.name,
      venueAddress: item.address,
      venueLat: item.lat,
      venueLng: item.lng,
      venuePlaceId: item.placeId,
    });
    setOpen(false);
    setSuggestions([]);
    setActiveIndex(-1);
  };

  const handleClear = () => {
    skipSearchRef.current = true;
    onChange({
      venueName: '',
      venueAddress: '',
      venueLat: null,
      venueLng: null,
      venuePlaceId: null,
    });
    setSuggestions([]);
    setOpen(false);
    setShowMapPreview(false);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!open || suggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (e.key === 'Enter' && activeIndex >= 0 && suggestions[activeIndex]) {
      e.preventDefault();
      handleSelectSuggestion(suggestions[activeIndex]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  const hasCoords = value.venueLat !== null && value.venueLng !== null;
  const mapsUrl = buildGoogleMapsUrl(value);

  return (
    <div ref={containerRef} className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="label mb-0">
          {label}
        </label>
        {mapsUrl && (
          <a
            href={mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[11px] font-medium text-neutral-700 hover:text-neutral-900 inline-flex items-center gap-1 underline underline-offset-4"
          >
            Open in Google Maps
            <ExternalLink className="w-3 h-3" />
          </a>
        )}
      </div>

      <div className="relative">
        <MapPin className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          id={id}
          type="text"
          disabled={disabled}
          value={value.venueName}
          onChange={(e) =>
            onChange({
              ...value,
              venueName: e.target.value,
              venueLat: null,
              venueLng: null,
              venuePlaceId: null,
            })
          }
          onFocus={() => {
            if (suggestions.length > 0) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={open}
          className="input-field pl-9 pr-14"
        />

        <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
          {loading && <Loader2 className="w-3.5 h-3.5 text-neutral-400 animate-spin" />}
          {!disabled && (value.venueName || value.venueAddress || hasCoords) && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Clear venue location"
              className="p-1 rounded text-neutral-400 hover:text-neutral-800 hover:bg-stone-100 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {open && suggestions.length > 0 && (
          <ul
            role="listbox"
            aria-label="Location suggestions"
            className="absolute left-0 right-0 mt-1.5 z-40 rounded-xl border border-neutral-200 bg-white shadow-xl max-h-64 overflow-y-auto divide-y divide-neutral-100"
          >
            {suggestions.map((item, idx) => (
              <li key={`${item.lat}-${item.lng}-${idx}`}>
                <button
                  type="button"
                  role="option"
                  aria-selected={idx === activeIndex}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleSelectSuggestion(item)}
                  className={`w-full text-left px-3.5 py-2.5 flex items-start gap-2.5 text-xs transition-colors ${
                    idx === activeIndex ? 'bg-stone-100' : 'hover:bg-stone-50'
                  }`}
                >
                  <MapPin className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-neutral-900 truncate">{item.name}</p>
                    <p className="text-[11px] text-neutral-500 truncate">{item.address}</p>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {(hasCoords || value.venueAddress) && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              disabled={disabled}
              value={value.venueAddress}
              onChange={(e) => onChange({ ...value, venueAddress: e.target.value })}
              placeholder="Full venue address / landmark (optional)"
              aria-label="Venue street address"
              className="input-field flex-1 min-w-[200px] text-xs py-1.5"
            />
            {hasCoords && value.venueLat !== null && value.venueLng !== null && (
              <button
                type="button"
                onClick={() => setShowMapPreview((prev) => !prev)}
                className="btn-secondary text-[11px] py-1.5 px-3 shrink-0"
              >
                <MapPin className="w-3 h-3 text-emerald-600" />
                {showMapPreview ? 'Hide map' : 'Pinned on map · Preview'}
              </button>
            )}
          </div>

          {showMapPreview && value.venueLat !== null && value.venueLng !== null && (
            <div className="rounded-xl overflow-hidden border border-neutral-200 bg-stone-100 h-44">
              <iframe
                title={`Map preview for ${value.venueName || 'venue'}`}
                src={buildOsmEmbedUrl(value.venueLat, value.venueLng)}
                className="w-full h-full border-0"
                loading="lazy"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
