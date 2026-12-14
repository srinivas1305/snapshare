import { ApiError } from '@snapshare/api-client';
import { formatEventDate } from '@snapshare/shared';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CalendarClock, Lock, Share2, Sparkles } from 'lucide-react-native';
import { useEffect } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import BrandMark from '@/components/BrandMark';
import FaceScanPanel from '@/components/FaceScanPanel';
import VenueLocationCard from '@/components/VenueLocationCard';
import { api, resolveWebBaseUrl } from '@/lib/api';
import { colors, ui } from '@/theme';

export default function GuestGalleryScreen() {
  const { code = '' } = useLocalSearchParams<{ code: string }>();
  const router = useRouter();
  const accessCode = String(code).trim().toUpperCase();

  const galleryQuery = useQuery({
    queryKey: ['public-gallery', accessCode],
    queryFn: () => api.gallery.get(accessCode),
    enabled: Boolean(accessCode),
    retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
  });

  useEffect(() => {
    if (!galleryQuery.data) return;
    void api.gallery.recordEvent(accessCode, { eventType: 'GALLERY_VIEW' }).catch(() => undefined);
  }, [accessCode, galleryQuery.data]);

  const handleShare = async (photoId?: string) => {
    const base = resolveWebBaseUrl();
    const url = photoId
      ? `${base}/gallery/${accessCode}?photo=${photoId}`
      : `${base}/gallery/${accessCode}`;
    void api.gallery.recordEvent(accessCode, { eventType: 'SHARE', photoId }).catch(() => undefined);
    try {
      await Share.share({
        message: `${galleryQuery.data?.name || 'SnapShare Gallery'} — ${url}`,
        url,
      });
    } catch {
      // Ignore cancel
    }
  };

  if (galleryQuery.isLoading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={colors.ink} />
      </View>
    );
  }

  const gallery = galleryQuery.data;
  const isExpired = galleryQuery.error instanceof ApiError && galleryQuery.error.status === 410;
  const isForbidden = galleryQuery.error instanceof ApiError && galleryQuery.error.status === 403;

  if (!gallery) {
    return (
      <View style={styles.centered}>
        <View style={[ui.card, styles.emptyCard]}>
          {(isExpired || isForbidden) && (
            <View style={styles.expiredBadge}>
              {isForbidden ? (
                <Lock size={22} color={colors.amberText} />
              ) : (
                <CalendarClock size={22} color={colors.amberText} />
              )}
            </View>
          )}
          <Text style={styles.title}>
            {isForbidden ? 'Group members only' : isExpired ? 'Gallery expired' : 'Gallery unavailable'}
          </Text>
          <Text style={styles.sub}>
            {isForbidden
              ? galleryQuery.error instanceof Error
                ? galleryQuery.error.message
                : 'This occasion is private to its group members. Sign in with an approved group account.'
              : isExpired
              ? 'Guest access to this event gallery has ended after its scheduled window.'
              : 'This event access code was not found or public access is disabled.'}
          </Text>
          {isForbidden && (
            <Pressable
              onPress={() =>
                router.push(
                  `/login?redirect=${encodeURIComponent(`/gallery/${accessCode}`)}` as never
                )
              }
              style={ui.btnPrimary}
            >
              <Text style={ui.btnPrimaryText}>Sign in with group account</Text>
            </Pressable>
          )}
          <Pressable onPress={() => router.replace('/(tabs)')} style={ui.btnSecondary}>
            <Text style={ui.btnSecondaryText}>Return home</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <ScrollView style={ui.screen} contentContainerStyle={ui.scrollContent}>
      <View style={[ui.card, styles.headerCard]}>
        <View style={[styles.accentBar, { backgroundColor: gallery.accentColor }]} />
        <View style={styles.headerBody}>
          <View style={styles.topRow}>
            <BrandMark
              logoUrl={gallery.logoUrl}
              name={gallery.brandName || gallery.name}
              accentColor={gallery.accentColor}
              size="lg"
            />
            <View style={{ flex: 1 }}>
              {gallery.brandName && <Text style={ui.kicker}>{gallery.brandName}</Text>}
              <Text style={styles.eventName}>{gallery.name}</Text>
              <Text style={styles.eventMeta}>
                {formatEventDate(gallery.date)} · {gallery.photoCount} event photos
                {gallery.expiresAt ? ` · Until ${formatEventDate(gallery.expiresAt)}` : ''}
              </Text>
            </View>
            <Pressable onPress={() => void handleShare()} style={ui.btnSecondary}>
              <Share2 size={14} color={colors.ink} />
            </Pressable>
          </View>

          <VenueLocationCard
            venueName={gallery.venueName}
            venueAddress={gallery.venueAddress}
            venueLat={gallery.venueLat}
            venueLng={gallery.venueLng}
            venuePlaceId={gallery.venuePlaceId}
            venueMapUrl={gallery.venueMapUrl}
            variant="card"
          />
        </View>
        <View style={styles.obsidianStrip}>
          <Sparkles size={13} color="#FF9B71" />
          <Text style={styles.obsidianTxt} numberOfLines={1}>
            {gallery.photoCount} Photos · {gallery.faceProcessedCount} AI-indexed · Private Selfie Unlock
          </Text>
        </View>
      </View>

      <FaceScanPanel
        accessCode={accessCode}
        accentColor={gallery.accentColor}
        indexedPhotoCount={gallery.faceProcessedCount}
        onSharePhoto={(pid) => void handleShare(pid)}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  obsidianStrip: {
    backgroundColor: '#0a0a0a',
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  obsidianTxt: {
    color: '#e5e5e5',
    fontSize: 11,
    fontFamily: 'monospace',
    flex: 1,
  },
  centered: {
    flex: 1,
    backgroundColor: colors.canvas,
    justifyContent: 'center',
    padding: 20,
  },
  emptyCard: {
    padding: 24,
    alignItems: 'center',
    gap: 10,
  },
  expiredBadge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.amberBg,
    borderWidth: 1,
    borderColor: colors.amberBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 19,
    fontWeight: '700',
    color: colors.ink,
  },
  sub: {
    fontSize: 13,
    color: colors.muted,
    textAlign: 'center',
    lineHeight: 19,
  },
  headerCard: {
    overflow: 'hidden',
  },
  accentBar: {
    height: 4,
    width: '100%',
  },
  headerBody: {
    padding: 16,
    gap: 12,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  eventName: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.ink,
    letterSpacing: -0.4,
  },
  eventMeta: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 2,
  },
});
