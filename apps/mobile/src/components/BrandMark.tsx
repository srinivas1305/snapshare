import { Image, StyleSheet, Text, View } from 'react-native';
import { resolveMediaUrl } from '@/lib/api';

interface BrandMarkProps {
  logoUrl?: string | null;
  name: string;
  accentColor?: string;
  size?: 'sm' | 'md' | 'lg';
}

export default function BrandMark({
  logoUrl,
  name,
  accentColor = '#171717',
  size = 'md',
}: BrandMarkProps) {
  const dim = size === 'sm' ? 32 : size === 'lg' ? 48 : 40;
  const fontSize = size === 'sm' ? 13 : size === 'lg' ? 18 : 15;
  const resolved = resolveMediaUrl(logoUrl);
  const initial = (name || 'S').trim().charAt(0).toUpperCase() || 'S';

  if (resolved) {
    return (
      <View style={[styles.wrap, { width: dim, height: dim }]}>
        <Image source={{ uri: resolved }} style={styles.img} resizeMode="cover" />
      </View>
    );
  }

  return (
    <View style={[styles.fallback, { width: dim, height: dim, backgroundColor: accentColor || '#171717' }]}>
      <Text style={[styles.initial, { fontSize }]}>{initial}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e5e5e5',
    backgroundColor: '#ffffff',
    overflow: 'hidden',
  },
  img: {
    width: '100%',
    height: '100%',
  },
  fallback: {
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initial: {
    color: '#ffffff',
    fontWeight: '700',
  },
});
