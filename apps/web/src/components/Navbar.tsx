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
    <header className="sticky top-0 z-40 bg-white border-b border-neutral-200">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        <div className="flex items-center justify-between h-14">
          <Link
            to="/"
            className="flex items-center gap-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 rounded"
          >
            <span className="w-6 h-6 bg-neutral-900 rounded flex items-center justify-center text-white text-[11px] font-mono font-bold tracking-tight">
              S
            </span>
            <span className="text-sm font-display font-semibold tracking-tight text-neutral-900">
              SnapShare
            </span>
          </Link>

          <nav className="hidden sm:flex items-center gap-1">
            {user ? (
              <>
                <Link
                  to="/dashboard"
                  className={`text-sm px-3 py-1.5 rounded transition-colors duration-150 ${
                    pathname === '/dashboard'
                      ? 'text-neutral-900 font-medium bg-neutral-100'
                      : 'text-neutral-500 hover:text-neutral-900'
                  }`}
                >
                  Dashboard
                </Link>
                <Link
                  to="/occasions/new"
                  className={`text-sm px-3 py-1.5 rounded transition-colors duration-150 ${
                    pathname === '/occasions/new'
                      ? 'text-neutral-900 font-medium bg-neutral-100'
                      : 'text-neutral-500 hover:text-neutral-900'
                  }`}
                >
                  New occasion
                </Link>
                <span className="w-px h-4 bg-neutral-200 mx-2.5" aria-hidden="true" />
                <span className="text-xs font-mono text-neutral-500 truncate max-w-[160px]">
                  {user.name}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="text-xs text-neutral-500 hover:text-neutral-900 px-2.5 py-1 rounded hover:bg-neutral-100 transition-colors"
                >
                  Sign out
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  className="text-sm text-neutral-600 hover:text-neutral-900 px-3 py-1.5 rounded transition-colors"
                >
                  Sign in
                </Link>
                <Link to="/register" className="btn-primary text-xs py-1.5 px-3 ml-1">
                  Get started
                </Link>
              </>
            )}
          </nav>

          <button
            type="button"
            className="sm:hidden p-1.5 rounded text-neutral-600 hover:bg-neutral-100"
            onClick={() => setOpen((v) => !v)}
            aria-label="Toggle navigation"
          >
            {open ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {open && (
        <div className="sm:hidden border-t border-neutral-200 bg-white px-4 py-3 space-y-1.5">
          {user ? (
            <>
              <Link
                to="/dashboard"
                onClick={() => setOpen(false)}
                className="block px-3 py-2 text-sm text-neutral-800 rounded hover:bg-neutral-50"
              >
                Dashboard
              </Link>
              <Link
                to="/occasions/new"
                onClick={() => setOpen(false)}
                className="block px-3 py-2 text-sm text-neutral-800 rounded hover:bg-neutral-50"
              >
                New occasion
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full text-left px-3 py-2 text-sm text-red-600 rounded hover:bg-red-50"
              >
                Sign out ({user.name})
              </button>
            </>
          ) : (
            <>
              <Link
                to="/login"
                onClick={() => setOpen(false)}
                className="block px-3 py-2 text-sm text-neutral-800 rounded hover:bg-neutral-50"
              >
                Sign in
              </Link>
              <Link
                to="/register"
                onClick={() => setOpen(false)}
                className="block px-3 py-2 text-sm font-medium text-neutral-900 rounded hover:bg-neutral-50"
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
