import type { LocationSuggestion } from '@snapshare/api-client';
import { buildGoogleMapsUrl } from '@snapshare/shared';
import * as Location from 'expo-location';
import { Crosshair, ExternalLink, MapPin, X } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { api } from '@/lib/api';
import { colors, monoFont, ui } from '@/theme';

export interface MobileVenueValue {
  venueName: string;
  venueAddress: string;
  venueLat: number | null;
  venueLng: number | null;
  venuePlaceId: string | null;
}

const TIMEZONE_TO_COUNTRY: Record<string, string> = {
  'Asia/Kolkata': 'in',
  'Asia/Calcutta': 'in',
  'Asia/Dubai': 'ae',
  'Asia/Singapore': 'sg',
  'Europe/London': 'gb',
  'Europe/Paris': 'fr',
  'Europe/Berlin': 'de',
  'America/New_York': 'us',
  'America/Chicago': 'us',
  'America/Los_Angeles': 'us',
  'America/Toronto': 'ca',
  'Australia/Sydney': 'au',
};

function inferCountryCode(): string | null {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz && TIMEZONE_TO_COUNTRY[tz] ? TIMEZONE_TO_COUNTRY[tz] : null;
  } catch {
    return null;
  }
}

function looksLikeLinkOrCoords(raw: string): boolean {
  const t = raw.trim().toLowerCase();
  if (!t) return false;
  if (/^\(?\s*-?\d{1,2}\.\d+\s*[,;\s]\s*-?\d{1,3}\.\d+\s*\)?$/.test(t)) return true;
  return (
    t.startsWith('http://') ||
    t.startsWith('https://') ||
    t.startsWith('geo:') ||
    t.includes('maps.app.goo.gl/') ||
    t.includes('google.com/maps') ||
    t.includes('maps.apple.com')
  );
}

interface LocationAutocompleteFieldProps {
  value: MobileVenueValue;
  onChange: (next: MobileVenueValue) => void;
  disabled?: boolean;
  label?: string;
}

