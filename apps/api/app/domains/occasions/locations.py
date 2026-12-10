"""Location autocomplete, reverse geocoding, and Google Maps link resolution."""

from __future__ import annotations

import ipaddress
import logging
import math
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from urllib.parse import parse_qs, quote, quote_plus, unquote_plus, urljoin, urlparse

import httpx
from pydantic import BaseModel, Field

from app.core.config import get_settings

logger = logging.getLogger(__name__)

_CACHE_TTL_SECONDS = 300.0
_CACHE_MAX_ENTRIES = 512
_cache_lock = threading.Lock()
_suggestion_cache: dict[tuple, tuple[float, LocationSuggestResponse]] = {}

_USER_AGENT = "SnapShare/1.0 (+https://snapshare-v2-web.vercel.app)"
_REQUEST_TIMEOUT = 5.0

_VENUE_OSM_TYPES = {
    "hotel",
    "resort",
    "motel",
    "guest_house",
    "hostel",
    "events_venue",
    "conference_centre",
    "exhibition_centre",
    "community_centre",
    "social_centre",
    "banquet_hall",
    "restaurant",
    "cafe",
    "bar",
    "pub",
    "theatre",
    "cinema",
    "nightclub",
    "arts_centre",
    "place_of_worship",
    "park",
    "garden",
    "stadium",
    "sports_centre",
    "country_club",
    "golf_course",
    "castle",
    "palace",
    "monument",
    "memorial",
    "attraction",
    "museum",
    "theme_park",
    "zoo",
    "marina",
    "hall",
    "civic",
}

_VENUE_NAME_KEYWORDS = {
    "palace",
    "convention",
    "hotel",
    "resort",
    "banquet",
    "function",
    "mandapam",
    "kalyana",
    "garden",
    "gardens",
    "lawn",
    "lawns",
    "farm",
    "farmhouse",
    "club",
    "clubhouse",
    "mahal",
    "bhavan",
    "auditorium",
    "plaza",
    "residency",
    "retreat",
    "estate",
    "villa",
    "inn",
    "suites",
    "marriott",
    "hyatt",
    "taj",
    "itc",
    "hilton",
    "novotel",
    "sheraton",
    "radisson",
    "oberoi",
    "leela",
    "temple",
    "church",
    "mosque",
    "cathedral",
    "pavilion",
    "grounds",
    "arena",
    "centre",
    "center",
    "hall",
}

_ROAD_QUERY_TOKENS = {
    "road",
    "rd",
    "street",
    "st",
    "lane",
    "ln",
    "avenue",
    "ave",
    "boulevard",
    "blvd",
    "highway",
    "hwy",
    "marg",
    "path",
    "way",
    "circle",
    "cross",
}

_STOPWORDS = {"in", "at", "the", "of", "near", "on", "and", "for", "to"}

_COORDS_RE = re.compile(
    r"^\s*\(?\s*(?:geo:)?(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*\)?(?:[?#].*)?$",
    re.IGNORECASE,
)
_PAIR_RE = re.compile(r"(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)")
_DATA_PIN_RE = re.compile(r"!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)")
_AT_PIN_RE = re.compile(r"@(-?\d+\.\d+),(-?\d+\.\d+)")
_PLACE_PATH_RE = re.compile(r"/maps/place/([^/?#]+)")
_OSM_HASH_RE = re.compile(r"#map=\d+/(-?\d+\.\d+)/(-?\d+\.\d+)")


class LocationSuggestion(BaseModel):
    name: str
    address: str
    lat: float
    lng: float
    placeId: str | None = None
    mapsUrl: str
    source: str
    category: str | None = None
    distanceKm: float | None = None


class LocationSuggestResponse(BaseModel):
    provider: str = "openstreetmap"
    suggestions: list[LocationSuggestion] = Field(default_factory=list)


class LocationResolveLinkRequest(BaseModel):
    urlOrCoords: str = Field(min_length=3, max_length=2000)
    lang: str = Field(default="en", max_length=16)


class LocationResolveLinkResponse(BaseModel):
    suggestion: LocationSuggestion | None = None
    resolvedFrom: str = "none"


@dataclass
class _Candidate:
    suggestion: LocationSuggestion
    osm_key: str = ""
    osm_value: str = ""
    country_code: str = ""


def _is_valid_lat_lng(lat: float, lng: float) -> bool:
    return (
        math.isfinite(lat)
        and math.isfinite(lng)
        and -90.0 <= lat <= 90.0
        and -180.0 <= lng <= 180.0
    )


def _haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * (math.sin(dl / 2) ** 2)
    return round(2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a)), 2)


def _friendly_category(osm_key: str, osm_value: str, fallback: str | None = None) -> str | None:
    if fallback and fallback.strip():
        return fallback.strip()
    val = (osm_value or "").strip().lower()
    key = (osm_key or "").strip().lower()
    mapping = {
        "hotel": "Hotel",
        "resort": "Resort",
        "events_venue": "Venue",
        "conference_centre": "Convention",
        "exhibition_centre": "Venue",
        "community_centre": "Hall",
        "banquet_hall": "Banquet",
        "restaurant": "Dining",
        "cafe": "Cafe",
        "place_of_worship": "Landmark",
        "palace": "Landmark",
        "castle": "Landmark",
        "monument": "Landmark",
        "attraction": "Landmark",
        "park": "Park",
        "garden": "Garden",
        "stadium": "Stadium",
        "sports_centre": "Sports",
        "city": "City",
        "town": "Town",
        "suburb": "Area",
        "neighbourhood": "Area",
        "village": "Village",
    }
    if val in mapping:
        return mapping[val]
    if key in {"tourism", "historic"}:
        return "Landmark"
    if key == "amenity":
        return "Venue"
    if key == "leisure":
        return "Venue"
    if key == "highway":
        return "Road"
    return None


