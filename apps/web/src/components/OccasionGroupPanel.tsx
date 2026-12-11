import type { GroupMemberStatus } from '@snapshare/api-client';
import {
  combineDateAndTimeToIso,
  formatEventDateTime,
  shiftTimeHm,
  toDateInputValue,
  toTimeInputValue,
} from '@snapshare/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  Check,
  Copy,
  ExternalLink,
  Link2,
  MessageCircle,
  RefreshCw,
  Search,
  Send,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import GroupChatPanel from '@/components/GroupChatPanel';
import { api } from '@/lib/api';

interface OccasionGroupPanelProps {
  occasionId: string;
  occasionDate?: string;
  accentColor?: string;
  isOwner: boolean;
  circleId?: string | null;
  circleName?: string | null;
}

export default function OccasionGroupPanel({
  occasionId,
  occasionDate,
  accentColor,
  isOwner,
  circleId,
  circleName,
}: OccasionGroupPanelProps) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<GroupMemberStatus | 'ALL'>('ALL');
  const [copiedLink, setCopiedLink] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rotating, setRotating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [notifyDate, setNotifyDate] = useState('');
  const [notifyTime, setNotifyTime] = useState('09:00');
  const [notifyMessage, setNotifyMessage] = useState('');
  const [savingNotify, setSavingNotify] = useState(false);
  const [sendingNow, setSendingNow] = useState(false);
  const [notifyBanner, setNotifyBanner] = useState<string | null>(null);

  const groupQuery = useQuery({
    queryKey: ['occasion-group', occasionId, window.location.origin],
    queryFn: () => api.groups.manage(occasionId, { baseUrl: window.location.origin }),
    enabled: Boolean(occasionId) && isOwner,
  });

  useEffect(() => {
    const info = groupQuery.data;
    if (!info) return;
    if (info.notificationAt) {
      const dt = new Date(info.notificationAt);
      setNotifyDate(toDateInputValue(dt));
      setNotifyTime(toTimeInputValue(dt));
    } else if (occasionDate) {
      const occDt = new Date(occasionDate);
      setNotifyDate(toDateInputValue(occDt));
      setNotifyTime(toTimeInputValue(occDt));
    } else {
      setNotifyDate(toDateInputValue());
      setNotifyTime('09:00');
    }
    setNotifyMessage(info.notificationMessage ?? '');
  }, [groupQuery.data, occasionDate]);

  if (!isOwner) {
    return (
      <div className="space-y-5">
        <div className="surface-card p-6 flex flex-wrap items-center justify-between gap-3 text-xs text-neutral-600">
          <span>
            {circleId
              ? `This occasion belongs to ${circleName || 'your group'}. Open the shared Group Chat for member conversations and invites.`
              : 'Only occasion owners can share the group invite link or review guest join requests. You can still chat with approved group members below.'}
          </span>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {circleId && (
              <Link to={`/circles/${circleId}?tab=chat`} className="btn-primary text-xs py-1.5 px-3">
                <MessageCircle className="w-3.5 h-3.5" />
                Open Group Chat
              </Link>
            )}
            <Link to={`/groups/${occasionId}`} className="btn-secondary text-xs py-1.5 px-3">
              Open group gallery
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
        {!circleId && <GroupChatPanel occasionId={occasionId} accentColor={accentColor} />}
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

  const handleSaveSchedule = async (clear = false) => {
    setSavingNotify(true);
    setErrorMsg(null);
    setNotifyBanner(null);
    try {
      const nextAt =
        clear || !notifyDate ? null : combineDateAndTimeToIso(notifyDate, notifyTime || '09:00');
      await api.occasions.update(occasionId, {
        notificationAt: nextAt,
        notificationMessage: notifyMessage.trim() || null,
      });
      await refreshAll();
      setNotifyBanner(
        clear
          ? 'Automatic notification schedule cleared.'
          : nextAt
          ? `Notification scheduled for ${formatEventDateTime(nextAt)}.`
          : 'Notification settings saved.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save notification schedule');
    } finally {
      setSavingNotify(false);
    }
  };

  const handleNotifyNow = async () => {
    setSendingNow(true);
    setErrorMsg(null);
    setNotifyBanner(null);
    try {
      const res = await api.groups.notify(
        occasionId,
        { message: notifyMessage.trim() || null },
        window.location.origin
      );
      await Promise.all([refreshAll(), queryClient.invalidateQueries({ queryKey: ['notifications'] })]);
      setNotifyBanner(
        res.sentCount === 0
          ? 'No approved group members yet to notify.'
          : `Sent notification to ${res.sentCount} group member${res.sentCount === 1 ? '' : 's'}${
              res.emailSentCount > 0 ? ` (${res.emailSentCount} emailed)` : ''
            }.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send notification');
    } finally {
      setSendingNow(false);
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
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Link
                to={`/groups/${occasionId}`}
                className="btn-secondary text-xs py-1.5 px-3"
              >
                Open group gallery
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
              <Link
                to={`/join/${data.inviteCode}`}
                className="btn-secondary text-xs py-1.5 px-3"
              >
                Preview invite
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            </div>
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
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-neutral-100 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-neutral-700" />
              <h2 className="text-base font-display font-semibold text-neutral-900">
                Occasion-Day Group Notification &amp; Trigger Time
              </h2>
            </div>
            <p className="text-xs text-neutral-500 max-w-prose">
              Choose the time on the occasion day to automatically notify everyone approved in this
              group, or trigger a notification immediately.
            </p>
          </div>
          {data && (
            <span
              className={`text-[11px] font-mono px-2.5 py-1 rounded-full border ${
                data.notificationSentAt
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : data.notificationAt
                  ? 'bg-stone-100 text-neutral-800 border-neutral-200'
                  : 'bg-stone-50 text-neutral-500 border-neutral-200/80'
              }`}
            >
              {data.notificationSentAt
                ? `Auto-sent ${formatEventDateTime(data.notificationSentAt)}`
                : data.notificationAt
                ? `Scheduled ${formatEventDateTime(data.notificationAt)}`
                : 'No schedule set'}
            </span>
          )}
        </div>

        <div className="grid sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-3">
            <label htmlFor="grp-notify-date" className="label">
              Trigger Date
            </label>
            <input
              id="grp-notify-date"
              type="date"
              value={notifyDate}
              onChange={(e) => setNotifyDate(e.target.value)}
              aria-label="Notification trigger date"
              className="input-field font-mono text-xs"
            />
          </div>
          <div className="sm:col-span-3">
            <label htmlFor="grp-notify-time" className="label">
              Trigger Time
            </label>
            <input
              id="grp-notify-time"
              type="time"
              value={notifyTime}
              onChange={(e) => setNotifyTime(e.target.value)}
              aria-label="Notification trigger time"
              className="input-field font-mono text-xs"
            />
          </div>
          <div className="sm:col-span-6">
            <label htmlFor="grp-notify-msg" className="label">
              Notification Message (optional)
            </label>
            <input
              id="grp-notify-msg"
              type="text"
              maxLength={500}
              value={notifyMessage}
              onChange={(e) => setNotifyMessage(e.target.value)}
              placeholder="Today is the big day! Open the group gallery or scan your selfie."
              className="input-field text-xs"
            />
          </div>
        </div>

        {occasionDate && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-neutral-500 mr-1">Quick set:</span>
            <button
              type="button"
              onClick={() => {
                const occDt = new Date(occasionDate);
                setNotifyDate(toDateInputValue(occDt));
                setNotifyTime('09:00');
              }}
              className="px-2.5 py-1 rounded-md border border-neutral-200 bg-white text-neutral-700 hover:border-neutral-300"
            >
              Occasion morning (9:00 AM)
            </button>
            <button
              type="button"
              onClick={() => {
                const occDt = new Date(occasionDate);
                setNotifyDate(toDateInputValue(occDt));
                setNotifyTime(shiftTimeHm(toTimeInputValue(occDt), -60));
              }}
              className="px-2.5 py-1 rounded-md border border-neutral-200 bg-white text-neutral-700 hover:border-neutral-300"
            >
              1 hr before event
            </button>
            <button
              type="button"
              onClick={() => {
                const occDt = new Date(occasionDate);
                setNotifyDate(toDateInputValue(occDt));
                setNotifyTime(toTimeInputValue(occDt));
              }}
              className="px-2.5 py-1 rounded-md border border-neutral-200 bg-white text-neutral-700 hover:border-neutral-300"
            >
              At event start time
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={savingNotify || !notifyDate}
              onClick={() => void handleSaveSchedule(false)}
              className="btn-secondary text-xs py-2 px-3.5"
            >
              <Bell className="w-3.5 h-3.5" />
              {savingNotify ? 'Saving...' : 'Save trigger time'}
            </button>
            {data?.notificationAt && (
              <button
                type="button"
                disabled={savingNotify}
                onClick={() => void handleSaveSchedule(true)}
                className="btn-secondary text-xs py-2 px-3 text-neutral-600"
              >
                Clear schedule
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={sendingNow}
            onClick={() => void handleNotifyNow()}
            className="btn-primary text-xs py-2 px-4 tabular-nums"
          >
            <Send className="w-3.5 h-3.5" />
            {sendingNow
              ? 'Sending...'
              : `Notify group now (${data?.approvedCount ?? 0})`}
          </button>
        </div>

        {notifyBanner && (
          <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5">
            {notifyBanner}
          </p>
        )}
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

      {circleId ? (
        <section className="surface-card p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-display font-semibold text-neutral-900">
              Group Chat in {circleName || 'Your Group'}
            </h3>
            <p className="text-xs text-neutral-500 mt-0.5">
              All member conversations and interactive occasion invites share one unified chat inside{' '}
              {circleName || 'this group'}.
            </p>
          </div>
          <Link to={`/circles/${circleId}?tab=chat`} className="btn-primary text-xs py-2 px-3.5">
            <MessageCircle className="w-3.5 h-3.5" />
            Open Group Chat
          </Link>
        </section>
      ) : (
        <GroupChatPanel occasionId={occasionId} accentColor={accentColor} />
      )}
    </div>
  );
}
