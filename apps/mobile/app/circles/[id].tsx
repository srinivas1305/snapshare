import type { CircleMemberRole } from '@snapshare/api-client';
import { formatEventDateTime } from '@snapshare/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import {
  Calendar,
  Camera,
  Check,
  Copy,
  ExternalLink,
  Mail,
  MapPin,
  MessageCircle,
  PartyPopper,
  Plus,
  RefreshCw,
  ScanFace,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
} from 'lucide-react-native';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import CircleChatSection from '@/components/CircleChatSection';
import OccasionRsvpCard from '@/components/OccasionRsvpCard';
import { useAuth } from '@/contexts/AuthContext';
import { api, resolveMediaUrl, resolveWebBaseUrl } from '@/lib/api';
import { colors, monoFont, ui } from '@/theme';

type CircleTab = 'chat' | 'occasions' | 'members';

export default function CircleDetailScreen() {
  const { id = '', tab: initialTabParam } = useLocalSearchParams<{ id: string; tab?: string }>();
  const circleId = String(id);
  const router = useRouter();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<CircleTab>(
    initialTabParam === 'occasions' || initialTabParam === 'members' ? initialTabParam : 'chat'
  );
  useEffect(() => {
    if (initialTabParam === 'chat' || initialTabParam === 'occasions' || initialTabParam === 'members') {
      setTab(initialTabParam);
    }
  }, [initialTabParam]);

  const [copiedLink, setCopiedLink] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<CircleMemberRole>('MEMBER');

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
      Alert.alert('Invitation sent', 'Your friend can accept the invitation from their Studio tab.');
      void refreshAll();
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

  const removeMutation = useMutation({
    mutationFn: (memberId: string) => api.circles.removeMember(circleId, memberId),
    onSuccess: () => void refreshAll(),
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

  const deleteCircleMutation = useMutation({
    mutationFn: () => api.circles.remove(circleId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['circles'] });
      router.replace('/(tabs)/studio' as never);
    },
    onError: (err) => {
      Alert.alert('Delete failed', err instanceof Error ? err.message : 'Unable to delete group');
    },
  });

  const copyInviteUrl = async (url?: string | null) => {
    if (!url) return;
    await Clipboard.setStringAsync(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  };

  if (detailQuery.isLoading) {
    return (
      <View style={styles.centered}>
        <Stack.Screen options={{ title: 'Group' }} />
        <ActivityIndicator size="large" color={colors.ink} />
      </View>
    );
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <View style={styles.centered}>
        <Stack.Screen options={{ title: 'Group Unavailable' }} />
        <Text style={styles.title}>Group unavailable</Text>
        <Text style={[styles.sub, { textAlign: 'center', marginTop: 4 }]}>
          You need an approved group membership to open this space.
        </Text>
        <Pressable onPress={() => router.back()} style={[ui.btnSecondary, { marginTop: 14 }]}>
          <Text style={ui.btnSecondaryText}>Go Back</Text>
        </Pressable>
      </View>
    );
  }

  const { circle, members, occasions, canCreateOccasion } = detailQuery.data;
  const isAdmin = circle.myRole === 'ADMIN';
  const pendingMembers = members.filter((m) => m.status === 'PENDING');
  const activeMembers = members.filter((m) => m.status === 'APPROVED');

  return (
    <KeyboardAvoidingView
      style={ui.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <Stack.Screen options={{ title: circle.name }} />
      <ScrollView
        contentContainerStyle={ui.scrollContent}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={detailQuery.isRefetching}
            onRefresh={() => {
              void detailQuery.refetch();
              void queryClient.invalidateQueries({ queryKey: ['circle-chat', circleId] });
            }}
          />
        }
      >
        {/* Group Header */}
        <View style={[ui.card, { overflow: 'hidden' }]}>
          <View style={{ height: 5, backgroundColor: circle.accentColor || colors.ink }} />
          <View style={{ padding: 16, gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
              <View style={ui.badgeMono}>
                <ShieldCheck size={12} color={colors.emeraldText} />
                <Text style={ui.badgeMonoText}>
                  Private Group · {circle.myRole}
                </Text>
              </View>
              <Text style={styles.monoMeta}>
                {circle.memberCount} members · {occasions.length} occasions
              </Text>
            </View>

            <Text style={styles.heroTitle}>{circle.name}</Text>
            <Text style={styles.sub}>
              {circle.description
                ? `${circle.description} — One shared group chat, interactive party invites, and private galleries.`
                : 'One shared chat for everything — plan events, RSVP to party invites in chat, and keep every photo inside this group.'}
            </Text>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2 }}>
              {canCreateOccasion && (
                <Pressable
                  onPress={() => router.push(`/occasions/new?circleId=${circle.id}` as never)}
                  style={[ui.btnPrimary, { flex: 1, paddingVertical: 10 }]}
                  accessibilityLabel="Create occasion in group"
                >
                  <Plus size={15} color="#fff" />
                  <Text style={ui.btnPrimaryText}>Create Occasion</Text>
                </Pressable>
              )}
              <Pressable
                onPress={() => setTab('members')}
                style={[ui.btnSecondary, { paddingVertical: 10 }]}
              >
                <UserPlus size={14} color={colors.ink} />
                <Text style={ui.btnSecondaryText}>Invite</Text>
              </Pressable>
            </View>
          </View>
          <View style={styles.obsidianStrip}>
            <Sparkles size={13} color="#FF9B71" />
            <Text style={styles.obsidianStripTxt} numberOfLines={1}>
              {circle.memberCount} Members · {occasions.length} Occasions · One Shared Group Chat
            </Text>
          </View>
        </View>

        {/* Admin quick review banner when join requests are waiting */}
        {isAdmin && pendingMembers.length > 0 && (
          <View style={styles.pendingBanner}>
            <Text style={styles.pendingTitle}>
              Pending Join Requests ({pendingMembers.length})
            </Text>
            <Text style={styles.pendingSub}>
              Approve friends so they can enter the chat and view group occasions.
            </Text>
            {pendingMembers.map((req) => (
              <View key={req.id} style={styles.pendingItem}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.memberName}>
                    {req.requestedName || req.userName || req.invitedEmail}
                  </Text>
                  <Text style={styles.sub}>{req.userEmail || req.invitedEmail}</Text>
                  {req.note ? <Text style={styles.noteText}>&ldquo;{req.note}&rdquo;</Text> : null}
                </View>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <Pressable
                    disabled={reviewMutation.isPending}
                    onPress={() => reviewMutation.mutate({ memberId: req.id, action: 'approve' })}
                    style={[ui.btnPrimary, { paddingVertical: 7, paddingHorizontal: 10 }]}
                  >
                    <UserCheck size={14} color="#fff" />
                  </Pressable>
                  <Pressable
                    disabled={reviewMutation.isPending}
                    onPress={() => reviewMutation.mutate({ memberId: req.id, action: 'decline' })}
                    style={[ui.btnSecondary, { paddingVertical: 7, paddingHorizontal: 10 }]}
                  >
                    <UserX size={14} color={colors.ink} />
                  </Pressable>
                </View>
              </View>
            ))}
          </View>
        )}

        {/* 3 Clear Tabs */}
        <View style={styles.tabBar}>
          <Pressable
            onPress={() => setTab('chat')}
            style={[styles.tabBtn, tab === 'chat' && styles.tabBtnActive]}
          >
            <MessageCircle size={14} color={tab === 'chat' ? '#fff' : colors.inkSoft} />
            <Text style={[styles.tabText, tab === 'chat' && styles.tabTextActive]}>Chat</Text>
          </Pressable>
          <Pressable
            onPress={() => setTab('occasions')}
            style={[styles.tabBtn, tab === 'occasions' && styles.tabBtnActive]}
          >
            <PartyPopper size={14} color={tab === 'occasions' ? '#fff' : colors.inkSoft} />
            <Text style={[styles.tabText, tab === 'occasions' && styles.tabTextActive]}>
              Occasions ({occasions.length})
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setTab('members')}
            style={[styles.tabBtn, tab === 'members' && styles.tabBtnActive]}
          >
            <Users size={14} color={tab === 'members' ? '#fff' : colors.inkSoft} />
            <Text style={[styles.tabText, tab === 'members' && styles.tabTextActive]}>
              People ({circle.memberCount})
            </Text>
          </Pressable>
        </View>

        {/* CHAT TAB (Unified Group Chat + Interactive Occasion Invite Cards) */}
        {tab === 'chat' && (
          <View style={{ gap: 12 }}>
            <CircleChatSection circleId={circle.id} accentColor={circle.accentColor} />
            {occasions.length === 0 && canCreateOccasion && (
              <View style={[ui.well, { padding: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardHeading}>Plan your first occasion</Text>
                  <Text style={styles.sub}>
                    Hit + Create Occasion to drop a party invite card with RSVP buttons right into this chat.
                  </Text>
                </View>
                <Pressable
                  onPress={() => router.push(`/occasions/new?circleId=${circle.id}` as never)}
                  style={[ui.btnPrimary, { paddingVertical: 8, paddingHorizontal: 12 }]}
                >
                  <Plus size={14} color="#fff" />
                </Pressable>
              </View>
            )}
          </View>
        )}

        {/* OCCASIONS TAB */}
        {tab === 'occasions' && (
          <View style={{ gap: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <Text style={ui.kicker}>Group Occasions & Galleries</Text>
                <Text style={styles.sub}>Only members of {circle.name} can view or scan photos here.</Text>
              </View>
              {canCreateOccasion && (
                <Pressable
                  onPress={() => router.push(`/occasions/new?circleId=${circle.id}` as never)}
                  style={[ui.btnPrimary, { paddingVertical: 8, paddingHorizontal: 12 }]}
                >
                  <Plus size={14} color="#fff" />
                  <Text style={ui.btnPrimaryText}>New</Text>
                </Pressable>
              )}
            </View>

            {occasions.length === 0 ? (
              <View style={[ui.card, { padding: 26, alignItems: 'center', gap: 8 }]}>
                <PartyPopper size={26} color={colors.subtle} />
                <Text style={styles.cardHeading}>No occasions created yet</Text>
                <Text style={[styles.sub, { textAlign: 'center' }]}>
                  Creating an occasion automatically posts a festive party invite into Group Chat.
                </Text>
              </View>
            ) : (
              occasions.map((occ) => {
                const canManageOcc =
                  occ.userId === user?.id || occ.role === 'OWNER' || occ.isStudioTeam;
                const firstThumb =
                  occ.previewPhotoIds[0] && occ.mediaToken
                    ? resolveMediaUrl(`/api/v1/photos/${occ.previewPhotoIds[0]}/serve?type=thumb`, occ.mediaToken)
                    : null;

                return (
                  <View key={occ.id} style={[ui.card, { overflow: 'hidden' }]}>
                    <View style={{ height: 4, backgroundColor: occ.accentColor || circle.accentColor }} />
                    {firstThumb ? (
                      <Image
                        source={{ uri: firstThumb }}
                        style={{ width: '100%', height: 150, backgroundColor: colors.well }}
                        resizeMode="cover"
                      />
                    ) : null}
                    <View style={{ padding: 14, gap: 10 }}>
                      <View style={{ gap: 4 }}>
                        <Text style={styles.occTitle}>{occ.name}</Text>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                            <Calendar size={12} color={colors.muted} />
                            <Text style={styles.sub}>{formatEventDateTime(occ.date)}</Text>
                          </View>
                          {occ.venueName ? (
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                              <MapPin size={12} color={colors.muted} />
                              <Text style={styles.sub}>{occ.venueName}</Text>
                            </View>
                          ) : null}
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                            <Camera size={12} color={colors.muted} />
                            <Text style={styles.sub}>
                              {occ.photoCount} {occ.photoCount === 1 ? 'photo' : 'photos'}
                            </Text>
                          </View>
                        </View>
                      </View>

                      {occ.rsvp ? <OccasionRsvpCard occasionId={occ.id} rsvp={occ.rsvp} /> : null}

                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                        <Pressable
                          onPress={() => router.push(`/groups/${occ.id}` as never)}
                          style={[ui.btnPrimary, { flex: 1, paddingVertical: 9 }]}
                        >
                          <ExternalLink size={13} color="#fff" />
                          <Text style={ui.btnPrimaryText}>Open Photos</Text>
                        </Pressable>
                        <Pressable
                          onPress={() => router.push(`/gallery/${occ.accessCode}` as never)}
                          style={[ui.btnSecondary, { paddingVertical: 9 }]}
                        >
                          <ScanFace size={13} color={colors.ink} />
                          <Text style={ui.btnSecondaryText}>My Photos</Text>
                        </Pressable>
                        {canManageOcc && (
                          <Pressable
                            onPress={() => router.push(`/occasions/${occ.id}` as never)}
                            style={[ui.btnSecondary, { paddingVertical: 9 }]}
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
        )}

        {/* PEOPLE & INVITES TAB */}
        {tab === 'members' && (
          <View style={{ gap: 14 }}>
            {circle.inviteUrl ? (
              <View style={[ui.card, { padding: 14, gap: 10 }]}>
                <Text style={ui.kicker}>Shareable Group Invite Link</Text>
                <Text style={styles.sub}>
                  Share this link with friends so they can ask to join {circle.name}.
                </Text>
                <View style={[ui.well, { padding: 10 }]}>
                  <Text style={styles.monoMeta} numberOfLines={2}>
                    {circle.inviteUrl}
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Pressable
                    onPress={() => void copyInviteUrl(circle.inviteUrl)}
                    style={[ui.btnPrimary, { flex: 1, paddingVertical: 9 }]}
                  >
                    {copiedLink ? <Check size={14} color="#fff" /> : <Copy size={14} color="#fff" />}
                    <Text style={ui.btnPrimaryText}>{copiedLink ? 'Copied!' : 'Copy Invite Link'}</Text>
                  </Pressable>
                  {isAdmin && (
                    <Pressable
                      disabled={rotateInviteMutation.isPending}
                      onPress={() => rotateInviteMutation.mutate()}
                      style={[ui.btnSecondary, { paddingVertical: 9 }]}
                    >
                      <RefreshCw size={14} color={colors.ink} />
                    </Pressable>
                  )}
                </View>
              </View>
            ) : null}

            {isAdmin && (
              <View style={[ui.card, { padding: 14, gap: 10 }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Mail size={14} color={colors.inkSoft} />
                  <Text style={ui.kicker}>Invite by Email</Text>
                </View>
                <TextInput
                  value={inviteEmail}
                  onChangeText={setInviteEmail}
                  placeholder="friend@example.com"
                  placeholderTextColor={colors.subtle}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  style={ui.input}
                />
                <TextInput
                  value={inviteName}
                  onChangeText={setInviteName}
                  placeholder="Name (optional)"
                  placeholderTextColor={colors.subtle}
                  style={ui.input}
                />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {(['MEMBER', 'ADMIN'] as const).map((r) => (
                    <Pressable
                      key={r}
                      onPress={() => setInviteRole(r)}
                      style={[
                        styles.roleChip,
                        inviteRole === r && { backgroundColor: colors.ink, borderColor: colors.ink },
                      ]}
                    >
                      <Text
                        style={[
                          styles.roleChipText,
                          inviteRole === r && { color: '#fff' },
                        ]}
                      >
                        {r === 'ADMIN' ? 'Admin' : 'Member'}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <Pressable
                  disabled={inviteMutation.isPending || !inviteEmail.trim()}
                  onPress={() => inviteMutation.mutate()}
                  style={[ui.btnPrimary, (!inviteEmail.trim() || inviteMutation.isPending) && { opacity: 0.45 }]}
                >
                  <Text style={ui.btnPrimaryText}>
                    {inviteMutation.isPending ? 'Sending...' : 'Send Email Invite'}
                  </Text>
                </Pressable>
              </View>
            )}

            {isAdmin && (
              <View style={[ui.card, { padding: 14, gap: 12 }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Settings size={14} color={colors.inkSoft} />
                  <Text style={ui.kicker}>Group Settings</Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.memberName}>Allow members to create occasions</Text>
                    <Text style={styles.sub}>
                      When on, any approved friend here can post new occasions & party invites.
                    </Text>
                  </View>
                  <Switch
                    value={circle.allowMemberOccasions}
                    disabled={toggleMemberCreateMutation.isPending}
                    onValueChange={(val) => toggleMemberCreateMutation.mutate(val)}
                  />
                </View>
                <Pressable
                  disabled={deleteCircleMutation.isPending}
                  onPress={() =>
                    Alert.alert('Delete group?', `Remove "${circle.name}" and its chat history?`, [
                      { text: 'Cancel', style: 'cancel' },
                      {
                        text: 'Delete',
                        style: 'destructive',
                        onPress: () => deleteCircleMutation.mutate(),
                      },
                    ])
                  }
                  style={ui.btnDanger}
                >
                  <Trash2 size={14} color={colors.dangerText} />
                  <Text style={ui.btnDangerText}>
                    {deleteCircleMutation.isPending ? 'Deleting...' : 'Delete Group'}
                  </Text>
                </Pressable>
              </View>
            )}

            <View style={[ui.card, { padding: 14, gap: 10 }]}>
              <Text style={ui.kicker}>Approved Members ({activeMembers.length})</Text>
              {activeMembers.map((member) => {
                const isSelf = member.userId === user?.id;
                const displayName = member.userName || member.requestedName || member.invitedEmail;
                return (
                  <View key={member.id} style={styles.memberRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.memberName}>
                        {displayName}
                        {isSelf ? ' (You)' : ''}
                      </Text>
                      <Text style={styles.sub}>
                        {member.userEmail || member.invitedEmail} · {member.role}
                      </Text>
                    </View>
                    {isAdmin && !isSelf && (
                      <Pressable
                        onPress={() => removeMutation.mutate(member.id)}
                        style={{ padding: 6 }}
                        accessibilityLabel={`Remove ${displayName}`}
                      >
                        <Trash2 size={15} color={colors.dangerText} />
                      </Pressable>
                    )}
                  </View>
                );
              })}
            </View>
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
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
  obsidianStripTxt: {
    color: '#e5e5e5',
    fontSize: 11,
    fontFamily: monoFont,
    flex: 1,
  },
  centered: {
    flex: 1,
    backgroundColor: colors.canvas,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.ink,
  },
  heroTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.ink,
    letterSpacing: -0.4,
  },
  occTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.ink,
  },
  cardHeading: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
  },
  sub: {
    fontSize: 12,
    color: colors.muted,
    lineHeight: 17,
  },
  monoMeta: {
    fontSize: 11,
    fontFamily: monoFont,
    color: colors.muted,
  },
  pendingBanner: {
    backgroundColor: colors.amberBg,
    borderWidth: 1,
    borderColor: colors.amberBorder,
    borderRadius: 14,
    padding: 14,
    gap: 8,
  },
  pendingTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.amberText,
  },
  pendingSub: {
    fontSize: 11,
    color: colors.amberText,
  },
  pendingItem: {
    backgroundColor: colors.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.amberBorder,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  noteText: {
    fontSize: 11,
    fontStyle: 'italic',
    color: colors.inkSoft,
    marginTop: 2,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: colors.well,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 4,
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    borderRadius: 8,
  },
  tabBtnActive: {
    backgroundColor: colors.ink,
  },
  tabText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSoft,
  },
  tabTextActive: {
    color: '#fff',
  },
  roleChip: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
    backgroundColor: colors.surface,
  },
  roleChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSoft,
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  memberName: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.ink,
  },
});