def build_google_maps_url(
    venue_name: str | None = None,
    venue_address: str | None = None,
    lat: float | None = None,
    lng: float | None = None,
    place_id: str | None = None,
) -> str | None:
    """Build a universal Google Maps search URL that redirects to the occasion venue."""
    if lat is not None and lng is not None and _is_valid_lat_lng(float(lat), float(lng)):
        url = f"https://www.google.com/maps/search/?api=1&query={float(lat):.6f},{float(lng):.6f}"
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


def _attach_distance(
    item: LocationSuggestion,
    bias_lat: float | None,
    bias_lng: float | None,
) -> LocationSuggestion:
    if bias_lat is not None and bias_lng is not None and _is_valid_lat_lng(bias_lat, bias_lng):
        return item.model_copy(
            update={"distanceKm": _haversine_km(bias_lat, bias_lng, item.lat, item.lng)}
        )
    return item


def _fetch_google_places_new(
    query: str,
    limit: int,
    api_key: str,
    lat: float | None = None,
    lng: float | None = None,
    country_code: str | None = None,
    lang: str = "en",
) -> tuple[list[LocationSuggestion], bool]:
    body: dict = {
        "textQuery": query,
        "maxResultCount": min(max(limit, 1), 10),
        "languageCode": lang or "en",
    }
    if country_code and len(country_code.strip()) == 2:
        body["regionCode"] = country_code.strip().upper()
    if lat is not None and lng is not None and _is_valid_lat_lng(lat, lng):
        body["locationBias"] = {
            "circle": {
                "center": {"latitude": lat, "longitude": lng},
                "radius": 50000.0,
            }
        }

    try:
        resp = httpx.post(
            "https://places.googleapis.com/v1/places:searchText",
            json=body,
            headers={
                "Content-Type": "application/json",
                "X-Goog-Api-Key": api_key,
                "X-Goog-FieldMask": (
                    "places.id,places.displayName,places.formattedAddress,"
                    "places.location,places.primaryTypeDisplayName"
                ),
            },
            timeout=_REQUEST_TIMEOUT,
        )
    except (httpx.HTTPError, OSError, ValueError) as exc:
        logger.debug("Google Places (New) request skipped/failed: %s", exc)
        return [], False

    if resp.status_code != 200:
        logger.warning("Google Places (New) returned HTTP %s", resp.status_code)
        return [], False

    try:
        payload = resp.json()
    except ValueError:
        return [], False

    results: list[LocationSuggestion] = []
    for place in (payload.get("places") or [])[:limit]:
        loc = place.get("location") or {}
        plat = loc.get("latitude")
        plng = loc.get("longitude")
        if not isinstance(plat, (int, float)) or not isinstance(plng, (int, float)):
            continue
        display_obj = place.get("displayName") or {}
        name = str(display_obj.get("text") or "").strip()
        address = str(place.get("formattedAddress") or name).strip()
        place_id = str(place.get("id") or "").strip() or None
        ptype_obj = place.get("primaryTypeDisplayName") or {}
        category = str(ptype_obj.get("text") or "").strip() or None
        maps_url = build_google_maps_url(name, address, float(plat), float(plng), place_id)
        if not maps_url:
            continue
        item = LocationSuggestion(
            name=name or address,
            address=address or name,
            lat=float(plat),
            lng=float(plng),
            placeId=place_id,
            mapsUrl=maps_url,
            source="google_places",
            category=category,
        )
        results.append(_attach_distance(item, lat, lng))
    return results, True


def _fetch_google_places_legacy(
    query: str,
    limit: int,
    api_key: str,
    lat: float | None = None,
    lng: float | None = None,
    country_code: str | None = None,
    lang: str = "en",
) -> list[LocationSuggestion]:
    params: dict[str, str] = {"query": query, "key": api_key, "language": lang or "en"}
    if country_code and len(country_code.strip()) == 2:
        params["region"] = country_code.strip().lower()
    if lat is not None and lng is not None and _is_valid_lat_lng(lat, lng):
        params["location"] = f"{lat:.6f},{lng:.6f}"
        params["radius"] = "50000"

    try:
        resp = httpx.get(
            "https://maps.googleapis.com/maps/api/place/textsearch/json",
            params=params,
            timeout=_REQUEST_TIMEOUT,
        )
    except (httpx.HTTPError, OSError, ValueError):
        return []

    if resp.status_code != 200:
        return []
    try:
        payload = resp.json()
    except ValueError:
        return []

    results: list[LocationSuggestion] = []
    for item in (payload.get("results") or [])[:limit]:
        loc = (item.get("geometry") or {}).get("location") or {}
        plat = loc.get("lat")
        plng = loc.get("lng")
        if not isinstance(plat, (int, float)) or not isinstance(plng, (int, float)):
            continue
        name = str(item.get("name") or "").strip()
        address = str(item.get("formatted_address") or name).strip()
        place_id = str(item.get("place_id") or "").strip() or None
        raw_types = item.get("types") or []
        category = str(raw_types[0]).replace("_", " ").title() if raw_types else None
        maps_url = build_google_maps_url(name, address, float(plat), float(plng), place_id)
        if not maps_url:
            continue
        suggestion = LocationSuggestion(
            name=name or address,
            address=address or name,
            lat=float(plat),
            lng=float(plng),
            placeId=place_id,
            mapsUrl=maps_url,
            source="google_places",
            category=category,
        )
        results.append(_attach_distance(suggestion, lat, lng))
    return results


