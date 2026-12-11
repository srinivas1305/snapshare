import { useRouter } from 'expo-router';
import { ArrowRight, Check, Lock, QrCode, ScanLine } from 'lucide-react-native';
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
  { id: 'ananya', name: 'Ananya', role: 'Maid of Honor', matches: 3, tone: '#ede9fe', accent: '#4c1d95' },
] as const;

export default function ExploreScreen() {
  const { user } = useAuth();
  const router = useRouter();
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [selectedDemo, setSelectedDemo] = useState<(typeof DEMO_GUESTS)[number]['id']>('riya');

  const handleOpenGallery = () => {
    const dest = parseSnapShareInput(code);
    if (!dest) {
      setCodeError('Enter an 8-character gallery access code or paste a SnapShare invite link.');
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
        <View style={styles.heroBlock}>
          <View style={styles.kickerPill}>
            <View style={styles.liveDot} />
            <Text style={ui.kicker}>SNAPSHARE · STUDIO & EVENT DELIVERY</Text>
          </View>
          <Text style={styles.heroTitle}>
            One QR code for guests to find every photo they are in.
          </Text>
          <Text style={styles.heroSub}>
            Upload full-resolution event galleries in bulk, index guests automatically with server-side InsightFace AI, and deliver private face-matched packs directly.
          </Text>

          <View style={styles.heroCtas}>
            <Pressable
              onPress={() => router.push(user ? '/(tabs)/studio' : '/login')}
              style={[ui.btnPrimary, { flex: 1 }]}
            >
              <Text style={ui.btnPrimaryText}>
                {user ? 'Open Studio Dashboard' : 'Studio Sign in'}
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

        {/* Guest Access Card (mirrors HomePage guest access panel) */}
        <View style={[ui.card, styles.guestCard]}>
          <View style={styles.guestHead}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={ui.kicker}>Guest Access</Text>
              <Text style={styles.cardHeading}>Enter your gallery access code</Text>
              <Text style={styles.cardDesc}>
                Scan the venue QR code or enter the code shared by your photographer to unlock matched photos.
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
              placeholder="E.G. A7K9M2P4 or group invite link"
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

        {/* Interactive Selfie Match Preview (mirrors HomePage interactive showcase) */}
        <View style={[ui.card, styles.previewCard]}>
          <View style={styles.previewHead}>
            <Text style={ui.kicker}>Live Workspace Preview</Text>
            <View style={ui.badgeMono}>
              <View style={styles.liveDot} />
              <Text style={ui.badgeMonoText}>ARCFACE 512-D</Text>
            </View>
          </View>
          <Text style={styles.cardHeading}>Pick a guest to see private face matching</Text>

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
                Unlocked {activeGuest.matches} of 6 event photos for {activeGuest.name}
              </Text>
            </View>
            <View style={styles.demoChecks}>
              <View style={styles.checkItem}>
                <Check size={12} color={colors.emeraldText} />
                <Text style={styles.checkText}>Unmatched guests hidden automatically</Text>
              </View>
              <View style={styles.checkItem}>
                <Check size={12} color={colors.emeraldText} />
                <Text style={styles.checkText}>Full-res Camera Roll save & group chat</Text>
              </View>
            </View>
          </View>
        </View>

        <View style={styles.statsRow}>
          <View style={[ui.card, styles.statCard]}>
            <Text style={styles.statTitle}>512-d ArcFace</Text>
            <Text style={styles.statSub}>Server pgvector search</Text>
          </View>
          <View style={[ui.card, styles.statCard]}>
            <Text style={styles.statTitle}>Uncompressed</Text>
            <Text style={styles.statSub}>Originals saved natively</Text>
          </View>
          <View style={[ui.card, styles.statCard]}>
            <Text style={styles.statTitle}>HMAC-Scoped</Text>
            <Text style={styles.statSub}>Private guest packs</Text>
          </View>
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
    fontSize: 28,
    fontWeight: '800',
    color: colors.ink,
    letterSpacing: -0.8,
    lineHeight: 33,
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
    padding: 18,
    gap: 14,
  },
  guestHead: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  qrBadge: {
    width: 44,
    height: 44,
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
    lineHeight: 18,
  },
  codeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  codeInput: {
    flex: 1,
    fontFamily: monoFont,
    letterSpacing: 0.8,
  },
  errText: {
    color: colors.dangerText,
    fontSize: 12,
  },
  previewCard: {
    padding: 18,
    gap: 12,
  },
  previewHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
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
  statsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  statCard: {
    flex: 1,
    padding: 12,
    gap: 3,
  },
  statTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.ink,
  },
  statSub: {
    fontSize: 10,
    color: colors.muted,
  },
});
