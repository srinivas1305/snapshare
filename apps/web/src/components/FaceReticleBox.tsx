import type { MatchedFaceBox } from '@snapshare/api-client';
import type { CSSProperties } from 'react';

export interface ProjectedFaceRect {
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
  objectPosition: string;
}

const clamp = (val: number, min: number, max: number): number => Math.min(max, Math.max(min, val));

/**
 * Projects normalized [0..1] face coordinates into a cropped `object-cover` thumbnail box
 * and picks a face-centered `object-position` so cropped portraits stay centered on the subject.
 */
export function projectFaceBoxToObjectCover(
  box: MatchedFaceBox | null | undefined,
  naturalWidth?: number | null,
  naturalHeight?: number | null,
  containerAspect = 1
): ProjectedFaceRect | null {
  if (!box || box.width <= 0 || box.height <= 0) {
    return null;
  }

  const faceCenterX = clamp(box.x + box.width / 2, 0.08, 0.92);
  const faceCenterY = clamp(box.y + box.height / 2, 0.08, 0.92);
  const posXPct = Math.round(faceCenterX * 100);
  const posYPct = Math.round(faceCenterY * 100);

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
    offsetX = -((renderedW - 1) * (posXPct / 100));
  } else if (imgRatio < containerAspect) {
    renderedH = containerAspect / imgRatio;
    offsetY = -((renderedH - 1) * (posYPct / 100));
  }

  const rawLeft = offsetX + box.x * renderedW;
  const rawTop = offsetY + box.y * renderedH;
  const rawWidth = box.width * renderedW;
  const rawHeight = box.height * renderedH;

  const left = clamp(rawLeft, 0.02, 0.88);
  const top = clamp(rawTop, 0.02, 0.88);
  const width = clamp(rawWidth, 0.1, 0.96 - left);
  const height = clamp(rawHeight, 0.1, 0.96 - top);

  return {
    leftPct: Number((left * 100).toFixed(2)),
    topPct: Number((top * 100).toFixed(2)),
    widthPct: Number((width * 100).toFixed(2)),
    heightPct: Number((height * 100).toFixed(2)),
    objectPosition: `${posXPct}% ${posYPct}%`,
  };
}

export function getFaceAvatarStyles(box?: MatchedFaceBox | null): CSSProperties {
  if (!box || box.width <= 0 || box.height <= 0) {
    return { objectPosition: '50% 25%' };
  }
  const cx = Math.round(clamp(box.x + box.width / 2, 0.04, 0.96) * 100);
  const cy = Math.round(clamp(box.y + box.height / 2, 0.04, 0.96) * 100);
  const faceSpan = Math.max(box.width, box.height);
  const zoom = Number(clamp(0.62 / Math.max(faceSpan, 0.14), 1.15, 3.25).toFixed(2));
  return {
    objectPosition: `${cx}% ${cy}%`,
    transformOrigin: `${cx}% ${cy}%`,
    transform: `scale(${zoom})`,
  };
}

interface FaceReticleBoxProps {
  box: {
    leftPct: number;
    topPct: number;
    widthPct: number;
    heightPct: number;
  };
  tone?: 'white' | 'accent';
  label?: string | null;
  animated?: boolean;
}

/**
 * Corner-bracket `[ ]` biometric face-detection overlay matching SnapShare's editorial reticle language.
 */
export function FaceReticleBox({
  box,
  tone = 'white',
  label,
  animated = false,
}: FaceReticleBoxProps) {
  const borderColor = tone === 'accent' ? 'border-[#FF8A5B]' : 'border-white/95';
  const fillBg = tone === 'accent' ? 'bg-[#C85A32]/10' : 'bg-white/[0.04]';

  return (
    <div
      data-testid="face-reticle-box"
      style={{
        left: `${box.leftPct}%`,
        top: `${box.topPct}%`,
        width: `${box.widthPct}%`,
        height: `${box.heightPct}%`,
      }}
      className={`pointer-events-none absolute rounded-lg transition-all duration-300 ${fillBg} shadow-[0_0_0_1px_rgba(255,255,255,0.28),0_10px_28px_rgba(0,0,0,0.45)] ${
        animated ? 'ring-1 ring-white/40' : ''
      }`}
    >
      <span
        className={`absolute -top-0.5 -left-0.5 w-2.5 h-2.5 border-t-2 border-l-2 ${borderColor} rounded-tl-sm`}
      />
      <span
        className={`absolute -top-0.5 -right-0.5 w-2.5 h-2.5 border-t-2 border-r-2 ${borderColor} rounded-tr-sm`}
      />
      <span
        className={`absolute -bottom-0.5 -left-0.5 w-2.5 h-2.5 border-b-2 border-l-2 ${borderColor} rounded-bl-sm`}
      />
      <span
        className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 border-b-2 border-r-2 ${borderColor} rounded-br-sm`}
      />
      {label && (
        <span className="absolute -bottom-6 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-neutral-950/90 border border-white/20 text-white text-[10px] font-mono whitespace-nowrap shadow-md">
          {label}
        </span>
      )}
    </div>
  );
}
