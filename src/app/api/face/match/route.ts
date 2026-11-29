import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { recordViewEvent } from '@/lib/analytics';
import { signPhotoToken } from '@/lib/access-token';
import {
  distanceToConfidence,
  euclideanDistance,
  FACE_MATCH_THRESHOLDS,
  isValidFaceNetVector,
  MatchSensitivity,
} from '@/lib/face-vector';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const contentType = request.headers.get('content-type') || '';
    let accessCode = '';
    let selfieDescriptor: number[] | null = null;
    let sensitivity: MatchSensitivity = 'balanced';

    if (contentType.includes('application/json')) {
      const body = await request.json();
      accessCode = body.accessCode;
      if (isValidFaceNetVector(body.descriptor)) {
        selfieDescriptor = body.descriptor;
      }
      if (body.sensitivity && body.sensitivity in FACE_MATCH_THRESHOLDS) {
        sensitivity = body.sensitivity as MatchSensitivity;
      }
    } else {
      const formData = await request.formData();
      accessCode = formData.get('accessCode') as string;
      const descriptorJson = formData.get('descriptor') as string;
      const rawSens = formData.get('sensitivity') as string;

      if (rawSens && rawSens in FACE_MATCH_THRESHOLDS) {
        sensitivity = rawSens as MatchSensitivity;
      }

      if (descriptorJson) {
        try {
          const parsed = JSON.parse(descriptorJson);
          if (isValidFaceNetVector(parsed)) {
            selfieDescriptor = parsed;
          }
        } catch {
          /* ignore */
        }
      }
    }

    if (!accessCode) {
      return NextResponse.json({ error: 'Access code is required' }, { status: 400 });
    }

    if (!selfieDescriptor) {
      return NextResponse.json(
        {
          error:
            'No valid face embedding extracted from the selfie. Retake facing the camera or upload a clear portrait.',
        },
        { status: 400 }
      );
    }

    const occasion = await prisma.occasion.findUnique({
      where: { accessCode },
    });

    if (!occasion) {
      return NextResponse.json({ error: 'Occasion not found' }, { status: 404 });
    }

    if (!occasion.isActive) {
      return NextResponse.json(
        { error: 'This gallery is no longer active' },
        { status: 403 }
      );
    }

    const [storedDescriptors, unindexedCount] = await Promise.all([
      prisma.faceDescriptor.findMany({
        where: {
          photo: { occasionId: occasion.id },
        },
        select: {
          photoId: true,
          descriptor: true,
        },
      }),
      prisma.photo.count({
        where: {
          occasionId: occasion.id,
          faceProcessed: false,
        },
      }),
    ]);

    const threshold = FACE_MATCH_THRESHOLDS[sensitivity];
    const photoBestDistance = new Map<string, number>();
    let validFaceCount = 0;
    let skippedLegacy = 0;

    for (const stored of storedDescriptors) {
      try {
        const storedVec = JSON.parse(stored.descriptor);
        if (!isValidFaceNetVector(storedVec)) {
          skippedLegacy++;
          continue;
        }
        validFaceCount++;

        const dist = euclideanDistance(selfieDescriptor, storedVec);
        if (dist <= threshold) {
          const existing = photoBestDistance.get(stored.photoId);
          if (existing === undefined || dist < existing) {
            photoBestDistance.set(stored.photoId, dist);
          }
        }
      } catch (err) {
        console.error('Error parsing stored descriptor:', err);
      }
    }

    const matchedPhotoIds = Array.from(photoBestDistance.keys());

    const matchedPhotos = await prisma.photo.findMany({
      where: {
        id: { in: matchedPhotoIds },
      },
      include: {
        uploadedBy: { select: { name: true } },
      },
    });

    matchedPhotos.sort((a, b) => {
      const distA = photoBestDistance.get(a.id) ?? Infinity;
      const distB = photoBestDistance.get(b.id) ?? Infinity;
      return distA - distB;
    });

    const matchesWithScore = matchedPhotos.map((p) => {
      const dist = photoBestDistance.get(p.id) ?? 1;
      return {
        ...p,
        matchDistance: Number(dist.toFixed(3)),
        matchConfidence: distanceToConfidence(dist),
      };
    });

    await recordViewEvent({
      occasionId: occasion.id,
      eventType: 'FACE_MATCH',
      request,
    });

    const matchToken =
      matchedPhotoIds.length > 0
        ? signPhotoToken({ occasionId: occasion.id, photoIds: matchedPhotoIds })
        : null;

    return NextResponse.json({
      matches: matchesWithScore,
      matchToken,
      totalPhotos: storedDescriptors.length,
      matchCount: matchesWithScore.length,
      diagnostics: {
        sensitivity,
        threshold,
        scannedFaces: validFaceCount,
        skippedLegacy,
        unindexedPhotos: unindexedCount,
      },
    });
  } catch (error) {
    console.error('Face match error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
