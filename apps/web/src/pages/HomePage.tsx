import { ArrowRight, Check, Download, Lock, QrCode, Users } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';

interface DemoGuest {
  id: 'riya' | 'kabir' | 'ananya';
  name: string;
  role: string;
  tone: string;
  accent: string;
  initials: string;
}

interface DemoFrame {
  id: string;
  label: string;
  guests: Array<'riya' | 'kabir' | 'ananya'>;
  confidenceByGuest: Partial<Record<'riya' | 'kabir' | 'ananya', number>>;
  backdrop: string;
  subjects: Array<{
    guest?: 'riya' | 'kabir' | 'ananya';
    cx: number;
    cy: number;
    r: number;
    tone: string;
  }>;
}

const DEMO_GUESTS: DemoGuest[] = [
  {
    id: 'riya',
    name: 'Riya',
    role: 'Bride',
    tone: '#fde7dc',
    accent: '#c2410c',
    initials: 'RK',
  },
  {
    id: 'kabir',
    name: 'Kabir',
    role: 'Groom',
    tone: '#e6ece8',
    accent: '#1f2937',
    initials: 'KM',
  },
  {
    id: 'ananya',
    name: 'Ananya',
    role: 'Maid of Honor',
    tone: '#ede9fe',
    accent: '#4c1d95',
    initials: 'AS',
  },
];

const DEMO_FRAMES: DemoFrame[] = [
  {
    id: '01',
    label: 'Ceremony Entrance',
    guests: ['riya', 'ananya'],
    confidenceByGuest: { riya: 98, ananya: 94 },
    backdrop: 'from-amber-100/80 via-stone-100 to-orange-100/70',
    subjects: [
      { guest: 'riya', cx: 38, cy: 40, r: 16, tone: '#c2410c' },
      { guest: 'ananya', cx: 66, cy: 44, r: 14, tone: '#4c1d95' },
    ],
  },
  {
    id: '02',
    label: 'Stage Portrait',
    guests: ['riya', 'kabir'],
    confidenceByGuest: { riya: 99, kabir: 97 },
    backdrop: 'from-stone-200/80 via-amber-50 to-stone-100',
    subjects: [
      { guest: 'riya', cx: 36, cy: 38, r: 16, tone: '#c2410c' },
      { guest: 'kabir', cx: 64, cy: 36, r: 17, tone: '#1f2937' },
    ],
  },
  {
    id: '03',
    label: 'Groom Toast',
    guests: ['kabir'],
    confidenceByGuest: { kabir: 96 },
    backdrop: 'from-slate-200/70 via-stone-100 to-neutral-200/70',
    subjects: [{ guest: 'kabir', cx: 50, cy: 38, r: 18, tone: '#1f2937' }],
  },
  {
    id: '04',
    label: 'Sangeet Dance',
    guests: ['riya', 'kabir', 'ananya'],
    confidenceByGuest: { riya: 93, kabir: 95, ananya: 97 },
    backdrop: 'from-orange-100/80 via-rose-50 to-amber-100/60',
    subjects: [
      { guest: 'ananya', cx: 25, cy: 42, r: 13, tone: '#4c1d95' },
      { guest: 'riya', cx: 50, cy: 38, r: 14, tone: '#c2410c' },
      { guest: 'kabir', cx: 75, cy: 41, r: 14, tone: '#1f2937' },
    ],
  },
  {
    id: '05',
    label: 'Table Candlelight',
    guests: [],
    confidenceByGuest: {},
    backdrop: 'from-stone-200 via-stone-100 to-amber-50',
    subjects: [],
  },
  {
    id: '06',
    label: 'Evening Candids',
    guests: ['ananya'],
    confidenceByGuest: { ananya: 96 },
    backdrop: 'from-violet-100/70 via-stone-100 to-slate-100',
    subjects: [{ guest: 'ananya', cx: 50, cy: 40, r: 17, tone: '#4c1d95' }],
  },
];

