'use client'

import { useState } from 'react'
import { supabase } from '@/lib/supabase'

type Props = {
  tenantId: string
  onRecorded: () => void
}

export default function AttendancePunch({ tenantId, onRecorded }: Props) {
  const [punching, setPunching] = useState(false)
  const [notice, setNotice] = useState('')
  const [fault, setFault] = useState('')

  async function punch(action: 'check_in' | 'check_out') {
    if (punching) return
    setPunching(true)
    setNotice('')
    setFault('')
    try {
      const coords = await new Promise<GeolocationCoordinates | null>(resolve => {
        if (!navigator.geolocation) { resolve(null); return }
        navigator.geolocation.getCurrentPosition(position => resolve(position.coords), () => resolve(null), {
          enableHighAccuracy: false, timeout: 7000, maximumAge: 0,
        })
      }).catch(() => null)
      const { error } = await supabase.rpc('wathiq_self_attendance_punch', {
        p_tenant: tenantId, p_action: action, p_lat: coords?.latitude ?? null,
        p_lon: coords?.longitude ?? null, p_accuracy: coords?.accuracy ?? null,
        p_device: /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) ? 'mobile' : 'desktop',
      })
      if (error) {
        setFault(error.code === '23505' ? 'لديك سجل حضور قائم. سجّل الانصراف أو راجع الموارد البشرية.'
          : error.code === '22023' ? 'لا يوجد حضور مفتوح يمكن تسجيل الانصراف عليه.'
            : error.code === '55000' ? 'الفترة مقفلة بعد اعتماد الرواتب. راجع الموارد البشرية.'
              : 'تعذّر تسجيل الحركة. تحقق من الاتصال وحالة حسابك.')
        return
      }
      onRecorded()
      setNotice((action === 'check_in' ? 'تم تسجيل الحضور' : 'تم تسجيل الانصراف') +
        (coords ? ' مع الموقع.' : ' · الموقع غير متاح.'))
    } catch {
      setFault('تعذّر تسجيل الحركة. تحقق من الاتصال وحالة حسابك.')
    } finally {
      setPunching(false)
    }
  }

  return (
    <section className="card space-y-3" style={{ padding: 16 }}>
      <h2>الحضور والانصراف</h2>
      <p>يمكنك التسجيل من أي مكان. يُطلب موقع الجهاز وقت التسجيل إذا كان متاحًا.</p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-primary" disabled={punching} onClick={() => void punch('check_in')}>تسجيل الحضور</button>
        <button type="button" className="btn btn-secondary" disabled={punching} onClick={() => void punch('check_out')}>تسجيل الانصراف</button>
      </div>
      {punching && <p role="status">جاري تسجيل الحركة…</p>}
      {notice && <p role="status">{notice}</p>}
      {fault && <p role="alert">{fault}</p>}
    </section>
  )
}
