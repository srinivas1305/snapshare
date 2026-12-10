"""Location autocomplete suggestions (Google Places or OpenStreetMap) and Maps URL builder."""

import threading
import time
from urllib.parse import quote, quote_plus

import httpx
from pydantic import BaseModel, Field

from app.core.config import get_settings

_CACHE_TTL_SECONDS = 300.0
_CACHE_MAX_ENTRIES = 256
_cache_lock = threading.Lock()
_suggestion_cache: dict[tuple[str, int, str], tuple[float, list["LocationSuggestion"]]] = {}


class LocationSuggestion(BaseModel):
    name: str
    address: str
    lat: float
    lng: float
    placeId: str | None = None
    mapsUrl: str
    source: str


class LocationSuggestResponse(BaseModel):
    suggestions: list[LocationSuggestion] = Field(default_factory=list)


def build_google_maps_url(
    venue_name: str | None = None,
    venue_address: str | None = None,
    lat: float | None = None,
    lng: float | None = None,
    place_id: str | None = None,
) -> str | None:
    """Build a universal Google Maps search URL that redirects to the occasion venue."""
    if lat is not None and lng is not None:
        url = f"https://www.google.com/maps/search/?api=1&query={lat:.6f},{lng:.6f}"
        if place_id and place_id.strip():
            url += f"&query_place_id={quote(place_id.strip(), safe='')}"
        return url

    clean_name = (venue_name or "").strip()
    clean_addr = (venue_address or "").strip()
    if clean_name and clean_addr:
        if clean_name.lower() in clean_addr.lower():
            text_query = clean_addr
        elif clean_addr.lower() in clean_name.lower():
            text_query = clean_name
        else:
            text_query = f"{clean_name}, {clean_addr}"
    else:
        text_query = clean_name or clean_addr

    if not text_query:
        return None
    return f"https://www.google.com/maps/search/?api=1&query={quote_plus(text_query)}"


def _fetch_google_places(query: str, limit: int, api_key: str) -> list[LocationSuggestion]:
    resp = httpx.get(
        "https://maps.googleapis.com/maps/api/place/textsearch/json",
        params={"query": query, "key": api_key},
        timeout=5.0,
    )
    if resp.status_code != 200:
        return []
    payload = resp.json()
    results: list[LocationSuggestion] = []
    for item in (payload.get("results") or [])[:limit]:
        loc = (item.get("geometry") or {}).get("location") or {}
        lat = loc.get("lat")
        lng = loc.get("lng")
        if not isinstance(lat, (int, float)) or not isinstance(lng, (int, float)):
            continue
        name = str(item.get("name") or "").strip()
        address = str(item.get("formatted_address") or name).strip()
        place_id = str(item.get("place_id") or "").strip() or None
        maps_url = build_google_maps_url(name, address, float(lat), float(lng), place_id)
        if not maps_url:
            continue
        results.append(
            LocationSuggestion(
                name=name or address,
                address=address or name,
                lat=float(lat),
                lng=float(lng),
                placeId=place_id,
                mapsUrl=maps_url,
                source="google_places",
            )
        )
    return results


def _format_photon_address(props: dict, fallback_name: str) -> str:
    street_line = " ".join(
        part for part in (props.get("housenumber"), props.get("street")) if part
    ).strip()
    parts: list[str] = []
    seen_lower: set[str] = set()
    for raw in (
        props.get("name"),
        street_line,
        props.get("district") or props.get("locality"),
        props.get("city") or props.get("town") or props.get("village") or props.get("county"),
        props.get("state"),
        props.get("country"),
    ):
        val = str(raw or "").strip()
        if val and val.lower() not in seen_lower:
            seen_lower.add(val.lower())
            parts.append(val)
    return ", ".join(parts) or fallback_name


def _fetch_osm_photon(query: str, limit: int) -> list[LocationSuggestion]:
    resp = httpx.get(
        "https://photon.komoot.io/api/",
        params={"q": query, "limit": str(limit)},
        headers={"User-Agent": "SnapShare/1.0 (+https://snapshare-v2-web.vercel.app)"},
        timeout=5.0,
    )
    if resp.status_code != 200:
        return []
    payload = resp.json()
    results: list[LocationSuggestion] = []
    for feature in (payload.get("features") or [])[:limit]:
        coords = (feature.get("geometry") or {}).get("coordinates") or []
        if len(coords) < 2:
            continue
        lng, lat = coords[0], coords[1]
        if not isinstance(lat, (int, float)) or not isinstance(lng, (int, float)):
            continue
        props = feature.get("properties") or {}
        name = str(
            props.get("name")
            or props.get("street")
            or props.get("city")
            or props.get("town")
            or query
        ).strip()
        address = _format_photon_address(props, name)
        maps_url = build_google_maps_url(name, address, float(lat), float(lng), None)
        if not maps_url:
            continue
        results.append(
            LocationSuggestion(
                name=name or address,
                address=address,
                lat=float(lat),
                lng=float(lng),
                placeId=None,
                mapsUrl=maps_url,
                source="openstreetmap",
            )
        )
    return results


def _fetch_osm_nominatim(query: str, limit: int) -> list[LocationSuggestion]:
    resp = httpx.get(
        "https://nominatim.openstreetmap.org/search",
        params={"q": query, "format": "jsonv2", "addressdetails": "1", "limit": str(limit)},
        headers={"User-Agent": "SnapShare/1.0 (+https://snapshare-v2-web.vercel.app)"},
        timeout=5.0,
    )
    if resp.status_code != 200:
        return []
    rows = resp.json()
    if not isinstance(rows, list):
        return []
    results: list[LocationSuggestion] = []
    for row in rows[:limit]:
        try:
            lat = float(row["lat"])
            lng = float(row["lon"])
        except (KeyError, TypeError, ValueError):
            continue
        address = str(row.get("display_name") or "").strip()
        name = str(row.get("name") or (address.split(",")[0] if address else query)).strip()
        maps_url = build_google_maps_url(name, address, lat, lng, None)
        if not maps_url:
            continue
        results.append(
            LocationSuggestion(
                name=name or address,
                address=address or name,
                lat=lat,
                lng=lng,
                placeId=None,
                mapsUrl=maps_url,
                source="openstreetmap",
            )
        )
    return results


def search_location_suggestions(query: str, limit: int = 6) -> list[LocationSuggestion]:
    """Return geocoded venue/address suggestions with Google Maps URLs."""
    cleaned = query.strip()
    if len(cleaned) < 2:
        return []

    settings = get_settings()
    google_key = settings.google_maps_api_key.strip()
    cache_mode = "google" if google_key else "osm"
    cache_key = (cleaned.lower(), limit, cache_mode)

    now = time.monotonic()
    with _cache_lock:
        cached = _suggestion_cache.get(cache_key)
        if cached and now - cached[0] < _CACHE_TTL_SECONDS:
            return cached[1]

    suggestions: list[LocationSuggestion] = []
    try:
        if google_key:
            suggestions = _fetch_google_places(cleaned, limit, google_key)
        if not suggestions:
            suggestions = _fetch_osm_photon(cleaned, limit)
        if not suggestions:
            suggestions = _fetch_osm_nominatim(cleaned, limit)
    except (httpx.HTTPError, OSError, ValueError):
        return []

    if suggestions:
        with _cache_lock:
            if len(_suggestion_cache) >= _CACHE_MAX_ENTRIES:
                _suggestion_cache.clear()
            _suggestion_cache[cache_key] = (now, suggestions)
    return suggestions


def clear_location_cache() -> None:
    """Clear in-memory location autocomplete cache (used in tests)."""
    with _cache_lock:
        _suggestion_cache.clear()