def _fetch_google_places(
    query: str,
    limit: int,
    api_key: str,
    lat: float | None = None,
    lng: float | None = None,
    country_code: str | None = None,
    lang: str = "en",
) -> list[LocationSuggestion]:
    results, ok = _fetch_google_places_new(
        query,
        limit,
        api_key,
        lat=lat,
        lng=lng,
        country_code=country_code,
        lang=lang,
    )
    if ok:
        return results
    return _fetch_google_places_legacy(
        query,
        limit,
        api_key,
        lat=lat,
        lng=lng,
        country_code=country_code,
        lang=lang,
    )


def _fetch_geoapify(
    query: str,
    limit: int,
    api_key: str,
    lat: float | None = None,
    lng: float | None = None,
    country_code: str | None = None,
    lang: str = "en",
) -> list[LocationSuggestion]:
    params: dict[str, str] = {
        "text": query,
        "format": "json",
        "limit": str(min(max(limit * 2, 6), 12)),
        "lang": lang or "en",
        "apiKey": api_key,
    }
    if lat is not None and lng is not None and _is_valid_lat_lng(lat, lng):
        params["bias"] = f"proximity:{lng:.6f},{lat:.6f}"
    elif country_code and len(country_code.strip()) == 2:
        params["bias"] = f"countrycode:{country_code.strip().lower()}"

    try:
        resp = httpx.get(
            "https://api.geoapify.com/v1/geocode/autocomplete",
            params=params,
            timeout=_REQUEST_TIMEOUT,
        )
    except (httpx.HTTPError, OSError, ValueError):
        return []

    if resp.status_code != 200:
        return []
    try:
        payload = resp.json()
    except ValueError:
        return []

    results: list[LocationSuggestion] = []
    for row in (payload.get("results") or [])[:limit]:
        plat = row.get("lat")
        plng = row.get("lon")
        if not isinstance(plat, (int, float)) or not isinstance(plng, (int, float)):
            continue
        name = str(
            row.get("name")
            or row.get("address_line1")
            or (str(row.get("formatted") or "").split(",")[0])
            or query
        ).strip()
        address = str(row.get("formatted") or name).strip()
        maps_url = build_google_maps_url(name, address, float(plat), float(plng), None)
        if not maps_url:
            continue
        raw_cat = str(row.get("result_type") or row.get("category") or "").split(".")[-1]
        suggestion = LocationSuggestion(
            name=name or address,
            address=address or name,
            lat=float(plat),
            lng=float(plng),
            placeId=None,
            mapsUrl=maps_url,
            source="geoapify",
            category=raw_cat.replace("_", " ").title() if raw_cat else None,
        )
        results.append(_attach_distance(suggestion, lat, lng))
    return results


def _fetch_locationiq(
    query: str,
    limit: int,
    api_key: str,
    lat: float | None = None,
    lng: float | None = None,
    country_code: str | None = None,
    lang: str = "en",
) -> list[LocationSuggestion]:
    params: dict[str, str] = {
        "q": query,
        "key": api_key,
        "format": "json",
        "limit": str(min(max(limit * 2, 6), 10)),
        "dedupe": "1",
        "accept-language": lang or "en",
    }
    if lat is not None and lng is not None and _is_valid_lat_lng(lat, lng):
        params["viewbox"] = f"{lng - 0.8:.4f},{lat + 0.8:.4f},{lng + 0.8:.4f},{lat - 0.8:.4f}"
    if country_code and len(country_code.strip()) == 2:
        params["countrycodes"] = country_code.strip().lower()

    try:
        resp = httpx.get(
            "https://api.locationiq.com/v1/autocomplete",
            params=params,
            timeout=_REQUEST_TIMEOUT,
        )
    except (httpx.HTTPError, OSError, ValueError):
        return []

    if resp.status_code != 200:
        return []
    try:
        rows = resp.json()
    except ValueError:
        return []
    if not isinstance(rows, list):
        return []

    results: list[LocationSuggestion] = []
    for row in rows[:limit]:
        try:
            plat = float(row["lat"])
            plng = float(row["lon"])
        except (KeyError, TypeError, ValueError):
            continue
        address = str(row.get("display_name") or "").strip()
        addr_obj = row.get("address") or {}
        name = str(
            row.get("display_place")
            or addr_obj.get("name")
            or (address.split(",")[0] if address else query)
        ).strip()
        maps_url = build_google_maps_url(name, address, plat, plng, None)
        if not maps_url:
            continue
        suggestion = LocationSuggestion(
            name=name or address,
            address=address or name,
            lat=plat,
            lng=plng,
            placeId=None,
            mapsUrl=maps_url,
            source="locationiq",
            category=_friendly_category(str(row.get("class") or ""), str(row.get("type") or "")),
        )
        results.append(_attach_distance(suggestion, lat, lng))
    return results


def _format_photon_address(props: dict, fallback_name: str) -> str:
    street_line = " ".join(
        str(part).strip() for part in (props.get("housenumber"), props.get("street")) if part
    ).strip()
    parts: list[str] = []
    seen_lower: set[str] = set()
    for raw in (
        props.get("name"),
        street_line,
        props.get("district") or props.get("locality"),
        props.get("city") or props.get("town") or props.get("village") or props.get("county"),
        props.get("state"),
        props.get("postcode"),
        props.get("country"),
    ):
        val = str(raw or "").strip()
        if val and val.lower() not in seen_lower:
            seen_lower.add(val.lower())
            parts.append(val)
    return ", ".join(parts) or fallback_name


