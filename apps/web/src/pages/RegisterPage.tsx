import { ArrowRight, Lock, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import selfieScanImg from '@/assets/showcase/selfie-scan.jpg';
import { FaceReticleBox } from '@/components/FaceReticleBox';
import { useAuth } from '@/contexts/AuthContext';

export default function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirectParam = searchParams.get('redirect');
  const redirectTo =
    redirectParam && redirectParam.startsWith('/') && !redirectParam.startsWith('//')
      ? redirectParam
      : '/dashboard';
  const loginHref = redirectParam
    ? `/login?redirect=${encodeURIComponent(redirectParam)}`
    : '/login';
  const isJoiningGroup = redirectTo.startsWith('/join/');

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await register(name.trim(), email.trim(), password);
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative overflow-x-clip">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-96 bg-[radial-gradient(ellipse_at_top,rgba(200,90,50,0.09),transparent_70%)]"
        aria-hidden="true"
      />
      <div className="relative max-w-5xl mx-auto px-4 sm:px-6 py-12 sm:py-16 grid lg:grid-cols-12 gap-8 items-center">
        <div className="lg:col-span-6 hidden lg:block">
          <div className="surface-card overflow-hidden shadow-[0_24px_60px_-28px_rgba(24,20,16,0.2)]">
            <div className="px-4 py-2.5 bg-stone-50/90 border-b border-neutral-200/70 flex items-center justify-between text-[11px] font-mono text-neutral-500">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-red-400/70" />
                <span className="w-2 h-2 rounded-full bg-amber-400/70" />
                <span className="w-2 h-2 rounded-full bg-emerald-400/70" />
                <span className="ml-1">2-Second Selfie Matching</span>
              </span>
              <span className="inline-flex items-center gap-1 text-neutral-600">
                <Lock className="w-3 h-3" />
                Zero spam
              </span>
            </div>
            <div className="relative aspect-[4/3] bg-stone-200 overflow-hidden">
              <img
                src={selfieScanImg}
                alt="Guest taking a selfie at an event"
                className="w-full h-full object-cover"
              />
              <FaceReticleBox
                box={{ leftPct: 37, topPct: 16, widthPct: 24, heightPct: 34 }}
                tone="white"
                animated={true}
              />
              <span className="absolute bottom-3 right-3 px-2.5 py-1 rounded-full bg-neutral-950/85 border border-white/15 text-white text-[11px] font-mono">
                Instant gallery unlock
              </span>
            </div>
            <div className="bg-neutral-950 text-white px-5 py-4 flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 text-neutral-200">
                <Sparkles className="w-3.5 h-3.5 text-[#FF9B71]" />
                Create a crew group, host events, or find your party photos
              </span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-6 w-full max-w-md mx-auto">
          <div className="surface-card p-6 sm:p-8 space-y-6 shadow-[0_24px_60px_-28px_rgba(24,20,16,0.16)]">
            <div className="space-y-1.5 border-b border-neutral-100 pb-5">
              <span className="section-kicker">
                {isJoiningGroup ? 'Join Occasion Group' : 'Create SnapShare Account'}
              </span>
              <h1 className="text-2xl font-display font-bold tracking-tight text-neutral-900">
                Get started
              </h1>
              <p className="text-xs text-neutral-500 leading-relaxed">
                {isJoiningGroup
                  ? 'Use your real name so the occasion host can recognize and approve your request.'
                  : 'Start private friend groups with shared chat & RSVPs, or host event photo galleries.'}
              </p>
            </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="reg-name" className="label">
              Name or Studio
            </label>
            <input
              id="reg-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="input-field"
              placeholder="Atelier Frame"
            />
          </div>

          <div>
            <label htmlFor="reg-email" className="label">
              Email
            </label>
            <input
              id="reg-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="input-field"
              placeholder="you@studio.com"
            />
          </div>

          <div>
            <label htmlFor="reg-password" className="label">
              Password (min 6 characters)
            </label>
            <input
              id="reg-password"
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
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

          <button type="submit" disabled={submitting} className="btn-accent w-full py-2.5">
            {submitting
              ? 'Creating account...'
              : isJoiningGroup
              ? 'Create account & continue'
              : 'Create account'}
            {!submitting && <ArrowRight className="w-4 h-4" />}
          </button>
        </form>

        <p className="text-xs text-neutral-500 text-center pt-1 border-t border-neutral-100">
          Already registered?{' '}
          <Link to={loginHref} className="text-neutral-900 font-medium underline underline-offset-4">
            Sign in
          </Link>
        </p>
          </div>
        </div>
      </div>
    </div>
  );
}
