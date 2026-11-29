import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import prisma from '@/lib/prisma';
import { deletePhotos } from '@/lib/storage';
import { getOccasionAccess, OccasionRole } from '@/lib/occasion-access';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const rawIds = body.photoIds;

    if (!Array.isArray(rawIds) || rawIds.length === 0) {
      return NextResponse.json({ error: 'photoIds array is required' }, { status: 400 });
    }

    const uniqueIds = Array.from(
      new Set(rawIds.filter((id): id is string => typeof id === 'string' && id.length > 0))
    );

    if (uniqueIds.length === 0) {
      return NextResponse.json({ error: 'No valid photo IDs provided' }, { status: 400 });
    }

    const photos = await prisma.photo.findMany({
      where: { id: { in: uniqueIds } },
      select: {
        id: true,
        occasionId: true,
        uploadedById: true,
        originalPath: true,
        thumbnailPath: true,
      },
    });

    if (photos.length === 0) {
      return NextResponse.json({ error: 'Photos not found' }, { status: 404 });
    }

    // Cache occasion role lookups per occasionId
    const roleCache = new Map<string, OccasionRole | null>();
    const deletable: typeof photos = [];
    let unauthorizedCount = 0;

    for (const photo of photos) {
      if (!roleCache.has(photo.occasionId)) {
        const access = await getOccasionAccess(
          photo.occasionId,
          session.user.id,
          session.user.email
        );
        roleCache.set(photo.occasionId, access?.role ?? null);
      }
      const role = roleCache.get(photo.occasionId);
      const canDelete =
        photo.uploadedById === session.user.id || role === 'OWNER';

      if (canDelete) {
        deletable.push(photo);
      } else {
        unauthorizedCount++;
      }
    }

    if (deletable.length === 0) {
      return NextResponse.json(
        { error: 'You do not have permission to delete the selected photos' },
        { status: 403 }
      );
    }

    await deletePhotos(
      deletable.map((p) => ({
        originalPath: p.originalPath,
        thumbnailPath: p.thumbnailPath,
      }))
    );

    const deletedIds = deletable.map((p) => p.id);
    await prisma.photo.deleteMany({
      where: { id: { in: deletedIds } },
    });

    return NextResponse.json({
      deletedIds,
      deletedCount: deletedIds.length,
      unauthorizedCount,
      message: `Deleted ${deletedIds.length} photo(s)`,
    });
  } catch (error) {
    console.error('Error bulk deleting photos:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