def _fetch_osm_photon_raw(
    query: str,
    fetch_limit: int,
    lat: float | None = None,
    lng: float | None = None,
    lang: str = "en",
) -> list[_Candidate]:
    params: dict[str, str] = {
        "q": query,
        "limit": str(fetch_limit),
        "lang": (lang or "en").split("-")[0],
    }
    if lat is not None and lng is not None and _is_valid_lat_lng(lat, lng):
        params["lat"] = f"{lat:.6f}"
        params["lon"] = f"{lng:.6f}"
        params["location_bias_scale"] = "0.15"
        params["zoom"] = "12"

    try:
        resp = httpx.get(
            "https://photon.komoot.io/api/",
            params=params,
            headers={"User-Agent": _USER_AGENT},
            timeout=_REQUEST_TIMEOUT,
        )
    except (httpx.HTTPError, OSError, ValueError):
        return []

    if resp.status_code != 200:
        return []
    try:
        payload = resp.json()
    except ValueError:
        return []

    candidates: list[_Candidate] = []
    for feature in (payload.get("features") or [])[:fetch_limit]:
        coords = (feature.get("geometry") or {}).get("coordinates") or []
        if len(coords) < 2:
            continue
        plng, plat = coords[0], coords[1]
        if not isinstance(plat, (int, float)) or not isinstance(plng, (int, float)):
            continue
        if not _is_valid_lat_lng(float(plat), float(plng)):
            continue
        props = feature.get("properties") or {}
        osm_key = str(props.get("osm_key") or "").strip().lower()
        osm_value = str(props.get("osm_value") or "").strip().lower()
        cc = str(props.get("countrycode") or "").strip().lower()
        name = str(
            props.get("name")
            or props.get("street")
            or props.get("city")
            or props.get("town")
            or props.get("locality")
            or query
        ).strip()
        address = _format_photon_address(props, name)
        maps_url = build_google_maps_url(name, address, float(plat), float(plng), None)
        if not maps_url:
            continue
        suggestion = _attach_distance(
            LocationSuggestion(
                name=name or address,
                address=address,
                lat=float(plat),
                lng=float(plng),
                placeId=None,
                mapsUrl=maps_url,
                source="openstreetmap",
                category=_friendly_category(osm_key, osm_value),
            ),
            lat,
            lng,
        )
        candidates.append(
            _Candidate(suggestion=suggestion, osm_key=osm_key, osm_value=osm_value, country_code=cc)
        )
    return candidates


def _format_nominatim_address(row: dict, fallback: str) -> tuple[str, str]:
    display_name = str(row.get("display_name") or "").strip()
    addr_obj = row.get("address") or {}
    namedetails = row.get("namedetails") or {}
    name = str(
        namedetails.get("name:en")
        or row.get("name")
        or namedetails.get("name")
        or (display_name.split(",")[0] if display_name else fallback)
    ).strip()
    if display_name:
        parts = [p.strip() for p in display_name.split(",") if p.strip()]
        compact = ", ".join(parts[:6])
    else:
        compact = name or fallback
    country_code = str(addr_obj.get("country_code") or "").strip().lower()
    return (name or compact), country_code


def _fetch_osm_nominatim_raw(
    query: str,
    fetch_limit: int,
    lat: float | None = None,
    lng: float | None = None,
    country_code: str | None = None,
    lang: str = "en",
) -> list[_Candidate]:
    params: dict[str, str] = {
        "q": query,
        "format": "jsonv2",
        "addressdetails": "1",
        "namedetails": "1",
        "dedupe": "1",
        "limit": str(fetch_limit),
        "accept-language": lang or "en",
    }
    if lat is not None and lng is not None and _is_valid_lat_lng(lat, lng):
        params["viewbox"] = f"{lng - 0.8:.4f},{lat + 0.8:.4f},{lng + 0.8:.4f},{lat - 0.8:.4f}"
        params["bounded"] = "0"
    if country_code and len(country_code.strip()) == 2:
        params["countrycodes"] = country_code.strip().lower()

    try:
        resp = httpx.get(
            "https://nominatim.openstreetmap.org/search",
            params=params,
            headers={"User-Agent": _USER_AGENT},
            timeout=_REQUEST_TIMEOUT,
        )
    except (httpx.HTTPError, OSError, ValueError):
        return []

    if resp.status_code != 200:
        return []
    try:
        rows = resp.json()
    except ValueError:
        return []
    if not isinstance(rows, list):
        return []

    candidates: list[_Candidate] = []
    for row in rows[:fetch_limit]:
        try:
            plat = float(row["lat"])
            plng = float(row["lon"])
        except (KeyError, TypeError, ValueError):
            continue
        if not _is_valid_lat_lng(plat, plng):
            continue
        display_name = str(row.get("display_name") or "").strip()
        name, row_cc = _format_nominatim_address(row, query)
        address = display_name or name
        osm_key = str(row.get("category") or row.get("class") or "").strip().lower()
        osm_value = str(row.get("type") or "").strip().lower()
        maps_url = build_google_maps_url(name, address, plat, plng, None)
        if not maps_url:
            continue
        suggestion = _attach_distance(
            LocationSuggestion(
                name=name or address,
                address=address or name,
                lat=plat,
                lng=plng,
                placeId=None,
                mapsUrl=maps_url,
                source="openstreetmap",
                category=_friendly_category(osm_key, osm_value),
            ),
            lat,
            lng,
        )
        candidates.append(
            _Candidate(
                suggestion=suggestion, osm_key=osm_key, osm_value=osm_value, country_code=row_cc
            )
        )
    return candidates


