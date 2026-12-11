import { CameraView, useCameraPermissions } from 'expo-camera';
import { useRouter } from 'expo-router';
import { QrCode } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { destinationToHref, parseSnapShareInput } from '@/lib/deepLinks';
import { colors, ui } from '@/theme';

export default function QrScannerScreen() {
  const router = useRouter();
  const [permission, requestPermission] = useCameraPermissions();
  const [scanError, setScanError] = useState<string | null>(null);
  const handledRef = useRef(false);

  if (!permission) {
    return <View style={ui.screen} />;
  }

  if (!permission.granted) {
    return (
      <View style={styles.centered}>
        <View style={[ui.card, styles.prompt]}>
          <QrCode size={28} color={colors.accent} />
          <Text style={styles.title}>Camera access needed</Text>
          <Text style={styles.sub}>
            Grant camera permission to scan event QR posters and join codes directly.
          </Text>
          <Pressable onPress={() => void requestPermission()} style={ui.btnPrimary}>
            <Text style={ui.btnPrimaryText}>Enable Camera</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <CameraView
        style={StyleSheet.absoluteFillObject}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={({ data }) => {
          if (handledRef.current) return;
          const dest = parseSnapShareInput(data);
          if (!dest) {
            setScanError('Unrecognized QR code — scan a SnapShare venue or group invite QR.');
            return;
          }
          handledRef.current = true;
          router.replace(destinationToHref(dest) as never);
        }}
      />

      <View style={styles.overlay}>
        <View style={styles.frame} />
        <View style={styles.captionBox}>
          <Text style={styles.captionText}>
            {scanError || 'Align the SnapShare event QR code inside the frame'}
          </Text>
          {scanError && (
            <Pressable
              onPress={() => {
                handledRef.current = false;
                setScanError(null);
              }}
              style={[ui.btnSecondary, { marginTop: 8 }]}
            >
              <Text style={ui.btnSecondaryText}>Try again</Text>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000',
  },
  centered: {
    flex: 1,
    backgroundColor: colors.canvas,
    justifyContent: 'center',
    padding: 20,
  },
  prompt: {
    padding: 24,
    alignItems: 'center',
    gap: 12,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.ink,
  },
  sub: {
    fontSize: 13,
    color: colors.muted,
    textAlign: 'center',
    lineHeight: 19,
  },
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    gap: 24,
  },
  frame: {
    width: 240,
    height: 240,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: '#ffffff',
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  captionBox: {
    backgroundColor: 'rgba(23,23,23,0.88)',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  captionText: {
    color: '#ffffff',
    fontSize: 13,
    textAlign: 'center',
  },
});
