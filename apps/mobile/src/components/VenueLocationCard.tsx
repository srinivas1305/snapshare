import { buildGoogleMapsUrl } from '@snapshare/shared';
import { ExternalLink, MapPin } from 'lucide-react-native';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '@/theme';

interface VenueLocationCardProps {
  venueName?: string | null;
  venueAddress?: string | null;
  venueLat?: number | null;
  venueLng?: number | null;
  venuePlaceId?: string | null;
  venueMapUrl?: string | null;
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

  const handleOpenMaps = () => {
    void Linking.openURL(mapsUrl);
  };

  if (variant === 'inline') {
    return (
      <Pressable onPress={handleOpenMaps} style={styles.inlineRow}>
        <MapPin size={13} color={colors.accent} />
        <Text style={styles.inlineText} numberOfLines={1}>
          {label}
        </Text>
        <ExternalLink size={11} color={colors.subtle} />
      </Pressable>
    );
  }

  return (
    <View style={styles.card}>
      <View style={styles.cardMain}>
        <View style={styles.pinBadge}>
          <MapPin size={16} color={colors.accent} />
        </View>
        <View style={styles.textCol}>
          <Text style={styles.title} numberOfLines={1}>
            {label}
          </Text>
          {subLabel && (
            <Text style={styles.subtitle} numberOfLines={2}>
              {subLabel}
            </Text>
          )}
        </View>
      </View>

      <Pressable onPress={handleOpenMaps} style={styles.mapsBtn}>
        <Text style={styles.mapsBtnText}>Open in Google Maps</Text>
        <ExternalLink size={13} color={colors.ink} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  inlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 2,
  },
  inlineText: {
    flexShrink: 1,
    fontSize: 12,
    color: colors.inkSoft,
    textDecorationLine: 'underline',
  },
  card: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.stone50,
    padding: 12,
    gap: 10,
  },
  cardMain: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  pinBadge: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textCol: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.ink,
  },
  subtitle: {
    fontSize: 11,
    color: colors.muted,
    lineHeight: 16,
  },
  mapsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#ffffff',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  mapsBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.ink,
  },
});
