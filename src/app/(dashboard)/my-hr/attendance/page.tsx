'use client'

import { useEffect, useState } from 'react'
import { useMyHrEmployee } from '@/hooks/useMyHrEmployee'
import AttendancePunch from '@/components/hr/AttendancePunch'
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

const riyadhDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Riyadh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

function getYesterday() {
  const date = new Date(riyadhDate.format(new Date()) + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() - 1)
  return date.toISOString().slice(0, 10)
}

export default function MyAttendancePage() {
  const { hrEmployeeId, tenant } = useMyHrEmployee()
  const [revision, setRevision] = useState(0)
  const [history, setHistory] = useState<number | null>(null)
  const [loaded, setLoaded] = useState<{ key: string; rows: Attendance[] } | null>(null)
  const [filterMonth, setFilterMonth] = useState(String(new Date().getMonth() + 1).padStart(2, '0'))
  const [filterYear, setFilterYear] = useState(String(new Date().getFullYear()))

  const tenantId = tenant?.id
  const yesterday = getYesterday()
  const yesterdayKey = `${tenantId}:${hrEmployeeId}:${yesterday}:${revision}`
  const [yesterdayResult, setYesterdayResult] = useState<{
    key: string
    notice: string | null
  } | null>(null)

  useEffect(() => {
    if (!tenantId || !hrEmployeeId) return
    let active = true
    supabase.from('hr_attendance')
      .select('status, check_in, check_out')
      .eq('tenant_id', tenantId)
      .eq('employee_id', hrEmployeeId)
      .eq('date', yesterday)
      .then(({ data, error }) => {
        if (!active || error || !data) return
        let notice = null
        if (data.length === 0) {
          notice = 'لا يوجد تسجيل حضور ليوم أمس. إذا كان يوم عمل لك، فأنت مسؤول عن مراجعة سجلك مع الموارد البشرية وفق سياسة الحضور المعتمدة.'
        } else if (data.every(row => !row.check_in && ['حضور', 'غياب'].includes(row.status))) {
          notice = 'لم تسجّل حضورك يوم أمس. أنت مسؤول عن مراجعة سجلك، ويُعالج التسجيل الناقص وفق سياسة الحضور المعتمدة.'
        } else if (data.some(row => row.status === 'حضور' && row.check_in && !row.check_out)
          && !data.some(row => row.check_in && row.check_out)) {
          notice = 'لم تسجّل انصرافك يوم أمس. أنت مسؤول عن مراجعة سجلك، ويُعالج التسجيل الناقص وفق سياسة الحضور المعتمدة.'
        }
        setYesterdayResult({ key: yesterdayKey, notice })
      })
    return () => { active = false }
  }, [tenantId, hrEmployeeId, yesterday, yesterdayKey])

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

  const present = rows.filter(r => r.status === 'حضور').length
  const absent = rows.filter(r => r.status === 'غياب').length
  const overtime = rows.reduce((s, r) => s + (r.overtime_hours || 0), 0)

  return (
    <div className="space-y-4">
      {tenantId && hrEmployeeId && (
        <AttendancePunch
          key={`${tenantId}:${hrEmployeeId}`}
          tenantId={tenantId}
          onRecorded={() => setRevision(value => value + 1)}
        />
      )}
      {yesterdayResult?.key === yesterdayKey && yesterdayResult.notice && (
        <section className="card" style={{ padding: 16 }} role="status">
          <strong>تنبيه سجل أمس · {formatDate(yesterday)}</strong>
          <p>{yesterdayResult.notice}</p>
        </section>
      )}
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
