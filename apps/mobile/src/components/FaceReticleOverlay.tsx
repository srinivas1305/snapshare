import type { MatchedFaceBox } from '@snapshare/api-client';
import { StyleSheet, Text, View } from 'react-native';

export interface MobileReticleRect {
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
}

const clamp = (val: number, min: number, max: number): number => Math.min(max, Math.max(min, val));

/**
 * Projects normalized [0..1] face coordinates onto a React Native centered `resizeMode="cover"` box
 * (`objectPosition` is fixed at 50% 50% in React Native's Image component).
 */
export function projectFaceBoxForCover(
  box: MatchedFaceBox | null | undefined,
  naturalWidth?: number | null,
  naturalHeight?: number | null,
  containerAspect = 1.4
): MobileReticleRect | null {
  if (!box || box.width <= 0 || box.height <= 0) return null;

  const imgRatio =
    naturalWidth && naturalHeight && naturalHeight > 0
      ? naturalWidth / naturalHeight
      : containerAspect;

  let renderedW = 1;
  let renderedH = 1;
  let offsetX = 0;
  let offsetY = 0;

  if (imgRatio > containerAspect) {
    renderedW = imgRatio / containerAspect;
    offsetX = -((renderedW - 1) * 0.5);
  } else if (imgRatio < containerAspect) {
    renderedH = containerAspect / imgRatio;
    offsetY = -((renderedH - 1) * 0.5);
  }

  const rawLeft = offsetX + box.x * renderedW;
  const rawTop = offsetY + box.y * renderedH;
  const rawWidth = box.width * renderedW;
  const rawHeight = box.height * renderedH;

  if (rawLeft + rawWidth <= 0.02 || rawLeft >= 0.98 || rawTop + rawHeight <= 0.02 || rawTop >= 0.98) {
    return null;
  }

  const left = clamp(rawLeft, 0.02, 0.88);
  const top = clamp(rawTop, 0.02, 0.88);
  const width = clamp(rawWidth, 0.1, 0.96 - left);
  const height = clamp(rawHeight, 0.1, 0.96 - top);

  return {
    leftPct: Number((left * 100).toFixed(2)),
    topPct: Number((top * 100).toFixed(2)),
    widthPct: Number((width * 100).toFixed(2)),
    heightPct: Number((height * 100).toFixed(2)),
  };
}

interface FaceReticleOverlayProps {
  rect: MobileReticleRect;
  tone?: 'white' | 'accent';
  label?: string;
}

export function FaceReticleOverlay({ rect, tone = 'white', label }: FaceReticleOverlayProps) {
  const cornerColor = tone === 'accent' ? '#FF8A5B' : '#FFFFFF';
  const fillBg = tone === 'accent' ? 'rgba(200,90,50,0.10)' : 'rgba(255,255,255,0.06)';

  return (
    <View
      pointerEvents="none"
      style={[
        styles.box,
        {
          left: `${rect.leftPct}%`,
          top: `${rect.topPct}%`,
          width: `${rect.widthPct}%`,
          height: `${rect.heightPct}%`,
          backgroundColor: fillBg,
        },
      ]}
    >
      <View style={[styles.corner, styles.tl, { borderColor: cornerColor }]} />
      <View style={[styles.corner, styles.tr, { borderColor: cornerColor }]} />
      <View style={[styles.corner, styles.bl, { borderColor: cornerColor }]} />
      <View style={[styles.corner, styles.br, { borderColor: cornerColor }]} />
      {label ? (
        <View style={styles.labelPill}>
          <Text style={styles.labelText} numberOfLines={1}>
            {label}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    position: 'absolute',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  corner: {
    position: 'absolute',
    width: 10,
    height: 10,
  },
  tl: {
    top: -1,
    left: -1,
    borderTopWidth: 2.5,
    borderLeftWidth: 2.5,
    borderTopLeftRadius: 6,
  },
  tr: {
    top: -1,
    right: -1,
    borderTopWidth: 2.5,
    borderRightWidth: 2.5,
    borderTopRightRadius: 6,
  },
  bl: {
    bottom: -1,
    left: -1,
    borderBottomWidth: 2.5,
    borderLeftWidth: 2.5,
    borderBottomLeftRadius: 6,
  },
  br: {
    bottom: -1,
    right: -1,
    borderBottomWidth: 2.5,
    borderRightWidth: 2.5,
    borderBottomRightRadius: 6,
  },
  labelPill: {
    position: 'absolute',
    bottom: -22,
    alignSelf: 'center',
    backgroundColor: 'rgba(10,10,10,0.9)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  labelText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
  },
});
