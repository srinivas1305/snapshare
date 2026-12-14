import {
  ArrowRight,
  Calendar,
  Check,
  Download,
  Heart,
  Lock,
  MapPin,
  MessageCircle,
  PartyPopper,
  QrCode,
  ScanFace,
  Sparkles,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';

interface DemoGuest {
  id: 'riya' | 'kabir' | 'ananya';
  name: string;
  role: string;
  tone: string;
  accent: string;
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
  { id: 'riya', name: 'Riya', role: 'Bride', tone: '#fde7dc', accent: '#c2410c' },
  { id: 'kabir', name: 'Kabir', role: 'Groom', tone: '#e6ece8', accent: '#1f2937' },
  { id: 'ananya', name: 'Ananya', role: 'Friend', tone: '#ede9fe', accent: '#4c1d95' },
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

function resolveQuickRoute(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      if (url.pathname && url.pathname !== '/') {
        return `${url.pathname}${url.search}`;
      }
    } catch {
      return null;
    }
  }

  if (trimmed.startsWith('/')) {
    return trimmed;
  }

  if (/^(circles\/join|join|gallery|groups|circles)\//i.test(trimmed)) {
    return `/${trimmed}`;
  }

  return `/gallery/${trimmed.toUpperCase()}`;
}

export default function HomePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [previewMode, setPreviewMode] = useState<'group' | 'selfie'>('group');
  const [demoRsvp, setDemoRsvp] = useState<'ACCEPTED' | 'DECLINED'>('ACCEPTED');
  const [demoHearted, setDemoHearted] = useState(true);
  const [selectedGuest, setSelectedGuest] = useState<'riya' | 'kabir' | 'ananya' | null>('riya');
  const [scanning, setScanning] = useState(false);

  const handleOpenGallery = (e: React.FormEvent) => {
    e.preventDefault();
    const target = resolveQuickRoute(code);
    if (!target) return;
    navigate(target);
  };

  const handlePickDemoGuest = (guestId: 'riya' | 'kabir' | 'ananya' | null) => {
    if (guestId === selectedGuest) {
      setSelectedGuest(null);
      return;
    }
    setSelectedGuest(guestId);
    if (guestId) {
      setScanning(true);
      window.setTimeout(() => setScanning(false), 380);
    }
  };

  const activeGuestObj = DEMO_GUESTS.find((g) => g.id === selectedGuest) ?? null;
  const matchedFrames = selectedGuest
    ? DEMO_FRAMES.filter((f) => f.guests.includes(selectedGuest))
    : DEMO_FRAMES;

  const goingNames =
    demoRsvp === 'ACCEPTED' ? ['Rohan', 'Ananya', 'Kabir', 'You'] : ['Rohan', 'Ananya', 'Kabir'];

  return (
    <div className="text-neutral-900">
      {/* Main Interactive Hero */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-10 pb-14 sm:pt-16 sm:pb-18">
        <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          {/* Left Narrative + Primary Actions */}
          <div className="lg:col-span-6 space-y-6 pt-1">
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-stone-100 border border-neutral-200/80 text-xs font-medium text-neutral-700">
              <Sparkles className="w-3.5 h-3.5 text-accent" />
              Groups · Party Invites · Selfie Photo Finder
            </span>

            <h1 className="text-4xl sm:text-5xl font-display font-bold text-neutral-950 leading-[1.06] tracking-tight">
              One place for your group chat, party invites, and the photos you&apos;re in.
            </h1>

            <p className="text-base text-neutral-600 max-w-lg leading-relaxed">
              Form private friend groups to plan occasions, RSVP right inside chat, and share albums
              together — or enter any event code to find your photos with a quick selfie.
            </p>

            <div className="flex flex-wrap items-center gap-3">
              {user ? (
                <>
                  <Link to="/dashboard" className="btn-primary py-2.5 px-5">
                    Open dashboard
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                  <Link to="/occasions/new" className="btn-secondary py-2.5 px-5">
                    Plan an occasion
                  </Link>
                </>
              ) : (
                <>
                  <Link to="/register" className="btn-primary py-2.5 px-5">
                    Get started free
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                  <Link to="/login" className="btn-secondary py-2.5 px-5">
                    Sign in
                  </Link>
                </>
              )}
            </div>

            {/* Quick Code or Invite Link Opener */}
            <form
              onSubmit={handleOpenGallery}
              className="border-t border-neutral-200/80 pt-5 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="guest-code-input" className="text-xs font-medium text-neutral-700">
                  Have an event code or group invite link?
                </label>
                <span className="text-[11px] font-mono text-neutral-400">No setup needed</span>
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

          {/* Right Interactive Live Product Showcase */}
          <div className="lg:col-span-6">
            <div className="surface-card p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 pb-3.5">
                <div>
                  <p className="text-xs font-mono uppercase tracking-wider text-neutral-400">
                    Interactive Preview
                  </p>
                  <p className="text-sm font-display font-semibold text-neutral-900">
                    See how SnapShare works
                  </p>
                </div>

                <div
                  role="tablist"
                  aria-label="Preview mode"
                  className="inline-flex rounded-xl border border-neutral-200 bg-stone-50 p-1 text-xs"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={previewMode === 'group'}
                    onClick={() => setPreviewMode('group')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all duration-150 ${
                      previewMode === 'group'
                        ? 'bg-neutral-900 text-white font-medium shadow-xs'
                        : 'text-neutral-600 hover:text-neutral-900'
                    }`}
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Group &amp; Invite
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={previewMode === 'selfie'}
                    onClick={() => setPreviewMode('selfie')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all duration-150 ${
                      previewMode === 'selfie'
                        ? 'bg-neutral-900 text-white font-medium shadow-xs'
                        : 'text-neutral-600 hover:text-neutral-900'
                    }`}
                  >
                    <ScanFace className="w-3.5 h-3.5" />
                    Selfie Finder
                  </button>
                </div>
              </div>

              {previewMode === 'group' ? (
                <div className="space-y-3.5">
                  {/* Group Header Bar */}
                  <div className="flex items-center justify-between rounded-xl bg-stone-50 border border-neutral-200/70 px-3.5 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-600 shrink-0" />
                      <div>
                        <p className="text-xs font-semibold text-neutral-900">Goa Reunion Crew</p>
                        <p className="text-[11px] text-neutral-500">
                          Private group · 1 shared chat for everything
                        </p>
                      </div>
                    </div>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white border border-neutral-200 text-neutral-600">
                      6 members
                    </span>
                  </div>

                  {/* Sample Member Message */}
                  <div className="flex items-start gap-2.5">
                    <span className="w-7 h-7 rounded-full bg-amber-100 text-amber-900 text-[11px] font-semibold flex items-center justify-center shrink-0">
                      AV
                    </span>
                    <div className="rounded-2xl rounded-tl-sm bg-stone-100 border border-neutral-200/60 px-3.5 py-2 text-xs text-neutral-800">
                      Dropping our sunset dinner plan below — tap Going so we book the cliff table!
                    </div>
                  </div>

                  {/* Interactive Auto-Posted Occasion Invite Card */}
                  <div
                    className="rounded-2xl border border-neutral-200 bg-gradient-to-br from-amber-50/50 via-white to-stone-50 p-4 space-y-3"
                    style={{ borderTop: '3px solid #C85A32' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#C85A32]/10 text-[#C85A32] border border-[#C85A32]/20 text-[11px] font-medium">
                        <PartyPopper className="w-3 h-3" />
                        Party Invite
                      </span>
                      <span className="text-[11px] font-mono text-neutral-400">Auto-posted in chat</span>
                    </div>

                    <div>
                      <h2 className="text-base font-display font-semibold text-neutral-900">
                        Beach Sunset Party
                      </h2>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-neutral-600 mt-1">
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-neutral-400" />
                          Sat, 6:30 PM
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-neutral-400" />
                          Vagator Cliffhouse
                        </span>
                      </div>
                    </div>

                    {/* Interactive Demo RSVP Toggle */}
                    <div className="rounded-xl border border-neutral-200/80 bg-stone-50/70 p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs">
                          <span
                            className={`px-2 py-0.5 rounded-full border text-[11px] font-medium ${
                              demoRsvp === 'ACCEPTED'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-stone-100 text-neutral-600 border-neutral-200'
                            }`}
                          >
                            {demoRsvp === 'ACCEPTED' ? 'Going' : 'Declined'}
                          </span>
                          <span className="text-neutral-600 font-medium tabular-nums">
                            {goingNames.length} attending: {goingNames.join(', ')}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDemoRsvp('ACCEPTED')}
                            className={`text-[11px] px-2.5 py-1 rounded-lg border transition-colors ${
                              demoRsvp === 'ACCEPTED'
                                ? 'bg-neutral-900 text-white border-neutral-900 font-medium'
                                : 'bg-white text-neutral-700 border-neutral-200 hover:border-neutral-300'
                            }`}
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            onClick={() => setDemoRsvp('DECLINED')}
                            className={`text-[11px] px-2.5 py-1 rounded-lg border transition-colors ${
                              demoRsvp === 'DECLINED'
                                ? 'bg-neutral-900 text-white border-neutral-900 font-medium'
                                : 'bg-white text-neutral-700 border-neutral-200 hover:border-neutral-300'
                            }`}
                          >
                            Decline
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-0.5 text-xs">
                      <button
                        type="button"
                        onClick={() => setDemoHearted((h) => !h)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border transition-colors ${
                          demoHearted
                            ? 'bg-rose-50 border-rose-200 text-rose-700 font-medium'
                            : 'bg-white border-neutral-200 text-neutral-600'
                        }`}
                      >
                        <Heart className={`w-3.5 h-3.5 ${demoHearted ? 'fill-current' : ''}`} />
                        {demoHearted ? 9 : 8} likes
                      </button>

                      <button
                        type="button"
                        onClick={() => setPreviewMode('selfie')}
                        className="inline-flex items-center gap-1.5 font-medium text-neutral-700 hover:text-neutral-950 transition-colors"
                      >
                        <ScanFace className="w-3.5 h-3.5 text-accent" />
                        Try Selfie Finder
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-neutral-500">
                      Tap a person below to filter the event gallery by selfie match.
                    </p>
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
                          className={`group relative rounded-xl p-2.5 text-left border transition-all duration-150 ${
                            active
                              ? 'bg-white border-neutral-900 ring-2 ring-neutral-900/10'
                              : 'bg-stone-50/70 border-neutral-200/80 hover:bg-white hover:border-neutral-300'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <div
                              className="relative w-9 h-9 rounded-full flex items-center justify-center shrink-0 overflow-hidden border border-black/10"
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
                          <div className={`w-full h-full bg-gradient-to-br ${frame.backdrop} relative`}>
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
                        Private
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Download className="w-3 h-3" />
                        Originals &amp; ZIP
                      </span>
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Visual Glance Feature Strip — concise, scannable, zero jargon */}
      <section className="border-t border-neutral-200/80 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-11 grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {[
            {
              icon: Users,
              title: 'Private Group Chat',
              desc: 'One shared conversation for your crew, plans, and albums.',
            },
            {
              icon: PartyPopper,
              title: 'RSVP Party Cards',
              desc: 'New occasions post an invite in chat so guests reply in one tap.',
            },
            {
              icon: ScanFace,
              title: 'Selfie Photo Match',
              desc: 'Snap a quick selfie to grab only the photos you appear in.',
            },
            {
              icon: MapPin,
              title: 'Venue Maps & Likes',
              desc: 'Pin locations, react with emojis, and keep alerts muted anytime.',
            },
          ].map(({ icon: Icon, title, desc }) => (
            <div
              key={title}
              className="rounded-xl border border-neutral-200/70 bg-stone-50/50 p-4 space-y-2"
            >
              <div className="w-8 h-8 rounded-lg bg-white border border-neutral-200/80 flex items-center justify-center text-accent">
                <Icon className="w-4 h-4" />
              </div>
              <h2 className="text-sm font-display font-semibold text-neutral-900">{title}</h2>
              <p className="text-xs text-neutral-500 leading-relaxed">{desc}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
