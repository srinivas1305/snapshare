import { DEFAULT_ACCENT_COLOR, DEFAULT_DURATION_DAYS, toDateInputValue } from '@snapshare/shared';
import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import DurationPicker from '@/components/DurationPicker';
import { api } from '@/lib/api';

export default function NewOccasionPage() {
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [date, setDate] = useState(() => toDateInputValue());
  const [durationDays, setDurationDays] = useState<number | null>(DEFAULT_DURATION_DAYS);
  const [description, setDescription] = useState('');
  const [brandName, setBrandName] = useState('');
  const [accentColor, setAccentColor] = useState(DEFAULT_ACCENT_COLOR);
  const [photographerBio, setPhotographerBio] = useState('');
  const [slideshowEnabled, setSlideshowEnabled] = useState(false);
  const [slideshowInterval, setSlideshowInterval] = useState(5);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const created = await api.occasions.create({
        name: name.trim(),
        date: new Date(`${date}T12:00:00Z`).toISOString(),
        durationDays,
        description: description.trim() || null,
        brandName: brandName.trim() || null,
        accentColor,
        photographerBio: photographerBio.trim() || null,
        slideshowEnabled,
        slideshowInterval,
      });
      navigate(`/occasions/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create occasion');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      <div className="space-y-2 border-b border-neutral-200/80 pb-5">
        <Link
          to="/dashboard"
          className="inline-flex items-center gap-1.5 text-xs font-mono text-neutral-500 hover:text-neutral-900 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to occasions
        </Link>
        <div>
          <span className="section-kicker">New Event Gallery</span>
          <h1 className="text-2xl sm:text-3xl font-display font-bold text-neutral-900 mt-0.5">
            Create Occasion
          </h1>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="surface-card p-6 sm:p-8 space-y-6">
        <div className="space-y-4">
          <h2 className="text-sm font-display font-semibold text-neutral-900">Event Details</h2>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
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
            <div>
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
          </div>

          <DurationPicker
            eventDate={date}
            value={durationDays}
            onChange={setDurationDays}
            idPrefix="new-occ-duration"
          />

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
  );
}
