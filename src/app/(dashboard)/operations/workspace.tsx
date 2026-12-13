'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useStore } from '@/hooks/useStore'
import { supabase } from '@/lib/supabase'
import OperationsAttachments from './attachments'
import OperationsScope from './scope'
import { TeamPeriod } from './teams'
import SummaryCards from '@/components/ui/SummaryCards'
import ContractMargins from './profitability/contracts'

type Stage = 'orders' | 'planning' | 'execution' | 'close' | 'review' | 'claims' | 'profitability'
type Workflow = { planning_label: string; execution_label: string; acceptance_label: string; allow_direct_execution: boolean }
type Order = {
  id: number; internal_ref: string; title: string; client_asset: string; assignment_source: string
  work_type: string; created_at: string; classification_id: number | null; department_id: number | null
  purchase_order_number: string | null; invoiced_amount: number | null
  team_id: number | null; period_start: string | null; period_end: string | null; fixed_period_amount: number | null
  assignment_reference: string; official_number: string | null; project_id: number | null
  contract_id: number | null; cost_type: string; budget_status: string; execution_status: string
  scheduled_for: string | null; planning_notes: string | null; execution_notes: string | null
  acceptance_reference: string | null; closure_notes: string | null; claim_amount: number | null
  claim_status: string; claim_submitted_by: number | null; created_by: number; financial_note: string | null
  billing_status: string; invoice_reference: string | null; collection_status: string; collected_amount: number
  operations_scope_items?: { unit_price: number | null; client_approved_quantity: number | null; boq_item_id: number | null }[]
  operations_costs: { expense_reference: string; amount: number }[]
}
type Option = { id: number; label: string }
type Classification = Option & { kind: 'department' | 'work_type'; region: string; work_type: string | null }
type WorkAlerts = { late: number; to_review: number; pending: number }
type Data = { alerts: WorkAlerts | null; tenant: string; orders: Order[]; workflow: Workflow | null; access: string | null; finance: boolean; projects: Option[]; contracts: Option[]; classifications: Classification[]; admin: boolean; batchReady: boolean }
type Action = { key: string; label: string; text?: string; amount?: string; date?: boolean }

const titles: Record<Stage, string> = {
  orders: 'أوامر العمل', planning: 'التخطيط', execution: 'التنفيذ',
  close: 'الاستلام والإغلاق', review: 'الكشوف والاعتمادات', claims: 'المستخلصات والتحصيل',
  profitability: 'ربحية الخدمات الثابتة',
}
const labels: Record<string, string> = {
  assigned: 'تكليف مسجل', planned: 'مخطط', executing: 'قيد التنفيذ', completed: 'منجز ميدانياً',
  accepted: 'مستلم', closed: 'مغلق فنياً', pending: 'قيد التحقق', available: 'متوفرة',
  unavailable: 'غير متوفرة', none: 'لم يرفع', submitted: 'بانتظار الاعتماد المالي', approved: 'معتمد مالياً',
  returned: 'معاد للتعديل', unbilled: 'غير مفوتر', invoiced: 'مفوتر', uncollected: 'غير محصل',
  cancelled: 'ملغى', partial: 'محصل جزئياً', collected: 'محصل بالكامل',
}
const workTypes = {
  inspection: 'فحص', preventive: 'صيانة وقائية', predictive: 'صيانة تنبئية',
  corrective: 'صيانة تصحيحية', emergency: 'طوارئ',
} as const
const stageStatuses: Partial<Record<Stage, string[]>> = {
  planning: ['assigned', 'planned'], execution: ['assigned', 'planned', 'executing'],
  close: ['completed', 'accepted', 'closed'], review: ['completed', 'accepted', 'closed'],
}
const money = new Intl.NumberFormat('ar-SA', { style: 'currency', currency: 'SAR' })
const input = 'wq-om-input'

function claimTotal(order: Order): number | undefined {
  if (order.fixed_period_amount != null) return Number(order.fixed_period_amount)
  const scope = order.operations_scope_items ?? []
  if (!scope.some(item => item.boq_item_id != null) || scope.some(item => item.client_approved_quantity == null)) return undefined
  return scope.reduce((sum, item) => sum + Math.round(Number(item.unit_price) * Number(item.client_approved_quantity) * 100), 0) / 100
}

