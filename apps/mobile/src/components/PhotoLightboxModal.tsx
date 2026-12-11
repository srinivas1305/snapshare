import type { PhotoReactionSummary } from '@snapshare/api-client';
import { Download, Share2, Trash2, X } from 'lucide-react-native';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import PhotoReactionsBar from '@/components/PhotoReactionsBar';
import { saveImageToDevice } from '@/lib/api';

interface PhotoLightboxModalProps {
  visible: boolean;
  imageUrl: string;
  downloadUrl: string;
  fileName: string;
  shareUrl?: string;
  caption?: string;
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
  reactionSummary,
  reactionBusy = false,
  showReactorsButton = false,
  onToggleReaction,
  onDelete,
  onClose,
}: PhotoLightboxModalProps) {
  const [saving, setSaving] = useState(false);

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
          <Pressable onPress={onClose} style={styles.iconBtn}>
            <X size={20} color="#ffffff" />
          </Pressable>
        </View>

        <View style={styles.stage}>
          {Boolean(imageUrl) && (
            <Image source={{ uri: imageUrl }} style={styles.image} resizeMode="contain" />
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