def _score_osm_candidate(
    cand: _Candidate,
    query: str,
    country_code: str | None,
) -> float:
    sugg = cand.suggestion
    q_norm = query.strip().lower()
    name_norm = sugg.name.lower()
    combined_norm = f"{sugg.name} {sugg.address}".lower()

    raw_tokens = re.findall(r"[a-z0-9]+", q_norm)
    tokens = [t for t in raw_tokens if t not in _STOPWORDS and len(t) >= 2] or raw_tokens
    asking_for_road = any(t in _ROAD_QUERY_TOKENS for t in raw_tokens)

    score = 0.0
    if name_norm == q_norm:
        score += 36.0
    elif name_norm.startswith(q_norm):
        score += 24.0
    elif q_norm in name_norm:
        score += 14.0

    if tokens:
        name_hits = sum(1 for t in tokens if t in name_norm)
        combined_hits = sum(1 for t in tokens if t in combined_norm)
        score += 20.0 * (name_hits / len(tokens))
        score += 12.0 * (combined_hits / len(tokens))
        if name_hits == len(tokens):
            score += 8.0

    # Venue & POI priority
    if cand.osm_value in _VENUE_OSM_TYPES or cand.osm_key in {"tourism", "historic"}:
        score += 14.0
    elif cand.osm_key in {"amenity", "leisure"}:
        score += 10.0

    name_words = set(re.findall(r"[a-z0-9]+", name_norm))
    if name_words & _VENUE_NAME_KEYWORDS:
        score += 8.0

    if not asking_for_road and cand.osm_key == "highway":
        score -= 12.0
    if not asking_for_road and cand.osm_value in {"bus_stop", "postcode", "platform"}:
        score -= 10.0

    # Country and GPS proximity bias
    if country_code and cand.country_code and cand.country_code == country_code.strip().lower():
        score += 14.0

    if sugg.distanceKm is not None:
        score += 22.0 / (1.0 + sugg.distanceKm / 25.0)

    return score


def _dedupe_and_rank_osm(
    candidates: list[_Candidate],
    query: str,
    limit: int,
    country_code: str | None,
) -> list[LocationSuggestion]:
    scored = sorted(
        candidates,
        key=lambda c: _score_osm_candidate(c, query, country_code),
        reverse=True,
    )
    kept: list[LocationSuggestion] = []
    for cand in scored:
        item = cand.suggestion
        norm_name = re.sub(r"[^a-z0-9]", "", item.name.lower())
        duplicate = False
        for existing in kept:
            ex_norm = re.sub(r"[^a-z0-9]", "", existing.name.lower())
            near_same = _haversine_km(item.lat, item.lng, existing.lat, existing.lng) <= 0.18
            same_name = norm_name == ex_norm or (
                len(norm_name) >= 5
                and len(ex_norm) >= 5
                and (norm_name in ex_norm or ex_norm in norm_name)
            )
            if near_same and same_name:
                duplicate = True
                break
            if (
                round(item.lat, 4) == round(existing.lat, 4)
                and round(item.lng, 4) == round(existing.lng, 4)
                and same_name
            ):
                duplicate = True
                break
        if not duplicate:
            kept.append(item)
        if len(kept) >= limit:
            break
    return kept


def _fetch_osm_merged(
    query: str,
    limit: int,
    lat: float | None = None,
    lng: float | None = None,
    country_code: str | None = None,
    lang: str = "en",
) -> list[LocationSuggestion]:
    fetch_limit = min(max(limit * 3, 12), 18)
    candidates: list[_Candidate] = []

    with ThreadPoolExecutor(max_workers=3) as pool:
        photon_future = pool.submit(_fetch_osm_photon_raw, query, fetch_limit, lat, lng, lang)
        nom_global_future = (
            pool.submit(_fetch_osm_nominatim_raw, query, 10, lat, lng, None, lang)
            if len(query) >= 3
            else None
        )
        nom_country_future = (
            pool.submit(_fetch_osm_nominatim_raw, query, 8, lat, lng, country_code, lang)
            if country_code and len(country_code.strip()) == 2 and len(query) >= 3
            else None
        )

        candidates.extend(photon_future.result())
        if nom_global_future is not None:
            candidates.extend(nom_global_future.result())
        if nom_country_future is not None:
            candidates.extend(nom_country_future.result())

    if not candidates:
        return []
    return _dedupe_and_rank_osm(candidates, query=query, limit=limit, country_code=country_code)


def looks_like_location_link_or_coords(raw: str) -> bool:
    """Return True when the input appears to be coordinates or a map URL."""
    text = raw.strip()
    if _COORDS_RE.match(text):
        return True
    lower = text.lower()
    if lower.startswith(("http://", "https://", "geo:")):
        return True
    return any(
        host in lower
        for host in (
            "maps.app.goo.gl/",
            "goo.gl/maps",
            "google.com/maps",
            "maps.google.",
            "maps.apple.com",
            "openstreetmap.org",
        )
    )


def _is_allowed_maps_host(hostname: str | None, *, allow_shorteners: bool = True) -> bool:
    if not hostname:
        return False
    host = hostname.strip().lower().rstrip(".")
    try:
        ipaddress.ip_address(host)
        return False  # Never follow/resolve raw IP addresses (SSRF protection)
    except ValueError:
        pass

    shorteners = {"maps.app.goo.gl", "goo.gl", "g.co"}
    if allow_shorteners and host in shorteners:
        return True
    if host in {"maps.apple.com", "openstreetmap.org", "www.openstreetmap.org", "osm.org"}:
        return True
    if host.startswith("maps.google."):
        return True
    return bool(re.fullmatch(r"(?:www\.)?google\.[a-z]{2,3}(?:\.[a-z]{2})?", host))


