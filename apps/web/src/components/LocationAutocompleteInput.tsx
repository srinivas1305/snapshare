import type { LocationSuggestion } from '@snapshare/api-client';
import { buildGoogleMapsUrl, buildOsmEmbedUrl } from '@snapshare/shared';
import {
  Crosshair,
  ExternalLink,
  Link2,
  Loader2,
  Map as MapIcon,
  MapPin,
  X,
} from 'lucide-react';
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import MapPinPickerModal from '@/components/MapPinPickerModal';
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

const TIMEZONE_TO_COUNTRY: Record<string, string> = {
  'Asia/Kolkata': 'in',
  'Asia/Calcutta': 'in',
  'Asia/Dubai': 'ae',
  'Asia/Singapore': 'sg',
  'Asia/Tokyo': 'jp',
  'Asia/Bangkok': 'th',
  'Asia/Kuala_Lumpur': 'my',
  'Europe/London': 'gb',
  'Europe/Paris': 'fr',
  'Europe/Berlin': 'de',
  'Europe/Rome': 'it',
  'Europe/Madrid': 'es',
  'Europe/Zurich': 'ch',
  'America/New_York': 'us',
  'America/Chicago': 'us',
  'America/Denver': 'us',
  'America/Los_Angeles': 'us',
  'America/Phoenix': 'us',
  'America/Toronto': 'ca',
  'America/Vancouver': 'ca',
  'Australia/Sydney': 'au',
  'Australia/Melbourne': 'au',
};

function inferBrowserCountryCode(): string | null {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && TIMEZONE_TO_COUNTRY[tz]) {
      return TIMEZONE_TO_COUNTRY[tz];
    }
    const lang = typeof navigator !== 'undefined' ? navigator.language || '' : '';
    const parts = lang.split(/[-_]/);
    if (parts.length === 2 && parts[1] && parts[1].length === 2) {
      return parts[1].toLowerCase();
    }
  } catch {
    // Ignore browser environment limitations
  }
  return null;
}

function looksLikeLinkOrCoords(raw: string): boolean {
  const text = raw.trim();
  if (!text) return false;
  if (/^\(?\s*(?:geo:)?-?\d{1,2}\.\d+\s*[,;\s]\s*-?\d{1,3}\.\d+\s*\)?$/i.test(text)) {
    return true;
  }
  const lower = text.toLowerCase();
  if (lower.startsWith('http://') || lower.startsWith('https://') || lower.startsWith('geo:')) {
    return true;
  }
  return (
    lower.includes('maps.app.goo.gl/') ||
    lower.includes('goo.gl/maps') ||
    lower.includes('google.com/maps') ||
    lower.includes('maps.google.') ||
    lower.includes('maps.apple.com') ||
    lower.includes('openstreetmap.org')
  );
}

