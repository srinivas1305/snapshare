import { formatEventDate } from '@snapshare/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CheckCircle2, Clock, Users } from 'lucide-react-native';
import { useEffect } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import BrandMark from '@/components/BrandMark';
import VenueLocationCard from '@/components/VenueLocationCard';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';
import { colors, ui } from '@/theme';

export default function JoinGroupScreen() {
  const { inviteCode = '' } = useLocalSearchParams<{ inviteCode: string }>();
  const cleanCode = String(inviteCode).trim().toUpperCase();
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();

  const previewQuery = useQuery({
    queryKey: ['group-invite', cleanCode],
    queryFn: () => api.groups.getInvitePreview(cleanCode),
    enabled: Boolean(cleanCode),
  });

  const joinMutation = useMutation({
    mutationFn: () => api.groups.requestToJoin(cleanCode, { name: user?.name }),
    onSuccess: (res) => {
      void previewQuery.refetch();
      if (res.status === 'APPROVED') {
        router.replace(`/groups/${res.occasionId}` as never);
      }
    },
  });

  const preview = previewQuery.data;
  useEffect(() => {
    if (preview && (preview.myMembership?.status === 'APPROVED' || preview.isStudioTeam)) {
      router.replace(`/groups/${preview.occasionId}` as never);
    }
  }, [preview, router]);

  if (previewQuery.isLoading || authLoading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={colors.ink} />
      </View>
    );
  }

  if (!preview) {
    return (
      <View style={styles.centered}>
        <View style={[ui.card, { padding: 24, alignItems: 'center', gap: 8 }]}>
          <Text style={styles.title}>Invite link unavailable</Text>
          <Text style={styles.sub}>Ask the host for a fresh occasion group invite link.</Text>
        </View>
      </View>
    );
  }

  const redirectPath = `/join/${cleanCode}`;

  return (
    <ScrollView style={ui.screen} contentContainerStyle={ui.scrollContent}>
      <View style={[ui.card, { overflow: 'hidden' }]}>
        <View style={{ height: 4, backgroundColor: preview.accentColor }} />
        <View style={{ padding: 18, gap: 14 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <BrandMark
              logoUrl={preview.logoUrl}
              name={preview.brandName || preview.name}
              accentColor={preview.accentColor}
              size="lg"
            />
            <View style={{ flex: 1 }}>
              <Text style={ui.kicker}>Occasion Group Invite</Text>
              <Text style={styles.title}>{preview.name}</Text>
              <Text style={styles.sub}>
                {formatEventDate(preview.date)} · Host: {preview.ownerName}
              </Text>
            </View>
          </View>

          <View style={ui.badgeMono}>
            <Users size={12} color={colors.inkSoft} />
            <Text style={ui.badgeMonoText}>
              {preview.photoCount} photos · {preview.faceProcessedCount} indexed
            </Text>
          </View>

          <VenueLocationCard
            venueName={preview.venueName}
            venueAddress={preview.venueAddress}
            venueLat={preview.venueLat}
            venueLng={preview.venueLng}
            venuePlaceId={preview.venuePlaceId}
            venueMapUrl={preview.venueMapUrl}
            variant="card"
          />

          {!user ? (
            <View style={{ gap: 8, paddingTop: 4 }}>
              <Text style={styles.sub}>
                Sign in or create an account so the host can approve your request by name.
              </Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Pressable
                  onPress={() =>
                    router.push(`/login?redirect=${encodeURIComponent(redirectPath)}` as never)
                  }
                  style={[ui.btnPrimary, { flex: 1 }]}
                >
                  <Text style={ui.btnPrimaryText}>Sign in</Text>
                </Pressable>
                <Pressable
                  onPress={() =>
                    router.push(`/register?redirect=${encodeURIComponent(redirectPath)}` as never)
                  }
                  style={[ui.btnSecondary, { flex: 1 }]}
                >
                  <Text style={ui.btnSecondaryText}>Create account</Text>
                </Pressable>
              </View>
            </View>
          ) : preview.myMembership?.status === 'PENDING' ? (
            <View style={[ui.well, styles.pendingBox]}>
              <Clock size={18} color={colors.amberText} />
              <View style={{ flex: 1 }}>
                <Text style={styles.pendingTitle}>Request sent as {user.name}</Text>
                <Text style={styles.sub}>
                  Waiting for the host to approve your join request. Pull down or reopen shortly.
                </Text>
              </View>
            </View>
          ) : (
            <Pressable
              disabled={joinMutation.isPending}
              onPress={() => joinMutation.mutate()}
              style={ui.btnPrimary}
            >
              {joinMutation.isPending ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <CheckCircle2 size={16} color="#fff" />
                  <Text style={ui.btnPrimaryText}>Request to Join as {user.name}</Text>
                </>
              )}
            </Pressable>
          )}

          {joinMutation.isError && (
            <Text style={{ color: colors.dangerText, fontSize: 12 }}>
              {joinMutation.error instanceof Error ? joinMutation.error.message : 'Request failed'}
            </Text>
          )}
        </View>
      </View>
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
    fontSize: 19,
    fontWeight: '800',
    color: colors.ink,
  },
  sub: {
    fontSize: 12,
    color: colors.muted,
    lineHeight: 18,
  },
  pendingBox: {
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderColor: colors.amberBorder,
    backgroundColor: colors.amberBg,
  },
  pendingTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.amberText,
  },
});
