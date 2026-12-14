import {
  ArrowRight,
  Calendar,
  Check,
  ChevronDown,
  Download,
  Heart,
  Image as ImageIcon,
  Lock,
  MapPin,
  MessageCircle,
  PartyPopper,
  QrCode,
  ScanFace,
  ShieldCheck,
  Sparkles,
  Tv,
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

const FAQ_ITEMS = [
  {
    q: 'Do wedding or party guests need an app download to find their photos?',
    a: 'No app download is required. Guests scan the event QR code or enter the 8-character gallery code in any phone browser, take one quick selfie, and immediately view every photo they appear in.',
  },
  {
    q: 'How do Private Groups and Unified Group Chat work?',
    a: 'Create a private group for friends, family, or college crews. Everyone shares one unified chat for everything — whenever any member creates a new occasion, SnapShare drops an interactive Party Invite card right into chat where friends can Accept or Decline with a note.',
  },
  {
    q: 'Can outsiders access photos inside a private group?',
    a: 'Never. Group-restricted occasions require approved membership inside that group. Outsiders cannot open photos, view albums, or scan faces without host approval.',
  },
  {
    q: 'Are original-quality photos preserved, and can galleries auto-expire?',
    a: 'Yes. Hosts upload full-resolution JPEG, PNG, WebP, HEIC, or AVIF images, choose an expiry duration (from days to unlimited), and let guests download originals or ZIP packs.',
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
  const [previewMode, setPreviewMode] = useState<'group' | 'selfie' | 'delivery'>('group');
  const [demoRsvp, setDemoRsvp] = useState<'ACCEPTED' | 'DECLINED'>('ACCEPTED');
  const [demoHearted, setDemoHearted] = useState(true);
  const [selectedGuest, setSelectedGuest] = useState<'riya' | 'kabir' | 'ananya' | null>('riya');
  const [scanning, setScanning] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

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
      {/* Grand Editorial Hero */}
      <section className="relative overflow-hidden bg-[radial-gradient(ellipse_at_top,_rgba(194,65,12,0.09),_transparent_58%)]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-12 pb-12 sm:pt-16 sm:pb-14">
          <div className="text-center max-w-3xl mx-auto space-y-6">
            <span className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-white border border-neutral-200/90 shadow-xs text-xs font-medium text-neutral-700">
              <Sparkles className="w-3.5 h-3.5 text-accent" />
              Private Groups · Party Invites · AI Face Search
            </span>

            <h1 className="text-4xl sm:text-6xl font-display font-bold text-neutral-950 leading-[1.03] tracking-tight">
              Every Moment Shared.{' '}
              <span className="text-accent block sm:inline">Every Face Found.</span>
            </h1>

            <p className="text-base sm:text-lg text-neutral-600 max-w-2xl mx-auto leading-relaxed">
              One private home for group chats, party RSVPs, venue maps, and instant AI selfie photo
              discovery — built for friend crews and event photographers.
            </p>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              {user ? (
                <>
                  <Link to="/dashboard" className="btn-primary py-3 px-6 text-sm shadow-sm">
                    Open studio dashboard
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                  <Link to="/occasions/new" className="btn-secondary py-3 px-6 text-sm">
                    Plan an occasion
                  </Link>
                </>
              ) : (
                <>
                  <Link to="/register" className="btn-primary py-3 px-6 text-sm shadow-sm">
                    Get started free
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                  <Link to="/login" className="btn-secondary py-3 px-6 text-sm">
                    Sign in
                  </Link>
                </>
              )}
            </div>

            {/* Sleek Spotlight Code / Invite Bar */}
            <form
              onSubmit={handleOpenGallery}
              className="max-w-lg mx-auto pt-2"
              aria-label="Open gallery or invite"
            >
              <div className="flex flex-col sm:flex-row gap-2 p-1.5 rounded-2xl bg-white border border-neutral-200/90 shadow-sm">
                <div className="relative flex-1 flex items-center">
                  <QrCode className="w-4 h-4 text-neutral-400 absolute left-3.5 pointer-events-none" />
                  <input
                    id="guest-code-input"
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="e.g. A7K9M2P4"
                    aria-label="Event code or invite link"
                    className="w-full pl-10 pr-3 py-2 text-sm font-mono uppercase tracking-wider bg-transparent text-neutral-900 placeholder:text-neutral-400 focus:outline-none"
                  />
                </div>
                <button type="submit" className="btn-accent py-2.5 px-5 rounded-xl whitespace-nowrap">
                  Open gallery
                </button>
              </div>
              <p className="text-[11px] font-mono text-neutral-400 mt-2">
                Enter an 8-character gallery code or paste any group invite link · No setup needed
              </p>
            </form>
          </div>

          {/* Grand Centerpiece Interactive Product Stage */}
          <div className="max-w-5xl mx-auto mt-10 sm:mt-12">
            <div className="rounded-2xl border border-neutral-200/90 bg-white shadow-[0_20px_50px_-15px_rgba(23,23,23,0.12)] overflow-hidden">
              {/* Showcase Window Chrome + Interactive Mode Switcher */}
              <div className="px-4 sm:px-6 py-3.5 bg-stone-50/90 border-b border-neutral-200/80 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-1.5" aria-hidden="true">
                    <span className="w-2.5 h-2.5 rounded-full bg-neutral-300" />
                    <span className="w-2.5 h-2.5 rounded-full bg-neutral-300" />
                    <span className="w-2.5 h-2.5 rounded-full bg-neutral-300" />
                  </div>
                  <span className="text-[11px] font-mono text-neutral-500 bg-white border border-neutral-200/80 px-2.5 py-0.5 rounded-md">
                    snapshare.app · Live Interactive Demo
                  </span>
                </div>

                <div
                  role="tablist"
                  aria-label="Interactive showcase mode"
                  className="inline-flex flex-wrap rounded-xl border border-neutral-200 bg-white p-1 text-xs"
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
                  <button
                    type="button"
                    role="tab"
                    aria-selected={previewMode === 'delivery'}
                    onClick={() => setPreviewMode('delivery')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all duration-150 ${
                      previewMode === 'delivery'
                        ? 'bg-neutral-900 text-white font-medium shadow-xs'
                        : 'text-neutral-600 hover:text-neutral-900'
                    }`}
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    Event Delivery
                  </button>
                </div>
              </div>

              {/* Showcase Stage Body */}
              <div className="p-5 sm:p-7 bg-white">
                {previewMode === 'group' && (
                  <div className="grid md:grid-cols-12 gap-6 items-start">
                    {/* Sidebar Preview */}
                    <div className="md:col-span-4 space-y-2.5">
                      <p className="section-kicker px-1">Your Private Groups</p>
                      <div className="rounded-xl border border-neutral-900 bg-stone-50/70 p-3.5 space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-neutral-900">
                            Goa Reunion Crew
                          </span>
                          <span className="w-2 h-2 rounded-full bg-accent" />
                        </div>
                        <p className="text-[11px] text-neutral-500">6 members · 1 shared chat</p>
                      </div>
                      <div className="rounded-xl border border-neutral-200/80 bg-white p-3.5 space-y-1 opacity-75">
                        <span className="text-xs font-medium text-neutral-800">
                          Kapoor Family Events
                        </span>
                        <p className="text-[11px] text-neutral-500">14 members · 3 occasions</p>
                      </div>
                      <div className="rounded-xl border border-neutral-200/80 bg-white p-3.5 space-y-1 opacity-75">
                        <span className="text-xs font-medium text-neutral-800">
                          Campus Fest 2026
                        </span>
                        <p className="text-[11px] text-neutral-500">28 members · 2 occasions</p>
                      </div>
                    </div>

                    {/* Unified Chat + Live Party Invite Card */}
                    <div className="md:col-span-8 space-y-3.5">
                      <div className="flex items-center justify-between border-b border-neutral-100 pb-2.5">
                        <div>
                          <p className="text-sm font-display font-semibold text-neutral-900">
                            Goa Reunion Crew — Unified Chat
                          </p>
                          <p className="text-[11px] text-neutral-500">
                            New occasions automatically post RSVP cards right here
                          </p>
                        </div>
                        <span className="badge-mono">
                          <Lock className="w-3 h-3 text-emerald-600" />
                          Members Only
                        </span>
                      </div>

                      <div className="flex items-start gap-2.5">
                        <span className="w-7 h-7 rounded-full bg-amber-100 text-amber-900 text-[11px] font-semibold flex items-center justify-center shrink-0">
                          AV
                        </span>
                        <div className="rounded-2xl rounded-tl-sm bg-stone-100 border border-neutral-200/60 px-3.5 py-2 text-xs text-neutral-800">
                          Just created our Saturday plan below — tap Accept so we lock the table!
                        </div>
                      </div>

                      <div
                        className="rounded-2xl border border-neutral-200 bg-gradient-to-br from-amber-50/50 via-white to-stone-50 p-4 sm:p-5 space-y-3"
                        style={{ borderTop: '3px solid #c2410c' }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-accent/10 text-accent border border-accent/20 text-[11px] font-medium">
                            <PartyPopper className="w-3 h-3" />
                            Party Invite
                          </span>
                          <span className="text-[11px] font-mono text-neutral-400">
                            Auto-posted in chat
                          </span>
                        </div>

                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <h2 className="text-base font-display font-semibold text-neutral-900">
                              Beach Sunset Party
                            </h2>
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-600 mt-1">
                              <span className="inline-flex items-center gap-1.5">
                                <Calendar className="w-3.5 h-3.5 text-neutral-400" />
                                Sat, 6:30 PM
                              </span>
                              <span className="inline-flex items-center gap-1.5">
                                <MapPin className="w-3.5 h-3.5 text-neutral-400" />
                                Vagator Cliffhouse · Google Maps pinned
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="rounded-xl border border-neutral-200/80 bg-stone-50/80 p-3 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs">
                            <span
                              className={`px-2 py-0.5 rounded-full border text-[11px] font-medium ${
                                demoRsvp === 'ACCEPTED'
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : 'bg-stone-100 text-neutral-600 border-neutral-200'
                              }`}
                            >
                              {demoRsvp === 'ACCEPTED' ? 'Going' : 'Declined'}
                            </span>
                            <span className="text-neutral-700 font-medium tabular-nums">
                              {goingNames.length} attending: {goingNames.join(', ')}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setDemoRsvp('ACCEPTED')}
                              className={`text-xs px-3 py-1 rounded-lg border transition-colors ${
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
                              className={`text-xs px-3 py-1 rounded-lg border transition-colors ${
                                demoRsvp === 'DECLINED'
                                  ? 'bg-neutral-900 text-white border-neutral-900 font-medium'
                                  : 'bg-white text-neutral-700 border-neutral-200 hover:border-neutral-300'
                              }`}
                            >
                              Decline
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-0.5 text-xs">
                          <button
                            type="button"
                            onClick={() => setDemoHearted((h) => !h)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border transition-colors ${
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
                            className="inline-flex items-center gap-1.5 font-medium text-neutral-800 hover:text-accent transition-colors"
                          >
                            <ScanFace className="w-3.5 h-3.5 text-accent" />
                            Next: Try Selfie Finder
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {previewMode === 'selfie' && (
                  <div className="space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-display font-semibold text-neutral-900">
                          Tap any guest selfie to pull out only their photos
                        </p>
                        <p className="text-xs text-neutral-500 mt-0.5">
                          Instant privacy-first matching — guests never scroll through hundreds of
                          strangers&apos; photos.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handlePickDemoGuest(null)}
                        className={`text-xs px-3 py-1.5 rounded-lg border transition-colors ${
                          selectedGuest === null
                            ? 'bg-neutral-900 text-white border-neutral-900 font-medium'
                            : 'bg-stone-50 text-neutral-700 border-neutral-200 hover:border-neutral-300'
                        }`}
                      >
                        Show all (6)
                      </button>
                    </div>

                    <div className="grid sm:grid-cols-3 gap-3">
                      {DEMO_GUESTS.map((guest) => {
                        const active = selectedGuest === guest.id;
                        return (
                          <button
                            key={guest.id}
                            type="button"
                            onClick={() => handlePickDemoGuest(guest.id)}
                            className={`group relative rounded-xl p-3 text-left border transition-all duration-150 ${
                              active
                                ? 'bg-white border-neutral-900 ring-2 ring-neutral-900/10 shadow-xs'
                                : 'bg-stone-50/70 border-neutral-200/80 hover:bg-white hover:border-neutral-300'
                            }`}
                          >
                            <div className="flex items-center gap-3">
                              <div
                                className="relative w-11 h-11 rounded-full flex items-center justify-center shrink-0 overflow-hidden border border-black/10"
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
                                className="absolute top-2.5 right-2.5 w-4 h-4 rounded-full bg-neutral-900 text-white flex items-center justify-center"
                                aria-hidden="true"
                              >
                                <Check className="w-2.5 h-2.5" />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
                      {DEMO_FRAMES.map((frame) => {
                        const isMatch =
                          selectedGuest === null || frame.guests.includes(selectedGuest);
                        const pct = selectedGuest
                          ? frame.confidenceByGuest[selectedGuest]
                          : undefined;

                        return (
                          <div
                            key={frame.id}
                            className={`relative aspect-[4/3] rounded-xl overflow-hidden border transition-all duration-300 ${
                              isMatch
                                ? 'opacity-100 scale-100 border-neutral-200'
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

                    <div className="bg-stone-50 border border-neutral-200/80 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-neutral-800 font-medium tabular-nums">
                        {activeGuestObj
                          ? `Unlocked ${matchedFrames.length} photos for ${activeGuestObj.name}`
                          : `Showing all ${DEMO_FRAMES.length} sample event photos`}
                      </span>
                      <span className="inline-flex items-center gap-4 text-[11px] font-mono text-neutral-500">
                        <span className="inline-flex items-center gap-1">
                          <Lock className="w-3 h-3" />
                          Zero app downloads
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Download className="w-3 h-3" />
                          Original ZIP delivery
                        </span>
                      </span>
                    </div>
                  </div>
                )}

                {previewMode === 'delivery' && (
                  <div className="grid md:grid-cols-12 gap-5 items-stretch">
                    <div className="md:col-span-7 rounded-xl border border-neutral-200 bg-stone-50/70 p-5 space-y-4">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="section-kicker">Custom Branded Gallery</p>
                          <h3 className="text-lg font-display font-semibold text-neutral-900 mt-0.5">
                            Riya &amp; Kabir Reception
                          </h3>
                        </div>
                        <span className="px-2.5 py-1 rounded-full bg-white border border-neutral-200 text-[11px] font-mono text-neutral-700">
                          480 high-res photos
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {['All Guests (480)', 'Riya · Bride (84)', 'Kabir · Groom (79)', 'Family Group (112)'].map(
                          (pill, idx) => (
                            <span
                              key={pill}
                              className={`px-3 py-1 rounded-full text-xs border ${
                                idx === 0
                                  ? 'bg-neutral-900 text-white border-neutral-900 font-medium'
                                  : 'bg-white text-neutral-700 border-neutral-200'
                              }`}
                            >
                              {pill}
                            </span>
                          )
                        )}
                      </div>

                      <div className="grid grid-cols-3 gap-2.5 pt-1">
                        {DEMO_FRAMES.slice(0, 3).map((f) => (
                          <div
                            key={f.id}
                            className={`aspect-[4/3] rounded-lg bg-gradient-to-br ${f.backdrop} border border-neutral-200/80 p-2 flex items-end justify-between`}
                          >
                            <span className="text-[10px] font-medium text-neutral-700 bg-white/85 px-1.5 py-0.5 rounded">
                              {f.label}
                            </span>
                            <span className="text-[10px] text-rose-600 bg-white/90 px-1.5 py-0.5 rounded inline-flex items-center gap-0.5">
                              <Heart className="w-2.5 h-2.5 fill-current" /> 14
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="md:col-span-5 flex flex-col justify-between gap-3">
                      <div className="rounded-xl border border-neutral-200 p-4 space-y-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-neutral-900">
                          <MapPin className="w-4 h-4 text-accent" />
                          Pinned Venue Directions
                        </div>
                        <p className="text-xs text-neutral-500">
                          Guests tap once from the gallery or invite card to open Google Maps to your
                          banquet hall or party villa.
                        </p>
                      </div>

                      <div className="rounded-xl border border-neutral-200 p-4 space-y-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-neutral-900">
                          <Tv className="w-4 h-4 text-accent" />
                          Live Venue Slideshow &amp; ZIP Packs
                        </div>
                        <p className="text-xs text-neutral-500">
                          Run real-time venue screen slideshows, expire links automatically, and deliver
                          selected originals via WhatsApp or Email.
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* High-Contrast Dark Editorial Workflow Strip */}
      <section className="bg-neutral-950 text-white py-14 sm:py-18">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-10">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/10 pb-6">
            <div>
              <p className="text-[11px] font-mono uppercase tracking-[0.16em] text-amber-400">
                Simple Workflow
              </p>
              <h2 className="text-2xl sm:text-4xl font-display font-bold tracking-tight mt-1">
                From party invite to full-res delivery in three steps.
              </h2>
            </div>
            <Link
              to={user ? '/dashboard' : '/register'}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-300 hover:text-amber-200 shrink-0"
            >
              Start in 30 seconds
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="grid md:grid-cols-3 gap-6">
            {[
              {
                step: '01',
                title: 'Start a Group or Event',
                desc: 'Form a private group with one shared chat, or spin up a branded QR event gallery with a pinned venue map.',
              },
              {
                step: '02',
                title: 'Invite & Upload Together',
                desc: 'Every new occasion drops an interactive RSVP invite into chat. Upload JPEG, PNG, WebP, HEIC, or AVIF straight from phone or camera.',
              },
              {
                step: '03',
                title: 'Selfie Match & React',
                desc: 'Friends RSVP, react with emojis, scan a selfie to pull out only their photos, and download originals or ZIP packs.',
              },
            ].map((item) => (
              <div
                key={item.step}
                className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 space-y-3"
              >
                <span className="inline-block text-xs font-mono text-amber-400 px-2.5 py-1 rounded-md bg-white/5 border border-white/10">
                  Step {item.step}
                </span>
                <h3 className="text-lg font-display font-semibold text-white">{item.title}</h3>
                <p className="text-sm text-neutral-400 leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Two Audiences Showcase */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-16">
        <div className="grid md:grid-cols-2 gap-6">
          <div className="surface-card p-6 sm:p-8 space-y-5">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200 text-accent flex items-center justify-center">
                <Users className="w-4 h-4" />
              </div>
              <div>
                <p className="section-kicker">For Friends &amp; Family</p>
                <h2 className="text-xl font-display font-bold text-neutral-900">
                  Private Groups &amp; Party Planning
                </h2>
              </div>
            </div>
            <ul className="space-y-2.5 text-sm text-neutral-600">
              {[
                'One unified group chat for plans, photos, and updates',
                'Interactive party invite cards with Accept / Decline + note',
                'Live attending guest roster & pinned venue Google Maps links',
                'Mute notifications anytime with emoji likes & host alerts',
              ].map((line) => (
                <li key={line} className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="surface-card p-6 sm:p-8 space-y-5">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-stone-100 border border-neutral-200 text-neutral-900 flex items-center justify-center">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div>
                <p className="section-kicker">For Photographers &amp; Hosts</p>
                <h2 className="text-xl font-display font-bold text-neutral-900">
                  Studio-Grade Event Delivery
                </h2>
              </div>
            </div>
            <ul className="space-y-2.5 text-sm text-neutral-600">
              {[
                'Instant AI face matching from a single guest selfie — no app install',
                'Smart People Albums, Live Venue Slideshow & custom brand colors/logos',
                'Direct cloud uploads for full-resolution photos & ZIP packs',
                'Automatic gallery expiry timer, analytics & studio team collaborators',
              ].map((line) => (
                <li key={line} className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Interactive Compact FAQ */}
      <section className="border-t border-neutral-200/80 bg-white py-12 sm:py-16">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 space-y-6">
          <div className="text-center space-y-1.5">
            <p className="section-kicker">Quick Answers</p>
            <h2 className="text-2xl sm:text-3xl font-display font-bold text-neutral-900">
              Frequently Asked Questions
            </h2>
          </div>

          <div className="divide-y divide-neutral-200/80 border border-neutral-200/90 rounded-2xl overflow-hidden bg-white">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 hover:bg-stone-50/70 transition-colors"
                  >
                    <span className="text-sm font-medium text-neutral-900">{item.q}</span>
                    <ChevronDown
                      className={`w-4 h-4 text-neutral-400 shrink-0 transition-transform duration-150 ${
                        isOpen ? 'rotate-180 text-neutral-900' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-4 text-xs sm:text-sm text-neutral-600 leading-relaxed">
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Grand Closing CTA & Clean Footer */}
      <section className="bg-stone-100/80 border-t border-neutral-200/80 py-12">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-6">
          <div className="space-y-1 text-center sm:text-left">
            <h2 className="text-2xl font-display font-bold text-neutral-950">
              Ready for your next gathering or event shoot?
            </h2>
            <p className="text-sm text-neutral-600">
              Create your group or gallery in seconds — free on Web, iOS, and Android.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <Link to={user ? '/dashboard' : '/register'} className="btn-primary py-2.5 px-5">
              {user ? 'Go to Dashboard' : 'Create Free Workspace'}
              <ArrowRight className="w-4 h-4" />
            </Link>
            {!user && (
              <Link to="/login" className="btn-secondary py-2.5 px-5">
                Sign in
              </Link>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
