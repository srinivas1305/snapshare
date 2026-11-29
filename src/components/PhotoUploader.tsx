'use client';

import { useCallback, useRef, useState } from 'react';
import { useDropzone } from 'react-dropzone';
import { formatFileSize } from '@/lib/utils';

interface QueuedFile {
  id: string;
  file: File;
  status: 'pending' | 'uploading' | 'success' | 'error';
  error?: string;
}

interface SkippedFile {
  name: string;
  reason: string;
}

interface PhotoUploaderProps {
  occasionId: string;
  onPhotosAdded?: () => void;
  onUploadComplete?: () => void;
}

const MAX_BYTES = 52428800; // 50MB
const ALLOWED_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff']);
const ALLOWED_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'image/png',
  'image/webp',
  'image/tiff',
]);

function validateFile(file: File): string | null {
  if (file.size > MAX_BYTES) {
    return `Exceeds 50 MB (${formatFileSize(file.size)})`;
  }
  const lowerName = (file.name || '').toLowerCase();
  const dotIdx = lowerName.lastIndexOf('.');
  const ext = dotIdx >= 0 ? lowerName.slice(dotIdx) : '';
  const hasAllowedExt = ALLOWED_EXTS.has(ext);
  const hasAllowedMime = ALLOWED_MIMES.has((file.type || '').toLowerCase());

  if (!hasAllowedExt && !hasAllowedMime) {
    return `Unsupported format (${ext || file.type || 'unknown'})`;
  }
  return null;
}