function actions(order: Order, stage: Stage, edit: boolean, finance: boolean, actor: number, direct: boolean, batchReady: boolean): Action[] {
  const result: Action[] = []
  const status = order.execution_status
  if (status === 'cancelled') return result
  if (edit) {
    if (batchReady && stage === 'orders' && order.claim_status === 'none' && order.billing_status === 'unbilled' && !order.operations_costs.length) {
      if (status === 'assigned' && !order.official_number && !order.purchase_order_number)
        result.push({ key: 'delete_order', label: 'حذف التكليف غير المنفذ' })
      result.push({ key: 'cancel_order', label: 'إلغاء التكليف', text: 'سبب الإلغاء' })
    }
    if (batchReady && stage === 'orders' && order.work_type === 'inspection' && !['closed', 'cancelled'].includes(status))
      result.push({ key: 'close_inspection', label: 'إقفال تكليف الفحص' })
    if (batchReady && stage === 'orders' && ['assigned', 'planned'].includes(status) && order.claim_status === 'none')
      result.push({ key: 'edit_order', label: 'تعديل بيانات التكليف' })
    if (stage === 'orders' && !order.official_number)
      result.push({ key: 'official', label: 'تسجيل الأمر الرسمي', text: 'رقم أمر العمل الرسمي' })
    if (stage === 'orders' && ['none', 'returned'].includes(order.claim_status))
      result.push({ key: 'links', label: 'ربط المشروع والعقد' })
    if (stage === 'planning' && (!batchReady || order.work_type !== 'inspection'))
      result.push({ key: 'plan', label: 'حفظ الخطة', text: 'الموارد المطلوبة والتصاريح وملاحظات التخطيط', date: true })
    if (stage === 'execution' && (!batchReady || order.work_type !== 'inspection')) {
      if (status === 'planned' || (status === 'assigned' && direct)) result.push({ key: 'start', label: 'بدء التنفيذ' })
      if (status === 'executing') result.push({ key: 'complete', label: 'تسجيل الإنجاز', text: 'الأعمال والكميات المنفذة' })
    }
    if (stage === 'close' && (!batchReady || order.work_type !== 'inspection')) {
      if (status === 'completed') result.push({ key: 'accept', label: 'تسجيل الاستلام', text: 'مرجع محضر الاستلام أو شهادة الإنجاز' })
      if (status === 'accepted') result.push({ key: 'close', label: 'الإغلاق الفني', text: 'ملاحظات الإغلاق' })
    }
    if (stage === 'claims' && ['accepted', 'closed'].includes(status) && ['none', 'returned'].includes(order.claim_status))
      result.push({ key: 'submit', label: 'رفع المستخلص', amount: 'قيمة المستخلص قبل الضريبة (ريال)' })
  }
  if (batchReady && (edit && stage === 'orders' || finance && stage === 'claims') && order.billing_status === 'unbilled')
    result.push({ key: 'purchase_order', label: 'تسجيل رقم أمر الشراء' })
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
  if (error.message === 'Claim must match the fixed team amount') return 'يجب أن يطابق المستخلص المبلغ الثابت للفترة.'
  if (error.message === 'Record maintenance scope before proceeding') return 'أضف بنود الأعمال من مرحلة معاينة الموقع قبل المتابعة.'
  if (error.message === 'Approve scope and record actual quantities before submitting') return 'أكمل الكميات المنفذة واعتمد الأعمال الإضافية قبل رفع المستخلص.'
  if (error.code === '22023') return 'تغيرت حالة التكليف أو أن الإجراء غير متاح في هذه المرحلة. حدّث القائمة.'
  if (error.message === 'Official order and available budget required') return 'يتطلب الاعتماد المالي أمراً رسمياً وميزانية متوفرة.'
  if (error.message === 'Matching issued finance invoice required') return 'اربط فاتورة صادرة من المالية تحمل رقم التكليف في مرجع المستخلص وتطابق قيمة المستخلص قبل الضريبة.'
  if (error.message === 'Matching approved finance expense required') return 'أدخل رقم مصروف معتمد من المالية لهذه الشركة وللمشروع المرتبط إن وجد.'
  return 'تعذر إتمام العملية. تحقق من المدخلات ثم أعد المحاولة.'
}

