import { DEFAULT_ACCENT_COLOR } from '@snapshare/shared';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '@/lib/api';

export default function NewOccasionPage() {
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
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
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      <div>
        <span className="label">New Event Gallery</span>
        <h1 className="text-2xl font-display font-bold text-neutral-900">Create Occasion</h1>
      </div>

      <form
        onSubmit={handleSubmit}
        className="border border-neutral-200 rounded-xl p-6 bg-white space-y-5"
      >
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
              className="input-field"
            />
          </div>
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

        <div className="border-t border-neutral-100 pt-4 space-y-4">
          <h2 className="text-sm font-display font-semibold text-neutral-900">
            Studio Branding & Projector Slideshow
          </h2>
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
                  className="h-9 w-12 rounded border border-neutral-200 cursor-pointer"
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

          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-neutral-700 cursor-pointer">
              <input
                type="checkbox"
                checked={slideshowEnabled}
                onChange={(e) => setSlideshowEnabled(e.target.checked)}
                className="rounded border-neutral-300"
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
                className="input-field w-20 font-mono"
              />
            </div>
          </div>
        </div>

        {error && (
          <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-2">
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
