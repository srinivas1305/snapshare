import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import prisma from '@/lib/prisma';
import { authOptions } from '@/lib/auth';
import { getOccasionAccess } from '@/lib/occasion-access';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  { params }: { params: { code: string } }
) {
  try {
    const { searchParams } = new URL(request.url);
    const mode = searchParams.get('mode');
    const afterParam = searchParams.get('after');
    const afterDate = afterParam ? new Date(afterParam) : null;

    const occasion = await prisma.occasion.findUnique({
      where: { accessCode: params.code },
      include: {
        user: { select: { name: true } },
        _count: { select: { photos: true } },
      },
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

    const indexedCount = await prisma.photo.count({
      where: { occasionId: occasion.id, faceProcessed: true },
    });

    // Guests only view & download photos matched via face detection;
    // full photo arrays are exposed only to Live Slideshow when enabled (or to the team).
    let slideshowPhotos: Array<any> = [];
    if (mode === 'slideshow') {
      let allowedSlideshow = occasion.slideshowEnabled;
      if (!allowedSlideshow) {
        const session = await getServerSession(authOptions);
        if (session?.user) {
          const access = await getOccasionAccess(
            occasion.id,
            session.user.id,
            session.user.email
          );
          allowedSlideshow = Boolean(access);
        }
      }

      if (!allowedSlideshow) {
        return NextResponse.json(
          { error: 'Live slideshow is disabled for this occasion' },
          { status: 403 }
        );
      }

      slideshowPhotos = await prisma.photo.findMany({
        where: {
          occasionId: occasion.id,
          ...(afterDate && !isNaN(afterDate.getTime())
            ? { createdAt: { gt: afterDate } }
            : {}),
        },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          fileName: true,
          thumbnailPath: true,
          originalPath: true,
          fileSize: true,
          mimeType: true,
          width: true,
          height: true,
          createdAt: true,
          uploadedBy: { select: { name: true } },
        },
      });
    }

    return NextResponse.json({
      id: occasion.id,
      name: occasion.name,
      description: occasion.description,
      date: occasion.date,
      accessCode: occasion.accessCode,
      photographerName: occasion.brandName || occasion.user.name,
      brandName: occasion.brandName,
      accentColor: occasion.accentColor || '#18181b',
      logoUrl: occasion.logoUrl,
      photographerBio: occasion.photographerBio,
      slideshowEnabled: occasion.slideshowEnabled,
      slideshowInterval: occasion.slideshowInterval || 5,
      photoCount: occasion._count.photos,
      indexedCount,
      photos: slideshowPhotos,
    });
  } catch (error) {
    console.error('Error fetching gallery:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
