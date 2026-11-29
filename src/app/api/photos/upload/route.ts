import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import prisma from '@/lib/prisma';
import { savePhoto } from '@/lib/storage';
import { getOccasionAccess } from '@/lib/occasion-access';
import { isValidFaceNetVector } from '@/lib/face-vector';

const MAX_FILE_SIZE = parseInt(process.env.MAX_FILE_SIZE || '52428800'); // 50MB

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const formData = await request.formData();
    const occasionId = formData.get('occasionId') as string;
    const files = formData.getAll('photos') as File[];

    if (!occasionId) {
      return NextResponse.json({ error: 'Occasion ID is required' }, { status: 400 });
    }

    if (files.length === 0) {
      return NextResponse.json({ error: 'No files provided' }, { status: 400 });
    }

    const access = await getOccasionAccess(occasionId, session.user.id, session.user.email);
    if (!access) {
      return NextResponse.json({ error: 'Occasion not found' }, { status: 404 });
    }

    const uploadedPhotos = [];
    const errors = [];

    for (const file of files) {
      try {
        if (file.size > MAX_FILE_SIZE) {
          errors.push({ file: file.name, error: 'File too large (max 50MB)' });
          continue;
        }

        const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/tiff'];
        if (!allowedTypes.includes(file.type)) {
          errors.push({ file: file.name, error: 'Unsupported file type' });
          continue;
        }

        const buffer = Buffer.from(await file.arrayBuffer());
        const photoData = await savePhoto(buffer, file.name, file.type);

        const photo = await prisma.photo.create({
          data: {
            fileName: photoData.fileName,
            originalPath: photoData.originalPath,
            thumbnailPath: photoData.thumbnailPath,
            fileSize: photoData.fileSize,
            mimeType: file.type,
            width: photoData.width,
            height: photoData.height,
            occasionId,
            uploadedById: session.user.id,
          },
        });

        const clientFacesJson = (formData.get(`faces_${file.name}`) || formData.get('faces')) as string;

        if (clientFacesJson) {
          try {
            const faces = JSON.parse(clientFacesJson);
            if (Array.isArray(faces)) {
              const validFaces = faces.filter((f: any) =>
                isValidFaceNetVector(f?.descriptor)
              );

              if (validFaces.length > 0) {
                await prisma.faceDescriptor.createMany({
                  data: validFaces.map((face: any) => ({
                    descriptor: JSON.stringify(face.descriptor),
                    x: Number(face.box?.x ?? 0),
                    y: Number(face.box?.y ?? 0),
                    width: Number(face.box?.width ?? 0),
                    height: Number(face.box?.height ?? 0),
                    photoId: photo.id,
                  })),
                });
              }

              await prisma.photo.update({
                where: { id: photo.id },
                data: { faceProcessed: true },
              });
            }
          } catch (err) {
            console.error('Failed to save client faces:', err);
          }
        }
        // If browser face extraction wasn't sent, leave faceProcessed=false so
        // the photographer can re-index with SSD MobileNet instead of storing RGB heuristics.

        uploadedPhotos.push(photo);
      } catch (error) {
        console.error(`Error uploading ${file.name}:`, error);
        errors.push({ file: file.name, error: 'Upload failed' });
      }
    }

    return NextResponse.json({
      uploaded: uploadedPhotos,
      errors,
      message: `${uploadedPhotos.length} photo(s) uploaded successfully`,
    });
  } catch (error) {
    console.error('Upload error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