def _expand_short_maps_url(url: str) -> str:
    current = url
    for _ in range(5):
        parsed = urlparse(current)
        host = (parsed.hostname or "").lower()
        if parsed.scheme not in ("http", "https") or not _is_allowed_maps_host(
            host, allow_shorteners=True
        ):
            break
        if host not in {"maps.app.goo.gl", "goo.gl", "g.co", "osm.org"}:
            return current
        try:
            resp = httpx.get(
                current,
                follow_redirects=False,
                headers={"User-Agent": _USER_AGENT},
                timeout=_REQUEST_TIMEOUT,
            )
        except (httpx.HTTPError, OSError):
            break
        location = resp.headers.get("location")
        if not location:
            break
        next_url = urljoin(current, location)
        next_parsed = urlparse(next_url)
        if next_parsed.scheme not in ("http", "https") or not _is_allowed_maps_host(
            next_parsed.hostname, allow_shorteners=True
        ):
            break
        current = next_url
    return current


def reverse_geocode_location(lat: float, lng: float, lang: str = "en") -> LocationSuggestion:
    """Resolve coordinates into a venue/street address using the configured provider."""
    if not _is_valid_lat_lng(lat, lng):
        raise ValueError("Invalid coordinates")

    settings = get_settings()
    google_key = settings.google_maps_api_key.strip()
    geoapify_key = settings.geoapify_api_key.strip()
    locationiq_key = settings.locationiq_api_key.strip()

    fallback_name = f"Pinned Venue ({lat:.5f}, {lng:.5f})"
    fallback_addr = f"{lat:.6f}, {lng:.6f}"
    fallback_url = build_google_maps_url(fallback_name, fallback_addr, lat, lng, None) or ""

    if google_key:
        try:
            resp = httpx.get(
                "https://maps.googleapis.com/maps/api/geocode/json",
                params={
                    "latlng": f"{lat:.6f},{lng:.6f}",
                    "language": lang or "en",
                    "key": google_key,
                },
                timeout=_REQUEST_TIMEOUT,
            )
            if resp.status_code == 200:
                results = resp.json().get("results") or []
                if results:
                    top = results[0]
                    address = str(top.get("formatted_address") or fallback_addr).strip()
                    place_id = str(top.get("place_id") or "").strip() or None
                    name = address.split(",")[0].strip() or fallback_name
                    maps_url = (
                        build_google_maps_url(name, address, lat, lng, place_id) or fallback_url
                    )
                    return LocationSuggestion(
                        name=name,
                        address=address,
                        lat=lat,
                        lng=lng,
                        placeId=place_id,
                        mapsUrl=maps_url,
                        source="google_places",
                        category="Pinned",
                    )
        except (httpx.HTTPError, OSError, ValueError):
            pass

    if geoapify_key:
        try:
            resp = httpx.get(
                "https://api.geoapify.com/v1/geocode/reverse",
                params={
                    "lat": f"{lat:.6f}",
                    "lon": f"{lng:.6f}",
                    "format": "json",
                    "lang": lang or "en",
                    "apiKey": geoapify_key,
                },
                timeout=_REQUEST_TIMEOUT,
            )
            if resp.status_code == 200:
                results = resp.json().get("results") or []
                if results:
                    top = results[0]
                    address = str(top.get("formatted") or fallback_addr).strip()
                    name = str(
                        top.get("name") or top.get("address_line1") or address.split(",")[0]
                    ).strip()
                    maps_url = build_google_maps_url(name, address, lat, lng, None) or fallback_url
                    return LocationSuggestion(
                        name=name or fallback_name,
                        address=address,
                        lat=lat,
                        lng=lng,
                        placeId=None,
                        mapsUrl=maps_url,
                        source="geoapify",
                        category="Pinned",
                    )
        except (httpx.HTTPError, OSError, ValueError):
            pass

    if locationiq_key:
        try:
            resp = httpx.get(
                "https://us1.locationiq.com/v1/reverse",
                params={
                    "lat": f"{lat:.6f}",
                    "lon": f"{lng:.6f}",
                    "format": "json",
                    "accept-language": lang or "en",
                    "key": locationiq_key,
                },
                timeout=_REQUEST_TIMEOUT,
            )
            if resp.status_code == 200:
                top = resp.json()
                address = str(top.get("display_name") or fallback_addr).strip()
                name = str(top.get("name") or address.split(",")[0]).strip()
                maps_url = build_google_maps_url(name, address, lat, lng, None) or fallback_url
                return LocationSuggestion(
                    name=name or fallback_name,
                    address=address,
                    lat=lat,
                    lng=lng,
                    placeId=None,
                    mapsUrl=maps_url,
                    source="locationiq",
                    category="Pinned",
                )
        except (httpx.HTTPError, OSError, ValueError):
            pass

    # Default free reverse geocoder: Nominatim -> Photon
    try:
        resp = httpx.get(
            "https://nominatim.openstreetmap.org/reverse",
            params={
                "lat": f"{lat:.6f}",
                "lon": f"{lng:.6f}",
                "format": "jsonv2",
                "addressdetails": "1",
                "namedetails": "1",
                "accept-language": lang or "en",
            },
            headers={"User-Agent": _USER_AGENT},
            timeout=_REQUEST_TIMEOUT,
        )
        if resp.status_code == 200:
            row = resp.json()
            if isinstance(row, dict) and row.get("display_name"):
                address = str(row["display_name"]).strip()
                name, _ = _format_nominatim_address(row, fallback_name)
                maps_url = build_google_maps_url(name, address, lat, lng, None) or fallback_url
                return LocationSuggestion(
                    name=name,
                    address=address,
                    lat=lat,
                    lng=lng,
                    placeId=None,
                    mapsUrl=maps_url,
                    source="openstreetmap",
                    category=_friendly_category(
                        str(row.get("category") or ""), str(row.get("type") or "")
                    )
                    or "Pinned",
                )
    except (httpx.HTTPError, OSError, ValueError):
        pass

    try:
        resp = httpx.get(
            "https://photon.komoot.io/reverse",
            params={"lat": f"{lat:.6f}", "lon": f"{lng:.6f}", "lang": (lang or "en").split("-")[0]},
            headers={"User-Agent": _USER_AGENT},
            timeout=_REQUEST_TIMEOUT,
        )
        if resp.status_code == 200:
            features = (resp.json() or {}).get("features") or []
            if features:
                props = features[0].get("properties") or {}
                name = str(
                    props.get("name") or props.get("street") or props.get("city") or fallback_name
                ).strip()
                address = _format_photon_address(props, fallback_addr)
                maps_url = build_google_maps_url(name, address, lat, lng, None) or fallback_url
                return LocationSuggestion(
                    name=name,
                    address=address,
                    lat=lat,
                    lng=lng,
                    placeId=None,
                    mapsUrl=maps_url,
                    source="openstreetmap",
                    category="Pinned",
                )
    except (httpx.HTTPError, OSError, ValueError):
        pass

    return LocationSuggestion(
        name=fallback_name,
        address=fallback_addr,
        lat=lat,
        lng=lng,
        placeId=None,
        mapsUrl=fallback_url,
        source="coordinates",
        category="Pinned",
    )


