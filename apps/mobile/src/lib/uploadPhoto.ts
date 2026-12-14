import { ApiError, type PhotoPublic } from '@snapshare/api-client';
import { MAX_UPLOAD_BYTES, resolveSupportedPhotoMimeType } from '@snapshare/shared';
import * as FileSystem from 'expo-file-system/legacy';
import { api } from '@/lib/api';

export interface MobilePhotoAssetInput {
  uri: string;
  fileName: string;
  mimeType?: string | null;
  fileSize?: number;
}

export interface MobileBatchUploadResult {
  uploaded: PhotoPublic[];
  mediaToken?: string | null;
}

/**
 * Uploads one or more local device image assets via presigned R2/S3 PUT URLs,
 * automatically falling back to authenticated multipart API uploads if presigning isn't active.
 */
export async function uploadMobilePhotos(options: {
  occasionId: string;
  assets: MobilePhotoAssetInput[];
  autoIndex?: boolean;
  onProgress?: (statusText: string) => void;
}): Promise<MobileBatchUploadResult> {
  const { occasionId, assets, autoIndex = true, onProgress } = options;
  if (assets.length === 0) {
    return { uploaded: [] };
  }

  const normalized = assets.map((asset, idx) => {
    const fileName = asset.fileName || `photo_${Date.now()}_${idx}.jpg`;
    const contentType = resolveSupportedPhotoMimeType(fileName, asset.mimeType) ?? 'image/jpeg';
    const fileSize = asset.fileSize && asset.fileSize > 0 ? asset.fileSize : 1_000_000;
    if (fileSize > MAX_UPLOAD_BYTES) {
      throw new Error(`${fileName} exceeds the 50 MB upload limit`);
    }
    return {
      uri: asset.uri,
      fileName,
      contentType,
      fileSize,
    };
  });

  try {
    onProgress?.(`Preparing ${normalized.length} photo upload(s)...`);
    const presigned = await api.photos.presignUploads(
      occasionId,
      normalized.map((d) => ({
        fileName: d.fileName,
        contentType: d.contentType,
        fileSize: d.fileSize,
      }))
    );

    const completedItems: Array<{ key: string; fileName: string; contentType: string }> = [];
    for (let i = 0; i < presigned.targets.length; i += 1) {
      const t = presigned.targets[i];
      const src = normalized[i];
      if (!t || !src) continue;
      onProgress?.(`Uploading ${i + 1} / ${presigned.targets.length} to cloud...`);
      const res = await FileSystem.uploadAsync(t.uploadUrl, src.uri, {
        httpMethod: (t.method as 'PUT') || 'PUT',
        uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
        headers: t.headers,
      });
      if (res.status < 200 || res.status >= 300) {
        throw new Error(`Direct upload failed (${res.status})`);
      }
      completedItems.push({
        key: t.key,
        fileName: src.fileName,
        contentType: src.contentType,
      });
    }

    const res = await api.photos.completeUploads(occasionId, completedItems, { autoIndex });
    return { uploaded: res.uploaded, mediaToken: res.mediaToken };
  } catch (err) {
    if (err instanceof ApiError && err.status >= 400 && err.status < 500 && err.status !== 404) {
      throw err;
    }
  }

  const allUploaded: PhotoPublic[] = [];
  let mediaToken: string | null | undefined;
  for (let i = 0; i < normalized.length; i += 1) {
    const d = normalized[i];
    onProgress?.(`Uploading ${i + 1} / ${normalized.length}...`);
    const batch = await api.photos.uploadMultipart(
      occasionId,
      [
        {
          file: { uri: d.uri, name: d.fileName, type: d.contentType },
          fileName: d.fileName,
        },
      ],
      { autoIndex }
    );
    allUploaded.push(...batch.uploaded);
    if (batch.mediaToken) mediaToken = batch.mediaToken;
  }

  return { uploaded: allUploaded, mediaToken };
}
