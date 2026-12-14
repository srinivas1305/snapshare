import type { SmartAlbumPublic } from '@snapshare/api-client';
import { Check, Sparkles, Users } from 'lucide-react-native';
import { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { resolveMediaUrl } from '@/lib/api';
import { colors, monoFont, ui } from '@/theme';

export type MobilePeopleFilterMode = 'highlight' | 'only';

interface PeopleFilterStripProps {
  albums: SmartAlbumPublic[];
  mediaToken?: string | null;
  totalPhotoCount: number;
  selectedPersonId: string | null;
  onSelectPerson: (album: SmartAlbumPublic | null) => void;
  filterMode: MobilePeopleFilterMode;
  onFilterModeChange: (mode: MobilePeopleFilterMode) => void;
  onGenerate?: () => void;
  generating?: boolean;
}

export default function PeopleFilterStrip({
  albums,
  mediaToken,
  totalPhotoCount,
  selectedPersonId,
  onSelectPerson,
  filterMode,
  onFilterModeChange,
  onGenerate,
  generating = false,
}: PeopleFilterStripProps) {
  const [brokenAvatarSrcs, setBrokenAvatarSrcs] = useState<Record<string, true>>({});
  const personAlbums = albums.filter((a) => a.type === 'PERSON' && a.photoCount > 0);
  const activePerson = personAlbums.find((a) => a.id === selectedPersonId) ?? null;

  if (personAlbums.length === 0) {
    if (!onGenerate) return null;
    return (
      <View style={[ui.card, styles.emptyWrap]}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.title}>Detect guest portraits</Text>
          <Text style={styles.sub}>Group faces into tappable portrait pills.</Text>
        </View>
        <Pressable disabled={generating} onPress={onGenerate} style={ui.btnPrimary}>
          <Sparkles size={13} color="#fff" />
          <Text style={ui.btnPrimaryText}>{generating ? 'Clustering...' : 'Detect'}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={[ui.card, styles.container]}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Tap any guest portrait</Text>
          <Text style={styles.sub}>Highlight their faces or isolate only their photos</Text>
        </View>
        <Pressable
          onPress={() => onSelectPerson(null)}
          style={[styles.resetPill, !activePerson && styles.resetPillActive]}
        >
          <Text style={[styles.resetText, !activePerson && { color: '#fff' }]}>
            All ({totalPhotoCount})
          </Text>
        </Pressable>
      </View>

      {activePerson ? (
        <View style={styles.modeRow}>
          <Pressable
            onPress={() => onFilterModeChange('highlight')}
            style={[styles.modeChip, filterMode === 'highlight' && styles.modeChipActive]}
          >
            <Text style={[styles.modeText, filterMode === 'highlight' && { color: '#fff' }]}>
              Highlight in grid
            </Text>
          </Pressable>
          <Pressable
            onPress={() => onFilterModeChange('only')}
            style={[styles.modeChip, filterMode === 'only' && styles.modeChipActive]}
          >
            <Text style={[styles.modeText, filterMode === 'only' && { color: '#fff' }]}>
              Only {activePerson.name} ({activePerson.photoCount})
            </Text>
          </Pressable>
        </View>
      ) : null}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollRow}
      >
        {personAlbums.map((person) => {
          const active = selectedPersonId === person.id;
          return (
            <Pressable
              key={person.id}
              onPress={() => onSelectPerson(active ? null : person)}
              style={[styles.personPill, active && styles.personPillActive]}
            >
              <View style={styles.avatarWrap}>
                {(() => {
                  const avatarSrc = resolveMediaUrl(person.coverUrl, mediaToken);
                  if (avatarSrc && !brokenAvatarSrcs[avatarSrc]) {
                    return (
                      <Image
                        source={{ uri: avatarSrc }}
                        style={styles.avatarImg}
                        resizeMode="cover"
                        onError={() =>
                          setBrokenAvatarSrcs((prev) =>
                            prev[avatarSrc] ? prev : { ...prev, [avatarSrc]: true }
                          )
                        }
                      />
                    );
                  }
                  return <Users size={15} color={colors.muted} />;
                })()}
              </View>
              <View style={{ maxWidth: 110 }}>
                <Text style={styles.personName} numberOfLines={1}>
                  {person.name}
                </Text>
                <Text style={styles.personCount}>
                  {person.photoCount} {person.photoCount === 1 ? 'photo' : 'photos'}
                </Text>
              </View>
              {active ? (
                <View style={styles.checkBadge}>
                  <Check size={10} color="#fff" />
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  emptyWrap: {
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  container: {
    padding: 14,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  title: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  sub: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 1,
  },
  resetPill: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
    backgroundColor: colors.surface,
  },
  resetPillActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  resetText: {
    fontSize: 11,
    fontFamily: monoFont,
    fontWeight: '600',
    color: colors.inkSoft,
  },
  modeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  modeChip: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.stone50,
    alignItems: 'center',
  },
  modeChipActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  modeText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkSoft,
  },
  scrollRow: {
    gap: 8,
  },
  personPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    padding: 8,
    paddingRight: 11,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  personPillActive: {
    borderColor: colors.ink,
    borderWidth: 1.5,
    backgroundColor: '#fcfaf8',
  },
  avatarWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.well,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarImg: {
    width: '100%',
    height: '100%',
  },
  personName: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.ink,
  },
  personCount: {
    fontSize: 10,
    fontFamily: monoFont,
    color: colors.muted,
  },
  checkBadge: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
