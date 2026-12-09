import type { PhotoReactionSummary } from '@snapshare/api-client';
import { PHOTO_REACTION_OPTIONS } from '@snapshare/shared';
import { Heart, SmilePlus, Users } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';

const EMPTY_SUMMARY: PhotoReactionSummary = {
  totalCount: 0,
  peopleCount: 0,
  likePeopleCount: 0,
  counts: [],
  reactors: [],
};

function applyOptimisticToggle(
  current: PhotoReactionSummary,
  emoji: string
): PhotoReactionSummary {
  const existing = current.counts.find((c) => c.emoji === emoji);
  const hadAnyBefore = current.counts.some((c) => c.reacted);
  let nextCounts = [...current.counts];

  if (existing?.reacted) {
    if (existing.count <= 1) {
      nextCounts = nextCounts.filter((c) => c.emoji !== emoji);
    } else {
      nextCounts = nextCounts.map((c) =>
        c.emoji === emoji ? { ...c, count: c.count - 1, reacted: false } : c
      );
    }
  } else if (existing) {
    nextCounts = nextCounts.map((c) =>
      c.emoji === emoji ? { ...c, count: c.count + 1, reacted: true } : c
    );
  } else {
    nextCounts.push({ emoji, count: 1, reacted: true });
  }

  const hasAnyAfter = nextCounts.some((c) => c.reacted);
  const prevPeople = current.peopleCount ?? (current.totalCount > 0 ? 1 : 0);
  const nextPeople =
    !hadAnyBefore && hasAnyAfter
      ? prevPeople + 1
      : hadAnyBefore && !hasAnyAfter
      ? Math.max(0, prevPeople - 1)
      : prevPeople;

  return {
    ...current,
    totalCount: nextCounts.reduce((acc, item) => acc + item.count, 0),
    peopleCount: nextPeople,
    counts: nextCounts,
  };
}

interface PhotoReactionsBarProps {
  photoId: string;
  summary?: PhotoReactionSummary;
  accessToken?: string | null;
  useAuth?: boolean;
  variant?: 'light' | 'dark';
  compact?: boolean;
  onSummaryUpdated?: (photoId: string, summary: PhotoReactionSummary) => void;
}

