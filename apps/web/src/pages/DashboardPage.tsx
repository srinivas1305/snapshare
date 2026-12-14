import { formatEventDate, formatEventDateTime, formatExpiryCountdown } from '@snapshare/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Bell,
  BellOff,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  Lock,
  MessageCircle,
  Plus,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import BrandMark from '@/components/BrandMark';
import VenueLocationCard from '@/components/VenueLocationCard';
import { api, resolveMediaUrl } from '@/lib/api';

function PhotoCollageStrip({
  previews,
  mediaToken,
  altLabel,
  emptyLabel = 'No photos yet',
}: {
  previews: string[];
  mediaToken?: string | null;
  altLabel: string;
  emptyLabel?: string;
}) {
  if (previews.length === 0) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-neutral-400">
        <ImageIcon className="w-5 h-5 opacity-70" />
        <span className="text-[11px] font-mono">{emptyLabel}</span>
      </div>
    );
  }
  if (previews.length === 1) {
    return (
      <img
        src={resolveMediaUrl(previews[0], mediaToken)}
        alt={altLabel}
        className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
        loading="lazy"
      />
    );
  }
  if (previews.length === 2) {
    return (
      <div className="grid grid-cols-2 gap-0.5 w-full h-full bg-white">
        {previews.slice(0, 2).map((thumb, idx) => (
          <img
            key={idx}
            src={resolveMediaUrl(thumb, mediaToken)}
            alt={`${altLabel} preview ${idx + 1}`}
            className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
            loading="lazy"
          />
        ))}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-3 gap-0.5 w-full h-full bg-white">
      <img
        src={resolveMediaUrl(previews[0], mediaToken)}
        alt={`${altLabel} cover`}
        className="col-span-2 w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
        loading="lazy"
      />
      <div className="grid grid-rows-2 gap-0.5 h-full">
        <img
          src={resolveMediaUrl(previews[1], mediaToken)}
          alt={`${altLabel} preview 2`}
          className="w-full h-full object-cover"
          loading="lazy"
        />
        <img
          src={resolveMediaUrl(previews[2], mediaToken)}
          alt={`${altLabel} preview 3`}
          className="w-full h-full object-cover"
          loading="lazy"
        />
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const occasionsQuery = useQuery({
    queryKey: ['occasions'],
    queryFn: () => api.occasions.list(),
  });

  const invitesQuery = useQuery({
    queryKey: ['collaborations'],
    queryFn: () => api.collaborations.list(),
  });

  const myGroupsQuery = useQuery({
    queryKey: ['my-groups'],
    queryFn: () => api.groups.listMine(),
  });

  const notificationsQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.notifications.list(20),
  });

  const respondMutation = useMutation({
    mutationFn: ({ collabId, action }: { collabId: string; action: 'accept' | 'decline' }) =>
      api.collaborations.respond(collabId, action),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['collaborations'] });
      void queryClient.invalidateQueries({ queryKey: ['occasions'] });
    },
  });

  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [groupColor, setGroupColor] = useState('#18181b');
  const [allowMemberOccasions, setAllowMemberOccasions] = useState(true);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [groupFormError, setGroupFormError] = useState<string | null>(null);
  const [respondingCircleId, setRespondingCircleId] = useState<string | null>(null);
  const [decliningOccId, setDecliningOccId] = useState<string | null>(null);
  const [declineOccNote, setDeclineOccNote] = useState('');
  const [respondingOccId, setRespondingOccId] = useState<string | null>(null);

  const circlesQuery = useQuery({
    queryKey: ['circles'],
    queryFn: () => api.circles.list(window.location.origin),
    retry: false,
  });

  const myCircles = circlesQuery.data?.circles ?? [];
  const circleInvites = circlesQuery.data?.invitations ?? [];
  const occasionInvites = circlesQuery.data?.occasionInvitations ?? [];
  const pendingInvites = (invitesQuery.data ?? []).filter((inv) => inv.status === 'PENDING');
  const occasions = occasionsQuery.data ?? [];
  const myGroups = myGroupsQuery.data ?? [];
  const unreadNotifications = (notificationsQuery.data?.notifications ?? []).filter(
    (n) => !n.readAt
  );

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupName.trim()) return;
    setCreatingGroup(true);
    setGroupFormError(null);
    try {
      const created = await api.circles.create(
        {
          name: groupName.trim(),
          description: groupDesc.trim() || null,
          accentColor: groupColor,
          allowMemberOccasions,
        },
        window.location.origin
      );
      setGroupName('');
      setGroupDesc('');
      setNewGroupOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['circles'] });
      navigate(`/circles/${created.circle.id}`);
    } catch (err) {
      setGroupFormError(err instanceof Error ? err.message : 'Unable to create group');
    } finally {
      setCreatingGroup(false);
    }
  };

  const handleRespondCircleInvite = async (
    membershipId: string,
    action: 'accept' | 'decline'
  ) => {
    setRespondingCircleId(membershipId);
    try {
      await api.circles.respondInvitation(membershipId, action, undefined, window.location.origin);
      await queryClient.invalidateQueries({ queryKey: ['circles'] });
    } finally {
      setRespondingCircleId(null);
    }
  };

  const handleRespondOccasionInvite = async (
    occasionId: string,
    status: 'ACCEPTED' | 'DECLINED',
    note?: string | null
  ) => {
    setRespondingOccId(occasionId);
    try {
      await api.occasions.respondRsvp(occasionId, status, note);
      setDecliningOccId(null);
      setDeclineOccNote('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['circles'] }),
        queryClient.invalidateQueries({ queryKey: ['circle-detail'] }),
      ]);
    } finally {
      setRespondingOccId(null);
    }
  };

  const totalPhotos = occasions.reduce((sum, occ) => sum + occ.photoCount, 0);
  const totalIndexed = occasions.reduce((sum, occ) => sum + occ.faceProcessedCount, 0);
  const overallPct = totalPhotos > 0 ? Math.round((totalIndexed / totalPhotos) * 100) : 0;

  const copyGuestLink = async (occasionId: string, accessCode: string) => {
    const url = `${window.location.origin}/gallery/${accessCode}`;
    await navigator.clipboard.writeText(url);
    setCopiedId(occasionId);
    window.setTimeout(() => setCopiedId((prev) => (prev === occasionId ? null : prev)), 1600);
  };

  return (
    <div className="relative overflow-x-clip">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(ellipse_at_top,rgba(200,90,50,0.09),transparent_70%)]"
        aria-hidden="true"
      />
      <div className="relative max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
        <section className="surface-card overflow-hidden shadow-[0_24px_60px_-28px_rgba(24,20,16,0.16)]">
          <div className="p-6 sm:p-8 flex flex-wrap items-end justify-between gap-4 bg-white">
            <div className="space-y-1.5">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.16em] text-neutral-500">
                <span className="w-1.5 h-1.5 rounded-full bg-accent" aria-hidden="true" />
                Studio &amp; Crew Workspace
              </span>
              <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-neutral-900">
                Your Occasions
              </h1>
              <p className="text-xs text-neutral-500 tabular-nums">
                {occasionsQuery.isLoading
                  ? 'Loading your studio workspace...'
                  : occasions.length === 0
                  ? 'Create an event gallery to upload photos and share a guest QR code.'
                  : `${occasions.length} occasion${occasions.length === 1 ? '' : 's'} · ${totalPhotos} photo${totalPhotos === 1 ? '' : 's'} · ${overallPct}% face-indexed`}
              </p>
            </div>
            <Link to="/occasions/new" className="btn-primary shadow-xs">
              <Plus className="w-4 h-4" />
              New occasion
            </Link>
          </div>
          <div className="bg-neutral-950 text-white px-6 sm:px-8 py-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs border-t border-neutral-800/80">
            <div className="flex items-center gap-2 tabular-nums">
              <Sparkles className="w-3.5 h-3.5 text-[#FF9B71] shrink-0" />
              <span className="text-neutral-300">
                <strong className="text-white">{occasions.length}</strong> occasions
              </span>
            </div>
            <div className="tabular-nums text-neutral-300">
              <strong className="text-white">{totalPhotos}</strong> event photos
            </div>
            <div className="tabular-nums text-neutral-300">
              <strong className="text-white">{overallPct}%</strong> AI face-indexed
            </div>
            <div className="tabular-nums text-neutral-300">
              <strong className="text-white">{myCircles.length}</strong> private groups
            </div>
          </div>
        </section>

      {circleInvites.length > 0 && (
        <section className="border border-amber-200/90 border-l-4 border-l-accent bg-amber-50/40 rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-display font-semibold text-neutral-900">
            Group Invitations ({circleInvites.length})
          </h2>
          <div className="space-y-2">
            {circleInvites.map((inv) => (
              <div
                key={inv.membershipId}
                className="flex flex-wrap items-center justify-between gap-3 bg-white border border-neutral-200/90 rounded-lg px-4 py-3"
              >
                <div className="text-xs space-y-0.5">
                  <p className="font-medium text-neutral-900 flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full inline-block"
                      style={{ backgroundColor: inv.accentColor }}
                    />
                    <span>{inv.circleName}</span>
                    <span className="badge-mono text-[10px] py-0">{inv.role}</span>
                  </p>
                  <p className="text-neutral-500">
                    Invited by {inv.invitedByName} · {inv.memberCount} member
                    {inv.memberCount === 1 ? '' : 's'} · {inv.occasionCount} occasion
                    {inv.occasionCount === 1 ? '' : 's'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={respondingCircleId === inv.membershipId}
                    onClick={() => void handleRespondCircleInvite(inv.membershipId, 'accept')}
                    className="btn-primary text-xs py-1.5 px-3"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Accept
                  </button>
                  <button
                    type="button"
                    disabled={respondingCircleId === inv.membershipId}
                    onClick={() => void handleRespondCircleInvite(inv.membershipId, 'decline')}
                    className="btn-secondary text-xs py-1.5 px-3"
                  >
                    <X className="w-3.5 h-3.5" />
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {occasionInvites.length > 0 && (
        <section className="border border-amber-200/90 border-l-4 border-l-accent bg-amber-50/40 rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-display font-semibold text-neutral-900">
            Occasion Invitations ({occasionInvites.length})
          </h2>
          <div className="space-y-2.5">
            {occasionInvites.map((inv) => {
              const isDecliningThis = decliningOccId === inv.occasionId;
              const attendeeNames = inv.attendees.slice(0, 3).map((a) => a.name);
              const extraCount = Math.max(0, inv.attendees.length - attendeeNames.length);
              return (
                <div
                  key={inv.occasionId}
                  className="bg-white border border-neutral-200/90 rounded-lg px-4 py-3 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs space-y-0.5 min-w-0">
                      <p className="font-medium text-neutral-900 flex flex-wrap items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full inline-block shrink-0"
                          style={{ backgroundColor: inv.accentColor }}
                        />
                        <Link
                          to={`/circles/${inv.circleId}`}
                          className="hover:underline underline-offset-4"
                        >
                          {inv.occasionName}
                        </Link>
                        <span className="badge-mono text-[10px] py-0">{inv.circleName}</span>
                      </p>
                      <p className="text-neutral-500">
                        Host: {inv.hostName} · {formatEventDateTime(inv.date)}
                        {inv.venueName ? ` · ${inv.venueName}` : ''}
                      </p>
                      {inv.acceptedCount > 0 && (
                        <p className="text-neutral-600 tabular-nums">
                          Going ({inv.acceptedCount}): {attendeeNames.join(', ')}
                          {extraCount > 0 ? ` +${extraCount} more` : ''}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={respondingOccId === inv.occasionId}
                        onClick={() =>
                          void handleRespondOccasionInvite(inv.occasionId, 'ACCEPTED')
                        }
                        className="btn-primary text-xs py-1.5 px-3"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Accept
                      </button>
                      <button
                        type="button"
                        disabled={respondingOccId === inv.occasionId}
                        onClick={() => {
                          if (isDecliningThis) {
                            setDecliningOccId(null);
                          } else {
                            setDecliningOccId(inv.occasionId);
                            setDeclineOccNote('');
                          }
                        }}
                        className="btn-secondary text-xs py-1.5 px-3"
                      >
                        <X className="w-3.5 h-3.5" />
                        Decline
                      </button>
                    </div>
                  </div>
                  {isDecliningThis && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleRespondOccasionInvite(
                          inv.occasionId,
                          'DECLINED',
                          declineOccNote.trim() || null
                        );
                      }}
                      className="flex flex-wrap items-center gap-2 pt-2 border-t border-neutral-100"
                    >
                      <input
                        type="text"
                        maxLength={500}
                        value={declineOccNote}
                        onChange={(e) => setDeclineOccNote(e.target.value)}
                        placeholder="Optional note (e.g. Out of town this weekend)"
                        aria-label={`Optional decline note for ${inv.occasionName}`}
                        className="input-field text-xs py-1.5 flex-1 min-w-[200px]"
                      />
                      <button
                        type="submit"
                        disabled={respondingOccId === inv.occasionId}
                        className="btn-primary text-xs py-1.5 px-3"
                      >
                        Confirm decline
                      </button>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Persistent Groups Section */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-display font-bold text-neutral-900 inline-flex items-center gap-2">
              <Users className="w-4 h-4 text-neutral-700" />
              Your Groups ({myCircles.length})
            </h2>
            <p className="text-xs text-neutral-500 mt-0.5">
              One shared group chat for your crew, interactive RSVP party invites, and private
              occasion galleries.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setNewGroupOpen((prev) => !prev)}
            className="btn-secondary text-xs py-2 px-3.5"
          >
            <Plus className="w-3.5 h-3.5" />
            {newGroupOpen ? 'Close' : 'New group'}
          </button>
        </div>

        {newGroupOpen && (
          <form onSubmit={handleCreateGroup} className="surface-card p-5 space-y-4">
            <div className="grid sm:grid-cols-12 gap-3.5">
              <div className="sm:col-span-5">
                <label htmlFor="circle-name" className="label">
                  Group Name
                </label>
                <input
                  id="circle-name"
                  required
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="College Reunion Crew"
                  className="input-field"
                />
              </div>
              <div className="sm:col-span-5">
                <label htmlFor="circle-desc" className="label">
                  Description (optional)
                </label>
                <input
                  id="circle-desc"
                  value={groupDesc}
                  onChange={(e) => setGroupDesc(e.target.value)}
                  placeholder="Trips, birthdays, and house parties"
                  className="input-field"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="circle-color" className="label">
                  Color
                </label>
                <input
                  id="circle-color"
                  type="color"
                  value={groupColor}
                  onChange={(e) => setGroupColor(e.target.value)}
                  className="h-9 w-full rounded-lg border border-neutral-200 p-0.5 bg-white cursor-pointer"
                />
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-neutral-700 cursor-pointer">
              <input
                type="checkbox"
                checked={allowMemberOccasions}
                onChange={(e) => setAllowMemberOccasions(e.target.checked)}
                className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900"
              />
              Allow approved members to create group-restricted occasions inside this group
            </label>

            {groupFormError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {groupFormError}
              </p>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewGroupOpen(false)}
                className="btn-secondary text-xs py-1.5 px-3"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingGroup}
                className="btn-primary text-xs py-1.5 px-4"
              >
                {creatingGroup ? 'Creating...' : 'Create group'}
              </button>
            </div>
          </form>
        )}

        {myCircles.length === 0 && !newGroupOpen && (
          <div className="surface-card p-5 grid sm:grid-cols-3 gap-4 bg-stone-50/50">
            <div className="space-y-1">
              <p className="text-[11px] font-mono uppercase tracking-wider text-neutral-500">
                1 · Form a Group
              </p>
              <p className="text-xs font-medium text-neutral-900">
                Create a private crew and approve friends
              </p>
              <p className="text-[11px] text-neutral-500">
                Keep one shared chat for trips, weddings, or friend circles.
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-[11px] font-mono uppercase tracking-wider text-neutral-500">
                2 · Drop Party Invites in Chat
              </p>
              <p className="text-xs font-medium text-neutral-900">
                Every new occasion posts an invite card
              </p>
              <p className="text-[11px] text-neutral-500">
                Members can Accept or Decline (with a note) and see who is coming.
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-[11px] font-mono uppercase tracking-wider text-neutral-500">
                3 · Share & Scan Private Photos
              </p>
              <p className="text-xs font-medium text-neutral-900">
                Locked to your approved group only
              </p>
              <p className="text-[11px] text-neutral-500">
                Browse the whole party gallery or scan a selfie to pull out your own photos.
              </p>
            </div>
          </div>
        )}

        {myCircles.length > 0 && (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {myCircles.map((circle) => (
              <div
                key={circle.id}
                className="surface-card overflow-hidden flex flex-col justify-between hover:border-neutral-300 transition-all duration-150"
              >
                <div className="h-1 w-full" style={{ backgroundColor: circle.accentColor }} />
                <div className="p-4 sm:p-5 space-y-3 flex-1 flex flex-col justify-between">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-stone-100 border border-neutral-200 text-neutral-700">
                        <Lock className="w-2.5 h-2.5" />
                        {circle.myStatus === 'PENDING' ? 'Pending' : circle.myRole}
                      </span>
                      <span className="text-[11px] font-mono text-neutral-500 tabular-nums">
                        {circle.memberCount} members · {circle.occasionCount} occasions
                        {typeof circle.messageCount === 'number'
                          ? ` · ${circle.messageCount} msgs`
                          : ''}
                      </span>
                    </div>
                    <Link
                      to={`/circles/${circle.id}`}
                      className="block text-base font-display font-semibold text-neutral-900 hover:underline underline-offset-4 truncate"
                    >
                      {circle.name}
                    </Link>
                    {circle.description && (
                      <p className="text-xs text-neutral-500 line-clamp-2">{circle.description}</p>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-neutral-100">
                    <div className="flex items-center gap-3">
                      <Link
                        to={`/circles/${circle.id}`}
                        className="text-xs font-medium text-neutral-900 hover:text-accent inline-flex items-center gap-1 transition-colors"
                      >
                        Open
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                      <Link
                        to={`/circles/${circle.id}?tab=chat`}
                        className="text-xs font-medium text-neutral-600 hover:text-neutral-900 inline-flex items-center gap-1 transition-colors"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        Chat
                      </Link>
                    </div>
                    {circle.canCreateOccasion && (
                      <Link
                        to={`/occasions/new?circleId=${circle.id}`}
                        className="inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-1 rounded-md bg-neutral-900 text-white hover:bg-neutral-800 transition-colors"
                        title={`Create occasion inside ${circle.name}`}
                      >
                        <Plus className="w-3 h-3" />
                        Occasion
                      </Link>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {unreadNotifications.length > 0 && (
        <section className="surface-card border-l-4 border-l-accent p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-display font-semibold text-neutral-900 inline-flex items-center gap-2">
              <Bell className="w-4 h-4 text-accent" />
              Event Notifications ({unreadNotifications.length})
            </h2>
            <button
              type="button"
              onClick={async () => {
                await api.notifications.markAllRead();
                await queryClient.invalidateQueries({ queryKey: ['notifications'] });
              }}
              className="text-xs font-medium text-neutral-600 hover:text-neutral-900 underline underline-offset-4"
            >
              Mark all read
            </button>
          </div>
          <div className="space-y-2">
            {unreadNotifications.slice(0, 5).map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 bg-stone-50 border border-neutral-200/80 rounded-lg px-4 py-2.5 text-xs"
              >
                <div className="space-y-0.5 min-w-0">
                  <p className="font-medium text-neutral-900">{item.title}</p>
                  <p className="text-neutral-600">{item.message}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={async () => {
                      if (item.circleId) {
                        await api.circles.setNotificationPreference(
                          item.circleId,
                          !item.occasionMuted
                        );
                        await Promise.all([
                          queryClient.invalidateQueries({ queryKey: ['notifications'] }),
                          queryClient.invalidateQueries({ queryKey: ['circle-chat', item.circleId] }),
                          queryClient.invalidateQueries({ queryKey: ['circle-detail', item.circleId] }),
                        ]);
                      } else {
                        await api.groups.setNotificationPreference(
                          item.occasionId,
                          !item.occasionMuted
                        );
                        await queryClient.invalidateQueries({ queryKey: ['notifications'] });
                      }
                    }}
                    className={`btn-secondary text-xs py-1.5 px-2.5 ${
                      item.occasionMuted ? 'bg-amber-50 border-amber-200 text-amber-900' : ''
                    }`}
                    title={
                      item.occasionMuted
                        ? 'Unmute occasion notifications'
                        : 'Mute occasion notifications'
                    }
                  >
                    {item.occasionMuted ? (
                      <>
                        <BellOff className="w-3.5 h-3.5" />
                        Muted
                      </>
                    ) : (
                      <>
                        <BellOff className="w-3.5 h-3.5" />
                        Mute
                      </>
                    )}
                  </button>
                  <Link
                    to={item.targetUrl}
                    onClick={() => {
                      void api.notifications
                        .markRead(item.id)
                        .then(() => queryClient.invalidateQueries({ queryKey: ['notifications'] }))
                        .catch(() => {});
                    }}
                    className="btn-secondary text-xs py-1.5 px-3 shrink-0"
                  >
                    {item.triggerType === 'PHOTO_LIKE'
                      ? 'View photo'
                      : item.triggerType === 'CHAT_MESSAGE'
                      ? 'Open chat'
                      : 'Open group'}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {pendingInvites.length > 0 && (
        <section className="border border-amber-200/90 border-l-4 border-l-accent bg-amber-50/40 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-display font-semibold text-neutral-900">
              Team invitations waiting ({pendingInvites.length})
            </h2>
          </div>
          <div className="space-y-2">
            {pendingInvites.map((invite) => (
              <div
                key={invite.id}
                className="flex flex-wrap items-center justify-between gap-3 bg-white border border-neutral-200/90 rounded-lg px-4 py-3"
              >
                <div className="text-xs space-y-0.5">
                  <p className="font-medium text-neutral-900 flex items-center gap-2">
                    <span>{invite.occasionName}</span>
                    <span className="badge-mono text-[10px] py-0">{invite.role}</span>
                  </p>
                  <p className="text-neutral-500">
                    Invited by {invite.ownerName} · {formatEventDate(invite.occasionDate)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={respondMutation.isPending}
                    onClick={() => respondMutation.mutate({ collabId: invite.id, action: 'accept' })}
                    className="btn-primary text-xs py-1.5 px-3"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Accept
                  </button>
                  <button
                    type="button"
                    disabled={respondMutation.isPending}
                    onClick={() =>
                      respondMutation.mutate({ collabId: invite.id, action: 'decline' })
                    }
                    className="btn-secondary text-xs py-1.5 px-3"
                  >
                    <X className="w-3.5 h-3.5" />
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {occasionsQuery.isLoading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((slot) => (
            <div key={slot} className="surface-card overflow-hidden animate-pulse">
              <div className="aspect-[16/10] bg-stone-200/60" />
              <div className="p-5 space-y-3">
                <div className="h-4 bg-stone-200/70 rounded w-2/3" />
                <div className="h-3 bg-stone-100 rounded w-1/3" />
                <div className="h-8 bg-stone-100 rounded w-full mt-2" />
              </div>
            </div>
          ))}
        </div>
      ) : occasions.length === 0 && myGroups.length === 0 && myCircles.length === 0 ? (
        <div className="surface-well p-12 text-center space-y-3">
          <div className="w-11 h-11 rounded-xl bg-white border border-neutral-200 mx-auto flex items-center justify-center text-neutral-600">
            <ImageIcon className="w-5 h-5" />
          </div>
          <h2 className="text-lg font-display font-semibold text-neutral-900">
            Create your first event gallery
          </h2>
          <p className="text-xs text-neutral-500 max-w-md mx-auto leading-relaxed">
            Set up an occasion to generate a venue QR code, upload event photography, and let
            guests unlock their photos with a quick selfie.
          </p>
          <div className="pt-2">
            <Link to="/occasions/new" className="btn-primary">
              <Plus className="w-4 h-4" />
              Create occasion
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-10">
          {occasions.length > 0 && (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {occasions.map((occ) => {
                const previews = occ.previewThumbnailUrls ?? [];
                const indexPct =
                  occ.photoCount > 0
                    ? Math.round((occ.faceProcessedCount / occ.photoCount) * 100)
                    : 0;
                const allIndexed = occ.photoCount > 0 && occ.faceProcessedCount >= occ.photoCount;
                const expiryCountdown = formatExpiryCountdown(occ.expiresAt, occ.isExpired);
                const pendingReqCount = occ.pendingGroupRequestCount ?? 0;

                return (
                  <div
                    key={occ.id}
                    className="group surface-card overflow-hidden flex flex-col justify-between hover:border-neutral-300 hover:shadow-sm transition-all duration-150"
                  >
                    {/* Photo Cover Collage Strip */}
                    <Link
                      to={`/occasions/${occ.id}`}
                      className="relative block aspect-[16/10] bg-stone-100 overflow-hidden border-b border-neutral-100"
                    >
                      <PhotoCollageStrip
                        previews={previews}
                        mediaToken={occ.mediaToken}
                        altLabel={occ.name}
                      />

                      {/* Top Accent Hairline */}
                      <span
                        className="absolute inset-x-0 top-0 h-1"
                        style={{ backgroundColor: occ.accentColor }}
                        aria-hidden="true"
                      />

                      {expiryCountdown && (
                        <span
                          className={`absolute top-2.5 left-2.5 text-[10px] font-mono uppercase px-2 py-0.5 rounded-md border backdrop-blur-sm ${
                            occ.isExpired
                              ? 'bg-amber-100/95 text-amber-900 border-amber-300/80 font-medium'
                              : 'bg-neutral-950/75 text-white border-white/15'
                          }`}
                        >
                          {expiryCountdown}
                        </span>
                      )}

                      <span className="absolute top-2.5 right-2.5 text-[10px] font-mono uppercase px-2 py-0.5 rounded-md bg-white/90 backdrop-blur-sm text-neutral-700 border border-neutral-200/70">
                        {occ.groupRestricted ? 'Group Only' : occ.role}
                      </span>

                      {occ.photoCount > 4 && (
                        <span className="absolute bottom-2.5 right-2.5 text-[10px] font-mono tabular-nums px-2 py-0.5 rounded-md bg-neutral-950/75 backdrop-blur-sm text-white">
                          +{occ.photoCount - Math.min(3, previews.length)} photos
                        </span>
                      )}
                    </Link>

                    {/* Card Meta & Actions */}
                    <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
                      <div className="space-y-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <BrandMark
                            logoUrl={occ.logoUrl}
                            name={occ.brandName || occ.name}
                            accentColor={occ.accentColor}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <Link
                              to={`/occasions/${occ.id}`}
                              className="block text-base font-display font-semibold text-neutral-900 truncate hover:underline underline-offset-4"
                            >
                              {occ.name}
                            </Link>
                            <p className="text-xs text-neutral-500 tabular-nums">
                              {formatEventDateTime(occ.date)}
                              {occ.expiresAt && (
                                <span className={occ.isExpired ? 'text-amber-700' : 'text-neutral-400'}>
                                  {' '}
                                  · {occ.isExpired ? 'Expired' : 'Ends'}{' '}
                                  {formatEventDate(occ.expiresAt)}
                                </span>
                              )}
                              {occ.collaboratorCount > 0 && (
                                <span className="inline-flex items-center gap-1 ml-2 text-neutral-400">
                                  · <Users className="w-3 h-3" /> {occ.collaboratorCount}
                                </span>
                              )}
                            </p>
                            <VenueLocationCard
                              venueName={occ.venueName}
                              venueAddress={occ.venueAddress}
                              venueLat={occ.venueLat}
                              venueLng={occ.venueLng}
                              venuePlaceId={occ.venuePlaceId}
                              venueMapUrl={occ.venueMapUrl}
                              variant="inline"
                            />
                          </div>
                        </div>

                        {pendingReqCount > 0 && (
                          <div className="text-[11px] font-medium px-2.5 py-1 rounded-md bg-amber-50 text-amber-900 border border-amber-200/80 inline-flex items-center gap-1.5">
                            <Clock className="w-3 h-3 text-amber-700" />
                            <span>
                              {pendingReqCount} group join request{pendingReqCount === 1 ? '' : 's'} waiting
                            </span>
                          </div>
                        )}

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px] font-mono text-neutral-500 tabular-nums">
                            <span>
                              {occ.photoCount} photo{occ.photoCount === 1 ? '' : 's'}
                            </span>
                            <span className={allIndexed ? 'text-emerald-700 font-medium' : ''}>
                              {occ.faceProcessedCount} indexed ({indexPct}%)
                            </span>
                          </div>
                          <div className="h-1 w-full rounded-full bg-stone-100 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                allIndexed ? 'bg-emerald-600' : 'bg-neutral-900'
                              }`}
                              style={{ width: `${indexPct}%` }}
                            />
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-3 border-t border-neutral-100">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void copyGuestLink(occ.id, occ.accessCode)}
                            className="badge-mono hover:border-neutral-400 hover:text-neutral-900 transition-colors"
                            title="Copy guest gallery link"
                          >
                            {copiedId === occ.id ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-600" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                {occ.accessCode}
                              </>
                            )}
                          </button>
                          <Link
                            to={`/gallery/${occ.accessCode}`}
                            className="p-1.5 rounded-md text-neutral-400 hover:text-neutral-900 hover:bg-stone-100 transition-colors"
                            title="Open guest gallery"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </Link>
                        </div>

                        <Link
                          to={`/occasions/${occ.id}`}
                          className="text-xs font-medium text-neutral-900 hover:text-accent inline-flex items-center gap-1 transition-colors"
                        >
                          Open studio
                          <ArrowRight className="w-3.5 h-3.5" />
                        </Link>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {myGroups.length > 0 && (
            <section className="space-y-4">
              <div className="border-t border-neutral-200/80 pt-6">
                <h2 className="text-lg font-display font-bold text-neutral-900">
                  Occasion Groups Joined
                </h2>
                <p className="text-xs text-neutral-500 mt-0.5">
                  Browse every event photo or scan your selfie inside groups you joined.
                </p>
              </div>

              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {myGroups.map((grp) => {
                  const canBrowse = grp.status === 'APPROVED' && !grp.isExpired;
                  const targetHref = canBrowse
                    ? `/groups/${grp.occasionId}`
                    : grp.inviteCode
                    ? `/join/${grp.inviteCode}`
                    : '/dashboard';
                  const statusLabel = grp.isExpired
                    ? 'Expired'
                    : grp.status === 'APPROVED'
                    ? 'Joined'
                    : grp.status === 'PENDING'
                    ? 'Pending approval'
                    : 'Declined';

                  return (
                    <div
                      key={grp.membershipId}
                      className="group surface-card overflow-hidden flex flex-col justify-between hover:border-neutral-300 transition-all duration-150"
                    >
                      <Link
                        to={targetHref}
                        className="relative block aspect-[16/10] bg-stone-100 overflow-hidden border-b border-neutral-100"
                      >
                        <PhotoCollageStrip
                          previews={grp.previewThumbnailUrls}
                          mediaToken={grp.mediaToken}
                          altLabel={grp.occasionName}
                          emptyLabel={
                            grp.status === 'PENDING'
                              ? 'Waiting for host approval'
                              : grp.isExpired
                              ? 'Occasion expired'
                              : 'No photos yet'
                          }
                        />
                        <span
                          className="absolute inset-x-0 top-0 h-1"
                          style={{ backgroundColor: grp.accentColor }}
                          aria-hidden="true"
                        />
                        <span
                          className={`absolute top-2.5 left-2.5 text-[10px] font-mono uppercase px-2 py-0.5 rounded-md border backdrop-blur-sm ${
                            grp.isExpired
                              ? 'bg-amber-100/95 text-amber-900 border-amber-300/80'
                              : grp.status === 'APPROVED'
                              ? 'bg-emerald-50/95 text-emerald-800 border-emerald-200'
                              : grp.status === 'PENDING'
                              ? 'bg-amber-50/95 text-amber-800 border-amber-200'
                              : 'bg-stone-100/95 text-neutral-700 border-neutral-200'
                          }`}
                        >
                          {statusLabel}
                        </span>
                      </Link>

                      <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <BrandMark
                            logoUrl={grp.logoUrl}
                            name={grp.brandName || grp.occasionName}
                            accentColor={grp.accentColor}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <Link
                              to={targetHref}
                              className="block text-base font-display font-semibold text-neutral-900 truncate hover:underline underline-offset-4"
                            >
                              {grp.occasionName}
                            </Link>
                            <p className="text-xs text-neutral-500 tabular-nums">
                              {formatEventDateTime(grp.occasionDate)} · Host: {grp.ownerName}
                            </p>
                            <VenueLocationCard
                              venueName={grp.venueName}
                              venueAddress={grp.venueAddress}
                              venueMapUrl={grp.venueMapUrl}
                              variant="inline"
                            />
                          </div>
                        </div>

                        <div className="flex items-center justify-between pt-3 border-t border-neutral-100 text-xs">
                          <span className="font-mono text-[11px] text-neutral-500 tabular-nums">
                            {grp.photoCount} photo{grp.photoCount === 1 ? '' : 's'}
                          </span>
                          <Link
                            to={targetHref}
                            className="font-medium text-neutral-900 hover:text-accent inline-flex items-center gap-1 transition-colors"
                          >
                            {canBrowse ? 'Open group gallery' : 'View request'}
                            <ArrowRight className="w-3.5 h-3.5" />
                          </Link>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}
      </div>
    </div>
  );
}
