import {
  combineDateAndTimeToIso,
  DEFAULT_ACCENT_COLOR,
  DEFAULT_DURATION_DAYS,
  toDateInputValue,
  toTimeInputValue,
} from '@snapshare/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Check, Sparkles } from 'lucide-react-native';
import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import DurationPicker from '@/components/DurationPicker';
import LocationAutocompleteField, { type MobileVenueValue } from '@/components/LocationAutocompleteField';
import { api } from '@/lib/api';
import { colors, ui } from '@/theme';

const ACCENT_PRESETS = ['#18181b', '#c2410c', '#0f766e', '#1d4ed8', '#6d28d9', '#be185d'];

export default function NewOccasionScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [name, setName] = useState('');
  const [eventDate, setEventDate] = useState(toDateInputValue());
  const [eventTime, setEventTime] = useState(toTimeInputValue());
  const [durationDays, setDurationDays] = useState<number | null>(DEFAULT_DURATION_DAYS);
  const [venue, setVenue] = useState<MobileVenueValue>({
    venueName: '',
    venueAddress: '',
    venueLat: null,
    venueLng: null,
    venuePlaceId: null,
  });
  const [accentColor, setAccentColor] = useState(DEFAULT_ACCENT_COLOR);
  const [brandName, setBrandName] = useState('');
  const [description, setDescription] = useState('');
  const [notifyEnabled, setNotifyEnabled] = useState(false);
  const [notifyTime, setNotifyTime] = useState('09:00');
  const [notifyMsg, setNotifyMsg] = useState('');
  const [error, setError] = useState<string | null>(null);

  const previewDateIso = combineDateAndTimeToIso(eventDate, eventTime);

  const createMutation = useMutation({
    mutationFn: () =>
      api.occasions.create({
        name: name.trim(),
        date: previewDateIso,
        durationDays,
        venueName: venue.venueName.trim() || null,
        venueAddress: venue.venueAddress.trim() || null,
        venueLat: venue.venueLat,
        venueLng: venue.venueLng,
        venuePlaceId: venue.venuePlaceId,
        accentColor,
        brandName: brandName.trim() || null,
        description: description.trim() || null,
        notificationAt: notifyEnabled
          ? combineDateAndTimeToIso(eventDate, notifyTime)
          : null,
        notificationMessage: notifyEnabled ? notifyMsg.trim() || null : null,
      }),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ['occasions'] });
      router.replace(`/occasions/${created.id}` as never);
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : 'Unable to create occasion');
    },
  });

  return (
    <ScrollView style={ui.screen} contentContainerStyle={ui.scrollContent}>
      <View style={[ui.card, styles.card]}>
        <View style={styles.head}>
          <Text style={ui.kicker}>New Event Workspace</Text>
          <Text style={styles.title}>Create Occasion</Text>
          <Text style={styles.sub}>
            Set your event details, venue location, and expiry window to generate a QR code immediately.
          </Text>
        </View>

        <View>
          <Text style={ui.label}>Event Name *</Text>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Aarav & Ananya Wedding Reception"
            placeholderTextColor={colors.subtle}
            style={ui.input}
          />
        </View>

        <View style={styles.row2}>
          <View style={{ flex: 1 }}>
            <Text style={ui.label}>Event Date (YYYY-MM-DD)</Text>
            <TextInput
              value={eventDate}
              onChangeText={setEventDate}
              placeholder="2026-12-20"
              placeholderTextColor={colors.subtle}
              style={ui.input}
            />
          </View>
          <View style={{ width: 120 }}>
            <Text style={ui.label}>Start Time</Text>
            <TextInput
              value={eventTime}
              onChangeText={setEventTime}
              placeholder="18:30"
              placeholderTextColor={colors.subtle}
              style={ui.input}
            />
          </View>
        </View>

        <DurationPicker eventDate={previewDateIso} value={durationDays} onChange={setDurationDays} />

        <LocationAutocompleteField value={venue} onChange={setVenue} />

        <View>
          <Text style={ui.label}>Brand / Gallery Accent Color</Text>
          <View style={styles.swatchRow}>
            {ACCENT_PRESETS.map((hex) => {
              const active = accentColor.toLowerCase() === hex.toLowerCase();
              return (
                <Pressable
                  key={hex}
                  onPress={() => setAccentColor(hex)}
                  style={[styles.swatch, { backgroundColor: hex }, active && styles.swatchActive]}
                >
                  {active && <Check size={14} color="#ffffff" />}
                </Pressable>
              );
            })}
          </View>
        </View>

        <View>
          <Text style={ui.label}>Studio / Host Brand Name (optional)</Text>
          <TextInput
            value={brandName}
            onChangeText={setBrandName}
            placeholder="Lumiere Photography"
            placeholderTextColor={colors.subtle}
            style={ui.input}
          />
        </View>

        <View>
          <Text style={ui.label}>Description (optional)</Text>
          <TextInput
            value={description}
            onChangeText={setDescription}
            multiline
            numberOfLines={3}
            placeholder="Welcome guests to scan their face and download photos..."
            placeholderTextColor={colors.subtle}
            style={[ui.input, { minHeight: 74, textAlignVertical: 'top' }]}
          />
        </View>

        <View style={[ui.well, styles.notifyBox]}>
          <Pressable
            onPress={() => setNotifyEnabled((p) => !p)}
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.notifyTitle}>Occasion-day Group Reminder</Text>
              <Text style={styles.notifySub}>Notify joined group members on the event date</Text>
            </View>
            <View style={[styles.toggle, notifyEnabled && styles.toggleOn]}>
              <Text style={[styles.toggleText, notifyEnabled && { color: '#fff' }]}>
                {notifyEnabled ? 'ON' : 'OFF'}
              </Text>
            </View>
          </Pressable>

          {notifyEnabled && (
            <View style={{ gap: 8, paddingTop: 6 }}>
              <TextInput
                value={notifyTime}
                onChangeText={setNotifyTime}
                placeholder="Reminder time HH:MM (e.g. 09:00)"
                placeholderTextColor={colors.subtle}
                style={ui.input}
              />
              <TextInput
                value={notifyMsg}
                onChangeText={setNotifyMsg}
                placeholder="Optional custom reminder message for guests"
                placeholderTextColor={colors.subtle}
                style={ui.input}
              />
            </View>
          )}
        </View>

        {error && (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}

        <Pressable
          disabled={createMutation.isPending || !name.trim()}
          onPress={() => {
            setError(null);
            createMutation.mutate();
          }}
          style={ui.btnPrimary}
        >
          {createMutation.isPending ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <>
              <Sparkles size={15} color="#fff" />
              <Text style={ui.btnPrimaryText}>Create Occasion</Text>
            </>
          )}
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 18,
    gap: 16,
  },
  head: {
    gap: 4,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.ink,
  },
  sub: {
    fontSize: 12,
    color: colors.muted,
    lineHeight: 18,
  },
  row2: {
    flexDirection: 'row',
    gap: 10,
  },
  swatchRow: {
    flexDirection: 'row',
    gap: 10,
  },
  swatch: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchActive: {
    borderWidth: 2,
    borderColor: colors.ink,
  },
  notifyBox: {
    padding: 12,
    gap: 8,
  },
  notifyTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  notifySub: {
    fontSize: 11,
    color: colors.muted,
  },
  toggle: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#fff',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  toggleOn: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  toggleText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.ink,
  },
  errorBox: {
    backgroundColor: colors.dangerBg,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: 9,
    padding: 10,
  },
  errorText: {
    color: colors.dangerText,
    fontSize: 12,
  },
});