export default function PhotoReactionsBar({
  photoId,
  summary,
  accessToken = null,
  useAuth = true,
  variant = 'light',
  compact = false,
  onSummaryUpdated,
}: PhotoReactionsBarProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [localSummary, setLocalSummary] = useState<PhotoReactionSummary>(summary ?? EMPTY_SUMMARY);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [reactorsOpen, setReactorsOpen] = useState(false);
  const [pendingEmoji, setPendingEmoji] = useState<string | null>(null);

  useEffect(() => {
    setLocalSummary(summary ?? EMPTY_SUMMARY);
  }, [summary]);

  useEffect(() => {
    if (!pickerOpen && !reactorsOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setPickerOpen(false);
        setReactorsOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPickerOpen(false);
        setReactorsOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [pickerOpen, reactorsOpen]);

  const activeSummary = summary ?? localSummary;
  const heartItem = activeSummary.counts.find((c) => c.emoji === '❤️');
  const otherCounts = activeSummary.counts.filter((c) => c.emoji !== '❤️');
  const reactors = activeSummary.reactors ?? [];
  const peopleCount = activeSummary.peopleCount ?? reactors.length;

  const peopleLabel =
    reactors.length > 0
      ? reactors.length === 1
        ? reactors[0].name
        : reactors.length === 2
        ? `${reactors[0].name}, ${reactors[1].name}`
        : `${reactors[0].name}, ${reactors[1].name} +${reactors.length - 2}`
      : peopleCount > 0
      ? `${peopleCount} ${peopleCount === 1 ? 'person' : 'people'}`
      : null;

  const handleToggle = async (emoji: string) => {
    if (pendingEmoji) return;
    const previous = activeSummary;
    const optimistic = applyOptimisticToggle(previous, emoji);

    setLocalSummary(optimistic);
    onSummaryUpdated?.(photoId, optimistic);
    setPickerOpen(false);
    setPendingEmoji(emoji);

    try {
      const res = await api.photos.toggleReaction(
        photoId,
        { emoji, token: accessToken ?? undefined },
        useAuth
      );
      setLocalSummary(res.summary);
      onSummaryUpdated?.(photoId, res.summary);
    } catch {
      setLocalSummary(previous);
      onSummaryUpdated?.(photoId, previous);
    } finally {
      setPendingEmoji(null);
    }
  };

  const isDark = variant === 'dark';

  return (
    <div
      ref={containerRef}
      className="relative flex flex-wrap items-center gap-1.5"
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={() => void handleToggle('❤️')}
        disabled={pendingEmoji !== null}
        aria-label={heartItem?.reacted ? 'Unlike photo' : 'Like photo'}
        aria-pressed={Boolean(heartItem?.reacted)}
        className={`inline-flex items-center gap-1 rounded-full border transition-all duration-150 tabular-nums ${
          compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
        } ${
          heartItem?.reacted
            ? isDark
              ? 'bg-rose-500/25 border-rose-400/60 text-rose-100 font-medium'
              : 'bg-rose-50 border-rose-200 text-rose-700 font-medium'
            : isDark
            ? 'bg-white/10 border-white/15 text-neutral-200 hover:bg-white/20'
            : 'bg-white border-neutral-200 text-neutral-600 hover:border-neutral-300 hover:text-neutral-900'
        }`}
      >
        <Heart
          className={`${compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} ${
            heartItem?.reacted ? 'fill-current' : ''
          }`}
        />
        <span>{heartItem && heartItem.count > 0 ? heartItem.count : 'Like'}</span>
      </button>

      {otherCounts.map((item) => (
        <button
          key={item.emoji}
          type="button"
          onClick={() => void handleToggle(item.emoji)}
          disabled={pendingEmoji !== null}
          aria-label={`Toggle ${item.emoji} reaction`}
          aria-pressed={item.reacted}
          className={`inline-flex items-center gap-1 rounded-full border transition-all duration-150 tabular-nums ${
            compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
          } ${
            item.reacted
              ? isDark
                ? 'bg-white/25 border-white/50 text-white font-medium'
                : 'bg-stone-100 border-neutral-900/40 text-neutral-900 font-medium'
              : isDark
              ? 'bg-white/10 border-white/15 text-neutral-200 hover:bg-white/20'
              : 'bg-stone-50 border-neutral-200 text-neutral-700 hover:border-neutral-300'
          }`}
        >
          <span>{item.emoji}</span>
          <span>{item.count}</span>
        </button>
      ))}

      <button
        type="button"
        onClick={() => {
          setReactorsOpen(false);
          setPickerOpen((open) => !open);
        }}
        disabled={pendingEmoji !== null}
        aria-label="Add emoji reaction"
        aria-expanded={pickerOpen}
        title="React with an emoji"
        className={`inline-flex items-center justify-center rounded-full border transition-all duration-150 ${
          compact ? 'w-6 h-5 text-[11px]' : 'px-2 py-1 text-xs gap-1'
        } ${
          isDark
            ? 'bg-white/10 border-white/15 text-neutral-200 hover:bg-white/20'
            : 'bg-white border-neutral-200 text-neutral-500 hover:border-neutral-300 hover:text-neutral-900'
        }`}
      >
        <SmilePlus className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
        {!compact && <span>React</span>}
      </button>

      {peopleLabel && (
        <button
          type="button"
          onClick={() => {
            if (reactors.length === 0) return;
            setPickerOpen(false);
            setReactorsOpen((open) => !open);
          }}
          aria-label={`View people who reacted (${peopleCount})`}
          aria-expanded={reactors.length > 0 ? reactorsOpen : undefined}
          className={`inline-flex items-center gap-1 rounded-full transition-colors tabular-nums ${
            compact ? 'text-[10px] px-1.5 py-0.5' : 'text-[11px] px-2 py-0.5'
          } ${
            reactors.length > 0 ? 'cursor-pointer' : 'cursor-default'
          } ${
            isDark
              ? 'text-neutral-300 hover:text-white'
              : 'text-neutral-500 hover:text-neutral-900'
          }`}
        >
          <Users className="w-3 h-3 shrink-0" />
          <span className="truncate max-w-[140px]">{peopleLabel}</span>
        </button>
      )}

      {reactorsOpen && reactors.length > 0 && (
        <div
          role="dialog"
          aria-label="People who reacted"
          className={`absolute bottom-full mb-1.5 left-0 z-40 w-56 rounded-xl border p-2.5 shadow-xl space-y-1.5 ${
            isDark
              ? 'bg-neutral-900 border-white/20 text-white'
              : 'bg-white border-neutral-200 text-neutral-900'
          }`}
        >
          <p
            className={`text-[10px] font-mono uppercase tracking-wider px-1 ${
              isDark ? 'text-neutral-400' : 'text-neutral-500'
            }`}
          >
            {peopleCount} {peopleCount === 1 ? 'person' : 'people'} reacted
          </p>
          <div className="max-h-40 overflow-y-auto divide-y divide-neutral-200/20">
            {reactors.map((r, idx) => (
              <div
                key={`${r.name}-${idx}`}
                className="flex items-center justify-between gap-2 py-1 px-1 text-xs"
              >
                <span className="truncate font-medium">{r.name}</span>
                <span className="shrink-0 tracking-wide">{r.emojis.join(' ')}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {pickerOpen && (
        <div
          role="menu"
          aria-label="Choose an emoji reaction"
          className={`absolute bottom-full mb-1.5 left-0 z-40 flex items-center gap-1 rounded-full border px-2 py-1.5 shadow-lg ${
            isDark
              ? 'bg-neutral-900 border-white/20 text-white'
              : 'bg-white border-neutral-200 text-neutral-900'
          }`}
        >
          {PHOTO_REACTION_OPTIONS.map((opt) => {
            const active = activeSummary.counts.some(
              (item) => item.emoji === opt.emoji && item.reacted
            );
            return (
              <button
                key={opt.emoji}
                type="button"
                role="menuitem"
                title={opt.label}
                aria-label={`React with ${opt.label} ${opt.emoji}`}
                onClick={() => void handleToggle(opt.emoji)}
                className={`w-7 h-7 rounded-full flex items-center justify-center text-sm transition-transform duration-150 hover:scale-110 ${
                  active
                    ? isDark
                      ? 'bg-white/20 ring-1 ring-white/40'
                      : 'bg-stone-100 ring-1 ring-neutral-900/25'
                    : isDark
                    ? 'hover:bg-white/10'
                    : 'hover:bg-stone-100'
                }`}
              >
                {opt.emoji}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
