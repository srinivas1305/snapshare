import type { MatchedFaceBox, PhotoReactionSummary } from '@snapshare/api-client';
import { Download, Eye, EyeOff, Share2, Trash2, X } from 'lucide-react-native';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  type LayoutChangeEvent,
  Modal,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FaceReticleOverlay } from '@/components/FaceReticleOverlay';
import PhotoReactionsBar from '@/components/PhotoReactionsBar';
import { saveImageToDevice } from '@/lib/api';

export interface LightboxFaceBox {
  box: MatchedFaceBox;
  tone?: 'white' | 'accent';
  label?: string;
}

interface PhotoLightboxModalProps {
  visible: boolean;
  imageUrl: string;
  downloadUrl: string;
  fileName: string;
  shareUrl?: string;
  caption?: string;
  photoWidth?: number | null;
  photoHeight?: number | null;
  faceBoxes?: LightboxFaceBox[];
  reactionSummary?: PhotoReactionSummary | null;
  reactionBusy?: boolean;
  showReactorsButton?: boolean;
  onToggleReaction?: (emoji: string) => void;
  onDelete?: () => void;
  onClose: () => void;
}

export default function PhotoLightboxModal({
  visible,
  imageUrl,
  downloadUrl,
  fileName,
  shareUrl,
  caption,
  photoWidth,
  photoHeight,
  faceBoxes = [],
  reactionSummary,
  reactionBusy = false,
  showReactorsButton = false,
  onToggleReaction,
  onDelete,
  onClose,
}: PhotoLightboxModalProps) {
  const [saving, setSaving] = useState(false);
  const [showBoxes, setShowBoxes] = useState(true);
  const [stageLayout, setStageLayout] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  const handleStageLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setStageLayout({ width, height });
  };

  let drawnW = stageLayout.width;
  let drawnH = stageLayout.height;
  if (stageLayout.width > 0 && stageLayout.height > 0 && photoWidth && photoHeight && photoHeight > 0) {
    const imgRatio = photoWidth / photoHeight;
    const stageRatio = stageLayout.width / stageLayout.height;
    if (imgRatio > stageRatio) {
      drawnW = stageLayout.width;
      drawnH = stageLayout.width / imgRatio;
    } else {
      drawnH = stageLayout.height;
      drawnW = stageLayout.height * imgRatio;
    }
  }

  const handleSave = async () => {
    setSaving(true);
    try {
      const mode = await saveImageToDevice(downloadUrl || imageUrl, fileName);
      Alert.alert(
        mode === 'library' ? 'Saved to Photos' : 'Ready to share',
        mode === 'library'
          ? `${fileName} was saved to your photo library.`
          : `${fileName} opened in your share sheet.`
      );
    } catch (err) {
      Alert.alert('Save failed', err instanceof Error ? err.message : 'Could not save photo');
    } finally {
      setSaving(false);
    }
  };

  const handleShare = async () => {
    try {
      await Share.share({
        message: shareUrl ? `${fileName} — ${shareUrl}` : fileName,
        url: shareUrl || imageUrl,
      });
    } catch {
      // Ignore user cancel
    }
  };

  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose}>
      <SafeAreaView style={styles.root}>
        <View style={styles.topBar}>
          <View style={styles.titleCol}>
            <Text style={styles.fileName} numberOfLines={1}>
              {fileName}
            </Text>
            {caption && (
              <Text style={styles.caption} numberOfLines={1}>
                {caption}
              </Text>
            )}
          </View>
          {faceBoxes.length > 0 && (
            <Pressable
              onPress={() => setShowBoxes((prev) => !prev)}
              style={[styles.iconBtn, showBoxes && styles.iconBtnActive]}
              accessibilityLabel={showBoxes ? 'Hide face box' : 'Show face box'}
            >
              {showBoxes ? <Eye size={18} color="#ffffff" /> : <EyeOff size={18} color="#ffffff" />}
            </Pressable>
          )}
          <Pressable onPress={onClose} style={styles.iconBtn}>
            <X size={20} color="#ffffff" />
          </Pressable>
        </View>

        <View style={styles.stage} onLayout={handleStageLayout}>
          {Boolean(imageUrl) && (
            <View
              style={
                drawnW > 0 && drawnH > 0
                  ? { width: drawnW, height: drawnH, position: 'relative' }
                  : styles.image
              }
            >
              <Image source={{ uri: imageUrl }} style={styles.image} resizeMode="contain" />
              {showBoxes &&
                faceBoxes.map((item, idx) => (
                  <FaceReticleOverlay
                    key={`lb-face-${idx}`}
                    rect={{
                      leftPct: item.box.x * 100,
                      topPct: item.box.y * 100,
                      widthPct: item.box.width * 100,
                      heightPct: item.box.height * 100,
                    }}
                    tone={item.tone ?? 'accent'}
                    label={item.label}
                  />
                ))}
            </View>
          )}
        </View>

        <View style={styles.bottomSheet}>
          {onToggleReaction && (
            <PhotoReactionsBar
              summary={reactionSummary}
              busy={reactionBusy}
              showReactorsButton={showReactorsButton}
              onToggle={onToggleReaction}
            />
          )}

          <View style={styles.actionRow}>
            <Pressable
              disabled={saving}
              onPress={() => void handleSave()}
              style={styles.saveBtn}
            >
              {saving ? (
                <ActivityIndicator size="small" color="#171717" />
              ) : (
                <Download size={16} color="#171717" />
              )}
              <Text style={styles.saveText}>{saving ? 'Saving...' : 'Save to Photos'}</Text>
            </Pressable>

            <Pressable onPress={() => void handleShare()} style={styles.ghostBtn}>
              <Share2 size={16} color="#ffffff" />
              <Text style={styles.ghostText}>Share</Text>
            </Pressable>

            {onDelete && (
              <Pressable onPress={onDelete} style={styles.deleteBtn}>
                <Trash2 size={16} color="#fca5a5" />
              </Pressable>
            )}
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#0a0a0a',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
  },
  titleCol: {
    flex: 1,
    gap: 2,
  },
  fileName: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '600',
  },
  caption: {
    color: '#a3a3a3',
    fontSize: 11,
  },
  iconBtn: {
    padding: 8,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  iconBtnActive: {
    backgroundColor: '#C85A32',
  },
  stage: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  bottomSheet: {
    backgroundColor: 'rgba(23,23,23,0.96)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.12)',
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 12,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  saveBtn: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderRadius: 10,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  saveText: {
    color: '#171717',
    fontSize: 13,
    fontWeight: '700',
  },
  ghostBtn: {
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  ghostText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '600',
  },
  deleteBtn: {
    padding: 11,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(248,113,113,0.4)',
  },
});
