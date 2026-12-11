import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Bell, LogIn } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';
import { colors, monoFont } from '@/theme';

interface BrandHeaderProps {
  rightLabel?: string;
}

export default function BrandHeader({ rightLabel }: BrandHeaderProps) {
  const router = useRouter();
  const { user } = useAuth();

  const notificationsQuery = useQuery({
    queryKey: ['notifications', user?.id],
    queryFn: () => api.notifications.list(20),
    enabled: Boolean(user),
    refetchInterval: 15_000,
  });

  const unreadCount = notificationsQuery.data?.unreadCount ?? 0;

  return (
    <View style={styles.bar}>
      <Pressable style={styles.brandRow} onPress={() => router.push('/(tabs)')}>
        <View style={styles.logoBox}>
          <Text style={styles.logoLetter}>S</Text>
          <View style={styles.dot} />
        </View>
        <Text style={styles.brandText}>SnapShare</Text>
        <View style={styles.studioPill}>
          <Text style={styles.studioPillText}>STUDIO</Text>
        </View>
      </Pressable>

      <View style={styles.actions}>
        {user ? (
          <Pressable
            onPress={() => router.push('/(tabs)/notifications')}
            accessibilityLabel="Notifications"
            style={styles.iconBtn}
          >
            <Bell size={18} color={colors.ink} />
            {unreadCount > 0 && (
              <View style={styles.unreadBadge}>
                <Text style={styles.unreadText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
              </View>
            )}
          </Pressable>
        ) : (
          <Pressable onPress={() => router.push('/login')} style={styles.signInBtn}>
            <LogIn size={14} color="#ffffff" />
            <Text style={styles.signInText}>{rightLabel || 'Sign in'}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: 'rgba(255,255,255,0.96)',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  logoBox: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  logoLetter: {
    color: '#ffffff',
    fontSize: 13,
    fontFamily: monoFont,
    fontWeight: '700',
  },
  dot: {
    position: 'absolute',
    top: -2,
    right: -2,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.accent,
    borderWidth: 1.5,
    borderColor: '#ffffff',
  },
  brandText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.3,
  },
  studioPill: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.stone50,
    borderRadius: 5,
    paddingHorizontal: 5,
    paddingVertical: 2,
  },
  studioPillText: {
    fontSize: 9,
    fontFamily: monoFont,
    color: colors.muted,
    letterSpacing: 1,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconBtn: {
    padding: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    position: 'relative',
  },
  unreadBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  unreadText: {
    color: '#ffffff',
    fontSize: 9,
    fontWeight: '700',
  },
  signInBtn: {
    backgroundColor: colors.ink,
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  signInText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '600',
  },
});
