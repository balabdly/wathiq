'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { useStore } from '@/hooks/useStore'
import toast from 'react-hot-toast'
import { syncUserCookie } from '@/lib/authCookie'

export default function LoginPage() {
  const router = useRouter()
  const { setCurrentUser, setTenant, setBranches, setActiveBranch } = useStore()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPass, setShowPass] = useState(false)
  const [loading, setLoading] = useState(false)

  const [recovering, setRecovering] = useState(false)
  const [recoveryEmail, setRecoveryEmail] = useState('')
  const [recoveryMessage, setRecoveryMessage] = useState('')

  async function requestRecovery(event: React.FormEvent) {
    event.preventDefault()
    if (loading) return
    setLoading(true)
    setRecoveryMessage('')
    try {
      const response = await fetch('/api/auth/password-recovery', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: recoveryEmail }),
      })
      const data = await response.json()
      setRecoveryMessage(response.ok
        ? 'إذا كان البريد مرتبطًا بحساب نشط، سيصلك رابط لتعيين كلمة المرور.'
        : data.error || 'تعذّر طلب رابط الاستعادة.')
    } catch {
      setRecoveryMessage('تعذّر الاتصال بالخادم. حاول مرة أخرى.')
    } finally {
      setLoading(false)
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault()
    if (loading) return
    if (!username || !password) return toast.error('يرجى إدخال بيانات الدخول')
    setLoading(true)
    const started = performance.mark('wathiq:login-start').startTime
    let navigating = false
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      })
      const data = await res.json()

      if (!res.ok) {
        toast.error(data.error || 'فشل تسجيل الدخول')
        return
      }

      performance.measure('wathiq:login-api', { start: started })
      const emp = data.employee
      if (!emp) {
        toast.error('بيانات المستخدم غير مكتملة')
        return
      }

      if (!data.session?.access_token || !data.session?.refresh_token) {
        toast.error('تعذر تهيئة جلسة الدخول، يرجى المحاولة مرة أخرى')
        return
      }

      // The successful response has already set the signed dashboard cookie.
      // Load the route while the browser initializes the Supabase session.
      router.prefetch('/dashboard')
      const sessionStarted = performance.now()
      try {
        const { error } = await supabase.auth.setSession({
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token,
        })
        if (error) throw error
      } catch (sessionErr) {
        console.error('setSession failed:', sessionErr)
        toast.error('تعذر تهيئة جلسة الدخول، يرجى المحاولة مرة أخرى')
        return
      }

      performance.measure('wathiq:login-browser-session', { start: sessionStarted })
      setCurrentUser(emp)
      syncUserCookie(emp)
      setTenant(data.tenant)
      setBranches(data.branches || [])

      const userBranch = data.branches?.find((b: { id: string | number }) => String(b.id) === String(emp.branch_id)) || data.branches?.[0]
      if (userBranch) setActiveBranch(userBranch)

      toast.success(`أهلاً ${emp.name} 👋`)
      navigating = true
      performance.mark('wathiq:login-dashboard-navigation')
      router.replace('/dashboard')

    } catch (err) {
      console.error('login error:', err)
      toast.error('تعذّر الاتصال بالخادم — تأكد من إعدادات Vercel')
    }
    finally {
      if (!navigating) {
        performance.clearMarks('wathiq:login-start')
        performance.clearMarks('wathiq:login-dashboard-navigation')
        setLoading(false)
      }
    }
  }

  return (
    <div className="login-page">
      <div style={{ width: '100%', maxWidth: '420px' }} className="fade-in">
        <div className="text-center mb-6">
          <div className="login-logo">
            <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="white" strokeWidth="2">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
            </svg>
          </div>
          <h1 style={{ color: 'white', fontSize: '2rem', fontWeight: 700 }}>العضيد</h1>
          <p style={{ color: 'rgba(255,255,255,0.7)', fontSize: '0.875rem', marginTop: '4px' }}>
            نظام إدارة شركات المقاولات
          </p>
        </div>
        <div className="login-card">
          <h2 className="text-center mb-6" style={{ fontSize: '1.25rem' }}>تسجيل الدخول</h2>
          {recovering ? (
            <form onSubmit={requestRecovery}>
              <div className="form-group">
                <label htmlFor="recovery-email">البريد المسجل في الموارد البشرية</label>
                <input id="recovery-email" type="email" dir="ltr" autoComplete="email" required
                  value={recoveryEmail} onChange={event => setRecoveryEmail(event.target.value)} />
              </div>
              {recoveryMessage && <p role="status">{recoveryMessage}</p>}
              <button type="submit" className="btn btn-primary" disabled={loading}>إرسال رابط الاستعادة</button>
              <button type="button" className="btn btn-ghost" disabled={loading} onClick={() => setRecovering(false)}>العودة للدخول</button>
            </form>
          ) : (
          <form onSubmit={handleLogin}>
            <div className="form-group">
              <label htmlFor="login-identifier">البريد الإلكتروني أو الرقم الوظيفي</label>
              <input id="login-identifier" type="text" value={username} onChange={e => setUsername(e.target.value)}
                placeholder="name@example.com أو 10042" autoComplete="username" autoFocus dir="ltr" inputMode="text" />
              <p style={{ fontSize: '0.72rem', color: '#9ca3af', marginTop: '6px' }}>
                يمكن للحسابات القديمة استخدام اسم الدخول الحالي.
              </p>
            </div>
            <div className="form-group">
              <label>كلمة المرور</label>
              <div className="relative">
                <input type={showPass ? 'text' : 'password'} value={password}
                  onChange={e => setPassword(e.target.value)} placeholder="أدخل كلمة المرور"
                  autoComplete="current-password" style={{ paddingLeft: '40px' }} />
                <button type="button" onClick={() => setShowPass(!showPass)}
                  aria-label={showPass ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  style={{ position: 'absolute', left: '10px', top: '50%',
                    transform: 'translateY(-50%)', background: 'none', border: 'none',
                    padding: '4px', color: '#9ca3af' }}>
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
                    {showPass ? (
                      <>
                        <path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94"/>
                        <path d="M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19"/>
                        <line x1="1" y1="1" x2="23" y2="23"/>
                      </>
                    ) : (
                      <>
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8z"/>
                        <circle cx="12" cy="12" r="3"/>
                      </>
                    )}
                  </svg>
                </button>
              </div>
            </div>
            <button type="submit" disabled={loading} className="btn-primary w-full"
              style={{ justifyContent: 'center', padding: '12px', fontSize: '1rem', marginTop: '8px' }}>
              {loading ? (
                <>
                  <span style={{ width: 18, height: 18, border: '2px solid rgba(255,255,255,0.3)',
                    borderTopColor: 'white', borderRadius: '50%' }} className="animate-spin" />
                  جاري الدخول...
                </>
              ) : 'دخول'}
            </button>
            <button type="button" className="btn btn-ghost" disabled={loading} onClick={() => { setRecovering(true); setRecoveryMessage('') }}>
              نسيت كلمة المرور؟
            </button>
          </form>
          )}
        </div>
        <p className="text-center mt-4" style={{ color: 'rgba(255,255,255,0.4)', fontSize: '0.75rem' }}>
          العضيد © {new Date().getFullYear()} — نظام إدارة شركات المقاولات
        </p>
      </div>
    </div>
  )
}