export default function OperationsWorkspace({ stage }: { stage: Stage }) {
  const pathname = usePathname()
  const tenant = useStore(state => state.tenant?.id)
  const actor = Number(useStore(state => state.currentUser?.id))
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const [draftNumbers, setDraftNumbers] = useState<Record<number, string>>({})
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState<'create' | 'configure' | null>(null)
  const [selection, setSelection] = useState<{ order: Order; action: Action } | null>(null)
  const [expanded, setExpanded] = useState<number | null>(null)
  const [newClassification, setNewClassification] = useState<Classification['kind'] | null>(null)
  const [department, setDepartment] = useState('')
  const [workChoice, setWorkChoice] = useState('corrective')
  const [search, setSearch] = useState('')
  const [contractFilter, setContractFilter] = useState('')
  const [departmentFilter, setDepartmentFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [pendingOnly, setPendingOnly] = useState(false)
  const [ascending, setAscending] = useState(false)
  const [page, setPage] = useState(0)
  const [verbal, setVerbal] = useState(true)
  const requestId = useRef<string | null>(null)
  const pageSize = 25
  const current = data?.tenant === tenant ? data : null

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!tenant) return
    setLoading(true)
    const rows = '*,operations_costs(expense_reference,amount),operations_scope_items(unit_price,client_approved_quantity,boq_item_id)'
    const query = supabase.from('operations_orders').select(pendingOnly ? rows + ',pending:operations_scope_items!inner(id)' : rows).eq('tenant_id', tenant)
      .order('id', { ascending }).range(page * pageSize, page * pageSize + pageSize)
    if (contractFilter) query.eq('contract_id', contractFilter)
    if (departmentFilter) query.eq('department_id', departmentFilter)
    if (statusFilter) query.eq('execution_status', statusFilter)
    if (fromDate) query.gte('created_at', fromDate + 'T00:00:00+03:00')
    if (toDate) query.lte('created_at', toDate + 'T23:59:59.999999+03:00')
    if (pendingOnly) query.gt('pending.client_pending_quantity', 0)
    if (stage === 'profitability') query.not('team_id', 'is', null).eq('claim_status', 'approved')
    const statuses = stageStatuses[stage]
    if (statuses) query.in('execution_status', statuses)

    if (search.trim()) {
      const term = search.replace(/[^\p{L}\p{M}\p{N}\s-]/gu, ' ').trim()
      if (term) query.or(['internal_ref', 'title', 'official_number', 'client_asset'].map(key => key + '.ilike.%' + term + '%').join(','))
    }
    const [orders, workflow, access, finance, projects, classifications, admin, readiness, contracts, alerts] = await Promise.all([
      query,
      supabase.from('operations_workflows').select('*').eq('tenant_id', tenant).maybeSingle(),
      supabase.rpc('wathiq_operations_access', { p_tenant: tenant }),
      supabase.rpc('wathiq_operations_finance_access', { p_tenant: tenant }),
      supabase.from('projects').select('id,name').eq('tenant_id', tenant).order('id', { ascending: false }).limit(100),
      supabase.from('operations_classifications').select('id,kind,label,region,work_type').eq('tenant_id', tenant).order('label'),
      supabase.rpc('wathiq_operations_classification_admin', { p_tenant: tenant }),
      supabase.from('operations_teams').select('id').eq('tenant_id', tenant).limit(1),
      supabase.from('framework_contracts').select('id,contract_no,name').eq('tenant_id', tenant).order('contract_no').limit(100),
      stage === 'orders' ? supabase.rpc('wathiq_operations_work_alerts', { p_tenant: tenant }) : Promise.resolve({ data: null }),
    ])
    if (signal?.aborted) return
    if (orders.error || workflow.error || access.error || finance.error) {
      setData(null)
      setError('تعذر تحميل العمليات والصيانة. تحقق من صلاحية الجلسة وتفعيل قاعدة البيانات لهذا الإصدار.')
    } else {
      setError('')
      setData({
        alerts: alerts.data, tenant, orders: orders.data as unknown as Order[], classifications: classifications.data ?? [], admin: admin.data === true,
        batchReady: !classifications.error && !admin.error && !readiness.error, workflow: workflow.data, access: access.data, finance: finance.data === true,
        projects: (projects.data ?? []).map(project => ({ id: project.id, label: project.name || String(project.id) })),
        contracts: (contracts.data ?? []).map(contract => ({ id: contract.id, label: contract.contract_no + ' — ' + contract.name })),
      })
    }
    setLoading(false)
  }, [tenant, stage, page, search, ascending, contractFilter, departmentFilter, statusFilter, fromDate, toDate, pendingOnly])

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

  useEffect(() => {
    if (stage !== 'review' || new URLSearchParams(window.location.search).get('pending') !== '1') return
    const timer = window.setTimeout(() => setPendingOnly(true), 0)
    return () => window.clearTimeout(timer)
  }, [stage, pathname])

  async function createInvoiceDraft(event: FormEvent<HTMLFormElement>, order: Order) {
    event.preventDefault()
    if (!tenant || busy) return
    setError('')
    setBusy(true)
    const fields = new FormData(event.currentTarget)
    const result = await supabase.rpc('wathiq_operations_invoice_draft', {
      p_tenant: tenant, p_order: order.id, p_vat: Number(fields.get('vat')),
    })
    if (result.error) setError('تعذّر تجهيز المسودة. تحقق من عقد العميل وصلاحية الفوترة.')
    else {
      setDraftNumbers(previous => ({ ...previous, [order.id]: result.data }))
      setNotice('فاتورة المبيعات ' + result.data + ' مرتبطة بالمستخلص ' + order.internal_ref)
    }
    setBusy(false)
  }

  async function exportReceivables() {
    if (!tenant || busy) return
    setBusy(true)
    setError('')
    try {
      const { Workbook } = await import('exceljs')
      const workbook = new Workbook()
      const unbilled = workbook.addWorksheet('أعمال لم تفوتر', { views: [{ rightToLeft: true }] })
      const unpaid = workbook.addWorksheet('فواتير لم تحصل بالكامل', { views: [{ rightToLeft: true }] })
      const headers = ['مرجع التكليف', 'أمر العمل', 'رقم أمر الشراء', 'وصف العمل', 'المشروع', 'العقد', 'القسم',
        'تاريخ التسجيل', 'حالة الميزانية', 'حالة الاعتماد', 'رقم الفاتورة', 'قيمة المستخلص قبل الضريبة',
        'قيمة الفاتورة', 'المحصل', 'المتبقي', 'فريق الصيانة', 'بداية الفترة', 'نهاية الفترة', 'مبلغ الفترة', 'سبب التعليق أو ملاحظة المالية']
      for (const sheet of [unbilled, unpaid]) {
        sheet.columns = headers.map(header => ({ header, width: header === 'وصف العمل' ? 42 : 24 }))
        sheet.getRow(1).font = { bold: true }
        sheet.autoFilter = { from: 'A1', to: 'T1' }
      }
      const teams = await supabase.from('operations_teams').select('id,name').eq('tenant_id', tenant)
      if (teams.error) throw teams.error
      const teamNames = new Map(teams.data.map(team => [team.id, team.name]))
      const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Riyadh' }).format(new Date())
      let cursor = 0
      for (;;) {
        const query = supabase.from('operations_orders').select('*').eq('tenant_id', tenant)
          .gt('id', cursor).neq('execution_status', 'cancelled')
          .or('and(billing_status.eq.unbilled,or(execution_status.in.(completed,accepted,closed),period_end.lte.' + today + ')),and(billing_status.eq.invoiced,collection_status.neq.collected)')
          .order('id').limit(250)
        if (contractFilter) query.eq('contract_id', contractFilter)
        if (departmentFilter) query.eq('department_id', departmentFilter)
        if (statusFilter) query.eq('execution_status', statusFilter)
        if (fromDate) query.gte('created_at', fromDate + 'T00:00:00+03:00')
        if (toDate) query.lte('created_at', toDate + 'T23:59:59.999999+03:00')
        if (search.trim()) {
          const term = search.replace(/[^\p{L}\p{M}\p{N}\s-]/gu, ' ').trim()
          if (term) query.or(['internal_ref', 'title', 'official_number', 'client_asset'].map(key => key + '.ilike.%' + term + '%').join(','))
        }
        const { data: rows, error: queryError } = await query
        if (queryError) throw queryError
        for (const row of rows as Order[]) {
          const sheet = row.billing_status === 'invoiced' ? unpaid : unbilled
          sheet.addRow([row.internal_ref, row.official_number, row.purchase_order_number, row.title,
            current?.projects.find(item => item.id === row.project_id)?.label ?? row.project_id,
            current?.contracts.find(item => item.id === row.contract_id)?.label ?? row.contract_id,
            current?.classifications.find(item => item.id === row.department_id)?.label,
            row.created_at.slice(0, 10), labels[row.budget_status], labels[row.claim_status], row.invoice_reference,
            row.claim_amount, row.invoiced_amount, row.collected_amount,
            row.invoiced_amount === null ? null : Number((row.invoiced_amount - row.collected_amount).toFixed(2)),
            row.team_id ? teamNames.get(row.team_id) : null, row.period_start, row.period_end, row.fixed_period_amount,
            row.financial_note || (!row.official_number ? 'بانتظار أمر العمل' : row.budget_status === 'unavailable' ? 'الميزانية غير متوفرة' : '')])
          cursor = row.id
        }
        if (rows.length < 250) break
      }
      const buffer = await workbook.xlsx.writeBuffer()
      const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
      const link = document.createElement('a')
      link.href = url
      link.download = 'متابعة-مستحقات-العمليات-والصيانة.xlsx'
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch {
      setError('تعذر تصدير ملف متابعة المستحقات. أعد المحاولة.')
    } finally {
      setBusy(false)
    }
  }

  async function addClassification(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!tenant || !newClassification || busy) return
    const fields = new FormData(event.currentTarget)
    const kind = newClassification
    setBusy(true)
    setError('')
    const result = await supabase.rpc('wathiq_operations_add_classification', {
      p_tenant: tenant, p_kind: kind, p_label: fields.get('label'),
      p_region: fields.get('region'), p_work_type: fields.get('work_type'),
    })
    if (result.error) setError(errorMessage(result.error))
    else {
      await load()
      if (kind === 'department') setDepartment(String(result.data))
      else setWorkChoice('custom:' + result.data)
      setNewClassification(null)
    }
    setBusy(false)
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget))
    if (form === 'create' || selection?.action.key === 'edit_order') {
      values.department = department
      values.classification = workChoice.startsWith('custom:') ? workChoice.slice(7) : ''
      if (values.classification) delete values.work_type
      else values.work_type = workChoice
    }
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

  const batchReady = current?.batchReady === true
  const edit = current?.access === 'edit'
  const workflow = current?.workflow
  const types = current?.classifications.filter(item => item.kind === 'work_type') ?? []
  const departments = current?.classifications.filter(item => item.kind === 'department') ?? []
  const editing = selection?.action.key === 'edit_order' ? selection.order : null
  const customTitle = stage === 'planning' ? workflow?.planning_label :
    stage === 'execution' ? workflow?.execution_label : stage === 'close' ? workflow?.acceptance_label : null

  return (
    <section className="wq-om" dir="rtl">
      <header className="wq-om-header">
        <div><h1>{titles[stage]}</h1>{customTitle && customTitle !== titles[stage] && <p>{customTitle}</p>}</div>
        {edit && stage === 'orders' && <div className="wq-om-actions">
          <button type="button" className="btn btn-primary" onClick={() => { setSelection(null); setDepartment(''); setWorkChoice('corrective'); setNewClassification(null); setForm('create') }}>تكليف جديد</button>
          <button type="button" className="btn btn-secondary" onClick={() => { setSelection(null); setForm('configure') }}>تخصيص المسار</button>
        </div>}
        {batchReady && current?.access && stage === 'claims' && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void exportReceivables()}>تصدير متابعة المستحقات</button>}
        {current?.finance && stage === 'claims' &&
          <Link className="btn btn-secondary" href="/finance/invoices/list">فواتير المبيعات</Link>}
      </header>
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert" className="wq-om-error">{error}</p>}
      {(form || selection) && editOrFinance(current) && (
        <form className="wq-om-panel" onSubmit={submit}>
          <h2>{selection ? selection.action.label + ' · ' + selection.order.internal_ref : form === 'create' ? 'تكليف صيانة أصول العميل' : 'مسار الشركة'}</h2>
          {selection?.action.key === 'delete_order' && <p>هل تريد حذف هذا التكليف؟</p>}
          <div className="wq-om-fields">
            {(form === 'create' || editing) && <>
              <label>وصف العمل<input className={input} name="title" defaultValue={editing?.title} required maxLength={200} /></label>
              <label>أصل العميل أو موقعه<input className={input} name="asset" defaultValue={editing?.client_asset} required maxLength={200} /></label>
              <label>نوع العمل<select className={input} name="work_type" value={workChoice} onChange={event => setWorkChoice(event.target.value)}>
                {Object.entries(workTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                {types.map(item => <option key={item.id} value={'custom:' + item.id}>{classificationLabel(item)}</option>)}
              </select></label>
              {batchReady && current?.admin && <button type="button" className="btn btn-secondary" onClick={() => setNewClassification('work_type')}>+ إضافة نوع عمل</button>}
              {batchReady && <><label>القسم التابع له العمل (اختياري)
                <select className={input} value={department} onChange={event => setDepartment(event.target.value)}>
                  <option value="">بدون قسم</option>
                  {departments.map(item => <option key={item.id} value={item.id}>{classificationLabel(item)}</option>)}
                </select>
              </label>
              <button type="button" className="btn btn-secondary" onClick={() => setNewClassification('department')}>+ إضافة قسم</button></>}
            </>}
            {form === 'create' && <>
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
            {batchReady && (form === 'create' || selection?.action.key === 'purchase_order') && <label>رقم أمر الشراء (اختياري)
              <input className={input} name="purchase_order" maxLength={200} defaultValue={selection?.order.purchase_order_number ?? ''} />
            </label>}
            {selection?.action.date && <label>تاريخ التنفيذ المخطط<input className={input} type="date" name="date" required defaultValue={selection.order.scheduled_for ?? ''} /></label>}
            {selection?.action.text && <label>{selection.action.text}<textarea className={input} name="text" required maxLength={1000} defaultValue={selection.action.key === 'plan' ? selection.order.planning_notes ?? '' : ''} /></label>}
            {selection?.action.amount && <label>{selection.action.amount}<input className={input} type="number" name="amount" min="0.01" step="0.01" defaultValue={selection.action.key === 'submit' ? claimTotal(selection.order) : undefined} required /></label>}
          </div>
          <div className="wq-om-actions">
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'جارٍ الحفظ' : 'تأكيد وحفظ'}</button>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => { setForm(null); setSelection(null); requestId.current = null }}>إلغاء</button>
          </div>
        </form>
      )}
      {newClassification && <form className="wq-om-panel" onSubmit={addClassification}>
        <h2>{newClassification === 'department' ? 'إضافة قسم' : 'إضافة نوع عمل'}</h2>
        <div className="wq-om-fields">
          <label>المسمّى<input className={input} name="label" maxLength={100} required /></label>
          <label>المنطقة (اختياري)<input className={input} name="region" maxLength={100} /></label>
          {newClassification === 'work_type' && <label>مسار التكليف<select className={input} name="work_type">
            <option value="corrective">الصيانة</option><option value="inspection">الفحص</option>
          </select></label>}
        </div>
        <div className="wq-om-actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>حفظ المسمّى</button>
          <button type="button" className="btn btn-secondary" onClick={() => setNewClassification(null)}>إلغاء</button>
        </div>
      </form>}
      <label className="wq-om-search">بحث في أوامر العمل<input className={input} value={search} onChange={event => { setPage(0); setSearch(event.target.value) }} placeholder="رقم التكليف أو الأمر أو وصف العمل" /></label>
      {stage === 'orders' && current?.alerts && <SummaryCards metrics={[
        { label: 'أوامر العمل المتأخرة', value: current.alerts.late, tone: current.alerts.late > 0 ? 'danger' : undefined },
        { label: 'بنود تنتظر مراجعة العميل', value: current.alerts.to_review, tone: current.alerts.to_review > 0 ? 'warning' : undefined, href: '/operations/review' },
        { label: 'بنود فيها كميات معلقة', value: current.alerts.pending, tone: current.alerts.pending > 0 ? 'warning' : undefined, href: '/operations/review?pending=1' },
      ]} />}
      {stage === 'profitability' && current?.finance && <ContractMargins key={current.tenant} tenant={current.tenant} />}
      {stage === 'profitability' && current && !current.finance && <p role="alert">يلزم توفر الصلاحية المالية لعرض الربحية.</p>}
      {stage === 'review' && <label>
        <span><input type="checkbox" checked={pendingOnly} onChange={event => { setPage(0); setPendingOnly(event.target.checked) }} /> الكميات المعلقة فقط</span>
      </label>}
      {(stage === 'orders' || stage === 'claims' || stage === 'review' || stage === 'profitability') && <div className="wq-om-fields">
        <label>العقد<select className={input} value={contractFilter} onChange={event => { setPage(0); setContractFilter(event.target.value) }}>
          <option value="">جميع العقود</option>
          {current?.contracts.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select></label>
        {batchReady && <label>القسم<select className={input} value={departmentFilter} onChange={event => { setPage(0); setDepartmentFilter(event.target.value) }}>
          <option value="">جميع الأقسام</option>
          {departments.map(item => <option key={item.id} value={item.id}>{classificationLabel(item)}</option>)}
        </select></label>}
        <label>حالة التنفيذ<select className={input} value={statusFilter} onChange={event => { setPage(0); setStatusFilter(event.target.value) }}>
          <option value="">جميع الحالات</option>
          {['assigned', 'planned', 'executing', 'completed', 'accepted', 'closed', 'cancelled'].map(status =>
            <option key={status} value={status}>{labels[status]}</option>)}
        </select></label>
        <label>من تاريخ<input className={input} type="date" value={fromDate} onChange={event => { setPage(0); setFromDate(event.target.value) }} /></label>
        <label>إلى تاريخ<input className={input} type="date" min={fromDate} value={toDate} onChange={event => { setPage(0); setToDate(event.target.value) }} /></label>
      </div>}
      {loading ? <p role="status">جارٍ تحميل أوامر العمل…</p> : current && !current.access ? <p>لا تتوفر صلاحية عرض أوامر العمل.</p> : current && (
        <>
          {!current.orders.length && <p>لا توجد أوامر عمل مطابقة.</p>}
          {stage === 'orders' && current.orders.length > 0 && <div className="wq-om-table-scroll">
            <table className="wq-om-table">
              <thead><tr><th>المرجع</th><th aria-sort={ascending ? 'ascending' : 'descending'}><button type="button" onClick={() => { setPage(0); setAscending(!ascending) }}>التاريخ {ascending ? '↑' : '↓'}</button></th><th>وصف العمل</th><th>القسم</th><th>التنفيذ</th><th>الفوترة والتحصيل</th><th>الإجراءات</th></tr></thead>
              <tbody>{current.orders.slice(0, pageSize).map(order => <tr key={order.id}>
                <td><button type="button" className="wq-om-reference" aria-expanded={expanded === order.id} onClick={() => setExpanded(expanded === order.id ? null : order.id)}><bdi>{order.official_number || order.internal_ref}</bdi></button></td>
                <td><bdi>{order.created_at.slice(0, 10)}</bdi></td><td>{order.title}</td>
                <td>{departments.find(item => item.id === order.department_id)?.label ?? '—'}</td>
                <td>{labels[order.execution_status]}</td>
                <td>{labels[order.billing_status]} · {labels[order.collection_status]}</td>
                <td><button type="button" aria-label={'إجراءات ' + order.internal_ref} aria-expanded={expanded === order.id}
                  onClick={() => setExpanded(expanded === order.id ? null : order.id)}>⋯</button></td>
              </tr>)}</tbody>
            </table>
          </div>}
          {current.orders.slice(0, pageSize).filter(order => stage !== 'orders' || order.id === expanded).map(order => (
            <article key={order.id} className="wq-om-panel">
              <h2><bdi>{order.internal_ref}</bdi> · {order.title}</h2>
              <dl className="wq-om-fields">
                <div><dt>أصل العميل</dt><dd>{order.client_asset}</dd></div>
                <div><dt>نوع العمل</dt><dd>{types.find(item => item.id === order.classification_id)?.label ?? workTypes[order.work_type as keyof typeof workTypes]}</dd></div>
                <div><dt>حالة التنفيذ</dt><dd>{labels[order.execution_status]}</dd></div>
                <div><dt>الأمر الرسمي</dt><dd>{order.official_number || 'بانتظار الإصدار'}</dd></div>
                {batchReady && <div><dt>رقم أمر الشراء</dt><dd>{order.purchase_order_number || '—'}</dd></div>}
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
              {batchReady && order.work_type !== 'inspection' && ['orders', 'claims', 'profitability'].includes(stage) && order.execution_status !== 'cancelled' &&
                <TeamPeriod key={order.id + ':' + order.team_id} tenant={current.tenant} orderId={order.id}
                  edit={edit && stage === 'orders' && order.claim_status === 'none'}
                  finance={current.finance} teamId={order.team_id} periodStart={order.period_start}
                  periodEnd={order.period_end} onChange={load} />}
              {batchReady && order.work_type !== 'inspection' && !order.team_id && ['planning', 'execution', 'review', 'claims'].includes(stage) &&
                <OperationsScope key={order.id + ':' + order.contract_id} tenant={current.tenant} orderId={order.id}
                  contractId={order.contract_id} edit={edit && ['planning','execution'].includes(stage) && ['none', 'returned'].includes(order.claim_status)}
                  finance={current.finance && ['review','claims'].includes(stage) && ['none', 'returned'].includes(order.claim_status)}
                  review={stage === 'review' && (edit || current.finance) && ['none','returned'].includes(order.claim_status)} actor={actor} />}
              {current.finance && stage === 'claims' && order.claim_status === 'approved' && order.billing_status === 'unbilled' && (
                <form className="wq-om-actions" onSubmit={event => void createInvoiceDraft(event, order)}>
                  <label>ضريبة الفاتورة<select className={input} name="vat" defaultValue="" required>
                    <option value="">اختر النسبة المطبقة</option>
                    <option value="15">١٥٪</option><option value="0">٠٪ بعد التحقق من تصنيف التوريد</option>
                  </select></label>
                  <button className="btn btn-secondary" disabled={busy}>تجهيز مسودة في المبيعات</button>
                  {draftNumbers[order.id] && <Link href={`/finance/invoices/list?invoice=${encodeURIComponent(draftNumbers[order.id])}`}>
                    فتح فاتورة المبيعات
                  </Link>}
                </form>
              )}
              {batchReady && stage === 'orders' && <OperationsAttachments key={order.id} orderId={order.id}
                canEdit={edit && order.execution_status !== 'cancelled'} />}
              <div className="wq-om-actions">{actions(order, stage, edit, current.finance, actor, workflow?.allow_direct_execution === true, batchReady).map(action => (
                <button key={action.key} type="button" className="btn btn-secondary" disabled={busy} onClick={() => {
                  setForm(null); setNewClassification(null); setSelection({ order, action })
                  setDepartment(String(order.department_id ?? ''))
                  setWorkChoice(order.classification_id ? 'custom:' + order.classification_id : order.work_type)
                   window.scrollTo({ top: 0, behavior: 'smooth' })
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

function classificationLabel(item: Classification) {
  return item.region ? item.label + ' · ' + item.region : item.label
}
