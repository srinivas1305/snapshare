import { ArrowRight } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';

function resolveRedirectTarget(searchParam: string | null, stateFrom?: string): string {
  const candidate = searchParam || stateFrom || '';
  if (candidate.startsWith('/') && !candidate.startsWith('//')) return candidate;
  return '/dashboard';
}

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const redirectQuery = searchParams.get('redirect');
  const redirectTo = resolveRedirectTarget(
    redirectQuery,
    (location.state as { from?: string } | null)?.from
  );
  const registerHref = redirectQuery
    ? `/register?redirect=${encodeURIComponent(redirectQuery)}`
    : redirectTo !== '/dashboard'
    ? `/register?redirect=${encodeURIComponent(redirectTo)}`
    : '/register';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await login(email.trim(), password);
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-14 sm:py-20">
      <div className="surface-card p-6 sm:p-8 space-y-6">
        <div className="space-y-1.5 border-b border-neutral-100 pb-5">
          <span className="section-kicker">Welcome Back</span>
          <h1 className="text-2xl font-display font-bold text-neutral-900">Sign in to SnapShare</h1>
          <p className="text-xs text-neutral-500 leading-relaxed">
            Open your private group chats, party RSVPs, event galleries, and Smart Albums.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="login-email" className="label">
              Email
            </label>
            <input
              id="login-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="input-field"
              placeholder="studio@example.com"
            />
          </div>

          <div>
            <label htmlFor="login-password" className="label">
              Password
            </label>
            <input
              id="login-password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="input-field"
            />
          </div>

          {error && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
              {error}
            </p>
          )}

          <button type="submit" disabled={submitting} className="btn-primary w-full py-2.5">
            {submitting ? 'Signing in...' : 'Sign in'}
            {!submitting && <ArrowRight className="w-4 h-4" />}
          </button>
        </form>

        <p className="text-xs text-neutral-500 text-center pt-1 border-t border-neutral-100">
          New to SnapShare?{' '}
          <Link to={registerHref} className="text-neutral-900 font-medium underline underline-offset-4">
            Create an account
          </Link>
        </p>
      </div>
    </div>
  );
}
