import type { SmartAlbumPublic } from '@snapshare/api-client';
import { Check, CheckSquare, Eye, Filter, Pencil, Sparkles, Users, X } from 'lucide-react';
import { useState } from 'react';
import { getFaceAvatarStyles } from '@/components/FaceReticleBox';
import { resolveMediaUrl } from '@/lib/api';

export type PeopleFilterMode = 'highlight' | 'only';

interface PeopleFilterBarProps {
  albums: SmartAlbumPublic[];
  mediaToken?: string | null;
  totalPhotoCount: number;
  selectedPersonId: string | null;
  onSelectPerson: (album: SmartAlbumPublic | null) => void;
  filterMode: PeopleFilterMode;
  onFilterModeChange: (mode: PeopleFilterMode) => void;
  selectedPhotoIds?: Set<string>;
  onToggleSelectPersonPhotos?: (photoIds: string[]) => void;
  onSelectMatchedPhotos?: (photoIds: string[]) => void;
  onGenerate?: () => Promise<void> | void;
  generating?: boolean;
  onRename?: (albumId: string, name: string) => Promise<void>;
  title?: string;
  subtitle?: string;
}

export default function PeopleFilterBar({
  albums,
  mediaToken,
  totalPhotoCount,
  selectedPersonId,
  onSelectPerson,
  filterMode,
  onFilterModeChange,
  selectedPhotoIds,
  onToggleSelectPersonPhotos,
  onSelectMatchedPhotos,
  onGenerate,
  generating = false,
  onRename,
  title = 'Tap any guest face to pull out only their photos',
  subtitle = 'Click a face to highlight their photos, or tap Select on any person card — even while viewing Show all.',
}: PeopleFilterBarProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [savingRename, setSavingRename] = useState(false);
  const [brokenAvatarSrcs, setBrokenAvatarSrcs] = useState<Record<string, true>>({});

  const personAlbums = albums.filter((a) => a.type === 'PERSON' && a.photoCount > 0);
  const activePerson = personAlbums.find((a) => a.id === selectedPersonId) ?? null;

  if (personAlbums.length === 0) {
    if (!onGenerate) return null;
    return (
      <section className="surface-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-stone-100 border border-neutral-200 flex items-center justify-center text-neutral-700 shrink-0">
            <Users className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-display font-semibold text-neutral-900">
              Detect people &amp; clickable face filters
            </p>
            <p className="text-[11px] text-neutral-500">
              Group detected guest faces into interactive portrait pills with face boxes.
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={generating}
          onClick={() => void onGenerate()}
          className="btn-primary text-xs py-2 px-3.5"
        >
          <Sparkles className="w-3.5 h-3.5" />
          {generating ? 'Clustering faces...' : 'Detect People'}
        </button>
      </section>
    );
  }

  const commitRename = async (albumId: string) => {
    if (!onRename || !draftName.trim()) {
      setEditingId(null);
      return;
    }
    setSavingRename(true);
    try {
      await onRename(albumId, draftName.trim());
      setEditingId(null);
    } finally {
      setSavingRename(false);
    }
  };

  return (
    <section
      data-testid="people-filter-bar"
      className="surface-card p-4 sm:p-5 space-y-4 bg-white/95"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <p className="text-sm font-display font-semibold text-neutral-900">{title}</p>
          <p className="text-xs text-neutral-500">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {activePerson && (
            <div className="inline-flex rounded-xl border border-neutral-200 bg-stone-50 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => onFilterModeChange('highlight')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg transition-colors ${
                  filterMode === 'highlight'
                    ? 'bg-neutral-900 text-white font-medium shadow-xs'
                    : 'text-neutral-600 hover:text-neutral-900'
                }`}
              >
                <Eye className="w-3 h-3" />
                Highlight
              </button>
              <button
                type="button"
                onClick={() => onFilterModeChange('only')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg transition-colors ${
                  filterMode === 'only'
                    ? 'bg-neutral-900 text-white font-medium shadow-xs'
                    : 'text-neutral-600 hover:text-neutral-900'
                }`}
              >
                <Filter className="w-3 h-3" />
                Only ({activePerson.photoCount})
              </button>
            </div>
          )}

          {activePerson && onSelectMatchedPhotos && (
            <button
              type="button"
              onClick={() => onSelectMatchedPhotos(activePerson.photoIds)}
              className="btn-accent text-xs py-1.5 px-3 tabular-nums"
            >
              <CheckSquare className="w-3.5 h-3.5" />
              Select {activePerson.photoCount} matched
            </button>
          )}

          <button
            type="button"
            onClick={() => onSelectPerson(null)}
            className={`px-3 py-1.5 rounded-xl border text-xs font-medium tabular-nums transition-all duration-150 ${
              !activePerson
                ? 'bg-neutral-900 text-white border-neutral-900 shadow-xs'
                : 'bg-white text-neutral-700 border-neutral-200 hover:border-neutral-300'
            }`}
          >
            Show all ({totalPhotoCount})
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5">
        {personAlbums.map((person) => {
          const isActive = selectedPersonId === person.id;
          const isEditing = editingId === person.id;
          const allPersonSelected = Boolean(
            selectedPhotoIds &&
              person.photoIds.length > 0 &&
              person.photoIds.every((id) => selectedPhotoIds.has(id))
          );

          return (
            <div
              key={person.id}
              className={`group relative rounded-2xl border p-2.5 flex items-center gap-2.5 transition-all duration-150 ${
                isActive
                  ? 'border-neutral-900 bg-white ring-2 ring-neutral-900/10 shadow-sm'
                  : 'border-neutral-200/90 bg-white hover:border-neutral-300 hover:bg-stone-50/50'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectPerson(isActive ? null : person)}
                aria-pressed={isActive}
                className="flex items-center gap-2.5 flex-1 min-w-0 text-left"
              >
                <div className="w-10 h-10 rounded-full overflow-hidden bg-stone-100 border border-neutral-200/90 shrink-0 relative">
                  {(() => {
                    const avatarSrc = resolveMediaUrl(person.coverUrl, mediaToken);
                    if (avatarSrc && !brokenAvatarSrcs[avatarSrc]) {
                      return (
                        <img
                          src={avatarSrc}
                          alt={person.name}
                          style={getFaceAvatarStyles(person.faceBox)}
                          onError={() =>
                            setBrokenAvatarSrcs((prev) =>
                              prev[avatarSrc] ? prev : { ...prev, [avatarSrc]: true }
                            )
                          }
                          className="w-full h-full object-cover"
                        />
                      );
                    }
                    return (
                      <div className="w-full h-full flex items-center justify-center text-neutral-400">
                        <Users className="w-4 h-4" />
                      </div>
                    );
                  })()}
                </div>

                <div className="min-w-0 flex-1">
                  {!isEditing ? (
                    <>
                      <p className="text-xs font-display font-semibold text-neutral-900 truncate">
                        {person.name}
                      </p>
                      <p className="text-[11px] text-neutral-500 tabular-nums">
                        {person.photoCount} {person.photoCount === 1 ? 'photo' : 'photos'}
                      </p>
                    </>
                  ) : (
                    <span className="text-[11px] text-neutral-400">Renaming...</span>
                  )}
                </div>
              </button>

              {isEditing ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void commitRename(person.id);
                  }}
                  className="absolute inset-x-2 inset-y-1.5 bg-white rounded-xl flex items-center gap-1.5 px-2 z-10 border border-neutral-300"
                >
                  <input
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    className="input-field py-1 text-xs flex-1"
                    placeholder="Guest name"
                    autoFocus
                  />
                  <button
                    type="submit"
                    disabled={savingRename}
                    className="p-1.5 rounded-lg bg-neutral-900 text-white hover:bg-neutral-800"
                    aria-label="Save name"
                  >
                    <Check className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    className="p-1.5 rounded-lg bg-stone-100 text-neutral-600 hover:text-neutral-900"
                    aria-label="Cancel rename"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </form>
              ) : (
                <div className="flex items-center gap-1 shrink-0">
                  {onRename && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingId(person.id);
                        setDraftName(person.name);
                      }}
                      className="p-1 rounded-md text-neutral-400 hover:text-neutral-900 hover:bg-stone-100 sm:opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                      title={`Rename ${person.name}`}
                      aria-label={`Rename ${person.name}`}
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                  )}

                  {onToggleSelectPersonPhotos ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleSelectPersonPhotos(person.photoIds);
                      }}
                      aria-label={
                        allPersonSelected
                          ? `Deselect ${person.name} photos`
                          : `Select ${person.name} photos`
                      }
                      aria-pressed={allPersonSelected}
                      title={
                        allPersonSelected
                          ? `Deselect ${person.name}'s photos`
                          : `Select all ${person.photoCount} photos of ${person.name}`
                      }
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                        allPersonSelected
                          ? 'bg-neutral-900 border-neutral-900 text-white'
                          : 'bg-stone-50 border-neutral-200 text-neutral-700 hover:border-neutral-400 hover:bg-stone-100'
                      }`}
                    >
                      {allPersonSelected ? (
                        <Check className="w-3 h-3" />
                      ) : (
                        <CheckSquare className="w-3 h-3" />
                      )}
                      <span>{allPersonSelected ? 'Selected' : 'Select'}</span>
                    </button>
                  ) : (
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center transition-all ${
                        isActive
                          ? 'bg-neutral-900 text-white'
                          : 'border border-neutral-200 text-transparent'
                      }`}
                      aria-hidden="true"
                    >
                      <Check className="w-3 h-3" />
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
