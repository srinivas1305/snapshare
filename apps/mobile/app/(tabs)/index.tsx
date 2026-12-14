import { useRouter } from 'expo-router';
import {
  ArrowRight,
  Calendar,
  Check,
  Heart,
  Image as ImageIcon,
  Lock,
  MapPin,
  MessageCircle,
  PartyPopper,
  QrCode,
  ScanFace,
  ScanLine,
  Sparkles,
  Users,
} from 'lucide-react-native';
import { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import BrandHeader from '@/components/BrandHeader';
import { useAuth } from '@/contexts/AuthContext';
import { destinationToHref, parseSnapShareInput } from '@/lib/deepLinks';
import { colors, monoFont, ui } from '@/theme';

const weddingCoupleImg = require('../../assets/showcase/wedding-couple.jpg');
const familyGatheringImg = require('../../assets/showcase/family-gathering.jpg');
const friendsPartyImg = require('../../assets/showcase/friends-party.jpg');
const sangeetDanceImg = require('../../assets/showcase/sangeet-dance.jpg');
const groomToastImg = require('../../assets/showcase/groom-toast.jpg');
const receptionCandlesImg = require('../../assets/showcase/reception-candles.jpg');
const selfieScanImg = require('../../assets/showcase/selfie-scan.jpg');
const avatarRiyaImg = require('../../assets/showcase/avatar-riya.jpg');
const avatarKabirImg = require('../../assets/showcase/avatar-kabir.jpg');
const avatarAnanyaImg = require('../../assets/showcase/avatar-ananya.jpg');

const HERO_MOMENTS = [
  { title: 'Couple Weddings', sub: 'QR & selfie albums', source: weddingCoupleImg, isFaceScan: false },
  { title: 'Family Gatherings', sub: 'Shared family memories', source: familyGatheringImg, isFaceScan: false },
  { title: 'Group Parties', sub: 'Chat & live RSVPs', source: friendsPartyImg, isFaceScan: false },
  { title: 'AI Face Search', sub: 'Selfie unlocks your photos', source: selfieScanImg, isFaceScan: true },
] as const;

const DEMO_GUESTS = [
  {
    id: 'riya',
    name: 'Riya',
    role: 'Bride',
    matches: 3,
    avatar: avatarRiyaImg,
    preview: [weddingCoupleImg, sangeetDanceImg, familyGatheringImg],
    tone: '#fde7dc',
    accent: '#c2410c',
  },
  {
    id: 'kabir',
    name: 'Kabir',
    role: 'Groom',
    matches: 3,
    avatar: avatarKabirImg,
    preview: [weddingCoupleImg, groomToastImg, sangeetDanceImg],
    tone: '#e6ece8',
    accent: '#1f2937',
  },
  {
    id: 'ananya',
    name: 'Ananya',
    role: 'Friend',
    matches: 3,
    avatar: avatarAnanyaImg,
    preview: [friendsPartyImg, sangeetDanceImg, familyGatheringImg],
    tone: '#ede9fe',
    accent: '#4c1d95',
  },
] as const;

export default function ExploreScreen() {
  const { user } = useAuth();
  const router = useRouter();
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<'group' | 'selfie' | 'delivery'>('group');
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
        {/* Grand Editorial Hero */}
        <View style={styles.heroBlock}>
          <View style={styles.kickerBadge}>
            <Sparkles size={12} color={colors.accent} />
            <Text style={styles.kickerText}>Groups · Party Invites · AI Face Search</Text>
          </View>
          <Text style={styles.heroTitle}>
            Every Moment Shared.{'\n'}
            <Text style={{ color: colors.accent }}>Every Face Found.</Text>
          </Text>
          <Text style={styles.heroSub}>
            One private place for your group chat, RSVP party invites, venue maps, and instant
            selfie photo discovery.
          </Text>

          <View style={styles.heroCtas}>
            <Pressable
              onPress={() => router.push(user ? '/(tabs)/studio' : '/login')}
              style={[ui.btnPrimary, { flex: 1 }]}
            >
              <Text style={ui.btnPrimaryText}>
                {user ? 'Open Workspace' : 'Get Started'}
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

        {/* Visual Moments Photo Strip */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.momentsStrip}
        >
          {HERO_MOMENTS.map((item) => (
            <View key={item.title} style={styles.momentCard}>
              <Image source={item.source} style={styles.momentImg} resizeMode="cover" />
              {item.isFaceScan && (
                <>
                  <View style={styles.faceReticle} pointerEvents="none" />
                  <View style={styles.matchChip}>
                    <ScanFace size={10} color="#fbbf24" />
                    <Text style={styles.matchChipText}>99% Match</Text>
                  </View>
                </>
              )}
              <View style={styles.momentOverlay}>
                <Text style={styles.momentTitle}>{item.title}</Text>
                <Text style={styles.momentSub}>{item.sub}</Text>
              </View>
            </View>
          ))}
        </ScrollView>

        {/* Spotlight Quick-Open Bar */}
        <View style={[ui.card, styles.guestCard]}>
          <View style={styles.guestHead}>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={ui.kicker}>Instant Access</Text>
              <Text style={styles.cardHeading}>Enter an event code or invite link</Text>
            </View>
            <View style={styles.qrBadge}>
              <QrCode size={20} color={colors.ink} />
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

        {/* Interactive 3-Tab Live App Showcase */}
        <View style={[ui.card, styles.showcaseCard]}>
          <View style={styles.showcaseChrome}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <View style={styles.chromeDot} />
              <View style={styles.chromeDot} />
              <View style={styles.chromeDot} />
              <Text style={styles.chromeLabel}>Live Interactive Preview</Text>
            </View>
          </View>

          <View style={{ padding: 14, gap: 12 }}>
            <View style={styles.modeRow}>
              <Pressable
                onPress={() => setPreviewMode('group')}
                style={[styles.modeBtn, previewMode === 'group' && styles.modeBtnActive]}
              >
                <MessageCircle
                  size={12}
                  color={previewMode === 'group' ? '#ffffff' : colors.inkSoft}
                />
                <Text style={[styles.modeText, previewMode === 'group' && styles.modeTextActive]}>
                  Group Invite
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setPreviewMode('selfie')}
                style={[styles.modeBtn, previewMode === 'selfie' && styles.modeBtnActive]}
              >
                <ScanFace
                  size={12}
                  color={previewMode === 'selfie' ? '#ffffff' : colors.inkSoft}
                />
                <Text style={[styles.modeText, previewMode === 'selfie' && styles.modeTextActive]}>
                  Selfie AI
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setPreviewMode('delivery')}
                style={[styles.modeBtn, previewMode === 'delivery' && styles.modeBtnActive]}
              >
                <ImageIcon
                  size={12}
                  color={previewMode === 'delivery' ? '#ffffff' : colors.inkSoft}
                />
                <Text
                  style={[styles.modeText, previewMode === 'delivery' && styles.modeTextActive]}
                >
                  Gallery
                </Text>
              </Pressable>
            </View>

            {previewMode === 'group' && (
              <View style={[ui.well, { overflow: 'hidden' }]}>
                <Image source={friendsPartyImg} style={styles.partyBanner} resizeMode="cover" />
                <View style={{ padding: 14, gap: 8 }}>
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
                        style={[styles.rsvpChip, demoRsvp === 'ACCEPTED' && styles.rsvpChipActive]}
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
                        style={[styles.rsvpChip, demoRsvp === 'DECLINED' && styles.rsvpChipActive]}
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

                  <View
                    style={{
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <Pressable onPress={() => setDemoHearted((h) => !h)} style={styles.likePill}>
                      <Heart
                        size={12}
                        color={demoHearted ? colors.dangerText : colors.muted}
                        fill={demoHearted ? colors.dangerText : 'transparent'}
                      />
                      <Text style={styles.metaText}>{demoHearted ? '9 likes' : '8 likes'}</Text>
                    </Pressable>
                    <Pressable onPress={() => setPreviewMode('selfie')}>
                      <Text style={styles.switchLink}>Try Selfie AI →</Text>
                    </Pressable>
                  </View>
                </View>
              </View>
            )}

            {previewMode === 'selfie' && (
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
                        <Image source={guest.avatar} style={styles.demoAvatar} />
                        <Text style={styles.demoName}>{guest.name}</Text>
                        <Text style={styles.demoRole}>{guest.role}</Text>
                      </Pressable>
                    );
                  })}
                </View>

                <View style={styles.matchedRow}>
                  {activeGuest.preview.map((src, idx) => (
                    <Image
                      key={idx}
                      source={src}
                      style={styles.matchedThumb}
                      resizeMode="cover"
                    />
                  ))}
                </View>

                <View style={[ui.well, styles.demoSummary]}>
                  <View style={styles.demoStatRow}>
                    <Lock size={14} color={colors.accent} />
                    <Text style={styles.demoSummaryTitle}>
                      Unlocked {activeGuest.matches} matched photos for {activeGuest.name}
                    </Text>
                  </View>
                  <View style={styles.demoChecks}>
                    <View style={styles.checkItem}>
                      <Check size={12} color={colors.emeraldText} />
                      <Text style={styles.checkText}>Only your photos appear — clutter skipped</Text>
                    </View>
                    <View style={styles.checkItem}>
                      <Check size={12} color={colors.emeraldText} />
                      <Text style={styles.checkText}>Save full-res photos directly to Camera Roll</Text>
                    </View>
                  </View>
                </View>
              </View>
            )}

            {previewMode === 'delivery' && (
              <View style={[ui.well, styles.demoGroupBox]}>
                <Text style={ui.kicker}>Custom Branded Delivery</Text>
                <Text style={styles.inviteTitle}>Riya &amp; Kabir Reception</Text>
                <View style={styles.matchedRow}>
                  <Image source={weddingCoupleImg} style={styles.matchedThumb} resizeMode="cover" />
                  <Image source={familyGatheringImg} style={styles.matchedThumb} resizeMode="cover" />
                  <Image source={receptionCandlesImg} style={styles.matchedThumb} resizeMode="cover" />
                </View>
                <Text style={styles.cardDesc}>
                  Smart People Albums, pinned venue directions in Google Maps, auto-expiry control,
                  and WhatsApp / Email photo pack sharing.
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
                  <View style={ui.badgeMono}>
                    <Text style={ui.badgeMonoText}>480 High-Res</Text>
                  </View>
                  <View style={ui.badgeMono}>
                    <Text style={ui.badgeMonoText}>Live Slideshow</Text>
                  </View>
                  <View style={ui.badgeMono}>
                    <Text style={ui.badgeMonoText}>Maps Pinned</Text>
                  </View>
                </View>
              </View>
            )}
          </View>
        </View>

        {/* High-Contrast Dark 3-Step Strip */}
        <View style={styles.darkBand}>
          <Text style={styles.darkKicker}>HOW IT WORKS</Text>
          <Text style={styles.darkTitle}>From invite to photo delivery in 3 steps.</Text>
          <View style={styles.darkSteps}>
            {[
              { step: '01', label: 'Start a Group or Event with chat & venue map' },
              { step: '02', label: 'Invite friends & upload full-res photos together' },
              { step: '03', label: 'RSVP in chat, match faces via selfie & download' },
            ].map((s) => (
              <View key={s.step} style={styles.darkStepRow}>
                <Text style={styles.darkStepNum}>{s.step}</Text>
                <Text style={styles.darkStepText}>{s.label}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* Feature Glance Grid */}
        <View style={styles.featureGrid}>
          {[
            { icon: Users, title: 'One Group Chat', sub: 'Plans & albums together' },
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
    gap: 12,
    paddingTop: 6,
  },
  kickerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  kickerText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkSoft,
  },
  heroTitle: {
    fontSize: 30,
    fontWeight: '800',
    color: colors.ink,
    letterSpacing: -0.9,
    lineHeight: 35,
  },
  heroSub: {
    fontSize: 14,
    color: colors.muted,
    lineHeight: 20,
  },
  heroCtas: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 2,
  },
  momentsStrip: {
    gap: 10,
    paddingVertical: 2,
  },
  momentCard: {
    width: 196,
    height: 132,
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.well,
  },
  momentImg: {
    width: '100%',
    height: '100%',
  },
  momentOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: 'rgba(10, 10, 10, 0.58)',
  },
  faceReticle: {
    position: 'absolute',
    left: '40%',
    top: '26%',
    width: '26%',
    height: '42%',
    borderWidth: 1.5,
    borderColor: '#ffffff',
    borderRadius: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  matchChip: {
    position: 'absolute',
    top: 8,
    right: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(10, 10, 10, 0.85)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  matchChipText: {
    fontSize: 9,
    fontFamily: monoFont,
    fontWeight: '700',
    color: '#ffffff',
  },
  momentTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#ffffff',
  },
  momentSub: {
    fontSize: 10,
    color: '#e5e5e5',
  },
  guestCard: {
    padding: 15,
    gap: 10,
  },
  guestHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  qrBadge: {
    width: 38,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.stone50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardHeading: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.2,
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
  showcaseCard: {
    overflow: 'hidden',
  },
  showcaseChrome: {
    backgroundColor: colors.stone50,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  chromeDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.border,
  },
  chromeLabel: {
    fontSize: 11,
    fontFamily: monoFont,
    color: colors.muted,
    marginLeft: 4,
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
    gap: 5,
    paddingVertical: 8,
    borderRadius: 7,
  },
  modeBtnActive: {
    backgroundColor: colors.ink,
  },
  modeText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkSoft,
  },
  modeTextActive: {
    color: '#ffffff',
  },
  partyBanner: {
    width: '100%',
    height: 128,
    backgroundColor: colors.well,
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
    padding: 8,
    alignItems: 'center',
    backgroundColor: colors.stone50,
    gap: 3,
  },
  demoAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
  },
  demoName: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.ink,
  },
  demoRole: {
    fontSize: 10,
    color: colors.muted,
  },
  matchedRow: {
    flexDirection: 'row',
    gap: 6,
  },
  matchedThumb: {
    flex: 1,
    height: 74,
    borderRadius: 9,
    backgroundColor: colors.well,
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
  darkBand: {
    backgroundColor: '#0a0a0a',
    borderRadius: 16,
    padding: 18,
    gap: 10,
  },
  darkKicker: {
    fontSize: 10,
    fontFamily: monoFont,
    letterSpacing: 1.4,
    color: '#fbbf24',
  },
  darkTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: -0.4,
  },
  darkSteps: {
    gap: 8,
    marginTop: 2,
  },
  darkStepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 10,
    padding: 10,
  },
  darkStepNum: {
    fontSize: 11,
    fontFamily: monoFont,
    color: '#fbbf24',
    fontWeight: '700',
  },
  darkStepText: {
    flex: 1,
    fontSize: 12,
    color: '#e5e5e5',
    lineHeight: 17,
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
