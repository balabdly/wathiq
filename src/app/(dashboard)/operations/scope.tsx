'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { supabase } from '@/lib/supabase'

type Line = {
  id: number; item_code: string | null; description: string; unit: string | null; unit_price: number | null
  performer_id: number | null; task_reference: string | null; carried_from: number | null
  client_approved_quantity: number | null; client_pending_quantity: number | null
  client_reference: string | null; variance_reason: string | null
  estimated_quantity: number; actual_quantity: number | null; approved: boolean; created_by: number
}
type ContractItem = { id: number; item_code: string; description_ar: string | null; description_en: string | null }

export default function OperationsScope({ tenant, orderId, contractId, edit, finance, review, actor }: {
  tenant: string; orderId: number; contractId: number | null; edit: boolean; finance: boolean; review: boolean; actor: number
}) {
  const [lines, setLines] = useState<Line[]>([])
  const [workers, setWorkers] = useState<{ id: number; label: string }[]>([])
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

  const needsWorkers = edit || lines.some(line => line.performer_id != null)
  useEffect(() => {
    if (!needsWorkers) return
    const controller = new AbortController()
    void supabase.rpc('wathiq_operations_team_options', { p_tenant: tenant }).abortSignal(controller.signal)
      .then(result => {
        if (!controller.signal.aborted && !result.error) setWorkers(result.data.employees)
      })
    return () => controller.abort()
  }, [tenant, needsWorkers])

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
    <h3>بنود العقد والكميات المنفذة</h3>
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
    {edit && contractId && <form className="wq-om-actions" onSubmit={event => {
      event.preventDefault()
      const form = event.currentTarget
      const values = new FormData(form)
      void change('carry', Number(values.get('source')), {}).then(ok => { if (ok) form.reset() })
    }}>
      <label>رقم بند معلّق من مستخلص سابق<input className="wq-om-input" name="source" type="number" min="1" required /></label>
      <button className="btn btn-secondary" disabled={busy}>إعادة تقديم الكمية المعلّقة</button>
    </form>}
    {lines.map(line => <div key={line.id} className="wq-om-panel">
      <strong>{line.item_code && line.item_code + ' · '}{line.description}</strong>
      <p>المقدر {line.estimated_quantity} {line.unit} · المنفذ {line.actual_quantity ?? '—'} {line.unit}
        {line.unit_price !== null && ' · سعر البند ' + line.unit_price} · {line.approved ? 'معتمد' : 'بانتظار اعتماد العمل الإضافي'}</p>
      {line.performer_id && <p>الفني: {workers.find(worker => worker.id === line.performer_id)?.label ?? line.performer_id}
        {' · '}{line.task_reference || 'مرجع المهمة غير مسجل'}</p>}
      {line.carried_from && <p>مرحّل من البند رقم {line.carried_from}</p>}
      {line.client_approved_quantity !== null && line.client_approved_quantity !== undefined && <p>
        المعتمد: {line.client_approved_quantity} · المعلّق: {line.client_pending_quantity ?? 0}
        {' · '}المرفوض: {Math.round((Number(line.actual_quantity) - Number(line.client_approved_quantity) - Number(line.client_pending_quantity)) * 1000) / 1000}
        {' · '}مرجع العميل: {line.client_reference}
        {line.variance_reason && ' · ' + line.variance_reason}
        {!!line.client_pending_quantity && ' · رقم البند لإعادة التقديم: ' + line.id}
      </p>}
      {edit && !line.client_reference && !line.carried_from && <form className="wq-om-actions" onSubmit={event => {
        event.preventDefault()
        void change('actual', line.id, Object.fromEntries(new FormData(event.currentTarget)))
      }}>
        <label>الكمية المنفذة<input className="wq-om-input" name="actual" type="number" min="0" step=".001" defaultValue={line.actual_quantity ?? ''} required /></label>
        <label>الفني<select className="wq-om-input" name="worker" defaultValue={line.performer_id ?? ''}>
          <option value="">اختر الفني</option>
          {workers.map(worker => <option key={worker.id} value={worker.id}>{worker.label}</option>)}
        </select></label>
        <label>مرجع المهمة أو العدادات<input className="wq-om-input" name="task" defaultValue={line.task_reference ?? ''} /></label>
        <button type="submit" className="btn btn-secondary" disabled={busy}>حفظ الكمية</button>
      </form>}
      {review && line.approved && line.actual_quantity != null && <form className="wq-om-fields" onSubmit={event => {
        event.preventDefault()
        void change('client_review', line.id, Object.fromEntries(new FormData(event.currentTarget)))
      }}>
        <label>الكمية التي اعتمدها العميل<input className="wq-om-input" name="quantity" type="number" min="0" max={line.actual_quantity} step=".001" defaultValue={line.client_approved_quantity ?? ''} required /></label>
        <label>الكمية المعلقة<input className="wq-om-input" name="pending" type="number" min="0" max={line.actual_quantity} step=".001" defaultValue={line.client_pending_quantity ?? 0} required /></label>
        <label>مرجع اعتماد العميل<input className="wq-om-input" name="reference" defaultValue={line.client_reference ?? ''} required /></label>
        <label>سبب الفرق أو التعليق<input className="wq-om-input" name="reason" defaultValue={line.variance_reason ?? ''} /></label>
        <button type="submit" className="btn btn-secondary" disabled={busy}>حفظ نتيجة مراجعة العميل</button>
      </form>}
      {finance && !line.approved && line.created_by !== actor && <button type="button" className="btn btn-secondary" disabled={busy}
        onClick={() => void change('approve', line.id, {})}>اعتماد العمل الإضافي</button>}
    </div>)}
  </section>
}
