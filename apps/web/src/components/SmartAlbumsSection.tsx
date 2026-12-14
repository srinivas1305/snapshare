import type { SmartAlbumPublic } from '@snapshare/api-client';
import { Pencil, RefreshCw, Sparkles, X } from 'lucide-react';
import { useState } from 'react';
import {
  FaceReticleBox,
  projectFaceBoxToObjectCover,
} from '@/components/FaceReticleBox';
import PeopleFilterBar from '@/components/PeopleFilterBar';
import { resolveMediaUrl } from '@/lib/api';

interface SmartAlbumsSectionProps {
  albums: SmartAlbumPublic[];
  mediaToken?: string | null;
  indexedPhotoCount: number;
  selectedAlbumId: string | null;
  onSelectAlbum: (album: SmartAlbumPublic | null) => void;
  onGenerate: () => Promise<void>;
  onRename: (albumId: string, name: string) => Promise<void>;
  generating: boolean;
}

export default function SmartAlbumsSection({
  albums,
  mediaToken,
  indexedPhotoCount,
  selectedAlbumId,
  onSelectAlbum,
  onGenerate,
  onRename,
  generating,
}: SmartAlbumsSectionProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [brokenCoverSrcs, setBrokenCoverSrcs] = useState<Record<string, true>>({});

  const startRename = (album: SmartAlbumPublic) => {
    setEditingId(album.id);
    setDraftName(album.name);
  };

  const commitRename = async (albumId: string) => {
    const trimmed = draftName.trim();
    if (!trimmed) {
      setEditingId(null);
      return;
    }
    setSavingId(albumId);
    try {
      await onRename(albumId, trimmed);
      setEditingId(null);
    } finally {
      setSavingId(null);
    }
  };

  return (
    <section className="space-y-5">
      <div className="rounded-2xl bg-neutral-950 text-white border border-neutral-800 shadow-lg p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.16em] text-[#FF9B71]">
            <Sparkles className="w-3 h-3" />
            AI Face Clustering
          </span>
          <h2 className="text-lg sm:text-xl font-display font-bold text-white">Smart Albums</h2>
          <p className="text-xs text-neutral-400 max-w-prose">
            Cluster indexed faces into clickable guest portraits plus Portraits, Groups, and Details.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {selectedAlbumId && (
            <button
              type="button"
              onClick={() => onSelectAlbum(null)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 text-white border border-white/20 text-xs font-medium hover:bg-white/20 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              Show all photos
            </button>
          )}
          <button
            type="button"
            onClick={onGenerate}
            disabled={generating || indexedPhotoCount === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white text-neutral-900 font-semibold text-xs hover:bg-stone-100 disabled:opacity-50 transition-colors"
          >
            {generating ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            {albums.length > 0 ? 'Refresh clusters' : 'Generate Smart Albums'}
          </button>
        </div>
      </div>

      {albums.some((a) => a.type === 'PERSON' && a.photoCount > 0) && (
        <PeopleFilterBar
          albums={albums}
          mediaToken={mediaToken}
          totalPhotoCount={indexedPhotoCount}
          selectedPersonId={selectedAlbumId}
          onSelectPerson={(album) => onSelectAlbum(album)}
          filterMode="only"
          onFilterModeChange={() => {}}
          onRename={onRename}
          title="Guest face clusters"
          subtitle="Pick any guest portrait to inspect their detected photos in the studio catalog."
        />
      )}

      {albums.length === 0 ? (
        <div className="surface-well p-10 text-center space-y-2">
          <Sparkles className="w-5 h-5 text-neutral-400 mx-auto" />
          <p className="text-xs text-neutral-600 font-medium">
            {indexedPhotoCount === 0
              ? 'Upload and index photos first to cluster faces into Smart Albums.'
              : 'Click "Generate Smart Albums" to automatically group guests and scenes.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
          {albums.map((album) => {
            const isSelected = selectedAlbumId === album.id;
            const projectedFace =
              album.type === 'PERSON'
                ? projectFaceBoxToObjectCover(album.faceBox, undefined, undefined, 4 / 3)
                : null;
            return (
              <div
                key={album.id}
                className={`group rounded-2xl border overflow-hidden bg-white transition-all duration-150 ${
                  isSelected
                    ? 'border-neutral-900 ring-2 ring-neutral-900/15 shadow-sm'
                    : 'border-neutral-200/90 hover:border-neutral-300'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectAlbum(isSelected ? null : album)}
                  className="block w-full text-left"
                >
                  <div className="aspect-[4/3] bg-stone-100 overflow-hidden relative">
                    {(() => {
                      const coverSrc = resolveMediaUrl(album.coverUrl, mediaToken);
                      if (coverSrc && !brokenCoverSrcs[coverSrc]) {
                        return (
                          <img
                            src={coverSrc}
                            alt={album.name}
                            style={
                              projectedFace
                                ? { objectPosition: projectedFace.objectPosition }
                                : undefined
                            }
                            onError={() =>
                              setBrokenCoverSrcs((prev) =>
                                prev[coverSrc] ? prev : { ...prev, [coverSrc]: true }
                              )
                            }
                            className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                            loading="lazy"
                          />
                        );
                      }
                      return (
                        <div className="w-full h-full flex items-center justify-center text-xs text-neutral-400 font-mono">
                          {album.photoCount > 0 ? album.name : 'Empty'}
                        </div>
                      );
                    })()}
                    {projectedFace && (
                      <FaceReticleBox box={projectedFace} tone="white" animated={isSelected} />
                    )}
                    <span className="absolute top-2.5 left-2.5 text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-full bg-neutral-950/80 backdrop-blur-sm text-white border border-white/15">
                      {album.type}
                    </span>
                  </div>
                </button>

                <div className="p-3 flex items-center justify-between gap-2">
                  {editingId === album.id ? (
                    <form
                      className="flex-1 flex items-center gap-1.5"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void commitRename(album.id);
                      }}
                    >
                      <input
                        value={draftName}
                        onChange={(e) => setDraftName(e.target.value)}
                        className="input-field py-1 px-2 text-xs"
                        autoFocus
                        disabled={savingId === album.id}
                      />
                      <button
                        type="submit"
                        disabled={savingId === album.id}
                        className="text-xs font-medium text-neutral-900 px-2 py-1 rounded bg-stone-100 hover:bg-stone-200 transition-colors"
                      >
                        Save
                      </button>
                    </form>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onSelectAlbum(isSelected ? null : album)}
                        className="text-left min-w-0 flex-1"
                      >
                        <p className="text-xs font-semibold text-neutral-900 truncate">
                          {album.name}
                        </p>
                        <p className="text-[11px] font-mono text-neutral-400 tabular-nums mt-0.5">
                          {album.photoCount} photo{album.photoCount === 1 ? '' : 's'}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => startRename(album)}
                        className="p-1.5 rounded-md text-neutral-400 hover:text-neutral-900 hover:bg-stone-100 transition-colors duration-150"
                        title="Rename album"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
