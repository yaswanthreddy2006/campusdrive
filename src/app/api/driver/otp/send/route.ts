import { NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { sendOtpDevSms } from '@/server/otp/otpDev'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  try {
    const { phone } = await req.json()

    if (!phone) {
      return NextResponse.json(
        { error: 'Mobile number is required.' },
        { status: 400 }
      )
    }

    const cleanPhone = phone.replace(/\D/g, '').slice(-10)
    if (cleanPhone.length < 10) {
      return NextResponse.json(
        { error: 'Please enter a valid 10-digit mobile number.' },
        { status: 400 }
      )
    }

    // Check if a driver has already registered with this mobile number and MPIN
    const existingDriver = await prisma.user.findFirst({
      where: {
        phone: cleanPhone,
        pin: { not: null },
      },
    })

    if (existingDriver) {
      return NextResponse.json(
        {
          error: 'This mobile number is already registered. Please log in using your registered mobile number and MPIN.',
          alreadyRegistered: true,
        },
        { status: 409 }
      )
    }

    const result = await sendOtpDevSms(cleanPhone)

    if (!result.success) {
      return NextResponse.json(
        { error: result.error || 'Failed to send OTP SMS.' },
        { status: 400 }
      )
    }

    return NextResponse.json({
      success: true,
      message: `Verification OTP sent to +91 ${cleanPhone}!`,
      messageId: result.messageId,
    })
  } catch (error: unknown) {
    console.error('Driver send OTP route error:', error)
    return NextResponse.json(
      { error: 'An unexpected error occurred while sending OTP.' },
      { status: 500 }
    )
  }
}
