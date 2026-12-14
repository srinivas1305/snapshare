import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowRight, Sparkles } from 'lucide-react-native';
import { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { FaceReticleOverlay } from '@/components/FaceReticleOverlay';
import { useAuth } from '@/contexts/AuthContext';
import { colors, monoFont, ui } from '@/theme';

const weddingCoupleImg = require('../assets/showcase/wedding-couple.jpg');

export default function LoginScreen() {
  const { login } = useAuth();
  const router = useRouter();
  const { redirect } = useLocalSearchParams<{ redirect?: string }>();
  const target =
    typeof redirect === 'string' && redirect.startsWith('/') && !redirect.startsWith('//')
      ? redirect
      : '/(tabs)/studio';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await login(email.trim(), password);
      router.replace(target as never);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={ui.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={[ui.card, styles.showcaseCard]}>
          <Image source={weddingCoupleImg} style={styles.showcaseImg} resizeMode="cover" />
          <FaceReticleOverlay rect={{ leftPct: 33, topPct: 14, widthPct: 16, heightPct: 28 }} />
          <View style={styles.showcaseStrip}>
            <Sparkles size={12} color="#FF9B71" />
            <Text style={styles.showcaseTxt}>Private groups, party RSVPs &amp; AI selfie finder</Text>
          </View>
        </View>
        <View style={[ui.card, styles.card]}>
          <View style={styles.head}>
            <Text style={ui.kicker}>Photographer Studio</Text>
            <Text style={styles.title}>Sign in</Text>
            <Text style={styles.subtitle}>
              Access your occasions, uploads, Smart Albums, and team invitations.
            </Text>
          </View>

          <View style={styles.form}>
            <View>
              <Text style={ui.label}>Email</Text>
              <TextInput
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="studio@example.com"
                placeholderTextColor={colors.subtle}
                style={ui.input}
              />
            </View>

            <View>
              <Text style={ui.label}>Password</Text>
              <TextInput
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                placeholder="Your password"
                placeholderTextColor={colors.subtle}
                style={ui.input}
              />
            </View>

            {error && (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{error}</Text>
              </View>
            )}

            <Pressable
              disabled={submitting || !email.trim() || !password}
              onPress={() => void handleSubmit()}
              style={ui.btnPrimary}
            >
              {submitting ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Text style={ui.btnPrimaryText}>Sign in</Text>
                  <ArrowRight size={15} color="#fff" />
                </>
              )}
            </Pressable>
          </View>

          <Pressable
            onPress={() =>
              router.replace(
                redirect ? (`/register?redirect=${encodeURIComponent(redirect)}` as never) : '/register'
              )
            }
            style={styles.foot}
          >
            <Text style={styles.footText}>
              New to SnapShare? <Text style={styles.footLink}>Create an account</Text>
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 16,
    gap: 14,
  },
  showcaseCard: {
    overflow: 'hidden',
    position: 'relative',
  },
  showcaseImg: {
    width: '100%',
    height: 150,
  },
  showcaseStrip: {
    backgroundColor: '#0a0a0a',
    paddingHorizontal: 14,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  showcaseTxt: {
    color: '#e5e5e5',
    fontSize: 11,
    fontFamily: monoFont,
    flex: 1,
  },
  card: {
    padding: 20,
    gap: 18,
  },
  head: {
    gap: 4,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.ink,
  },
  subtitle: {
    fontSize: 12,
    color: colors.muted,
    lineHeight: 18,
  },
  form: {
    gap: 14,
  },
  errorBox: {
    backgroundColor: colors.dangerBg,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: 9,
    padding: 10,
  },
  errorText: {
    color: colors.dangerText,
    fontSize: 12,
  },
  foot: {
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    alignItems: 'center',
  },
  footText: {
    fontSize: 12,
    color: colors.muted,
  },
  footLink: {
    color: colors.ink,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
});
