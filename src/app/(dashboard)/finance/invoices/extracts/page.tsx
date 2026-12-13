'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { useSales } from '../SalesContext'
import { supabase } from '@/lib/supabase'

type BillingExtract = {
  extract_id: number
  project_id: number
  project_name: string
  customer_name: string
  extract_ref: string
  extract_amount: number
  invoice_id: number | null
  invoice_number: string | null
  invoice_status: string | null
}

const sar = new Intl.NumberFormat('ar-SA', { style: 'currency', currency: 'SAR' })

export default function SalesExtractsPage() {
  const { tenantId } = useSales()
  return tenantId ? <SalesExtracts key={tenantId} tenantId={tenantId} /> : null
}

function SalesExtracts({ tenantId }: { tenantId: string }) {
  const [result, setResult] = useState<{ rows: BillingExtract[]; error: boolean } | null>(null)
  const [active, setActive] = useState<BillingExtract | null>(null)
  const [vat, setVat] = useState('')
  const [saving, setSaving] = useState(false)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    void supabase.rpc('wathiq_sales_project_extracts', { p_tenant: tenantId })
      .abortSignal(controller.signal).overrideTypes<BillingExtract[], { merge: false }>()
      .then(({ data, error }) => {
        if (!controller.signal.aborted) setResult({ rows: Array.isArray(data) ? data : [], error: !!error })
      })
    return () => controller.abort()
  }, [tenantId, revision])

  async function createDraft() {
    if (!active || saving || !vat) return
    setSaving(true)
    try {
      const { error } = await supabase.rpc('wathiq_draft_invoice_from_extract', {
        p_tenant: tenantId, p_extract: active.extract_id, p_vat: Number(vat),
      })
      if (error) {
        toast.error(error.code === '23505' ? 'يوجد فاتورة مرتبطة بمرجع المستخلص. راجع سجل الفواتير.' : 'تعذّر إنشاء المسودة. تحقّق من بيانات المشروع والعميل.')
        return
      }
      setActive(null)
      setRevision(value => value + 1)
      toast.success('مسودة الفاتورة جاهزة')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">المستخلصات المعتمدة للفوترة</h1>
      {result === null ? <p role="status">جاري تحميل المستخلصات…</p>
        : result.error ? <div role="alert" className="card p-4">
          تعذّر تحميل المستخلصات.
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => {
            setResult(null); setRevision(value => value + 1)
          }}>إعادة المحاولة</button>
        </div> : result.rows.length === 0 ? <p className="card p-4">لا توجد مستخلصات أُتيحت للفوترة من المشاريع.</p>
          : <div className="card overflow-x-auto">
            <table className="w-full text-right">
              <thead><tr>{['المستخلص', 'المشروع والعميل', 'المبلغ قبل الضريبة', 'حالة الفاتورة', 'المتبقي للفوترة', ''].map((label, index) => (
                <th key={index} scope="col" className="whitespace-nowrap p-3">{label}</th>
              ))}</tr></thead>
              <tbody>{result.rows.map(row => (
                <tr key={row.extract_id} className="border-t border-[var(--border)]">
                  <td className="p-3 font-medium">{row.extract_ref}</td>
                  <td className="p-3"><p>{row.project_name}</p><p className="text-sm text-[var(--text3)]">{row.customer_name}</p></td>
                  <td className="p-3">{sar.format(row.extract_amount)}</td>
                  <td className="p-3">{row.invoice_status ?? 'جاهز للفوترة'}</td>
                  <td className="p-3">{row.invoice_status === 'ملغاة' ? 'تحتاج مراجعة'
                    : sar.format(!row.invoice_id || row.invoice_status === 'مسودة' ? row.extract_amount : 0)}</td>
                  <td className="p-3">
                    {row.invoice_id && row.invoice_number ? (
                      <Link href={`/finance/invoices/list?invoice=${encodeURIComponent(row.invoice_number)}`} className="btn btn-ghost btn-sm">
                        فتح {row.invoice_status === 'مسودة' ? 'المسودة' : 'الفاتورة'} · {row.invoice_number}
                      </Link>
                    ) : (
                      <button type="button" className="btn btn-primary btn-sm"
                        onClick={() => { setVat(''); setActive(row) }}>إنشاء مسودة فاتورة</button>
                    )}
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>}
      {active && <form className="card space-y-3 p-4" onSubmit={event => { event.preventDefault(); void createDraft() }}>
        <h2 className="font-semibold">إنشاء مسودة للمستخلص {active.extract_ref}</h2>
        <p>{active.customer_name} · {sar.format(active.extract_amount)} قبل الضريبة</p>
        <label className="block max-w-md">
          نسبة الضريبة
          <select required className="select" value={vat} onChange={event => setVat(event.target.value)}>
            <option value="">اختر النسبة المطبقة</option>
            <option value="15">15% — النسبة المعيارية</option>
            <option value="0">0% — بعد مراجعة تصنيف التوريد</option>
          </select>
        </label>
        <div className="flex gap-2">
          <button className="btn btn-primary" type="submit" disabled={saving}>حفظ المسودة</button>
          <button className="btn btn-ghost" type="button" disabled={saving} onClick={() => setActive(null)}>إلغاء</button>
        </div>
      </form>}
    </div>
  )
}