def resolve_location_link_or_coords(
    url_or_coords: str,
    lat_bias: float | None = None,
    lng_bias: float | None = None,
    country_code: str | None = None,
    lang: str = "en",
) -> LocationResolveLinkResponse:
    """Resolve pasted Google/Apple/OSM links or lat,lng coordinates into a venue suggestion."""
    text = url_or_coords.strip()
    if not text:
        return LocationResolveLinkResponse(suggestion=None, resolvedFrom="none")

    coord_match = _COORDS_RE.match(text)
    if coord_match:
        try:
            plat = float(coord_match.group(1))
            plng = float(coord_match.group(2))
        except ValueError:
            plat, plng = 999.0, 999.0
        if _is_valid_lat_lng(plat, plng):
            return LocationResolveLinkResponse(
                suggestion=reverse_geocode_location(plat, plng, lang=lang),
                resolvedFrom="coordinates",
            )

    parsed = urlparse(text)
    if not parsed.scheme and any(
        d in text.lower()
        for d in (
            "maps.app.goo.gl/",
            "goo.gl/maps",
            "google.com/maps",
            "maps.google.",
            "maps.apple.com",
            "openstreetmap.org",
        )
    ):
        text = f"https://{text.lstrip('/')}"
        parsed = urlparse(text)

    if parsed.scheme not in ("http", "https") or not _is_allowed_maps_host(
        parsed.hostname, allow_shorteners=True
    ):
        return LocationResolveLinkResponse(suggestion=None, resolvedFrom="none")

    resolved_url = _expand_short_maps_url(text)
    final_parsed = urlparse(resolved_url)
    host = (final_parsed.hostname or "").lower()
    qs = parse_qs(final_parsed.query)

    resolved_from = "google_maps_url"
    if "apple.com" in host:
        resolved_from = "apple_maps_url"
    elif "openstreetmap.org" in host or "osm.org" in host:
        resolved_from = "osm_url"

    place_id = (qs.get("query_place_id") or qs.get("place_id") or [None])[0]
    place_title: str | None = None
    place_path = _PLACE_PATH_RE.search(final_parsed.path or "")
    if place_path:
        raw_title = unquote_plus(place_path.group(1)).strip()
        if raw_title and not _COORDS_RE.match(raw_title):
            place_title = raw_title

    plat: float | None = None
    plng: float | None = None

    # Prefer exact pin coords (!3d..!4d..) over viewport (@lat,lng) in Google Maps URLs
    data_pins = _DATA_PIN_RE.findall(resolved_url)
    if data_pins:
        try:
            cand_lat, cand_lng = float(data_pins[-1][0]), float(data_pins[-1][1])
            if _is_valid_lat_lng(cand_lat, cand_lng):
                plat, plng = cand_lat, cand_lng
        except ValueError:
            pass

    if plat is None or plng is None:
        for param in ("q", "query", "ll", "center", "sll", "destination"):
            vals = qs.get(param) or []
            if vals:
                pair = _PAIR_RE.search(vals[0])
                if pair:
                    try:
                        cand_lat, cand_lng = float(pair.group(1)), float(pair.group(2))
                        if _is_valid_lat_lng(cand_lat, cand_lng):
                            plat, plng = cand_lat, cand_lng
                            break
                    except ValueError:
                        pass

    if plat is None or plng is None:
        mlat_vals = qs.get("mlat") or []
        mlon_vals = qs.get("mlon") or []
        if mlat_vals and mlon_vals:
            try:
                cand_lat, cand_lng = float(mlat_vals[0]), float(mlon_vals[0])
                if _is_valid_lat_lng(cand_lat, cand_lng):
                    plat, plng = cand_lat, cand_lng
            except ValueError:
                pass

    if plat is None or (plng is None and final_parsed.fragment):
        hash_match = _OSM_HASH_RE.search(f"#{final_parsed.fragment}")
        if hash_match:
            try:
                cand_lat, cand_lng = float(hash_match.group(1)), float(hash_match.group(2))
                if _is_valid_lat_lng(cand_lat, cand_lng):
                    plat, plng = cand_lat, cand_lng
            except ValueError:
                pass

    if plat is None or plng is None:
        at_pin = _AT_PIN_RE.search(resolved_url)
        if at_pin:
            try:
                cand_lat, cand_lng = float(at_pin.group(1)), float(at_pin.group(2))
                if _is_valid_lat_lng(cand_lat, cand_lng):
                    plat, plng = cand_lat, cand_lng
            except ValueError:
                pass

    if plat is not None and plng is not None:
        rev = reverse_geocode_location(plat, plng, lang=lang)
        final_name = place_title or rev.name
        final_place_id = place_id or rev.placeId
        final_maps_url = (
            build_google_maps_url(final_name, rev.address, plat, plng, final_place_id)
            or rev.mapsUrl
        )
        suggestion = rev.model_copy(
            update={
                "name": final_name,
                "placeId": final_place_id,
                "mapsUrl": final_maps_url,
            }
        )
        return LocationResolveLinkResponse(suggestion=suggestion, resolvedFrom=resolved_from)

    text_query = place_title or (qs.get("q") or qs.get("query") or [""])[0].strip()
    if text_query:
        res = search_location_suggestions_with_meta(
            text_query,
            limit=1,
            lat=lat_bias,
            lng=lng_bias,
            country_code=country_code,
            lang=lang,
        )
        if res.suggestions:
            return LocationResolveLinkResponse(
                suggestion=res.suggestions[0], resolvedFrom="place_search"
            )

    return LocationResolveLinkResponse(suggestion=None, resolvedFrom="none")


