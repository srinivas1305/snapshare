import { ApiError } from '@snapshare/api-client';
import type { CircleMemberRole } from '@snapshare/api-client';
import { formatEventDate, formatEventDateTime } from '@snapshare/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  Copy,
  Lock,
  MailPlus,
  Plus,
  RefreshCw,
  Settings,
  Shield,
  Trash2,
  UserCheck,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import BrandMark from '@/components/BrandMark';
import OccasionRsvpWidget from '@/components/OccasionRsvpWidget';
import VenueLocationCard from '@/components/VenueLocationCard';
import { useAuth } from '@/contexts/AuthContext';
import { api, resolveMediaUrl } from '@/lib/api';

function OccasionMosaic({
  previewPhotoIds,
  mediaToken,
  label,
}: {
  previewPhotoIds: string[];
  mediaToken?: string | null;
  label: string;
}) {
  if (previewPhotoIds.length === 0 || !mediaToken) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-neutral-400">
        <Camera className="w-5 h-5" />
        <span className="text-[11px] font-mono">No photos yet</span>
      </div>
    );
  }
  const tiles = previewPhotoIds.slice(0, 4);
  return (
    <div
      className={`w-full h-full grid gap-0.5 ${
        tiles.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
      }`}
    >
      {tiles.map((pid, idx) => (
        <img
          key={pid}
          src={resolveMediaUrl(`/api/v1/photos/${pid}/serve?type=thumb`, mediaToken)}
          alt={`${label} preview ${idx + 1}`}
          loading="lazy"
          className="w-full h-full object-cover bg-stone-200"
        />
      ))}
    </div>
  );
}

