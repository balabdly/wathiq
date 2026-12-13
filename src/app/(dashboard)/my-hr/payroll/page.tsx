'use client'

import { useEffect, useState } from 'react'
import { useMyHrEmployee } from '@/hooks/useMyHrEmployee'
import { supabase } from '@/lib/supabase'
import { Banknote, Printer } from 'lucide-react'
import toast from 'react-hot-toast'
import { openPayslipPreview, payslipHtml, type PayslipAmounts } from '@/lib/hrPayslipPrint'

type Payslip = PayslipAmounts & { id: number; month: number; year: number; status: string }

const ARABIC_MONTHS = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر']

export default function MyPayrollPage() {
  const { hrEmployeeId, profile, tenant } = useMyHrEmployee()
  const tenantId = tenant?.id
  const requestKey = tenantId && hrEmployeeId ? `${tenantId}:${hrEmployeeId}` : null
  const [result, setResult] = useState<{ key: string; rows: Payslip[]; error: boolean } | null>(null)
  const loaded = result !== null && result.key === requestKey
  const rows = loaded ? result.rows : []

  useEffect(() => {
    if (!requestKey || !tenantId || !hrEmployeeId) return
    const controller = new AbortController()
    supabase.from('hr_payroll')
      .select('id, month, year, basic_salary, housing_allow, transport_allow, other_allow, overtime_pay, bonuses, gosi_deduction, absence_deduct, other_deduct, gross_salary, net_salary, status')
      .eq('tenant_id', tenantId)
      .eq('employee_id', hrEmployeeId)
      .in('status', ['معتمد', 'مدفوع', 'موافق'])
      .order('year', { ascending: false })
      .order('month', { ascending: false })
      .abortSignal(controller.signal)
      .then(({ data, error }) => {
        if (!controller.signal.aborted) setResult({ key: requestKey, rows: data || [], error: Boolean(error) })
      })
    return () => controller.abort()
  }, [tenantId, hrEmployeeId, requestKey])

  return (
    <div className="space-y-4">
      {!loaded ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '50px' }}>
          <div style={{ width: '32px', height: '32px', border: '3px solid var(--border)', borderTopColor: '#1a56db', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
        </div>
      ) : result.error ? (
        <p role="alert" className="card p-4">تعذر تحميل كشوف الرواتب. أعد تحميل الصفحة للمحاولة مجددًا.</p>
      ) : rows.length === 0 ? (
        <div className="card" style={{ padding: '50px', textAlign: 'center', color: 'var(--text3)' }}>
          <Banknote style={{ width: '40px', height: '40px', margin: '0 auto 10px', opacity: 0.4 }} />
          لا توجد مسيرات رواتب معتمدة حتى الآن
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {rows.map(r => (
            <div key={r.id} className="card" style={{ padding: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <div style={{ fontWeight: 700 }}>{ARABIC_MONTHS[r.month - 1]} {r.year}</div>
                <div className="flex items-center gap-2">
                  <span className="badge badge-green">{r.status}</span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => {
                    if (tenant && profile?.name && !openPayslipPreview(payslipHtml(
                      tenant, profile.name, `${ARABIC_MONTHS[r.month - 1]} ${r.year}`, r.status, r,
                    ))) toast.error('اسمح بالنوافذ المنبثقة لفتح كشف الراتب')
                  }} disabled={!profile?.name}><Printer size={16} /> كشف الراتب</button>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '8px', fontSize: '0.82rem' }}>
                <div><span style={{ color: 'var(--text3)' }}>الأساسي:</span> <strong>{r.basic_salary?.toLocaleString()}</strong></div>
                <div><span style={{ color: 'var(--text3)' }}>البدلات:</span> <strong>{((r.housing_allow ?? 0) + (r.transport_allow ?? 0) + (r.other_allow ?? 0) + (r.overtime_pay ?? 0) + (r.bonuses ?? 0)).toLocaleString()}</strong></div>
                <div><span style={{ color: 'var(--text3)' }}>الخصومات:</span> <strong style={{ color: '#c81e1e' }}>{((r.gosi_deduction ?? 0) + (r.absence_deduct ?? 0) + (r.other_deduct ?? 0)).toLocaleString()}</strong></div>
                <div><span style={{ color: 'var(--text3)' }}>الإجمالي:</span> <strong>{r.gross_salary?.toLocaleString()}</strong></div>
                <div><span style={{ color: 'var(--text3)' }}>الصافي:</span> <strong style={{ color: '#0ea77b', fontSize: '1rem' }}>{r.net_salary?.toLocaleString()} ر.س</strong></div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