def search_location_suggestions_with_meta(
    query: str,
    limit: int = 6,
    lat: float | None = None,
    lng: float | None = None,
    country_code: str | None = None,
    lang: str = "en",
) -> LocationSuggestResponse:
    """Return ranked, location-biased venue/address suggestions and provider metadata."""
    cleaned = query.strip()
    if len(cleaned) < 2:
        return LocationSuggestResponse(provider="openstreetmap", suggestions=[])

    # Auto-resolve pasted coordinates or Google/Apple/OSM Maps links right from the search box
    if looks_like_location_link_or_coords(cleaned):
        resolved = resolve_location_link_or_coords(
            cleaned,
            lat_bias=lat,
            lng_bias=lng,
            country_code=country_code,
            lang=lang,
        )
        if resolved.suggestion is not None:
            return LocationSuggestResponse(
                provider=resolved.suggestion.source,
                suggestions=[_attach_distance(resolved.suggestion, lat, lng)],
            )

    settings = get_settings()
    google_key = settings.google_maps_api_key.strip()
    geoapify_key = settings.geoapify_api_key.strip()
    locationiq_key = settings.locationiq_api_key.strip()

    provider_key = (
        "google"
        if google_key
        else ("geoapify" if geoapify_key else ("locationiq" if locationiq_key else "osm"))
    )
    bias_key = (
        f"{round(lat, 2)},{round(lng, 2)}"
        if lat is not None and lng is not None and _is_valid_lat_lng(lat, lng)
        else ""
    )
    cc_key = (country_code or "").strip().lower()
    cache_key = (cleaned.lower(), limit, provider_key, bias_key, cc_key, (lang or "en").lower())

    now = time.monotonic()
    with _cache_lock:
        cached = _suggestion_cache.get(cache_key)
        if cached and now - cached[0] < _CACHE_TTL_SECONDS:
            return cached[1]

    suggestions: list[LocationSuggestion] = []
    used_provider = "openstreetmap"
    try:
        if google_key:
            suggestions = _fetch_google_places(
                cleaned, limit, google_key, lat=lat, lng=lng, country_code=country_code, lang=lang
            )
            if suggestions:
                used_provider = "google_places"
        if not suggestions and geoapify_key:
            suggestions = _fetch_geoapify(
                cleaned, limit, geoapify_key, lat=lat, lng=lng, country_code=country_code, lang=lang
            )
            if suggestions:
                used_provider = "geoapify"
        if not suggestions and locationiq_key:
            suggestions = _fetch_locationiq(
                cleaned,
                limit,
                locationiq_key,
                lat=lat,
                lng=lng,
                country_code=country_code,
                lang=lang,
            )
            if suggestions:
                used_provider = "locationiq"
        if not suggestions:
            suggestions = _fetch_osm_merged(
                cleaned, limit, lat=lat, lng=lng, country_code=country_code, lang=lang
            )
            used_provider = "openstreetmap"
    except (httpx.HTTPError, OSError, ValueError):
        return LocationSuggestResponse(provider=used_provider, suggestions=[])

    result = LocationSuggestResponse(provider=used_provider, suggestions=suggestions)
    if suggestions:
        with _cache_lock:
            if len(_suggestion_cache) >= _CACHE_MAX_ENTRIES:
                _suggestion_cache.clear()
            _suggestion_cache[cache_key] = (now, result)
    return result


def search_location_suggestions(
    query: str,
    limit: int = 6,
    lat: float | None = None,
    lng: float | None = None,
    country_code: str | None = None,
    lang: str = "en",
) -> list[LocationSuggestion]:
    """Return geocoded venue/address suggestions with Google Maps URLs."""
    return search_location_suggestions_with_meta(
        query,
        limit=limit,
        lat=lat,
        lng=lng,
        country_code=country_code,
        lang=lang,
    ).suggestions


def clear_location_cache() -> None:
    """Clear in-memory location autocomplete cache (used in tests)."""
    with _cache_lock:
        _suggestion_cache.clear()
