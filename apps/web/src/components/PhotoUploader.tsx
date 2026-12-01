import type { PhotoPublic } from '@snapshare/api-client';
import { ApiError } from '@snapshare/api-client';
import { MAX_UPLOAD_BYTES } from '@snapshare/shared';
import { CheckCircle2, CloudUpload, Sparkles, Upload } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { useDropzone } from 'react-dropzone';
import { api } from '@/lib/api';

interface PhotoUploaderProps {
  occasionId: string;
  autoIndex: boolean;
  onAutoIndexChange: (value: boolean) => void;
  onPhotoUploaded: (photo: PhotoPublic, sourceFile: File, mediaToken?: string | null) => void;
  onUploadBatchFinished: () => void;
  compact?: boolean;
}

export default function PhotoUploader({
  occasionId,
  autoIndex,
  onAutoIndexChange,
  onPhotoUploaded,
  onUploadBatchFinished,
  compact = false,
}: PhotoUploaderProps) {
  const [uploading, setUploading] = useState(false);
  const [totalQueued, setTotalQueued] = useState(0);
  const [completedCount, setCompletedCount] = useState(0);
  const [failedCount, setFailedCount] = useState(0);
  const [errors, setErrors] = useState<string[]>([]);
  const [lastSummary, setLastSummary] = useState<string | null>(null);
  const useMultipartFallbackRef = useRef<boolean | null>(null);

  const uploadSingleFile = useCallback(
    async (file: File) => {
      if (file.size > MAX_UPLOAD_BYTES) {
        throw new Error(`${file.name}: exceeds 50 MB limit`);
      }

      if (useMultipartFallbackRef.current !== true) {
        try {
          const presigned = await api.photos.presignUploads(occasionId, [
            {
              fileName: file.name,
              contentType: file.type || 'image/jpeg',
              fileSize: file.size,
            },
          ]);
          const target = presigned.targets[0];
          if (target) {
            let putResp: Response;
            try {
              putResp = await fetch(target.uploadUrl, {
                method: target.method,
                headers: target.headers,
                body: file,
              });
            } catch {
              useMultipartFallbackRef.current = true;
              throw new ApiError(501, 'Direct bucket PUT blocked, falling back to multipart');
            }
            if (!putResp.ok) {
              throw new Error(`Direct upload failed (${putResp.status})`);
            }
            const completed = await api.photos.completeUploads(
              occasionId,
              [
                {
                  key: target.key,
                  fileName: file.name,
                  contentType: file.type || 'image/jpeg',
                },
              ],
              { autoIndex }
            );
            if (completed.uploaded[0]) {
              useMultipartFallbackRef.current = false;
              onPhotoUploaded(completed.uploaded[0], file, completed.mediaToken);
              return;
            }
          }
        } catch (err) {
          if (err instanceof ApiError && err.status === 501) {
            useMultipartFallbackRef.current = true;
          } else {
            throw err;
          }
        }
      }

      const batch = await api.photos.uploadMultipart(
        occasionId,
        [{ file, fileName: file.name }],
        { autoIndex }
      );
      if (batch.errors.length > 0 && batch.uploaded.length === 0) {
        throw new Error(`${file.name}: ${batch.errors[0].error}`);
      }
      for (const uploaded of batch.uploaded) {
        onPhotoUploaded(uploaded, file, batch.mediaToken);
      }
    },
    [autoIndex, occasionId, onPhotoUploaded]
  );

  const onDrop = useCallback(
    async (acceptedFiles: File[]) => {
      if (acceptedFiles.length === 0) return;

      setUploading(true);
      setTotalQueued(acceptedFiles.length);
      setCompletedCount(0);
      setFailedCount(0);
      setErrors([]);
      setLastSummary(null);

      let cursor = 0;
      let okCount = 0;
      let errCount = 0;
      const errList: string[] = [];

      const worker = async () => {
        while (cursor < acceptedFiles.length) {
          const file = acceptedFiles[cursor++];
          try {
            await uploadSingleFile(file);
            okCount += 1;
            setCompletedCount((c) => c + 1);
          } catch (err) {
            errCount += 1;
            setFailedCount((c) => c + 1);
            errList.push(err instanceof Error ? err.message : `${file.name}: upload failed`);
          }
        }
      };

      const concurrency = Math.min(3, acceptedFiles.length);
      await Promise.all(Array.from({ length: concurrency }, () => worker()));

      setErrors(errList);
      setUploading(false);
      setLastSummary(
        `Uploaded ${okCount} photo${okCount === 1 ? '' : 's'}${
          errCount > 0 ? ` (${errCount} failed)` : ''
        }.`
      );
      onUploadBatchFinished();
    },
    [onUploadBatchFinished, uploadSingleFile]
  );

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    onDrop,
    accept: { 'image/*': ['.jpg', '.jpeg', '.png', '.webp', '.heic', '.avif'] },
    multiple: true,
    disabled: uploading,
  });

  const progressPct =
    totalQueued > 0
      ? Math.min(100, Math.round(((completedCount + failedCount) / totalQueued) * 100))
      : 0;

  if (compact && !isDragActive) {
    return (
      <div className="space-y-2.5">
        <div
          {...getRootProps()}
          className={`surface-card px-4 py-3 flex flex-wrap items-center justify-between gap-3 cursor-pointer transition-colors hover:border-neutral-300 ${
            uploading ? 'opacity-85 pointer-events-none' : ''
          }`}
        >
          <input {...getInputProps()} />
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                open();
              }}
              disabled={uploading}
              className="btn-primary text-xs py-1.5 px-3"
            >
              <Upload className="w-3.5 h-3.5" />
              {uploading
                ? `Uploading ${completedCount + failedCount}/${totalQueued} (${progressPct}%)`
                : 'Add photos'}
            </button>
            <span className="text-xs text-neutral-500 hidden sm:inline">
              or drag &amp; drop JPEG, PNG, WebP, HEIC, AVIF anywhere here
            </span>
          </div>

          <label
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-2 text-xs font-medium text-neutral-700 cursor-pointer select-none"
          >
            <input
              type="checkbox"
              checked={autoIndex}
              onChange={(e) => onAutoIndexChange(e.target.checked)}
              className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900"
            />
            <span>Auto-index faces after upload</span>
          </label>
        </div>

        {uploading && (
          <div className="h-1 rounded-full bg-stone-200 overflow-hidden">
            <div
              className="h-full bg-neutral-900 rounded-full transition-all duration-200"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}

        {lastSummary && (
          <div className="flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50/90 border border-emerald-200/90 rounded-lg px-3.5 py-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            <span className="tabular-nums font-medium">{lastSummary}</span>
          </div>
        )}

        {errors.length > 0 && (
          <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2 space-y-1">
            {errors.slice(0, 5).map((msg, i) => (
              <p key={i}>{msg}</p>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="surface-card p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="inline-flex items-center gap-2 text-xs font-medium text-neutral-800 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={autoIndex}
            onChange={(e) => onAutoIndexChange(e.target.checked)}
            className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900"
          />
          <Sparkles className="w-3.5 h-3.5 text-accent" />
          <span>Index faces in cloud background queue right after each upload</span>
        </label>
        <span className="badge-mono text-[11px] text-neutral-500">
          Direct upload (all scenes accepted)
        </span>
      </div>

      <div
        {...getRootProps()}
        className={`border-2 border-dashed rounded-xl p-7 sm:p-8 text-center transition-all duration-150 cursor-pointer ${
          isDragActive
            ? 'border-neutral-900 bg-stone-100/80'
            : 'border-neutral-200 hover:border-neutral-400 bg-stone-50/40'
        } ${uploading ? 'opacity-80 pointer-events-none' : ''}`}
      >
        <input {...getInputProps()} />
        <div className="w-10 h-10 rounded-xl bg-white border border-neutral-200/90 mx-auto mb-3 flex items-center justify-center text-neutral-500 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <CloudUpload className="w-5 h-5" />
        </div>
        <p className="text-sm font-medium text-neutral-900 tabular-nums">
          {uploading
            ? `Uploading ${completedCount + failedCount} of ${totalQueued} photos (${progressPct}%)...`
            : 'Drag & drop full-resolution event photos, or click to select'}
        </p>
        <p className="text-xs text-neutral-500 mt-1 font-mono tabular-nums">
          JPEG, PNG, WebP, HEIC, AVIF up to 50 MB each
        </p>
        {uploading && (
          <div className="max-w-xs mx-auto mt-3 h-1.5 rounded-full bg-stone-200 overflow-hidden">
            <div
              className="h-full bg-neutral-900 rounded-full transition-all duration-200"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}
      </div>

      {lastSummary && (
        <div className="flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50/90 border border-emerald-200/90 rounded-lg px-3.5 py-2.5">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          <span className="tabular-nums font-medium">{lastSummary}</span>
        </div>
      )}

      {errors.length > 0 && (
        <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5 space-y-1">
          {errors.slice(0, 5).map((msg, i) => (
            <p key={i}>{msg}</p>
          ))}
        </div>
      )}
    </div>
  );
}
