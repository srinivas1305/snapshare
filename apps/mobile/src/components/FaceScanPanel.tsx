import type {
  FaceMatchResponse,
  MatchedPhotoItem,
  PhotoReactionSummary,
} from '@snapshare/api-client';
import { SENSITIVITY_OPTIONS, type SensitivityLevel } from '@snapshare/shared';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import {
  Camera,
  Check,
  Download,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Lock,
  Mail,
  ScanFace,
  Send,
  Share2,
  Sparkles,
} from 'lucide-react-native';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { FaceReticleOverlay, projectFaceBoxForCover } from '@/components/FaceReticleOverlay';
import PhotoLightboxModal from '@/components/PhotoLightboxModal';
import PhotoReactionsBar from '@/components/PhotoReactionsBar';
import { api, resolveMediaUrl, resolveWebBaseUrl, saveImageToDevice } from '@/lib/api';
import { colors, monoFont, ui } from '@/theme';

interface FaceScanPanelProps {
  accessCode: string;
  accentColor?: string;
  indexedPhotoCount: number;
  badgeLabel?: string;
  title?: string;
  description?: string;
  deliveryUseAuth?: boolean;
  onSharePhoto?: (photoId: string) => void;
}

interface NativeSelfieAsset {
  uri: string;
  name: string;
  type: string;
}

