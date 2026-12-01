import type { SmartAlbumPublic } from '@snapshare/api-client';
import { Pencil, RefreshCw, Sparkles, X } from 'lucide-react';
import { useState } from 'react';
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
      <div className="surface-card p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-0.5">
          <span className="section-kicker">AI Face Clustering</span>
          <h2 className="text-lg font-display font-semibold text-neutral-900">Smart Albums</h2>
          <p className="text-xs text-neutral-500 max-w-prose">
            Cluster indexed faces into person albums plus Portraits, Groups, and Details.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {selectedAlbumId && (
            <button
              type="button"
              onClick={() => onSelectAlbum(null)}
              className="btn-secondary text-xs py-1.5 px-3"
            >
              <X className="w-3.5 h-3.5" />
              Show all photos
            </button>
          )}
          <button
            type="button"
            onClick={onGenerate}
            disabled={generating || indexedPhotoCount === 0}
            className="btn-primary text-xs py-1.5 px-3.5"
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
            return (
              <div
                key={album.id}
                className={`group rounded-xl border overflow-hidden bg-white transition-all duration-150 ${
                  isSelected
                    ? 'border-neutral-900 ring-2 ring-neutral-900/15'
                    : 'border-neutral-200/90 hover:border-neutral-300'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectAlbum(isSelected ? null : album)}
                  className="block w-full text-left"
                >
                  <div className="aspect-[4/3] bg-stone-100 overflow-hidden relative">
                    {album.coverUrl ? (
                      <img
                        src={resolveMediaUrl(album.coverUrl, mediaToken)}
                        alt={album.name}
                        className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                        loading="lazy"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-xs text-neutral-400 font-mono">
                        Empty
                      </div>
                    )}
                    <span className="absolute top-2.5 left-2.5 text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-md bg-white/95 backdrop-blur-sm text-neutral-700 border border-neutral-200/80">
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
