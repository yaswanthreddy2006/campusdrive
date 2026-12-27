import { NextResponse } from 'next/server'
import { verifyOtpDevCode, createVerificationToken } from '@/server/otp/otpDev'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  try {
    const { phone, code } = await req.json()

    if (!phone) {
      return NextResponse.json(
        { error: 'Mobile number is required.' },
        { status: 400 }
      )
    }

    const cleanPhone = phone.replace(/\D/g, '').slice(-10)
    if (cleanPhone.length < 10) {
      return NextResponse.json(
        { error: 'Invalid mobile number.' },
        { status: 400 }
      )
    }

    if (!code || !code.trim()) {
      return NextResponse.json(
        { error: 'Please enter the OTP verification code.' },
        { status: 400 }
      )
    }

    const result = await verifyOtpDevCode(cleanPhone, code.trim())

    if (!result.success) {
      return NextResponse.json(
        { error: result.error || 'Incorrect OTP code. Please enter the valid code received on your phone.' },
        { status: 400 }
      )
    }

    // Generate signed verification token
    const verificationToken = createVerificationToken(cleanPhone)

    return NextResponse.json({
      success: true,
      verificationToken,
      message: 'Phone number verified successfully!',
    })
  } catch (error: unknown) {
    console.error('Driver verify OTP route error:', error)
    return NextResponse.json(
      { error: 'An unexpected error occurred while verifying OTP.' },
      { status: 500 }
    )
  }
}
