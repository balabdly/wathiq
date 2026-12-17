'use client'

import Link from 'next/link'
import { useState } from 'react'

export default function ResetPasswordPage() {
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState(false)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (saving) return
    if (password !== confirmation) {
      setMessage('كلمتا المرور غير متطابقتين.')
      return
    }
    setSaving(true)
    setMessage('')
    try {
      const response = await fetch('/api/auth/password-recovery', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: window.location.hash.slice(1), password }),
      })
      if (!response.ok) {
        const data = await response.json()
        setMessage(data.error || 'تعذّر تغيير كلمة المرور.')
        return
      }
      window.history.replaceState(null, '', window.location.pathname)
      setDone(true)
    } catch {
      setMessage('تعذّر الاتصال بالخادم. حاول مرة أخرى.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="login-page">
      <section className="login-card" style={{ width: '100%', maxWidth: 420 }}>
        <h1>تعيين كلمة مرور جديدة</h1>
        {done ? <p role="status">تم تغيير كلمة المرور. يمكنك تسجيل الدخول الآن.</p> : (
          <form onSubmit={submit}>
            <div className="form-group">
              <label htmlFor="new-password">كلمة المرور الجديدة</label>
              <input id="new-password" type="password" autoComplete="new-password" required
                minLength={8} maxLength={128} value={password} onChange={event => setPassword(event.target.value)} />
            </div>
            <div className="form-group">
              <label htmlFor="confirm-password">تأكيد كلمة المرور</label>
              <input id="confirm-password" type="password" autoComplete="new-password" required
                value={confirmation} onChange={event => setConfirmation(event.target.value)} />
            </div>
            {message && <p role="alert">{message}</p>}
            <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'جارٍ الحفظ…' : 'حفظ كلمة المرور'}</button>
          </form>
        )}
        <Link href="/login">العودة لتسجيل الدخول</Link>
      </section>
    </main>
  )
}
