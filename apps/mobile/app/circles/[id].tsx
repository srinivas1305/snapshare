import type { CircleMemberRole } from '@snapshare/api-client';
import { formatEventDate } from '@snapshare/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowRight,
  Camera,
  Check,
  Copy,
  Lock,
  MailPlus,
  Plus,
  RefreshCw,
  Share2,
  Shield,
  Trash2,
  UserCheck,
  UserMinus,
  Users,
  X,
} from 'lucide-react-native';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import BrandMark from '@/components/BrandMark';
import OccasionRsvpCard from '@/components/OccasionRsvpCard';
import VenueLocationCard from '@/components/VenueLocationCard';
import { useAuth } from '@/contexts/AuthContext';
import { api, resolveMediaUrl, resolveWebBaseUrl } from '@/lib/api';
import { colors, monoFont, ui } from '@/theme';

export default function CircleDetailScreen() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const circleId = String(id);
  const router = useRouter();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<CircleMemberRole>('MEMBER');
  const [copiedLink, setCopiedLink] = useState(false);

  const webBase = resolveWebBaseUrl();

  const detailQuery = useQuery({
    queryKey: ['circle-detail', circleId],
    queryFn: () => api.circles.get(circleId, webBase),
    enabled: Boolean(circleId),
  });

  const refreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['circle-detail', circleId] }),
      queryClient.invalidateQueries({ queryKey: ['circles'] }),
    ]);
  };

  const inviteMutation = useMutation({
    mutationFn: () =>
      api.circles.inviteEmail(circleId, {
        email: inviteEmail.trim(),
        name: inviteName.trim() || null,
        role: inviteRole,
      }),
    onSuccess: () => {
      setInviteEmail('');
      setInviteName('');
      void refreshAll();
      Alert.alert('Invitation sent', 'Added to group invitations.');
    },
    onError: (err) => {
      Alert.alert('Invite failed', err instanceof Error ? err.message : 'Unable to send invite');
    },
  });

  const reviewMutation = useMutation({
    mutationFn: ({ memberId, action }: { memberId: string; action: 'approve' | 'decline' }) =>
      api.circles.reviewRequest(circleId, memberId, action),
    onSuccess: () => void refreshAll(),
    onError: (err) => {
      Alert.alert('Update failed', err instanceof Error ? err.message : 'Unable to update request');
    },
  });

  const toggleMemberCreateMutation = useMutation({
    mutationFn: (nextVal: boolean) =>
      api.circles.update(circleId, { allowMemberOccasions: nextVal }, webBase),
    onSuccess: () => void refreshAll(),
  });

  const rotateInviteMutation = useMutation({
    mutationFn: () => api.circles.rotateInvite(circleId, webBase),
    onSuccess: () => void refreshAll(),
  });

  if (detailQuery.isLoading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={colors.ink} />
      </View>
    );
  }

  if (detailQuery.error || !detailQuery.data) {
    return (
      <View style={styles.centered}>
        <View style={[ui.card, { padding: 24, alignItems: 'center', gap: 10, maxWidth: 340 }]}>
          <Lock size={22} color={colors.inkSoft} />
          <Text style={styles.title}>Private group access required</Text>
          <Text style={[styles.sub, { textAlign: 'center' }]}>
            {detailQuery.error instanceof Error
              ? detailQuery.error.message
              : 'You must be an approved member to open this group.'}
          </Text>
          <Pressable onPress={() => router.replace('/(tabs)/studio' as never)} style={ui.btnSecondary}>
            <Text style={ui.btnSecondaryText}>Back to Studio</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  const { circle, members, occasions, canCreateOccasion } = detailQuery.data;
  const isAdmin = circle.myRole === 'ADMIN' || circle.createdById === user?.id;
  const isCreator = circle.createdById === user?.id;

  if (circle.myStatus !== 'APPROVED') {
    return (
      <View style={styles.centered}>
        <View style={[ui.card, { overflow: 'hidden', maxWidth: 360, width: '100%' }]}>
          <View style={{ height: 4, backgroundColor: circle.accentColor }} />
          <View style={{ padding: 22, alignItems: 'center', gap: 8 }}>
            <Text style={styles.title}>{circle.name}</Text>
            <Text style={[styles.sub, { textAlign: 'center' }]}>
              Waiting for approval from {circle.creatorName}. Occasions in this group remain private
              until approved.
            </Text>
            <Pressable
              onPress={() => router.replace('/(tabs)/studio' as never)}
              style={[ui.btnSecondary, { marginTop: 8 }]}
            >
              <Text style={ui.btnSecondaryText}>Back</Text>
            </Pressable>
          </View>
        </View>
      </View>
    );
  }

  const pendingRequests = members.filter((m) => m.status === 'PENDING');
  const invitedPending = members.filter((m) => m.status === 'INVITED');
  const approvedMembers = members.filter((m) => m.status === 'APPROVED');

  const handleCopyInvite = async () => {
    if (!circle.inviteUrl) return;
    await Clipboard.setStringAsync(circle.inviteUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  };

  const handleRemoveMember = (memberId: string, label: string, isSelf: boolean) => {
    Alert.alert(
      isSelf ? 'Leave group?' : 'Remove member?',
      isSelf
        ? `Leaving "${circle.name}" removes access to all occasions inside this group.`
        : `Remove ${label} from "${circle.name}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: isSelf ? 'Leave' : 'Remove',
          style: 'destructive',
          onPress: () => {
            void api.circles.removeMember(circle.id, memberId).then(() => {
              if (isSelf) {
                void queryClient.invalidateQueries({ queryKey: ['circles'] });
                router.replace('/(tabs)/studio' as never);
              } else {
                void refreshAll();
              }
            });
          },
        },
      ]
    );
  };

  const handleDeleteGroup = () => {
    Alert.alert(
      'Delete group permanently?',
      `This deletes "${circle.name}" and all occasions and photos inside it.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void api.circles.remove(circle.id).then(() => {
              void queryClient.invalidateQueries({ queryKey: ['circles'] });
              void queryClient.invalidateQueries({ queryKey: ['occasions'] });
              router.replace('/(tabs)/studio' as never);
            });
          },
        },
      ]
    );
  };

  return (
    <ScrollView
      style={ui.screen}
      contentContainerStyle={ui.scrollContent}
      refreshControl={
        <RefreshControl refreshing={detailQuery.isRefetching} onRefresh={() => void refreshAll()} />
      }
    >
      {/* Header Card with prominent + Create Occasion action */}
      <View style={[ui.card, { overflow: 'hidden' }]}>
        <View style={{ height: 4, backgroundColor: circle.accentColor }} />
        <View style={{ padding: 16, gap: 10 }}>
          <View style={styles.badgeRow}>
            <View style={ui.badgeMono}>
              <Lock size={10} color={colors.ink} />
              <Text style={ui.badgeMonoText}>Group-Only Access</Text>
            </View>
            <View style={ui.badgeMono}>
              <Text style={ui.badgeMonoText}>{circle.myRole}</Text>
            </View>
          </View>

          <Text style={styles.title}>{circle.name}</Text>
          {circle.description ? <Text style={styles.sub}>{circle.description}</Text> : null}
          <Text style={[styles.sub, { fontFamily: monoFont, fontSize: 11 }]}>
            {approvedMembers.length} member{approvedMembers.length === 1 ? '' : 's'} ·{' '}
            {occasions.length} occasion{occasions.length === 1 ? '' : 's'} · Host:{' '}
            {circle.creatorName}
          </Text>

          {canCreateOccasion && (
            <Pressable
              onPress={() => router.push(`/occasions/new?circleId=${circle.id}` as never)}
              style={[ui.btnPrimary, { marginTop: 4 }]}
              accessibilityLabel="Create occasion in group"
            >
              <Plus size={15} color="#fff" />
              <Text style={ui.btnPrimaryText}>Create Occasion</Text>
            </Pressable>
          )}
        </View>
      </View>

      {/* Group Occasions Section */}
      <View style={{ gap: 10 }}>
        <View style={styles.sectionHeader}>
          <View style={{ flex: 1 }}>
            <Text style={styles.sectionTitle}>Group Occasions ({occasions.length})</Text>
            <Text style={styles.sub}>
              Every occasion created here stays private inside {circle.name}.
            </Text>
          </View>
          {canCreateOccasion && (
            <Pressable
              onPress={() => router.push(`/occasions/new?circleId=${circle.id}` as never)}
              style={styles.plusIconBtn}
              accessibilityLabel="New occasion in group"
            >
              <Plus size={16} color="#fff" />
            </Pressable>
          )}
        </View>

        {occasions.length === 0 ? (
          <View style={[ui.card, { padding: 24, alignItems: 'center', gap: 10 }]}>
            <Camera size={24} color={colors.subtle} />
            <Text style={[styles.sectionTitle, { textAlign: 'center' }]}>
              No occasions in {circle.name} yet
            </Text>
            <Text style={[styles.sub, { textAlign: 'center' }]}>
              Create the first occasion inside this group to upload photos and search by selfie.
            </Text>
            {canCreateOccasion && (
              <Pressable
                onPress={() => router.push(`/occasions/new?circleId=${circle.id}` as never)}
                style={ui.btnPrimary}
              >
                <Plus size={14} color="#fff" />
                <Text style={ui.btnPrimaryText}>Create group occasion</Text>
              </Pressable>
            )}
          </View>
        ) : (
          occasions.map((occ) => {
            const thumb =
              occ.previewPhotoIds[0] && occ.mediaToken
                ? resolveMediaUrl(
                    `/api/v1/photos/${occ.previewPhotoIds[0]}/serve?type=thumb`,
                    occ.mediaToken
                  )
                : null;
            return (
              <View key={occ.id} style={[ui.card, { overflow: 'hidden' }]}>
                <View style={{ height: 3, backgroundColor: occ.accentColor }} />
                {thumb ? (
                  <Image source={{ uri: thumb }} style={styles.occCover} resizeMode="cover" />
                ) : null}
                <View style={{ padding: 14, gap: 10 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <BrandMark
                      logoUrl={occ.logoUrl}
                      name={occ.brandName || occ.name}
                      accentColor={occ.accentColor}
                      size="md"
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.sectionTitle}>{occ.name}</Text>
                      <Text style={styles.sub}>
                        {formatEventDate(occ.date)} · by {occ.creatorName}
                      </Text>
                      <Text style={[styles.sub, { fontFamily: monoFont, fontSize: 11 }]}>
                        {occ.photoCount} photos · Code {occ.accessCode}
                      </Text>
                    </View>
                  </View>

                  <VenueLocationCard
                    venueName={occ.venueName}
                    venueAddress={occ.venueAddress}
                    venueMapUrl={occ.venueMapUrl}
                    variant="inline"
                  />

                  {occ.rsvp ? <OccasionRsvpCard occasionId={occ.id} rsvp={occ.rsvp} /> : null}

                  <View style={styles.actionRow}>
                    <Pressable
                      onPress={() => router.push(`/groups/${occ.id}` as never)}
                      style={[ui.btnPrimary, { flex: 1 }]}
                    >
                      <Text style={ui.btnPrimaryText}>Photos & Chat</Text>
                      <ArrowRight size={13} color="#fff" />
                    </Pressable>
                    <Pressable
                      onPress={() => router.push(`/gallery/${occ.accessCode}` as never)}
                      style={ui.btnSecondary}
                    >
                      <Text style={ui.btnSecondaryText}>Selfie</Text>
                    </Pressable>
                    {occ.isStudioTeam && (
                      <Pressable
                        onPress={() => router.push(`/occasions/${occ.id}` as never)}
                        style={ui.btnSecondary}
                      >
                        <Text style={ui.btnSecondaryText}>Manage</Text>
                      </Pressable>
                    )}
                  </View>
                </View>
              </View>
            );
          })
        )}
      </View>

      {/* Pending Join Requests (Admin) */}
      {isAdmin && pendingRequests.length > 0 && (
        <View style={[ui.card, { padding: 16, gap: 10, borderLeftWidth: 3, borderLeftColor: colors.accent }]}>
          <View style={styles.badgeRow}>
            <UserCheck size={15} color={colors.accent} />
            <Text style={styles.sectionTitle}>Pending Join Requests ({pendingRequests.length})</Text>
          </View>
          {pendingRequests.map((req) => (
            <View key={req.id} style={styles.memberRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.memberName}>{req.requestedName}</Text>
                <Text style={styles.sub}>
                  {req.userEmail}
                  {req.note ? ` · "${req.note}"` : ''}
                </Text>
              </View>
              <Pressable
                onPress={() => reviewMutation.mutate({ memberId: req.id, action: 'approve' })}
                style={styles.approveBtn}
              >
                <Check size={14} color="#fff" />
              </Pressable>
              <Pressable
                onPress={() => reviewMutation.mutate({ memberId: req.id, action: 'decline' })}
                style={styles.declineBtn}
              >
                <X size={14} color={colors.ink} />
              </Pressable>
            </View>
          ))}
        </View>
      )}

      {/* Admin Invite Link + Direct Email Invite + Settings */}
      {isAdmin && (
        <View style={[ui.card, { padding: 16, gap: 12 }]}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Invite Friends to Group</Text>
            <Pressable
              onPress={() =>
                Alert.alert('Rotate link?', 'Old group invite links will stop working.', [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Rotate', onPress: () => rotateInviteMutation.mutate() },
                ])
              }
              style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
            >
              <RefreshCw size={12} color={colors.inkSoft} />
              <Text style={[styles.sub, { fontSize: 11 }]}>Rotate</Text>
            </Pressable>
          </View>

          {circle.inviteUrl ? (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable onPress={() => void handleCopyInvite()} style={[ui.btnSecondary, { flex: 1 }]}>
                <Copy size={13} color={colors.ink} />
                <Text style={ui.btnSecondaryText}>
                  {copiedLink ? 'Invite copied!' : 'Copy Invite Link'}
                </Text>
              </Pressable>
              <Pressable
                onPress={() =>
                  void Share.share({
                    message: `Join my private group "${circle.name}" on SnapShare: ${circle.inviteUrl}`,
                    url: circle.inviteUrl || undefined,
                  })
                }
                style={ui.btnSecondary}
              >
                <Share2 size={14} color={colors.ink} />
              </Pressable>
            </View>
          ) : null}

          <View style={{ gap: 8, paddingTop: 6, borderTopWidth: 1, borderTopColor: colors.border }}>
            <View style={styles.badgeRow}>
              <MailPlus size={14} color={colors.ink} />
              <Text style={styles.memberName}>Invite by Email</Text>
            </View>
            <TextInput
              value={inviteEmail}
              onChangeText={setInviteEmail}
              placeholder="friend@example.com"
              keyboardType="email-address"
              autoCapitalize="none"
              style={ui.input}
              placeholderTextColor={colors.subtle}
            />
            <TextInput
              value={inviteName}
              onChangeText={setInviteName}
              placeholder="Friend's name (optional)"
              style={ui.input}
              placeholderTextColor={colors.subtle}
            />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {(['MEMBER', 'ADMIN'] as const).map((r) => (
                <Pressable
                  key={r}
                  onPress={() => setInviteRole(r)}
                  style={[styles.roleChip, inviteRole === r && styles.roleChipActive]}
                >
                  <Text style={[styles.roleChipText, inviteRole === r && { color: '#fff' }]}>
                    {r}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Pressable
              onPress={() => inviteMutation.mutate()}
              disabled={!inviteEmail.trim() || inviteMutation.isPending}
              style={[ui.btnPrimary, (!inviteEmail.trim() || inviteMutation.isPending) && { opacity: 0.5 }]}
            >
              <Text style={ui.btnPrimaryText}>
                {inviteMutation.isPending ? 'Sending...' : 'Send Group Invite'}
              </Text>
            </Pressable>
          </View>

          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.memberName}>Members can create occasions</Text>
              <Text style={styles.sub}>Every member occasion stays private to this group.</Text>
            </View>
            <Switch
              value={circle.allowMemberOccasions}
              onValueChange={(next) => toggleMemberCreateMutation.mutate(next)}
              trackColor={{ true: colors.ink }}
            />
          </View>

          {isCreator && (
            <Pressable
              onPress={handleDeleteGroup}
              style={[ui.btnSecondary, { borderColor: colors.dangerBorder }]}
            >
              <Trash2 size={13} color={colors.dangerText} />
              <Text style={[ui.btnSecondaryText, { color: colors.dangerText }]}>Delete Group</Text>
            </Pressable>
          )}
        </View>
      )}

      {/* Approved Members Roster */}
      <View style={[ui.card, { padding: 16, gap: 10 }]}>
        <View style={styles.badgeRow}>
          <Users size={15} color={colors.ink} />
          <Text style={styles.sectionTitle}>Members ({approvedMembers.length})</Text>
        </View>
        {approvedMembers.map((m) => {
          const isSelf = m.userId === user?.id;
          const isCircleCreator = m.userId === circle.createdById;
          const canRemove = !isCircleCreator && (isAdmin || isSelf);
          return (
            <View key={m.id} style={styles.memberRow}>
              <View style={{ flex: 1 }}>
                <View style={styles.badgeRow}>
                  <Text style={styles.memberName}>{m.requestedName || m.userName}</Text>
                  {m.role === 'ADMIN' && (
                    <View style={ui.badgeMono}>
                      <Shield size={9} color={colors.ink} />
                      <Text style={ui.badgeMonoText}>Admin</Text>
                    </View>
                  )}
                </View>
                <Text style={styles.sub}>{m.userEmail || m.invitedEmail}</Text>
              </View>
              {canRemove && (
                <Pressable
                  onPress={() => handleRemoveMember(m.id, m.requestedName || m.userName, isSelf)}
                  style={ui.btnSecondary}
                >
                  <UserMinus size={13} color={colors.ink} />
                  <Text style={ui.btnSecondaryText}>{isSelf ? 'Leave' : 'Remove'}</Text>
                </Pressable>
              )}
            </View>
          );
        })}

        {isAdmin &&
          invitedPending.map((inv) => (
            <View key={inv.id} style={[styles.memberRow, { opacity: 0.75 }]}>
              <View style={{ flex: 1 }}>
                <Text style={styles.memberName}>
                  {inv.requestedName} · Invited ({inv.role})
                </Text>
                <Text style={styles.sub}>{inv.invitedEmail}</Text>
              </View>
              <Pressable
                onPress={() => handleRemoveMember(inv.id, inv.requestedName, false)}
                style={ui.btnSecondary}
              >
                <Text style={ui.btnSecondaryText}>Revoke</Text>
              </Pressable>
            </View>
          ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: colors.canvas },
  title: { fontSize: 22, fontWeight: '700', color: colors.ink },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: colors.ink },
  sub: { fontSize: 12, color: colors.muted },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  plusIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  occCover: { width: '100%', height: 150, backgroundColor: colors.well },
  actionRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  memberName: { fontSize: 13, fontWeight: '600', color: colors.ink },
  approveBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  declineBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roleChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  roleChipActive: { backgroundColor: colors.ink, borderColor: colors.ink },
  roleChipText: { fontSize: 11, fontWeight: '600', color: colors.ink, fontFamily: monoFont },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});
