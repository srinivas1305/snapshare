import type { LocationSuggestion } from '@snapshare/api-client';
import { buildGoogleMapsUrl } from '@snapshare/shared';
import {
  Check,
  Crosshair,
  ExternalLink,
  Loader2,
  MapPin,
  Minus,
  Plus,
  Search,
  X,
} from 'lucide-react';
import {
  type MouseEvent as ReactMouseEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { api } from '@/lib/api';

const TILE_SIZE = 256;

function latLngToTileXY(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const n = 2 ** zoom;
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const latRad = (clampedLat * Math.PI) / 180;
  const x = ((lng + 180) / 360) * n;
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { x, y };
}

function tileXYToLatLng(x: number, y: number, zoom: number): { lat: number; lng: number } {
  const n = 2 ** zoom;
  const wrappedX = ((x % n) + n) % n;
  const clampedY = Math.max(1e-6, Math.min(n - 1e-6, y));
  const lng = (wrappedX / n) * 360 - 180;
  const mercN = Math.PI - (2 * Math.PI * clampedY) / n;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(mercN) - Math.exp(-mercN)));
  return {
    lat: Math.max(-85, Math.min(85, lat)),
    lng,
  };
}

function defaultCenterForCountry(countryCode?: string | null): { lat: number; lng: number; zoom: number } {
  switch ((countryCode || '').toLowerCase()) {
    case 'in':
      return { lat: 20.5937, lng: 78.9629, zoom: 5 };
    case 'us':
      return { lat: 39.8283, lng: -98.5795, zoom: 4 };
    case 'gb':
      return { lat: 53.5, lng: -2.0, zoom: 6 };
    case 'ca':
      return { lat: 56.1304, lng: -106.3468, zoom: 4 };
    case 'au':
      return { lat: -25.2744, lng: 133.7751, zoom: 4 };
    case 'ae':
      return { lat: 25.2048, lng: 55.2708, zoom: 11 };
    case 'sg':
      return { lat: 1.3521, lng: 103.8198, zoom: 12 };
    default:
      return { lat: 20.0, lng: 0.0, zoom: 2 };
  }
}

export interface MapPinConfirmPayload {
  lat: number;
  lng: number;
  suggestedName: string;
  address: string;
}

interface MapPinPickerModalProps {
  open: boolean;
  initialLat: number | null;
  initialLng: number | null;
  biasLat?: number | null;
  biasLng?: number | null;
  countryCode?: string | null;
  typedVenueName?: string;
  onClose: () => void;
  onConfirm: (payload: MapPinConfirmPayload) => void;
}

