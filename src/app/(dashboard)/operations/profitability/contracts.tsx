'use client'

import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

type ContractMargin = {
  contract_id: number | null; contract_name: string; approved_revenue: number; payroll: number
  fuel: number; maintenance: number; direct_cost: number; margin: number | null; unresolved_periods: number
}
const money = new Intl.NumberFormat('ar-SA', { style: 'currency', currency: 'SAR' })

export default function ContractMargins({ tenant }: { tenant: string }) {
  const [month, setMonth] = useState(() => new Intl.DateTimeFormat('en-CA', {
    year: 'numeric', month: '2-digit', timeZone: 'Asia/Riyadh',
  }).format(new Date()).slice(0, 7))
  const [result, setResult] = useState<{ rows: ContractMargin[]; failed: boolean } | null>(null)
  useEffect(() => {
    if (!month) return
    const controller = new AbortController()
    void supabase.rpc('wathiq_operations_contract_margins', { p_tenant: tenant, p_month: month + '-01' })
      .abortSignal(controller.signal).then(({ data, error }) => {
        if (!controller.signal.aborted) setResult({ rows: Array.isArray(data) ? data : [], failed: Boolean(error) })
      })
    return () => controller.abort()
  }, [tenant, month])

  return <section className="wq-om-panel">
    <h2>إجمالي ربحية العقود للخدمات الثابتة</h2>
    <label>الشهر<input className="wq-om-input" type="month" value={month}
      onChange={event => { setResult(null); setMonth(event.target.value) }} /></label>
    {!month ? <p>اختر الشهر.</p> : !result ? <p role="status">جاري التحميل…</p>
      : result.failed ? <p role="alert">تعذّر تحميل الربحية. يلزم توفر الصلاحية المالية.</p>
        : !result.rows.length ? <p>لا توجد مستخلصات خدمات ثابتة معتمدة لهذا الشهر.</p>
          : <div className="wq-om-table-scroll"><table className="wq-om-table">
            <thead><tr>{['العقد', 'الاستحقاق المعتمد', 'العاملون', 'الوقود', 'الصيانة', 'المصروفات المباشرة', 'الهامش'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
            <tbody>{result.rows.map(row => <tr key={row.contract_id ?? 'unlinked'}>
              <th scope="row">{row.contract_name}</th>
              {[row.approved_revenue, row.payroll, row.fuel, row.maintenance, row.direct_cost].map((value, i) => <td key={i}>{money.format(value)}</td>)}
              <td>{row.margin === null ? `تكاليف غير مكتملة في ${row.unresolved_periods} فترة` : money.format(row.margin)}</td>
            </tr>)}</tbody>
          </table></div>}
  </section>
}
