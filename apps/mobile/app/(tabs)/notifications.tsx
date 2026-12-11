import { formatEventDateTime } from '@snapshare/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Bell, CheckCheck } from 'lucide-react-native';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import BrandHeader from '@/components/BrandHeader';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';
import { destinationToHref, parseSnapShareInput } from '@/lib/deepLinks';
import { colors, ui } from '@/theme';

export default function NotificationsScreen() {
  const { user } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();

  const notifQuery = useQuery({
    queryKey: ['notifications', user?.id],
    queryFn: () => api.notifications.list(40),
    enabled: Boolean(user),
    refetchInterval: 12_000,
  });

  const markAllMutation = useMutation({
    mutationFn: () => api.notifications.markAllRead(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const handleOpen = async (id: string, targetUrl: string, unread: boolean) => {
    if (unread) {
      void api.notifications
        .markRead(id)
        .then(() => queryClient.invalidateQueries({ queryKey: ['notifications'] }))
        .catch(() => undefined);
    }
    const dest = parseSnapShareInput(targetUrl);
    if (dest) {
      router.push(destinationToHref(dest) as never);
    } else if (targetUrl.startsWith('/occasions/')) {
      router.push(targetUrl as never);
    }
  };

  if (!user) {
    return (
      <SafeAreaView style={ui.screen} edges={['top']}>
        <BrandHeader />
        <View style={styles.centered}>
          <Bell size={28} color={colors.subtle} />
          <Text style={styles.emptyTitle}>Sign in to view notifications</Text>
          <Text style={styles.emptySub}>
            Receive occasion-day reminders, group chat messages, join approvals, and host photo likes.
          </Text>
          <Pressable onPress={() => router.push('/login')} style={ui.btnPrimary}>
            <Text style={ui.btnPrimaryText}>Sign in</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const items = notifQuery.data?.notifications ?? [];
  const unreadCount = notifQuery.data?.unreadCount ?? 0;

  return (
    <SafeAreaView style={ui.screen} edges={['top']}>
      <BrandHeader />
      <ScrollView
        contentContainerStyle={ui.scrollContent}
        refreshControl={
          <RefreshControl refreshing={notifQuery.isRefetching} onRefresh={() => void notifQuery.refetch()} />
        }
      >
        <View style={styles.headRow}>
          <View>
            <Text style={ui.kicker}>Activity Feed</Text>
            <Text style={styles.title}>Notifications ({unreadCount} unread)</Text>
          </View>
          {unreadCount > 0 && (
            <Pressable
              onPress={() => markAllMutation.mutate()}
              style={ui.btnSecondary}
            >
              <CheckCheck size={14} color={colors.ink} />
              <Text style={ui.btnSecondaryText}>Mark all read</Text>
            </Pressable>
          )}
        </View>

        {notifQuery.isLoading ? (
          <ActivityIndicator size="small" color={colors.ink} />
        ) : items.length === 0 ? (
          <View style={[ui.card, styles.emptyCard]}>
            <Bell size={24} color={colors.subtle} />
            <Text style={styles.emptyTitle}>All caught up</Text>
            <Text style={styles.emptySub}>
              Occasion reminders, chat updates, and photo reactions will appear here.
            </Text>
          </View>
        ) : (
          items.map((n) => {
            const unread = !n.readAt;
            return (
              <Pressable
                key={n.id}
                onPress={() => void handleOpen(n.id, n.targetUrl, unread)}
                style={[ui.card, styles.itemCard, unread && styles.itemUnread]}
              >
                <View style={styles.itemTop}>
                  <Text style={styles.itemTitle}>{n.title}</Text>
                  {unread && <View style={styles.unreadDot} />}
                </View>
                <Text style={styles.itemBody}>{n.message}</Text>
                <Text style={styles.itemTime}>{formatEventDateTime(n.createdAt)}</Text>
              </Pressable>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    gap: 10,
  },
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.ink,
    letterSpacing: -0.4,
  },
  emptyCard: {
    padding: 28,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.ink,
  },
  emptySub: {
    fontSize: 12,
    color: colors.muted,
    textAlign: 'center',
    lineHeight: 18,
  },
  itemCard: {
    padding: 14,
    gap: 4,
  },
  itemUnread: {
    borderColor: colors.accent,
    backgroundColor: colors.accentLight,
  },
  itemTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  itemTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.accent,
  },
  itemBody: {
    fontSize: 12,
    color: colors.inkSoft,
    lineHeight: 18,
  },
  itemTime: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 2,
  },
});
