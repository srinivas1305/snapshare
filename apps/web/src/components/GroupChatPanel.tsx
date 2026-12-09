import type { GroupChatMessagePublic } from '@snapshare/api-client';
import { formatChatTime, getInitials } from '@snapshare/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellOff, MessageCircle, RefreshCw, Send, Trash2, Users } from 'lucide-react';
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';

interface GroupChatPanelProps {
  occasionId: string;
  accentColor?: string;
  onMessageCountChange?: (count: number) => void;
  onMutedChange?: (muted: boolean) => void;
}

export default function GroupChatPanel({
  occasionId,
  accentColor,
  onMessageCountChange,
  onMutedChange,
}: GroupChatPanelProps) {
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
    queryKey: ['group-chat', occasionId],
    queryFn: () => api.groups.listMessages(occasionId, { limit: 150 }),
    enabled: Boolean(occasionId),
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
      const res = await api.groups.setNotificationPreference(occasionId, nextMuted);
      setLocalMuted(res.muted);
      onMutedChange?.(res.muted);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['group-chat', occasionId] }),
        queryClient.invalidateQueries({ queryKey: ['group-gallery', occasionId] }),
        queryClient.invalidateQueries({ queryKey: ['occasion-group', occasionId] }),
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
      const created = await api.groups.postMessage(occasionId, clean);
      setDraft('');
      queryClient.setQueryData(
        ['group-chat', occasionId],
        (prev: typeof chatQuery.data) =>
          prev ? { ...prev, messages: [...prev.messages, created] } : prev
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['group-chat', occasionId] }),
        queryClient.invalidateQueries({ queryKey: ['group-gallery', occasionId] }),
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

  const handleDelete = async (msg: GroupChatMessagePublic) => {
    setDeletingId(msg.id);
    setErrorMsg(null);
    try {
      await api.groups.deleteMessage(occasionId, msg.id);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['group-chat', occasionId] }),
        queryClient.invalidateQueries({ queryKey: ['group-gallery', occasionId] }),
      ]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete message');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section className="surface-card overflow-hidden flex flex-col">
      <div className="px-5 py-4 border-b border-neutral-100 flex flex-wrap items-center justify-between gap-3 bg-white">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <MessageCircle className="w-4 h-4 text-neutral-700" />
            <h2 className="text-base font-display font-semibold text-neutral-900">
              Occasion Group Chat
            </h2>
          </div>
          <p className="text-xs text-neutral-500 flex items-center gap-1.5 tabular-nums">
            <Users className="w-3.5 h-3.5" />
            <span>
              {chatQuery.data
                ? `${participantCount} participant${participantCount === 1 ? '' : 's'} · Shared with approved group members & host`
                : 'Connecting to group chat...'}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={togglingMute}
            onClick={() => void handleToggleMute()}
            aria-label={muted ? 'Unmute notifications' : 'Mute notifications'}
            aria-pressed={muted}
            className={`text-xs py-1.5 px-3 rounded-lg border inline-flex items-center gap-1.5 transition-colors ${
              muted
                ? 'bg-amber-50 border-amber-200 text-amber-900 font-medium'
                : 'bg-white border-neutral-200 text-neutral-700 hover:border-neutral-300'
            }`}
          >
            {muted ? <BellOff className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
            {muted ? 'Muted' : 'Mute'}
          </button>
          <button
            type="button"
            onClick={() => void chatQuery.refetch()}
            disabled={chatQuery.isFetching}
            className="btn-secondary text-xs py-1.5 px-3"
            aria-label="Refresh chat messages"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${chatQuery.isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      <div className="bg-stone-50/70 px-4 sm:px-5 py-4 min-h-[280px] max-h-[440px] overflow-y-auto space-y-3">
        {chatQuery.isLoading ? (
          <div className="py-12 text-center text-xs text-neutral-400 font-mono">
            Loading conversation...
          </div>
        ) : chatQuery.error ? (
          <div className="py-10 text-center text-xs text-red-600">
            Unable to load group chat right now.
          </div>
        ) : messages.length === 0 ? (
          <div className="py-12 text-center space-y-2 max-w-xs mx-auto">
            <MessageCircle className="w-6 h-6 text-neutral-300 mx-auto" />
            <p className="text-xs font-medium text-neutral-700">Start the conversation</p>
            <p className="text-xs text-neutral-500 leading-relaxed">
              Share favorite moments, coordinate meetups, or say hello to everyone in this group.
            </p>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex gap-2.5 ${msg.isMine ? 'justify-end' : 'justify-start'}`}
            >
              {!msg.isMine && (
                <div
                  className="w-7 h-7 rounded-full bg-white border border-neutral-200 text-neutral-700 flex items-center justify-center text-[10px] font-mono font-semibold shrink-0 mt-0.5"
                  aria-hidden="true"
                >
                  {getInitials(msg.senderName)}
                </div>
              )}

              <div
                className={`group/msg max-w-[82%] sm:max-w-[72%] rounded-2xl px-3.5 py-2.5 text-xs space-y-1 border ${
                  msg.isMine
                    ? 'bg-neutral-900 text-white border-neutral-900'
                    : 'bg-white text-neutral-900 border-neutral-200/90'
                }`}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`font-medium ${
                      msg.isMine ? 'text-white' : 'text-neutral-900'
                    }`}
                  >
                    {msg.isMine ? 'You' : msg.senderName}
                  </span>
                  {msg.senderRole !== 'MEMBER' && (
                    <span
                      className={`text-[10px] font-mono uppercase px-1.5 py-0 rounded border ${
                        msg.isMine
                          ? 'bg-white/15 text-white border-white/25'
                          : msg.senderRole === 'HOST'
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : 'bg-stone-100 text-neutral-700 border-neutral-200'
                      }`}
                    >
                      {msg.senderRole === 'HOST' ? 'Host' : 'Team'}
                    </span>
                  )}
                  <span
                    className={`text-[10px] font-mono tabular-nums ${
                      msg.isMine ? 'text-neutral-300' : 'text-neutral-400'
                    }`}
                  >
                    {formatChatTime(msg.createdAt)}
                  </span>
                  {msg.canDelete && (
                    <button
                      type="button"
                      disabled={deletingId === msg.id}
                      onClick={() => void handleDelete(msg)}
                      aria-label={`Delete message from ${msg.senderName}`}
                      className={`ml-auto p-0.5 rounded transition-opacity duration-150 sm:opacity-0 sm:group-hover/msg:opacity-100 focus:opacity-100 ${
                        msg.isMine
                          ? 'text-neutral-300 hover:text-white'
                          : 'text-neutral-400 hover:text-red-600'
                      }`}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>

                <p
                  className={`whitespace-pre-wrap break-words leading-relaxed ${
                    msg.isMine ? 'text-neutral-100' : 'text-neutral-700'
                  }`}
                >
                  {msg.body}
                </p>
              </div>
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      {errorMsg && (
        <p className="mx-4 mt-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
          {errorMsg}
        </p>
      )}

      <form
        onSubmit={handleSubmit}
        className="p-3.5 sm:p-4 bg-white border-t border-neutral-100 flex items-end gap-2.5"
      >
        <textarea
          rows={2}
          maxLength={2000}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Message the group... (Press Enter to send)"
          aria-label="Group chat message"
          className="input-field flex-1 text-xs resize-none min-h-[44px] py-2"
        />
        <button
          type="submit"
          disabled={sending || !draft.trim()}
          className="btn-primary text-xs py-2.5 px-4 shrink-0"
          style={accentColor ? { backgroundColor: accentColor } : undefined}
        >
          <Send className="w-3.5 h-3.5" />
          {sending ? 'Sending...' : 'Send'}
        </button>
      </form>
    </section>
  );
}
