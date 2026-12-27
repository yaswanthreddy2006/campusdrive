import { NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { validateVerificationToken } from '@/server/otp/otpDev'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  try {
    const { name, phone, idToken, verificationToken, vehicleName, vehicleNumber, mpin } = await req.json()

    if (!name || !name.trim()) {
      return NextResponse.json(
        { error: 'Driver full name is required.' },
        { status: 400 }
      )
    }

    if (!phone) {
      return NextResponse.json(
        { error: 'Mobile number is required.' },
        { status: 400 }
      )
    }

    const cleanPhone = phone.replace(/\D/g, '').slice(-10)
    if (cleanPhone.length < 10) {
      return NextResponse.json(
        { error: 'Please provide a valid 10-digit mobile number.' },
        { status: 400 }
      )
    }

    const cleanPin = (mpin || '').trim()
    if (!cleanPin || cleanPin.length !== 4 || !/^\d{4}$/.test(cleanPin)) {
      return NextResponse.json(
        { error: 'M-PIN must be exactly 4 digits.' },
        { status: 400 }
      )
    }

    if (!vehicleNumber || !vehicleNumber.trim()) {
      return NextResponse.json(
        { error: 'Vehicle number (e.g., TN-58-KARE-01) is required.' },
        { status: 400 }
      )
    }

    // Verify OTP session token
    const token = verificationToken || idToken
    if (token) {
      const isValid = validateVerificationToken(token, cleanPhone)
      if (!isValid) {
        return NextResponse.json(
          { error: 'Invalid or expired OTP session. Please verify phone again.' },
          { status: 401 }
        )
      }
    } else {
      return NextResponse.json(
        { error: 'Phone verification is required. Please verify phone via OTP.' },
        { status: 401 }
      )
    }

    const formattedVehicleNo = vehicleName?.trim()
      ? `${vehicleName.trim()} (${vehicleNumber.trim().toUpperCase()})`
      : vehicleNumber.trim().toUpperCase()

    const driverEmail = `driver.${cleanPhone}@klu.ac.in`

    // Check if user already exists
    const existingUser = await prisma.user.findFirst({
      where: {
        OR: [{ phone: cleanPhone }, { email: driverEmail }],
      },
      include: {
        vehicle: true,
      },
    })

    // Check if driver has already registered with this mobile number and MPIN
    if (existingUser && existingUser.pin) {
      return NextResponse.json(
        {
          error: 'This mobile number is already registered. Please log in using your registered mobile number and MPIN.',
          alreadyRegistered: true,
        },
        { status: 409 }
      )
    }

    let driverUser

    if (existingUser) {
      // Complete registration for existing placeholder or partial user
      driverUser = await prisma.user.update({
        where: { id: existingUser.id },
        data: {
          name: name.trim(),
          phone: cleanPhone,
          pin: cleanPin,
          role: 'DRIVER',
          driverStatus: 'PENDING',
        },
      })

      // Update or create vehicle
      if (existingUser.vehicle) {
        await prisma.vehicle.update({
          where: { id: existingUser.vehicle.id },
          data: {
            vehicleNumber: formattedVehicleNo,
            isOnline: false,
          },
        })
      } else {
        await prisma.vehicle.create({
          data: {
            vehicleNumber: formattedVehicleNo,
            driverId: existingUser.id,
            capacity: 9,
            availableSeats: 9,
            isOnline: false,
          },
        })
      }
    } else {
      // Create new driver with vehicle
      driverUser = await prisma.user.create({
        data: {
          name: name.trim(),
          email: driverEmail,
          phone: cleanPhone,
          pin: cleanPin,
          role: 'DRIVER',
          driverStatus: 'PENDING',
          vehicle: {
            create: {
              vehicleNumber: formattedVehicleNo,
              capacity: 9,
              availableSeats: 9,
              isOnline: false,
            },
          },
        },
        include: {
          vehicle: true,
        },
      })
    }

    return NextResponse.json({
      success: true,
      message: 'Registration submitted successfully! Awaiting Admin approval.',
      driver: {
        id: driverUser.id,
        name: driverUser.name,
        phone: driverUser.phone,
        driverStatus: 'PENDING',
        vehicleNumber: formattedVehicleNo,
      },
    })
  } catch (error: unknown) {
    if (typeof error === 'object' && error !== null && 'code' in error && (error as { code: string }).code === 'P2002') {
      return NextResponse.json(
        {
          error: 'This mobile number is already registered. Please log in using your registered mobile number and MPIN.',
          alreadyRegistered: true,
        },
        { status: 409 }
      )
    }
    console.error('Driver registration error:', error)
    return NextResponse.json(
      { error: 'Failed to complete driver registration. Please try again.' },
      { status: 500 }
    )
  }
}
