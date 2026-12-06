import {
  computeExpiryIso,
  DURATION_PRESET_DAYS,
  formatEventDate,
} from '@snapshare/shared';
import { CalendarClock } from 'lucide-react';

interface DurationPickerProps {
  eventDate: string;
  value: number | null;
  onChange: (days: number | null) => void;
  disabled?: boolean;
  idPrefix?: string;
}

export default function DurationPicker({
  eventDate,
  value,
  onChange,
  disabled = false,
  idPrefix = 'occ-duration',
}: DurationPickerProps) {
  const normalizedBase = /^\d{4}-\d{2}-\d{2}$/.test(eventDate)
    ? `${eventDate}T12:00:00Z`
    : eventDate;
  const expiresIso = computeExpiryIso(normalizedBase, value);
  const expiresPast = expiresIso ? new Date(expiresIso).getTime() <= Date.now() : false;

  const handleCustomChange = (raw: string) => {
    if (raw === '') {
      onChange(null);
      return;
    }
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.max(1, Math.min(3650, parsed));
    onChange(clamped);
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={`${idPrefix}-custom`} className="label mb-0">
          Gallery Expiry Duration
        </label>
        {expiresIso ? (
          <span
            className={`text-[11px] font-mono tabular-nums px-2 py-0.5 rounded-full border ${
              expiresPast
                ? 'bg-amber-50 text-amber-800 border-amber-200'
                : 'bg-stone-100 text-neutral-700 border-neutral-200/80'
            }`}
          >
            {expiresPast ? 'Expired' : 'Expires'} {formatEventDate(expiresIso)}
          </span>
        ) : (
          <span className="text-[11px] font-mono text-neutral-400">No expiry</span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {DURATION_PRESET_DAYS.map((days) => {
          const active = value === days;
          return (
            <button
              key={days}
              type="button"
              disabled={disabled}
              onClick={() => onChange(days)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium tabular-nums border transition-all duration-150 ${
                active
                  ? 'bg-neutral-900 text-white border-neutral-900 shadow-xs'
                  : 'bg-white text-neutral-700 border-neutral-200 hover:border-neutral-300 hover:bg-stone-50'
              } disabled:opacity-50`}
            >
              {days} {days === 1 ? 'day' : 'days'}
            </button>
          );
        })}

        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange(null)}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all duration-150 ${
            value === null
              ? 'bg-neutral-900 text-white border-neutral-900 shadow-xs'
              : 'bg-white text-neutral-600 border-neutral-200 hover:border-neutral-300 hover:bg-stone-50'
          } disabled:opacity-50`}
        >
          No expiry
        </button>

        <div className="inline-flex items-center gap-1.5 ml-auto">
          <span className="text-xs text-neutral-500">Custom</span>
          <input
            id={`${idPrefix}-custom`}
            type="number"
            min={1}
            max={3650}
            placeholder="Days"
            disabled={disabled}
            value={value ?? ''}
            onChange={(e) => handleCustomChange(e.target.value)}
            aria-label="Custom expiry days"
            className="input-field w-20 py-1.5 px-2.5 text-xs font-mono tabular-nums text-center"
          />
          <span className="text-xs text-neutral-500">days</span>
        </div>
      </div>

      <p
        className={`text-[11px] flex items-center gap-1.5 rounded-lg px-3 py-2 border ${
          expiresPast
            ? 'bg-amber-50/70 border-amber-200 text-amber-800'
            : 'bg-stone-50/90 border-neutral-200/70 text-neutral-500'
        }`}
      >
        <CalendarClock className="w-3.5 h-3.5 shrink-0" />
        {expiresIso ? (
          expiresPast ? (
            <span>
              Calculated expiry <strong>{formatEventDate(expiresIso)}</strong> ({value}{' '}
              {value === 1 ? 'day' : 'days'} from event date) has already passed — choose more
              days or a newer event date if guests still need access.
            </span>
          ) : (
            <span>
              Guest access expires <strong>{formatEventDate(expiresIso)}</strong> ({value}{' '}
              {value === 1 ? 'day' : 'days'} counted from event date).
            </span>
          )
        ) : (
          <span>No expiry set — this gallery remains accessible until you turn it off.</span>
        )}
      </p>
    </div>
  );
}
