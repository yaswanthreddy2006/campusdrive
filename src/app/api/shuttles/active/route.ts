import { NextResponse } from 'next/server'
import prisma from '@/lib/prisma'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    // Heartbeat Staleness Watchdog:
    // If no GPS/heartbeat received in the last 5 minutes (300s),
    // drop vehicle to offline status in database.
    const STALE_CUTOFF_MS = 5 * 60 * 1000
    const staleCutoff = new Date(Date.now() - STALE_CUTOFF_MS)

    await prisma.vehicle.updateMany({
      where: {
        isOnline: true,
        OR: [
          { lastGpsUpdate: { lt: staleCutoff } },
          { lastGpsUpdate: null },
        ],
      },
      data: {
        isOnline: false,
      },
    })

    // Query online vehicles with recent heartbeat and non-rejected driver
    const shuttles = await prisma.vehicle.findMany({
      where: {
        isOnline: true,
        lastGpsUpdate: {
          gte: staleCutoff,
        },
        OR: [
          { driver: { driverStatus: 'APPROVED' } },
          { driver: { driverStatus: { not: 'REJECTED' } } },
        ],
      },
      include: {
        driver: {
          select: {
            name: true,
            phone: true,
          },
        },
      },
      orderBy: {
        lastGpsUpdate: 'desc',
      },
    })

    return NextResponse.json({
      success: true,
      count: shuttles.length,
      shuttles: shuttles || [],
    })
  } catch (error: unknown) {
    console.error('Error fetching active shuttles:', error)
    return NextResponse.json(
      { error: 'Failed to fetch active campus shuttles.' },
      { status: 500 }
    )
  }
}
