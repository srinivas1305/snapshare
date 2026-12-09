export type SensitivityLevel = 'strict' | 'balanced' | 'broad';

export const FACE_MATCH_THRESHOLDS: Record<SensitivityLevel, number> = {
  strict: 0.50,
  balanced: 0.56,
  broad: 0.62,
};

export const SENSITIVITY_OPTIONS: ReadonlyArray<{
  value: SensitivityLevel;
  label: string;
  hint: string;
}> = [
  { value: 'strict', label: 'Strict', hint: 'Fewer false positives (0.50)' },
  { value: 'balanced', label: 'Balanced', hint: 'Recommended (0.56)' },
  { value: 'broad', label: 'Broad', hint: 'Higher recall for side angles (0.62)' },
];

export const DEFAULT_ACCENT_COLOR = '#18181b';
export const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

export const DURATION_PRESET_DAYS = [1, 3, 4, 7, 14, 30] as const;
export const DEFAULT_DURATION_DAYS = 7;

export const ALLOWED_PHOTO_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/avif',
]);

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

export const PHOTO_REACTION_OPTIONS = [
  { emoji: '❤️', label: 'Like' },
  { emoji: '👍', label: 'Approve' },
  { emoji: '😍', label: 'Adore' },
  { emoji: '🔥', label: 'Fire' },
  { emoji: '😂', label: 'Haha' },
  { emoji: '🥳', label: 'Celebrate' },
  { emoji: '👏', label: 'Bravo' },
] as const;

export type PhotoReactionEmoji = (typeof PHOTO_REACTION_OPTIONS)[number]['emoji'];
