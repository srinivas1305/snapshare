import type { PhotoReactionSummary } from '@snapshare/api-client';
import { formatChatTime, PHOTO_REACTION_OPTIONS } from '@snapshare/shared';
import { Heart, Users, X } from 'lucide-react-native';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { colors, monoFont, ui } from '@/theme';

interface PhotoReactionsBarProps {
  summary?: PhotoReactionSummary | null;
  busy?: boolean;
  showReactorsButton?: boolean;
  onToggle: (emoji: string) => void;
}

export default function PhotoReactionsBar({
  summary,
  busy = false,
  showReactorsButton = false,
  onToggle,
}: PhotoReactionsBarProps) {
  const [reactorsOpen, setReactorsOpen] = useState(false);

  const counts = summary?.counts ?? [];
  const likedCount = counts.find((c) => c.emoji === '❤️');
  const isLiked = Boolean(likedCount?.reacted);
  const peopleCount = summary?.peopleCount ?? 0;
  const reactors = summary?.reactors ?? [];

  return (
    <View style={styles.wrap}>
      <View style={styles.pillRow}>
        <Pressable
          disabled={busy}
          onPress={() => onToggle('❤️')}
          style={[styles.pill, isLiked && styles.pillActive]}
        >
          <Heart
            size={13}
            color={isLiked ? colors.accent : colors.muted}
            fill={isLiked ? colors.accent : 'none'}
          />
          <Text style={[styles.pillText, isLiked && styles.pillTextActive]}>
            {likedCount ? likedCount.count : 'Like'}
          </Text>
        </Pressable>

        {PHOTO_REACTION_OPTIONS.filter((opt) => opt.emoji !== '❤️').map((opt) => {
          const entry = counts.find((c) => c.emoji === opt.emoji);
          const active = Boolean(entry?.reacted);
          return (
            <Pressable
              key={opt.emoji}
              disabled={busy}
              onPress={() => onToggle(opt.emoji)}
              style={[styles.pill, active && styles.pillActive]}
            >
              <Text style={styles.emoji}>{opt.emoji}</Text>
              {entry && entry.count > 0 && (
                <Text style={[styles.pillText, active && styles.pillTextActive]}>
                  {entry.count}
                </Text>
              )}
            </Pressable>
          );
        })}

        {showReactorsButton && peopleCount > 0 && (
          <Pressable onPress={() => setReactorsOpen(true)} style={styles.reactorsBtn}>
            <Users size={12} color={colors.muted} />
            <Text style={styles.reactorsBtnText}>{peopleCount} liked</Text>
          </Pressable>
        )}
      </View>

      <Modal visible={reactorsOpen} transparent animationType="fade" onRequestClose={() => setReactorsOpen(false)}>
        <View style={styles.backdrop}>
          <View style={[ui.card, styles.modalCard]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>People who reacted ({peopleCount})</Text>
              <Pressable onPress={() => setReactorsOpen(false)} style={styles.closeBtn}>
                <X size={16} color={colors.muted} />
              </Pressable>
            </View>
            <ScrollView style={styles.modalList}>
              {reactors.length === 0 ? (
                <Text style={styles.emptyText}>No reaction details available yet.</Text>
              ) : (
                reactors.map((r, idx) => (
                  <View key={`${r.name}-${idx}`} style={styles.reactorRow}>
                    <View>
                      <Text style={styles.reactorName}>{r.name}</Text>
                      <Text style={styles.reactorTime}>{formatChatTime(r.reactedAt)}</Text>
                    </View>
                    <Text style={styles.reactorEmojis}>{r.emojis.join(' ')}</Text>
                  </View>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 6,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  pillActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accentLight,
  },
  emoji: {
    fontSize: 13,
  },
  pillText: {
    fontSize: 11,
    fontFamily: monoFont,
    color: colors.inkSoft,
  },
  pillTextActive: {
    color: colors.accentHover,
    fontWeight: '600',
  },
  reactorsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  reactorsBtnText: {
    fontSize: 11,
    color: colors.muted,
    textDecorationLine: 'underline',
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    padding: 16,
    maxHeight: 420,
    gap: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    paddingBottom: 10,
  },
  modalTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
  },
  closeBtn: {
    padding: 4,
  },
  modalList: {
    maxHeight: 300,
  },
  reactorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  reactorName: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.ink,
  },
  reactorTime: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 2,
  },
  reactorEmojis: {
    fontSize: 16,
  },
  emptyText: {
    fontSize: 12,
    color: colors.muted,
    paddingVertical: 12,
    textAlign: 'center',
  },
});
