import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import prisma from '@/lib/prisma'
import { broadcastRealtimeEvent } from '@/server/realtime/realtime'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  try {
    const cookieStore = cookies()
    const sessionCookie = cookieStore.get('driver_session')

    let driverId: string | null = null
    let vehicleId: string | null = null

    if (sessionCookie?.value) {
      try {
        const parsed = JSON.parse(sessionCookie.value)
        driverId = parsed.id
        vehicleId = parsed.vehicleId
      } catch (err) {
        console.error('Failed to parse driver session during logout:', err)
      }
    }

    // Also check if payload has driverId/vehicleId
    try {
      const body = await req.json().catch(() => null)
      if (body) {
        if (body.driverId) driverId = body.driverId
        if (body.vehicleId) vehicleId = body.vehicleId
      }
    } catch {
      // Body parsing optional
    }

    if (driverId || vehicleId) {
      let vehicle = null
      if (vehicleId) {
        vehicle = await prisma.vehicle.findUnique({
          where: { id: vehicleId },
          include: { driver: true },
        })
      }
      if (!vehicle && driverId) {
        vehicle = await prisma.vehicle.findUnique({
          where: { driverId },
          include: { driver: true },
        })
      }

      if (vehicle) {
        const updatedVehicle = await prisma.vehicle.update({
          where: { id: vehicle.id },
          data: {
            isOnline: false,
            lastGpsUpdate: new Date(),
          },
          include: {
            driver: {
              select: {
                name: true,
                phone: true,
              },
            },
          },
        })

        // Instant real-time broadcast to students that this driver is OFFLINE
        broadcastRealtimeEvent('shuttles_gps', 'shuttle_moved', updatedVehicle)
        broadcastRealtimeEvent('shuttles_gps', 'duty_status_changed', {
          vehicleId: updatedVehicle.id,
          isOnline: false,
          vehicle: updatedVehicle,
        })
        broadcastRealtimeEvent(`vehicle_${updatedVehicle.id}`, 'shuttle_moved', updatedVehicle)
      }
    }

    cookieStore.delete('driver_session')

    return NextResponse.json({
      success: true,
      message: 'Logged out driver and set vehicle to OFF DUTY successfully.',
    })
  } catch (error) {
    console.error('Error during driver logout:', error)
    const cookieStore = cookies()
    cookieStore.delete('driver_session')
    return NextResponse.json({
      success: true,
      message: 'Driver session cleared.',
    })
  }
}

