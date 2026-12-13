'use client'

import { useEffect, useState, type FormEvent } from 'react'
import toast from 'react-hot-toast'
import { supabase } from '@/lib/supabase'
import { useSales } from '../SalesContext'
import type { Client } from '@/lib/sales-types'

type Contract = {
  id: number
  client_id: number
  contract_no: string
  name: string
  start_date: string
  end_date: string
}

type WorkOrder = { id: number; name: string; wo_number: string; status: string }

export default function CustomerContractsPage() {
  const { tenantId, clients } = useSales()
  return tenantId && <CustomerContracts key={tenantId} tenantId={tenantId} clients={clients} />
}

function CustomerContracts({ tenantId, clients }: { tenantId: string; clients: Client[] }) {
  const [contracts, setContracts] = useState<Contract[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [revision, setRevision] = useState(0)
  const [selected, setSelected] = useState<Contract | null>(null)
  const [adding, setAdding] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    void supabase.from('framework_contracts').select('id, client_id, contract_no, name, start_date, end_date')
      .eq('tenant_id', tenantId).not('client_id', 'is', null).order('start_date', { ascending: false }).order('id', { ascending: false })
      .abortSignal(controller.signal).then(({ data, error }) => {
        if (!controller.signal.aborted) {
          setContracts(data ?? [])
          setFailed(Boolean(error))
        }
      })
    return () => controller.abort()
  }, [tenantId, revision])

  async function addContract(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const fields = new FormData(event.currentTarget)
    const contractNumber = String(fields.get('number') ?? '').trim()
    const name = String(fields.get('name') ?? '').trim()
    const startsOn = String(fields.get('start'))
    const endsOn = String(fields.get('end'))
    if (!contractNumber || !name || endsOn < startsOn) {
      toast.error('تحقق من رقم العقد واسمه وتاريخ بدايته ونهايته.')
      return
    }
    setSaving(true)
    try {
      const { error } = await supabase.rpc('wathiq_register_customer_contract', {
        p_tenant: tenantId, p_client: Number(fields.get('client')), p_number: contractNumber,
        p_name: name, p_start: startsOn, p_end: endsOn,
      })
      if (error) {
        toast.error(error.code === '23505' ? 'رقم العقد مسجل مسبقًا.' : 'تعذّر حفظ العقد.')
        return
      }
      setAdding(false)
      setRevision(value => value + 1)
      toast.success('تم تسجيل العقد')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">عقود العملاء</h1>
        <button className="btn btn-primary" type="button" onClick={() => setAdding(true)}>تسجيل عقد</button>
      </div>
      {adding && (
        <form className="card grid gap-3 p-4 sm:grid-cols-2" onSubmit={addContract}>
          <label>العميل<select className="select" name="client" required defaultValue="">
            <option value="">اختر العميل</option>
            {clients.filter(client => client.is_active).map(client => (
              <option key={client.id} value={client.id}>{client.name}</option>
            ))}
          </select></label>
          <label>رقم العقد<input className="input" name="number" required dir="ltr" /></label>
          <label className="sm:col-span-2">اسم العقد<input className="input" name="name" required /></label>
          <label>تاريخ البداية<input className="input" name="start" type="date" required /></label>
          <label>تاريخ النهاية<input className="input" name="end" type="date" required /></label>
          <div className="flex gap-2 sm:col-span-2">
            <button className="btn btn-primary" type="submit" disabled={saving}>حفظ العقد</button>
            <button className="btn btn-ghost" type="button" disabled={saving} onClick={() => setAdding(false)}>إلغاء</button>
          </div>
        </form>
      )}
      {failed ? (
        <p role="alert">تعذّر تحميل العقود. <button type="button" className="btn btn-ghost btn-sm"
          onClick={() => setRevision(value => value + 1)}>إعادة المحاولة</button></p>
      ) : contracts === null ? <p role="status">جاري تحميل العقود…</p>
        : contracts.length === 0 ? <p className="card p-4">لا توجد عقود مسجلة.</p>
        : <div className="card overflow-x-auto">
          <table className="w-full text-right">
            <thead><tr>{['العقد', 'العميل', 'بداية العقد', 'نهاية العقد', 'أوامر العمل'].map(label => (
              <th key={label} scope="col" className="whitespace-nowrap p-3">{label}</th>
            ))}</tr></thead>
            <tbody>{contracts.map(contract => (
              <tr key={contract.id} className="border-t border-[var(--border)]">
                <td className="p-3">{contract.name} <bdi>{contract.contract_no}</bdi></td>
                <td className="p-3">{clients.find(client => client.id === contract.client_id)?.name ?? '—'}</td>
                <td className="p-3"><bdi>{contract.start_date}</bdi></td>
                <td className="p-3"><bdi>{contract.end_date}</bdi></td>
                <td className="p-3"><button className="btn btn-ghost btn-sm" type="button"
                  aria-expanded={selected?.id === contract.id}
                  onClick={() => setSelected(selected?.id === contract.id ? null : contract)}>عرض الأوامر</button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>}
      {selected && <ContractWorkOrders key={selected.id} tenantId={tenantId} contract={selected} />}
    </section>
  )
}

function ContractWorkOrders({ tenantId, contract }: { tenantId: string; contract: Contract }) {
  const [result, setResult] = useState<{ rows: WorkOrder[]; total: number; error: boolean } | null>(null)
  const [page, setPage] = useState(0)
  const pageSize = 25

  useEffect(() => {
    const controller = new AbortController()
    void supabase.from('projects').select('id, name, wo_number, status', { count: 'exact' })
      .eq('tenant_id', tenantId).eq('customer_contract_id', contract.id).order('id', { ascending: false })
      .range(page * pageSize, (page + 1) * pageSize - 1)
      .abortSignal(controller.signal).then(({ data, count, error }) => {
        if (!controller.signal.aborted) setResult({ rows: data ?? [], total: count ?? 0, error: Boolean(error) })
      })
    return () => controller.abort()
  }, [tenantId, contract.id, page])

  return (
    <section className="card space-y-3 p-4">
      <h2 className="font-semibold">أوامر العمل · {contract.name}</h2>
      {result === null ? <p role="status">جاري تحميل أوامر العمل…</p>
        : result.error ? <p role="alert">تعذّر تحميل أوامر العمل.</p>
          : result.rows.length === 0 ? <p>لا توجد أوامر مرتبطة بهذا العقد.</p>
            : <ul className="space-y-2">{result.rows.map(order => (
              <li key={order.id}><bdi>{order.wo_number}</bdi> · {order.name} · {order.status}</li>
            ))}</ul>}
      {result && result.total > pageSize && (
        <div className="flex gap-2">
          <button className="btn btn-ghost btn-sm" type="button" disabled={page === 0}
            onClick={() => { setResult(null); setPage(value => value - 1) }}>السابق</button>
          <button className="btn btn-ghost btn-sm" type="button" disabled={(page + 1) * pageSize >= result.total}
            onClick={() => { setResult(null); setPage(value => value + 1) }}>التالي</button>
        </div>
      )}
    </section>
  )
}
