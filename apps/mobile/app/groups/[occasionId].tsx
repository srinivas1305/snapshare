import type { GroupGalleryPhotoItem, PhotoReactionSummary } from '@snapshare/api-client';
import { formatChatTime, formatEventDate } from '@snapshare/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Bell,
  BellOff,
  Image as ImageIcon,
  Lock,
  MessageSquare,
  ScanFace,
  Send,
  Trash2,
} from 'lucide-react-native';
import { useState } from 'react';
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
  Text,
  TextInput,
  View,
} from 'react-native';
import BrandMark from '@/components/BrandMark';
import FaceScanPanel from '@/components/FaceScanPanel';
import OccasionRsvpCard from '@/components/OccasionRsvpCard';
import PhotoLightboxModal from '@/components/PhotoLightboxModal';
import PhotoReactionsBar from '@/components/PhotoReactionsBar';
import VenueLocationCard from '@/components/VenueLocationCard';
import { api, resolveMediaUrl } from '@/lib/api';
import { colors, monoFont, ui } from '@/theme';

type GroupTab = 'photos' | 'scan' | 'chat';

export default function GroupGalleryScreen() {
  const { occasionId = '' } = useLocalSearchParams<{ occasionId: string }>();
  const occId = String(occasionId);
  const router = useRouter();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<GroupTab>('photos');
  const [lightbox, setLightbox] = useState<GroupGalleryPhotoItem | null>(null);
  const [reactionOverrides, setReactionOverrides] = useState<Record<string, PhotoReactionSummary>>({});
  const [reactingId, setReactingId] = useState<string | null>(null);
  const [draftMsg, setDraftMsg] = useState('');

  const groupQuery = useQuery({
    queryKey: ['group-gallery', occId],
    queryFn: () => api.groups.getGallery(occId),
    enabled: Boolean(occId),
  });

  const chatQuery = useQuery({
    queryKey: ['group-chat', occId],
    queryFn: () => api.groups.listMessages(occId, { limit: 80 }),
    enabled: Boolean(occId) && tab === 'chat' && !groupQuery.data?.circleId,
    refetchInterval: tab === 'chat' && !groupQuery.data?.circleId ? 4000 : false,
  });

  const muteMutation = useMutation({
    mutationFn: (muted: boolean) => api.groups.setNotificationPreference(occId, muted),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['group-gallery', occId] });
      void queryClient.invalidateQueries({ queryKey: ['group-chat', occId] });
    },
  });

  const postMsgMutation = useMutation({
    mutationFn: (body: string) => api.groups.postMessage(occId, body),
    onSuccess: () => {
      setDraftMsg('');
      void queryClient.invalidateQueries({ queryKey: ['group-chat', occId] });
    },
    onError: (err) => {
      Alert.alert('Message failed', err instanceof Error ? err.message : 'Unable to send message');
    },
  });

  const deleteMsgMutation = useMutation({
    mutationFn: (msgId: string) => api.groups.deleteMessage(occId, msgId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['group-chat', occId] });
    },
  });

  const handleToggleReaction = async (photoId: string, emoji: string) => {
    setReactingId(photoId);
    try {
      const res = await api.photos.toggleReaction(photoId, { emoji }, true);
      setReactionOverrides((prev) => ({ ...prev, [photoId]: res.summary }));
    } catch (err) {
      Alert.alert('Reaction failed', err instanceof Error ? err.message : 'Try again shortly');
    } finally {
      setReactingId(null);
    }
  };

  if (groupQuery.isLoading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={colors.ink} />
      </View>
    );
  }

  const gallery = groupQuery.data;
  if (!gallery) {
    return (
      <View style={styles.centered}>
        <View style={[ui.card, { padding: 24, alignItems: 'center', gap: 8 }]}>
          <Text style={styles.title}>Group access required</Text>
          <Text style={styles.sub}>
            You need host approval in this occasion group before viewing shared photos or chat.
          </Text>
        </View>
      </View>
    );
  }

  const muted = Boolean(gallery.notificationsMuted);
  const messages = chatQuery.data?.messages ?? [];

  return (
    <KeyboardAvoidingView
      style={ui.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={ui.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={groupQuery.isRefetching}
            onRefresh={() => {
              void groupQuery.refetch();
              if (tab === 'chat' && !groupQuery.data?.circleId) void chatQuery.refetch();
            }}
          />
        }
      >
        <View style={[ui.card, { overflow: 'hidden' }]}>
          <View style={{ height: 4, backgroundColor: gallery.accentColor }} />
          <View style={{ padding: 16, gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <BrandMark
                logoUrl={gallery.logoUrl}
                name={gallery.brandName || gallery.name}
                accentColor={gallery.accentColor}
                size="lg"
              />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={ui.kicker}>Approved Group Member</Text>
                <Text style={styles.title}>{gallery.name}</Text>
                {gallery.circleId ? (
                  <Pressable
                    onPress={() => router.push(`/circles/${gallery.circleId}` as never)}
                    style={[ui.badgeMono, { alignSelf: 'flex-start', marginTop: 2 }]}
                  >
                    <Lock size={10} color={colors.ink} />
                    <Text style={ui.badgeMonoText}>
                      Group · {gallery.circleName || 'Open Group'}
                    </Text>
                  </Pressable>
                ) : null}
                <Text style={styles.sub}>
                  {formatEventDate(gallery.date)} · {gallery.photoCount} photos
                </Text>
              </View>
              <Pressable
                onPress={() => muteMutation.mutate(!muted)}
                accessibilityLabel={muted ? 'Unmute notifications' : 'Mute notifications'}
                style={[ui.btnSecondary, muted && { borderColor: colors.amberBorder, backgroundColor: colors.amberBg }]}
              >
                {muted ? (
                  <BellOff size={15} color={colors.amberText} />
                ) : (
                  <Bell size={15} color={colors.ink} />
                )}
              </Pressable>
            </View>

            <VenueLocationCard
              venueName={gallery.venueName}
              venueAddress={gallery.venueAddress}
              venueLat={gallery.venueLat}
              venueLng={gallery.venueLng}
              venuePlaceId={gallery.venuePlaceId}
              venueMapUrl={gallery.venueMapUrl}
              variant="card"
            />
          </View>
        </View>

        {gallery.rsvp ? <OccasionRsvpCard occasionId={gallery.id} rsvp={gallery.rsvp} /> : null}

        <View style={styles.tabRow}>
          <Pressable
            onPress={() => setTab('photos')}
            style={[styles.tabBtn, tab === 'photos' && styles.tabBtnActive]}
          >
            <ImageIcon size={14} color={tab === 'photos' ? '#fff' : colors.inkSoft} />
            <Text style={[styles.tabText, tab === 'photos' && styles.tabTextActive]}>
              All Photos
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setTab('scan')}
            style={[styles.tabBtn, tab === 'scan' && styles.tabBtnActive]}
          >
            <ScanFace size={14} color={tab === 'scan' ? '#fff' : colors.inkSoft} />
            <Text style={[styles.tabText, tab === 'scan' && styles.tabTextActive]}>
              My Face Scan
            </Text>
          </Pressable>
          {gallery.circleId ? (
            <Pressable
              onPress={() => router.push(`/circles/${gallery.circleId}?tab=chat` as never)}
              style={styles.tabBtn}
            >
              <MessageSquare size={14} color={colors.inkSoft} />
              <Text style={styles.tabText}>Group Chat</Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={() => setTab('chat')}
              style={[styles.tabBtn, tab === 'chat' && styles.tabBtnActive]}
            >
              <MessageSquare size={14} color={tab === 'chat' ? '#fff' : colors.inkSoft} />
              <Text style={[styles.tabText, tab === 'chat' && styles.tabTextActive]}>
                Group Chat
              </Text>
            </Pressable>
          )}
        </View>

        {tab === 'photos' && (
          <View style={styles.photoList}>
            {gallery.photos.length === 0 ? (
              <View style={[ui.card, { padding: 28, alignItems: 'center', gap: 6 }]}>
                <ImageIcon size={24} color={colors.subtle} />
                <Text style={styles.sub}>No photos uploaded to this occasion yet.</Text>
              </View>
            ) : (
              gallery.photos.map((photo) => {
                const thumbUrl = resolveMediaUrl(photo.thumbnailUrl, gallery.mediaToken);
                return (
                  <View key={photo.id} style={[ui.card, { overflow: 'hidden' }]}>
                    <Pressable onPress={() => setLightbox(photo)}>
                      <Image source={{ uri: thumbUrl }} style={styles.photoImg} resizeMode="cover" />
                    </Pressable>
                    <View style={{ padding: 10, gap: 6 }}>
                      <Text style={styles.photoFile} numberOfLines={1}>
                        {photo.fileName}
                      </Text>
                      <PhotoReactionsBar
                        summary={reactionOverrides[photo.id] ?? photo.reactionSummary}
                        busy={reactingId === photo.id}
                        showReactorsButton
                        onToggle={(emoji) => void handleToggleReaction(photo.id, emoji)}
                      />
                    </View>
                  </View>
                );
              })
            )}
          </View>
        )}

        {tab === 'scan' && (
          <FaceScanPanel
            accessCode={gallery.accessCode}
            accentColor={gallery.accentColor}
            indexedPhotoCount={gallery.faceProcessedCount}
            deliveryUseAuth
          />
        )}

        {tab === 'chat' && gallery.circleId && (
          <View style={[ui.card, { padding: 20, alignItems: 'center', gap: 10 }]}>
            <MessageSquare size={24} color={colors.inkSoft} />
            <Text style={styles.title}>
              Chat lives in {gallery.circleName || 'your Group'}
            </Text>
            <Text style={[styles.sub, { textAlign: 'center' }]}>
              Your group has one shared chat for all conversations and occasion party invites.
            </Text>
            <Pressable
              onPress={() => router.push(`/circles/${gallery.circleId}?tab=chat` as never)}
              style={ui.btnPrimary}
            >
              <Text style={ui.btnPrimaryText}>Open Group Chat</Text>
            </Pressable>
          </View>
        )}

        {tab === 'chat' && !gallery.circleId && (
          <View style={[ui.card, styles.chatCard]}>
            <View style={styles.chatHeader}>
              <Text style={ui.kicker}>
                Group Chat · {chatQuery.data?.participantCount ?? 1} members
              </Text>
              {chatQuery.isLoading && <ActivityIndicator size="small" color={colors.ink} />}
            </View>

            <View style={{ gap: 10 }}>
              {messages.length === 0 ? (
                <Text style={styles.sub}>Say hello to everyone attending {gallery.name}!</Text>
              ) : (
                messages.map((msg) => (
                  <View
                    key={msg.id}
                    style={[styles.msgBubble, msg.isMine && styles.msgBubbleMine]}
                  >
                    <View style={styles.msgTop}>
                      <Text style={styles.msgSender}>
                        {msg.senderName}
                        {msg.senderRole === 'HOST' ? ' · Host' : ''}
                      </Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <Text style={styles.msgTime}>{formatChatTime(msg.createdAt)}</Text>
                        {msg.canDelete && (
                          <Pressable onPress={() => deleteMsgMutation.mutate(msg.id)}>
                            <Trash2 size={12} color={colors.dangerText} />
                          </Pressable>
                        )}
                      </View>
                    </View>
                    <Text style={styles.msgBody}>{msg.body}</Text>
                  </View>
                ))
              )}
            </View>

            <View style={styles.chatComposer}>
              <TextInput
                value={draftMsg}
                onChangeText={setDraftMsg}
                placeholder="Write a message to the group..."
                placeholderTextColor={colors.subtle}
                style={[ui.input, { flex: 1 }]}
              />
              <Pressable
                disabled={postMsgMutation.isPending || !draftMsg.trim()}
                onPress={() => postMsgMutation.mutate(draftMsg.trim())}
                style={ui.btnPrimary}
              >
                <Send size={15} color="#fff" />
              </Pressable>
            </View>
          </View>
        )}
      </ScrollView>

      {lightbox && (
        <PhotoLightboxModal
          visible={Boolean(lightbox)}
          imageUrl={resolveMediaUrl(lightbox.serveUrl, gallery.mediaToken)}
          downloadUrl={resolveMediaUrl(lightbox.serveUrl, gallery.mediaToken)}
          fileName={lightbox.fileName}
          reactionSummary={reactionOverrides[lightbox.id] ?? lightbox.reactionSummary}
          reactionBusy={reactingId === lightbox.id}
          showReactorsButton
          onToggleReaction={(emoji) => void handleToggleReaction(lightbox.id, emoji)}
          onClose={() => setLightbox(null)}
        />
      )}
    </KeyboardAvoidingView>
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
  tabRow: {
    flexDirection: 'row',
    gap: 8,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  tabBtnActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  tabText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSoft,
  },
  tabTextActive: {
    color: '#ffffff',
  },
  photoList: {
    gap: 12,
  },
  photoImg: {
    width: '100%',
    height: 220,
    backgroundColor: colors.well,
  },
  photoFile: {
    fontSize: 11,
    fontFamily: monoFont,
    color: colors.muted,
  },
  chatCard: {
    padding: 14,
    gap: 12,
  },
  chatHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    paddingBottom: 8,
  },
  msgBubble: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.stone50,
    borderRadius: 12,
    padding: 10,
    gap: 4,
  },
  msgBubbleMine: {
    backgroundColor: colors.accentLight,
    borderColor: '#fed7aa',
  },
  msgTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  msgSender: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.ink,
  },
  msgTime: {
    fontSize: 10,
    color: colors.muted,
  },
  msgBody: {
    fontSize: 13,
    color: colors.ink,
    lineHeight: 18,
  },
  chatComposer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 6,
  },
});
