import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import prisma from '@/lib/prisma';
import { authOptions } from '@/lib/auth';
import { getOccasionAccess } from '@/lib/occasion-access';
import { buildSmartAlbums } from '@/lib/smart-albums';

export const dynamic = 'force-dynamic';

/**
 * Smart Albums expose clusters across all event guests, so keep access restricted
 * to the occasion owner and accepted team photographers.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: { code: string } }
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const occasion = await prisma.occasion.findUnique({
      where: { accessCode: params.code },
      select: { id: true },
    });

    if (!occasion) {
      return NextResponse.json({ error: 'Gallery not found' }, { status: 404 });
    }

    const access = await getOccasionAccess(
      occasion.id,
      session.user.id,
      session.user.email
    );
    if (!access) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const albums = await buildSmartAlbums(occasion.id);
    return NextResponse.json(albums);
  } catch (error) {
    console.error('Error loading gallery smart albums:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
