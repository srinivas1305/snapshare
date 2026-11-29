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
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-display font-semibold text-neutral-900">Smart Albums</h2>
          <p className="text-xs text-neutral-500">
            Cluster indexed faces into person albums plus Portraits, Groups, and Details.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {selectedAlbumId && (
            <button
              type="button"
              onClick={() => onSelectAlbum(null)}
              className="btn-secondary text-xs py-1.5 px-2.5"
            >
              <X className="w-3.5 h-3.5" />
              Show all photos
            </button>
          )}
          <button
            type="button"
            onClick={onGenerate}
            disabled={generating || indexedPhotoCount === 0}
            className="btn-primary text-xs py-1.5 px-3"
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
        <div className="border border-neutral-200 rounded-lg p-6 text-center text-xs text-neutral-500 bg-neutral-50/50">
          {indexedPhotoCount === 0
            ? 'Upload and index photos first to cluster faces into Smart Albums.'
            : 'Click "Generate Smart Albums" to automatically group guests and scenes.'}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {albums.map((album) => {
            const isSelected = selectedAlbumId === album.id;
            return (
              <div
                key={album.id}
                className={`group rounded-lg border overflow-hidden bg-white transition-all ${
                  isSelected
                    ? 'border-neutral-900 ring-1 ring-neutral-900'
                    : 'border-neutral-200 hover:border-neutral-400'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectAlbum(isSelected ? null : album)}
                  className="block w-full text-left"
                >
                  <div className="aspect-[4/3] bg-neutral-100 overflow-hidden relative">
                    {album.coverUrl ? (
                      <img
                        src={resolveMediaUrl(album.coverUrl, mediaToken)}
                        alt={album.name}
                        className="w-full h-full object-cover"
                        loading="lazy"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-xs text-neutral-400 font-mono">
                        Empty
                      </div>
                    )}
                    <span className="absolute top-2 left-2 text-[10px] font-mono uppercase tracking-wide px-1.5 py-0.5 rounded bg-white/90 text-neutral-700 border border-neutral-200">
                      {album.type}
                    </span>
                  </div>
                </button>

                <div className="p-2.5 flex items-center justify-between gap-2">
                  {editingId === album.id ? (
                    <form
                      className="flex-1 flex items-center gap-1"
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
                        className="text-xs font-medium text-neutral-900 px-1.5"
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
                        <p className="text-xs font-medium text-neutral-900 truncate">
                          {album.name}
                        </p>
                        <p className="text-[11px] font-mono text-neutral-400">
                          {album.photoCount} photo{album.photoCount === 1 ? '' : 's'}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => startRename(album)}
                        className="p-1 rounded text-neutral-400 hover:text-neutral-800 hover:bg-neutral-100"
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