export default function CircleDetailPage() {
  const { circleId = '' } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [copiedLink, setCopiedLink] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<CircleMemberRole>('MEMBER');
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittingInvite, setSubmittingInvite] = useState(false);
  const [rotating, setRotating] = useState(false);

  const detailQuery = useQuery({
    queryKey: ['circle-detail', circleId],
    queryFn: () => api.circles.get(circleId, window.location.origin),
    enabled: Boolean(circleId),
    retry: (count, err) =>
      !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
  });

  const refreshCircle = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['circle-detail', circleId] }),
      queryClient.invalidateQueries({ queryKey: ['circles'] }),
    ]);
  };

  if (detailQuery.isLoading) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-6 animate-pulse">
        <div className="surface-card h-44" />
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          <div className="surface-card h-56" />
          <div className="surface-card h-56" />
        </div>
      </div>
    );
  }

  if (detailQuery.error || !detailQuery.data) {
    const err = detailQuery.error;
    const isForbidden = err instanceof ApiError && err.status === 403;
    return (
      <div className="max-w-lg mx-auto px-4 py-16">
        <div className="surface-card p-8 text-center space-y-3">
          <div className="w-11 h-11 rounded-xl bg-stone-100 border border-neutral-200 mx-auto flex items-center justify-center text-neutral-600">
            <Lock className="w-5 h-5" />
          </div>
          <h1 className="text-xl font-display font-bold text-neutral-900">
            {isForbidden ? 'Private group access required' : 'Group not found'}
          </h1>
          <p className="text-xs text-neutral-500 leading-relaxed">
            {err instanceof Error
              ? err.message
              : 'You must be an approved member to view this group and its occasions.'}
          </p>
          <div className="pt-2">
            <Link to="/dashboard" className="btn-secondary">
              Back to dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const { circle, members, occasions, canCreateOccasion } = detailQuery.data;
  const isAdmin = circle.myRole === 'ADMIN' || circle.createdById === user?.id;
  const isCreator = circle.createdById === user?.id;

  if (circle.myStatus !== 'APPROVED') {
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <div className="surface-card overflow-hidden">
          <div className="h-1.5 w-full" style={{ backgroundColor: circle.accentColor }} />
          <div className="p-8 text-center space-y-3">
            <h1 className="text-xl font-display font-bold text-neutral-900">{circle.name}</h1>
            <p className="text-xs text-neutral-600 leading-relaxed">
              Your join request is awaiting approval from <strong>{circle.creatorName}</strong>.
              Group occasions stay private until your membership is approved.
            </p>
            <div className="pt-2">
              <Link to="/dashboard" className="btn-secondary">
                Back to dashboard
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const pendingRequests = members.filter((m) => m.status === 'PENDING');
  const invitedPending = members.filter((m) => m.status === 'INVITED');
  const approvedMembers = members.filter((m) => m.status === 'APPROVED');

  const handleCopyInviteLink = async () => {
    if (!circle.inviteUrl) return;
    await navigator.clipboard.writeText(circle.inviteUrl);
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 1800);
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    setSubmittingInvite(true);
    setErrorMsg(null);
    setBusyMsg(null);
    try {
      await api.circles.inviteEmail(circle.id, {
        email: inviteEmail.trim(),
        name: inviteName.trim() || null,
        role: inviteRole,
      });
      setInviteEmail('');
      setInviteName('');
      setBusyMsg('Group invitation sent.');
      await refreshCircle();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send group invitation');
    } finally {
      setSubmittingInvite(false);
    }
  };

  const handleReview = async (memberId: string, action: 'approve' | 'decline') => {
    setErrorMsg(null);
    try {
      await api.circles.reviewRequest(circle.id, memberId, action);
      await refreshCircle();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update request');
    }
  };

  const handleRemoveMember = async (memberId: string, label: string, isSelf: boolean) => {
    const promptText = isSelf
      ? `Leave "${circle.name}"? You will lose access to its group occasions.`
      : `Remove ${label} from "${circle.name}"?`;
    if (!window.confirm(promptText)) return;
    setErrorMsg(null);
    try {
      await api.circles.removeMember(circle.id, memberId);
      if (isSelf) {
        await queryClient.invalidateQueries({ queryKey: ['circles'] });
        navigate('/dashboard');
        return;
      }
      await refreshCircle();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to remove member');
    }
  };

  const handleRotateLink = async () => {
    if (!window.confirm('Generate a new group invite link? The previous link will stop working.')) {
      return;
    }
    setRotating(true);
    setErrorMsg(null);
    try {
      await api.circles.rotateInvite(circle.id, window.location.origin);
      await refreshCircle();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to rotate invite link');
    } finally {
      setRotating(false);
    }
  };

  const handleToggleMemberCreate = async () => {
    setErrorMsg(null);
    try {
      await api.circles.update(
        circle.id,
        { allowMemberOccasions: !circle.allowMemberOccasions },
        window.location.origin
      );
      await refreshCircle();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update group setting');
    }
  };

  const handleDeleteGroup = async () => {
    if (
      !window.confirm(
        `Delete "${circle.name}" and ALL occasions & photos created inside this group permanently?`
      )
    ) {
      return;
    }
    setErrorMsg(null);
    try {
      await api.circles.remove(circle.id);
      await queryClient.invalidateQueries({ queryKey: ['circles'] });
      await queryClient.invalidateQueries({ queryKey: ['occasions'] });
      navigate('/dashboard');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete group');
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="space-y-4">
        <Link
          to="/dashboard"
          className="inline-flex items-center gap-1.5 text-xs font-mono text-neutral-500 hover:text-neutral-900 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to dashboard
        </Link>

        <header className="surface-card overflow-hidden">
          <div className="h-1.5 w-full" style={{ backgroundColor: circle.accentColor }} />
          <div className="p-6 sm:p-7 flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2 min-w-0 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2.5 py-0.5 rounded-full bg-stone-100 text-neutral-800 border border-neutral-200">
                  <Lock className="w-3 h-3" />
                  Group-Only Access
                </span>
                <span className="badge-mono text-[11px] py-0.5">{circle.myRole}</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-display font-bold text-neutral-900">
                {circle.name}
              </h1>
              {circle.description && (
                <p className="text-xs sm:text-sm text-neutral-600 leading-relaxed">
                  {circle.description}
                </p>
              )}
              <p className="text-xs text-neutral-500 tabular-nums">
                {approvedMembers.length} member{approvedMembers.length === 1 ? '' : 's'} ·{' '}
                {occasions.length} occasion{occasions.length === 1 ? '' : 's'} · Host:{' '}
                {circle.creatorName}
              </p>
            </div>

            {canCreateOccasion && (
              <Link
                to={`/occasions/new?circleId=${circle.id}`}
                className="btn-primary shrink-0"
                data-testid="circle-create-occasion-btn"
              >
                <Plus className="w-4 h-4" />
                Create Occasion
              </Link>
            )}
          </div>
        </header>
      </div>

      {errorMsg && (
        <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-2.5">
          {errorMsg}
        </div>
      )}
      {busyMsg && (
        <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-2.5">
          {busyMsg}
        </div>
      )}

      {/* Occasions within this Group */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-display font-bold text-neutral-900">
              Group Occasions ({occasions.length})
            </h2>
            <p className="text-xs text-neutral-500 mt-0.5">
              Every occasion created here is visible and searchable exclusively inside{' '}
              <strong>{circle.name}</strong>.
            </p>
          </div>
          {canCreateOccasion && (
            <Link
              to={`/occasions/new?circleId=${circle.id}`}
              className="btn-secondary text-xs py-2 px-3.5"
              title="Create a restricted occasion inside this group"
            >
              <Plus className="w-4 h-4" />
              New occasion in group
            </Link>
          )}
        </div>

        {occasions.length === 0 ? (
          <div className="surface-well p-10 text-center space-y-3">
            <div className="w-11 h-11 rounded-xl bg-white border border-neutral-200 mx-auto flex items-center justify-center text-neutral-600">
              <Camera className="w-5 h-5" />
            </div>
            <h3 className="text-base font-display font-semibold text-neutral-900">
              No occasions in {circle.name} yet
            </h3>
            <p className="text-xs text-neutral-500 max-w-md mx-auto leading-relaxed">
              Create your first group occasion to upload photos, scan selfies, chat, and keep every
              memory private to your group members.
            </p>
            {canCreateOccasion && (
              <div className="pt-1">
                <Link to={`/occasions/new?circleId=${circle.id}`} className="btn-primary">
                  <Plus className="w-4 h-4" />
                  Create group occasion
                </Link>
              </div>
            )}
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {occasions.map((occ) => (
              <div
                key={occ.id}
                className="surface-card overflow-hidden flex flex-col justify-between hover:border-neutral-300 transition-all duration-150"
              >
                <Link
                  to={`/groups/${occ.id}`}
                  className="relative block aspect-[16/10] bg-stone-100 overflow-hidden border-b border-neutral-100"
                >
                  <OccasionMosaic
                    previewPhotoIds={occ.previewPhotoIds}
                    mediaToken={occ.mediaToken}
                    label={occ.name}
                  />
                  <span
                    className="absolute inset-x-0 top-0 h-1"
                    style={{ backgroundColor: occ.accentColor }}
                  />
                  <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 text-[10px] font-mono uppercase px-2 py-0.5 rounded-md bg-white/95 text-neutral-800 border border-neutral-200 backdrop-blur-sm">
                    <Lock className="w-2.5 h-2.5" />
                    Group Only
                  </span>
                  {occ.isExpired && (
                    <span className="absolute top-2.5 right-2.5 text-[10px] font-mono uppercase px-2 py-0.5 rounded-md bg-amber-100/95 text-amber-900 border border-amber-300">
                      Expired
                    </span>
                  )}
                </Link>

                <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <BrandMark
                      logoUrl={occ.logoUrl}
                      name={occ.brandName || occ.name}
                      accentColor={occ.accentColor}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <Link
                        to={`/groups/${occ.id}`}
                        className="block text-base font-display font-semibold text-neutral-900 truncate hover:underline underline-offset-4"
                      >
                        {occ.name}
                      </Link>
                      <p className="text-xs text-neutral-500 tabular-nums">
                        {formatEventDateTime(occ.date)} · by {occ.creatorName}
                      </p>
                      <VenueLocationCard
                        venueName={occ.venueName}
                        venueAddress={occ.venueAddress}
                        venueMapUrl={occ.venueMapUrl}
                        variant="inline"
                      />
                    </div>
                  </div>

                  {occ.rsvp && (
                    <OccasionRsvpWidget occasionId={occ.id} rsvp={occ.rsvp} compact />
                  )}

                  <div className="space-y-2.5 pt-3 border-t border-neutral-100">
                    <div className="flex items-center justify-between text-[11px] font-mono text-neutral-500 tabular-nums">
                      <span>
                        {occ.photoCount} photo{occ.photoCount === 1 ? '' : 's'}
                      </span>
                      <span>Code {occ.accessCode}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/groups/${occ.id}`}
                        className="btn-primary text-xs py-1.5 px-3 flex-1 justify-center"
                      >
                        Photos & chat
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                      <Link
                        to={`/gallery/${occ.accessCode}`}
                        className="btn-secondary text-xs py-1.5 px-2.5"
                        title="Find your photos with a selfie"
                      >
                        Selfie scan
                      </Link>
                      {occ.isStudioTeam && (
                        <Link
                          to={`/occasions/${occ.id}`}
                          className="btn-secondary text-xs py-1.5 px-2.5"
                          title="Upload & manage occasion"
                        >
                          Manage
                        </Link>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Invitations, Requests, Settings & Members */}
      <div className="grid lg:grid-cols-12 gap-6">
        {isAdmin && (
          <section className="lg:col-span-5 space-y-5">
            {circle.inviteUrl && (
              <div className="surface-card p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-display font-semibold text-neutral-900">
                    Invite Link
                  </h2>
                  <button
                    type="button"
                    disabled={rotating}
                    onClick={() => void handleRotateLink()}
                    className="text-xs text-neutral-500 hover:text-neutral-900 inline-flex items-center gap-1"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Rotate link
                  </button>
                </div>
                <p className="text-xs text-neutral-500 leading-relaxed">
                  Share this link with friends. Anyone requesting to join appears below for your
                  approval before seeing group occasions.
                </p>
                <div className="flex items-center gap-2">
                  <input
                    readOnly
                    value={circle.inviteUrl}
                    className="input-field font-mono text-xs bg-stone-50"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopyInviteLink()}
                    className="btn-secondary shrink-0 px-3"
                  >
                    {copiedLink ? (
                      <Check className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
            )}

            <form onSubmit={handleInviteSubmit} className="surface-card p-5 space-y-3">
              <h2 className="text-sm font-display font-semibold text-neutral-900 inline-flex items-center gap-2">
                <MailPlus className="w-4 h-4" />
                Invite Member by Email
              </h2>
              <div className="space-y-2.5">
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="friend@example.com"
                  className="input-field"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                    placeholder="Name (optional)"
                    className="input-field"
                  />
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as CircleMemberRole)}
                    className="input-field"
                  >
                    <option value="MEMBER">Member</option>
                    <option value="ADMIN">Admin</option>
                  </select>
                </div>
              </div>
              <button
                type="submit"
                disabled={submittingInvite}
                className="btn-primary w-full py-2 text-xs"
              >
                {submittingInvite ? 'Sending...' : 'Send group invitation'}
              </button>
            </form>

            <div className="surface-card p-5 space-y-3">
              <h2 className="text-sm font-display font-semibold text-neutral-900 inline-flex items-center gap-2">
                <Settings className="w-4 h-4" />
                Group Permissions
              </h2>
              <label className="flex items-start gap-2.5 text-xs text-neutral-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={circle.allowMemberOccasions}
                  onChange={() => void handleToggleMemberCreate()}
                  className="mt-0.5 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900"
                />
                <span>
                  Allow all approved members to create restricted occasions inside{' '}
                  <strong>{circle.name}</strong>
                </span>
              </label>

              {isCreator && (
                <div className="pt-3 border-t border-neutral-100">
                  <button
                    type="button"
                    onClick={() => void handleDeleteGroup()}
                    className="btn-danger text-xs py-1.5 px-3"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete group permanently
                  </button>
                </div>
              )}
            </div>
          </section>
        )}

        <section className={`${isAdmin ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-5`}>
          {isAdmin && pendingRequests.length > 0 && (
            <div className="surface-card border-l-4 border-l-accent p-5 space-y-3">
              <h2 className="text-sm font-display font-semibold text-neutral-900 inline-flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-accent" />
                Pending Join Requests ({pendingRequests.length})
              </h2>
              <div className="space-y-2.5">
                {pendingRequests.map((req) => (
                  <div
                    key={req.id}
                    className="flex flex-wrap items-center justify-between gap-3 bg-stone-50 border border-neutral-200/80 rounded-lg px-4 py-3 text-xs"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-medium text-neutral-900">{req.requestedName}</p>
                      <p className="text-neutral-500">
                        {req.userEmail}
                        {req.note ? ` · "${req.note}"` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleReview(req.id, 'approve')}
                        className="btn-primary text-xs py-1.5 px-3"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleReview(req.id, 'decline')}
                        className="btn-secondary text-xs py-1.5 px-3"
                      >
                        <X className="w-3.5 h-3.5" />
                        Decline
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="surface-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-display font-semibold text-neutral-900 inline-flex items-center gap-2">
                <Users className="w-4 h-4" />
                Members ({approvedMembers.length})
              </h2>
              {invitedPending.length > 0 && isAdmin && (
                <span className="text-[11px] font-mono text-neutral-500 tabular-nums">
                  {invitedPending.length} email invite{invitedPending.length === 1 ? '' : 's'}{' '}
                  pending
                </span>
              )}
            </div>

            <div className="divide-y divide-neutral-100">
              {approvedMembers.map((member) => {
                const isSelf = member.userId === user?.id;
                const isCircleCreator = member.userId === circle.createdById;
                const canRemove =
                  !isCircleCreator && (isAdmin || isSelf);
                return (
                  <div
                    key={member.id}
                    className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-medium text-neutral-900 flex items-center gap-2">
                        <span className="truncate">{member.requestedName || member.userName}</span>
                        {member.role === 'ADMIN' && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded bg-stone-100 border border-neutral-200 text-neutral-700">
                            <Shield className="w-2.5 h-2.5" />
                            Admin
                          </span>
                        )}
                        {isSelf && (
                          <span className="text-[10px] font-mono text-neutral-400">You</span>
                        )}
                      </p>
                      <p className="text-neutral-500 truncate">
                        {member.userEmail || member.invitedEmail} · Joined{' '}
                        {formatEventDate(member.reviewedAt || member.createdAt)}
                      </p>
                    </div>
                    {canRemove && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleRemoveMember(
                            member.id,
                            member.requestedName || member.userName,
                            isSelf
                          )
                        }
                        className="btn-secondary text-xs py-1 px-2.5 shrink-0"
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                        {isSelf ? 'Leave' : 'Remove'}
                      </button>
                    )}
                  </div>
                );
              })}

              {isAdmin &&
                invitedPending.map((inv) => (
                  <div
                    key={inv.id}
                    className="py-3 last:pb-0 flex items-center justify-between gap-3 text-xs opacity-75"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-medium text-neutral-800 flex items-center gap-2">
                        <span>{inv.requestedName}</span>
                        <span className="badge-mono text-[10px] py-0">Invited ({inv.role})</span>
                      </p>
                      <p className="text-neutral-500 truncate">
                        {inv.invitedEmail} · Waiting to accept
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRemoveMember(inv.id, inv.requestedName, false)}
                      className="btn-secondary text-xs py-1 px-2.5 shrink-0"
                    >
                      Revoke
                    </button>
                  </div>
                ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
