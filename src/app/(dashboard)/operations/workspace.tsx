'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { useStore } from '@/hooks/useStore'
import { supabase } from '@/lib/supabase'

type Stage = 'orders' | 'planning' | 'execution' | 'close' | 'claims'
type Workflow = { planning_label: string; execution_label: string; acceptance_label: string; allow_direct_execution: boolean }
type Order = {
  id: number; internal_ref: string; title: string; client_asset: string; assignment_source: string
  work_type: string
  assignment_reference: string; official_number: string | null; project_id: number | null
  contract_id: number | null; cost_type: string; budget_status: string; execution_status: string
  scheduled_for: string | null; planning_notes: string | null; execution_notes: string | null
  acceptance_reference: string | null; closure_notes: string | null; claim_amount: number | null
  claim_status: string; claim_submitted_by: number | null; created_by: number; financial_note: string | null
  billing_status: string; invoice_reference: string | null; collection_status: string; collected_amount: number
  operations_costs: { expense_reference: string; amount: number }[]
}
type Option = { id: number; label: string }
type Data = { tenant: string; orders: Order[]; workflow: Workflow | null; access: string | null; finance: boolean; projects: Option[]; contracts: Option[] }
type Action = { key: string; label: string; text?: string; amount?: string; date?: boolean }

const titles: Record<Stage, string> = {
  orders: 'أوامر العمل', planning: 'التخطيط', execution: 'التنفيذ',
  close: 'الاستلام والإغلاق', claims: 'المستخلصات والمتابعة',
}
const labels: Record<string, string> = {
  assigned: 'تكليف مسجل', planned: 'مخطط', executing: 'قيد التنفيذ', completed: 'منجز ميدانياً',
  accepted: 'مستلم', closed: 'مغلق فنياً', pending: 'قيد التحقق', available: 'متوفرة',
  unavailable: 'غير متوفرة', none: 'لم يرفع', submitted: 'بانتظار الاعتماد المالي', approved: 'معتمد مالياً',
  returned: 'معاد للتعديل', unbilled: 'غير مفوتر', invoiced: 'مفوتر', uncollected: 'غير محصل',
  partial: 'محصل جزئياً', collected: 'محصل بالكامل',
}
const workTypes = {
  inspection: 'فحص', preventive: 'صيانة وقائية', predictive: 'صيانة تنبئية',
  corrective: 'صيانة تصحيحية', emergency: 'طوارئ',
} as const
const stageStatuses: Partial<Record<Stage, string[]>> = {
  planning: ['assigned', 'planned'], execution: ['assigned', 'planned', 'executing'],
  close: ['completed', 'accepted', 'closed'],
}
const money = new Intl.NumberFormat('ar-SA', { style: 'currency', currency: 'SAR' })
const input = 'wq-om-input'

