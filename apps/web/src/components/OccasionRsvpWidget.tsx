import type { OccasionRsvpSummary } from '@snapshare/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, ChevronUp, Users, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

interface OccasionRsvpWidgetProps {
  occasionId: string;
  rsvp: OccasionRsvpSummary;
  compact?: boolean;
  onUpdated?: (next: OccasionRsvpSummary) => void;
}

export default function OccasionRsvpWidget({
  occasionId,
  rsvp,
  compact = false,
  onUpdated,
}: OccasionRsvpWidgetProps) {
  const queryClient = useQueryClient();
  const [current, setCurrent] = useState<OccasionRsvpSummary>(rsvp);
  const [declineOpen, setDeclineOpen] = useState(false);
  const [declineNote, setDeclineNote] = useState('');
  const [showGuests, setShowGuests] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setCurrent(rsvp);
  }, [rsvp]);

  const submitRsvp = async (status: 'ACCEPTED' | 'DECLINED', note?: string | null) => {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const updated = await api.occasions.respondRsvp(occasionId, status, note);
      setCurrent(updated);
      setDeclineOpen(false);
      setDeclineNote('');
      onUpdated?.(updated);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['circles'] }),
        queryClient.invalidateQueries({ queryKey: ['circle-detail'] }),
        queryClient.invalidateQueries({ queryKey: ['circle-chat'] }),
        queryClient.invalidateQueries({ queryKey: ['group-gallery', occasionId] }),
        queryClient.invalidateQueries({ queryKey: ['occasion-rsvps', occasionId] }),
      ]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save response');
    } finally {
      setSubmitting(false);
    }
  };

  const statusPillClass =
    current.myStatus === 'ACCEPTED'
      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
      : current.myStatus === 'DECLINED'
      ? 'bg-stone-100 text-neutral-600 border-neutral-200'
      : 'bg-amber-50 text-amber-800 border-amber-200';

  const statusLabel =
    current.myStatus === 'ACCEPTED'
      ? 'Going'
      : current.myStatus === 'DECLINED'
      ? 'Declined'
      : 'Invited';

  return (
    <div
      className={`rounded-xl border border-neutral-200/80 bg-stone-50/70 ${
        compact ? 'p-3 space-y-2.5' : 'p-4 space-y-3'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {current.myStatus && (
            <span
              className={`inline-flex items-center gap-1 font-mono text-[10px] uppercase px-2 py-0.5 rounded-full border ${statusPillClass}`}
            >
              {statusLabel}
            </span>
          )}
          <span className="inline-flex items-center gap-1 font-medium text-neutral-800 tabular-nums">
            <Users className="w-3.5 h-3.5 text-neutral-500" />
            Attending ({current.acceptedCount})
          </span>
          {(current.pendingCount > 0 || current.declinedCount > 0) && (
            <span className="text-[11px] font-mono text-neutral-500 tabular-nums">
              · {current.pendingCount} invited · {current.declinedCount} declined
            </span>
          )}
        </div>

        {current.myStatus && (
          <div className="flex items-center gap-1.5">
            {current.myStatus !== 'ACCEPTED' && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void submitRsvp('ACCEPTED', null)}
                className="btn-primary text-[11px] py-1 px-2.5"
              >
                <Check className="w-3 h-3" />
                Accept
              </button>
            )}
            {current.myStatus !== 'DECLINED' && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => setDeclineOpen((prev) => !prev)}
                className="btn-secondary text-[11px] py-1 px-2.5"
              >
                <X className="w-3 h-3" />
                {current.myStatus === 'ACCEPTED' ? "Can't go" : 'Decline'}
              </button>
            )}
          </div>
        )}
      </div>

      {current.myStatus === 'DECLINED' && current.myNote && (
        <p className="text-[11px] text-neutral-500 italic">Your note: “{current.myNote}”</p>
      )}

      {declineOpen && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitRsvp('DECLINED', declineNote.trim() || null);
          }}
          className="bg-white border border-neutral-200 rounded-lg p-3 space-y-2.5"
        >
          <input
            type="text"
            maxLength={500}
            value={declineNote}
            onChange={(e) => setDeclineNote(e.target.value)}
            placeholder="Optional note (e.g. Out of town this weekend)"
            aria-label="Optional decline note"
            className="input-field text-xs py-1.5"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeclineOpen(false)}
              className="btn-secondary text-[11px] py-1 px-2.5"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="btn-primary text-[11px] py-1 px-3"
            >
              {submitting ? 'Saving...' : 'Confirm decline'}
            </button>
          </div>
        </form>
      )}

      {errorMsg && (
        <p className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded px-2.5 py-1.5">
          {errorMsg}
        </p>
      )}

      {/* Attending chips */}
      {current.attendees.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {current.attendees.map((person) => (
            <span
              key={person.userId}
              title={person.note ? `${person.name}: ${person.note}` : person.name}
              className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md bg-white border border-neutral-200/90 text-neutral-800"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              <span>{person.name}</span>
              {person.isHost && (
                <span className="text-[9px] font-mono uppercase text-neutral-400">Host</span>
              )}
            </span>
          ))}
        </div>
      )}

      {current.invitations.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setShowGuests((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-neutral-600 hover:text-neutral-900"
          >
            {showGuests ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            {showGuests
              ? 'Hide guest list'
              : `See guest responses (${current.invitations.length})`}
          </button>

          {showGuests && (
            <div className="mt-2 bg-white border border-neutral-200/80 rounded-lg divide-y divide-neutral-100">
              {current.invitations.map((member) => (
                <div
                  key={member.userId}
                  className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                >
                  <div className="min-w-0">
                    <span className="font-medium text-neutral-900">{member.name}</span>
                    {member.isHost && (
                      <span className="ml-1.5 text-[10px] font-mono text-neutral-400">Host</span>
                    )}
                    {member.note && (
                      <p className="text-neutral-500 truncate">“{member.note}”</p>
                    )}
                  </div>
                  <span
                    className={`font-mono text-[10px] uppercase px-2 py-0.5 rounded-full border ${
                      member.status === 'ACCEPTED'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : member.status === 'DECLINED'
                        ? 'bg-stone-100 text-neutral-600 border-neutral-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    {member.status === 'ACCEPTED'
                      ? 'Going'
                      : member.status === 'DECLINED'
                      ? 'Declined'
                      : 'Invited'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
