import type { GroupMemberStatus } from '@snapshare/api-client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Copy,
  ExternalLink,
  Link2,
  RefreshCw,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@/lib/api';

interface OccasionGroupPanelProps {
  occasionId: string;
  isOwner: boolean;
}

export default function OccasionGroupPanel({ occasionId, isOwner }: OccasionGroupPanelProps) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<GroupMemberStatus | 'ALL'>('ALL');
  const [copiedLink, setCopiedLink] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rotating, setRotating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const groupQuery = useQuery({
    queryKey: ['occasion-group', occasionId, window.location.origin],
    queryFn: () => api.groups.manage(occasionId, { baseUrl: window.location.origin }),
    enabled: Boolean(occasionId) && isOwner,
  });

  if (!isOwner) {
    return (
      <div className="surface-card p-6 text-xs text-neutral-600">
        Only occasion owners can share the group invite link or review guest join requests.
      </div>
    );
  }

  const refreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['occasion-group', occasionId] }),
      queryClient.invalidateQueries({ queryKey: ['occasion', occasionId] }),
      queryClient.invalidateQueries({ queryKey: ['occasions'] }),
    ]);
  };

  const handleReview = async (memberId: string, action: 'approve' | 'decline') => {
    setBusyId(memberId);
    setErrorMsg(null);
    try {
      await api.groups.reviewRequest(occasionId, memberId, action);
      await refreshAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update request');
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (memberId: string) => {
    setBusyId(memberId);
    setErrorMsg(null);
    try {
      await api.groups.removeMember(occasionId, memberId);
      await refreshAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to remove member');
    } finally {
      setBusyId(null);
    }
  };

  const handleRotate = async () => {
    setRotating(true);
    setErrorMsg(null);
    try {
      await api.groups.rotateInvite(occasionId, window.location.origin);
      await refreshAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reset invite link');
    } finally {
      setRotating(false);
    }
  };

  const data = groupQuery.data;
  const members = data?.members ?? [];
  const normalizedQuery = search.trim().toLowerCase();
  const visibleMembers = members.filter((member) => {
    if (statusFilter !== 'ALL' && member.status !== statusFilter) return false;
    if (!normalizedQuery) return true;
    const text = `${member.requestedName} ${member.userName} ${member.userEmail} ${
      member.note ?? ''
    }`.toLowerCase();
    return text.includes(normalizedQuery);
  });

  return (
    <div className="space-y-5">
      <section className="surface-card p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-neutral-100 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Link2 className="w-4 h-4 text-neutral-700" />
              <h2 className="text-base font-display font-semibold text-neutral-900">
                Shareable Occasion Group Invite Link
              </h2>
            </div>
            <p className="text-xs text-neutral-500 max-w-prose">
              Send this link to guests. Once they create an account and send a join request, you
              can accept or decline them by name. Approved group members can browse all photos and
              run face search for their own shots.
            </p>
          </div>
          {data && (
            <Link
              to={`/join/${data.inviteCode}`}
              className="btn-secondary text-xs py-1.5 px-3 shrink-0"
            >
              Preview invite
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
          )}
        </div>

        {groupQuery.isLoading ? (
          <div className="surface-well p-4 text-xs text-neutral-400 font-mono">
            Loading invite link...
          </div>
        ) : data ? (
          <div className="flex flex-wrap items-center gap-2">
            <input
              readOnly
              value={data.inviteUrl}
              aria-label="Group invite URL"
              className="input-field flex-1 min-w-[240px] font-mono text-xs text-neutral-700 bg-stone-50"
            />
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(data.inviteUrl);
                setCopiedLink(true);
                setTimeout(() => setCopiedLink(false), 1600);
              }}
              className="btn-primary text-xs py-2 px-3.5 shrink-0"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedLink ? 'Copied invite link' : 'Copy invite link'}
            </button>
            <button
              type="button"
              onClick={handleRotate}
              disabled={rotating}
              className="btn-secondary text-xs py-2 px-3 shrink-0"
              title="Generate a fresh invite link and invalidate the old one"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${rotating ? 'animate-spin' : ''}`} />
              Reset link
            </button>
          </div>
        ) : null}
      </section>

      <section className="surface-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 pb-4">
          <div>
            <h2 className="text-base font-display font-semibold text-neutral-900">
              Join Requests &amp; Group Members
            </h2>
            <p className="text-xs text-neutral-500 mt-0.5 tabular-nums">
              {data
                ? `${data.pendingCount} pending · ${data.approvedCount} approved · ${data.declinedCount} declined`
                : 'Loading requests...'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-56">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search requests by name..."
                aria-label="Search requests by name"
                className="input-field pl-8 py-1.5 text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter status">
              {(
                [
                  { id: 'ALL', label: `All (${members.length})` },
                  { id: 'PENDING', label: `Pending (${data?.pendingCount ?? 0})` },
                  { id: 'APPROVED', label: `Approved (${data?.approvedCount ?? 0})` },
                  { id: 'DECLINED', label: `Declined (${data?.declinedCount ?? 0})` },
                ] as Array<{ id: GroupMemberStatus | 'ALL'; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusFilter(opt.id)}
                  className={`px-2.5 py-1.5 rounded-full text-xs font-medium tabular-nums transition-colors ${
                    statusFilter === opt.id
                      ? 'bg-neutral-900 text-white'
                      : 'bg-stone-100 text-neutral-600 hover:bg-stone-200 hover:text-neutral-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {errorMsg && (
          <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
            {errorMsg}
          </p>
        )}

        {visibleMembers.length === 0 ? (
          <div className="surface-well p-10 text-center space-y-2">
            <UserPlus className="w-5 h-5 text-neutral-400 mx-auto" />
            <p className="text-xs text-neutral-500">
              {members.length === 0
                ? 'No guests have requested access yet. Share the invite link above to get started.'
                : 'No group requests match this name or filter.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-neutral-100">
            {visibleMembers.map((member) => {
              const busy = busyId === member.id;
              return (
                <div
                  key={member.id}
                  className="py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display font-semibold text-sm text-neutral-900">
                        {member.requestedName}
                      </span>
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded-full font-mono uppercase ${
                          member.status === 'APPROVED'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80'
                            : member.status === 'PENDING'
                            ? 'bg-amber-50 text-amber-800 border border-amber-200/80'
                            : 'bg-stone-100 text-neutral-600 border border-neutral-200'
                        }`}
                      >
                        {member.status}
                      </span>
                    </div>
                    <p className="text-neutral-500 font-mono text-[11px] flex flex-wrap items-center gap-2">
                      <span>Account: {member.userName}</span>
                      {member.userEmail && <span>· {member.userEmail}</span>}
                    </p>
                    {member.note && (
                      <p className="text-neutral-600 italic">&ldquo;{member.note}&rdquo;</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {member.status !== 'APPROVED' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReview(member.id, 'approve')}
                        className="btn-primary text-xs py-1.5 px-3"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        Accept
                      </button>
                    )}
                    {member.status === 'PENDING' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReview(member.id, 'decline')}
                        className="btn-secondary text-xs py-1.5 px-3"
                      >
                        <UserX className="w-3.5 h-3.5" />
                        Decline
                      </button>
                    )}
                    {member.status !== 'PENDING' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRemove(member.id)}
                        className="btn-danger text-xs py-1.5 px-3"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