function actions(order: Order, stage: Stage, edit: boolean, finance: boolean, actor: number, direct: boolean): Action[] {
  const result: Action[] = []
  const status = order.execution_status
  if (edit) {
    if (stage === 'orders' && !order.official_number)
      result.push({ key: 'official', label: 'تسجيل الأمر الرسمي', text: 'رقم أمر العمل الرسمي' })
    if (stage === 'orders' && ['none', 'returned'].includes(order.claim_status))
      result.push({ key: 'links', label: 'ربط المشروع والعقد' })
    if (stage === 'planning')
      result.push({ key: 'plan', label: 'حفظ الخطة', text: 'الموارد المطلوبة والتصاريح وملاحظات التخطيط', date: true })
    if (stage === 'execution') {
      if (status === 'planned' || (status === 'assigned' && direct)) result.push({ key: 'start', label: 'بدء التنفيذ' })
      if (status === 'executing') result.push({ key: 'complete', label: 'تسجيل الإنجاز', text: 'الأعمال والكميات المنفذة' })
    }
    if (stage === 'close') {
      if (status === 'completed') result.push({ key: 'accept', label: 'تسجيل الاستلام', text: 'مرجع محضر الاستلام أو شهادة الإنجاز' })
      if (status === 'accepted') result.push({ key: 'close', label: 'الإغلاق الفني', text: 'ملاحظات الإغلاق' })
    }
    if (stage === 'claims' && ['accepted', 'closed'].includes(status) && ['none', 'returned'].includes(order.claim_status))
      result.push({ key: 'submit', label: 'رفع المستخلص', amount: 'قيمة المستخلص قبل الضريبة (ريال)' })
  }
  if (finance && stage === 'claims') {
    result.push({ key: 'cost', label: 'ربط مصروف معتمد', text: 'رقم المصروف المعتمد في المالية' })
    if (order.claim_status !== 'approved' && order.budget_status !== 'available')
      result.push({ key: 'available', label: 'تأكيد توفر الميزانية' })
    if (order.claim_status !== 'approved' && order.budget_status !== 'unavailable')
      result.push({ key: 'unavailable', label: 'تسجيل عدم توفر الميزانية' })
    if (order.claim_status !== 'approved' && order.budget_status !== 'pending')
      result.push({ key: 'pending', label: 'إعادة الميزانية للتحقق' })
    if (order.claim_status === 'submitted' && actor !== order.created_by && actor !== order.claim_submitted_by) {
      if (order.official_number && order.budget_status === 'available') result.push({ key: 'approve', label: 'اعتماد مالي' })
      result.push({ key: 'return', label: 'إعادة المستخلص', text: 'سبب الإعادة' })
    }
    if (order.claim_status === 'approved' && order.billing_status === 'unbilled')
      result.push({ key: 'invoice', label: 'تسجيل الفاتورة', text: 'رقم الفاتورة الصادرة من المالية. أدخل رقم التكليف في حقل مرجع المستخلص في الفاتورة' })
    if (order.billing_status === 'invoiced' && order.collection_status !== 'collected')
      result.push({ key: 'collect', label: 'تسجيل التحصيل', amount: 'إجمالي المحصل حتى الآن بالريال' })
  }
  return result
}

function errorMessage(error: { code?: string; message?: string }): string {
  if (error.code === '23505') return 'يوجد سجل بهذا المرجع أو مطالبة قائمة لنفس العمل. تحقق من مستخلصات المشروع والعمليات.'
  if (error.code === '42501') return 'صلاحية المستخدم الحالية لا تسمح بهذا الإجراء.'
  if (error.code === '22023') return 'تغيرت حالة التكليف أو أن الإجراء غير متاح في هذه المرحلة. حدّث القائمة.'
  if (error.message === 'Official order and available budget required') return 'يتطلب الاعتماد المالي أمراً رسمياً وميزانية متوفرة.'
  if (error.message === 'Matching issued finance invoice required') return 'اربط فاتورة صادرة من المالية تحمل رقم التكليف في مرجع المستخلص وتطابق قيمة المستخلص قبل الضريبة.'
  if (error.message === 'Matching approved finance expense required') return 'أدخل رقم مصروف معتمد من المالية لهذه الشركة وللمشروع المرتبط إن وجد.'
  return 'تعذر إتمام العملية. تحقق من المدخلات ثم أعد المحاولة.'
}

