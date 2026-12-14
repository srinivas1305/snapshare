import { formatEventDateTime } from '@snapshare/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellOff, CheckCheck, Menu, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';

export default function Navbar() {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const notifBoxRef = useRef<HTMLDivElement>(null);

  const notificationsQuery = useQuery({
    queryKey: ['notifications', user?.id],
    queryFn: () => api.notifications.list(20),
    enabled: Boolean(user),
    refetchInterval: 10_000,
  });

  useEffect(() => {
    setNotifOpen(false);
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!notifOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (notifBoxRef.current && !notifBoxRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [notifOpen]);

  if (pathname.endsWith('/slideshow')) {
    return null;
  }

  const unreadCount = notificationsQuery.data?.unreadCount ?? 0;
  const notifications = notificationsQuery.data?.notifications ?? [];

  const handleMarkAllRead = async () => {
    await api.notifications.markAllRead();
    await queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };

  const handleToggleOccasionMute = async (
    e: React.MouseEvent,
    occasionId: string,
    currentlyMuted: boolean,
    circleId?: string | null
  ) => {
    e.stopPropagation();
    try {
      if (circleId) {
        await api.circles.setNotificationPreference(circleId, !currentlyMuted);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['notifications'] }),
          queryClient.invalidateQueries({ queryKey: ['circle-chat', circleId] }),
          queryClient.invalidateQueries({ queryKey: ['circle-detail', circleId] }),
        ]);
      } else {
        await api.groups.setNotificationPreference(occasionId, !currentlyMuted);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['notifications'] }),
          queryClient.invalidateQueries({ queryKey: ['group-chat', occasionId] }),
          queryClient.invalidateQueries({ queryKey: ['group-gallery', occasionId] }),
        ]);
      }
    } catch {
      // Ignore transient preference errors
    }
  };

  const handleOpenNotification = async (id: string, targetUrl: string, unread: boolean) => {
    setNotifOpen(false);
    if (unread) {
      void api.notifications
        .markRead(id)
        .then(() => queryClient.invalidateQueries({ queryKey: ['notifications'] }))
        .catch(() => {});
    }
    navigate(targetUrl);
  };

  const handleLogout = async () => {
    await logout();
    setOpen(false);
    navigate('/');
  };

  return (
    <header className="sticky top-0 z-40 bg-[#faf9f7]/85 backdrop-blur-md border-b border-neutral-200/75">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        <div className="flex items-center justify-between h-16">
          <Link
            to="/"
            className="flex items-center gap-2.5 group focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 rounded-lg"
          >
            <span className="relative w-7 h-7 bg-neutral-900 group-hover:bg-neutral-800 transition-colors duration-150 rounded-lg flex items-center justify-center text-white text-xs font-mono font-bold tracking-tight">
              S
              <span
                className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-accent ring-2 ring-white"
                aria-hidden="true"
              />
            </span>
            <span className="text-sm font-display font-semibold tracking-tight text-neutral-900">
              SnapShare
            </span>
          </Link>

          <nav className="hidden sm:flex items-center gap-1.5">
            {user ? (
              <>
                <Link
                  to="/dashboard"
                  className={`text-sm px-3.5 py-1.5 rounded-full transition-all duration-150 ${
                    pathname === '/dashboard'
                      ? 'text-neutral-900 font-medium bg-white shadow-xs border border-neutral-200/80'
                      : 'text-neutral-500 hover:text-neutral-900 hover:bg-white/70'
                  }`}
                >
                  Dashboard
                </Link>
                <Link
                  to="/occasions/new"
                  className={`text-sm px-3.5 py-1.5 rounded-full transition-all duration-150 ${
                    pathname === '/occasions/new'
                      ? 'text-neutral-900 font-medium bg-white shadow-xs border border-neutral-200/80'
                      : 'text-neutral-500 hover:text-neutral-900 hover:bg-white/70'
                  }`}
                >
                  New occasion
                </Link>
                <span className="w-px h-4 bg-neutral-200 mx-2" aria-hidden="true" />
                <div ref={notifBoxRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setNotifOpen((v) => !v)}
                    aria-label="Notifications"
                    className="relative p-2 rounded-lg text-neutral-600 hover:text-neutral-900 hover:bg-stone-100 transition-colors"
                  >
                    <Bell className="w-4 h-4" />
                    {unreadCount > 0 && (
                      <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#C85A32] text-white text-[10px] font-mono flex items-center justify-center tabular-nums ring-2 ring-white">
                        {unreadCount > 9 ? '9+' : unreadCount}
                      </span>
                    )}
                  </button>

                  {notifOpen && (
                    <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-xl border border-neutral-200 bg-white shadow-xl z-50 overflow-hidden">
                      <div className="px-3.5 py-2.5 border-b border-neutral-100 flex items-center justify-between">
                        <span className="text-xs font-display font-semibold text-neutral-900">
                          Notifications
                        </span>
                        {unreadCount > 0 && (
                          <button
                            type="button"
                            onClick={() => void handleMarkAllRead()}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-neutral-600 hover:text-neutral-900"
                          >
                            <CheckCheck className="w-3.5 h-3.5" />
                            Mark all read
                          </button>
                        )}
                      </div>

                      <div className="max-h-80 overflow-y-auto divide-y divide-neutral-100">
                        {notifications.length === 0 ? (
                          <p className="p-5 text-center text-xs text-neutral-400">
                            No notifications yet.
                          </p>
                        ) : (
                          notifications.map((item) => (
                            <div
                              key={item.id}
                              className={`flex items-start gap-2 px-3.5 py-3 hover:bg-stone-50 transition-colors ${
                                item.readAt ? 'bg-white' : 'bg-amber-50/40'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  void handleOpenNotification(item.id, item.targetUrl, !item.readAt)
                                }
                                className="flex-1 min-w-0 text-left space-y-1"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-medium text-neutral-900 truncate">
                                    {item.title}
                                  </span>
                                  {!item.readAt && (
                                    <span
                                      className="w-2 h-2 rounded-full bg-[#C85A32] shrink-0"
                                      aria-label="Unread"
                                    />
                                  )}
                                </div>
                                <p className="text-[11px] text-neutral-600 line-clamp-2">
                                  {item.message}
                                </p>
                                <p className="text-[10px] font-mono text-neutral-400 tabular-nums">
                                  {formatEventDateTime(item.createdAt)}
                                </p>
                              </button>
                              <button
                                type="button"
                                onClick={(e) =>
                                  void handleToggleOccasionMute(
                                    e,
                                    item.occasionId,
                                    Boolean(item.occasionMuted),
                                    item.circleId
                                  )
                                }
                                title={
                                  item.occasionMuted
                                    ? `Unmute ${item.circleId ? 'group' : 'occasion'} notifications`
                                    : `Mute ${item.circleId ? 'group' : 'occasion'} notifications`
                                }
                                aria-label={
                                  item.occasionMuted
                                    ? `Unmute ${item.circleName || item.occasionName}`
                                    : `Mute ${item.circleName || item.occasionName}`
                                }
                                className={`p-1.5 rounded-md border shrink-0 transition-colors ${
                                  item.occasionMuted
                                    ? 'bg-amber-50 border-amber-200 text-amber-800'
                                    : 'bg-white border-neutral-200 text-neutral-400 hover:text-neutral-800'
                                }`}
                              >
                                {item.occasionMuted ? (
                                  <BellOff className="w-3.5 h-3.5" />
                                ) : (
                                  <Bell className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>
                <span className="text-xs font-mono text-neutral-600 bg-stone-50 border border-neutral-200/70 px-2.5 py-1 rounded-md truncate max-w-[160px]">
                  {user.name}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="text-xs font-medium text-neutral-500 hover:text-neutral-900 px-2.5 py-1.5 rounded-lg hover:bg-stone-100 transition-colors duration-150"
                >
                  Sign out
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  className={`text-sm px-3 py-1.5 rounded-lg transition-colors duration-150 ${
                    pathname === '/login'
                      ? 'text-neutral-900 font-medium bg-stone-100'
                      : 'text-neutral-600 hover:text-neutral-900 hover:bg-stone-50'
                  }`}
                >
                  Sign in
                </Link>
                <Link to="/register" className="btn-primary text-xs py-1.5 px-3.5 ml-1">
                  Get started
                </Link>
              </>
            )}
          </nav>

          <div className="flex items-center gap-1 sm:hidden">
            {user && (
              <Link
                to="/dashboard"
                aria-label="Notifications"
                className="relative p-2 rounded-lg text-neutral-600 hover:bg-stone-100"
              >
                <Bell className="w-5 h-5" />
                {unreadCount > 0 && (
                  <span className="absolute top-1 right-1 min-w-[14px] h-3.5 px-1 rounded-full bg-[#C85A32] text-white text-[9px] font-mono flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </Link>
            )}
            <button
              type="button"
              className="p-2 rounded-lg text-neutral-600 hover:bg-stone-100 transition-colors duration-150"
              onClick={() => setOpen((v) => !v)}
              aria-label="Toggle navigation"
            >
              {open ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </div>

      {open && (
        <div className="sm:hidden border-t border-neutral-200/80 bg-white px-4 py-3 space-y-1.5">
          {user ? (
            <>
              <div className="px-3 py-1.5 text-[11px] font-mono text-neutral-400 uppercase tracking-wider">
                Signed in as {user.name}
              </div>
              <Link
                to="/dashboard"
                onClick={() => setOpen(false)}
                className="block px-3 py-2 text-sm font-medium text-neutral-800 rounded-lg hover:bg-stone-50"
              >
                Dashboard
              </Link>
              <Link
                to="/occasions/new"
                onClick={() => setOpen(false)}
                className="block px-3 py-2 text-sm font-medium text-neutral-800 rounded-lg hover:bg-stone-50"
              >
                New occasion
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full text-left px-3 py-2 text-sm font-medium text-red-600 rounded-lg hover:bg-red-50 transition-colors"
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              <Link
                to="/login"
                onClick={() => setOpen(false)}
                className="block px-3 py-2 text-sm font-medium text-neutral-800 rounded-lg hover:bg-stone-50"
              >
                Sign in
              </Link>
              <Link
                to="/register"
                onClick={() => setOpen(false)}
                className="block px-3 py-2 text-sm font-semibold text-neutral-900 rounded-lg bg-stone-100 hover:bg-stone-200/70"
              >
                Get started
              </Link>
            </>
          )}
        </div>
      )}
    </header>
  );
}
