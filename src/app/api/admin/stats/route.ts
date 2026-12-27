import { NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/server/auth/authOptions'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const session = await getServerSession(authOptions)
    const userEmail = session?.user?.email?.toLowerCase().trim()
    const userRole = session?.user?.role

    if (!session || (!userEmail || (userEmail !== 'yaswanthputluru@gmail.com' && userRole !== 'ADMIN'))) {
      return NextResponse.json(
        { error: 'Unauthorized. Admin credentials (yaswanthputluru@gmail.com) required.' },
        { status: 401 }
      )
    }
    // 1. Total Completed Rides
    const totalCompletedRides = await prisma.booking.count({
      where: { status: 'COMPLETED' },
    })

    // 2. Daily Total Revenue Collected (₹)
    const today = new Date()
    today.setHours(0, 0, 0, 0)

    const dailyRevenueResult = await prisma.booking.aggregate({
      where: {
        paymentStatus: 'PAID',
        createdAt: { gte: today },
      },
      _sum: {
        fareAmount: true,
      },
    })
    const dailyTotalRevenue = dailyRevenueResult._sum.fareAmount || 0

    // Telemetry Watchdog: vehicles with no GPS update in last 5 minutes drop to offline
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
      data: { isOnline: false },
    })

    // 3. Total Active Autos on Duty (strictly isOnline: true and telemetry within 5 mins)
    const totalActiveAutosOnDuty = await prisma.vehicle.count({
      where: {
        isOnline: true,
        lastGpsUpdate: { gte: staleCutoff },
      },
    })

    // 4. Overall Campus Seat Capacity & Utilization
    const allVehicles = await prisma.vehicle.findMany({
      include: { driver: true },
    })
    const totalFleetCapacity = allVehicles.reduce((sum, v) => sum + v.capacity, 0)

    const activeVehicles = allVehicles.filter(
      (v) => v.isOnline && v.lastGpsUpdate && v.lastGpsUpdate >= staleCutoff
    )

    let totalActiveCapacity = 0
    let totalAvailableSeats = 0
    let totalOccupiedSeats = 0

    activeVehicles.forEach((v) => {
      totalActiveCapacity += v.capacity
      totalAvailableSeats += v.availableSeats
      totalOccupiedSeats += Math.max(0, v.capacity - v.availableSeats)
    })

    const seatUtilizationPercent =
      totalActiveCapacity > 0 ? Math.round((totalOccupiedSeats / totalActiveCapacity) * 100) : 0

    // 5. Total Active Bookings & Passenger Counts
    const activeBookingsCount = await prisma.booking.count({
      where: {
        status: {
          in: ['REQUESTED', 'ACCEPTED', 'RESERVED', 'BOARDED'],
        },
      },
    })

    const activePassengersResult = await prisma.booking.aggregate({
      where: {
        status: {
          in: ['REQUESTED', 'ACCEPTED', 'RESERVED', 'BOARDED'],
        },
      },
      _sum: {
        seatsBooked: true,
      },
    })
    const totalActivePassengers = activePassengersResult._sum.seatsBooked || 0

    const boardedPassengersResult = await prisma.booking.aggregate({
      where: {
        status: 'BOARDED',
      },
      _sum: {
        seatsBooked: true,
      },
    })
    const totalBoardedPassengers = boardedPassengersResult._sum.seatsBooked || 0

    // 6. Driver Availability Metrics
    const totalApprovedDrivers = await prisma.user.count({
      where: {
        role: 'DRIVER',
        driverStatus: 'APPROVED',
      },
    })

    // 7. Live Fleet Status
    const liveFleet = await prisma.vehicle.findMany({
      orderBy: { isOnline: 'desc' },
      include: {
        driver: {
          select: {
            name: true,
            email: true,
            phone: true,
          },
        },
      },
    })

    // 6. Comprehensive Ride Logs Table
    const rideLogs = await prisma.booking.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        student: {
          select: {
            name: true,
            email: true,
            registerNum: true,
          },
        },
        pickup: true,
        drop: true,
        vehicle: {
          select: {
            vehicleNumber: true,
          },
        },
      },
    })

    // 7. Pending Drivers awaiting verification
    const pendingDrivers = await prisma.user.findMany({
      where: {
        role: 'DRIVER',
        driverStatus: 'PENDING',
      },
      orderBy: { createdAt: 'desc' },
      include: {
        vehicle: true,
      },
    })

    // 8. All Registered Drivers Directory (Name, Phone, Duty Status, Vehicle, Approval Status)
    const allDrivers = await prisma.user.findMany({
      where: {
        role: 'DRIVER',
      },
      orderBy: { createdAt: 'desc' },
      include: {
        vehicle: true,
      },
    })

    return NextResponse.json({
      success: true,
      metrics: {
        totalCompletedRides,
        dailyTotalRevenue,
        totalActiveAutosOnDuty,
        seatUtilizationPercent,
        pendingDriversCount: pendingDrivers.length,
        totalActiveBookings: activeBookingsCount,
        totalActivePassengers,
        totalBoardedPassengers,
        totalFleetCapacity,
        totalActiveCapacity,
        totalAvailableSeats,
        totalApprovedDrivers,
      },
      liveFleet,
      pendingDrivers,
      allDrivers,
      rideLogs,
    })
  } catch (error: unknown) {
    console.error('Error fetching admin stats:', error)
    return NextResponse.json(
      { error: 'Failed to fetch admin analytics data.' },
      { status: 500 }
    )
  }
}