export default function LocationAutocompleteInput({
  id = 'occ-venue',
  value,
  onChange,
  disabled = false,
  label = 'Venue Location (optional)',
  placeholder = 'Search venue + city, paste Google Maps link, or pick on map',
}: LocationAutocompleteInputProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const userEditedRef = useRef(false);
  const addressAutoFilledRef = useRef(Boolean(value.venueAddress && value.venueLat !== null));
  const latestValueRef = useRef(value);
  latestValueRef.current = value;

  const countryCode = useMemo(() => inferBrowserCountryCode(), []);

  const [biasCoords, setBiasCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locatingBias, setLocatingBias] = useState(false);

  const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
  const [provider, setProvider] = useState<string>('openstreetmap');
  const [hasSearched, setHasSearched] = useState(false);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resolvingLink, setResolvingLink] = useState(false);
  const [linkNotice, setLinkNotice] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [showMapPreview, setShowMapPreview] = useState(false);
  const [mapPickerOpen, setMapPickerOpen] = useState(false);
  const [showAddressField, setShowAddressField] = useState(
    Boolean(value.venueAddress || value.venueLat !== null)
  );

  useEffect(() => {
    if (disabled || typeof navigator === 'undefined') return;
    if (!navigator.geolocation || !navigator.permissions?.query) return;
    let cancelled = false;
    navigator.permissions
      .query({ name: 'geolocation' })
      .then((perm) => {
        if (cancelled || perm.state !== 'granted') return;
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            if (!cancelled) {
              setBiasCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
            }
          },
          () => undefined,
          { maximumAge: 300_000, timeout: 5000 }
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [disabled]);

  const applySuggestion = (item: LocationSuggestion, notice?: string) => {
    userEditedRef.current = false;
    addressAutoFilledRef.current = true;
    onChange({
      venueName: item.name,
      venueAddress: item.address,
      venueLat: item.lat,
      venueLng: item.lng,
      venuePlaceId: item.placeId,
    });
    setOpen(false);
    setSuggestions([]);
    setHasSearched(false);
    setActiveIndex(-1);
    setShowAddressField(true);
    setLinkNotice(notice ?? null);
  };

  useEffect(() => {
    if (disabled) return;
    if (!userEditedRef.current) {
      return;
    }

    const q = value.venueName.trim();
    if (q.length < 2) {
      setSuggestions([]);
      setHasSearched(false);
      setOpen(false);
      setLoading(false);
      return;
    }

    let cancelled = false;
    const isLink = looksLikeLinkOrCoords(q);
    const delayMs = isLink ? 120 : 300;

    const timer = window.setTimeout(async () => {
      setLoading(true);
      if (isLink) {
        setResolvingLink(true);
        try {
          const resolved = await api.locations.resolveLink(q);
          if (!cancelled && resolved.suggestion) {
            applySuggestion(resolved.suggestion, 'Pinned exact location from link');
            return;
          }
        } catch {
          // Fall through cleanly to normal search / empty state
        } finally {
          if (!cancelled) setResolvingLink(false);
        }
      }

      try {
        const res = await api.locations.suggest(q, {
          limit: 6,
          lat: biasCoords?.lat ?? null,
          lng: biasCoords?.lng ?? null,
          countryCode,
        });
        if (!cancelled) {
          setSuggestions(res.suggestions ?? []);
          if (res.provider) setProvider(res.provider);
          setHasSearched(true);
          setOpen(true);
          setActiveIndex(-1);
        }
      } catch {
        if (!cancelled) {
          setSuggestions([]);
          setHasSearched(true);
          setOpen(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [value.venueName, disabled, biasCoords?.lat, biasCoords?.lng, countryCode]);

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

  const handleEnableNearMe = () => {
    if (biasCoords) {
      setBiasCoords(null);
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    setLocatingBias(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (latestValueRef.current.venueName.trim().length >= 2 && latestValueRef.current.venueLat === null) {
          userEditedRef.current = true;
        }
        setBiasCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setLocatingBias(false);
      },
      () => setLocatingBias(false),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleClear = () => {
    userEditedRef.current = false;
    addressAutoFilledRef.current = false;
    onChange({
      venueName: '',
      venueAddress: '',
      venueLat: null,
      venueLng: null,
      venuePlaceId: null,
    });
    setSuggestions([]);
    setHasSearched(false);
    setOpen(false);
    setShowMapPreview(false);
    setLinkNotice(null);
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
      applySuggestion(suggestions[activeIndex]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  const hasCoords = value.venueLat !== null && value.venueLng !== null;
  const mapsUrl = buildGoogleMapsUrl(value);
  const googleFallbackSearchUrl =
    buildGoogleMapsUrl({ venueName: value.venueName.trim() || 'wedding venue' }) ||
    'https://www.google.com/maps';

  return (
    <div ref={containerRef} className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="label mb-0">
          {label}
        </label>
        <div className="flex flex-wrap items-center gap-2">
          {!disabled && (
            <>
              <button
                type="button"
                onClick={handleEnableNearMe}
                disabled={locatingBias}
                title="Prioritize venue suggestions near your current GPS location"
                className={`text-[11px] font-medium inline-flex items-center gap-1 px-2 py-0.5 rounded-md border transition-colors ${
                  biasCoords
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                    : 'border-neutral-200 bg-white text-neutral-600 hover:text-neutral-900 hover:border-neutral-300'
                }`}
              >
                {locatingBias ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Crosshair className="w-3 h-3" />
                )}
                {biasCoords ? 'Near me active' : 'Near me'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setMapPickerOpen(true);
                }}
                className="text-[11px] font-medium inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-neutral-200 bg-white text-neutral-700 hover:text-neutral-900 hover:border-neutral-300 transition-colors"
              >
                <MapIcon className="w-3 h-3" />
                Pick on map
              </button>
            </>
          )}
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
      </div>

      <div className="relative">
        <MapPin className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          id={id}
          type="text"
          disabled={disabled}
          value={value.venueName}
          onChange={(e) => {
            const nextName = e.target.value;
            userEditedRef.current = true;
            const prev = latestValueRef.current;
            const shouldClearAutoAddr = addressAutoFilledRef.current;
            if (shouldClearAutoAddr) {
              addressAutoFilledRef.current = false;
            }
            setLinkNotice(null);
            onChange({
              ...prev,
              venueName: nextName,
              venueAddress: shouldClearAutoAddr ? '' : prev.venueAddress,
              venueLat: null,
              venueLng: null,
              venuePlaceId: null,
            });
          }}
          onFocus={() => {
            if (suggestions.length > 0 || hasSearched) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={open}
          className="input-field pl-9 pr-14"
        />

        <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
          {(loading || resolvingLink) && (
            <Loader2 className="w-3.5 h-3.5 text-neutral-400 animate-spin" />
          )}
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

        {open && (suggestions.length > 0 || hasSearched) && (
          <div className="absolute left-0 right-0 mt-1.5 z-40 rounded-xl border border-neutral-200 bg-white shadow-xl overflow-hidden">
            {suggestions.length > 0 ? (
              <ul
                role="listbox"
                aria-label="Location suggestions"
                className="max-h-60 overflow-y-auto divide-y divide-neutral-100"
              >
                {suggestions.map((item, idx) => (
                  <li key={`${item.lat}-${item.lng}-${idx}`}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={idx === activeIndex}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => applySuggestion(item)}
                      className={`w-full text-left px-3.5 py-2.5 flex items-start gap-2.5 text-xs transition-colors ${
                        idx === activeIndex ? 'bg-stone-100' : 'hover:bg-stone-50'
                      }`}
                    >
                      <MapPin className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p className="font-medium text-neutral-900 truncate">{item.name}</p>
                          {item.category && (
                            <span className="shrink-0 text-[10px] px-1.5 py-0.5 rounded bg-stone-100 text-neutral-600 border border-neutral-200/80">
                              {item.category}
                            </span>
                          )}
                          {typeof item.distanceKm === 'number' && (
                            <span className="shrink-0 text-[10px] text-neutral-400 ml-auto tabular-nums">
                              {item.distanceKm < 1
                                ? `${Math.round(item.distanceKm * 1000)} m`
                                : `${item.distanceKm.toFixed(1)} km`}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-neutral-500 truncate mt-0.5">{item.address}</p>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="px-3.5 py-3 text-xs text-neutral-600 space-y-1">
                <p className="font-medium text-neutral-800">
                  No exact match in map directory for &ldquo;{value.venueName.trim()}&rdquo;
                </p>
                <p className="text-[11px] text-neutral-500">
                  Tip: include the city name, paste a Google Maps share link directly above, or drop a pin on the map.
                </p>
              </div>
            )}

            <div className="px-3.5 py-2 bg-stone-50 border-t border-neutral-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500">
              <span className="inline-flex items-center gap-1">
                <Link2 className="w-3 h-3" />
                {provider === 'google_places'
                  ? 'Google Places · Paste link or drop pin anytime'
                  : 'OpenStreetMap · Paste Google Maps link if unlisted'}
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setOpen(false);
                    setMapPickerOpen(true);
                  }}
                  className="font-medium text-neutral-800 hover:text-neutral-950 underline underline-offset-2"
                >
                  Drop pin on map
                </button>
                <a
                  href={googleFallbackSearchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onMouseDown={(e) => e.preventDefault()}
                  className="font-medium text-neutral-700 hover:text-neutral-950 inline-flex items-center gap-0.5 underline underline-offset-2"
                >
                  Find on Google Maps
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
              </div>
            </div>
          </div>
        )}
      </div>

      {linkNotice && (
        <p className="text-[11px] text-emerald-700 font-medium">{linkNotice}</p>
      )}

      {!disabled && !showAddressField && !hasCoords && !value.venueAddress && value.venueName.trim() && (
        <div className="flex items-center justify-between gap-2 text-[11px] text-neutral-500">
          <span>Not pinned yet — pick from suggestions, paste a Maps link, or drop a pin.</span>
          <button
            type="button"
            onClick={() => setShowAddressField(true)}
            className="underline underline-offset-2 text-neutral-700 hover:text-neutral-900 shrink-0"
          >
            Add address manually
          </button>
        </div>
      )}

      {(hasCoords || value.venueAddress || showAddressField) && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              disabled={disabled}
              value={value.venueAddress}
              onChange={(e) => {
                addressAutoFilledRef.current = false;
                onChange({ ...value, venueAddress: e.target.value });
              }}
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

      <MapPinPickerModal
        open={mapPickerOpen}
        initialLat={value.venueLat}
        initialLng={value.venueLng}
        biasLat={biasCoords?.lat}
        biasLng={biasCoords?.lng}
        countryCode={countryCode}
        typedVenueName={value.venueName}
        onClose={() => setMapPickerOpen(false)}
        onConfirm={(picked) => {
          userEditedRef.current = false;
          addressAutoFilledRef.current = true;
          onChange({
            venueName: value.venueName.trim() || picked.suggestedName,
            venueAddress: picked.address,
            venueLat: picked.lat,
            venueLng: picked.lng,
            venuePlaceId: null,
          });
          setShowAddressField(true);
          setMapPickerOpen(false);
          setLinkNotice('Venue coordinates pinned from map');
        }}
      />
    </div>
  );
}
