import type { CameraFtpConfigResponse } from '@snapshare/api-client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  Pause,
  Play,
  Radio,
  RefreshCw,
  ShieldCheck,
  Wifi,
} from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { api } from '@/lib/api';
import { colors, monoFont, ui } from '@/theme';

interface CameraFtpCardProps {
  occasionId: string;
  onNewCameraPhotos: () => void;
  onFtpStateChange?: (enabled: boolean) => void;
}

export default function CameraFtpCard({
  occasionId,
  onNewCameraPhotos,
  onFtpStateChange,
}: CameraFtpCardProps) {
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const prevCountRef = useRef<number | null>(null);
  const onNewRef = useRef(onNewCameraPhotos);
  const onStateRef = useRef(onFtpStateChange);
  onNewRef.current = onNewCameraPhotos;
  onStateRef.current = onFtpStateChange;

  const ftpQuery = useQuery({
    queryKey: ['occasion-ftp', occasionId],
    queryFn: () => api.occasions.getFtpConfig(occasionId),
    enabled: Boolean(occasionId),
    refetchInterval: (q) => (q.state.data?.enabled ? 5000 : false),
  });

  const cfg = ftpQuery.data;

  useEffect(() => {
    if (!cfg) return;
    onStateRef.current?.(Boolean(cfg.enabled));
    if (prevCountRef.current !== null && cfg.uploadedCount > prevCountRef.current) {
      onNewRef.current();
    }
    prevCountRef.current = cfg.uploadedCount;
  }, [cfg]);

  const copyField = async (key: string, val: string | null | undefined) => {
    if (!val) return;
    await Clipboard.setStringAsync(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const applyConfig = (next: CameraFtpConfigResponse) => {
    queryClient.setQueryData(['occasion-ftp', occasionId], next);
  };

  const handleEnable = async () => {
    setBusy(true);
    try {
      const next = await api.occasions.setupFtp(occasionId, {
        enabled: true,
        autoIndex: true,
        ignoreRawFiles: true,
      });
      applyConfig(next);
      setExpanded(true);
    } catch (err) {
      Alert.alert('Camera FTP', err instanceof Error ? err.message : 'Unable to enable FTP');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleEnabled = async () => {
    if (!cfg) return;
    setBusy(true);
    try {
      const next = await api.occasions.updateFtp(occasionId, { enabled: !cfg.enabled });
      applyConfig(next);
    } catch (err) {
      Alert.alert('Camera FTP', err instanceof Error ? err.message : 'Unable to update FTP');
    } finally {
      setBusy(false);
    }
  };

  const handleRotate = async () => {
    setBusy(true);
    try {
      const next = await api.occasions.rotateFtpPassword(occasionId);
      applyConfig(next);
      setShowPassword(true);
    } catch (err) {
      Alert.alert('Camera FTP', err instanceof Error ? err.message : 'Unable to rotate password');
    } finally {
      setBusy(false);
    }
  };

  if (ftpQuery.isLoading || !cfg) return null;

  if (!cfg.configured) {
    return (
      <View style={[ui.card, styles.card]}>
        <View style={styles.topRow}>
          <View style={styles.iconBox}>
            <Wifi size={16} color={colors.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Direct Camera FTP (Sony · Canon · Nikon)</Text>
            <Text style={styles.sub}>
              Beam JPEGs straight from your camera&apos;s FTP Transfer menu over venue Wi-Fi or
              phone hotspot.
            </Text>
          </View>
        </View>
        <Pressable disabled={busy} onPress={() => void handleEnable()} style={ui.btnSecondary}>
          <Radio size={14} color={colors.accent} />
          <Text style={ui.btnSecondaryText}>
            {busy ? 'Provisioning...' : 'Enable Camera FTP'}
          </Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.obsidianCard}>
      <View style={styles.headRow}>
        <View style={[styles.badge, cfg.enabled ? styles.badgeLive : styles.badgePaused]}>
          <View
            style={[
              styles.dot,
              { backgroundColor: cfg.enabled ? '#34d399' : '#fbbf24' },
            ]}
          />
          <Text style={[styles.badgeTxt, { color: cfg.enabled ? '#a7f3d0' : '#fde68a' }]}>
            {cfg.enabled ? 'CAMERA FTP READY' : 'FTP PAUSED'}
          </Text>
        </View>
        <Text style={styles.userPill} numberOfLines={1}>
          {cfg.username}
        </Text>
      </View>

      <Text style={styles.statsTxt}>
        {cfg.uploadedCount} uploaded
        {cfg.rawSkippedCount > 0 ? ` · ${cfg.rawSkippedCount} RAW skipped` : ''}
        {cfg.lastFileName ? ` · Latest: ${cfg.lastFileName}` : ''}
      </Text>

      <View style={styles.actionsRow}>
        <Pressable onPress={() => setExpanded((v) => !v)} style={styles.darkBtn}>
          {expanded ? <ChevronUp size={13} color="#fff" /> : <ChevronDown size={13} color="#fff" />}
          <Text style={styles.darkBtnTxt}>Credentials</Text>
        </Pressable>
        <Pressable onPress={() => void ftpQuery.refetch()} style={styles.darkBtn}>
          <RefreshCw size={13} color="#fff" />
          <Text style={styles.darkBtnTxt}>Refresh</Text>
        </Pressable>
        <Pressable disabled={busy} onPress={() => void handleToggleEnabled()} style={styles.darkBtn}>
          {cfg.enabled ? <Pause size={13} color="#fff" /> : <Play size={13} color="#fff" />}
          <Text style={styles.darkBtnTxt}>{cfg.enabled ? 'Pause' : 'Resume'}</Text>
        </Pressable>
      </View>

      {expanded && (
        <View style={styles.drawer}>
          {(
            [
              { key: 'host', label: 'FTP Host', value: cfg.host },
              { key: 'port', label: 'Port (PASV)', value: String(cfg.port) },
              { key: 'user', label: 'Username', value: cfg.username || '' },
            ] as const
          ).map((item) => (
            <View key={item.key} style={styles.credRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.credLabel}>{item.label}</Text>
                <Text style={styles.credValue} numberOfLines={1}>
                  {item.value}
                </Text>
              </View>
              <Pressable
                onPress={() => void copyField(item.key, item.value)}
                style={styles.copyBtn}
              >
                {copiedKey === item.key ? (
                  <Check size={12} color="#34d399" />
                ) : (
                  <Copy size={12} color="#d4d4d4" />
                )}
              </Pressable>
            </View>
          ))}

          <View style={styles.credRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.credLabel}>Camera Password</Text>
              <Text style={styles.credValue} numberOfLines={1}>
                {showPassword ? cfg.password : '••••••••••'}
              </Text>
            </View>
            <Pressable onPress={() => setShowPassword((v) => !v)} style={styles.copyBtn}>
              {showPassword ? (
                <EyeOff size={12} color="#d4d4d4" />
              ) : (
                <Eye size={12} color="#d4d4d4" />
              )}
            </Pressable>
            <Pressable
              onPress={() => void copyField('pass', cfg.password)}
              style={styles.copyBtn}
            >
              {copiedKey === 'pass' ? (
                <Check size={12} color="#34d399" />
              ) : (
                <Copy size={12} color="#d4d4d4" />
              )}
            </Pressable>
          </View>

          <Pressable disabled={busy} onPress={() => void handleRotate()} style={styles.rotateBtn}>
            <ShieldCheck size={13} color="#FF9B71" />
            <Text style={styles.rotateTxt}>Rotate camera password</Text>
          </Pressable>

          <Text style={styles.tipTxt}>
            Sony / Canon / Nikon: set Transfer → FTP, Passive Mode ON, Port {cfg.port}, and Root
            Folder &quot;/&quot;.
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 14,
    gap: 10,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#fff5f0',
    borderWidth: 1,
    borderColor: '#fed7c7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  sub: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 2,
    lineHeight: 16,
  },
  obsidianCard: {
    backgroundColor: '#0f0f10',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#27272a',
    padding: 14,
    gap: 10,
  },
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  badgeLive: {
    backgroundColor: 'rgba(16,185,129,0.16)',
    borderColor: 'rgba(52,211,153,0.4)',
  },
  badgePaused: {
    backgroundColor: 'rgba(245,158,11,0.16)',
    borderColor: 'rgba(251,191,36,0.4)',
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  badgeTxt: {
    fontSize: 10,
    fontFamily: monoFont,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  userPill: {
    flex: 1,
    textAlign: 'right',
    fontSize: 11,
    fontFamily: monoFont,
    color: '#FF9B71',
  },
  statsTxt: {
    fontSize: 12,
    color: '#d4d4d8',
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  darkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 9,
    backgroundColor: 'rgba(255,255,255,0.09)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  darkBtnTxt: {
    fontSize: 11,
    fontWeight: '600',
    color: '#ffffff',
  },
  drawer: {
    marginTop: 4,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.1)',
    gap: 8,
  },
  credRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  credLabel: {
    fontSize: 10,
    fontFamily: monoFont,
    color: '#a1a1aa',
    textTransform: 'uppercase',
  },
  credValue: {
    fontSize: 12,
    fontFamily: monoFont,
    color: '#ffffff',
    marginTop: 1,
  },
  copyBtn: {
    padding: 6,
    borderRadius: 7,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  rotateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  rotateTxt: {
    fontSize: 11,
    color: '#e4e4e7',
    fontWeight: '600',
  },
  tipTxt: {
    fontSize: 11,
    color: '#a1a1aa',
    lineHeight: 16,
  },
});
