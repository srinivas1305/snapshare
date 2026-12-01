import { Menu, X } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';

export default function Navbar() {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  if (pathname.endsWith('/slideshow')) {
    return null;
  }

  const handleLogout = async () => {
    await logout();
    setOpen(false);
    navigate('/');
  };

  return (
    <header className="sticky top-0 z-40 bg-white/90 backdrop-blur-md border-b border-neutral-200/80">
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
            {user && (
              <span className="hidden md:inline-flex text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-stone-100 text-neutral-500 border border-neutral-200/80">
                Studio
              </span>
            )}
          </Link>

          <nav className="hidden sm:flex items-center gap-1.5">
            {user ? (
              <>
                <Link
                  to="/dashboard"
                  className={`text-sm px-3 py-1.5 rounded-lg transition-all duration-150 ${
                    pathname === '/dashboard'
                      ? 'text-neutral-900 font-medium bg-stone-100 border border-neutral-200/70'
                      : 'text-neutral-500 hover:text-neutral-900 hover:bg-stone-50'
                  }`}
                >
                  Dashboard
                </Link>
                <Link
                  to="/occasions/new"
                  className={`text-sm px-3 py-1.5 rounded-lg transition-all duration-150 ${
                    pathname === '/occasions/new'
                      ? 'text-neutral-900 font-medium bg-stone-100 border border-neutral-200/70'
                      : 'text-neutral-500 hover:text-neutral-900 hover:bg-stone-50'
                  }`}
                >
                  New occasion
                </Link>
                <span className="w-px h-4 bg-neutral-200 mx-2" aria-hidden="true" />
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

          <button
            type="button"
            className="sm:hidden p-2 rounded-lg text-neutral-600 hover:bg-stone-100 transition-colors duration-150"
            onClick={() => setOpen((v) => !v)}
            aria-label="Toggle navigation"
          >
            {open ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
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