export default function OperationsWorkspace({ stage }: { stage: Stage }) {
  const tenant = useStore(state => state.tenant?.id)
  const actor = Number(useStore(state => state.currentUser?.id))
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState<'create' | 'configure' | null>(null)
  const [selection, setSelection] = useState<{ order: Order; action: Action } | null>(null)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [verbal, setVerbal] = useState(true)
  const requestId = useRef<string | null>(null)
  const pageSize = 25
  const current = data?.tenant === tenant ? data : null

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!tenant) return
    setLoading(true)
    const query = supabase.from('operations_orders').select('*,operations_costs(expense_reference,amount)').eq('tenant_id', tenant)
      .order('id', { ascending: false }).range(page * pageSize, page * pageSize + pageSize)
    const statuses = stageStatuses[stage]
    if (statuses) query.in('execution_status', statuses)
    if (search.trim()) {
      const term = search.replace(/[^\p{L}\p{M}\p{N}\s-]/gu, ' ').trim()
      if (term) query.or(['internal_ref', 'title', 'official_number', 'client_asset'].map(key => key + '.ilike.%' + term + '%').join(','))
    }
    const [orders, workflow, access, finance, projects, contracts] = await Promise.all([
      query,
      supabase.from('operations_workflows').select('*').eq('tenant_id', tenant).maybeSingle(),
      supabase.rpc('wathiq_operations_access', { p_tenant: tenant }),
      supabase.rpc('wathiq_operations_finance_access', { p_tenant: tenant }),
      supabase.from('projects').select('id,name').eq('tenant_id', tenant).order('id', { ascending: false }).limit(100),
      supabase.from('framework_contracts').select('id,contract_no,name').eq('tenant_id', tenant).order('contract_no').limit(100),
    ])
    if (signal?.aborted) return
    if (orders.error || workflow.error || access.error || finance.error) {
      setData(null)
      setError('تعذر تحميل العمليات والصيانة. تحقق من صلاحية الجلسة وتفعيل قاعدة البيانات لهذا الإصدار.')
    } else {
      setError('')
      setData({
        tenant, orders: orders.data, workflow: workflow.data, access: access.data, finance: finance.data === true,
        projects: (projects.data ?? []).map(project => ({ id: project.id, label: project.name || String(project.id) })),
        contracts: (contracts.data ?? []).map(contract => ({ id: contract.id, label: contract.contract_no + ' — ' + contract.name })),
      })
    }
    setLoading(false)
  }, [tenant, stage, page, search])

  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => { void load(controller.signal) }, 150)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [load])

  async function save(action: string, id: number | null, values: Record<string, FormDataEntryValue | boolean>) {
    if (!tenant || busy) return
    setBusy(true)
    setError('')
    setNotice('')
    const result = await supabase.rpc('wathiq_operations_change', {
      p_tenant: tenant, p_action: action, p_id: id, p_data: values,
    })
    setBusy(false)
    if (result.error) { setError(errorMessage(result.error)); return }
    setNotice(action === 'create' ? 'تم تسجيل التكليف ' + 'OM-' + result.data : 'تم حفظ التحديث.')
    setForm(null)
    setSelection(null)
    requestId.current = null
    if (action === 'create' && (page || search)) { setPage(0); setSearch('') }
    else await load()
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget))
    if (form === 'create') {
      requestId.current ??= crypto.randomUUID()
      void save('create', null, { ...values, request: requestId.current })
    } else if (form === 'configure') {
      void save('configure', null, { ...values, direct: values.direct === 'on' })
    } else if (selection) {
      const { action, order } = selection
      if (['available', 'unavailable', 'pending'].includes(action.key)) void save('budget', order.id, { text: action.key })
      else void save(action.key, order.id, values)
    }
  }

  const edit = current?.access === 'edit'
  const workflow = current?.workflow
  const customTitle = stage === 'planning' ? workflow?.planning_label :
    stage === 'execution' ? workflow?.execution_label : stage === 'close' ? workflow?.acceptance_label : null

  return (
    <section className="wq-om" dir="rtl">
      <header className="wq-om-header">
        <div><h1>{titles[stage]}</h1>{customTitle && customTitle !== titles[stage] && <p>{customTitle}</p>}</div>
        {edit && stage === 'orders' && <div className="wq-om-actions">
          <button type="button" className="btn btn-primary" onClick={() => { setSelection(null); setForm('create') }}>تكليف جديد</button>
          <button type="button" className="btn btn-secondary" onClick={() => { setSelection(null); setForm('configure') }}>تخصيص المسار</button>
        </div>}
        {current?.finance && stage === 'claims' &&
          <Link className="btn btn-secondary" href="/finance/invoices/list">فواتير المبيعات</Link>}
      </header>
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert" className="wq-om-error">{error}</p>}
      {(form || selection) && editOrFinance(current) && (
        <form className="wq-om-panel" onSubmit={submit}>
          <h2>{selection ? selection.action.label + ' · ' + selection.order.internal_ref : form === 'create' ? 'تكليف صيانة أصول العميل' : 'مسار الشركة'}</h2>
          <div className="wq-om-fields">
            {form === 'create' && <>
              <label>وصف العمل<input className={input} name="title" required maxLength={200} /></label>
              <label>أصل العميل أو موقعه<input className={input} name="asset" required maxLength={200} /></label>
              <label>نوع العمل<select className={input} name="work_type" defaultValue="corrective">
                {Object.entries(workTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select></label>
              <label>مصدر التكليف<select className={input} name="source" value={verbal ? 'verbal' : 'written'} onChange={e => setVerbal(e.target.value === 'verbal')}>
                <option value="verbal">توجيه شفهي</option><option value="written">تكليف مكتوب</option>
              </select></label>
              <label>{verbal ? 'اسم المكلّف ومرجع التوجيه' : 'مرجع التكليف المكتوب'}<input className={input} name="reference" required maxLength={500} /></label>
              <label>رقم الأمر الرسمي (اختياري)<input className={input} name="official" maxLength={200} /></label>
              <label>نوع الإنفاق<select className={input} name="cost"><option value="OPEX">تشغيلي (OPEX)</option><option value="CAPEX">رأسمالي (CAPEX)</option></select></label>
            </>}
            {(form === 'create' || selection?.action.key === 'links') && <>
              <LinkField name="project" label="المشروع (اختياري)" options={current?.projects ?? []} value={selection?.order.project_id} />
              <LinkField name="contract" label="العقد الإطاري (اختياري)" options={current?.contracts ?? []} value={selection?.order.contract_id} />
            </>}
            {form === 'configure' && <>
              <label>اسم مرحلة التخطيط<input className={input} name="planning" required maxLength={80} defaultValue={workflow?.planning_label || titles.planning} /></label>
              <label>اسم مرحلة التنفيذ<input className={input} name="execution" required maxLength={80} defaultValue={workflow?.execution_label || titles.execution} /></label>
              <label>اسم مرحلة الاستلام والإغلاق<input className={input} name="acceptance" required maxLength={80} defaultValue={workflow?.acceptance_label || titles.close} /></label>
              <label><span><input name="direct" type="checkbox" defaultChecked={workflow?.allow_direct_execution} /> السماح بالبدء المباشر بعد تسجيل التكليف</span></label>
            </>}
            {selection?.action.date && <label>تاريخ التنفيذ المخطط<input className={input} type="date" name="date" required defaultValue={selection.order.scheduled_for ?? ''} /></label>}
            {selection?.action.text && <label>{selection.action.text}<textarea className={input} name="text" required maxLength={1000} defaultValue={selection.action.key === 'plan' ? selection.order.planning_notes ?? '' : ''} /></label>}
            {selection?.action.amount && <label>{selection.action.amount}<input className={input} type="number" name="amount" min="0.01" step="0.01" required /></label>}
          </div>
          <div className="wq-om-actions">
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'جارٍ الحفظ' : 'تأكيد وحفظ'}</button>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => { setForm(null); setSelection(null); requestId.current = null }}>إلغاء</button>
          </div>
        </form>
      )}
      <label className="wq-om-search">بحث في أوامر العمل<input className={input} value={search} onChange={event => { setPage(0); setSearch(event.target.value) }} placeholder="رقم التكليف أو الأمر أو وصف العمل" /></label>
      {loading ? <p role="status">جارٍ تحميل أوامر العمل…</p> : current && !current.access ? <p>لا تتوفر صلاحية عرض أوامر العمل.</p> : current && (
        <>
          {!current.orders.length && <p>لا توجد أوامر عمل مطابقة.</p>}
          {current.orders.slice(0, pageSize).map(order => (
            <article key={order.id} className="wq-om-panel">
              <h2><bdi>{order.internal_ref}</bdi> · {order.title}</h2>
              <dl className="wq-om-fields">
                <div><dt>أصل العميل</dt><dd>{order.client_asset}</dd></div>
                <div><dt>نوع العمل</dt><dd>{workTypes[order.work_type as keyof typeof workTypes]}</dd></div>
                <div><dt>حالة التنفيذ</dt><dd>{labels[order.execution_status]}</dd></div>
                <div><dt>الأمر الرسمي</dt><dd>{order.official_number || 'بانتظار الإصدار'}</dd></div>
                <div><dt>نوع الإنفاق</dt><dd>{order.cost_type}</dd></div>
                <div><dt>الميزانية</dt><dd>{labels[order.budget_status]}</dd></div>
                {stage === 'orders' && <>
                  <div><dt>{order.assignment_source === 'verbal' ? 'التوجيه الشفهي' : 'التكليف المكتوب'}</dt><dd>{order.assignment_reference}</dd></div>
                  {order.project_id && <div><dt>المشروع</dt><dd>{current.projects.find(item => item.id === order.project_id)?.label ?? order.project_id}</dd></div>}
                  {order.contract_id && <div><dt>العقد</dt><dd>{current.contracts.find(item => item.id === order.contract_id)?.label ?? order.contract_id}</dd></div>}
                </>}
                {order.scheduled_for && <div><dt>التاريخ المخطط</dt><dd>{order.scheduled_for}</dd></div>}
                {order.planning_notes && stage === 'planning' && <div><dt>الخطة</dt><dd>{order.planning_notes}</dd></div>}
                {order.execution_notes && ['execution','close'].includes(stage) && <div><dt>الإنجاز</dt><dd>{order.execution_notes}</dd></div>}
                {order.acceptance_reference && stage === 'close' && <div><dt>محضر الاستلام</dt><dd>{order.acceptance_reference}</dd></div>}
                {order.closure_notes && stage === 'close' && <div><dt>الإغلاق</dt><dd>{order.closure_notes}</dd></div>}
                {stage === 'claims' && <>
                  {order.operations_costs.length > 0 && <div><dt>المصروفات المرتبطة</dt><dd>
                    {order.operations_costs.map(cost => <div key={cost.expense_reference}><bdi>{cost.expense_reference}</bdi> · {money.format(cost.amount)}</div>)}
                  </dd></div>}
                  <div><dt>الاعتماد المالي</dt><dd>{labels[order.claim_status]}{order.claim_amount && ' · ' + money.format(order.claim_amount)}</dd></div>
                  <div><dt>الفوترة</dt><dd>{labels[order.billing_status]}{order.invoice_reference && ' · ' + order.invoice_reference}</dd></div>
                  <div><dt>التحصيل</dt><dd>{labels[order.collection_status]} · {money.format(order.collected_amount)}</dd></div>
                  {order.financial_note && <div><dt>ملاحظات المالية</dt><dd>{order.financial_note}</dd></div>}
                </>}
              </dl>
              <div className="wq-om-actions">{actions(order, stage, edit, current.finance, actor, workflow?.allow_direct_execution === true).map(action => (
                <button key={action.key} type="button" className="btn btn-secondary" disabled={busy} onClick={() => {
                  setForm(null); setSelection({ order, action }); window.scrollTo({ top: 0, behavior: 'smooth' })
                }}>{action.label}</button>
              ))}</div>
            </article>
          ))}
          <div className="wq-om-actions">
            {page > 0 && <button type="button" className="btn btn-secondary" onClick={() => setPage(page - 1)}>السابق</button>}
            {current.orders.length > pageSize && <button type="button" className="btn btn-secondary" onClick={() => setPage(page + 1)}>التالي</button>}
          </div>
        </>
      )}
    </section>
  )
}

function editOrFinance(data: Data | null) {
  return data?.access === 'edit' || data?.finance
}

function LinkField({ name, label, options, value }: { name: string; label: string; options: Option[]; value?: number | null }) {
  return <label>{label}<select className={input} name={name} defaultValue={value ?? ''}>
    <option value="">بدون ربط</option>
    {value && !options.some(item => item.id === value) && <option value={value}>{value}</option>}
    {options.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
  </select></label>
}
