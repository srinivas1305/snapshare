import { useRouter } from 'expo-router';
import { LogOut, ShieldCheck, Trash2, User } from 'lucide-react-native';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import BrandHeader from '@/components/BrandHeader';
import { useAuth } from '@/contexts/AuthContext';
import { resolveApiBaseUrl } from '@/lib/api';
import { colors, monoFont, ui } from '@/theme';

export default function AccountScreen() {
  const { user, logout, deleteAccount } = useAuth();
  const router = useRouter();
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handleConfirmDelete = async () => {
    if (!confirmPassword.trim()) {
      setDeleteError('Enter your password to confirm deletion.');
      return;
    }
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteAccount(confirmPassword);
      setDeleteModalOpen(false);
      setConfirmPassword('');
      Alert.alert('Account deleted', 'Your account and owned event data have been deleted.');
      router.replace('/(tabs)');
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Unable to delete account');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <SafeAreaView style={ui.screen} edges={['top']}>
      <BrandHeader />
      <ScrollView contentContainerStyle={ui.scrollContent}>
        <Text style={styles.title}>Account & Privacy</Text>

        {user ? (
          <View style={[ui.card, styles.card]}>
            <View style={styles.userRow}>
              <View style={styles.avatar}>
                <User size={20} color="#ffffff" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.userName}>{user.name}</Text>
                <Text style={styles.userEmail}>{user.email}</Text>
              </View>
            </View>

            <Pressable
              onPress={() => {
                void logout().then(() => router.replace('/(tabs)'));
              }}
              style={ui.btnSecondary}
            >
              <LogOut size={15} color={colors.ink} />
              <Text style={ui.btnSecondaryText}>Sign out</Text>
            </Pressable>
          </View>
        ) : (
          <View style={[ui.card, styles.card]}>
            <Text style={styles.cardHeading}>Guest Mode Active</Text>
            <Text style={styles.bodyText}>
              You can scan QR codes and unlock face-matched event galleries without an account. Sign in to manage studio occasions or join groups.
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable onPress={() => router.push('/login')} style={[ui.btnPrimary, { flex: 1 }]}>
                <Text style={ui.btnPrimaryText}>Sign in</Text>
              </Pressable>
              <Pressable onPress={() => router.push('/register')} style={[ui.btnSecondary, { flex: 1 }]}>
                <Text style={ui.btnSecondaryText}>Register</Text>
              </Pressable>
            </View>
          </View>
        )}

        <View style={[ui.card, styles.card]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={17} color={colors.emeraldText} />
            <Text style={styles.cardHeading}>Face Privacy & Retention</Text>
          </View>
          <Text style={styles.bodyText}>
            Guest selfies are processed strictly to match your photos inside an event gallery. Occasion photos and extracted face vectors expire automatically after the host&rsquo;s chosen duration.
          </Text>
          <View style={ui.well}>
            <View style={{ padding: 10 }}>
              <Text style={ui.kicker}>Connected API Server</Text>
              <Text style={styles.apiText} numberOfLines={1}>
                {resolveApiBaseUrl()}
              </Text>
            </View>
          </View>
        </View>

        {user && (
          <View style={[ui.card, styles.card, { borderColor: colors.dangerBorder }]}>
            <Text style={[styles.cardHeading, { color: colors.dangerText }]}>Delete Account</Text>
            <Text style={styles.bodyText}>
              Permanently deletes your profile, owned occasions, uploaded photos, and team links. This action cannot be undone.
            </Text>
            <Pressable onPress={() => setDeleteModalOpen(true)} style={ui.btnDanger}>
              <Trash2 size={14} color={colors.dangerText} />
              <Text style={ui.btnDangerText}>Delete My Account</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>

      <Modal
        visible={deleteModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setDeleteModalOpen(false)}
      >
        <View style={styles.backdrop}>
          <View style={[ui.card, styles.modalCard]}>
            <Text style={styles.cardHeading}>Confirm Permanent Account Deletion</Text>
            <Text style={styles.bodyText}>
              Enter your current password to permanently remove your account and all owned galleries.
            </Text>
            <TextInput
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              secureTextEntry
              placeholder="Current password"
              placeholderTextColor={colors.subtle}
              style={ui.input}
            />
            {deleteError && <Text style={styles.errText}>{deleteError}</Text>}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable
                onPress={() => {
                  setDeleteModalOpen(false);
                  setConfirmPassword('');
                  setDeleteError(null);
                }}
                style={[ui.btnSecondary, { flex: 1 }]}
              >
                <Text style={ui.btnSecondaryText}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={deleting}
                onPress={() => void handleConfirmDelete()}
                style={[ui.btnDanger, { flex: 1, backgroundColor: colors.dangerBg }]}
              >
                {deleting ? (
                  <ActivityIndicator size="small" color={colors.dangerText} />
                ) : (
                  <Text style={ui.btnDangerText}>Delete Forever</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.ink,
    letterSpacing: -0.5,
  },
  card: {
    padding: 16,
    gap: 12,
  },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  userName: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.ink,
  },
  userEmail: {
    fontSize: 12,
    color: colors.muted,
  },
  cardHeading: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
  },
  bodyText: {
    fontSize: 12,
    color: colors.muted,
    lineHeight: 18,
  },
  apiText: {
    fontSize: 11,
    fontFamily: monoFont,
    color: colors.inkSoft,
    marginTop: 2,
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    padding: 18,
    gap: 12,
  },
  errText: {
    color: colors.dangerText,
    fontSize: 12,
  },
});
