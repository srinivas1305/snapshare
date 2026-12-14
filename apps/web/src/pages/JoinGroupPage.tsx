import { ApiError } from '@snapshare/api-client';
import { formatEventDate } from '@snapshare/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  Images,
  Lock,
  UserPlus,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import BrandMark from '@/components/BrandMark';
import VenueLocationCard from '@/components/VenueLocationCard';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';

export default function JoinGroupPage() {
  const { inviteCode = '' } = useParams();
  const cleanCode = inviteCode.trim().toUpperCase();
  const { user, loading: authLoading } = useAuth();
  const queryClient = useQueryClient();

  const [requestedName, setRequestedName] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (user?.name && !requestedName) {
      setRequestedName(user.name);
    }
  }, [user?.name, requestedName]);

  const previewQuery = useQuery({
    queryKey: ['group-invite-preview', cleanCode, user?.id ?? 'anon'],
    queryFn: () => api.groups.getInvitePreview(cleanCode),
    enabled: Boolean(cleanCode),
    retry: (failureCount, err) =>
      !(err instanceof ApiError && err.status >= 400 && err.status < 500) && failureCount < 2,
  });

  const handleRequestJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requestedName.trim()) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await api.groups.requestToJoin(cleanCode, {
        name: requestedName.trim(),
        note: note.trim() || undefined,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['group-invite-preview', cleanCode] }),
        queryClient.invalidateQueries({ queryKey: ['my-groups'] }),
      ]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send join request');
    } finally {
      setSubmitting(false);
    }
  };

  if (previewQuery.isLoading || authLoading) {
    return (
      <div className="max-w-lg mx-auto px-4 py-14 animate-pulse">
        <div className="surface-card p-8 h-64" />
      </div>
    );
  }

  const invite = previewQuery.data;
  if (!invite) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16">
        <div className="surface-card p-8 text-center space-y-3">
          <h1 className="text-xl font-display font-bold text-neutral-900">Invite link invalid</h1>
          <p className="text-xs text-neutral-500 max-w-sm mx-auto leading-relaxed">
            This occasion group link was not found, expired, or was reset by the host.
          </p>
          <div className="pt-1">
            <Link to="/" className="btn-secondary">
              Return home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const redirectTarget = encodeURIComponent(`/join/${invite.inviteCode}`);
  const membership = invite.myMembership;

  return (
    <div className="relative overflow-x-clip">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_at_top,rgba(200,90,50,0.09),transparent_70%)]"
        aria-hidden="true"
      />
      <div className="relative max-w-lg mx-auto px-4 sm:px-6 py-12 sm:py-16">
        <div className="surface-card overflow-hidden shadow-[0_24px_60px_-28px_rgba(24,20,16,0.16)]">
          <div className="h-1.5 w-full" style={{ backgroundColor: invite.accentColor }} />
          <div className="px-5 py-2.5 bg-stone-50/90 border-b border-neutral-200/70 flex items-center justify-between text-[11px] font-mono text-neutral-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-red-400/70" />
              <span className="w-2 h-2 rounded-full bg-amber-400/70" />
              <span className="w-2 h-2 rounded-full bg-emerald-400/70" />
              <span className="ml-1">Occasion Group Access</span>
            </span>
            <span className="inline-flex items-center gap-1 text-neutral-600">
              <Lock className="w-3 h-3" />
              Private
            </span>
          </div>
          <div className="p-6 sm:p-8 space-y-6">
          <div className="flex items-start gap-4 border-b border-neutral-100 pb-5">
            <BrandMark
              logoUrl={invite.logoUrl}
              name={invite.brandName || invite.name}
              accentColor={invite.accentColor}
              size="lg"
            />
            <div className="min-w-0 space-y-1">
              <p className="section-kicker">
                {invite.brandName || `Hosted by ${invite.ownerName}`}
              </p>
              <h1 className="text-2xl font-display font-bold text-neutral-900 leading-tight">
                {invite.name}
              </h1>
              <p className="text-xs text-neutral-500 tabular-nums">
                {formatEventDate(invite.date)} · {invite.photoCount} occasion photos
                {invite.expiresAt &&
                  ` · ${invite.isExpired ? 'Expired' : 'Open until'} ${formatEventDate(
                    invite.expiresAt
                  )}`}
              </p>
            </div>
          </div>

          {invite.description && (
            <p className="text-xs text-neutral-600 leading-relaxed">{invite.description}</p>
          )}

          <VenueLocationCard
            venueName={invite.venueName}
            venueAddress={invite.venueAddress}
            venueLat={invite.venueLat}
            venueLng={invite.venueLng}
            venuePlaceId={invite.venuePlaceId}
            venueMapUrl={invite.venueMapUrl}
            variant="card"
          />

          {invite.isExpired ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 flex items-start gap-3 text-xs text-amber-900">
              <CalendarClock className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">This occasion group has expired</p>
                <p className="text-amber-800/90 leading-relaxed">
                  Guest access to this event ended after its scheduled window. Contact{' '}
                  <strong>{invite.ownerName}</strong> if you still need access.
                </p>
              </div>
            </div>
          ) : !user ? (
            <div className="space-y-4">
              <div className="surface-well p-4 space-y-1.5 text-xs text-neutral-600">
                <p className="font-medium text-neutral-900">Join the occasion photo group</p>
                <p className="leading-relaxed">
                  Create an account with your name and send a request so{' '}
                  <strong className="text-neutral-900">{invite.ownerName}</strong> can approve your
                  access to view all event photos and scan your selfie.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <Link
                  to={`/register?redirect=${redirectTarget}`}
                  className="btn-primary flex-1 py-2.5"
                >
                  <UserPlus className="w-4 h-4" />
                  Create account to join
                </Link>
                <Link
                  to={`/login?redirect=${redirectTarget}`}
                  className="btn-secondary py-2.5 px-5"
                >
                  Sign in
                </Link>
              </div>
            </div>
          ) : invite.isStudioTeam ? (
            <div className="surface-well p-4 space-y-3 text-xs">
              <p className="font-medium text-neutral-900">
                You already have studio access to this occasion.
              </p>
              <Link to={`/occasions/${invite.occasionId}`} className="btn-primary w-full py-2.5">
                Open studio workspace
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          ) : membership?.status === 'APPROVED' ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-5 space-y-4 text-xs">
              <div className="flex items-start gap-2.5 text-emerald-900">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <div className="space-y-1">
                  <p className="font-display font-semibold text-sm">You&apos;re in the group!</p>
                  <p className="text-emerald-800/90 leading-relaxed">
                    Your request as <strong>{membership.requestedName}</strong> was approved. You can
                    now view all occasion photos or scan your selfie to pull out your own photos.
                  </p>
                </div>
              </div>
              <Link to={`/groups/${invite.occasionId}`} className="btn-primary w-full py-2.5">
                <Images className="w-4 h-4" />
                Open group gallery
              </Link>
            </div>
          ) : membership?.status === 'PENDING' ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-5 space-y-3 text-xs">
              <div className="flex items-start gap-2.5 text-amber-950">
                <Clock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-display font-semibold text-sm">Waiting for host approval</p>
                  <p className="text-amber-900/85 leading-relaxed">
                    Request sent as <strong>{membership.requestedName}</strong>. Once{' '}
                    <strong>{invite.ownerName}</strong> accepts your name, the group gallery will
                    unlock in your account.
                  </p>
                </div>
              </div>
              <Link to="/dashboard" className="btn-secondary w-full py-2">
                Go to your dashboard
              </Link>
            </div>
          ) : (
            <form onSubmit={handleRequestJoin} className="space-y-4">
              {membership?.status === 'DECLINED' && (
                <p className="text-xs text-neutral-600 bg-stone-100 border border-neutral-200 rounded-lg px-3.5 py-2.5">
                  Your previous request was declined. You can update your name or note and send a
                  new request below.
                </p>
              )}

              <div>
                <label htmlFor="join-name" className="label">
                  Your Name (shown to {invite.ownerName})
                </label>
                <input
                  id="join-name"
                  required
                  maxLength={120}
                  value={requestedName}
                  onChange={(e) => setRequestedName(e.target.value)}
                  placeholder="Enter your full name"
                  className="input-field"
                />
              </div>

              <div>
                <label htmlFor="join-note" className="label">
                  Note for host (optional)
                </label>
                <input
                  id="join-note"
                  maxLength={500}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Groom's college friend"
                  className="input-field"
                />
              </div>

              {errorMsg && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
                  {errorMsg}
                </p>
              )}

              <button type="submit" disabled={submitting} className="btn-primary w-full py-2.5">
                <UserPlus className="w-4 h-4" />
                {submitting ? 'Sending request...' : 'Send request to join group'}
              </button>
            </form>
          )}
        </div>
      </div>
      </div>
    </div>
  );
}
