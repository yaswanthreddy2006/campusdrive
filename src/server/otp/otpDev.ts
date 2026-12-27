import crypto from 'crypto'

const OTP_DEV_API_KEY = process.env.OTP_DEV_API_KEY || '56f8e5b68cbc5e572426cf38558ffe1e'
const OTP_DEV_SENDER_ID = process.env.OTP_DEV_SENDER_ID || 'c008fad1-d160-4645-a7a7-a1a141944547'
const OTP_DEV_TEMPLATE_ID = process.env.OTP_DEV_TEMPLATE_ID || '67fb2105-9007-4e96-afe2-ee16c09303ed'
const SECRET = process.env.NEXTAUTH_SECRET || 'kare-campus-shuttle-dev-secret-key'

/**
 * Format phone number to country code + 10 digits (e.g., "919014761407")
 */
export function formatOtpPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  if (digits.length >= 10) {
    const last10 = digits.slice(-10)
    return `91${last10}`
  }
  return digits
}

/**
 * Send 4-digit verification OTP SMS using otp.dev API
 */
export async function sendOtpDevSms(rawPhone: string): Promise<{ success: boolean; messageId?: string; error?: string }> {
  try {
    const phone = formatOtpPhone(rawPhone)
    if (phone.length < 12) {
      return { success: false, error: 'Please enter a valid 10-digit mobile number.' }
    }

    const res = await fetch('https://api.otp.dev/v1/verifications', {
      method: 'POST',
      headers: {
        'X-OTP-Key': OTP_DEV_API_KEY,
        'accept': 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        data: {
          channel: 'sms',
          sender: OTP_DEV_SENDER_ID,
          phone,
          template: OTP_DEV_TEMPLATE_ID,
          code_length: 4,
        },
      }),
    })

    const data = await res.json()

    if (!res.ok) {
      const errMsg = data.errors?.[0]?.message || data.message || 'Failed to send OTP via SMS.'
      console.error('otp.dev send error:', data)
      return { success: false, error: errMsg }
    }

    return {
      success: true,
      messageId: data.data?.message_id,
    }
  } catch (err: unknown) {
    console.error('sendOtpDevSms error:', err)
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to reach OTP verification service.',
    }
  }
}

/**
 * Verify OTP code entered by driver with otp.dev
 */
export async function verifyOtpDevCode(rawPhone: string, code: string): Promise<{ success: boolean; error?: string }> {
  try {
    const phone = formatOtpPhone(rawPhone)
    const cleanCode = code.trim()

    if (!cleanCode) {
      return { success: false, error: 'Please enter the OTP code.' }
    }

    const url = `https://api.otp.dev/v1/verifications?code=${encodeURIComponent(cleanCode)}&phone=${encodeURIComponent(phone)}`

    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'X-OTP-Key': OTP_DEV_API_KEY,
        'accept': 'application/json',
      },
    })

    const data = await res.json()

    if (!res.ok) {
      const errMsg = data.errors?.[0]?.message || data.message || 'Failed to verify OTP code.'
      return { success: false, error: errMsg }
    }

    // otp.dev returns verification object in data array when valid
    if (Array.isArray(data.data) && data.data.length > 0) {
      return { success: true }
    }

    return {
      success: false,
      error: 'Incorrect OTP code. Please enter the valid code received on your phone.',
    }
  } catch (err: unknown) {
    console.error('verifyOtpDevCode error:', err)
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to verify OTP code.',
    }
  }
}

/**
 * Create a tamper-proof verification token valid for 15 minutes
 */
export function createVerificationToken(rawPhone: string): string {
  const cleanPhone = rawPhone.replace(/\D/g, '').slice(-10)
  const expiresAt = Date.now() + 15 * 60 * 1000 // 15 mins
  const payload = `${cleanPhone}:${expiresAt}`
  const hmac = crypto.createHmac('sha256', SECRET).update(payload).digest('hex')
  return Buffer.from(`${payload}:${hmac}`).toString('base64url')
}

/**
 * Validate a verification token
 */
export function validateVerificationToken(token: string | undefined | null, rawPhone: string): boolean {
  if (!token) return false
  try {
    const cleanPhone = rawPhone.replace(/\D/g, '').slice(-10)
    const decoded = Buffer.from(token, 'base64url').toString('utf-8')
    const [tPhone, expiresAtStr, hmac] = decoded.split(':')
    if (!tPhone || !expiresAtStr || !hmac) return false
    if (tPhone !== cleanPhone) return false

    const expiresAt = parseInt(expiresAtStr, 10)
    if (isNaN(expiresAt) || Date.now() > expiresAt) return false

    const expectedHmac = crypto.createHmac('sha256', SECRET).update(`${tPhone}:${expiresAtStr}`).digest('hex')
    return crypto.timingSafeEqual(Buffer.from(hmac), Buffer.from(expectedHmac))
  } catch {
    return false
  }
}
