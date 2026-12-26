import { after, NextResponse } from 'next/server'
import { createHash } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { findHrLoginRecords } from '@/lib/login-identity-server'
import { createRecoveryToken, readRecoveryToken, recoverySecret } from '@/lib/password-recovery-server'
import { hashPasswordServer } from '@/lib/auth-server'
import { validateLoginPassword } from '@/lib/loginUsername'
import { loadEmailConfig, sendPlatformEmail } from '@/lib/platform-email'

const accepted = () => NextResponse.json({ ok: true })
const invalid = () => NextResponse.json({ error: 'رابط الاستعادة غير صالح أو منتهي. اطلب رابطًا جديدًا.' }, { status: 400 })
const unavailable = () => NextResponse.json({ error: 'خدمة الاستعادة غير متاحة حاليًا.' }, { status: 503 })

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const secret = recoverySecret()
    const admin = createAdminClient()
    const ip = request.headers.get('x-real-ip') || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
    const reset = typeof body?.token === 'string'
    const limits = [`recovery:ip:${ip}`]
    if (!reset && email.length <= 254) limits.push(`recovery:email:${email}`)
    const results = await Promise.all(limits.map((value, i) => admin.rpc('wathiq_login_limit_hit', {
      p_key: createHash('sha256').update(value).digest('hex'),
      p_max: i ? 3 : 20,
    })))
    if (results.some(result => result.error)) return unavailable()
    if (results.some(result => !result.data)) {
      return reset ? NextResponse.json({ error: 'محاولات كثيرة. حاول لاحقًا.' }, { status: 429 }) : accepted()
    }

    if (reset) {
      const token = body.token.length <= 512 ? readRecoveryToken(body.token) : null
      if (!token) return invalid()
      const password = typeof body.password === 'string' ? body.password : ''
      if (password.length > 128) return NextResponse.json({ error: 'كلمة المرور طويلة جدًا.' }, { status: 400 })
      const validation = validateLoginPassword(password)
      if (!validation.ok) return NextResponse.json({ error: validation.error }, { status: 400 })
      const { data: employee, error } = await admin.from('employees').select('password')
        .eq('id', token.id).eq('is_active', true).maybeSingle()
      if (error) return unavailable()
      const { data: profile, error: profileError } = await admin.from('hr_employees')
        .select('wathiq_login_email').eq('id', token.hrId).maybeSingle()
      if (profileError) return unavailable()
      const email = profile?.wathiq_login_email
      if (!email || !employee?.password || !token.matches(JSON.stringify([employee.password, email]), secret)) return invalid()
      const { data, error: updateError } = await admin.rpc('wathiq_complete_password_recovery', {
        p_employee: token.id, p_hr_employee: token.hrId, p_expected: employee.password, p_email: email,
        p_password: await hashPasswordServer(password),
      })
      if (updateError) return unavailable()
      return data ? accepted() : invalid()
    }

    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return accepted()
    const configured = process.env.WATHIQ_PUBLIC_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL
      && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`)
    if (!configured || !process.env.RESEND_API_KEY) return unavailable()
    const origin = new URL(configured)
    if (origin.protocol !== 'https:') return unavailable()
    const config = await loadEmailConfig(admin)
    if (!config.from_email) return unavailable()

    after(async () => {
      try {
        const profiles = await findHrLoginRecords(admin, email, true)
        if (profiles.length !== 1) return
        const hr = profiles[0]
        const { data: employee, error } = await admin.from('employees').select('id,password')
          .eq('tenant_id', hr.tenant_id).eq('is_active', true)
          .eq(hr.employee_id ? 'id' : 'hr_employee_id', hr.employee_id || hr.id).maybeSingle()
        if (error || !employee?.password) return
        const link = new URL('/reset-password', origin)
        link.hash = createRecoveryToken(employee.id, hr.id, JSON.stringify([employee.password, hr.wathiq_login_email]), secret)
        const result = await sendPlatformEmail({
          to: email, from: config.from_email, subject: 'استعادة كلمة المرور في العضيد',
          html: `<p dir="rtl">استخدم <a href="${link.href}">رابط تعيين كلمة مرور جديدة</a> خلال ٢٠ دقيقة. إذا لم تطلب الاستعادة، تجاهل الرسالة.</p>`,
        })
        if (!result.ok) console.error('[password-recovery] delivery failed')
      } catch {
        console.error('[password-recovery] lookup failed')
      }
    })
    return accepted()
  } catch {
    return unavailable()
  }
}
