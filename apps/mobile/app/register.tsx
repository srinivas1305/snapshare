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

const selfieScanImg = require('../assets/showcase/selfie-scan.jpg');

export default function RegisterScreen() {
  const { register } = useAuth();
  const router = useRouter();
  const { redirect } = useLocalSearchParams<{ redirect?: string }>();
  const target =
    typeof redirect === 'string' && redirect.startsWith('/') && !redirect.startsWith('//')
      ? redirect
      : '/(tabs)/studio';

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await register(name.trim(), email.trim(), password);
      router.replace(target as never);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register');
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
          <Image source={selfieScanImg} style={styles.showcaseImg} resizeMode="cover" />
          <FaceReticleOverlay rect={{ leftPct: 37, topPct: 16, widthPct: 24, heightPct: 34 }} />
          <View style={styles.showcaseStrip}>
            <Sparkles size={12} color="#FF9B71" />
            <Text style={styles.showcaseTxt}>2-second selfie scan · Only your photos unlocked</Text>
          </View>
        </View>
        <View style={[ui.card, styles.card]}>
          <View style={styles.head}>
            <Text style={ui.kicker}>SnapShare Studio & Guest Access</Text>
            <Text style={styles.title}>Create account</Text>
            <Text style={styles.subtitle}>
              Manage event galleries, request to join occasion groups, or collaborate with a photography team.
            </Text>
          </View>

          <View style={styles.form}>
            <View>
              <Text style={ui.label}>Full Name</Text>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="Aarav Studio or Guest Name"
                placeholderTextColor={colors.subtle}
                style={ui.input}
              />
            </View>

            <View>
              <Text style={ui.label}>Email</Text>
              <TextInput
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="you@example.com"
                placeholderTextColor={colors.subtle}
                style={ui.input}
              />
            </View>

            <View>
              <Text style={ui.label}>Password (min 6 chars)</Text>
              <TextInput
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                placeholder="Create a strong password"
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
              disabled={submitting || !name.trim() || !email.trim() || password.length < 6}
              onPress={() => void handleSubmit()}
              style={ui.btnPrimary}
            >
              {submitting ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Text style={ui.btnPrimaryText}>Create account</Text>
                  <ArrowRight size={15} color="#fff" />
                </>
              )}
            </Pressable>
          </View>

          <Pressable
            onPress={() =>
              router.replace(
                redirect ? (`/login?redirect=${encodeURIComponent(redirect)}` as never) : '/login'
              )
            }
            style={styles.foot}
          >
            <Text style={styles.footText}>
              Already registered? <Text style={styles.footLink}>Sign in</Text>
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
