'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ShieldCheck, ClipboardCheck, Clock3, XCircle, RefreshCw, AlertTriangle } from 'lucide-react'
import { useStore } from '@/hooks/useStore'
import { supabase } from '@/lib/supabase'
import toast from 'react-hot-toast'

type ApprovalEntity =
  | 'payroll_run' | 'settlement' | 'leave_compensation'
  | 'purchase_order' | 'vendor_invoice' | 'expense' | 'treasury' | 'treasury_transfer' | 'journal' | 'invoice'

type ApprovalRecord = {
  key: string
  entity: ApprovalEntity
  id: number
  document: string
  label: string
  amount: number
  created_at: string
}

type Authority = {
  director: boolean
  delegations: Array<{ scope: string; maxAmount: number; validUntil: string }>
}

type ScopeDefinition = {
  entity: ApprovalEntity
  title: string
  table: string
  amountKey: string
  numberKey: string
}

const FINANCIAL_SCOPES: ScopeDefinition[] = [
  { entity: 'payroll_run', title: 'مسيرات الرواتب', table: 'hr_payroll_runs', amountKey: 'total_net', numberKey: 'run_number' },
  { entity: 'settlement', title: 'تسويات نهاية الخدمة', table: 'hr_settlements', amountKey: 'net_settlement', numberKey: 'termination_type' },
  { entity: 'leave_compensation', title: 'تعويض الإجازات', table: 'hr_leave_compensations', amountKey: 'total_amount', numberKey: 'reason' },
  { entity: 'purchase_order', title: 'أوامر الشراء', table: 'finance_purchase_orders', amountKey: 'total_amount', numberKey: 'po_number' },
  { entity: 'vendor_invoice', title: 'فواتير الموردين', table: 'finance_vendor_invoices', amountKey: 'total_amount', numberKey: 'invoice_number' },
  { entity: 'expense', title: 'المصروفات', table: 'finance_expenses', amountKey: 'total_amount', numberKey: 'expense_number' },
  { entity: 'treasury', title: 'عمليات الخزينة', table: 'finance_treasury', amountKey: 'amount', numberKey: 'transaction_no' },
  { entity: 'treasury_transfer', title: 'طلبات التحويل الداخلي', table: 'wathiq_internal_transfer_requests', amountKey: 'amount', numberKey: 'description' },
  { entity: 'journal', title: 'القيود اليومية', table: 'finance_journal_entries', amountKey: 'total_debit', numberKey: 'entry_number' },
  { entity: 'invoice', title: 'فواتير المبيعات', table: 'finance_invoices', amountKey: 'total_amount', numberKey: 'invoice_number' },
]

const riyal = (amount: number) => Number(amount || 0).toLocaleString('ar-SA',{style:'currency',currency:'SAR'})