export default function FaceScanPanel({
  accessCode,
  accentColor = colors.ink,
  indexedPhotoCount,
  badgeLabel = 'Private Face-Matched Access',
  title = 'Find your photos with a quick selfie',
  description = "To protect every guest's privacy, only photos containing your matched face are unlocked for viewing and saving.",
  deliveryUseAuth = false,
  onSharePhoto,
}: FaceScanPanelProps) {
  const [sensitivity, setSensitivity] = useState<SensitivityLevel>('balanced');
  const [selfieAsset, setSelfieAsset] = useState<NativeSelfieAsset | null>(null);
  const [matching, setMatching] = useState(false);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [matchResult, setMatchResult] = useState<FaceMatchResponse | null>(null);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showFaceBoxes, setShowFaceBoxes] = useState(true);
  const [savingBatch, setSavingBatch] = useState(false);
  const [lightboxPhoto, setLightboxPhoto] = useState<MatchedPhotoItem | null>(null);
  const [reactionOverrides, setReactionOverrides] = useState<Record<string, PhotoReactionSummary>>({});
  const [reactingId, setReactingId] = useState<string | null>(null);

  const [recipientEmail, setRecipientEmail] = useState('');
  const [sendingPack, setSendingPack] = useState(false);
  const [packUrl, setPackUrl] = useState<string | null>(null);
  const [copiedPack, setCopiedPack] = useState(false);

  const matched = matchResult?.matches ?? [];

  const runMatch = async (asset: NativeSelfieAsset, level: SensitivityLevel) => {
    setMatching(true);
    setMatchError(null);
    setSelfieAsset(asset);
    try {
      const res = await api.faces.matchGuestSelfieImage({
        accessCode,
        file: asset,
        fileName: asset.name,
        sensitivity: level,
        useAuth: deliveryUseAuth,
      });
      setMatchResult(res);
      setSelectedIds(new Set(res.matches.map((m) => m.id)));
      setPackUrl(null);
    } catch (err) {
      setMatchError(err instanceof Error ? err.message : 'Face matching failed');
    } finally {
      setMatching(false);
    }
  };

  const pickSelfie = async (mode: 'camera' | 'library') => {
    try {
      if (mode === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          Alert.alert('Camera permission required', 'Allow camera access to take a quick selfie.');
          return;
        }
        const res = await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          cameraType: ImagePicker.CameraType.front,
          quality: 0.9,
        });
        if (!res.canceled && res.assets[0]) {
          const asset = res.assets[0];
          void runMatch(
            {
              uri: asset.uri,
              name: asset.fileName || 'selfie.jpg',
              type: asset.mimeType || 'image/jpeg',
            },
            sensitivity
          );
        }
        return;
      }

      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Photos permission required', 'Allow Photos access to choose a selfie.');
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.9,
      });
      if (!res.canceled && res.assets[0]) {
        const asset = res.assets[0];
        void runMatch(
          {
            uri: asset.uri,
            name: asset.fileName || 'selfie.jpg',
            type: asset.mimeType || 'image/jpeg',
          },
          sensitivity
        );
      }
    } catch (err) {
      Alert.alert('Unable to read selfie', err instanceof Error ? err.message : 'Please try again.');
    }
  };

  const handleSensitivityChange = (level: SensitivityLevel) => {
    setSensitivity(level);
    if (selfieAsset) {
      void runMatch(selfieAsset, level);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSaveSelected = async () => {
    if (!matchResult || selectedIds.size === 0) return;
    setSavingBatch(true);
    let saved = 0;
    try {
      for (const item of matched) {
        if (!selectedIds.has(item.id)) continue;
        const url = resolveMediaUrl(item.serveUrl, matchResult.matchToken);
        await saveImageToDevice(url, item.fileName);
        saved += 1;
      }
      Alert.alert('Saved', `${saved} matched photo${saved === 1 ? '' : 's'} saved to your device.`);
    } catch (err) {
      Alert.alert('Save paused', err instanceof Error ? err.message : 'Could not save all photos.');
    } finally {
      setSavingBatch(false);
    }
  };

  const handleToggleReaction = async (photoId: string, emoji: string) => {
    if (!matchResult && !deliveryUseAuth) return;
    setReactingId(photoId);
    try {
      const res = await api.photos.toggleReaction(
        photoId,
        { emoji, token: deliveryUseAuth ? undefined : matchResult?.matchToken },
        deliveryUseAuth
      );
      setReactionOverrides((prev) => ({ ...prev, [photoId]: res.summary }));
    } catch (err) {
      Alert.alert('Reaction failed', err instanceof Error ? err.message : 'Try again shortly');
    } finally {
      setReactingId(null);
    }
  };

  const handleCreatePack = async (channel: 'EMAIL' | 'WHATSAPP') => {
    if (!matchResult || selectedIds.size === 0) return;
    setSendingPack(true);
    try {
      const res = await api.delivery.create(
        accessCode,
        {
          channel,
          recipientEmail: recipientEmail.trim() || undefined,
          photoIds: Array.from(selectedIds),
          token: deliveryUseAuth ? undefined : matchResult.matchToken,
        },
        deliveryUseAuth
      );
      const fullUrl = res.deliveryUrl.startsWith('http')
        ? res.deliveryUrl
        : `${resolveWebBaseUrl()}/gallery/${accessCode}/delivery/${res.deliveryId}`;
      setPackUrl(fullUrl);
      if (channel === 'WHATSAPP') {
        const waTarget =
          res.whatsappUrl ||
          `https://wa.me/?text=${encodeURIComponent(`Here are my ${selectedIds.size} photos: ${fullUrl}`)}`;
        void Linking.openURL(waTarget);
      } else if (res.mailtoUrl) {
        void Linking.openURL(res.mailtoUrl);
      } else if (recipientEmail.trim()) {
        const subject = encodeURIComponent('Your SnapShare Event Photos');
        const body = encodeURIComponent(`View & save your photos: ${fullUrl}`);
        void Linking.openURL(`mailto:${recipientEmail.trim()}?subject=${subject}&body=${body}`);
      }
    } catch (err) {
      Alert.alert('Delivery failed', err instanceof Error ? err.message : 'Unable to create pack');
    } finally {
      setSendingPack(false);
    }
  };

  return (
    <View style={styles.container}>
      <View style={[ui.card, styles.scanCard]}>
        <View style={styles.badgeRow}>
          <Lock size={12} color={colors.accent} />
          <Text style={ui.kicker}>{badgeLabel}</Text>
        </View>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.desc}>{description}</Text>

        <View style={[ui.well, styles.metaWell]}>
          <ScanFace size={15} color={colors.inkSoft} />
          <Text style={styles.metaText}>
            {indexedPhotoCount} photos indexed with Face AI · Selfie stays private to match your frames
          </Text>
        </View>

        <View style={styles.sensBlock}>
          <Text style={ui.label}>Match Sensitivity</Text>
          <View style={styles.sensRow}>
            {SENSITIVITY_OPTIONS.map((opt) => {
              const active = sensitivity === opt.value;
              return (
                <Pressable
                  key={opt.value}
                  onPress={() => handleSensitivityChange(opt.value)}
                  style={[styles.sensPill, active && { backgroundColor: accentColor, borderColor: accentColor }]}
                >
                  <Text style={[styles.sensLabel, active && styles.sensLabelActive]}>
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.ctaRow}>
          <Pressable
            disabled={matching}
            onPress={() => void pickSelfie('camera')}
            style={[ui.btnPrimary, { flex: 1, backgroundColor: accentColor }]}
          >
            {matching ? <ActivityIndicator size="small" color="#fff" /> : <Camera size={16} color="#fff" />}
            <Text style={ui.btnPrimaryText}>{matching ? 'Matching...' : 'Take Selfie'}</Text>
          </Pressable>

          <Pressable
            disabled={matching}
            onPress={() => void pickSelfie('library')}
            style={[ui.btnSecondary, { flex: 1 }]}
          >
            <ImageIcon size={16} color={colors.ink} />
            <Text style={ui.btnSecondaryText}>Choose Photo</Text>
          </Pressable>
        </View>

        {selfieAsset && (
          <View style={styles.selfiePreviewRow}>
            <Image source={{ uri: selfieAsset.uri }} style={styles.selfieThumb} />
            <View style={{ flex: 1 }}>
              <Text style={styles.selfieTitle}>Last scanned selfie</Text>
              <Text style={styles.selfieSub}>
                {matching
                  ? 'Comparing against event faces...'
                  : `${matched.length} matching photo${matched.length === 1 ? '' : 's'} found`}
              </Text>
            </View>
          </View>
        )}

        {matchError && (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{matchError}</Text>
          </View>
        )}
      </View>

      {matchResult && (
        <View style={[ui.card, styles.resultsCard]}>
          <View style={styles.obsidianHead}>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <Sparkles size={12} color="#FF9B71" />
                <Text style={styles.obsidianKicker}>FACE RECOGNITION</Text>
              </View>
              <Text style={styles.obsidianTitle}>Your Matched Photos ({matched.length})</Text>
              <Text style={styles.obsidianSub}>Tap any frame to inspect or save</Text>
            </View>
            {matched.length > 0 && (
              <View style={{ alignItems: 'flex-end', gap: 6 }}>
                <Pressable
                  onPress={() => setShowFaceBoxes((prev) => !prev)}
                  style={styles.obsidianToggle}
                >
                  {showFaceBoxes ? <Eye size={12} color="#fff" /> : <EyeOff size={12} color="#a3a3a3" />}
                  <Text style={styles.obsidianToggleTxt}>Reticles</Text>
                </Pressable>
                <Pressable
                  disabled={savingBatch || selectedIds.size === 0}
                  onPress={() => void handleSaveSelected()}
                  style={styles.obsidianSaveBtn}
                >
                  {savingBatch ? (
                    <ActivityIndicator size="small" color="#171717" />
                  ) : (
                    <Download size={13} color="#171717" />
                  )}
                  <Text style={styles.obsidianSaveTxt}>Save ({selectedIds.size})</Text>
                </Pressable>
              </View>
            )}
          </View>

          {matched.length === 0 ? (
            <Text style={styles.noMatchesText}>
              No matching photos found at &ldquo;{sensitivity}&rdquo; level. Try switching sensitivity to &ldquo;Broad&rdquo; or taking a brighter front-facing selfie.
            </Text>
          ) : (
            <View style={styles.grid}>
              {matched.map((item) => {
                const selected = selectedIds.has(item.id);
                const thumbUrl = resolveMediaUrl(item.thumbnailUrl, matchResult.matchToken);
                const projected = projectFaceBoxForCover(
                  item.matchedFace,
                  item.width,
                  item.height,
                  1.4
                );
                return (
                  <View key={item.id} style={styles.photoCard}>
                    <Pressable
                      onPress={() => setLightboxPhoto(item)}
                      style={styles.thumbPress}
                    >
                      <Image source={{ uri: thumbUrl }} style={styles.gridThumb} resizeMode="cover" />
                      {showFaceBoxes && projected ? <FaceReticleOverlay rect={projected} /> : null}
                      <View style={styles.confBadge}>
                        <Text style={styles.confText}>{Math.round(item.confidence)}% match</Text>
                      </View>
                    </Pressable>
                    <View style={styles.photoCardFoot}>
                      <Pressable
                        onPress={() => toggleSelect(item.id)}
                        style={[styles.selectChip, selected && styles.selectChipActive]}
                      >
                        {selected && <Check size={11} color="#fff" />}
                        <Text style={[styles.selectChipText, selected && { color: '#fff' }]}>
                          {selected ? 'Selected' : 'Select'}
                        </Text>
                      </Pressable>
                      {onSharePhoto && (
                        <Pressable onPress={() => onSharePhoto(item.id)} style={{ padding: 4 }}>
                          <Share2 size={14} color={colors.muted} />
                        </Pressable>
                      )}
                    </View>
                    <View style={{ paddingHorizontal: 8, paddingBottom: 8 }}>
                      <PhotoReactionsBar
                        summary={reactionOverrides[item.id] ?? item.reactionSummary}
                        busy={reactingId === item.id}
                        showReactorsButton={deliveryUseAuth}
                        onToggle={(emoji) => void handleToggleReaction(item.id, emoji)}
                      />
                    </View>
                  </View>
                );
              })}
            </View>
          )}

          {matched.length > 0 && (
            <View style={[ui.well, styles.deliveryBox]}>
              <Text style={ui.kicker}>Save Permanent Pack & Share</Text>
              <TextInput
                value={recipientEmail}
                onChangeText={setRecipientEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                placeholder="Email for photo pack link (optional)"
                placeholderTextColor={colors.subtle}
                style={ui.input}
              />
              <View style={styles.packBtns}>
                <Pressable
                  disabled={sendingPack || selectedIds.size === 0}
                  onPress={() => void handleCreatePack('EMAIL')}
                  style={[ui.btnSecondary, { flex: 1 }]}
                >
                  <Mail size={14} color={colors.ink} />
                  <Text style={ui.btnSecondaryText}>Email Pack</Text>
                </Pressable>
                <Pressable
                  disabled={sendingPack || selectedIds.size === 0}
                  onPress={() => void handleCreatePack('WHATSAPP')}
                  style={[ui.btnSecondary, { flex: 1 }]}
                >
                  <Send size={14} color={colors.emeraldText} />
                  <Text style={ui.btnSecondaryText}>WhatsApp</Text>
                </Pressable>
              </View>
              {packUrl && (
                <Pressable
                  onPress={() => {
                    void Clipboard.setStringAsync(packUrl);
                    setCopiedPack(true);
                    setTimeout(() => setCopiedPack(false), 1800);
                  }}
                  style={styles.packLinkRow}
                >
                  <Text style={styles.packLinkText} numberOfLines={1}>
                    {packUrl}
                  </Text>
                  <Text style={styles.copyBadge}>{copiedPack ? 'Copied' : 'Copy'}</Text>
                </Pressable>
              )}
            </View>
          )}
        </View>
      )}

      {lightboxPhoto && matchResult && (
        <PhotoLightboxModal
          visible={Boolean(lightboxPhoto)}
          imageUrl={resolveMediaUrl(lightboxPhoto.serveUrl, matchResult.matchToken)}
          downloadUrl={resolveMediaUrl(lightboxPhoto.serveUrl, matchResult.matchToken)}
          fileName={lightboxPhoto.fileName}
          caption={`${Math.round(lightboxPhoto.confidence)}% face match`}
          photoWidth={lightboxPhoto.width}
          photoHeight={lightboxPhoto.height}
          faceBoxes={
            lightboxPhoto.matchedFace
              ? [
                  {
                    box: lightboxPhoto.matchedFace,
                    tone: 'accent',
                    label: `${Math.round(lightboxPhoto.confidence)}% match`,
                  },
                ]
              : undefined
          }
          reactionSummary={reactionOverrides[lightboxPhoto.id] ?? lightboxPhoto.reactionSummary}
          reactionBusy={reactingId === lightboxPhoto.id}
          showReactorsButton={deliveryUseAuth}
          onToggleReaction={(emoji) => void handleToggleReaction(lightboxPhoto.id, emoji)}
          onClose={() => setLightboxPhoto(null)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 16,
  },
  scanCard: {
    padding: 18,
    gap: 12,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.4,
  },
  desc: {
    fontSize: 13,
    color: colors.muted,
    lineHeight: 19,
  },
  metaWell: {
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  metaText: {
    flex: 1,
    fontSize: 11,
    color: colors.inkSoft,
    lineHeight: 16,
  },
  sensBlock: {
    gap: 4,
  },
  sensRow: {
    flexDirection: 'row',
    gap: 8,
  },
  sensPill: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 9,
    paddingVertical: 8,
    alignItems: 'center',
    backgroundColor: colors.surface,
  },
  sensLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSoft,
  },
  sensLabelActive: {
    color: '#ffffff',
  },
  ctaRow: {
    flexDirection: 'row',
    gap: 10,
  },
  selfiePreviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingTop: 4,
  },
  selfieThumb: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
  },
  selfieTitle: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.ink,
  },
  selfieSub: {
    fontSize: 11,
    color: colors.muted,
  },
  errorBox: {
    backgroundColor: colors.dangerBg,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: 10,
    padding: 10,
  },
  errorText: {
    color: colors.dangerText,
    fontSize: 12,
  },
  resultsCard: {
    padding: 16,
    gap: 14,
  },
  obsidianHead: {
    backgroundColor: '#0a0a0a',
    borderRadius: 12,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  obsidianKicker: {
    fontSize: 10,
    fontFamily: monoFont,
    letterSpacing: 1.2,
    color: '#FF9B71',
    fontWeight: '700',
  },
  obsidianTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#ffffff',
    marginTop: 2,
  },
  obsidianSub: {
    fontSize: 11,
    color: '#a3a3a3',
    marginTop: 2,
  },
  obsidianToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.12)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  obsidianToggleTxt: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '600',
  },
  obsidianSaveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#ffffff',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
  },
  obsidianSaveTxt: {
    color: '#171717',
    fontSize: 12,
    fontWeight: '700',
  },
  resultsHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  resultsTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.ink,
  },
  resultsSub: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 2,
  },
  noMatchesText: {
    fontSize: 13,
    color: colors.muted,
    lineHeight: 19,
  },
  grid: {
    gap: 12,
  },
  photoCard: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  thumbPress: {
    position: 'relative',
    aspectRatio: 1.4,
    backgroundColor: colors.well,
  },
  gridThumb: {
    width: '100%',
    height: '100%',
  },
  confBadge: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    backgroundColor: 'rgba(23,23,23,0.82)',
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  confText: {
    color: '#ffffff',
    fontSize: 10,
    fontFamily: monoFont,
    fontWeight: '700',
  },
  photoCardFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 8,
  },
  selectChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 7,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  selectChipActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  selectChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkSoft,
  },
  deliveryBox: {
    padding: 14,
    gap: 10,
  },
  packBtns: {
    flexDirection: 'row',
    gap: 8,
  },
  packLinkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  packLinkText: {
    flex: 1,
    fontSize: 11,
    fontFamily: monoFont,
    color: colors.inkSoft,
  },
  copyBadge: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.accent,
  },
});
