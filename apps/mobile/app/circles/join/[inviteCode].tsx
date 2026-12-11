import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CheckCircle2, Clock, Lock, Users } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';
import { colors, monoFont, ui } from '@/theme';

export default function JoinCircleScreen() {
  const { inviteCode = '' } = useLocalSearchParams<{ inviteCode: string }>();
  const cleanCode = String(inviteCode).trim().toUpperCase();
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();

  const [requestedName, setRequestedName] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => {
    if (user?.name && !requestedName) {
      setRequestedName(user.name);
    }
  }, [user?.name, requestedName]);

  const previewQuery = useQuery({
    queryKey: ['circle-invite-preview', cleanCode, user?.id ?? 'anon'],
    queryFn: () => api.circles.previewInvite(cleanCode),
    enabled: Boolean(cleanCode),
  });

  const joinMutation = useMutation({
    mutationFn: () =>
      api.circles.requestJoin(cleanCode, {
        name: requestedName.trim() || user?.name || undefined,
        note: note.trim() || undefined,
      }),
    onSuccess: (res) => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ['circle-invite-preview', cleanCode] }),
        queryClient.invalidateQueries({ queryKey: ['circles'] }),
      ]);
      if (res.status === 'APPROVED') {
        router.replace(`/circles/${res.circleId}` as never);
      }
    },
  });

  const preview = previewQuery.data;
  useEffect(() => {
    if (preview?.myMembership?.status === 'APPROVED') {
      router.replace(`/circles/${preview.circleId}` as never);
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
          <Text style={styles.title}>Group invite unavailable</Text>
          <Text style={styles.sub}>Ask the group admin for a fresh invite link.</Text>
        </View>
      </View>
    );
  }

  const redirectPath = `/circles/join/${cleanCode}`;
  const membership = preview.myMembership;

  return (
    <ScrollView style={ui.screen} contentContainerStyle={ui.scrollContent}>
      <View style={[ui.card, { overflow: 'hidden' }]}>
        <View style={{ height: 4, backgroundColor: preview.accentColor }} />
        <View style={{ padding: 18, gap: 14 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View
              style={{
                width: 48,
                height: 48,
                borderRadius: 12,
                backgroundColor: preview.accentColor,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Users size={22} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Lock size={10} color={colors.muted} />
                <Text style={ui.kicker}>Private SnapShare Group</Text>
              </View>
              <Text style={styles.title}>{preview.name}</Text>
              <Text style={styles.sub}>Host: {preview.creatorName}</Text>
            </View>
          </View>

          <View style={ui.badgeMono}>
            <Users size={12} color={colors.inkSoft} />
            <Text style={ui.badgeMonoText}>
              {preview.memberCount} members · {preview.occasionCount} occasions
            </Text>
          </View>

          {preview.description ? <Text style={styles.sub}>{preview.description}</Text> : null}

          {!user ? (
            <View style={{ gap: 10 }}>
              <Text style={styles.sub}>
                Sign in or create an account so {preview.creatorName} can approve your membership to
                this private group.
              </Text>
              <Pressable
                onPress={() =>
                  router.push(`/register?redirect=${encodeURIComponent(redirectPath)}` as never)
                }
                style={ui.btnPrimary}
              >
                <Text style={ui.btnPrimaryText}>Create account to join</Text>
              </Pressable>
              <Pressable
                onPress={() =>
                  router.push(`/login?redirect=${encodeURIComponent(redirectPath)}` as never)
                }
                style={ui.btnSecondary}
              >
                <Text style={ui.btnSecondaryText}>Sign in</Text>
              </Pressable>
            </View>
          ) : membership?.status === 'APPROVED' ? (
            <View style={{ gap: 10 }}>
              <View style={styles.statusRow}>
                <CheckCircle2 size={18} color="#059669" />
                <Text style={styles.statusTitle}>You are approved in {preview.name}</Text>
              </View>
              <Pressable
                onPress={() => router.replace(`/circles/${preview.circleId}` as never)}
                style={ui.btnPrimary}
              >
                <Text style={ui.btnPrimaryText}>Open Group</Text>
              </Pressable>
            </View>
          ) : membership?.status === 'PENDING' ? (
            <View style={styles.pendingBox}>
              <View style={styles.statusRow}>
                <Clock size={17} color={colors.amberText} />
                <Text style={[styles.statusTitle, { color: colors.amberText }]}>
                  Request sent as {membership.requestedName}
                </Text>
              </View>
              <Text style={styles.sub}>
                Waiting for {preview.creatorName} to approve your request. Group occasions remain
                locked until approved.
              </Text>
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              <Text style={styles.label}>Your Name (shown to {preview.creatorName})</Text>
              <TextInput
                value={requestedName}
                onChangeText={setRequestedName}
                placeholder="Your name"
                style={ui.input}
                placeholderTextColor={colors.subtle}
              />
              <Text style={styles.label}>Note (optional)</Text>
              <TextInput
                value={note}
                onChangeText={setNote}
                placeholder="From the crew"
                style={ui.input}
                placeholderTextColor={colors.subtle}
              />
              {joinMutation.isError && (
                <Text style={[styles.sub, { color: colors.dangerText }]}>
                  {joinMutation.error instanceof Error
                    ? joinMutation.error.message
                    : 'Unable to send join request'}
                </Text>
              )}
              <Pressable
                onPress={() => joinMutation.mutate()}
                disabled={!requestedName.trim() || joinMutation.isPending}
                style={[ui.btnPrimary, (!requestedName.trim() || joinMutation.isPending) && { opacity: 0.5 }]}
              >
                <Text style={ui.btnPrimaryText}>
                  {joinMutation.isPending ? 'Sending...' : 'Request to join group'}
                </Text>
              </Pressable>
            </View>
          )}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: colors.canvas },
  title: { fontSize: 20, fontWeight: '700', color: colors.ink },
  sub: { fontSize: 12, color: colors.muted, lineHeight: 18 },
  label: { fontSize: 12, fontWeight: '600', color: colors.inkSoft, fontFamily: monoFont },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  statusTitle: { fontSize: 14, fontWeight: '700', color: colors.ink },
  pendingBox: {
    padding: 12,
    borderRadius: 10,
    backgroundColor: colors.amberBg,
    borderWidth: 1,
    borderColor: colors.amberBorder,
    gap: 6,
  },
});
