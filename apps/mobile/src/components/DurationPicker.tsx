import { computeExpiryIso, formatEventDate } from '@snapshare/shared';
import { CalendarClock } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors, monoFont, ui } from '@/theme';

const PRESETS: Array<{ label: string; days: number | null }> = [
  { label: '3 days', days: 3 },
  { label: '7 days', days: 7 },
  { label: '14 days', days: 14 },
  { label: '30 days', days: 30 },
  { label: 'Never', days: null },
];

interface DurationPickerProps {
  eventDate?: string | null;
  value: number | null;
  onChange: (days: number | null) => void;
  disabled?: boolean;
}

export default function DurationPicker({
  eventDate,
  value,
  onChange,
  disabled = false,
}: DurationPickerProps) {
  const expiresIso = value && eventDate ? computeExpiryIso(eventDate, value) : null;

  return (
    <View style={styles.wrap}>
      <Text style={ui.label}>Gallery Expiry Duration</Text>
      <View style={styles.pillRow}>
        {PRESETS.map((preset) => {
          const active = value === preset.days;
          return (
            <Pressable
              key={preset.label}
              disabled={disabled}
              onPress={() => onChange(preset.days)}
              style={[styles.pill, active && styles.pillActive]}
            >
              <Text style={[styles.pillText, active && styles.pillTextActive]}>
                {preset.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.customRow}>
        <Text style={styles.customLabel}>Custom days:</Text>
        <TextInput
          editable={!disabled}
          keyboardType="number-pad"
          value={value !== null ? String(value) : ''}
          onChangeText={(raw) => {
            const cleaned = raw.replace(/[^0-9]/g, '');
            if (!cleaned) {
              onChange(null);
              return;
            }
            const parsed = Math.min(3650, Math.max(1, Number(cleaned)));
            onChange(parsed);
          }}
          placeholder="No limit"
          placeholderTextColor={colors.subtle}
          style={[ui.input, styles.customInput]}
        />
        {expiresIso && (
          <View style={styles.previewBadge}>
            <CalendarClock size={12} color={colors.muted} />
            <Text style={styles.previewText}>Ends {formatEventDate(expiresIso)}</Text>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 8,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  pill: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  pillActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  pillText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.inkSoft,
  },
  pillTextActive: {
    color: '#ffffff',
  },
  customRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  customLabel: {
    fontSize: 12,
    color: colors.muted,
  },
  customInput: {
    width: 82,
    paddingVertical: 6,
    paddingHorizontal: 10,
    fontFamily: monoFont,
    fontSize: 12,
    textAlign: 'center',
  },
  previewBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  previewText: {
    fontSize: 11,
    color: colors.muted,
  },
});
