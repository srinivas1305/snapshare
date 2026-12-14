import type {
  FaceMatchResponse,
  MatchedPhotoItem,
  PhotoReactionSummary,
} from '@snapshare/api-client';
import { SENSITIVITY_OPTIONS, type SensitivityLevel } from '@snapshare/shared';
import {
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  ScanFace,
  Send,
  Share2,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import CameraCapture from '@/components/CameraCapture';
import DeliveryPanel from '@/components/DeliveryPanel';
import {
  FaceReticleBox,
  projectFaceBoxToObjectCover,
} from '@/components/FaceReticleBox';
import PhotoReactionsBar from '@/components/PhotoReactionsBar';
import { api, resolveDisplayMediaUrl, resolveMediaUrl, triggerBlobDownload } from '@/lib/api';

interface FaceScanSectionProps {
  accessCode: string;
  accentColor: string;
  indexedPhotoCount: number;
  badgeLabel?: string;
  title?: string;
  description?: string;
  deliveryUseAuth?: boolean;
  initialPhotoId?: string | null;
  onSharePhoto?: (photoId: string) => void;
}

export default function FaceScanSection({
  accessCode,
  accentColor,
  indexedPhotoCount,
  badgeLabel = 'Private Face-Matched Access',
  title = 'Find your photos with a quick selfie',
  description = "To protect every guest's privacy, only photos containing your matched face are unlocked for viewing and downloading.",
  deliveryUseAuth = false,
  initialPhotoId = null,
  onSharePhoto,
}: FaceScanSectionProps) {
  const deliveryRef = useRef<HTMLDivElement>(null);

  const [sensitivity, setSensitivity] = useState<SensitivityLevel>('balanced');
  const [lastSelfieFile, setLastSelfieFile] = useState<File | null>(null);
  const [scanningFile, setScanningFile] = useState<File | null>(null);
  const [selfiePreviewUrl, setSelfiePreviewUrl] = useState<string | null>(null);
  const [matchResult, setMatchResult] = useState<FaceMatchResponse | null>(null);
  const [matching, setMatching] = useState(false);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [downloading, setDownloading] = useState(false);
  const [lightboxPhoto, setLightboxPhoto] = useState<MatchedPhotoItem | null>(null);
  const [showFaceBoxes, setShowFaceBoxes] = useState(true);
  const [reactionOverrides, setReactionOverrides] = useState<Record<string, PhotoReactionSummary>>(
    {}
  );

  const summaryFor = (photo: MatchedPhotoItem): PhotoReactionSummary | undefined =>
    reactionOverrides[photo.id] ?? photo.reactionSummary;

  const previewSourceFile = scanningFile ?? lastSelfieFile;
  useEffect(() => {
    if (!previewSourceFile || typeof URL.createObjectURL !== 'function') {
      setSelfiePreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(previewSourceFile);
    setSelfiePreviewUrl(url);
    return () => {
      if (typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(url);
      }
    };
  }, [previewSourceFile]);

  const matchedPhotos = matchResult?.matches ?? [];
  useEffect(() => {
    if (!initialPhotoId || !matchResult) return;
    const found = matchResult.matches.find((m) => m.id === initialPhotoId);
    if (found) setLightboxPhoto(found);
  }, [initialPhotoId, matchResult]);

  useEffect(() => {
    if (!lightboxPhoto || matchedPhotos.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxPhoto(null);
        return;
      }
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const idx = matchedPhotos.findIndex((p) => p.id === lightboxPhoto.id);
      if (idx === -1) return;
      const step = e.key === 'ArrowRight' ? 1 : -1;
      const next = matchedPhotos[(idx + step + matchedPhotos.length) % matchedPhotos.length];
      if (next) setLightboxPhoto(next);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxPhoto, matchedPhotos]);

  const runMatch = async (file: File, level: SensitivityLevel) => {
    setScanningFile(file);
    setMatching(true);
    setMatchError(null);
    try {
      const res = await api.faces.matchGuestSelfieImage({
        accessCode,
        file,
        fileName: file.name || 'selfie.jpg',
        sensitivity: level,
        useAuth: deliveryUseAuth,
      });
      setLastSelfieFile(file);
      setMatchResult(res);
      setSelectedIds(new Set(res.matches.map((m) => m.id)));
    } catch (err) {
      setMatchError(err instanceof Error ? err.message : 'Face matching failed');
    } finally {
      setScanningFile(null);
      setMatching(false);
    }
  };

  const handleSensitivityChange = (level: SensitivityLevel) => {
    setSensitivity(level);
    if (lastSelfieFile) {
      void runMatch(lastSelfieFile, level);
    }
  };

  const handleDownload = async (ids: string[]) => {
    if (!matchResult || ids.length === 0) return;
    setDownloading(true);
    try {
      const res = await api.gallery.download(
        accessCode,
        { photoIds: ids, token: matchResult.matchToken },
        deliveryUseAuth
      );
      triggerBlobDownload(res.blob, res.fileName);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <>
      <section className="relative overflow-hidden rounded-2xl border border-neutral-200/80 bg-white/95 shadow-[0_24px_60px_-28px_rgba(24,20,16,0.16)] p-6 sm:p-8 space-y-6">
        <div
          className="pointer-events-none absolute -top-24 -right-24 w-64 h-64 rounded-full blur-3xl opacity-20"
          style={{ backgroundColor: accentColor }}
          aria-hidden="true"
        />
        <div className="relative flex flex-wrap items-start justify-between gap-5 border-b border-neutral-200/70 pb-5">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-neutral-200 bg-stone-50 px-3 py-1 text-[11px] font-mono uppercase tracking-[0.14em] text-neutral-700">
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: accentColor }}
                aria-hidden="true"
              />
              <span>{badgeLabel}</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-display font-bold tracking-tight text-neutral-900">
              {title}
            </h2>
            <p className="text-xs sm:text-sm text-neutral-500 max-w-prose leading-relaxed">
              {description}
            </p>
          </div>

          <div className="space-y-1.5">
            <span className="label mb-1">Match Sensitivity</span>
            <div className="inline-flex rounded-xl border border-neutral-200 bg-stone-50 p-1 text-xs">
              {SENSITIVITY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => handleSensitivityChange(opt.value)}
                  title={opt.hint}
                  className={`px-3 py-1.5 rounded-lg transition-all duration-150 ${
                    sensitivity === opt.value
                      ? 'bg-neutral-900 text-white font-medium shadow-sm'
                      : 'text-neutral-600 hover:text-neutral-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-neutral-500 max-w-[240px]">
              {SENSITIVITY_OPTIONS.find((opt) => opt.value === sensitivity)?.hint}
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          {selfiePreviewUrl && (
            <div className="relative w-20 h-20 rounded-xl overflow-hidden border border-neutral-200 bg-stone-100 shrink-0 shadow-xs">
              <img src={selfiePreviewUrl} alt="Your portrait" className="w-full h-full object-cover" />
              {matching && (
                <>
                  <div className="absolute inset-0 bg-neutral-950/25" />
                  <div
                    className="animate-scan-sweep absolute left-0 right-0 h-0.5 bg-[#C85A32] shadow-[0_0_10px_2px_rgba(200,90,50,0.8)]"
                    aria-hidden="true"
                  />
                </>
              )}
            </div>
          )}
          <div className="flex-1 min-w-0">
            <CameraCapture
              disabled={matching}
              onSelfieCaptured={(file) => void runMatch(file, sensitivity)}
            />
          </div>
        </div>

        {matching && (
          <p className="text-xs font-mono text-neutral-600 flex items-center gap-2 bg-stone-50 border border-neutral-200/80 rounded-lg px-3.5 py-2.5 tabular-nums">
            <ScanFace className="w-4 h-4 animate-pulse text-accent" />
            Scanning {indexedPhotoCount} indexed event photos for your portrait...
          </p>
        )}
        {matchError && (
          <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
            {matchError}
          </p>
        )}
      </section>

      {matchResult && (
        <section className="space-y-6">
          <div className="rounded-2xl bg-neutral-950 text-white p-5 sm:p-6 border border-neutral-800 shadow-lg flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.16em] text-[#FF9B71]">
                <Sparkles className="w-3 h-3" />
                Face recognition results
              </div>
              <h2 className="text-lg sm:text-xl font-display font-bold tracking-tight text-white tabular-nums">
                Your Matched Photos ({matchResult.matches.length})
              </h2>
              <p className="text-xs text-neutral-400 tabular-nums">
                Sensitivity: <span className="font-mono text-neutral-200">{matchResult.sensitivity}</span>{' '}
                (threshold {matchResult.threshold}) · searched {matchResult.indexedPhotoCount} indexed
                photos
              </p>
            </div>

            {matchResult.matches.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowFaceBoxes((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors ${
                    showFaceBoxes
                      ? 'bg-white/15 border-white/25 text-white'
                      : 'bg-white/5 border-white/10 text-neutral-400 hover:text-white'
                  }`}
                >
                  {showFaceBoxes ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  Face reticles
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedIds(
                      selectedIds.size === matchResult.matches.length
                        ? new Set()
                        : new Set(matchResult.matches.map((m) => m.id))
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white text-neutral-900 font-medium text-xs hover:bg-stone-100 transition-colors"
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  {selectedIds.size === matchResult.matches.length ? 'Clear all' : 'Select all'}
                </button>
                <button
                  type="button"
                  disabled={downloading || selectedIds.size === 0}
                  onClick={() => handleDownload(Array.from(selectedIds))}
                  className="btn-primary text-xs py-1.5 px-3.5 tabular-nums"
                  style={{ backgroundColor: accentColor }}
                >
                  <Download className="w-3.5 h-3.5" />
                  {downloading ? 'Preparing...' : `Download (${selectedIds.size})`}
                </button>
              </div>
            )}
          </div>

          {matchResult.matches.length === 0 ? (
            <div className="surface-well p-10 text-center text-xs text-neutral-600 max-w-prose mx-auto leading-relaxed">
              No photos matched at &ldquo;{matchResult.sensitivity}&rdquo; sensitivity. Try{' '}
              <strong className="text-neutral-900">Broad</strong> mode or retake a well-lit
              front-facing selfie.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
                {matchResult.matches.map((photo) => {
                  const isSelected = selectedIds.has(photo.id);
                  const projectedFace = projectFaceBoxToObjectCover(
                    photo.matchedFace,
                    photo.width,
                    photo.height,
                    1
                  );
                  return (
                    <div
                      key={photo.id}
                      className={`group rounded-2xl border overflow-hidden bg-white transition-all duration-150 ${
                        isSelected
                          ? 'border-neutral-900 ring-2 ring-neutral-900/15 shadow-sm'
                          : 'border-neutral-200/90 hover:border-neutral-300'
                      }`}
                    >
                      <div className="relative aspect-square bg-stone-100 overflow-hidden">
                        <button
                          type="button"
                          onClick={() => {
                            setLightboxPhoto(photo);
                            void api.gallery
                              .recordEvent(accessCode, {
                                eventType: 'PHOTO_VIEW',
                                photoId: photo.id,
                              })
                              .catch(() => {});
                          }}
                          className="block w-full h-full cursor-zoom-in"
                        >
                          <img
                            src={resolveMediaUrl(photo.thumbnailUrl, matchResult.matchToken)}
                            alt={photo.fileName}
                            style={
                              projectedFace
                                ? { objectPosition: projectedFace.objectPosition }
                                : undefined
                            }
                            className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                            loading="lazy"
                          />
                        </button>
                        {showFaceBoxes && projectedFace && (
                          <FaceReticleBox box={projectedFace} tone="white" animated={true} />
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(photo.id)) next.delete(photo.id);
                              else next.add(photo.id);
                              return next;
                            })
                          }
                          className={`absolute top-2.5 left-2.5 w-6 h-6 rounded-md border text-xs flex items-center justify-center transition-all duration-150 ${
                            isSelected
                              ? 'bg-neutral-900 border-neutral-900 text-white'
                              : 'bg-white/90 backdrop-blur-sm border-neutral-300 text-transparent hover:border-neutral-700'
                          }`}
                          aria-label={`Select ${photo.fileName}`}
                        >
                          ✓
                        </button>
                        <span className="absolute bottom-2.5 right-2.5 text-[10px] font-mono tabular-nums px-2 py-0.5 rounded-full bg-neutral-950/85 backdrop-blur-sm text-white border border-white/15 shadow-sm">
                          {photo.confidence}% match
                        </span>
                      </div>

                      <div className="px-3 py-2.5 flex items-center justify-between text-[11px] border-t border-neutral-100">
                        <button
                          type="button"
                          onClick={() => handleDownload([photo.id])}
                          className="text-neutral-700 hover:text-neutral-900 font-medium inline-flex items-center gap-1 transition-colors"
                        >
                          <Download className="w-3 h-3" />
                          Save
                        </button>
                        {onSharePhoto && (
                          <button
                            type="button"
                            onClick={() => onSharePhoto(photo.id)}
                            className="text-neutral-500 hover:text-neutral-900 inline-flex items-center gap-1 transition-colors"
                          >
                            <Share2 className="w-3 h-3" />
                            Share
                          </button>
                        )}
                      </div>
                      <div className="px-3 pb-2.5">
                        <PhotoReactionsBar
                          photoId={photo.id}
                          summary={summaryFor(photo)}
                          accessToken={matchResult.matchToken}
                          useAuth={deliveryUseAuth}
                          compact={true}
                          onSummaryUpdated={(pid, next) =>
                            setReactionOverrides((prev) => ({ ...prev, [pid]: next }))
                          }
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div ref={deliveryRef}>
                <DeliveryPanel
                  accessCode={accessCode}
                  photoIds={Array.from(selectedIds)}
                  matchToken={matchResult.matchToken}
                  useAuth={deliveryUseAuth}
                  accentColor={accentColor}
                />
              </div>

              {selectedIds.size > 0 && (
                <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 max-w-[94vw] bg-neutral-900 text-white rounded-full shadow-2xl border border-white/15 px-4 py-2 flex items-center gap-2.5 text-xs">
                  <span className="font-medium tabular-nums pl-1 whitespace-nowrap">
                    {selectedIds.size} selected
                  </span>
                  <div className="h-4 w-px bg-white/15" />
                  <button
                    type="button"
                    disabled={downloading}
                    onClick={() => handleDownload(Array.from(selectedIds))}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white text-neutral-900 font-medium hover:bg-stone-100 transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {downloading ? 'Preparing...' : `Save ZIP (${selectedIds.size})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => deliveryRef.current?.scrollIntoView({ behavior: 'smooth' })}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" />
                    WhatsApp / Email
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {lightboxPhoto && matchResult && (
        <div
          className="fixed inset-0 z-50 bg-neutral-950/95 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxPhoto(null)}
        >
          <div className="max-w-5xl w-full space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-white text-xs bg-white/5 border border-white/10 rounded-lg px-4 py-2.5">
              <div className="flex items-center gap-3 min-w-0">
                <span className="truncate font-mono tabular-nums">
                  {lightboxPhoto.fileName} · {lightboxPhoto.confidence}% match
                </span>
                {matchedPhotos.length > 1 && (
                  <span className="text-neutral-400 font-mono tabular-nums shrink-0">
                    {matchedPhotos.findIndex((p) => p.id === lightboxPhoto.id) + 1} of{' '}
                    {matchedPhotos.length}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {lightboxPhoto.matchedFace && (
                  <button
                    type="button"
                    onClick={() => setShowFaceBoxes((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                      showFaceBoxes
                        ? 'bg-[#C85A32] text-white'
                        : 'bg-white/10 text-neutral-200 hover:bg-white/20'
                    }`}
                  >
                    {showFaceBoxes ? (
                      <Eye className="w-3.5 h-3.5" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5" />
                    )}
                    {showFaceBoxes ? 'Hide Face Box' : 'Show Face Box'}
                  </button>
                )}
                {matchedPhotos.length > 1 && (
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        const idx = matchedPhotos.findIndex((p) => p.id === lightboxPhoto.id);
                        const prev =
                          matchedPhotos[(idx - 1 + matchedPhotos.length) % matchedPhotos.length];
                        if (prev) setLightboxPhoto(prev);
                      }}
                      className="p-1.5 rounded-md bg-white/10 hover:bg-white/20 transition-colors"
                      aria-label="Previous matched photo"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const idx = matchedPhotos.findIndex((p) => p.id === lightboxPhoto.id);
                        const next = matchedPhotos[(idx + 1) % matchedPhotos.length];
                        if (next) setLightboxPhoto(next);
                      }}
                      className="p-1.5 rounded-md bg-white/10 hover:bg-white/20 transition-colors"
                      aria-label="Next matched photo"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => handleDownload([lightboxPhoto.id])}
                  className="px-3 py-1 rounded-md bg-white text-neutral-900 font-sans font-medium hover:bg-stone-100 transition-colors"
                >
                  Download Original
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxPhoto(null)}
                  className="p-1.5 rounded-md bg-white/10 hover:bg-white/20 transition-colors"
                  aria-label="Close lightbox"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="relative flex items-center justify-center min-h-[240px]">
              <div className="relative inline-block rounded-lg overflow-hidden bg-neutral-900/70">
                <img
                  key={lightboxPhoto.id}
                  src={resolveDisplayMediaUrl(lightboxPhoto.serveUrl, matchResult.matchToken)}
                  alt={lightboxPhoto.fileName}
                  width={lightboxPhoto.width ?? undefined}
                  height={lightboxPhoto.height ?? undefined}
                  onError={(e) => {
                    if (e.currentTarget.dataset.fallbackUsed) return;
                    e.currentTarget.dataset.fallbackUsed = '1';
                    e.currentTarget.src = resolveMediaUrl(
                      lightboxPhoto.thumbnailUrl,
                      matchResult.matchToken
                    );
                  }}
                  className="block max-h-[76vh] max-w-[92vw] w-auto h-auto rounded-lg object-contain"
                />
                {showFaceBoxes && lightboxPhoto.matchedFace && (
                  <FaceReticleBox
                    box={{
                      leftPct: lightboxPhoto.matchedFace.x * 100,
                      topPct: lightboxPhoto.matchedFace.y * 100,
                      widthPct: lightboxPhoto.matchedFace.width * 100,
                      heightPct: lightboxPhoto.matchedFace.height * 100,
                    }}
                    tone="accent"
                    label={`${lightboxPhoto.confidence}% face match`}
                    animated={true}
                  />
                )}
              </div>
            </div>
            <div className="flex justify-center">
              <PhotoReactionsBar
                photoId={lightboxPhoto.id}
                summary={summaryFor(lightboxPhoto)}
                accessToken={matchResult.matchToken}
                useAuth={deliveryUseAuth}
                variant="dark"
                onSummaryUpdated={(pid, next) =>
                  setReactionOverrides((prev) => ({ ...prev, [pid]: next }))
                }
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
