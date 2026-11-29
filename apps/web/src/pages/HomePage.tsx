import { ArrowRight, QrCode, ScanFace, Sparkles, Upload } from 'lucide-react';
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
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20 space-y-20">
      <section className="grid lg:grid-cols-12 gap-10 items-center">
        <div className="lg:col-span-7 space-y-6">
          <p className="text-xs font-mono uppercase tracking-widest text-neutral-500">
            Private Event Photo Delivery
          </p>
          <h1 className="text-4xl sm:text-5xl font-display font-bold text-neutral-900 leading-[1.08]">
            One QR code for guests to find every photo they are in.
          </h1>
          <p className="text-base text-neutral-600 max-w-prose leading-relaxed">
            Upload full-resolution event galleries in bulk, auto-cluster guests into Smart Albums,
            and deliver private face-matched packs in seconds — directly or via Email and WhatsApp.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            {user ? (
              <Link to="/dashboard" className="btn-primary">
                Open studio dashboard
                <ArrowRight className="w-4 h-4" />
              </Link>
            ) : (
              <>
                <Link to="/register" className="btn-primary">
                  Start free studio workspace
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <Link to="/login" className="btn-secondary">
                  Photographer sign in
                </Link>
              </>
            )}
          </div>
        </div>

        <div className="lg:col-span-5">
          <form
            onSubmit={handleOpenGallery}
            className="border border-neutral-200 rounded-xl p-6 bg-neutral-50/70 space-y-4"
          >
            <div>
              <span className="label">Attending an event?</span>
              <h2 className="text-lg font-display font-semibold text-neutral-900">
                Enter your gallery access code
              </h2>
              <p className="text-xs text-neutral-500 mt-1">
                Scan the event QR code or paste the 8-character code shared by your photographer.
              </p>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="e.g. A7K9M2P4"
                className="input-field font-mono uppercase tracking-wider"
              />
              <button type="submit" className="btn-accent whitespace-nowrap">
                Open gallery
              </button>
            </div>
          </form>
        </div>
      </section>

      <section className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 border-t border-neutral-200 pt-12">
        {[
          {
            icon: Upload,
            title: 'Direct Bulk Uploads',
            desc: 'All photos upload immediately via presigned R2 or multipart streams with background face indexing.',
          },
          {
            icon: ScanFace,
            title: 'Matched-Only Privacy',
            desc: 'Public galleries never expose unrelated guests. Every preview and download is HMAC-scoped.',
          },
          {
            icon: Sparkles,
            title: 'Smart Albums & Slideshow',
            desc: 'Auto-cluster people, portraits, groups, and venue details with a live projector mode.',
          },
          {
            icon: QrCode,
            title: 'Email & WhatsApp Packs',
            desc: 'Deliver permanent personal photo bundles with uncompressed single or ZIP exports.',
          },
        ].map(({ icon: Icon, title, desc }) => (
          <div key={title} className="border border-neutral-200 rounded-lg p-5 bg-white space-y-2">
            <Icon className="w-5 h-5 text-neutral-800" />
            <h3 className="text-sm font-display font-semibold text-neutral-900">{title}</h3>
            <p className="text-xs text-neutral-500 leading-relaxed">{desc}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
