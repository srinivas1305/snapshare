import type { CircleMemberRole } from '@snapshare/api-client';
import { formatEventDateTime } from '@snapshare/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Calendar,
  Camera,
  Check,
  Copy,
  ExternalLink,
  Mail,
  MapPin,
  MessageCircle,
  PartyPopper,
  Plus,
  RefreshCw,
  ScanFace,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
} from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import CircleChatPanel from '@/components/CircleChatPanel';
import OccasionRsvpWidget from '@/components/OccasionRsvpWidget';
import { useAuth } from '@/contexts/AuthContext';
import { api, resolveMediaUrl } from '@/lib/api';

type CircleTab = 'hub' | 'chat' | 'occasions' | 'members';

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
          className="w-full h-full object-cover"
          loading="lazy"
        />
      ))}
    </div>
  );
}

export default function CircleDetailPage() {
  const { circleId = '' } = useParams<{ circleId: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { user } = useAuth();

  const initialTab = useMemo<CircleTab>(() => {
    const raw = searchParams.get('tab');
    if (raw === 'chat' || raw === 'occasions' || raw === 'members') return raw;
    return 'hub';
  }, [searchParams]);

  const [tab, setTabState] = useState<CircleTab>(initialTab);
  useEffect(() => {
    setTabState(initialTab);
  }, [initialTab]);

  const setTab = (next: CircleTab) => {
    setTabState(next);
    if (next === 'hub') {
      setSearchParams({}, { replace: true });
    } else {
      setSearchParams({ tab: next }, { replace: true });
    }
  };

  const [liveMessageCount, setLiveMessageCount] = useState<number | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<CircleMemberRole>('MEMBER');
  const [inviting, setInviting] = useState(false);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [deletingCircle, setDeletingCircle] = useState(false);

  const detailQuery = useQuery({
    queryKey: ['circle-detail', circleId],
    queryFn: () => api.circles.get(circleId, window.location.origin),
    enabled: Boolean(circleId),
  });

  const refreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['circle-detail', circleId] }),
      queryClient.invalidateQueries({ queryKey: ['circles'] }),
      queryClient.invalidateQueries({ queryKey: ['occasions'] }),
    ]);
  };

  if (detailQuery.isLoading) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-6">
        <div className="h-28 rounded-2xl bg-stone-200/70 animate-pulse" />
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 h-80 rounded-2xl bg-stone-200/60 animate-pulse" />
          <div className="lg:col-span-5 h-80 rounded-2xl bg-stone-200/60 animate-pulse" />
        </div>
      </div>
    );
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="text-xl font-display font-semibold text-neutral-900">Group not available</h1>
        <p className="text-xs text-neutral-500">
          {detailQuery.error instanceof Error
            ? detailQuery.error.message
            : 'You need an approved group membership to open this group.'}
        </p>
        <Link to="/dashboard" className="btn-secondary inline-flex">
          <ArrowLeft className="w-4 h-4" />
          Back to Dashboard
        </Link>
      </div>
    );
  }

  const { circle, members, occasions, canCreateOccasion } = detailQuery.data;
  const isAdmin = circle.myRole === 'ADMIN';
  const pendingMembers = members.filter((m) => m.status === 'PENDING');
  const activeMembers = members.filter((m) => m.status === 'APPROVED');
  const messageCountBadge = liveMessageCount ?? circle.messageCount ?? 0;

  const handleCopyInviteLink = async () => {
    if (!circle.inviteUrl) return;
    await navigator.clipboard.writeText(circle.inviteUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  };

  const handleRotateInvite = async () => {
    setRotating(true);
    setErrorMsg(null);
    try {
      await api.circles.rotateInvite(circle.id, window.location.origin);
      await refreshAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to rotate link');
    } finally {
      setRotating(false);
    }
  };

  const handleReviewRequest = async (memberId: string, action: 'approve' | 'decline') => {
    setBusyId(memberId);
    setErrorMsg(null);
    try {
      await api.circles.reviewRequest(circle.id, memberId, action);
      await refreshAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update request');
    } finally {
      setBusyId(null);
    }
  };

  const handleRemoveMember = async (memberId: string) => {
    setBusyId(memberId);
    setErrorMsg(null);
    try {
      await api.circles.removeMember(circle.id, memberId);
      await refreshAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to remove member');
    } finally {
      setBusyId(null);
    }
  };

  const handleInviteEmail = async (e: FormEvent) => {
    e.preventDefault();
    const cleanEmail = inviteEmail.trim();
    if (!cleanEmail || inviting) return;
    setInviting(true);
    setErrorMsg(null);
    setBannerMsg(null);
    try {
      await api.circles.inviteEmail(circle.id, {
        email: cleanEmail,
        name: inviteName.trim() || undefined,
        role: inviteRole,
      });
      setInviteEmail('');
      setInviteName('');
      setBannerMsg(`Invitation sent to ${cleanEmail}.`);
      await refreshAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send invite');
    } finally {
      setInviting(false);
    }
  };

  const handleToggleAllowMemberOccasions = async () => {
    setSavingSettings(true);
    setErrorMsg(null);
    try {
      await api.circles.update(
        circle.id,
        { allowMemberOccasions: !circle.allowMemberOccasions },
        window.location.origin
      );
      await refreshAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update setting');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleDeleteCircle = async () => {
    if (!window.confirm(`Delete "${circle.name}"? Memberships and chat history will be removed.`)) {
      return;
    }
    setDeletingCircle(true);
    try {
      await api.circles.remove(circle.id);
      await queryClient.invalidateQueries({ queryKey: ['circles'] });
      navigate('/dashboard');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete group');
      setDeletingCircle(false);
    }
  };

  const renderOccasionCards = (columnsClass: string) => {
    if (occasions.length === 0) {
      return (
        <div className="surface-well p-8 text-center space-y-3">
          <PartyPopper className="w-7 h-7 text-neutral-300 mx-auto" />
          <div className="space-y-1">
            <p className="text-sm font-medium text-neutral-800">No occasions yet</p>
            <p className="text-xs text-neutral-500 max-w-sm mx-auto">
              Create an occasion to automatically send a party invite card into Group Chat, track who
              is coming, and share private photos.
            </p>
          </div>
          {canCreateOccasion && (
            <button
              type="button"
              onClick={() => navigate(`/occasions/new?circleId=${circle.id}`)}
              className="btn-primary text-xs py-2 px-4 inline-flex"
            >
              <Plus className="w-3.5 h-3.5" />
              Create First Occasion
            </button>
          )}
        </div>
      );
    }

    return (
      <div className={columnsClass}>
        {occasions.map((occ) => {
          const canManageOcc =
            occ.userId === user?.id || occ.role === 'OWNER' || occ.isStudioTeam;
          return (
            <article
              key={occ.id}
              className="surface-card overflow-hidden flex flex-col justify-between"
            >
              <Link
                to={`/groups/${occ.id}`}
                className="relative block aspect-[16/9] bg-stone-100 overflow-hidden border-b border-neutral-100"
              >
                <OccasionMosaic
                  previewPhotoIds={occ.previewPhotoIds}
                  mediaToken={occ.mediaToken}
                  label={occ.name}
                />
                <span
                  className="absolute inset-x-0 top-0 h-1"
                  style={{ backgroundColor: occ.accentColor || circle.accentColor }}
                />
                <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-full bg-neutral-900/75 backdrop-blur-xs text-white text-[10px] font-mono tabular-nums">
                  {occ.photoCount} {occ.photoCount === 1 ? 'photo' : 'photos'}
                </span>
              </Link>

              <div className="p-4 space-y-3">
                <div className="space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-display font-semibold text-neutral-900">
                      {occ.name}
                    </h3>
                    {occ.isExpired && (
                      <span className="px-1.5 py-0.5 rounded bg-stone-100 text-neutral-500 text-[10px] font-mono shrink-0">
                        Expired
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-neutral-500">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3 h-3" />
                      {formatEventDateTime(occ.date)}
                    </span>
                    {occ.venueName && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3 h-3" />
                        {occ.venueName}
                      </span>
                    )}
                  </div>
                </div>

                {occ.rsvp && (
                  <OccasionRsvpWidget occasionId={occ.id} rsvp={occ.rsvp} compact={true} />
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Link
                    to={`/groups/${occ.id}`}
                    className="btn-primary text-xs py-1.5 px-3 flex-1 justify-center"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Open Photos
                  </Link>
                  <Link
                    to={`/gallery/${occ.accessCode}`}
                    className="btn-secondary text-xs py-1.5 px-3"
                    title="Scan selfie to find your photos"
                  >
                    <ScanFace className="w-3.5 h-3.5" />
                    My Photos
                  </Link>
                  {canManageOcc && (
                    <Link
                      to={`/occasions/${occ.id}`}
                      className="btn-secondary text-xs py-1.5 px-2.5"
                      title="Upload photos & studio settings"
                    >
                      Manage
                    </Link>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    );
  };

  return (
    <div className="relative overflow-x-clip">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(ellipse_at_top,rgba(200,90,50,0.09),transparent_70%)]"
        aria-hidden="true"
      />
      <div className="relative max-w-6xl mx-auto px-4 sm:px-6 py-7 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/dashboard"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 hover:text-neutral-900 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Dashboard
        </Link>

        <div className="inline-flex flex-wrap rounded-xl border border-neutral-200 bg-stone-50 p-1 text-xs">
          <button
            type="button"
            onClick={() => setTab('hub')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all duration-150 ${
              tab === 'hub'
                ? 'bg-neutral-900 text-white font-medium shadow-xs'
                : 'text-neutral-600 hover:text-neutral-900'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Group Hub
          </button>
          <button
            type="button"
            onClick={() => setTab('chat')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all duration-150 tabular-nums ${
              tab === 'chat'
                ? 'bg-neutral-900 text-white font-medium shadow-xs'
                : 'text-neutral-600 hover:text-neutral-900'
            }`}
          >
            <MessageCircle className="w-3.5 h-3.5" />
            Chat
            {messageCountBadge > 0 && (
              <span
                className={`px-1.5 py-0 rounded-full text-[10px] font-mono ${
                  tab === 'chat'
                    ? 'bg-white/20 text-white'
                    : 'bg-neutral-200/80 text-neutral-700'
                }`}
              >
                {messageCountBadge}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('occasions')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all duration-150 tabular-nums ${
              tab === 'occasions'
                ? 'bg-neutral-900 text-white font-medium shadow-xs'
                : 'text-neutral-600 hover:text-neutral-900'
            }`}
          >
            <PartyPopper className="w-3.5 h-3.5" />
            Occasions ({occasions.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('members')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all duration-150 tabular-nums ${
              tab === 'members'
                ? 'bg-neutral-900 text-white font-medium shadow-xs'
                : 'text-neutral-600 hover:text-neutral-900'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            People & Invites ({circle.memberCount})
            {isAdmin && pendingMembers.length > 0 && (
              <span className="px-1.5 py-0 rounded-full bg-amber-500 text-white text-[10px] font-mono">
                {pendingMembers.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Group Hero Header */}
      <section className="surface-card overflow-hidden shadow-[0_24px_60px_-28px_rgba(24,20,16,0.16)]">
        <div className="h-1.5 w-full" style={{ backgroundColor: circle.accentColor || '#171717' }} />
        <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-stone-100 border border-neutral-200/80 text-[10px] font-mono uppercase tracking-wider text-neutral-700">
                <ShieldCheck className="w-3 h-3 text-emerald-600" />
                Private Group · {circle.myRole}
              </span>
              <span className="text-[11px] font-mono text-neutral-500 tabular-nums">
                {circle.memberCount} {circle.memberCount === 1 ? 'member' : 'members'} ·{' '}
                {occasions.length} {occasions.length === 1 ? 'occasion' : 'occasions'}
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-neutral-900">
              {circle.name}
            </h1>
            <p className="text-xs text-neutral-500 max-w-2xl leading-relaxed">
              {circle.description
                ? `${circle.description} — One shared chat for everything, interactive party RSVPs, and private photo galleries.`
                : 'One shared chat for everything — plan events together, send party invites that friends can RSVP to in chat, and keep every photo inside this group.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canCreateOccasion && (
              <button
                type="button"
                data-testid="circle-create-occasion-btn"
                onClick={() => navigate(`/occasions/new?circleId=${circle.id}`)}
                className="btn-primary text-xs py-2.5 px-4 shadow-xs"
              >
                <Plus className="w-4 h-4" />
                Create Occasion
              </button>
            )}
            <button
              type="button"
              onClick={() => setTab('members')}
              className="btn-secondary text-xs py-2.5 px-3.5"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Invite Friends
            </button>
          </div>
        </div>
        <div className="bg-neutral-950 text-white px-5 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs border-t border-neutral-800/80">
          <div className="flex flex-wrap items-center gap-4 tabular-nums">
            <span className="inline-flex items-center gap-1.5 text-neutral-200">
              <Sparkles className="w-3.5 h-3.5 text-[#FF9B71]" />
              {circle.memberCount} Members
            </span>
            <span className="text-neutral-600">·</span>
            <span className="text-neutral-300">{occasions.length} Occasions</span>
            <span className="text-neutral-600">·</span>
            <span className="text-neutral-300">{messageCountBadge} Chat messages</span>
          </div>
          {circle.inviteUrl && (
            <button
              type="button"
              onClick={() => void handleCopyInviteLink()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 border border-white/15 text-neutral-100 hover:bg-white/15 transition-colors text-[11px]"
            >
              {copiedLink ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              {copiedLink ? 'Invite link copied' : 'Copy invite link'}
            </button>
          )}
        </div>
      </section>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
          {errorMsg}
        </div>
      )}
      {bannerMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
          {bannerMsg}
        </div>
      )}

      {/* Admin quick review strip for waiting members */}
      {isAdmin && pendingMembers.length > 0 && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-amber-800" />
              <h2 className="text-xs font-display font-semibold text-amber-950">
                Pending Join Requests ({pendingMembers.length})
              </h2>
            </div>
            <span className="text-[11px] text-amber-800">
              Approve friends so they can join the chat and view occasions
            </span>
          </div>

          <div className="grid sm:grid-cols-2 gap-2.5">
            {pendingMembers.map((req) => {
              const busy = busyId === req.id;
              return (
                <div
                  key={req.id}
                  className="bg-white rounded-xl border border-amber-200/80 px-3.5 py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-neutral-900 truncate">
                      {req.requestedName || req.userName || req.invitedEmail}
                    </p>
                    <p className="text-[11px] text-neutral-500 truncate">
                      {req.userEmail || req.invitedEmail}
                    </p>
                    {req.note && (
                      <p className="text-[11px] text-neutral-600 italic truncate mt-0.5">
                        &ldquo;{req.note}&rdquo;
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleReviewRequest(req.id, 'approve')}
                      className="btn-primary text-[11px] py-1 px-2.5"
                    >
                      <UserCheck className="w-3 h-3" />
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleReviewRequest(req.id, 'decline')}
                      className="btn-secondary text-[11px] py-1 px-2.5"
                    >
                      <UserX className="w-3 h-3" />
                      Decline
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Main Content */}
      {tab === 'hub' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7">
            <CircleChatPanel
              circleId={circle.id}
              accentColor={circle.accentColor}
              onMessageCountChange={setLiveMessageCount}
            />
          </div>

          <section className="lg:col-span-5 space-y-3">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <div>
                <h2 className="text-sm font-display font-semibold text-neutral-900">
                  Occasions & Galleries ({occasions.length})
                </h2>
                <p className="text-[11px] text-neutral-500">
                  Shared photo albums restricted strictly to this group
                </p>
              </div>
              {canCreateOccasion && (
                <button
                  type="button"
                  onClick={() => navigate(`/occasions/new?circleId=${circle.id}`)}
                  className="btn-secondary text-[11px] py-1 px-2.5 shrink-0"
                >
                  <Plus className="w-3 h-3" />
                  New
                </button>
              )}
            </div>
            {renderOccasionCards('space-y-4')}
          </section>
        </div>
      )}

      {tab === 'chat' && (
        <CircleChatPanel
          circleId={circle.id}
          accentColor={circle.accentColor}
          onMessageCountChange={setLiveMessageCount}
        />
      )}

      {tab === 'occasions' && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-display font-semibold text-neutral-900">
                Group Occasions & Photo Galleries
              </h2>
              <p className="text-xs text-neutral-500">
                Creating an occasion here automatically drops a party invite card in Group Chat.
              </p>
            </div>
            {canCreateOccasion && (
              <button
                type="button"
                onClick={() => navigate(`/occasions/new?circleId=${circle.id}`)}
                className="btn-primary text-xs py-2 px-3.5"
              >
                <Plus className="w-3.5 h-3.5" />
                Create Occasion
              </button>
            )}
          </div>
          {renderOccasionCards('grid sm:grid-cols-2 lg:grid-cols-3 gap-5')}
        </section>
      )}

      {tab === 'members' && (
        <div className="grid md:grid-cols-12 gap-6 items-start">
          <div className="md:col-span-5 space-y-5">
            {circle.inviteUrl && (
              <section className="surface-card p-5 space-y-3">
                <div>
                  <h2 className="text-sm font-display font-semibold text-neutral-900">
                    Shareable Group Invite Link
                  </h2>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    Send this link so friends can ask to join {circle.name}. They will only see
                    occasions & chat after an admin approves them.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={circle.inviteUrl}
                    className="input-field text-xs font-mono flex-1 bg-stone-50"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopyInviteLink()}
                    className="btn-primary text-xs py-2 px-3 shrink-0"
                  >
                    {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedLink ? 'Copied' : 'Copy'}
                  </button>
                </div>
                {isAdmin && (
                  <button
                    type="button"
                    disabled={rotating}
                    onClick={() => void handleRotateInvite()}
                    className="btn-secondary text-[11px] py-1.5 px-3"
                  >
                    <RefreshCw className={`w-3 h-3 ${rotating ? 'animate-spin' : ''}`} />
                    Reset Invite Link
                  </button>
                )}
              </section>
            )}

            {isAdmin && (
              <section className="surface-card p-5 space-y-3">
                <div>
                  <h2 className="text-sm font-display font-semibold text-neutral-900 flex items-center gap-1.5">
                    <Mail className="w-4 h-4 text-neutral-500" />
                    Invite Directly by Email
                  </h2>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    Send a direct group invite to a friend&apos;s inbox.
                  </p>
                </div>
                <form onSubmit={handleInviteEmail} className="space-y-2.5">
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="friend@example.com"
                    className="input-field text-xs"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={inviteName}
                      onChange={(e) => setInviteName(e.target.value)}
                      placeholder="Name (optional)"
                      className="input-field text-xs"
                    />
                    <select
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as CircleMemberRole)}
                      className="input-field text-xs"
                    >
                      <option value="MEMBER">Member</option>
                      <option value="ADMIN">Admin</option>
                    </select>
                  </div>
                  <button
                    type="submit"
                    disabled={inviting || !inviteEmail.trim()}
                    className="btn-primary w-full text-xs py-2 justify-center"
                  >
                    {inviting ? 'Sending...' : 'Send Invite'}
                  </button>
                </form>
              </section>
            )}

            {isAdmin && (
              <section className="surface-card p-5 space-y-3">
                <h2 className="text-sm font-display font-semibold text-neutral-900 flex items-center gap-1.5">
                  <Settings className="w-4 h-4 text-neutral-500" />
                  Group Permissions
                </h2>
                <label className="flex items-start gap-2.5 text-xs text-neutral-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={circle.allowMemberOccasions}
                    disabled={savingSettings}
                    onChange={() => void handleToggleAllowMemberOccasions()}
                    className="mt-0.5 rounded border-neutral-300"
                  />
                  <span>
                    <span className="font-medium text-neutral-900 block">
                      Allow any member to create occasions
                    </span>
                    <span className="text-neutral-500">
                      Turn off if only Group Admins should start new party events.
                    </span>
                  </span>
                </label>
                <div className="pt-2 border-t border-neutral-100">
                  <button
                    type="button"
                    disabled={deletingCircle}
                    onClick={() => void handleDeleteCircle()}
                    className="btn-danger text-xs py-1.5 px-3"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {deletingCircle ? 'Deleting...' : 'Delete Group'}
                  </button>
                </div>
              </section>
            )}
          </div>

          <section className="md:col-span-7 surface-card overflow-hidden">
            <header className="px-5 py-3.5 border-b border-neutral-100 flex items-center justify-between bg-stone-50/70">
              <h2 className="text-sm font-display font-semibold text-neutral-900">
                Approved Members ({activeMembers.length})
              </h2>
            </header>
            <div className="divide-y divide-neutral-100">
              {activeMembers.map((member) => {
                const isSelf = member.userId === user?.id;
                const displayName = member.userName || member.requestedName || member.invitedEmail;
                return (
                  <div key={member.id} className="px-5 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-neutral-900 truncate">
                          {displayName}
                          {isSelf && ' (You)'}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                            member.role === 'ADMIN'
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : 'bg-stone-100 text-neutral-600'
                          }`}
                        >
                          {member.role}
                        </span>
                      </div>
                      <p className="text-[11px] text-neutral-500 truncate">
                        {member.userEmail || member.invitedEmail}
                      </p>
                    </div>
                    {isAdmin && !isSelf && (
                      <button
                        type="button"
                        disabled={busyId === member.id}
                        onClick={() => void handleRemoveMember(member.id)}
                        className="btn-secondary text-[11px] py-1 px-2.5 text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="w-3 h-3" />
                        Remove
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}
      </div>
    </div>
  );
}
