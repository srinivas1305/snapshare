import type { OccasionRsvpSummary } from '@snapshare/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, ChevronUp, Users, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { api } from '@/lib/api';
import { colors, monoFont, ui } from '@/theme';

interface OccasionRsvpCardProps {
  occasionId: string;
  rsvp: OccasionRsvpSummary;
  onUpdated?: (next: OccasionRsvpSummary) => void;
}

export default function OccasionRsvpCard({
  occasionId,
  rsvp,
  onUpdated,
}: OccasionRsvpCardProps) {
  const queryClient = useQueryClient();
  const [current, setCurrent] = useState<OccasionRsvpSummary>(rsvp);
  const [declineOpen, setDeclineOpen] = useState(false);
  const [declineNote, setDeclineNote] = useState('');
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    setCurrent(rsvp);
  }, [rsvp]);

  const rsvpMutation = useMutation({
    mutationFn: ({ status, note }: { status: 'ACCEPTED' | 'DECLINED'; note?: string | null }) =>
      api.occasions.respondRsvp(occasionId, status, note),
    onSuccess: (updated) => {
      setCurrent(updated);
      setDeclineOpen(false);
      setDeclineNote('');
      onUpdated?.(updated);
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ['circles'] }),
        queryClient.invalidateQueries({ queryKey: ['circle-detail'] }),
        queryClient.invalidateQueries({ queryKey: ['circle-chat'] }),
        queryClient.invalidateQueries({ queryKey: ['group-gallery', occasionId] }),
        queryClient.invalidateQueries({ queryKey: ['occasion-rsvps', occasionId] }),
      ]);
    },
    onError: (err) => {
      Alert.alert('RSVP failed', err instanceof Error ? err.message : 'Unable to save response');
    },
  });

  const statusLabel =
    current.myStatus === 'ACCEPTED'
      ? 'GOING'
      : current.myStatus === 'DECLINED'
      ? 'DECLINED'
      : 'INVITED';

  return (
    <View style={styles.container}>
      <View style={styles.topRow}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', flex: 1 }}>
          {current.myStatus ? (
            <View
              style={[
                styles.statusPill,
                current.myStatus === 'ACCEPTED'
                  ? styles.pillAccepted
                  : current.myStatus === 'DECLINED'
                  ? styles.pillDeclined
                  : styles.pillPending,
              ]}
            >
              <Text style={styles.pillText}>{statusLabel}</Text>
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Users size={12} color={colors.inkSoft} />
            <Text style={styles.attendingTitle}>Attending ({current.acceptedCount})</Text>
          </View>
        </View>

        {current.myStatus ? (
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {current.myStatus !== 'ACCEPTED' && (
              <Pressable
                onPress={() => rsvpMutation.mutate({ status: 'ACCEPTED' })}
                disabled={rsvpMutation.isPending}
                style={styles.acceptBtn}
              >
                <Check size={12} color="#fff" />
                <Text style={styles.acceptText}>Accept</Text>
              </Pressable>
            )}
            {current.myStatus !== 'DECLINED' && (
              <Pressable
                onPress={() => setDeclineOpen((v) => !v)}
                disabled={rsvpMutation.isPending}
                style={styles.declineBtn}
              >
                <X size={12} color={colors.ink} />
                <Text style={styles.declineText}>
                  {current.myStatus === 'ACCEPTED' ? "Can't go" : 'Decline'}
                </Text>
              </Pressable>
            )}
          </View>
        ) : null}
      </View>

      {current.myStatus === 'DECLINED' && current.myNote ? (
        <Text style={styles.noteLine}>Your note: “{current.myNote}”</Text>
      ) : null}

      {declineOpen && (
        <View style={styles.declineBox}>
          <TextInput
            value={declineNote}
            onChangeText={setDeclineNote}
            placeholder="Optional note (e.g. Out of town this weekend)"
            style={ui.input}
            placeholderTextColor={colors.subtle}
          />
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
            <Pressable onPress={() => setDeclineOpen(false)} style={styles.declineBtn}>
              <Text style={styles.declineText}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={() =>
                rsvpMutation.mutate({
                  status: 'DECLINED',
                  note: declineNote.trim() || null,
                })
              }
              disabled={rsvpMutation.isPending}
              style={styles.acceptBtn}
            >
              <Text style={styles.acceptText}>
                {rsvpMutation.isPending ? 'Saving...' : 'Confirm Decline'}
              </Text>
            </Pressable>
          </View>
        </View>
      )}

      {current.attendees.length > 0 && (
        <View style={styles.chipsWrap}>
          {current.attendees.map((person) => (
            <View key={person.userId} style={styles.attendeeChip}>
              <View style={styles.greenDot} />
              <Text style={styles.chipText}>
                {person.name}
                {person.isHost ? ' (Host)' : ''}
              </Text>
            </View>
          ))}
        </View>
      )}

      {current.invitations.length > 0 && (
        <View style={{ gap: 6 }}>
          <Pressable
            onPress={() => setExpanded((v) => !v)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
          >
            {expanded ? (
              <ChevronUp size={13} color={colors.muted} />
            ) : (
              <ChevronDown size={13} color={colors.muted} />
            )}
            <Text style={styles.toggleText}>
              {expanded
                ? 'Hide guest responses'
                : `Guests (${current.invitations.length}) · ${current.acceptedCount} going · ${current.pendingCount} invited · ${current.declinedCount} declined`}
            </Text>
          </Pressable>

          {expanded && (
            <View style={styles.guestList}>
              {current.invitations.map((item) => (
                <View key={item.userId} style={styles.guestRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.guestName}>
                      {item.name}
                      {item.isHost ? ' (Host)' : ''}
                    </Text>
                    {item.note ? <Text style={styles.noteLine}>“{item.note}”</Text> : null}
                  </View>
                  <Text style={styles.guestStatus}>
                    {item.status === 'ACCEPTED'
                      ? 'GOING'
                      : item.status === 'DECLINED'
                      ? 'DECLINED'
                      : 'INVITED'}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.stone50,
    padding: 12,
    gap: 8,
  },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  statusPill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 99, borderWidth: 1 },
  pillAccepted: { backgroundColor: colors.emeraldBg, borderColor: colors.emeraldBorder },
  pillDeclined: { backgroundColor: colors.well, borderColor: colors.border },
  pillPending: { backgroundColor: colors.amberBg, borderColor: colors.amberBorder },
  pillText: { fontSize: 10, fontFamily: monoFont, color: colors.ink },
  attendingTitle: { fontSize: 12, fontWeight: '600', color: colors.ink },
  acceptBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.ink,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 7,
  },
  acceptText: { fontSize: 11, fontWeight: '600', color: '#fff' },
  declineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 7,
  },
  declineText: { fontSize: 11, fontWeight: '600', color: colors.ink },
  declineBox: {
    backgroundColor: colors.surface,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 10,
    gap: 8,
  },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  attendeeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  greenDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#10b981' },
  chipText: { fontSize: 11, color: colors.ink },
  noteLine: { fontSize: 11, color: colors.muted, fontStyle: 'italic' },
  toggleText: { fontSize: 11, color: colors.inkSoft, fontWeight: '500' },
  guestList: {
    backgroundColor: colors.surface,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
  },
  guestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  guestName: { fontSize: 12, fontWeight: '600', color: colors.ink },
  guestStatus: { fontSize: 10, fontFamily: monoFont, color: colors.muted },
});
