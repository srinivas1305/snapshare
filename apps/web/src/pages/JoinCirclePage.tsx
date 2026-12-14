import { ApiError } from '@snapshare/api-client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2, Clock, Lock, UserPlus, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';

export default function JoinCirclePage() {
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
    queryKey: ['circle-invite-preview', cleanCode, user?.id ?? 'anon'],
    queryFn: () => api.circles.previewInvite(cleanCode),
    enabled: Boolean(cleanCode),
    retry: (count, err) =>
      !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
  });

  const handleRequestJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requestedName.trim()) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await api.circles.requestJoin(cleanCode, {
        name: requestedName.trim(),
        note: note.trim() || undefined,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['circle-invite-preview', cleanCode] }),
        queryClient.invalidateQueries({ queryKey: ['circles'] }),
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
          <h1 className="text-xl font-display font-bold text-neutral-900">
            Group invite link invalid
          </h1>
          <p className="text-xs text-neutral-500 max-w-sm mx-auto leading-relaxed">
            This group invitation link was not found or was rotated by the group admin.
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

  const redirectTarget = encodeURIComponent(`/circles/join/${invite.inviteCode}`);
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
              <span className="ml-1">Private Group Invite</span>
            </span>
            <span className="inline-flex items-center gap-1 text-neutral-600">
              <Lock className="w-3 h-3" />
              Approval required
            </span>
          </div>
          <div className="p-6 sm:p-8 space-y-6">
          <div className="flex items-start gap-4 border-b border-neutral-100 pb-5">
            <div
              className="w-12 h-12 rounded-xl flex items-center justify-center text-white shrink-0"
              style={{ backgroundColor: invite.accentColor }}
            >
              <Users className="w-6 h-6" />
            </div>
            <div className="min-w-0 space-y-1">
              <p className="section-kicker inline-flex items-center gap-1">
                <Lock className="w-3 h-3" />
                Private SnapShare Group · Hosted by {invite.creatorName}
              </p>
              <h1 className="text-2xl font-display font-bold text-neutral-900 leading-tight">
                {invite.name}
              </h1>
              <p className="text-xs text-neutral-500 tabular-nums">
                {invite.memberCount} member{invite.memberCount === 1 ? '' : 's'} ·{' '}
                {invite.occasionCount} occasion{invite.occasionCount === 1 ? '' : 's'}
              </p>
            </div>
          </div>

          {invite.description && (
            <p className="text-xs text-neutral-600 leading-relaxed">{invite.description}</p>
          )}

          {!user ? (
            <div className="space-y-4">
              <div className="surface-well p-4 space-y-1.5 text-xs text-neutral-600">
                <p className="font-medium text-neutral-900">Sign in to join {invite.name}</p>
                <p className="leading-relaxed">
                  Every occasion created inside this group is restricted to approved members.
                  Create an account or sign in so{' '}
                  <strong className="text-neutral-900">{invite.creatorName}</strong> can admit you.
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
          ) : membership?.status === 'APPROVED' ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-5 space-y-4 text-xs">
              <div className="flex items-start gap-2.5 text-emerald-900">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <div className="space-y-1">
                  <p className="font-semibold">You are in {invite.name}</p>
                  <p className="text-emerald-800/90 leading-relaxed">
                    Open the group space to browse private group occasions, scan your selfie, chat,
                    or create new group occasions.
                  </p>
                </div>
              </div>
              <Link to={`/circles/${invite.circleId}`} className="btn-primary w-full py-2.5">
                Open group
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          ) : membership?.status === 'PENDING' ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-5 space-y-3 text-xs">
              <div className="flex items-start gap-2.5 text-amber-900">
                <Clock className="w-5 h-5 text-amber-600 shrink-0" />
                <div className="space-y-1">
                  <p className="font-semibold">
                    Join request sent as {membership.requestedName}
                  </p>
                  <p className="text-amber-800/90 leading-relaxed">
                    Waiting for <strong>{invite.creatorName}</strong> to approve your request.
                    Private occasions inside this group stay locked until approval.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <form onSubmit={handleRequestJoin} className="space-y-4">
              {membership?.status === 'DECLINED' && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                  Your earlier request was declined. You can update your name and request again.
                </div>
              )}

              <div>
                <label htmlFor="circle-join-name" className="label">
                  Your Name (shown to {invite.creatorName})
                </label>
                <input
                  id="circle-join-name"
                  required
                  value={requestedName}
                  onChange={(e) => setRequestedName(e.target.value)}
                  placeholder="Ananya Verma"
                  className="input-field"
                />
              </div>

              <div>
                <label htmlFor="circle-join-note" className="label">
                  Note (optional)
                </label>
                <input
                  id="circle-join-note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Hey! From the college crew"
                  className="input-field"
                />
              </div>

              {errorMsg && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {errorMsg}
                </p>
              )}

              <button type="submit" disabled={submitting} className="btn-primary w-full py-2.5">
                {submitting ? 'Sending request...' : 'Request to join group'}
              </button>
            </form>
          )}
        </div>
      </div>
      </div>
    </div>
  );
}
