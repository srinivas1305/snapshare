import type { DeliveryPackResponse } from '@snapshare/api-client';
import { formatEventDate } from '@snapshare/shared';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { Download } from 'lucide-react-native';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import BrandMark from '@/components/BrandMark';
import PhotoLightboxModal from '@/components/PhotoLightboxModal';
import { api, resolveMediaUrl, saveImageToDevice } from '@/lib/api';
import { colors, ui } from '@/theme';

type DeliveryPhoto = DeliveryPackResponse['photos'][number];

export default function DeliveryPackScreen() {
  const { deliveryId = '' } = useLocalSearchParams<{ code: string; deliveryId: string }>();
  const [lightbox, setLightbox] = useState<DeliveryPhoto | null>(null);
  const [savingAll, setSavingAll] = useState(false);

  const packQuery = useQuery({
    queryKey: ['delivery-pack', deliveryId],
    queryFn: () => api.delivery.getPack(String(deliveryId)),
    enabled: Boolean(deliveryId),
  });

  if (packQuery.isLoading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={colors.ink} />
      </View>
    );
  }

  const pack = packQuery.data;
  if (!pack) {
    return (
      <View style={styles.centered}>
        <View style={[ui.card, { padding: 24, alignItems: 'center', gap: 8 }]}>
          <Text style={styles.title}>Photo pack unavailable</Text>
          <Text style={styles.sub}>This personal delivery link may have expired.</Text>
        </View>
      </View>
    );
  }

  const handleSaveAll = async () => {
    setSavingAll(true);
    try {
      for (const p of pack.photos) {
        await saveImageToDevice(resolveMediaUrl(p.serveUrl, pack.accessToken), p.fileName);
      }
      Alert.alert('Saved', `${pack.photos.length} photos saved to your device.`);
    } catch (err) {
      Alert.alert('Save paused', err instanceof Error ? err.message : 'Unable to save all photos');
    } finally {
      setSavingAll(false);
    }
  };

  return (
    <ScrollView style={ui.screen} contentContainerStyle={ui.scrollContent}>
      <View style={[ui.card, { overflow: 'hidden' }]}>
        <View style={{ height: 4, backgroundColor: pack.occasion.accentColor }} />
        <View style={{ padding: 16, gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <BrandMark
              logoUrl={pack.occasion.logoUrl}
              name={pack.occasion.brandName || pack.occasion.name}
              accentColor={pack.occasion.accentColor}
            />
            <View style={{ flex: 1 }}>
              <Text style={ui.kicker}>Personal Photo Pack</Text>
              <Text style={styles.title}>{pack.occasion.name}</Text>
              <Text style={styles.sub}>
                {formatEventDate(pack.occasion.date)} · {pack.photos.length} matched photos
              </Text>
            </View>
          </View>

          {pack.photos.length > 0 && (
            <Pressable
              disabled={savingAll}
              onPress={() => void handleSaveAll()}
              style={ui.btnPrimary}
            >
              {savingAll ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Download size={15} color="#fff" />
              )}
              <Text style={ui.btnPrimaryText}>
                {savingAll ? 'Saving photos...' : `Save All (${pack.photos.length})`}
              </Text>
            </Pressable>
          )}
        </View>
      </View>

      <View style={styles.grid}>
        {pack.photos.map((photo) => (
          <Pressable
            key={photo.id}
            onPress={() => setLightbox(photo)}
            style={[ui.card, styles.tile]}
          >
            <Image
              source={{ uri: resolveMediaUrl(photo.thumbnailUrl, pack.accessToken) }}
              style={styles.thumb}
              resizeMode="cover"
            />
          </Pressable>
        ))}
      </View>

      {lightbox && (
        <PhotoLightboxModal
          visible={Boolean(lightbox)}
          imageUrl={resolveMediaUrl(lightbox.serveUrl, pack.accessToken)}
          downloadUrl={resolveMediaUrl(lightbox.serveUrl, pack.accessToken)}
          fileName={lightbox.fileName}
          onClose={() => setLightbox(null)}
        />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    backgroundColor: colors.canvas,
    justifyContent: 'center',
    padding: 20,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.ink,
  },
  sub: {
    fontSize: 12,
    color: colors.muted,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  tile: {
    width: '48.5%',
    aspectRatio: 1.25,
    overflow: 'hidden',
  },
  thumb: {
    width: '100%',
    height: '100%',
  },
});