export default function FinanceApprovalsPage() {
  const tenantId = useStore(state => state.tenant?.id)
  const [loading, setLoading] = useState(true)
  const [rows, setRows] = useState<ApprovalRecord[]>([])
  const [authority, setAuthority] = useState<Authority | null>(null)
  const [error, setError] = useState('')
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [selectedScope, setSelectedScope] = useState('all')

  const load = useCallback(async () => {
    if (!tenantId) return
    setLoading(true)
    setError('')
    try {
      const result = await supabase.rpc('wathiq_my_finance_approval_authority')
      if (result.error) throw new Error('بوابة التفويضات المالية غير مفعلة بعد في قاعدة البيانات. سيتم تفعيلها بعد الاختبارات.')
      const data = result.data as unknown as Authority
      setAuthority(data)
      const batches = await Promise.all(FINANCIAL_SCOPES.map(async definition => {
        const fields = `id,created_at,${definition.amountKey},${definition.numberKey}`
        const result = await supabase.from(definition.table)
          .select(fields)
          .eq('tenant_id',tenantId)
          .eq('status','بانتظار اعتماد المالية')
          .order('created_at',{ascending:false})
          .limit(75)
        if (result.error) throw new Error(`تعذر تحميل ${definition.title}: ${result.error.message}`)
        return ((result.data || []) as unknown as Array<Record<string, unknown>>).map(doc => ({
          key: `${definition.entity}:${doc.id}`,
          entity: definition.entity,
          id: Number(doc.id),
          label: definition.title,
          document: String(doc[definition.numberKey] || `#${doc.id}`),
          amount: Number(doc[definition.amountKey] || 0),
          created_at: String(doc.created_at || ''),
        }))
      }))
      setRows(batches.flat().sort((a,b)=>b.created_at.localeCompare(a.created_at)))
    } catch (err) {
      setRows([])
      setAuthority(null)
      setError(err instanceof Error ? err.message : 'تعذر تحميل قائمة الاعتمادات')
    } finally {
      setLoading(false)
    }
  },[tenantId])

  useEffect(() => {
    const timer = window.setTimeout(() => { void load() }, 0)
    return () => window.clearTimeout(timer)
  },[load])

  const visible = useMemo(() => rows.filter(row => selectedScope === 'all' || row.entity === selectedScope),[rows,selectedScope])
  const canApprove = (row: ApprovalRecord) => authority?.director ||
    authority?.delegations.some(d =>
      (d.scope === row.entity || d.scope === '*') &&
      Number(d.maxAmount) >= row.amount && new Date(d.validUntil).getTime() > Date.now()
    ) || false

  async function decide(row: ApprovalRecord, action: 'approve' | 'reject') {
    if (!canApprove(row) || busyKey) return
    const rejectionReason = action === 'reject' ? window.prompt('سبب الإعادة للتعديل (إلزامي):') : null
    if (action === 'reject' && !rejectionReason?.trim()) return
    if (action === 'approve' && !window.confirm(`اعتماد ${row.label}: ${row.document} بقيمة ${riyal(row.amount)}؟\nسيُسجل اسم المعتمد ووقت الموافقة.`)) return
    setBusyKey(row.key)
    try {
      const response = row.entity === 'treasury_transfer'
        ? action === 'approve'
          ? await supabase.rpc('wathiq_execute_internal_transfer',{p_id:row.id})
          : await supabase.rpc('wathiq_reject_internal_transfer',{p_id:row.id,p_reason:rejectionReason?.trim() || ''})
        : action === 'approve'
          ? await supabase.rpc('wathiq_approve_financial', { p_entity: row.entity,p_id: row.id })
          : await supabase.rpc('wathiq_reject_financial',{p_entity:row.entity,p_id:row.id,p_reason:rejectionReason?.trim() || ''})
      if (response.error) throw response.error
      toast.success(action === 'approve' ? 'تم الاعتماد والتوثيق' : 'أعيدت المعاملة إلى المسودة مع تسجيل السبب')
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر تنفيذ القرار')
    } finally { setBusyKey(null) }
  }

  return (
    <div className="wq-finance-workspace" dir="rtl">
      <div className="wq-finance-workspace-head">
        <div>
          <div className="wq-workspace-eyebrow"><ShieldCheck size={17} aria-hidden="true"/> الرقابة المالية · فصل الواجبات</div>
          <h1>مركز الاعتمادات المالية</h1>
          <p>كل معاملة تُراجع أولًا لدى الإدارة المختصة، ثم يعتمدها المدير المالي أو المدير العام أو المفوض ضمن حدود تفويضه. يعتمد القرار على صلاحيات قاعدة البيانات لا على أزرار الشاشة.</p>
        </div>
        <button type="button" className="btn btn-ghost" onClick={()=>void load()} disabled={loading}><RefreshCw size={17} aria-hidden="true"/> تحديث</button>
      </div>
      {error && <div role="alert" className="wq-finance-workspace-warning"><AlertTriangle size={19} aria-hidden="true"/><span>{error}</span></div>}
      <div className="wq-finance-summary">
        <div><span>بانتظار قرار مالي</span><strong>{rows.length}</strong></div>
        <div><span>قيمة الطلبات</span><strong>{riyal(rows.reduce((sum,item)=>sum+item.amount,0))}</strong></div>
        <div><span>الاعتماد</span><strong>{authority?.director ? 'مخول بالكامل' : authority?.delegations?.length ? 'وفق التفويض' : 'عرض فقط'}</strong></div>
      </div>
      <div className="wq-finance-filters">
        <label htmlFor="approval-scope">نوع المعاملة</label>
        <select id="approval-scope" value={selectedScope} onChange={e=>setSelectedScope(e.target.value)}>
          <option value="all">جميع المعاملات</option>
          {FINANCIAL_SCOPES.map(s=><option key={s.entity} value={s.entity}>{s.title}</option>)}
        </select>
        <span>إجمالي المعروض: {visible.length}</span>
      </div>
      <div className="wq-finance-list">
        {loading ? <p className="wq-finance-empty"><Clock3 size={20} aria-hidden="true"/> جارٍ تحميل الاعتمادات...</p> :
          visible.length===0 ? <p className="wq-finance-empty"><ClipboardCheck size={20} aria-hidden="true"/> لا توجد معاملات بانتظار الاعتماد ضمن هذا التصنيف.</p> : (
          <div className="wq-responsive-table"><table>
            <thead><tr><th>نوع المعاملة</th><th>الرقم / المرجع</th><th>القيمة</th><th>تاريخ الإحالة</th><th>حالة التفويض</th><th>القرار</th></tr></thead>
            <tbody>{visible.map(row=><tr key={row.key}>
              <td>{row.label}</td><td><strong>{row.document}</strong></td>
              <td>{riyal(row.amount)}</td>
              <td>{row.created_at?.slice(0,10) || '—'}</td>
              <td>{canApprove(row) ? 'مخول' : 'غير مخول'}</td>
              <td><div className="wq-finance-row-actions">
                <button type="button" className="btn btn-primary btn-sm" disabled={!canApprove(row)||busyKey!==null}
                  onClick={()=>void decide(row,'approve')}>اعتماد</button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={!canApprove(row)||busyKey!==null}
                  onClick={()=>void decide(row,'reject')}><XCircle size={14} aria-hidden="true"/> إعادة</button>
              </div></td>
            </tr>)}</tbody>
          </table></div>
        )}
      </div>
      <p className="wq-finance-workspace-footnote">الموافقة على المستند لا تعني صرفه فعليًا أو ترحيله؛ لكل إجراء تنفيذ مستقل ومصرح به. ولا يفعّل هذا المركز دون ترحيل قواعد الأمان واختبارات الصلاحيات.</p>
    </div>
  )
}
