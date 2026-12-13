'use client'

import { useEffect, useState } from 'react'
import { useMyHrEmployee } from '@/hooks/useMyHrEmployee'
import { supabase } from '@/lib/supabase'
import { formatDate } from '@/lib/utils'
import AttendanceHistory from '@/components/hr/AttendanceHistory'
import { Clock } from 'lucide-react'

type Attendance = {
  id: number
  date: string
  status: string
  check_in?: string
  check_out?: string
  hours_worked?: number
  overtime_hours?: number
  notes?: string
}

const STATUS_COLOR: Record<string, string> = {
  'حضور': 'badge-green',
  'غياب': 'badge-red',
  'إجازة': 'badge-blue',
  'مأمورية': 'badge-amber',
  'عطلة': 'badge-gray',
}

export default function MyAttendancePage() {
  const { hrEmployeeId, tenant } = useMyHrEmployee()
  const [punching, setPunching] = useState(false)
  const [notice, setNotice] = useState('')
  const [fault, setFault] = useState('')
  const [revision, setRevision] = useState(0)
  const [history, setHistory] = useState<number | null>(null)
  const [loaded, setLoaded] = useState<{ key: string; rows: Attendance[] } | null>(null)
  const [filterMonth, setFilterMonth] = useState(String(new Date().getMonth() + 1).padStart(2, '0'))
  const [filterYear, setFilterYear] = useState(String(new Date().getFullYear()))

  const tenantId = tenant?.id
  const requestKey = `${tenantId ?? ''}:${hrEmployeeId ?? ''}:${filterYear}-${filterMonth}:${revision}`
  const rows = loaded?.key === requestKey ? loaded.rows : []
  const loading = Boolean(tenantId && hrEmployeeId && loaded?.key !== requestKey)

  useEffect(() => {
    if (!tenantId || !hrEmployeeId) return
    let current = true
    const start = `${filterYear}-${filterMonth}-01`
    const end = new Date(Date.UTC(Number(filterYear), Number(filterMonth), 1)).toISOString().slice(0, 10)
    supabase.from('hr_attendance')
      .select('id, date, status, check_in, check_out, hours_worked, overtime_hours, notes')
      .eq('tenant_id', tenantId)
      .eq('employee_id', hrEmployeeId)
      .gte('date', start)
      .lt('date', end)
      .order('date', { ascending: false })
      .then(({ data }) => {
        if (current) setLoaded({ key: requestKey, rows: data || [] })
      })
    return () => { current = false }
  }, [tenantId, hrEmployeeId, requestKey, filterMonth, filterYear])

  async function punch(action: 'check_in' | 'check_out') {
    if (!tenantId || !hrEmployeeId || punching) return
    setPunching(true); setNotice(''); setFault('')
    try {
      const coords = await new Promise<GeolocationCoordinates | null>(resolve => {
        if (!navigator.geolocation) { resolve(null); return }
        navigator.geolocation.getCurrentPosition(position => resolve(position.coords), () => resolve(null), {
          enableHighAccuracy: false, timeout: 7000, maximumAge: 0,
        })
      })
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
      setRevision(value => value + 1)
      setNotice((action === 'check_in' ? 'تم تسجيل الحضور' : 'تم تسجيل الانصراف') +
        (coords ? ' مع الموقع.' : ' · الموقع غير متاح.'))
    } finally { setPunching(false) }
  }

  const present = rows.filter(r => r.status === 'حضور').length
  const absent = rows.filter(r => r.status === 'غياب').length
  const overtime = rows.reduce((s, r) => s + (r.overtime_hours || 0), 0)

  return (
    <div className="space-y-4">
      {tenantId && hrEmployeeId && <section className="card space-y-3" style={{padding:16}}>
        <h1>الحضور والانصراف</h1>
        <p>يمكنك التسجيل من أي مكان. يُطلب موقع الجهاز وقت التسجيل إذا كان متاحًا.</p>
        <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
          <button className="btn btn-primary" disabled={punching} onClick={()=>void punch('check_in')}>تسجيل الحضور</button>
          <button className="btn btn-secondary" disabled={punching} onClick={()=>void punch('check_out')}>تسجيل الانصراف</button>
        </div>
        {punching&&<p role="status">جاري تسجيل الحركة…</p>}
        {notice&&<p role="status">{notice}</p>}
        {fault&&<p role="alert">{fault}</p>}
      </section>}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        <select value={filterMonth} onChange={e => setFilterMonth(e.target.value)} className="select" style={{ width: 'auto' }}>
          {Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0')).map(m => (
            <option key={m} value={m}>{m}</option>
          ))}
        </select>
        <select value={filterYear} onChange={e => setFilterYear(e.target.value)} className="select" style={{ width: 'auto' }}>
          {Array.from({ length: 5 }, (_, i) => String(new Date().getFullYear() - i)).map(y => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px' }}>
        <div className="card" style={{ padding: '14px', textAlign: 'center' }}>
          <div style={{ fontSize: '1.4rem', fontWeight: 700, color: '#0ea77b' }}>{present}</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text3)' }}>أيام حضور</div>
        </div>
        <div className="card" style={{ padding: '14px', textAlign: 'center' }}>
          <div style={{ fontSize: '1.4rem', fontWeight: 700, color: '#c81e1e' }}>{absent}</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text3)' }}>أيام غياب</div>
        </div>
        <div className="card" style={{ padding: '14px', textAlign: 'center' }}>
          <div style={{ fontSize: '1.4rem', fontWeight: 700, color: '#1a56db' }}>{overtime}</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text3)' }}>ساعات إضافية</div>
        </div>
      </div>

      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '50px' }}>
          <div style={{ width: '32px', height: '32px', border: '3px solid var(--border)', borderTopColor: '#1a56db', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
        </div>
      ) : rows.length === 0 ? (
        <div className="card" style={{ padding: '50px', textAlign: 'center', color: 'var(--text3)' }}>
          <Clock style={{ width: '40px', height: '40px', margin: '0 auto 10px', opacity: 0.4 }} />
          لا توجد سجلات حضور لهذا الشهر
        </div>
      ) : (
        <div className="card" style={{ overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
            <thead>
              <tr style={{ background: 'var(--bg2)' }}>
                {['التاريخ', 'الحالة', 'حضور', 'انصراف', 'الساعات', 'إضافي', 'ملاحظات'].map(h => (
                  <th key={h} style={{ padding: '10px 12px', textAlign: 'right', fontSize: '0.75rem', color: 'var(--text3)' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id} style={{ borderTop: '1px solid var(--bg2)' }}>
                  <td style={{ padding: '10px 12px' }}>{formatDate(r.date)}</td>
                  <td style={{ padding: '10px 12px' }}><span className={`badge ${STATUS_COLOR[r.status] || 'badge-gray'}`}>{r.status}</span></td>
                  <td style={{ padding: '10px 12px' }}>{r.check_in || '—'}</td>
                  <td style={{ padding: '10px 12px' }}>{r.check_out || '—'}</td>
                  <td style={{ padding: '10px 12px', textAlign: 'center' }}>{r.hours_worked ?? '—'}</td>
                  <td style={{ padding: '10px 12px', textAlign: 'center' }}>{r.overtime_hours ?? '—'}</td>
                  <td style={{ padding: '10px 12px', color: 'var(--text3)', fontSize: '0.8rem' }}>{r.notes || '—'} <button className="btn btn-ghost btn-xs" onClick={()=>setHistory(r.id)}>التفاصيل</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {tenantId&&history!==null&&rows.some(row=>row.id===history)&&
        <AttendanceHistory key={history} tenant={tenantId} record={history} onClose={()=>setHistory(null)} />}
    </div>
  )
}