export default function MapPinPickerModal({
  open,
  initialLat,
  initialLng,
  biasLat,
  biasLng,
  countryCode,
  typedVenueName = '',
  onClose,
  onConfirm,
}: MapPinPickerModalProps) {
  const mapBoxRef = useRef<HTMLDivElement>(null);
  const dragStateRef = useRef<{
    dragging: boolean;
    startX: number;
    startY: number;
    startCenterX: number;
    startCenterY: number;
    movedPx: number;
  } | null>(null);

  const fallback = defaultCenterForCountry(countryCode);
  const startCoords =
    initialLat !== null && initialLng !== null
      ? { lat: initialLat, lng: initialLng, zoom: 16 }
      : biasLat != null && biasLng != null
        ? { lat: biasLat, lng: biasLng, zoom: 13 }
        : fallback;

  const [center, setCenter] = useState<{ lat: number; lng: number }>({
    lat: startCoords.lat,
    lng: startCoords.lng,
  });
  const [zoom, setZoom] = useState<number>(startCoords.zoom);
  const [pin, setPin] = useState<{ lat: number; lng: number }>({
    lat: startCoords.lat,
    lng: startCoords.lng,
  });
  const [viewport, setViewport] = useState<{ width: number; height: number }>({
    width: 560,
    height: 320,
  });

  const [jumpQuery, setJumpQuery] = useState(typedVenueName);
  const [jumpResults, setJumpResults] = useState<LocationSuggestion[]>([]);
  const [searchingJump, setSearchingJump] = useState(false);

  const [reverseLoading, setReverseLoading] = useState(false);
  const [resolvedPinInfo, setResolvedPinInfo] = useState<LocationSuggestion | null>(null);
  const [locatingMe, setLocatingMe] = useState(false);

  useEffect(() => {
    if (!open) return;
    const base =
      initialLat !== null && initialLng !== null
        ? { lat: initialLat, lng: initialLng, zoom: 16 }
        : biasLat != null && biasLng != null
          ? { lat: biasLat, lng: biasLng, zoom: 13 }
          : defaultCenterForCountry(countryCode);
    setCenter({ lat: base.lat, lng: base.lng });
    setPin({ lat: base.lat, lng: base.lng });
    setZoom(base.zoom);
    setJumpQuery(typedVenueName);
    setJumpResults([]);
  }, [open, initialLat, initialLng, biasLat, biasLng, countryCode, typedVenueName]);

  useEffect(() => {
    if (!open || !mapBoxRef.current) return;
    const measure = () => {
      if (!mapBoxRef.current) return;
      const rect = mapBoxRef.current.getBoundingClientRect();
      if (rect.width > 50 && rect.height > 50) {
        setViewport({ width: rect.width, height: rect.height });
      }
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setReverseLoading(true);
      try {
        const res = await api.locations.reverse(pin.lat, pin.lng);
        if (!cancelled) {
          setResolvedPinInfo(res);
        }
      } catch {
        if (!cancelled) {
          setResolvedPinInfo(null);
        }
      } finally {
        if (!cancelled) setReverseLoading(false);
      }
    }, 240);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, pin.lat, pin.lng]);

  const { tiles, pinScreenPos } = useMemo(() => {
    const n = 2 ** zoom;
    const centerTile = latLngToTileXY(center.lat, center.lng, zoom);
    const minTx = Math.floor(centerTile.x - viewport.width / (2 * TILE_SIZE)) - 1;
    const maxTx = Math.floor(centerTile.x + viewport.width / (2 * TILE_SIZE)) + 1;
    const minTy = Math.floor(centerTile.y - viewport.height / (2 * TILE_SIZE)) - 1;
    const maxTy = Math.floor(centerTile.y + viewport.height / (2 * TILE_SIZE)) + 1;

    const tileList: Array<{ key: string; url: string; left: number; top: number }> = [];
    for (let ty = minTy; ty <= maxTy; ty++) {
      if (ty < 0 || ty >= n) continue;
      for (let tx = minTx; tx <= maxTx; tx++) {
        const wrappedX = ((tx % n) + n) % n;
        tileList.push({
          key: `${zoom}-${tx}-${ty}`,
          url: `https://tile.openstreetmap.org/${zoom}/${wrappedX}/${ty}.png`,
          left: (tx - centerTile.x) * TILE_SIZE + viewport.width / 2,
          top: (ty - centerTile.y) * TILE_SIZE + viewport.height / 2,
        });
      }
    }

    const pinTile = latLngToTileXY(pin.lat, pin.lng, zoom);
    return {
      tiles: tileList,
      pinScreenPos: {
        x: (pinTile.x - centerTile.x) * TILE_SIZE + viewport.width / 2,
        y: (pinTile.y - centerTile.y) * TILE_SIZE + viewport.height / 2,
      },
    };
  }, [center.lat, center.lng, zoom, viewport.width, viewport.height, pin.lat, pin.lng]);

  if (!open) return null;

  const handleMapMouseDown = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const centerTile = latLngToTileXY(center.lat, center.lng, zoom);
    dragStateRef.current = {
      dragging: true,
      startX: e.clientX,
      startY: e.clientY,
      startCenterX: centerTile.x,
      startCenterY: centerTile.y,
      movedPx: 0,
    };
  };

  const handleMapMouseMove = (e: ReactMouseEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || !drag.dragging) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    drag.movedPx = Math.max(drag.movedPx, Math.hypot(dx, dy));
    const next = tileXYToLatLng(
      drag.startCenterX - dx / TILE_SIZE,
      drag.startCenterY - dy / TILE_SIZE,
      zoom
    );
    setCenter(next);
  };

  const handleMapMouseUp = (e: ReactMouseEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (drag) {
      drag.dragging = false;
      const moved = drag.movedPx;
      dragStateRef.current = null;
      if (moved >= 6) return;
    }
    if (!mapBoxRef.current) return;
    const rect = mapBoxRef.current.getBoundingClientRect();
    const clickDx = e.clientX - rect.left - rect.width / 2;
    const clickDy = e.clientY - rect.top - rect.height / 2;
    const centerTile = latLngToTileXY(center.lat, center.lng, zoom);
    const clicked = tileXYToLatLng(
      centerTile.x + clickDx / TILE_SIZE,
      centerTile.y + clickDy / TILE_SIZE,
      zoom
    );
    setPin(clicked);
  };

  const handleJumpSearch = async () => {
    const q = jumpQuery.trim();
    if (q.length < 2) return;
    setSearchingJump(true);
    try {
      const res = await api.locations.suggest(q, {
        limit: 5,
        lat: biasLat ?? center.lat,
        lng: biasLng ?? center.lng,
        countryCode: countryCode ?? undefined,
      });
      setJumpResults(res.suggestions ?? []);
    } catch {
      setJumpResults([]);
    } finally {
      setSearchingJump(false);
    }
  };

  const handleCenterOnMe = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    setLocatingMe(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setCenter(coords);
        setPin(coords);
        setZoom((z) => Math.max(z, 15));
        setLocatingMe(false);
      },
      () => setLocatingMe(false),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const googlePreviewUrl =
    buildGoogleMapsUrl({
      venueLat: pin.lat,
      venueLng: pin.lng,
    }) || '#';

  const displayAddr =
    resolvedPinInfo?.address || `${pin.lat.toFixed(6)}, ${pin.lng.toFixed(6)}`;
  const suggestedName =
    typedVenueName.trim() || resolvedPinInfo?.name || `Pinned Venue (${pin.lat.toFixed(4)}, ${pin.lng.toFixed(4)})`;

  return (
    <div
      className="fixed inset-0 z-50 bg-neutral-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Pin venue location on map"
    >
      <div className="bg-white rounded-2xl border border-neutral-200 shadow-2xl w-full max-w-2xl overflow-hidden animate-slide-up">
        <div className="px-5 py-3.5 border-b border-neutral-200 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-neutral-900">Pin exact venue on map</h3>
            <p className="text-[11px] text-neutral-500">
              Jump to an area, drag the map, and click anywhere to drop your Google Maps pin.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close map picker"
            className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-900 hover:bg-stone-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div className="relative flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={jumpQuery}
                onChange={(e) => setJumpQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleJumpSearch();
                  }
                }}
                placeholder="Jump to city, road, or neighborhood (e.g. Gachibowli Hyderabad)"
                aria-label="Search area on map"
                className="input-field pl-8 py-1.5 text-xs"
              />
            </div>
            <button
              type="button"
              onClick={() => void handleJumpSearch()}
              disabled={searchingJump || jumpQuery.trim().length < 2}
              className="btn-secondary text-xs py-1.5 px-3 shrink-0"
            >
              {searchingJump ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Find area'}
            </button>
            <button
              type="button"
              onClick={handleCenterOnMe}
              disabled={locatingMe}
              title="Center on my current location"
              className="btn-secondary text-xs py-1.5 px-2.5 shrink-0"
            >
              {locatingMe ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Crosshair className="w-3.5 h-3.5" />
              )}
              Near me
            </button>

            {jumpResults.length > 0 && (
              <ul className="absolute left-0 right-0 top-full mt-1 z-30 rounded-xl border border-neutral-200 bg-white shadow-xl max-h-48 overflow-y-auto divide-y divide-neutral-100">
                {jumpResults.map((item, idx) => (
                  <li key={`${item.lat}-${item.lng}-${idx}`}>
                    <button
                      type="button"
                      onClick={() => {
                        setCenter({ lat: item.lat, lng: item.lng });
                        setPin({ lat: item.lat, lng: item.lng });
                        setZoom(16);
                        setJumpResults([]);
                      }}
                      className="w-full text-left px-3 py-2 text-xs hover:bg-stone-50 flex items-center gap-2"
                    >
                      <MapPin className="w-3.5 h-3.5 text-accent shrink-0" />
                      <div className="min-w-0">
                        <p className="font-medium text-neutral-900 truncate">{item.name}</p>
                        <p className="text-[11px] text-neutral-500 truncate">{item.address}</p>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div
            ref={mapBoxRef}
            data-testid="interactive-map-canvas"
            onMouseDown={handleMapMouseDown}
            onMouseMove={handleMapMouseMove}
            onMouseUp={handleMapMouseUp}
            onMouseLeave={() => {
              if (dragStateRef.current) dragStateRef.current.dragging = false;
            }}
            className="relative h-72 sm:h-80 w-full rounded-xl border border-neutral-200 bg-stone-200 overflow-hidden select-none cursor-crosshair"
          >
            {tiles.map((tile) => (
              <img
                key={tile.key}
                src={tile.url}
                alt=""
                draggable={false}
                className="absolute max-w-none pointer-events-none select-none"
                style={{
                  left: `${tile.left}px`,
                  top: `${tile.top}px`,
                  width: `${TILE_SIZE}px`,
                  height: `${TILE_SIZE}px`,
                }}
              />
            ))}

            {/* Dropped Venue Pin */}
            <div
              className="absolute pointer-events-none -translate-x-1/2 -translate-y-full drop-shadow-md transition-transform"
              style={{
                left: `${pinScreenPos.x}px`,
                top: `${pinScreenPos.y}px`,
              }}
            >
              <div className="flex flex-col items-center">
                <div className="w-7 h-7 rounded-full bg-rose-600 text-white border-2 border-white flex items-center justify-center shadow-lg">
                  <MapPin className="w-4 h-4" />
                </div>
                <div className="w-2 h-2 rounded-full bg-neutral-900/40 -mt-0.5" />
              </div>
            </div>

            {/* Zoom Controls */}
            <div
              className="absolute right-3 top-3 z-20 flex flex-col rounded-lg border border-neutral-200 bg-white/95 shadow-md overflow-hidden"
              onMouseDown={(e) => e.stopPropagation()}
              onMouseUp={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                aria-label="Zoom in map"
                onClick={() => setZoom((z) => Math.min(19, z + 1))}
                className="p-2 text-neutral-700 hover:bg-stone-100 border-b border-neutral-200 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Zoom out map"
                onClick={() => setZoom((z) => Math.max(3, z - 1))}
                className="p-2 text-neutral-700 hover:bg-stone-100 transition-colors"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="absolute left-2.5 bottom-2 px-2 py-0.5 rounded bg-white/90 border border-neutral-200/80 text-[10px] text-neutral-600 pointer-events-none">
              © OpenStreetMap contributors · Zoom {zoom}x
            </div>
          </div>

          <div className="rounded-xl border border-neutral-200 bg-stone-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium text-neutral-500">
                Selected Coordinates: {pin.lat.toFixed(5)}, {pin.lng.toFixed(5)}
              </p>
              <p className="text-xs text-neutral-900 truncate flex items-center gap-1.5 mt-0.5">
                {reverseLoading && <Loader2 className="w-3 h-3 animate-spin text-neutral-400 shrink-0" />}
                <span className="truncate">{displayAddr}</span>
              </p>
            </div>
            <a
              href={googlePreviewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[11px] font-medium text-neutral-700 hover:text-neutral-900 underline underline-offset-4 inline-flex items-center gap-1 shrink-0"
            >
              Verify on Google Maps
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-neutral-200 bg-stone-50/60 flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-secondary text-xs py-2 px-4">
            Cancel
          </button>
          <button
            type="button"
            onClick={() =>
              onConfirm({
                lat: pin.lat,
                lng: pin.lng,
                suggestedName,
                address: resolvedPinInfo?.address || `${pin.lat.toFixed(6)}, ${pin.lng.toFixed(6)}`,
              })
            }
            className="btn-primary text-xs py-2 px-4"
          >
            <Check className="w-3.5 h-3.5" />
            Use this pinned location
          </button>
        </div>
      </div>
    </div>
  );
}
