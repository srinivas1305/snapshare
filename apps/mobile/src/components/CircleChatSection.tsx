import type { CircleChatMessagePublic } from '@snapshare/api-client';
import { formatChatTime, formatEventDateTime, getInitials } from '@snapshare/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import {
  Bell,
  BellOff,
  Calendar,
  Camera,
  ExternalLink,
  MapPin,
  MessageCircle,
  PartyPopper,
  RefreshCw,
  ScanFace,
  Send,
  Trash2,
  Users,
} from 'lucide-react-native';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import OccasionRsvpCard from '@/components/OccasionRsvpCard';
import { api } from '@/lib/api';
import { colors, monoFont, ui } from '@/theme';

interface CircleChatSectionProps {
  circleId: string;
  accentColor?: string;
}

export default function CircleChatSection({ circleId, accentColor }: CircleChatSectionProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState('');

  const chatQuery = useQuery({
    queryKey: ['circle-chat', circleId],
    queryFn: () => api.circles.listMessages(circleId, { limit: 150 }),
    enabled: Boolean(circleId),
    refetchInterval: 4500,
  });

  const muteMutation = useMutation({
    mutationFn: (muted: boolean) => api.circles.setNotificationPreference(circleId, muted),
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ['circle-chat', circleId] }),
        queryClient.invalidateQueries({ queryKey: ['circle-detail', circleId] }),
        queryClient.invalidateQueries({ queryKey: ['circles'] }),
        queryClient.invalidateQueries({ queryKey: ['notifications'] }),
      ]);
    },
    onError: (err) => {
      Alert.alert('Mute failed', err instanceof Error ? err.message : 'Unable to update mute setting');
    },
  });

  const sendMutation = useMutation({
    mutationFn: (body: string) => api.circles.postMessage(circleId, body),
    onSuccess: () => {
      setDraft('');
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ['circle-chat', circleId] }),
        queryClient.invalidateQueries({ queryKey: ['circle-detail', circleId] }),
        queryClient.invalidateQueries({ queryKey: ['circles'] }),
      ]);
    },
    onError: (err) => {
      Alert.alert('Send failed', err instanceof Error ? err.message : 'Unable to send message');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (msgId: string) => api.circles.deleteMessage(circleId, msgId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['circle-chat', circleId] });
    },
    onError: (err) => {
      Alert.alert('Delete failed', err instanceof Error ? err.message : 'Unable to delete message');
    },
  });

  const messages = chatQuery.data?.messages ?? [];
  const participantCount = chatQuery.data?.participantCount ?? 0;
  const muted = Boolean(chatQuery.data?.notificationsMuted);

  const handleSend = () => {
    const clean = draft.trim();
    if (!clean || sendMutation.isPending) return;
    sendMutation.mutate(clean);
  };

  const confirmDelete = (msg: CircleChatMessagePublic) => {
    Alert.alert('Remove message?', 'Everyone in this group will no longer see it.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => deleteMutation.mutate(msg.id) },
    ]);
  };

  return (
    <View style={[ui.card, { overflow: 'hidden' }]}>
      <View style={styles.header}>
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Text style={styles.title}>Group Chat</Text>
            <View style={ui.badgeMono}>
              <Users size={11} color={colors.inkSoft} />
              <Text style={ui.badgeMonoText}>
                {participantCount} {participantCount === 1 ? 'member' : 'members'}
              </Text>
            </View>
          </View>
          <Text style={styles.sub}>
            One shared chat for everything · Party invites drop here automatically
          </Text>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Pressable
            disabled={muteMutation.isPending}
            onPress={() => muteMutation.mutate(!muted)}
            style={[
              styles.muteBtn,
              muted && { backgroundColor: colors.amberBg, borderColor: colors.amberBorder },
            ]}
          >
            {muted ? (
              <BellOff size={13} color={colors.amberText} />
            ) : (
              <Bell size={13} color={colors.inkSoft} />
            )}
            <Text style={[styles.muteText, muted && { color: colors.amberText }]}>
              {muted ? 'Muted' : 'Mute'}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => void chatQuery.refetch()}
            style={styles.iconBtn}
            accessibilityLabel="Refresh chat"
          >
            <RefreshCw size={14} color={colors.inkSoft} />
          </Pressable>
        </View>
      </View>

      <View style={styles.feed}>
        {chatQuery.isLoading ? (
          <ActivityIndicator size="small" color={colors.ink} style={{ paddingVertical: 24 }} />
        ) : messages.length === 0 ? (
          <View style={styles.emptyBox}>
            <MessageCircle size={24} color={colors.subtle} />
            <Text style={styles.emptyTitle}>Start the conversation</Text>
            <Text style={styles.emptyText}>
              Chat with your group or create an occasion — a party invite card with RSVP buttons
              will appear right here.
            </Text>
          </View>
        ) : (
          messages.map((msg) => {
            if (msg.messageType === 'OCCASION_INVITE' && msg.occasion) {
              const occ = msg.occasion;
              return (
                <View
                  key={msg.id}
                  style={[
                    styles.inviteCard,
                    { borderTopColor: occ.accentColor || accentColor || colors.accent },
                  ]}
                >
                  <View style={styles.inviteHead}>
                    <View style={styles.inviteBadge}>
                      <PartyPopper size={12} color={colors.accent} />
                      <Text style={styles.inviteBadgeText}>Party Invite</Text>
                    </View>
                    <Text style={styles.metaText}>
                      by {msg.senderName} · {formatChatTime(msg.createdAt)}
                    </Text>
                    {msg.canDelete && (
                      <Pressable onPress={() => confirmDelete(msg)} style={{ marginLeft: 'auto' }}>
                        <Trash2 size={14} color={colors.muted} />
                      </Pressable>
                    )}
                  </View>

                  <Text style={styles.inviteTitle}>{occ.name}</Text>
                  <Text style={styles.inviteBody}>{msg.body}</Text>

                  <View style={styles.metaRow}>
                    <View style={styles.metaItem}>
                      <Calendar size={12} color={colors.muted} />
                      <Text style={styles.metaText}>{formatEventDateTime(occ.date)}</Text>
                    </View>
                    {occ.venueName ? (
                      <View style={styles.metaItem}>
                        <MapPin size={12} color={colors.muted} />
                        <Text style={styles.metaText}>{occ.venueName}</Text>
                      </View>
                    ) : null}
                    <View style={styles.metaItem}>
                      <Camera size={12} color={colors.muted} />
                      <Text style={styles.metaText}>
                        {occ.photoCount} {occ.photoCount === 1 ? 'photo' : 'photos'}
                      </Text>
                    </View>
                  </View>

                  <OccasionRsvpCard occasionId={occ.id} rsvp={occ.rsvp} />

                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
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
                  </View>
                </View>
              );
            }

            return (
              <View
                key={msg.id}
                style={[styles.msgRow, msg.isMine ? styles.msgRowMine : styles.msgRowOther]}
              >
                {!msg.isMine && (
                  <View style={styles.avatar}>
                    <Text style={styles.avatarText}>{getInitials(msg.senderName)}</Text>
                  </View>
                )}
                <View style={[styles.msgCol, msg.isMine && { alignItems: 'flex-end' }]}>
                  <View style={styles.msgHeader}>
                    <Text style={styles.senderName}>{msg.isMine ? 'You' : msg.senderName}</Text>
                    {msg.senderRole === 'ADMIN' && <Text style={styles.adminChip}>ADMIN</Text>}
                    <Text style={styles.timeText}>{formatChatTime(msg.createdAt)}</Text>
                  </View>

                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    {msg.isMine && msg.canDelete && (
                      <Pressable onPress={() => confirmDelete(msg)}>
                        <Trash2 size={13} color={colors.subtle} />
                      </Pressable>
                    )}
                    <View style={[styles.bubble, msg.isMine ? styles.bubbleMine : styles.bubbleOther]}>
                      <Text style={[styles.bubbleText, msg.isMine && { color: '#fff' }]}>
                        {msg.body}
                      </Text>
                    </View>
                    {!msg.isMine && msg.canDelete && (
                      <Pressable onPress={() => confirmDelete(msg)}>
                        <Trash2 size={13} color={colors.subtle} />
                      </Pressable>
                    )}
                  </View>
                </View>
              </View>
            );
          })
        )}
      </View>

      <View style={styles.composerRow}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder="Message the group..."
          placeholderTextColor={colors.subtle}
          style={[ui.input, { flex: 1, paddingVertical: 9 }]}
          multiline
          maxLength={2000}
        />
        <Pressable
          disabled={sendMutation.isPending || !draft.trim()}
          onPress={handleSend}
          style={[
            ui.btnPrimary,
            { paddingVertical: 10, paddingHorizontal: 14 },
            (!draft.trim() || sendMutation.isPending) && { opacity: 0.45 },
          ]}
        >
          <Send size={14} color="#fff" />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    padding: 14,
    backgroundColor: colors.stone50,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
  },
  sub: {
    fontSize: 11,
    color: colors.muted,
  },
  muteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  muteText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkSoft,
  },
  iconBtn: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: 8,
    padding: 7,
  },
  feed: {
    padding: 14,
    gap: 12,
    backgroundColor: colors.surface,
  },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: 24,
    paddingHorizontal: 12,
    gap: 6,
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
  },
  emptyText: {
    fontSize: 12,
    color: colors.muted,
    textAlign: 'center',
    lineHeight: 17,
  },
  inviteCard: {
    borderWidth: 1,
    borderColor: colors.border,
    borderTopWidth: 3,
    borderRadius: 14,
    backgroundColor: colors.stone50,
    padding: 14,
    gap: 8,
  },
  inviteHead: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  inviteBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.accentLight,
    borderWidth: 1,
    borderColor: colors.amberBorder,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  inviteBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.accent,
  },
  inviteTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.ink,
  },
  inviteBody: {
    fontSize: 13,
    color: colors.inkSoft,
    lineHeight: 18,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaText: {
    fontSize: 11,
    color: colors.muted,
  },
  msgRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
  },
  msgRowMine: {
    justifyContent: 'flex-end',
  },
  msgRowOther: {
    justifyContent: 'flex-start',
  },
  avatar: {
    width: 28,
    height: 28,
    borderRadius: 999,
    backgroundColor: colors.well,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  avatarText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.inkSoft,
  },
  msgCol: {
    maxWidth: '82%',
    gap: 3,
  },
  msgHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 2,
  },
  senderName: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkSoft,
  },
  adminChip: {
    fontSize: 9,
    fontFamily: monoFont,
    color: colors.amberText,
    backgroundColor: colors.amberBg,
    borderWidth: 1,
    borderColor: colors.amberBorder,
    borderRadius: 4,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  timeText: {
    fontSize: 10,
    fontFamily: monoFont,
    color: colors.subtle,
  },
  bubble: {
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  bubbleMine: {
    backgroundColor: colors.ink,
    borderBottomRightRadius: 4,
  },
  bubbleOther: {
    backgroundColor: colors.well,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderBottomLeftRadius: 4,
  },
  bubbleText: {
    fontSize: 13,
    color: colors.ink,
    lineHeight: 18,
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    padding: 12,
    backgroundColor: colors.stone50,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
});
