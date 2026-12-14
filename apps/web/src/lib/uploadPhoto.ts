import { ApiError, type PhotoPublic } from '@snapshare/api-client';
import { MAX_UPLOAD_BYTES, resolveSupportedPhotoMimeType } from '@snapshare/shared';
import { api } from '@/lib/api';

export interface UploadWebPhotoResult {
  photo: PhotoPublic;
  mediaToken?: string | null;
  usedMultipartFallback: boolean;
}

/**
 * Uploads a single browser `File` to an occasion using presigned direct-to-R2/S3 PUT
 * with transparent fallback to authenticated multipart upload when direct storage isn't enabled.
 */
export async function uploadWebEventPhoto(options: {
  occasionId: string;
  file: File;
  autoIndex: boolean;
  preferMultipart?: boolean;
}): Promise<UploadWebPhotoResult> {
  const { occasionId, file, autoIndex, preferMultipart = false } = options;

  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error(`${file.name}: exceeds 50 MB limit`);
  }

  const contentType = resolveSupportedPhotoMimeType(file.name, file.type) ?? 'image/jpeg';

  if (!preferMultipart) {
    try {
      const presigned = await api.photos.presignUploads(occasionId, [
        {
          fileName: file.name,
          contentType,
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
              contentType,
            },
          ],
          { autoIndex }
        );
        if (completed.uploaded[0]) {
          return {
            photo: completed.uploaded[0],
            mediaToken: completed.mediaToken,
            usedMultipartFallback: false,
          };
        }
      }
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 501)) {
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
  const uploaded = batch.uploaded[0];
  if (!uploaded) {
    throw new Error(`${file.name}: upload returned no photo record`);
  }
  return {
    photo: uploaded,
    mediaToken: batch.mediaToken,
    usedMultipartFallback: true,
  };
}
