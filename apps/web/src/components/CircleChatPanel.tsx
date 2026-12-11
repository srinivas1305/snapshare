import type { CircleChatMessagePublic } from '@snapshare/api-client';
import { formatChatTime, formatEventDateTime, getInitials } from '@snapshare/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  BellOff,
  Calendar,
  Camera,
  ExternalLink,
  MapPin,
  MessageCircle,
  PartyPopper,
  RefreshCw,
  ScanFace,
  Send,
  Trash2,
  Users,
} from 'lucide-react';
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import OccasionRsvpWidget from '@/components/OccasionRsvpWidget';
import { api } from '@/lib/api';

interface CircleChatPanelProps {
  circleId: string;
  accentColor?: string;
  onMessageCountChange?: (count: number) => void;
  onMutedChange?: (muted: boolean) => void;
}

export default function CircleChatPanel({
  circleId,
  accentColor,
  onMessageCountChange,
  onMutedChange,
}: CircleChatPanelProps) {
  const queryClient = useQueryClient();
  const bottomRef = useRef<HTMLDivElement>(null);
  const lastCountRef = useRef(0);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [togglingMute, setTogglingMute] = useState(false);
  const [localMuted, setLocalMuted] = useState<boolean | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const chatQuery = useQuery({
    queryKey: ['circle-chat', circleId],
    queryFn: () => api.circles.listMessages(circleId, { limit: 150 }),
    enabled: Boolean(circleId),
    refetchInterval: 4000,
  });

  const messages = chatQuery.data?.messages ?? [];
  const participantCount = chatQuery.data?.participantCount ?? 0;
  const muted = localMuted ?? Boolean(chatQuery.data?.notificationsMuted);

  useEffect(() => {
    if (chatQuery.data?.notificationsMuted !== undefined) {
      setLocalMuted(chatQuery.data.notificationsMuted);
    }
  }, [chatQuery.data?.notificationsMuted]);

  const handleToggleMute = async () => {
    const nextMuted = !muted;
    setTogglingMute(true);
    setLocalMuted(nextMuted);
    setErrorMsg(null);
    try {
      const res = await api.circles.setNotificationPreference(circleId, nextMuted);
      setLocalMuted(res.muted);
      onMutedChange?.(res.muted);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['circle-chat', circleId] }),
        queryClient.invalidateQueries({ queryKey: ['circle-detail', circleId] }),
        queryClient.invalidateQueries({ queryKey: ['circles'] }),
        queryClient.invalidateQueries({ queryKey: ['notifications'] }),
      ]);
    } catch (err) {
      setLocalMuted(!nextMuted);
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update mute setting');
    } finally {
      setTogglingMute(false);
    }
  };

  useEffect(() => {
    if (!chatQuery.data) return;
    onMessageCountChange?.(messages.length);
    if (messages.length > lastCountRef.current) {
      if (bottomRef.current && typeof bottomRef.current.scrollIntoView === 'function') {
        bottomRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }
    lastCountRef.current = messages.length;
  }, [chatQuery.data, messages.length, onMessageCountChange]);

  const sendMessage = async () => {
    const clean = draft.trim();
    if (!clean || sending) return;
    setSending(true);
    setErrorMsg(null);
    try {
      const created = await api.circles.postMessage(circleId, clean);
      setDraft('');
      queryClient.setQueryData(
        ['circle-chat', circleId],
        (prev: typeof chatQuery.data) =>
          prev ? { ...prev, messages: [...prev.messages, created] } : prev
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['circle-chat', circleId] }),
        queryClient.invalidateQueries({ queryKey: ['circle-detail', circleId] }),
        queryClient.invalidateQueries({ queryKey: ['circles'] }),
      ]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send message');
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage();
    }
  };

  const handleDelete = async (msg: CircleChatMessagePublic) => {
    setDeletingId(msg.id);
    setErrorMsg(null);
    try {
      await api.circles.deleteMessage(circleId, msg.id);
      queryClient.setQueryData(
        ['circle-chat', circleId],
        (prev: typeof chatQuery.data) =>
          prev
            ? { ...prev, messages: prev.messages.filter((item) => item.id !== msg.id) }
            : prev
      );
      await queryClient.invalidateQueries({ queryKey: ['circle-chat', circleId] });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete message');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section className="surface-card overflow-hidden flex flex-col">
      <header className="px-5 py-3.5 border-b border-neutral-100 flex flex-wrap items-center justify-between gap-2 bg-stone-50/70">
        <div className="flex items-start gap-2.5 min-w-0">
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center text-white shrink-0 mt-0.5"
            style={{ backgroundColor: accentColor || '#171717' }}
          >
            <MessageCircle className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-display font-semibold text-neutral-900">Group Chat</h2>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-neutral-200 text-[11px] font-mono text-neutral-600 tabular-nums">
                <Users className="w-3 h-3" />
                {participantCount} {participantCount === 1 ? 'member' : 'members'}
              </span>
            </div>
            <p className="text-[11px] text-neutral-500 mt-0.5">
              One chat for everything here · New occasion invites drop automatically
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={togglingMute}
            onClick={() => void handleToggleMute()}
            title={
              muted
                ? 'Notifications muted for this group. Click to turn notifications back on.'
                : 'Mute notifications from this group chat'
            }
            aria-pressed={muted}
            className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1.5 rounded-lg border transition-colors ${
              muted
                ? 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100/70'
                : 'bg-white border-neutral-200 text-neutral-600 hover:text-neutral-900 hover:border-neutral-300'
            }`}
          >
            {muted ? <BellOff className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
            {muted ? 'Muted' : 'Mute alerts'}
          </button>
          <button
            type="button"
            onClick={() => void chatQuery.refetch()}
            className="btn-secondary text-[11px] py-1 px-2.5"
            aria-label="Refresh group chat"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${chatQuery.isFetching ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      {errorMsg && (
        <div className="px-4 py-2 bg-red-50 border-b border-red-200 text-xs text-red-700">
          {errorMsg}
        </div>
      )}

      <div className="p-4 sm:p-5 space-y-4 min-h-[280px] max-h-[540px] overflow-y-auto bg-white">
        {chatQuery.isLoading ? (
          <div className="py-12 text-center text-xs text-neutral-400">Loading group chat...</div>
        ) : messages.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-2">
            <MessageCircle className="w-7 h-7 text-neutral-300 mx-auto" />
            <p className="text-sm font-medium text-neutral-800">Start the conversation</p>
            <p className="text-xs text-neutral-500 max-w-sm mx-auto">
              Say hello, share plans, or create an occasion — an interactive RSVP party card will
              automatically appear right here for everyone.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            if (msg.messageType === 'OCCASION_INVITE' && msg.occasion) {
              const occ = msg.occasion;
              return (
                <div
                  key={msg.id}
                  data-testid={`chat-occasion-invite-${occ.id}`}
                  className="rounded-2xl border border-neutral-200 bg-gradient-to-br from-amber-50/50 via-white to-stone-50 overflow-hidden shadow-xs"
                  style={{ borderTop: `3px solid ${occ.accentColor || accentColor || '#C85A32'}` }}
                >
                  <div className="p-4 sm:p-5 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#C85A32]/10 text-[#C85A32] border border-[#C85A32]/20 text-[11px] font-medium">
                          <PartyPopper className="w-3 h-3" />
                          Party Invite
                        </span>
                        <span className="text-[11px] text-neutral-500">
                          Hosted by <span className="font-medium text-neutral-800">{msg.senderName}</span>
                        </span>
                        <span className="text-[10px] font-mono text-neutral-400 tabular-nums">
                          {formatChatTime(msg.createdAt)}
                        </span>
                      </div>
                      {msg.canDelete && (
                        <button
                          type="button"
                          disabled={deletingId === msg.id}
                          onClick={() => void handleDelete(msg)}
                          className="p-1 text-neutral-400 hover:text-red-600 transition-colors rounded"
                          title="Delete invite message"
                          aria-label="Delete invite message"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="space-y-1">
                      <h3 className="text-base font-display font-semibold text-neutral-900 tracking-tight">
                        {occ.name}
                      </h3>
                      <p className="text-xs text-neutral-700 leading-relaxed whitespace-pre-wrap">
                        {msg.body}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-neutral-600">
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-neutral-400" />
                        {formatEventDateTime(occ.date)}
                      </span>
                      {occ.venueName && (
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-neutral-400" />
                          {occ.venueName}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1.5 tabular-nums">
                        <Camera className="w-3.5 h-3.5 text-neutral-400" />
                        {occ.photoCount} {occ.photoCount === 1 ? 'photo' : 'photos'}
                      </span>
                    </div>

                    <OccasionRsvpWidget occasionId={occ.id} rsvp={occ.rsvp} compact={true} />

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <Link
                        to={`/groups/${occ.id}`}
                        className="btn-primary text-xs py-1.5 px-3"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Open Photos
                      </Link>
                      <Link
                        to={`/gallery/${occ.accessCode}`}
                        className="btn-secondary text-xs py-1.5 px-3"
                      >
                        <ScanFace className="w-3.5 h-3.5" />
                        Find My Photos
                      </Link>
                    </div>
                  </div>
                </div>
              );
            }

            const roleLabel = msg.senderRole === 'ADMIN' ? 'Admin' : null;
            return (
              <div
                key={msg.id}
                className={`flex gap-2.5 ${msg.isMine ? 'justify-end' : 'justify-start'}`}
              >
                {!msg.isMine && (
                  <div className="w-7 h-7 rounded-full bg-stone-200 text-neutral-700 text-[11px] font-semibold flex items-center justify-center shrink-0 mt-0.5">
                    {getInitials(msg.senderName)}
                  </div>
                )}

                <div className={`max-w-[82%] space-y-1 ${msg.isMine ? 'items-end flex flex-col' : ''}`}>
                  <div className="flex items-center gap-1.5 px-1">
                    <span className="text-[11px] font-medium text-neutral-700">
                      {msg.isMine ? 'You' : msg.senderName}
                    </span>
                    {roleLabel && (
                      <span className="text-[9px] font-mono uppercase tracking-wider px-1.5 py-0 rounded bg-amber-50 text-amber-800 border border-amber-200">
                        {roleLabel}
                      </span>
                    )}
                    <span className="text-[10px] font-mono text-neutral-400 tabular-nums">
                      {formatChatTime(msg.createdAt)}
                    </span>
                  </div>

                  <div className="group flex items-start gap-1.5">
                    {msg.isMine && msg.canDelete && (
                      <button
                        type="button"
                        disabled={deletingId === msg.id}
                        onClick={() => void handleDelete(msg)}
                        className="opacity-60 group-hover:opacity-100 p-1 text-neutral-400 hover:text-red-600 transition-opacity mt-1"
                        title="Delete message"
                        aria-label="Delete message"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <div
                      className={`px-3.5 py-2 rounded-2xl text-xs leading-relaxed whitespace-pre-wrap break-words ${
                        msg.isMine
                          ? 'bg-neutral-900 text-white rounded-br-sm'
                          : 'bg-stone-100 text-neutral-800 border border-neutral-200/60 rounded-bl-sm'
                      }`}
                    >
                      {msg.body}
                    </div>

                    {!msg.isMine && msg.canDelete && (
                      <button
                        type="button"
                        disabled={deletingId === msg.id}
                        onClick={() => void handleDelete(msg)}
                        className="opacity-60 group-hover:opacity-100 p-1 text-neutral-400 hover:text-red-600 transition-opacity mt-1"
                        title="Remove message"
                        aria-label="Remove message"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      <form
        onSubmit={handleSubmit}
        className="p-3 sm:p-4 border-t border-neutral-100 bg-stone-50/50 flex items-end gap-2"
      >
        <textarea
          rows={1}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={handleKeyDown}
          maxLength={2000}
          placeholder="Message the group... (Enter to send)"
          className="input-field resize-none py-2 text-xs min-h-[38px] max-h-28 flex-1"
        />
        <button
          type="submit"
          disabled={sending || !draft.trim()}
          className="btn-primary text-xs py-2 px-3.5 shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
          {sending ? 'Sending...' : 'Send'}
        </button>
      </form>
    </section>
  );
}