export default function PhotoUploader({
  occasionId,
  onPhotosAdded,
  onUploadComplete,
}: PhotoUploaderProps) {
  const [files, setFiles] = useState<QueuedFile[]>([]);
  const [skippedFiles, setSkippedFiles] = useState<SkippedFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const skippedRef = useRef<SkippedFile[]>([]);

  const onDrop = useCallback((droppedFiles: File[]) => {
    const valid: QueuedFile[] = [];
    const skipped: SkippedFile[] = [];

    droppedFiles.forEach((file, idx) => {
      const reason = validateFile(file);
      if (reason) {
        skipped.push({ name: file.name, reason });
      } else {
        valid.push({
          id: `${file.name}-${file.size}-${file.lastModified}-${Date.now()}-${idx}`,
          file,
          status: 'pending',
        });
      }
    });

    if (skipped.length > 0) {
      skippedRef.current = [...skippedRef.current, ...skipped];
      setSkippedFiles(skippedRef.current);
    }

    if (valid.length > 0) {
      setFiles((prev) => [...prev, ...valid]);
    }
  }, []);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    multiple: true,
    // Keep MIME filtering permissive in dropzone so macOS/Windows drag-drops
    // with empty or octet-stream types reach our explicit validator instead of disappearing.
  });

  const removeFile = (id: string) =>
    setFiles((prev) => prev.filter((item) => item.id !== id));

  const uploadSingleItem = async (
    item: QueuedFile
  ): Promise<{ ok: boolean; error?: string }> => {
    const formData = new FormData();
    formData.append('occasionId', occasionId);
    formData.append('photos', item.file);

    try {
      const res = await fetch('/api/photos/upload', {
        method: 'POST',
        body: formData,
      });

      const rawText = await res.text();
      let parsed: any = null;
      try {
        parsed = rawText ? JSON.parse(rawText) : null;
      } catch {
        parsed = null;
      }

      if (!res.ok) {
        if (res.status === 413) {
          return {
            ok: false,
            error: 'Exceeds Vercel 4.5 MB limit',
          };
        }
        return {
          ok: false,
          error: parsed?.error || `Upload failed (${res.status})`,
        };
      }

      if (
        Array.isArray(parsed?.errors) &&
        parsed.errors.length > 0 &&
        (!parsed.uploaded || parsed.uploaded.length === 0)
      ) {
        return {
          ok: false,
          error: parsed.errors[0]?.error || 'Upload rejected by server',
        };
      }

      return { ok: true };
    } catch {
      return { ok: false, error: 'Network error during upload' };
    }
  };

  const runQueue = async (targetStatuses: Array<'pending' | 'error'>) => {
    const queue = files.filter((f) => targetStatuses.includes(f.status as any));
    if (queue.length === 0) return;

    setUploading(true);
    let anySucceeded = false;
    let failedInRun = 0;

    for (let i = 0; i < queue.length; i++) {
      const current = queue[i];
      setProgressText(`Uploading ${i + 1} of ${queue.length} · ${current.file.name}`);

      setFiles((prev) =>
        prev.map((f) =>
          f.id === current.id ? { ...f, status: 'uploading', error: undefined } : f
        )
      );

      const result = await uploadSingleItem(current);

      if (result.ok) {
        anySucceeded = true;
        setFiles((prev) =>
          prev.map((f) => (f.id === current.id ? { ...f, status: 'success' } : f))
        );
      } else {
        failedInRun++;
        setFiles((prev) =>
          prev.map((f) =>
            f.id === current.id ? { ...f, status: 'error', error: result.error } : f
          )
        );
      }
    }

    setProgressText(null);
    setUploading(false);

    if (anySucceeded) {
      onPhotosAdded?.();
    }
    if (failedInRun === 0 && skippedRef.current.length === 0 && anySucceeded) {
      onUploadComplete?.();
    }
  };

  const pendingCount = files.filter((f) => f.status === 'pending').length;
  const errorCount = files.filter((f) => f.status === 'error').length;
  const successCount = files.filter((f) => f.status === 'success').length;

  return (
    <div className="space-y-4">
      <div
        {...getRootProps()}
        className={`border border-dashed rounded p-8 text-center cursor-pointer transition-colors duration-150 ${
          isDragActive
            ? 'border-neutral-900 bg-neutral-50'
            : 'border-neutral-300 hover:border-neutral-400'
        }`}
      >
        <input
          {...getInputProps({
            accept: 'image/jpeg,image/png,image/webp,image/tiff,.jpg,.jpeg,.png,.webp,.tif,.tiff',
          })}
        />
        {isDragActive ? (
          <p className="text-sm text-neutral-900 font-medium">Drop photos here</p>
        ) : (
          <>
            <p className="text-sm text-neutral-600">Drag photos here or click to browse</p>
            <p className="text-xs text-neutral-400 mt-1">
              JPG, PNG, WebP, TIFF — direct bulk upload without face detection
            </p>
          </>
        )}
      </div>

      {skippedFiles.length > 0 && (
        <div className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded p-3 space-y-1">
          <div className="flex items-center justify-between">
            <span className="font-medium">
              Skipped {skippedFiles.length} unsupported/oversized file(s)
            </span>
            <button
              onClick={() => {
                skippedRef.current = [];
                setSkippedFiles([]);
              }}
              className="text-amber-700 hover:text-amber-950"
            >
              Dismiss
            </button>
          </div>
          <ul className="space-y-0.5 font-mono text-[11px] text-amber-800 max-h-24 overflow-y-auto">
            {skippedFiles.map((s, idx) => (
              <li key={idx}>
                {s.name} — {s.reason}
              </li>
            ))}
          </ul>
        </div>
      )}

      {files.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs text-neutral-500 font-mono tabular-nums">
                {files.length} queued · {successCount} uploaded
                {errorCount > 0 ? ` · ${errorCount} failed` : ''}
              </p>
              {progressText && (
                <p className="text-[11px] font-mono text-accent mt-0.5 truncate max-w-sm">
                  {progressText}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!uploading && files.length > 0 && (
                <button
                  onClick={() => {
                    setFiles([]);
                    skippedRef.current = [];
                    setSkippedFiles([]);
                  }}
                  className="text-xs text-neutral-400 hover:text-neutral-700 transition-colors"
                >
                  Clear
                </button>
              )}
              {successCount > 0 && !uploading && onUploadComplete && (
                <button
                  onClick={onUploadComplete}
                  className="btn-secondary text-xs py-1.5 px-3"
                >
                  View photos ({successCount}) →
                </button>
              )}
              {errorCount > 0 && !uploading && (
                <button
                  onClick={() => runQueue(['error'])}
                  className="btn-secondary text-xs py-1.5 px-3"
                >
                  Retry failed ({errorCount})
                </button>
              )}
              {pendingCount > 0 && (
                <button
                  onClick={() => runQueue(['pending'])}
                  disabled={uploading}
                  className="btn-primary text-xs py-1.5 px-3"
                >
                  {uploading ? 'Uploading...' : `Upload ${pendingCount}`}
                </button>
              )}
            </div>
          </div>

          <div className="max-h-56 overflow-y-auto space-y-px border border-neutral-100 rounded p-1">
            {files.map((f) => (
              <div
                key={f.id}
                className="flex items-center justify-between py-1.5 px-2 rounded text-xs hover:bg-neutral-50 transition-colors duration-150 gap-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      f.status === 'success'
                        ? 'bg-green-500'
                        : f.status === 'error'
                        ? 'bg-red-500'
                        : f.status === 'uploading'
                        ? 'bg-amber-400 animate-pulse'
                        : 'bg-neutral-300'
                    }`}
                  />
                  <span className="text-neutral-700 truncate">{f.file.name}</span>
                  <span className="text-neutral-400 font-mono shrink-0">
                    {formatFileSize(f.file.size)}
                  </span>
                  {f.error && (
                    <span className="text-red-600 text-[11px] truncate">{f.error}</span>
                  )}
                </div>
                {(f.status === 'pending' || f.status === 'error') && !uploading && (
                  <button
                    onClick={() => removeFile(f.id)}
                    className="text-neutral-400 hover:text-neutral-700 ml-2 transition-colors shrink-0"
                    title="Remove from queue"
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
