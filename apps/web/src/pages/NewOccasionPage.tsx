import {
  combineDateAndTimeToIso,
  DEFAULT_ACCENT_COLOR,
  DEFAULT_DURATION_DAYS,
  formatEventDateTime,
  shiftTimeHm,
  toDateInputValue,
} from '@snapshare/shared';
import { ArrowLeft, Bell, Calendar, Lock, MapPin, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import DurationPicker from '@/components/DurationPicker';
import LocationAutocompleteInput, { type VenueLocationValue } from '@/components/LocationAutocompleteInput';
import { api } from '@/lib/api';

export default function NewOccasionPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialCircleId = (searchParams.get('circleId') || '').trim();

  const [selectedCircleId, setSelectedCircleId] = useState<string>(initialCircleId);
  useEffect(() => {
    setSelectedCircleId((searchParams.get('circleId') || '').trim());
  }, [searchParams]);

  const circlesQuery = useQuery({
    queryKey: ['circles'],
    queryFn: () => api.circles.list(window.location.origin),
    retry: false,
  });
  const circleDetailQuery = useQuery({
    queryKey: ['circle-detail', initialCircleId],
    queryFn: () => api.circles.get(initialCircleId, window.location.origin),
    enabled: Boolean(initialCircleId),
    retry: false,
  });

  const eligibleCircles = (circlesQuery.data?.circles ?? []).filter(
    (c) => c.myStatus === 'APPROVED' && c.canCreateOccasion
  );
  const activeCircle =
    circleDetailQuery.data?.circle ||
    eligibleCircles.find((c) => c.id === selectedCircleId) ||
    null;

  const [name, setName] = useState('');
  const [date, setDate] = useState(() => toDateInputValue());
  const [eventTime, setEventTime] = useState('18:00');
  const [venue, setVenue] = useState<VenueLocationValue>({
    venueName: '',
    venueAddress: '',
    venueLat: null,
    venueLng: null,
    venuePlaceId: null,
  });
  const [durationDays, setDurationDays] = useState<number | null>(DEFAULT_DURATION_DAYS);
  const [notifyEnabled, setNotifyEnabled] = useState(true);
  const [notifyTime, setNotifyTime] = useState('09:00');
  const [notificationMessage, setNotificationMessage] = useState('');
  const [description, setDescription] = useState('');
  const [brandName, setBrandName] = useState('');
  const [accentColor, setAccentColor] = useState(DEFAULT_ACCENT_COLOR);
  const [photographerBio, setPhotographerBio] = useState('');
  const [slideshowEnabled, setSlideshowEnabled] = useState(false);
  const [slideshowInterval, setSlideshowInterval] = useState(5);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const plannedIso = combineDateAndTimeToIso(date, eventTime);
  const scheduledNotificationIso = notifyEnabled
    ? combineDateAndTimeToIso(date, notifyTime)
    : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const created = await api.occasions.create({
        name: name.trim(),
        date: plannedIso,
        venueName: venue.venueName.trim() || null,
        venueAddress: venue.venueAddress.trim() || null,
        venueLat: venue.venueLat,
        venueLng: venue.venueLng,
        venuePlaceId: venue.venuePlaceId,
        durationDays,
        notificationAt: scheduledNotificationIso,
        notificationMessage: notifyEnabled ? notificationMessage.trim() || null : null,
        description: description.trim() || null,
        brandName: brandName.trim() || null,
        accentColor,
        photographerBio: photographerBio.trim() || null,
        slideshowEnabled,
        slideshowInterval,
        ...(selectedCircleId ? { circleId: selectedCircleId } : {}),
      });
      navigate(`/occasions/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create occasion');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative overflow-x-clip">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_at_top,rgba(200,90,50,0.08),transparent_70%)]"
        aria-hidden="true"
      />
      <div className="relative max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-6">
        <div className="space-y-2 border-b border-neutral-200/80 pb-5">
          <Link
            to={initialCircleId ? `/circles/${initialCircleId}` : '/dashboard'}
            className="inline-flex items-center gap-1.5 text-xs font-mono text-neutral-500 hover:text-neutral-900 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {initialCircleId && activeCircle
              ? `Back to ${activeCircle.name}`
              : initialCircleId
              ? 'Back to group'
              : 'Back to occasions'}
          </Link>
          <div>
            <span className="section-kicker">
              {activeCircle ? `Group Occasion · ${activeCircle.name}` : 'New Event Gallery'}
            </span>
            <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-neutral-900 mt-0.5">
              {activeCircle ? `Create Occasion in ${activeCircle.name}` : 'Create Occasion'}
            </h1>
          </div>
        </div>

        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-6">

      {selectedCircleId && (
        <div className="surface-card border-l-4 border-l-accent p-4 flex items-start gap-3 text-xs">
          <Lock className="w-4 h-4 text-accent shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-semibold text-neutral-900">
              Restricted to {activeCircle ? activeCircle.name : 'this group'} only
            </p>
            <p className="text-neutral-600 leading-relaxed">
              Only approved members of {activeCircle ? activeCircle.name : 'this group'} can open
              this occasion, browse its gallery, or scan selfies. Outsiders are blocked even with
              the access code.
            </p>
          </div>
        </div>
      )}

      {!initialCircleId && eligibleCircles.length > 0 && (
        <div className="surface-card p-4 space-y-2">
          <label htmlFor="occ-circle-select" className="label">
            Visibility & Group Restriction
          </label>
          <select
            id="occ-circle-select"
            value={selectedCircleId}
            onChange={(e) => setSelectedCircleId(e.target.value)}
            className="input-field text-xs"
          >
            <option value="">Open QR / Guest Code Access (Anyone with link or QR)</option>
            {eligibleCircles.map((grp) => (
              <option key={grp.id} value={grp.id}>
                Group Only · {grp.name} ({grp.memberCount} members)
              </option>
            ))}
          </select>
        </div>
      )}

      <form onSubmit={handleSubmit} className="surface-card p-6 sm:p-8 space-y-6">
        <div className="space-y-4">
          <h2 className="text-sm font-display font-semibold text-neutral-900">Event Details</h2>
          <div className="grid sm:grid-cols-12 gap-4">
            <div className="sm:col-span-6">
              <label htmlFor="occ-name" className="label">
                Event Name
              </label>
              <input
                id="occ-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Meera & Rohan Wedding"
                className="input-field"
              />
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="occ-date" className="label">
                Event Date
              </label>
              <input
                id="occ-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="input-field font-mono"
              />
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="occ-time" className="label">
                Planned Time
              </label>
              <input
                id="occ-time"
                type="time"
                required
                value={eventTime}
                onChange={(e) => setEventTime(e.target.value)}
                className="input-field font-mono"
              />
            </div>
          </div>

          <LocationAutocompleteInput id="occ-venue" value={venue} onChange={setVenue} />

          <DurationPicker
            eventDate={plannedIso}
            value={durationDays}
            onChange={setDurationDays}
            idPrefix="new-occ-duration"
          />

          <div className="surface-well p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-neutral-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notifyEnabled}
                  onChange={(e) => setNotifyEnabled(e.target.checked)}
                  className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900"
                />
                <Bell className="w-3.5 h-3.5 text-neutral-700" />
                Schedule occasion-day notification for group members
              </label>
              {scheduledNotificationIso && (
                <span className="text-[11px] font-mono text-neutral-600 tabular-nums">
                  {formatEventDateTime(scheduledNotificationIso)}
                </span>
              )}
            </div>

            {notifyEnabled && (
              <div className="space-y-3 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor="occ-notify-time" className="text-xs text-neutral-600">
                    Trigger time on occasion day
                  </label>
                  <input
                    id="occ-notify-time"
                    type="time"
                    value={notifyTime}
                    onChange={(e) => setNotifyTime(e.target.value)}
                    className="input-field w-32 py-1.5 text-xs font-mono"
                  />
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setNotifyTime('09:00')}
                      className={`px-2.5 py-1 rounded-md text-[11px] border transition-colors ${
                        notifyTime === '09:00'
                          ? 'bg-neutral-900 text-white border-neutral-900'
                          : 'bg-white text-neutral-600 border-neutral-200 hover:border-neutral-300'
                      }`}
                    >
                      9:00 AM
                    </button>
                    <button
                      type="button"
                      onClick={() => setNotifyTime(shiftTimeHm(eventTime, -60))}
                      className={`px-2.5 py-1 rounded-md text-[11px] border transition-colors ${
                        notifyTime === shiftTimeHm(eventTime, -60)
                          ? 'bg-neutral-900 text-white border-neutral-900'
                          : 'bg-white text-neutral-600 border-neutral-200 hover:border-neutral-300'
                      }`}
                    >
                      1 hr before
                    </button>
                    <button
                      type="button"
                      onClick={() => setNotifyTime(eventTime)}
                      className={`px-2.5 py-1 rounded-md text-[11px] border transition-colors ${
                        notifyTime === eventTime
                          ? 'bg-neutral-900 text-white border-neutral-900'
                          : 'bg-white text-neutral-600 border-neutral-200 hover:border-neutral-300'
                      }`}
                    >
                      Event start
                    </button>
                  </div>
                </div>
                <input
                  type="text"
                  maxLength={500}
                  value={notificationMessage}
                  onChange={(e) => setNotificationMessage(e.target.value)}
                  placeholder="Optional reminder message for group members (e.g. Photos go live tonight!)"
                  aria-label="Notification reminder message"
                  className="input-field text-xs bg-white"
                />
              </div>
            )}
          </div>

          <div>
            <label htmlFor="occ-desc" className="label">
              Description (optional)
            </label>
            <textarea
              id="occ-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Scan the venue QR and take a quick selfie to unlock your photos."
              className="input-field"
            />
          </div>
        </div>

        <div className="border-t border-neutral-200/80 pt-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-display font-semibold text-neutral-900">
              Studio Branding & Projector Slideshow
            </h2>
            <span
              className="inline-flex items-center gap-1.5 text-[11px] font-mono text-neutral-500"
              aria-hidden="true"
            >
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: accentColor }} />
              Theme swatch
            </span>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="occ-brand" className="label">
                Studio / Brand Name
              </label>
              <input
                id="occ-brand"
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                placeholder="Atelier Frame"
                className="input-field"
              />
            </div>
            <div>
              <label htmlFor="occ-color" className="label">
                Gallery Accent Color
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="occ-color"
                  type="color"
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value)}
                  className="h-9 w-11 rounded-lg border border-neutral-200 p-0.5 bg-white cursor-pointer"
                />
                <input
                  type="text"
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value)}
                  className="input-field font-mono"
                />
              </div>
            </div>
          </div>

          <div>
            <label htmlFor="occ-bio" className="label">
              Photographer Bio (optional)
            </label>
            <input
              id="occ-bio"
              value={photographerBio}
              onChange={(e) => setPhotographerBio(e.target.value)}
              placeholder="Documented by Atelier Frame Studio"
              className="input-field"
            />
          </div>

          <div className="surface-well p-4 flex flex-wrap items-center justify-between gap-4">
            <label className="inline-flex items-center gap-2.5 text-xs font-medium text-neutral-800 cursor-pointer">
              <input
                type="checkbox"
                checked={slideshowEnabled}
                onChange={(e) => setSlideshowEnabled(e.target.checked)}
                className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900"
              />
              Enable public live venue slideshow
            </label>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-neutral-500">Interval (s)</span>
              <input
                type="number"
                min={2}
                max={30}
                value={slideshowInterval}
                onChange={(e) => setSlideshowInterval(Number(e.target.value) || 5)}
                className="input-field w-20 font-mono tabular-nums"
              />
            </div>
          </div>
        </div>

        {error && (
          <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2.5 pt-2 border-t border-neutral-100">
          <button type="button" onClick={() => navigate('/dashboard')} className="btn-secondary">
            Cancel
          </button>
          <button type="submit" disabled={submitting} className="btn-primary">
            {submitting ? 'Creating...' : 'Create occasion'}
          </button>
        </div>
      </form>
          </div>

          <aside className="lg:col-span-4 lg:sticky lg:top-24 space-y-4">
            <div className="surface-card overflow-hidden shadow-[0_24px_60px_-28px_rgba(24,20,16,0.16)]">
              <div className="h-1.5 w-full" style={{ backgroundColor: accentColor }} />
              <div className="px-4 py-3 bg-stone-50/80 border-b border-neutral-200/70 flex items-center justify-between text-[11px] font-mono text-neutral-500">
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-accent" />
                  Live Guest Preview
                </span>
                <span>{selectedCircleId ? 'Group Only' : 'QR + Selfie'}</span>
              </div>
              <div className="p-5 space-y-4">
                <div className="space-y-1">
                  <p className="text-[11px] font-mono uppercase tracking-wider text-neutral-400">
                    {brandName.trim() || 'Studio Gallery'}
                  </p>
                  <h2 className="text-lg font-display font-bold text-neutral-900">
                    {name.trim() || 'Meera & Rohan Wedding'}
                  </h2>
                  <p className="text-xs text-neutral-500 inline-flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5" />
                    {formatEventDateTime(plannedIso)}
                  </p>
                  {(venue.venueName || venue.venueAddress) && (
                    <p className="text-xs text-neutral-600 inline-flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 shrink-0 text-accent" />
                      <span className="truncate">{venue.venueName || venue.venueAddress}</span>
                    </p>
                  )}
                </div>

                <div className="rounded-xl bg-neutral-950 text-white p-3.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between text-neutral-300 tabular-nums">
                    <span>Guest expiry</span>
                    <span className="font-mono text-white">
                      {durationDays ? `${durationDays} days` : 'Unlimited'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-neutral-300 tabular-nums">
                    <span>Day alert</span>
                    <span className="font-mono text-white">
                      {notifyEnabled ? notifyTime : 'Off'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-neutral-300">
                    <span>Slideshow</span>
                    <span className="font-mono text-white">
                      {slideshowEnabled ? `Live (${slideshowInterval}s)` : 'Private only'}
                    </span>
                  </div>
                </div>

                <p className="text-[11px] text-neutral-500 leading-relaxed">
                  {description.trim() ||
                    'Guests scan the venue QR code, snap a 2-second selfie, and only unlock photos featuring them.'}
                </p>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