export default function HomePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [selectedGuest, setSelectedGuest] = useState<'riya' | 'kabir' | 'ananya' | null>('riya');
  const [scanning, setScanning] = useState(false);

  const handleOpenGallery = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = code.trim().toUpperCase();
    if (!cleaned) return;
    navigate(`/gallery/${cleaned}`);
  };

  const handlePickDemoGuest = (guestId: 'riya' | 'kabir' | 'ananya' | null) => {
    if (guestId === selectedGuest) {
      setSelectedGuest(null);
      return;
    }
    setSelectedGuest(guestId);
    if (guestId) {
      setScanning(true);
      window.setTimeout(() => setScanning(false), 420);
    }
  };

  const activeGuestObj = DEMO_GUESTS.find((g) => g.id === selectedGuest) ?? null;
  const matchedFrames = selectedGuest
    ? DEMO_FRAMES.filter((f) => f.guests.includes(selectedGuest))
    : DEMO_FRAMES;

  return (
    <div className="text-neutral-900">
      {/* Main Interactive Editorial Hero */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-10 pb-16 sm:pt-16 sm:pb-20">
        <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          {/* Left Story + Primary Actions */}
          <div className="lg:col-span-6 space-y-6 pt-2">
            <p className="text-xs font-medium text-neutral-500">
              For wedding, studio, and corporate event photographers
            </p>

            <h1 className="text-4xl sm:text-5xl font-display font-bold text-neutral-950 leading-[1.05]">
              One QR code for guests to find every photo they are in.
            </h1>

            <p className="text-base text-neutral-600 max-w-prose leading-relaxed">
              Upload full-resolution event photos once. Guests scan the venue QR code, snap a quick
              selfie, and walk away with only the moments they appear in — ready to save or share
              via WhatsApp.
            </p>

            <div className="flex flex-wrap items-center gap-3">
              {user ? (
                <Link to="/dashboard" className="btn-primary py-2.5 px-5">
                  Open studio dashboard
                  <ArrowRight className="w-4 h-4" />
                </Link>
              ) : (
                <>
                  <Link to="/register" className="btn-primary py-2.5 px-5">
                    Create studio workspace
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                  <Link to="/login" className="btn-secondary py-2.5 px-5">
                    Sign in
                  </Link>
                </>
              )}
            </div>

            {/* Integrated Guest Code Entry */}
            <form
              onSubmit={handleOpenGallery}
              className="border-t border-neutral-200/80 pt-6 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="guest-code-input" className="text-xs font-medium text-neutral-700">
                  Have a guest gallery code?
                </label>
                <span className="text-[11px] font-mono text-neutral-400">No account needed</span>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <QrCode className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="guest-code-input"
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="e.g. A7K9M2P4"
                    className="input-field pl-9 font-mono uppercase tracking-wider"
                  />
                </div>
                <button type="submit" className="btn-accent whitespace-nowrap">
                  Open gallery
                </button>
              </div>
            </form>
          </div>

          {/* Right Interactive Live Contact-Sheet Simulator */}
          <div className="lg:col-span-6">
            <div className="surface-card p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 pb-4">
                <div>
                  <p className="text-sm font-display font-semibold text-neutral-900">
                    Try the guest experience
                  </p>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    Tap a guest portrait below to see private gallery filtering in action.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handlePickDemoGuest(null)}
                  className={`text-xs px-2.5 py-1 rounded-md border transition-colors ${
                    selectedGuest === null
                      ? 'bg-neutral-900 text-white border-neutral-900 font-medium'
                      : 'bg-stone-50 text-neutral-600 border-neutral-200 hover:border-neutral-300'
                  }`}
                >
                  Show all (6)
                </button>
              </div>

              {/* Clickable Selfie Personas */}
              <div className="grid grid-cols-3 gap-2.5">
                {DEMO_GUESTS.map((guest) => {
                  const active = selectedGuest === guest.id;
                  return (
                    <button
                      key={guest.id}
                      type="button"
                      onClick={() => handlePickDemoGuest(guest.id)}
                      className={`group relative rounded-xl p-3 text-left border transition-all duration-150 ${
                        active
                          ? 'bg-white border-neutral-900 ring-2 ring-neutral-900/10'
                          : 'bg-stone-50/70 border-neutral-200/80 hover:bg-white hover:border-neutral-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <div
                          className="relative w-10 h-10 rounded-full flex items-center justify-center shrink-0 overflow-hidden border border-black/10"
                          style={{ backgroundColor: guest.tone }}
                        >
                          <svg viewBox="0 0 40 40" className="w-full h-full" aria-hidden="true">
                            <circle cx="20" cy="15" r="7" fill={guest.accent} opacity="0.88" />
                            <path
                              d="M7 38c2-8 24-8 26 0"
                              fill={guest.accent}
                              opacity="0.72"
                            />
                          </svg>
                          {active && scanning && (
                            <span className="absolute inset-x-0 h-0.5 bg-accent animate-scan-sweep" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-neutral-900 truncate">
                            {guest.name}
                          </p>
                          <p className="text-[11px] text-neutral-500 truncate">{guest.role}</p>
                        </div>
                      </div>
                      {active && (
                        <span
                          className="absolute top-2 right-2 w-4 h-4 rounded-full bg-neutral-900 text-white flex items-center justify-center"
                          aria-hidden="true"
                        >
                          <Check className="w-2.5 h-2.5" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Interactive Photo Sheet */}
              <div className="grid grid-cols-3 gap-2.5">
                {DEMO_FRAMES.map((frame) => {
                  const isMatch =
                    selectedGuest === null || frame.guests.includes(selectedGuest);
                  const pct = selectedGuest ? frame.confidenceByGuest[selectedGuest] : undefined;

                  return (
                    <div
                      key={frame.id}
                      className={`relative aspect-[4/3] rounded-lg overflow-hidden border transition-all duration-300 ${
                        isMatch
                          ? 'opacity-100 scale-100 border-neutral-200/90'
                          : 'opacity-25 scale-[0.97] border-neutral-100 grayscale'
                      }`}
                    >
                      <div
                        className={`w-full h-full bg-gradient-to-br ${frame.backdrop} relative`}
                      >
                        <svg viewBox="0 0 100 75" className="w-full h-full" aria-hidden="true">
                          {frame.subjects.length === 0 ? (
                            <g opacity="0.45">
                              <rect x="34" y="34" width="32" height="22" rx="3" fill="#78716c" />
                              <circle cx="44" cy="42" r="3" fill="#fafaf9" />
                              <path d="M37 53l10-8 7 5 6-4 4 7H37z" fill="#fafaf9" />
                            </g>
                          ) : (
                            frame.subjects.map((sub, idx) => {
                              const focused = selectedGuest && sub.guest === selectedGuest;
                              return (
                                <g key={idx}>
                                  <circle
                                    cx={sub.cx}
                                    cy={sub.cy}
                                    r={sub.r}
                                    fill={sub.tone}
                                    opacity={focused ? 0.92 : 0.45}
                                  />
                                  <path
                                    d={`M${sub.cx - sub.r * 1.35} 75c3-${sub.r * 1.2} ${
                                      sub.r * 2.4
                                    }-${sub.r * 1.2} ${sub.r * 2.7} 0`}
                                    fill={sub.tone}
                                    opacity={focused ? 0.8 : 0.35}
                                  />
                                  {focused && (
                                    <rect
                                      x={sub.cx - sub.r - 3}
                                      y={sub.cy - sub.r - 3}
                                      width={(sub.r + 3) * 2}
                                      height={(sub.r + 3) * 2}
                                      rx="3"
                                      fill="none"
                                      stroke="#ffffff"
                                      strokeWidth="2"
                                    />
                                  )}
                                </g>
                              );
                            })
                          )}
                        </svg>

                        <span className="absolute top-1.5 left-1.5 text-[9px] font-mono px-1.5 py-0.5 rounded bg-white/85 text-neutral-700">
                          {frame.id}
                        </span>

                        {pct !== undefined && (
                          <span className="absolute bottom-1.5 right-1.5 text-[9px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-neutral-900 text-white">
                            {pct}% match
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Outcome Footer Bar */}
              <div className="bg-stone-50 border border-neutral-200/80 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-neutral-700 font-medium tabular-nums">
                  {activeGuestObj
                    ? `Unlocked ${matchedFrames.length} photos for ${activeGuestObj.name}`
                    : `Showing all ${DEMO_FRAMES.length} sample event photos`}
                </span>
                <span className="inline-flex items-center gap-3 text-[11px] font-mono text-neutral-500">
                  <span className="inline-flex items-center gap-1">
                    <Lock className="w-3 h-3" />
                    Private access
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Download className="w-3 h-3" />
                    Originals &amp; ZIP
                  </span>
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Clean Value Strip */}
      <section className="border-t border-neutral-200/80 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 grid sm:grid-cols-3 gap-8">
          {[
            {
              icon: Users,
              step: '01',
              title: 'Zero app downloads for guests',
              desc: 'Guests scan one venue QR code in any phone camera browser and unlock their own photos with a single selfie.',
            },
            {
              icon: Lock,
              step: '02',
              title: 'Guests only see photos of themselves',
              desc: 'Your full event catalog stays private behind studio access. Every preview and ZIP download is strictly matched to the guest.',
            },
            {
              icon: Download,
              step: '03',
              title: 'Built for real wedding & event files',
              desc: 'Upload JPEG, PNG, WebP, HEIC, or AVIF straight from camera or Mac while background workers index faces automatically.',
            },
          ].map(({ icon: Icon, step, title, desc }) => (
            <div key={step} className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-mono text-neutral-400">
                <Icon className="w-3.5 h-3.5 text-accent" />
                <span>{step}</span>
              </div>
              <h2 className="text-base font-display font-semibold text-neutral-900">{title}</h2>
              <p className="text-sm text-neutral-500 leading-relaxed">{desc}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
