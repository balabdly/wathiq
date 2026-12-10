'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { supabase } from '@/lib/supabase'

type Line = {
  id: number; item_code: string | null; description: string; unit: string | null; unit_price: number | null
  estimated_quantity: number; actual_quantity: number | null; approved: boolean; created_by: number
}
type ContractItem = { id: number; item_code: string; description_ar: string | null; description_en: string | null }

export default function OperationsScope({ tenant, orderId, contractId, edit, finance, actor }: {
  tenant: string; orderId: number; contractId: number | null; edit: boolean; finance: boolean; actor: number
}) {
  const [lines, setLines] = useState<Line[]>([])
  const [items, setItems] = useState<ContractItem[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [boq, setBoq] = useState('')
  const load = useCallback(async () => {
    const result = await supabase.from('operations_scope_items').select('*').eq('tenant_id', tenant).eq('order_id', orderId).order('id')
    if (result.error) setError('تعذر تحميل بنود الأعمال.')
    else setLines(result.data)
  }, [tenant, orderId])

  useEffect(() => {
    const timer = window.setTimeout(() => { void load() }, 0)
    return () => window.clearTimeout(timer)
  }, [load])
  useEffect(() => {
    if (!contractId) return
    let current = true
    void supabase.from('framework_boq_items').select('id,item_code,description_ar,description_en')
      .eq('tenant_id', tenant).eq('contract_id', contractId).eq('is_active', true).order('item_code').then(result => {
        if (!current) return
        if (result.error) setError('تعذر تحميل بنود العقد.')
        else setItems(result.data)
      })
    return () => { current = false }
  }, [contractId, tenant])

  async function change(action: string, id: number | null, data: Record<string, FormDataEntryValue>) {
    if (busy) return false
    setBusy(true)
    setError('')
    const result = await supabase.rpc('wathiq_operations_scope_change', {
      p_tenant: tenant, p_order: orderId, p_action: action, p_item: id, p_data: data,
    })
    if (result.error) setError('تعذر حفظ بند العمل. تحقق من صلاحيتك وحالة التكليف.')
    else await load()
    setBusy(false)
    return !result.error
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    if (await change('add', null, Object.fromEntries(new FormData(form)))) {
      form.reset()
      setBoq('')
    }
  }

  return <section>
    <h3>معاينة الموقع وتحديد الأعمال</h3>
    {error && <p role="alert">{error}</p>}
    {edit && <form className="wq-om-fields" onSubmit={event => void add(event)}>
      <label>بند العقد الموحد<select className="wq-om-input" name="boq" value={boq} onChange={event => setBoq(event.target.value)}>
        <option value="">عمل إضافي يحتاج اعتمادًا</option>
        {items.map(item => <option key={item.id} value={item.id}>{item.item_code} · {item.description_ar ?? item.description_en}</option>)}
      </select></label>
      <label>{boq ? 'وصف إضافي (اختياري)' : 'وصف العمل الإضافي وسببه'}<input className="wq-om-input" name="description" maxLength={500} required={!boq} /></label>
      <label>الكمية المقدرة<input className="wq-om-input" name="estimate" type="number" min=".001" step=".001" required /></label>
      <button type="submit" className="btn btn-secondary" disabled={busy}>إضافة بند</button>
    </form>}
    {lines.map(line => <div key={line.id} className="wq-om-panel">
      <strong>{line.item_code && line.item_code + ' · '}{line.description}</strong>
      <p>المقدر {line.estimated_quantity} {line.unit} · المنفذ {line.actual_quantity ?? '—'} {line.unit}
        {line.unit_price !== null && ' · سعر البند ' + line.unit_price} · {line.approved ? 'معتمد' : 'بانتظار اعتماد العمل الإضافي'}</p>
      {edit && <form className="wq-om-actions" onSubmit={event => {
        event.preventDefault()
        void change('actual', line.id, Object.fromEntries(new FormData(event.currentTarget)))
      }}>
        <label>الكمية المنفذة<input className="wq-om-input" name="actual" type="number" min="0" step=".001" defaultValue={line.actual_quantity ?? ''} required /></label>
        <button type="submit" className="btn btn-secondary" disabled={busy}>حفظ الكمية</button>
      </form>}
      {finance && !line.approved && line.created_by !== actor && <button type="button" className="btn btn-secondary" disabled={busy}
        onClick={() => void change('approve', line.id, {})}>اعتماد العمل الإضافي</button>}
    </div>)}
  </section>
}
