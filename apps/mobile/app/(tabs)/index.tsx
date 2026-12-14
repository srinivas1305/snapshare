import { useRouter } from 'expo-router';
import {
  ArrowRight,
  Calendar,
  Check,
  Heart,
  Lock,
  MapPin,
  MessageCircle,
  PartyPopper,
  QrCode,
  ScanFace,
  ScanLine,
  Users,
} from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import BrandHeader from '@/components/BrandHeader';
import { useAuth } from '@/contexts/AuthContext';
import { destinationToHref, parseSnapShareInput } from '@/lib/deepLinks';
import { colors, monoFont, ui } from '@/theme';

const DEMO_GUESTS = [
  { id: 'riya', name: 'Riya', role: 'Bride', matches: 3, tone: '#fde7dc', accent: '#c2410c' },
  { id: 'kabir', name: 'Kabir', role: 'Groom', matches: 2, tone: '#e6ece8', accent: '#1f2937' },
  { id: 'ananya', name: 'Ananya', role: 'Friend', matches: 3, tone: '#ede9fe', accent: '#4c1d95' },
] as const;

export default function ExploreScreen() {
  const { user } = useAuth();
  const router = useRouter();
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<'group' | 'selfie'>('group');
  const [demoRsvp, setDemoRsvp] = useState<'ACCEPTED' | 'DECLINED'>('ACCEPTED');
  const [demoHearted, setDemoHearted] = useState(true);
  const [selectedDemo, setSelectedDemo] = useState<(typeof DEMO_GUESTS)[number]['id']>('riya');

  const handleOpenGallery = () => {
    const dest = parseSnapShareInput(code);
    if (!dest) {
      setCodeError('Enter an event code (e.g. A7K9M2P4) or paste a SnapShare invite link.');
      return;
    }
    setCodeError(null);
    router.push(destinationToHref(dest) as never);
  };

  const activeGuest = DEMO_GUESTS.find((g) => g.id === selectedDemo) ?? DEMO_GUESTS[0];

  return (
    <SafeAreaView style={ui.screen} edges={['top']}>
      <BrandHeader />
      <ScrollView contentContainerStyle={ui.scrollContent}>
        {/* Clean Friendly Hero */}
        <View style={styles.heroBlock}>
          <View style={styles.kickerPill}>
            <View style={styles.liveDot} />
            <Text style={ui.kicker}>Groups · Party Invites · Selfie Photos</Text>
          </View>
          <Text style={styles.heroTitle}>
            One home for your group chat, party invites, and the photos you&apos;re in.
          </Text>
          <Text style={styles.heroSub}>
            Plan occasions with friends, RSVP right in chat, or scan an event code to pull out your
            photos with a selfie.
          </Text>

          <View style={styles.heroCtas}>
            <Pressable
              onPress={() => router.push(user ? '/(tabs)/studio' : '/login')}
              style={[ui.btnPrimary, { flex: 1 }]}
            >
              <Text style={ui.btnPrimaryText}>
                {user ? 'My Groups & Studio' : 'Get Started'}
              </Text>
              <ArrowRight size={15} color="#ffffff" />
            </Pressable>
            <Pressable
              onPress={() => router.push('/qr-scanner')}
              style={[ui.btnSecondary, { flex: 1 }]}
            >
              <ScanLine size={15} color={colors.ink} />
              <Text style={ui.btnSecondaryText}>Scan QR Code</Text>
            </Pressable>
          </View>
        </View>

        {/* Quick Code / Invite Opener */}
        <View style={[ui.card, styles.guestCard]}>
          <View style={styles.guestHead}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={ui.kicker}>Quick Join</Text>
              <Text style={styles.cardHeading}>Enter an event code or invite link</Text>
              <Text style={styles.cardDesc}>
                Open a party gallery or request to join a private friend group.
              </Text>
            </View>
            <View style={styles.qrBadge}>
              <QrCode size={22} color={colors.ink} />
            </View>
          </View>

          <View style={styles.codeRow}>
            <TextInput
              value={code}
              onChangeText={(txt) => {
                setCode(txt);
                setCodeError(null);
              }}
              onSubmitEditing={handleOpenGallery}
              placeholder="e.g. A7K9M2P4 or invite link"
              placeholderTextColor={colors.subtle}
              autoCapitalize="characters"
              autoCorrect={false}
              style={[ui.input, styles.codeInput]}
            />
            <Pressable onPress={handleOpenGallery} style={[ui.btnAccent, { paddingHorizontal: 18 }]}>
              <Text style={ui.btnPrimaryText}>Open</Text>
            </Pressable>
          </View>

          {codeError && <Text style={styles.errText}>{codeError}</Text>}
        </View>

        {/* Interactive 2-Mode Product Preview */}
        <View style={[ui.card, styles.previewCard]}>
          <View style={styles.previewHead}>
            <View>
              <Text style={ui.kicker}>Interactive Preview</Text>
              <Text style={styles.cardHeading}>See how SnapShare works</Text>
            </View>
          </View>

          <View style={styles.modeRow}>
            <Pressable
              onPress={() => setPreviewMode('group')}
              style={[styles.modeBtn, previewMode === 'group' && styles.modeBtnActive]}
            >
              <MessageCircle
                size={13}
                color={previewMode === 'group' ? '#ffffff' : colors.inkSoft}
              />
              <Text style={[styles.modeText, previewMode === 'group' && styles.modeTextActive]}>
                Group &amp; Invite
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setPreviewMode('selfie')}
              style={[styles.modeBtn, previewMode === 'selfie' && styles.modeBtnActive]}
            >
              <ScanFace
                size={13}
                color={previewMode === 'selfie' ? '#ffffff' : colors.inkSoft}
              />
              <Text style={[styles.modeText, previewMode === 'selfie' && styles.modeTextActive]}>
                Selfie Finder
              </Text>
            </Pressable>
          </View>

          {previewMode === 'group' ? (
            <View style={[ui.well, styles.demoGroupBox]}>
              <View style={styles.inviteHeader}>
                <View style={styles.invitePill}>
                  <PartyPopper size={11} color={colors.accent} />
                  <Text style={styles.invitePillText}>Party Invite in Chat</Text>
                </View>
                <Text style={styles.metaText}>Goa Reunion Crew</Text>
              </View>

              <Text style={styles.inviteTitle}>Beach Sunset Party</Text>
              <View style={{ flexDirection: 'row', gap: 12, flexWrap: 'wrap' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Calendar size={12} color={colors.muted} />
                  <Text style={styles.metaText}>Sat, 6:30 PM</Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <MapPin size={12} color={colors.muted} />
                  <Text style={styles.metaText}>Vagator Cliffhouse</Text>
                </View>
              </View>

              <View style={styles.rsvpRow}>
                <Text style={styles.rsvpText}>
                  {demoRsvp === 'ACCEPTED'
                    ? 'Going (4): Rohan, Ananya, Kabir, You'
                    : 'Going (3): Rohan, Ananya, Kabir'}
                </Text>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <Pressable
                    onPress={() => setDemoRsvp('ACCEPTED')}
                    style={[
                      styles.rsvpChip,
                      demoRsvp === 'ACCEPTED' && styles.rsvpChipActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.rsvpChipText,
                        demoRsvp === 'ACCEPTED' && styles.rsvpChipTextActive,
                      ]}
                    >
                      Accept
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setDemoRsvp('DECLINED')}
                    style={[
                      styles.rsvpChip,
                      demoRsvp === 'DECLINED' && styles.rsvpChipActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.rsvpChipText,
                        demoRsvp === 'DECLINED' && styles.rsvpChipTextActive,
                      ]}
                    >
                      Decline
                    </Text>
                  </Pressable>
                </View>
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Pressable
                  onPress={() => setDemoHearted((h) => !h)}
                  style={styles.likePill}
                >
                  <Heart
                    size={12}
                    color={demoHearted ? colors.dangerText : colors.muted}
                    fill={demoHearted ? colors.dangerText : 'transparent'}
                  />
                  <Text style={styles.metaText}>{demoHearted ? '9 likes' : '8 likes'}</Text>
                </Pressable>
                <Pressable onPress={() => setPreviewMode('selfie')}>
                  <Text style={styles.switchLink}>Try Selfie Finder →</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              <View style={styles.demoRow}>
                {DEMO_GUESTS.map((guest) => {
                  const active = guest.id === selectedDemo;
                  return (
                    <Pressable
                      key={guest.id}
                      onPress={() => setSelectedDemo(guest.id)}
                      style={[
                        styles.demoPill,
                        active && { borderColor: guest.accent, backgroundColor: guest.tone },
                      ]}
                    >
                      <Text style={styles.demoName}>{guest.name}</Text>
                      <Text style={styles.demoRole}>{guest.role}</Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={[ui.well, styles.demoSummary]}>
                <View style={styles.demoStatRow}>
                  <Lock size={14} color={colors.accent} />
                  <Text style={styles.demoSummaryTitle}>
                    Found {activeGuest.matches} photos for {activeGuest.name}
                  </Text>
                </View>
                <View style={styles.demoChecks}>
                  <View style={styles.checkItem}>
                    <Check size={12} color={colors.emeraldText} />
                    <Text style={styles.checkText}>Only your photos appear — clutter skipped</Text>
                  </View>
                  <View style={styles.checkItem}>
                    <Check size={12} color={colors.emeraldText} />
                    <Text style={styles.checkText}>Save originals to Photos or react in group chat</Text>
                  </View>
                </View>
              </View>
            </View>
          )}
        </View>

        {/* Glance Feature Tiles */}
        <View style={styles.featureGrid}>
          {[
            { icon: Users, title: 'One Group Chat', sub: 'Plans & photos together' },
            { icon: PartyPopper, title: 'Party RSVPs', sub: 'Reply in one tap' },
            { icon: ScanFace, title: 'Selfie Finder', sub: 'Pull only your shots' },
            { icon: MapPin, title: 'Venue Maps', sub: 'Directions & likes' },
          ].map(({ icon: Icon, title, sub }) => (
            <View key={title} style={[ui.card, styles.featureCard]}>
              <Icon size={16} color={colors.accent} />
              <Text style={styles.statTitle}>{title}</Text>
              <Text style={styles.statSub}>{sub}</Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  heroBlock: {
    gap: 11,
    paddingTop: 6,
  },
  kickerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.accent,
  },
  heroTitle: {
    fontSize: 27,
    fontWeight: '800',
    color: colors.ink,
    letterSpacing: -0.7,
    lineHeight: 32,
  },
  heroSub: {
    fontSize: 14,
    color: colors.muted,
    lineHeight: 20,
  },
  heroCtas: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 4,
  },
  guestCard: {
    padding: 16,
    gap: 12,
  },
  guestHead: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  qrBadge: {
    width: 42,
    height: 42,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.stone50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardHeading: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.3,
  },
  cardDesc: {
    fontSize: 12,
    color: colors.muted,
    lineHeight: 17,
  },
  codeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  codeInput: {
    flex: 1,
    fontFamily: monoFont,
    letterSpacing: 0.6,
  },
  errText: {
    color: colors.dangerText,
    fontSize: 12,
  },
  previewCard: {
    padding: 16,
    gap: 12,
  },
  previewHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modeRow: {
    flexDirection: 'row',
    backgroundColor: colors.well,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 3,
    gap: 4,
  },
  modeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 7,
  },
  modeBtnActive: {
    backgroundColor: colors.ink,
  },
  modeText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSoft,
  },
  modeTextActive: {
    color: '#ffffff',
  },
  demoGroupBox: {
    padding: 14,
    gap: 8,
  },
  inviteHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  invitePill: {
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
  invitePillText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.accent,
  },
  inviteTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
  },
  metaText: {
    fontSize: 11,
    color: colors.muted,
  },
  rsvpRow: {
    gap: 6,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.borderSubtle,
  },
  rsvpText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSoft,
  },
  rsvpChip: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    backgroundColor: colors.surface,
  },
  rsvpChipActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  rsvpChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkSoft,
  },
  rsvpChipTextActive: {
    color: '#ffffff',
  },
  likePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: colors.surface,
  },
  switchLink: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.accent,
  },
  demoRow: {
    flexDirection: 'row',
    gap: 8,
  },
  demoPill: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    padding: 10,
    backgroundColor: colors.stone50,
  },
  demoName: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  demoRole: {
    fontSize: 11,
    color: colors.muted,
  },
  demoSummary: {
    padding: 12,
    gap: 8,
  },
  demoStatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  demoSummaryTitle: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.ink,
  },
  demoChecks: {
    gap: 4,
  },
  checkItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  checkText: {
    fontSize: 11,
    color: colors.muted,
  },
  featureGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  featureCard: {
    width: '48.5%',
    padding: 13,
    gap: 4,
  },
  statTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  statSub: {
    fontSize: 11,
    color: colors.muted,
  },
});