export default function LocationAutocompleteField({
  value,
  onChange,
  disabled = false,
  label = 'Venue Location (optional)',
}: LocationAutocompleteFieldProps) {
  const userEditedRef = useRef(false);
  const autoAddrRef = useRef(Boolean(value.venueAddress && value.venueLat !== null));
  const latestRef = useRef(value);
  latestRef.current = value;

  const countryCode = useMemo(() => inferCountryCode(), []);
  const [biasCoords, setBiasCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);

  const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [showAddress, setShowAddress] = useState(
    Boolean(value.venueAddress || value.venueLat !== null)
  );

  const applySuggestion = (item: LocationSuggestion, msg?: string) => {
    userEditedRef.current = false;
    autoAddrRef.current = true;
    onChange({
      venueName: item.name,
      venueAddress: item.address,
      venueLat: item.lat,
      venueLng: item.lng,
      venuePlaceId: item.placeId,
    });
    setSuggestions([]);
    setHasSearched(false);
    setShowAddress(true);
    setNotice(msg ?? null);
  };

  useEffect(() => {
    if (disabled || !userEditedRef.current) return;
    const q = value.venueName.trim();
    if (q.length < 2) {
      setSuggestions([]);
      setHasSearched(false);
      setLoading(false);
      return;
    }

    let cancelled = false;
    const isLink = looksLikeLinkOrCoords(q);
    const timer = setTimeout(async () => {
      setLoading(true);
      if (isLink) {
        try {
          const resolved = await api.locations.resolveLink(q);
          if (!cancelled && resolved.suggestion) {
            applySuggestion(resolved.suggestion, 'Pinned exact location from link');
            setLoading(false);
            return;
          }
        } catch {
          // Continue to text suggest fallback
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
          setHasSearched(true);
        }
      } catch {
        if (!cancelled) {
          setSuggestions([]);
          setHasSearched(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, isLink ? 150 : 320);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [value.venueName, disabled, biasCoords?.lat, biasCoords?.lng, countryCode]);

  const handleToggleNearMe = async () => {
    if (biasCoords) {
      setBiasCoords(null);
      return;
    }
    setLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') return;
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      if (latestRef.current.venueName.trim().length >= 2 && latestRef.current.venueLat === null) {
        userEditedRef.current = true;
      }
      setBiasCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
    } catch {
      // Ignore transient location failures
    } finally {
      setLocating(false);
    }
  };

  const mapsUrl = buildGoogleMapsUrl(value);
  const googleSearchFallback =
    buildGoogleMapsUrl({ venueName: value.venueName.trim() || 'wedding venue' }) ||
    'https://www.google.com/maps';

  return (
    <View style={styles.wrap}>
      <View style={styles.headerRow}>
        <Text style={[ui.label, { marginBottom: 0 }]}>{label}</Text>
        <View style={styles.headerActions}>
          {!disabled && (
            <Pressable
              onPress={() => void handleToggleNearMe()}
              style={[styles.nearMeBtn, biasCoords && styles.nearMeActive]}
            >
              {locating ? (
                <ActivityIndicator size="small" color={colors.accent} />
              ) : (
                <Crosshair size={12} color={biasCoords ? colors.emeraldText : colors.inkSoft} />
              )}
              <Text style={[styles.nearMeText, biasCoords && styles.nearMeActiveText]}>
                {biasCoords ? 'Near me on' : 'Near me'}
              </Text>
            </Pressable>
          )}
          {mapsUrl && (
            <Pressable onPress={() => void Linking.openURL(mapsUrl)} style={styles.mapsLink}>
              <Text style={styles.mapsLinkText}>Google Maps</Text>
              <ExternalLink size={11} color={colors.ink} />
            </Pressable>
          )}
        </View>
      </View>

      <View style={styles.inputBox}>
        <MapPin size={16} color={colors.subtle} style={styles.leftIcon} />
        <TextInput
          editable={!disabled}
          value={value.venueName}
          onChangeText={(nextName) => {
            userEditedRef.current = true;
            const prev = latestRef.current;
            const clearAddr = autoAddrRef.current;
            if (clearAddr) autoAddrRef.current = false;
            setNotice(null);
            onChange({
              ...prev,
              venueName: nextName,
              venueAddress: clearAddr ? '' : prev.venueAddress,
              venueLat: null,
              venueLng: null,
              venuePlaceId: null,
            });
          }}
          placeholder="Search venue + city or paste Google Maps link"
          placeholderTextColor={colors.subtle}
          style={[ui.input, styles.textInput]}
        />
        <View style={styles.rightIcons}>
          {loading && <ActivityIndicator size="small" color={colors.subtle} />}
          {!disabled && Boolean(value.venueName || value.venueAddress) && (
            <Pressable
              onPress={() => {
                userEditedRef.current = false;
                autoAddrRef.current = false;
                setSuggestions([]);
                setHasSearched(false);
                setNotice(null);
                onChange({
                  venueName: '',
                  venueAddress: '',
                  venueLat: null,
                  venueLng: null,
                  venuePlaceId: null,
                });
              }}
            >
              <X size={16} color={colors.muted} />
            </Pressable>
          )}
        </View>
      </View>

      {(suggestions.length > 0 || hasSearched) && (
        <View style={styles.dropdown}>
          {suggestions.length > 0 ? (
            suggestions.map((item, idx) => (
              <Pressable
                key={`${item.lat}-${item.lng}-${idx}`}
                onPress={() => applySuggestion(item)}
                style={styles.suggestionRow}
              >
                <MapPin size={14} color={colors.accent} style={{ marginTop: 2 }} />
                <View style={{ flex: 1, gap: 2 }}>
                  <View style={styles.suggTop}>
                    <Text style={styles.suggName} numberOfLines={1}>
                      {item.name}
                    </Text>
                    {item.category && <Text style={styles.catBadge}>{item.category}</Text>}
                    {typeof item.distanceKm === 'number' && (
                      <Text style={styles.distText}>
                        {item.distanceKm < 1
                          ? `${Math.round(item.distanceKm * 1000)}m`
                          : `${item.distanceKm.toFixed(1)}km`}
                      </Text>
                    )}
                  </View>
                  <Text style={styles.suggAddr} numberOfLines={2}>
                    {item.address}
                  </Text>
                </View>
              </Pressable>
            ))
          ) : (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>
                No exact match for &ldquo;{value.venueName.trim()}&rdquo;
              </Text>
              <Text style={styles.emptyHint}>
                Include city name or paste a maps.app.goo.gl share link above.
              </Text>
            </View>
          )}

          <View style={styles.dropdownFooter}>
            <Text style={styles.footerNote}>Tip: paste any Google Maps link</Text>
            <Pressable
              onPress={() => void Linking.openURL(googleSearchFallback)}
              style={styles.mapsLink}
            >
              <Text style={styles.mapsLinkText}>Find on Google Maps</Text>
              <ExternalLink size={11} color={colors.ink} />
            </Pressable>
          </View>
        </View>
      )}

      {notice && <Text style={styles.noticeText}>{notice}</Text>}

      {(showAddress || Boolean(value.venueAddress) || value.venueLat !== null) && (
        <TextInput
          editable={!disabled}
          value={value.venueAddress}
          onChangeText={(addr) => {
            autoAddrRef.current = false;
            onChange({ ...value, venueAddress: addr });
          }}
          placeholder="Full street address or landmark (optional)"
          placeholderTextColor={colors.subtle}
          style={[ui.input, { fontSize: 12, paddingVertical: 8 }]}
        />
      )}

      {!disabled && !showAddress && !value.venueAddress && Boolean(value.venueName.trim()) && (
        <Pressable onPress={() => setShowAddress(true)}>
          <Text style={styles.addManualText}>+ Add street address manually</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  nearMeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  nearMeActive: {
    borderColor: colors.emeraldBorder,
    backgroundColor: colors.emeraldBg,
  },
  nearMeText: {
    fontSize: 11,
    color: colors.inkSoft,
    fontWeight: '500',
  },
  nearMeActiveText: {
    color: colors.emeraldText,
  },
  mapsLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  mapsLinkText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.ink,
    textDecorationLine: 'underline',
  },
  inputBox: {
    position: 'relative',
    justifyContent: 'center',
  },
  leftIcon: {
    position: 'absolute',
    left: 12,
    zIndex: 2,
  },
  textInput: {
    paddingLeft: 36,
    paddingRight: 52,
  },
  rightIcons: {
    position: 'absolute',
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dropdown: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  suggTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  suggName: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '600',
    color: colors.ink,
  },
  catBadge: {
    fontSize: 10,
    color: colors.muted,
    backgroundColor: colors.stone50,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  distText: {
    marginLeft: 'auto',
    fontSize: 10,
    fontFamily: monoFont,
    color: colors.subtle,
  },
  suggAddr: {
    fontSize: 11,
    color: colors.muted,
  },
  emptyBox: {
    padding: 12,
    gap: 4,
  },
  emptyTitle: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.ink,
  },
  emptyHint: {
    fontSize: 11,
    color: colors.muted,
  },
  dropdownFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.stone50,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  footerNote: {
    fontSize: 11,
    color: colors.muted,
  },
  noticeText: {
    fontSize: 11,
    color: colors.emeraldText,
    fontWeight: '600',
  },
  addManualText: {
    fontSize: 11,
    color: colors.inkSoft,
    textDecorationLine: 'underline',
  },
});
