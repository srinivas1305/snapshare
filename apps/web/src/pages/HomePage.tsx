import { ArrowRight, QrCode, ScanFace, ShieldCheck, Sparkles, Upload } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';

export default function HomePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [code, setCode] = useState('');

  const handleOpenGallery = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = code.trim().toUpperCase();
    if (!cleaned) return;
    navigate(`/gallery/${cleaned}`);
  };

  return (
    <div className="text-neutral-900">
      {/* Asymmetric Editorial Hero */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-12 pb-16 sm:pt-20 sm:pb-24">
        <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-neutral-200 bg-white px-3 py-1 text-[11px] font-mono uppercase tracking-[0.12em] text-neutral-600">
              <span className="w-1.5 h-1.5 rounded-full bg-accent" aria-hidden="true" />
              SnapShare · Studio & Event Delivery
            </div>

            <h1 className="text-4xl sm:text-5xl font-display font-bold text-neutral-950 leading-[1.06]">
              One QR code for guests to find every photo they are in.
            </h1>

            <p className="text-base text-neutral-600 max-w-prose leading-relaxed">
              Upload full-resolution event galleries in bulk, index guests automatically with
              server-side InsightFace AI, and deliver private face-matched packs directly or via
              Email and WhatsApp.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              {user ? (
                <Link to="/dashboard" className="btn-primary py-2.5 px-5">
                  Open studio dashboard
                  <ArrowRight className="w-4 h-4" />
                </Link>
              ) : (
                <>
                  <Link to="/register" className="btn-accent py-2.5 px-5">
                    Start free studio workspace
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                  <Link to="/login" className="btn-secondary py-2.5 px-5">
                    Photographer sign in
                  </Link>
                </>
              )}
            </div>

            <div className="pt-6 border-t border-neutral-200/80 grid grid-cols-3 gap-4 sm:gap-8 text-xs">
              <div>
                <p className="font-mono text-neutral-900 font-semibold tabular-nums">512-d ArcFace</p>
                <p className="text-neutral-500 mt-0.5">Server pgvector HNSW search</p>
              </div>
              <div>
                <p className="font-mono text-neutral-900 font-semibold">Uncompressed</p>
                <p className="text-neutral-500 mt-0.5">Originals, HEIC & ZIP exports</p>
              </div>
              <div>
                <p className="font-mono text-neutral-900 font-semibold">HMAC-Scoped</p>
                <p className="text-neutral-500 mt-0.5">Zero public catalog exposure</p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 space-y-4">
            <form onSubmit={handleOpenGallery} className="surface-card p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="section-kicker">Guest Access</span>
                  <h2 className="text-lg font-display font-semibold text-neutral-900 mt-1">
                    Enter your gallery access code
                  </h2>
                </div>
                <span className="w-9 h-9 rounded-lg bg-stone-100 border border-neutral-200/80 flex items-center justify-center text-neutral-700 shrink-0">
                  <QrCode className="w-4 h-4" />
                </span>
              </div>

              <p className="text-xs text-neutral-500 leading-relaxed">
                Scan the venue QR code or enter the 8-character code shared by your photographer to
                unlock your matched photos.
              </p>

              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                <input
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="e.g. A7K9M2P4"
                  className="input-field font-mono uppercase tracking-wider flex-1"
                />
                <button type="submit" className="btn-accent whitespace-nowrap">
                  Open gallery
                </button>
              </div>
            </form>

            {/* Specimen Ledger */}
            <div className="surface-well p-4 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono uppercase tracking-wider text-[10px] text-neutral-500">
                  Live Workspace Preview
                </span>
                <span className="badge-mono">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                  SSE LIVE
                </span>
              </div>
              <div className="bg-white border border-neutral-200/90 rounded-lg divide-y divide-neutral-100 text-xs">
                <div className="px-3.5 py-2.5 flex items-center justify-between">
                  <span className="text-neutral-600 inline-flex items-center gap-2">
                    <Upload className="w-3.5 h-3.5 text-neutral-400" />
                    Background AI indexing
                  </span>
                  <span className="font-mono text-neutral-900 tabular-nums">124 / 124 done</span>
                </div>
                <div className="px-3.5 py-2.5 flex items-center justify-between">
                  <span className="text-neutral-600 inline-flex items-center gap-2">
                    <ScanFace className="w-3.5 h-3.5 text-neutral-400" />
                    Selfie face matching
                  </span>
                  <span className="font-mono text-neutral-900 tabular-nums">18 photos matched</span>
                </div>
                <div className="px-3.5 py-2.5 flex items-center justify-between">
                  <span className="text-neutral-600 inline-flex items-center gap-2">
                    <ShieldCheck className="w-3.5 h-3.5 text-neutral-400" />
                    Delivery channels
                  </span>
                  <span className="font-mono text-neutral-600">ZIP · Email · WhatsApp</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Workflow Section */}
      <section className="border-t border-neutral-200/90 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16">
          <div className="flex flex-wrap items-end justify-between gap-4 mb-10">
            <div>
              <p className="section-kicker">End-to-End Studio Pipeline</p>
              <h2 className="text-2xl font-display font-bold text-neutral-900 mt-1">
                Built for high-volume event shoots
              </h2>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs text-neutral-500 font-mono">
              <Sparkles className="w-3.5 h-3.5 text-accent" />
              Zero browser weight downloads for guests
            </span>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-8">
            {[
              {
                step: '01',
                title: 'Configure occasion',
                desc: 'Set event date, studio name, logo mark, and accent color. Invite second shooters to collaborate in one catalog.',
              },
              {
                step: '02',
                title: 'Upload & AI index',
                desc: 'Drop JPEG, PNG, WebP, HEIC, or AVIF batches up to 50 MB each while server workers stream live indexing progress.',
              },
              {
                step: '03',
                title: 'Cluster & project',
                desc: 'Group guests automatically into Smart Albums and run live venue slideshows with an optional QR join overlay.',
              },
              {
                step: '04',
                title: 'Guests match & export',
                desc: 'Guests scan, take a quick selfie to unlock only their matched photos, and download originals or share via WhatsApp.',
              },
            ].map((item) => (
              <div key={item.step} className="border-t border-neutral-200 pt-4 space-y-2">
                <span className="text-xs font-mono font-semibold text-accent tabular-nums">
                  {item.step}
                </span>
                <h3 className="text-base font-display font-semibold text-neutral-900 tracking-tight">
                  {item.title}
                </h3>
                <p className="text-sm text-neutral-500 leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
