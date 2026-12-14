import { formatEventDate, formatExpiryCountdown } from '@snapshare/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import {
  ArrowRight,
  Check,
  Copy,
  Image as ImageIcon,
  Lock,
  MessageCircle,
  Plus,
  Sparkles,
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
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import BrandHeader from '@/components/BrandHeader';
import BrandMark from '@/components/BrandMark';
import VenueLocationCard from '@/components/VenueLocationCard';
import { useAuth } from '@/contexts/AuthContext';
import { api, resolveMediaUrl, resolveWebBaseUrl } from '@/lib/api';
import { colors, monoFont, ui } from '@/theme';

export default function StudioScreen() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const occasionsQuery = useQuery({
    queryKey: ['occasions'],
    queryFn: () => api.occasions.list(),
    enabled: Boolean(user),
  });

  const invitesQuery = useQuery({
    queryKey: ['collaborations'],
    queryFn: () => api.collaborations.list(),
    enabled: Boolean(user),
  });

  const myGroupsQuery = useQuery({
    queryKey: ['my-groups'],
    queryFn: () => api.groups.listMine(),
    enabled: Boolean(user),
  });

  const circlesQuery = useQuery({
    queryKey: ['circles'],
    queryFn: () => api.circles.list(),
    enabled: Boolean(user),
  });

  const respondMutation = useMutation({
    mutationFn: ({ collabId, action }: { collabId: string; action: 'accept' | 'decline' }) =>
      api.collaborations.respond(collabId, action),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['collaborations'] });
      void queryClient.invalidateQueries({ queryKey: ['occasions'] });
    },
  });

  const copyCode = async (id: string, value: string) => {
    await Clipboard.setStringAsync(value);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  if (authLoading) {
    return (
      <SafeAreaView style={ui.screen} edges={['top']}>
        <BrandHeader />
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.ink} />
        </View>
      </SafeAreaView>
    );
  }

  if (!user) {
    return (
      <SafeAreaView style={ui.screen} edges={['top']}>
        <BrandHeader />
        <View style={styles.centered}>
          <View style={[ui.card, styles.authPrompt]}>
            <Lock size={28} color={colors.accent} />
            <Text style={styles.promptTitle}>Sign in to access Studio & Groups</Text>
            <Text style={styles.promptDesc}>
              Create event occasions, upload full-resolution albums from your camera roll, or open occasion groups you joined.
            </Text>
            <View style={{ flexDirection: 'row', gap: 10, width: '100%' }}>
              <Pressable onPress={() => router.push('/login')} style={[ui.btnPrimary, { flex: 1 }]}>
                <Text style={ui.btnPrimaryText}>Sign in</Text>
              </Pressable>
              <Pressable onPress={() => router.push('/register')} style={[ui.btnSecondary, { flex: 1 }]}>
                <Text style={ui.btnSecondaryText}>Create account</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  const occasions = occasionsQuery.data ?? [];
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [allowMemberOccasions, setAllowMemberOccasions] = useState(true);

  const createGroupMutation = useMutation({
    mutationFn: () =>
      api.circles.create(
        {
          name: groupName.trim(),
          description: groupDesc.trim() || null,
          allowMemberOccasions,
        },
        resolveWebBaseUrl()
      ),
    onSuccess: (created) => {
      setGroupName('');
      setGroupDesc('');
      setNewGroupOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['circles'] });
      router.push(`/circles/${created.circle.id}` as never);
    },
    onError: (err) => {
      Alert.alert('Create failed', err instanceof Error ? err.message : 'Unable to create group');
    },
  });

  const respondCircleMutation = useMutation({
    mutationFn: ({ membershipId, action }: { membershipId: string; action: 'accept' | 'decline' }) =>
      api.circles.respondInvitation(membershipId, action, undefined, resolveWebBaseUrl()),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['circles'] }),
  });

  const [decliningOccId, setDecliningOccId] = useState<string | null>(null);
  const [declineOccNote, setDeclineOccNote] = useState('');

  const respondOccasionMutation = useMutation({
    mutationFn: ({
      occasionId,
      status,
      note,
    }: {
      occasionId: string;
      status: 'ACCEPTED' | 'DECLINED';
      note?: string | null;
    }) => api.occasions.respondRsvp(occasionId, status, note),
    onSuccess: () => {
      setDecliningOccId(null);
      setDeclineOccNote('');
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ['circles'] }),
        queryClient.invalidateQueries({ queryKey: ['circle-detail'] }),
        queryClient.invalidateQueries({ queryKey: ['occasion-rsvps'] }),
      ]);
    },
    onError: (err) => {
      Alert.alert('RSVP failed', err instanceof Error ? err.message : 'Unable to respond');
    },
  });

  const myCircles = circlesQuery.data?.circles ?? [];
  const circleInvites = circlesQuery.data?.invitations ?? [];
  const occasionInvites = circlesQuery.data?.occasionInvitations ?? [];
  const pendingInvites = (invitesQuery.data ?? []).filter((inv) => inv.status === 'PENDING');
  const myGroups = myGroupsQuery.data ?? [];
  const refreshing =
    occasionsQuery.isRefetching || invitesQuery.isRefetching || myGroupsQuery.isRefetching;

  const onRefresh = () => {
    void occasionsQuery.refetch();
    void invitesQuery.refetch();
    void myGroupsQuery.refetch();
  };

  return (
    <SafeAreaView style={ui.screen} edges={['top']}>
      <BrandHeader />
      <ScrollView
        contentContainerStyle={ui.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <View style={[ui.card, styles.heroCard]}>
          <View style={styles.headerRow}>
            <View style={{ flex: 1 }}>
              <Text style={ui.kicker}>Photographer Studio</Text>
              <Text style={styles.pageTitle}>Your Occasions</Text>
            </View>
            <Pressable onPress={() => router.push('/occasions/new')} style={ui.btnPrimary}>
              <Plus size={15} color="#ffffff" />
              <Text style={ui.btnPrimaryText}>New Occasion</Text>
            </Pressable>
          </View>
          <View style={styles.obsidianStrip}>
            <Sparkles size={13} color="#FF9B71" />
            <Text style={styles.obsidianText} numberOfLines={1}>
              {(occasionsQuery.data ?? []).length} Occasions · {myCircles.length} Private Groups ·{' '}
              {myGroups.length} Group Galleries
            </Text>
          </View>
        </View>

        {circleInvites.length > 0 && (
          <View style={[ui.card, { padding: 14, gap: 10, borderLeftWidth: 3, borderLeftColor: colors.accent }]}>
            <Text style={ui.kicker}>Group Invitations ({circleInvites.length})</Text>
            {circleInvites.map((inv) => (
              <View
                key={inv.membershipId}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  paddingTop: 8,
                  borderTopWidth: 1,
                  borderTopColor: colors.border,
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14, fontWeight: '600', color: colors.ink }}>
                    {inv.circleName}
                  </Text>
                  <Text style={{ fontSize: 12, color: colors.muted }}>
                    Invited by {inv.invitedByName} · {inv.memberCount} members
                  </Text>
                </View>
                <Pressable
                  onPress={() =>
                    respondCircleMutation.mutate({ membershipId: inv.membershipId, action: 'accept' })
                  }
                  style={ui.btnPrimary}
                >
                  <Check size={14} color="#fff" />
                </Pressable>
                <Pressable
                  onPress={() =>
                    respondCircleMutation.mutate({ membershipId: inv.membershipId, action: 'decline' })
                  }
                  style={ui.btnSecondary}
                >
                  <X size={14} color={colors.ink} />
                </Pressable>
              </View>
            ))}
          </View>
        )}

        {occasionInvites.length > 0 && (
          <View style={[ui.card, { padding: 14, gap: 10, borderLeftWidth: 3, borderLeftColor: colors.accent }]}>
            <Text style={ui.kicker}>Occasion Invites ({occasionInvites.length})</Text>
            {occasionInvites.map((inv) => {
              const isDecliningThis = decliningOccId === inv.occasionId;
              const attendeeNames = inv.attendees.slice(0, 3).map((a) => a.name);
              const extraCount = Math.max(0, inv.attendees.length - attendeeNames.length);
              return (
                <View
                  key={inv.occasionId}
                  style={{
                    gap: 8,
                    paddingTop: 8,
                    borderTopWidth: 1,
                    borderTopColor: colors.border,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Pressable
                      onPress={() => router.push(`/circles/${inv.circleId}` as never)}
                      style={{ flex: 1, gap: 2 }}
                    >
                      <Text style={{ fontSize: 14, fontWeight: '700', color: colors.ink }}>
                        {inv.occasionName}
                      </Text>
                      <Text style={{ fontSize: 12, color: colors.muted }}>
                        {inv.circleName} · Host: {inv.hostName}
                        {inv.venueName ? ` · ${inv.venueName}` : ''}
                      </Text>
                      {inv.acceptedCount > 0 && (
                        <Text style={{ fontSize: 11, color: colors.inkSoft }}>
                          Going ({inv.acceptedCount}): {attendeeNames.join(', ')}
                          {extraCount > 0 ? ` +${extraCount}` : ''}
                        </Text>
                      )}
                    </Pressable>
                    <Pressable
                      onPress={() =>
                        respondOccasionMutation.mutate({
                          occasionId: inv.occasionId,
                          status: 'ACCEPTED',
                        })
                      }
                      disabled={respondOccasionMutation.isPending}
                      style={ui.btnPrimary}
                    >
                      <Check size={14} color="#fff" />
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        if (isDecliningThis) {
                          setDecliningOccId(null);
                        } else {
                          setDecliningOccId(inv.occasionId);
                          setDeclineOccNote('');
                        }
                      }}
                      disabled={respondOccasionMutation.isPending}
                      style={ui.btnSecondary}
                    >
                      <X size={14} color={colors.ink} />
                    </Pressable>
                  </View>

                  {isDecliningThis && (
                    <View style={{ gap: 8 }}>
                      <TextInput
                        value={declineOccNote}
                        onChangeText={setDeclineOccNote}
                        placeholder="Optional note (e.g. Out of town this weekend)"
                        style={ui.input}
                        placeholderTextColor={colors.subtle}
                      />
                      <Pressable
                        onPress={() =>
                          respondOccasionMutation.mutate({
                            occasionId: inv.occasionId,
                            status: 'DECLINED',
                            note: declineOccNote.trim() || null,
                          })
                        }
                        disabled={respondOccasionMutation.isPending}
                        style={ui.btnPrimary}
                      >
                        <Text style={ui.btnPrimaryText}>Confirm Decline</Text>
                      </Pressable>
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        )}

        {/* Persistent Groups */}
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Users size={15} color={colors.ink} />
              <Text style={{ fontSize: 16, fontWeight: '700', color: colors.ink }}>
                Your Groups ({myCircles.length})
              </Text>
            </View>
            <Pressable onPress={() => setNewGroupOpen((v) => !v)} style={ui.btnSecondary}>
              <Plus size={13} color={colors.ink} />
              <Text style={ui.btnSecondaryText}>{newGroupOpen ? 'Close' : 'New Group'}</Text>
            </Pressable>
          </View>

          {newGroupOpen && (
            <View style={[ui.card, { padding: 14, gap: 10 }]}>
              <TextInput
                value={groupName}
                onChangeText={setGroupName}
                placeholder="Group name (e.g. College Reunion Crew)"
                style={ui.input}
                placeholderTextColor={colors.subtle}
              />
              <TextInput
                value={groupDesc}
                onChangeText={setGroupDesc}
                placeholder="Description (optional)"
                style={ui.input}
                placeholderTextColor={colors.subtle}
              />
              <Pressable
                onPress={() => setAllowMemberOccasions((v) => !v)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
              >
                <View
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: 4,
                    borderWidth: 1,
                    borderColor: colors.ink,
                    backgroundColor: allowMemberOccasions ? colors.ink : colors.surface,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {allowMemberOccasions && <Check size={12} color="#fff" />}
                </View>
                <Text style={{ fontSize: 12, color: colors.inkSoft, flex: 1 }}>
                  Allow members to create restricted occasions in this group
                </Text>
              </Pressable>
              <Pressable
                onPress={() => createGroupMutation.mutate()}
                disabled={!groupName.trim() || createGroupMutation.isPending}
                style={[
                  ui.btnPrimary,
                  (!groupName.trim() || createGroupMutation.isPending) && { opacity: 0.5 },
                ]}
              >
                <Text style={ui.btnPrimaryText}>
                  {createGroupMutation.isPending ? 'Creating...' : 'Create Group'}
                </Text>
              </Pressable>
            </View>
          )}

          {myCircles.length === 0 && !newGroupOpen && (
            <View style={[ui.card, { padding: 14, gap: 8, backgroundColor: colors.stone50 }]}>
              <Text style={ui.kicker}>How Private Groups Work</Text>
              <Text style={{ fontSize: 12, color: colors.inkSoft, lineHeight: 17 }}>
                1. Form a group — one shared chat for everyone in your crew.{'\n'}
                2. Create an occasion — drops an interactive party invite with RSVP buttons right in chat.{'\n'}
                3. Collect & scan photos — strictly locked to approved group members.
              </Text>
            </View>
          )}

          {myCircles.map((circle) => (
            <View key={circle.id} style={[ui.card, { overflow: 'hidden' }]}>
              <View style={{ height: 3, backgroundColor: circle.accentColor }} />
              <View style={{ padding: 14, gap: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <Pressable
                    onPress={() => router.push(`/circles/${circle.id}` as never)}
                    style={{ flex: 1, gap: 2 }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Lock size={12} color={colors.inkSoft} />
                      <Text style={{ fontSize: 15, fontWeight: '700', color: colors.ink }} numberOfLines={1}>
                        {circle.name}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 12, color: colors.muted }}>
                      {circle.memberCount} members · {circle.occasionCount} occasions
                      {typeof circle.messageCount === 'number'
                        ? ` · ${circle.messageCount} msgs`
                        : ''}{' '}
                      · {circle.myStatus === 'PENDING' ? 'Pending approval' : circle.myRole}
                    </Text>
                  </Pressable>
                  {circle.canCreateOccasion && (
                    <Pressable
                      onPress={() => router.push(`/occasions/new?circleId=${circle.id}` as never)}
                      style={ui.btnPrimary}
                      accessibilityLabel={`Create occasion inside ${circle.name}`}
                    >
                      <Plus size={13} color="#fff" />
                      <Text style={ui.btnPrimaryText}>Occasion</Text>
                    </Pressable>
                  )}
                </View>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingTop: 8,
                    borderTopWidth: 1,
                    borderTopColor: colors.border,
                    gap: 12,
                  }}
                >
                  <Pressable
                    onPress={() => router.push(`/circles/${circle.id}` as never)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '600', color: colors.ink }}>
                      Open Group
                    </Text>
                    <ArrowRight size={14} color={colors.ink} />
                  </Pressable>
                  <Pressable
                    onPress={() => router.push(`/circles/${circle.id}?tab=chat` as never)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}
                  >
                    <MessageCircle size={13} color={colors.accent} />
                    <Text style={{ fontSize: 12, fontWeight: '600', color: colors.accent }}>
                      Chat
                    </Text>
                  </Pressable>
                </View>
              </View>
            </View>
          ))}
        </View>

        {pendingInvites.length > 0 && (
          <View style={styles.section}>
            <Text style={ui.kicker}>Team Invitations ({pendingInvites.length})</Text>
            {pendingInvites.map((inv) => (
              <View key={inv.id} style={[ui.card, styles.inviteCard]}>
                <Text style={styles.inviteTitle}>{inv.occasionName}</Text>
                <Text style={styles.inviteSub}>
                  Invited by {inv.ownerName} · {inv.role}
                </Text>
                <View style={{ flexDirection: 'row', gap: 8, paddingTop: 4 }}>
                  <Pressable
                    onPress={() => respondMutation.mutate({ collabId: inv.id, action: 'accept' })}
                    style={[ui.btnPrimary, { flex: 1, paddingVertical: 8 }]}
                  >
                    <Check size={14} color="#fff" />
                    <Text style={ui.btnPrimaryText}>Accept</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => respondMutation.mutate({ collabId: inv.id, action: 'decline' })}
                    style={[ui.btnSecondary, { flex: 1, paddingVertical: 8 }]}
                  >
                    <X size={14} color={colors.ink} />
                    <Text style={ui.btnSecondaryText}>Decline</Text>
                  </Pressable>
                </View>
              </View>
            ))}
          </View>
        )}

        <View style={styles.section}>
          {occasionsQuery.isLoading ? (
            <ActivityIndicator size="small" color={colors.ink} />
          ) : occasions.length === 0 ? (
            <View style={[ui.card, styles.emptyCard]}>
              <ImageIcon size={28} color={colors.subtle} />
              <Text style={styles.emptyTitle}>No occasions yet</Text>
              <Text style={styles.emptySub}>
                Create your first event to upload photos, generate a venue QR code, and invite guests.
              </Text>
              <Pressable onPress={() => router.push('/occasions/new')} style={ui.btnPrimary}>
                <Plus size={15} color="#ffffff" />
                <Text style={ui.btnPrimaryText}>Create first occasion</Text>
              </Pressable>
            </View>
          ) : (
            occasions.map((occ) => {
              const countdown = formatExpiryCountdown(occ.expiresAt, occ.isExpired);
              const thumbs = occ.previewThumbnailUrls ?? [];
              return (
                <Pressable
                  key={occ.id}
                  onPress={() => router.push(`/occasions/${occ.id}`)}
                  style={[ui.card, styles.occCard]}
                >
                  <View style={[styles.accentStrip, { backgroundColor: occ.accentColor }]} />
                  {thumbs.length > 0 ? (
                    <View style={styles.collage}>
                      {thumbs.slice(0, 3).map((t, i) => (
                        <Image
                          key={i}
                          source={{ uri: resolveMediaUrl(t, occ.mediaToken) }}
                          style={styles.collageImg}
                          resizeMode="cover"
                        />
                      ))}
                    </View>
                  ) : (
                    <View style={styles.emptyCollage}>
                      <ImageIcon size={20} color={colors.subtle} />
                      <Text style={styles.emptyCollageText}>No photos uploaded yet</Text>
                    </View>
                  )}

                  <View style={styles.occBody}>
                    <View style={styles.occTopRow}>
                      <BrandMark logoUrl={occ.logoUrl} name={occ.brandName || occ.name} accentColor={occ.accentColor} size="sm" />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.occName} numberOfLines={1}>
                          {occ.name}
                        </Text>
                        <Text style={styles.occMeta}>
                          {formatEventDate(occ.date)} · {occ.role}
                        </Text>
                      </View>
                      {countdown && (
                        <View
                          style={[
                            styles.statusPill,
                            occ.isExpired ? styles.pillExpired : styles.pillActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.statusPillText,
                              occ.isExpired ? { color: colors.dangerText } : { color: colors.emeraldText },
                            ]}
                          >
                            {countdown}
                          </Text>
                        </View>
                      )}
                    </View>

                    <VenueLocationCard
                      venueName={occ.venueName}
                      venueAddress={occ.venueAddress}
                      venueLat={occ.venueLat}
                      venueLng={occ.venueLng}
                      venuePlaceId={occ.venuePlaceId}
                      venueMapUrl={occ.venueMapUrl}
                      variant="inline"
                    />

                    <View style={styles.occFooter}>
                      <View style={styles.badgeRow}>
                        <View style={ui.badgeMono}>
                          <Text style={ui.badgeMonoText}>
                            {occ.faceProcessedCount}/{occ.photoCount} AI
                          </Text>
                        </View>
                        {occ.pendingGroupRequestCount ? (
                          <View style={[ui.badgeMono, { borderColor: colors.amberBorder, backgroundColor: colors.amberBg }]}>
                            <Users size={11} color={colors.amberText} />
                            <Text style={[ui.badgeMonoText, { color: colors.amberText }]}>
                              {occ.pendingGroupRequestCount} req
                            </Text>
                          </View>
                        ) : null}
                      </View>

                      <View style={styles.copyActions}>
                        <Pressable
                          onPress={() =>
                            void copyCode(
                              occ.id,
                              `${resolveWebBaseUrl()}/gallery/${occ.accessCode}`
                            )
                          }
                          style={styles.copyBtn}
                        >
                          <Copy size={12} color={colors.inkSoft} />
                          <Text style={styles.copyBtnText}>
                            {copiedId === occ.id ? 'Copied' : occ.accessCode}
                          </Text>
                        </Pressable>
                        <ArrowRight size={15} color={colors.muted} />
                      </View>
                    </View>
                  </View>
                </Pressable>
              );
            })
          )}
        </View>

        {myGroups.length > 0 && (
          <View style={styles.section}>
            <Text style={ui.kicker}>Occasion Groups You Joined ({myGroups.length})</Text>
            {myGroups.map((grp) => (
              <Pressable
                key={grp.membershipId}
                onPress={() =>
                  router.push(
                    grp.status === 'APPROVED' || !grp.inviteCode
                      ? (`/groups/${grp.occasionId}` as never)
                      : (`/join/${grp.inviteCode}` as never)
                  )
                }
                style={[ui.card, styles.groupCard]}
              >
                <View style={styles.groupRow}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.occName}>{grp.occasionName}</Text>
                    <Text style={styles.occMeta}>
                      {formatEventDate(grp.occasionDate)} · {grp.photoCount} photos
                    </Text>
                    <VenueLocationCard
                      venueName={grp.venueName}
                      venueAddress={grp.venueAddress}
                      venueMapUrl={grp.venueMapUrl}
                      variant="inline"
                    />
                  </View>
                  <View
                    style={[
                      styles.statusPill,
                      grp.status === 'APPROVED' ? styles.pillActive : styles.pillPending,
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusPillText,
                        { color: grp.status === 'APPROVED' ? colors.emeraldText : colors.amberText },
                      ]}
                    >
                      {grp.status}
                    </Text>
                  </View>
                </View>
              </Pressable>
            ))}
          </View>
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
    padding: 20,
  },
  authPrompt: {
    padding: 24,
    width: '100%',
    alignItems: 'center',
    gap: 12,
  },
  promptTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.ink,
    textAlign: 'center',
  },
  promptDesc: {
    fontSize: 13,
    color: colors.muted,
    textAlign: 'center',
    lineHeight: 19,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    padding: 16,
  },
  heroCard: {
    overflow: 'hidden',
  },
  obsidianStrip: {
    backgroundColor: '#0a0a0a',
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  obsidianText: {
    color: '#e5e5e5',
    fontSize: 11,
    fontFamily: monoFont,
    flex: 1,
  },
  pageTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.ink,
    letterSpacing: -0.5,
  },
  section: {
    gap: 12,
  },
  inviteCard: {
    padding: 14,
    gap: 4,
  },
  inviteTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
  },
  inviteSub: {
    fontSize: 12,
    color: colors.muted,
  },
  emptyCard: {
    padding: 28,
    alignItems: 'center',
    gap: 10,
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
  occCard: {
    overflow: 'hidden',
  },
  accentStrip: {
    height: 3,
    width: '100%',
  },
  collage: {
    flexDirection: 'row',
    height: 112,
    gap: 2,
    backgroundColor: '#ffffff',
  },
  collageImg: {
    flex: 1,
    height: '100%',
  },
  emptyCollage: {
    height: 82,
    backgroundColor: colors.stone50,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  emptyCollageText: {
    fontSize: 11,
    fontFamily: monoFont,
    color: colors.subtle,
  },
  occBody: {
    padding: 14,
    gap: 10,
  },
  occTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  occName: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
  },
  occMeta: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 1,
  },
  statusPill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  pillActive: {
    backgroundColor: colors.emeraldBg,
    borderColor: colors.emeraldBorder,
  },
  pillExpired: {
    backgroundColor: colors.dangerBg,
    borderColor: colors.dangerBorder,
  },
  pillPending: {
    backgroundColor: colors.amberBg,
    borderColor: colors.amberBorder,
  },
  statusPillText: {
    fontSize: 10,
    fontWeight: '700',
    fontFamily: monoFont,
  },
  occFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  copyActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.stone50,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  copyBtnText: {
    fontSize: 11,
    fontFamily: monoFont,
    color: colors.ink,
  },
  groupCard: {
    padding: 14,
  },
  groupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
});
