import { after, NextResponse } from 'next/server'
import { createHmac, createHash } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { exactLoginPattern, findHrLoginRecords, normalizeLoginIdentifier } from '@/lib/login-identity-server'
import { createAdminClient } from '@/lib/supabase/admin'
import { assertTenantLoginAllowed } from '@/lib/super-admin-auth'
import {
  authEmailForEmployee,
  ensureAuthUser,
  hashPasswordServer,
  supabaseAuthPassword,
  verifyPasswordServer,
} from '@/lib/auth-server'

// Keep the sequential authentication requests near the Supabase database.
export const preferredRegion = 'syd1'

function createAnonClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) throw new Error('NEXT_PUBLIC_SUPABASE keys غير مضبوطة')
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

export async function POST(request: Request) {
  const timings: string[] = []
  const started = performance.now()
  let lastStage = started

  function recordTiming(name: string) {
    const now = performance.now()
    timings.push(`${name};dur=${(now - lastStage).toFixed(1)}`)
    lastStage = now
  }

  try {
    const body = await request.json()
    const username = typeof body?.username === 'string' ? body.username : ''
    const password = typeof body?.password === 'string' ? body.password : ''
    if (username.length > 128 || password.length > 1024) {
      return NextResponse.json({ error: 'بيانات الدخول غير صحيحة' }, { status: 400 })
    }
    if (!username?.trim() || !password) {
      return NextResponse.json({ error: 'يرجى إدخال بيانات الدخول' }, { status: 400 })
    }

    const identifier = normalizeLoginIdentifier(username)
    const secret = process.env.WATHIQ_SESSION_SECRET
    if (!secret || Buffer.byteLength(secret, 'utf8') < 32) {
      console.error('[auth/login] WATHIQ_SESSION_SECRET is not configured')
      return NextResponse.json({ error: 'إعدادات جلسة الدخول غير مكتملة' }, { status: 503 })
    }

    const ip = request.headers.get('x-real-ip') || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
    // Centralized, atomic limit shared by all Vercel instances.
    // Count attempts before credential verification, so failures cannot race past the limit.
    const admin = createAdminClient()
    const key = (value: string) => createHash('sha256').update(value).digest('hex')
    const accountKey = key('account:' + ip + ':' + identifier)
    const ipKey = key('ip:' + ip)
    const { data: reservation, error: limitError } = await admin.rpc('wathiq_reserve_login_attempt', {
      p_account: accountKey, p_ip: ipKey,
    }).single<{ account_window: string; ip_window: string; retry_after: number }>()
    recordTiming('rate_limit')
    if (limitError || !reservation) {
      console.error('[auth/login] centralized rate limiter unavailable')
      return NextResponse.json({ error: 'تعذّر التحقق من حماية تسجيل الدخول، حاول لاحقًا' }, { status: 503 })
    }
    if (reservation.retry_after > 0) {
      const minutes = Math.ceil(reservation.retry_after / 60)
      return NextResponse.json({ error: `محاولات كثيرة. الدقائق المتبقية: ${minutes}` }, {
        status: 429, headers: { 'Retry-After': String(reservation.retry_after) },
      })
    }

    const byEmail = identifier.includes('@')
    const [{ data: direct, error: lookupError }, hrRecords, legacy] = await Promise.all([
      admin.from('employees').select('*')
        .ilike(byEmail ? 'email' : 'username', exactLoginPattern(identifier)).limit(21),
      findHrLoginRecords(admin, identifier, byEmail),
      byEmail ? admin.from('employees').select('*').ilike('username', exactLoginPattern(identifier)).limit(21) : null,
    ])
    if (hrRecords.length > 20 || (direct?.length ?? 0) > 20 || (legacy?.data?.length ?? 0) > 20) {
      return NextResponse.json({ error: 'بيانات الدخول غير صحيحة' }, { status: 401 })
    }

    if (legacy?.error) throw legacy.error
    const candidates = direct || []
    for (const account of legacy?.data || []) {
      if (!candidates.some(candidate => candidate.id === account.id)) candidates.push(account)
    }
    if (hrRecords.length) {
      const filters = hrRecords.map(hr => hr.employee_id
        ? `and(id.eq.${hr.employee_id},tenant_id.eq.${hr.tenant_id})`
        : `and(hr_employee_id.eq.${hr.id},tenant_id.eq.${hr.tenant_id})`)
      const { data, error } = await admin.from('employees').select('*').or(filters.join(',')).limit(21)
      if (error) throw error
      if ((data?.length ?? 0) > 20) {
        return NextResponse.json({ error: 'بيانات الدخول غير صحيحة' }, { status: 401 })
      }
      for (const account of data || []) {
        if (!candidates.some(candidate => candidate.id === account.id)) candidates.push(account)
      }
    }

    recordTiming('employee_lookup')
    if (lookupError) {
      console.error('[auth/login] lookup', lookupError)
      return NextResponse.json({ error: 'خطأ في الاتصال بقاعدة البيانات' }, { status: 500 })
    }
    if (!candidates?.length) {
      return NextResponse.json({ error: 'بيانات الدخول غير صحيحة' }, { status: 401 })
    }

    let emp: NonNullable<typeof candidates>[number] | null = null
    let needsUpgrade = false
    for (const e of candidates) {
      const result = await verifyPasswordServer(password, e.password)
      if (result.valid) {
        if (emp) return NextResponse.json({ error: 'تعذّر تحديد الحساب. استخدم بريدك الوظيفي أو تواصل مع الإدارة.' }, { status: 401 })
        emp = e
        needsUpgrade = result.needsUpgrade
      }
    }

    if (!emp) {
      return NextResponse.json({ error: 'بيانات الدخول غير صحيحة' }, { status: 401 })
    }
    if (!emp.is_active) {
      return NextResponse.json({ error: 'هذا الحساب معطّل' }, { status: 403 })
    }

    recordTiming('password_check')
    const branchesRequest = Promise.resolve(admin.from('branches').select('*').eq('tenant_id', emp.tenant_id).order('id'))
    const { data: tenant, error: tenantError } = await admin.from('tenants').select('*').eq('id', emp.tenant_id).single()

    recordTiming('tenant_check')
    if (tenantError || !tenant) {
      console.error('[auth/login] tenant', tenantError)
      return NextResponse.json({ error: 'تعذّر التحقق من بيانات الشركة' }, { status: 500 })
    }

    const tenantCheck = assertTenantLoginAllowed(tenant)
    if (!tenantCheck.ok) {
      return NextResponse.json({ error: tenantCheck.error }, { status: tenantCheck.status })
    }

    if (needsUpgrade) {
      const hashed = await hashPasswordServer(password)
      const { data: upgraded, error } = await admin.from('employees').update({ password: hashed })
        .eq('id', emp.id).eq('password', emp.password).select('id').maybeSingle()
      if (error || !upgraded) return NextResponse.json({ error: 'أعد محاولة تسجيل الدخول' }, { status: 401 })
      emp.password = hashed
    }

    const authEmail = authEmailForEmployee(emp.id)
    const authPassword = supabaseAuthPassword(emp.id, password)
    const appMeta = {
      tenant_id: String(emp.tenant_id),
      employee_id: emp.id,
      role: emp.role,
    }
    const userMeta = { name: emp.name, username: emp.username }

    const anon = createAnonClient()
    const credentials = { email: authEmail, password: authPassword }
    const [initialSignIn, { data: branches, error: branchesError }] = await Promise.all([
      anon.auth.signInWithPassword(credentials),
      branchesRequest,
    ])
    if (branchesError) throw branchesError
    let signIn = initialSignIn
    const hasExpectedMetadata = (user: typeof signIn.data.user) =>
      user?.app_metadata.tenant_id === appMeta.tenant_id &&
      String(user.app_metadata.employee_id) === String(appMeta.employee_id) &&
      user.app_metadata.role === appMeta.role

    try {
      if (signIn.error?.code === 'invalid_credentials') {
        // First login or a changed employee password needs provisioning or repair.
        await ensureAuthUser(admin, authEmail, authPassword, appMeta, userMeta)
        signIn = await anon.auth.signInWithPassword(credentials)
      } else if (signIn.data.user && (!hasExpectedMetadata(signIn.data.user) ||
        signIn.data.user.user_metadata.name !== userMeta.name ||
        signIn.data.user.user_metadata.username !== userMeta.username)) {
        const { error } = await admin.auth.admin.updateUserById(signIn.data.user.id, {
          app_metadata: appMeta,
          user_metadata: userMeta,
        })
        if (error) throw error
        signIn = await anon.auth.signInWithPassword(credentials)
      }
    } catch (authErr: unknown) {
      console.error('[auth/login] sync auth user', authErr)
      return NextResponse.json({ error: 'فشل إنشاء جلسة المصادقة' }, { status: 500 })
    }

    recordTiming('auth_session')
    const { data: sessionData, error: signInError } = signIn
    if (signInError || !sessionData.session || !hasExpectedMetadata(sessionData.user)) {
      console.error('[auth/login] signIn', signInError?.code ?? 'missing or inconsistent session')
      return NextResponse.json({ error: 'فشل تسجيل الدخول' }, { status: 500 })
    }

    const employeeId = emp.id
    after(async () => {
      const [{ error: releaseError }, { error }] = await Promise.all([
        admin.rpc('wathiq_release_login_attempt', {
          p_account: accountKey, p_ip: ipKey,
          p_account_window: reservation.account_window, p_ip_window: reservation.ip_window,
        }),
        admin.from('employees').update({ last_login_at: new Date().toISOString() }).eq('id', employeeId),
      ])
      if (releaseError) console.error('[auth/login] rate limit release', releaseError.code)
      if (error) console.error('[auth/login] last login update', error.code)
    })

    const safeEmp = Object.fromEntries(Object.entries(emp).filter(([key]) => key !== 'password'))
    const maxAge = 8 * 60 * 60
    const payload = Buffer.from(JSON.stringify({
      employeeId: emp.id,
      tenantId: String(emp.tenant_id),
      role: emp.role,
      permissions: Array.isArray(emp.permissions) ? emp.permissions : [],
      exp: Date.now() + maxAge * 1000,
    })).toString('base64url')
    const signature = createHmac('sha256', secret).update(payload).digest('base64url')
    const response = NextResponse.json({
      employee: { ...safeEmp, permissions: emp.permissions || [] },
      tenant,
      branches: branches || [],
      session: sessionData.session,
    }, {
      headers: { 'Server-Timing': [...timings, `login;dur=${(performance.now() - started).toFixed(1)}`].join(', ') },
    })
    response.cookies.set('wathiq_access', payload + '.' + signature, {
      httpOnly: true, secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax', path: '/', maxAge,
    })
    return response
  } catch (err) {
    const msg = err instanceof Error ? err.message : ''
    if (msg.includes('SUPABASE_SERVICE_ROLE_KEY')) {
      return NextResponse.json({ error: 'إعدادات الخادم غير مكتملة — أضف SUPABASE_SERVICE_ROLE_KEY في Vercel' }, { status: 500 })
    }
    if (msg.includes('NEXT_PUBLIC_SUPABASE')) {
      return NextResponse.json({ error: 'إعدادات Supabase غير مكتملة في Vercel' }, { status: 500 })
    }
    console.error('[auth/login]', err)
    return NextResponse.json({ error: 'حدث خطأ في الخادم' }, { status: 500 })
  }
}
