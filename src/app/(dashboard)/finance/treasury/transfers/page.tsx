// src/app/(dashboard)/finance/treasury/transfers/page.tsx
'use client'
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { X, ArrowLeftRight } from 'lucide-react'
import toast from 'react-hot-toast'
import { confirmCashSpend } from '@/lib/journal'
import { useTreasury } from '../TreasuryContext'
import type { CashAccount } from '@/lib/treasury-types'

function TransferModal({ cashAccounts, tenantId, onClose, onSave }: {
  cashAccounts: CashAccount[]; tenantId: string; onClose: () => void; onSave: () => void
}) {
  const lbl = { display: 'block', fontSize: '0.875rem', fontWeight: 600, color: 'var(--text)', marginBottom: '6px' } as const
  const [saving, setSaving] = useState(false)
  const today = new Date().toISOString().split('T')[0]
  const [form, setForm] = useState({
    transfer_date:   today,
    from_account_id: cashAccounts[0]?.id ? String(cashAccounts[0].id) : '',
    to_account_id:   cashAccounts[1]?.id ? String(cashAccounts[1].id) : '',
    amount:          '',
    description:     '',
    notes:           '',
  })
  const set = (k: string, v: any) => setForm(f => ({ ...f, [k]: v }))
  const fromAcc = cashAccounts.find(a => a.id === Number(form.from_account_id))
  const toAcc   = cashAccounts.find(a => a.id === Number(form.to_account_id))
  const sameAcc = form.from_account_id === form.to_account_id

  async function handleSave() {
    if (!form.amount || Number(form.amount) <= 0) { toast.error('المبلغ مطلوب'); return }
    if (sameAcc) { toast.error('لا يمكن التحويل للحساب نفسه'); return }
    if (!form.description.trim()) { toast.error('البيان مطلوب'); return }
    // ══ ضابط الرصيد على الحساب المصدر ══
    if (fromAcc && !(await confirmCashSpend(tenantId, fromAcc, Number(form.amount)))) return
    setSaving(true)
    try {
      const amount = Number(form.amount)
      const { data,error } = await supabase.rpc('wathiq_request_internal_transfer',{
        p_from_cash_id: Number(form.from_account_id),
        p_to_cash_id: Number(form.to_account_id),
        p_date: form.transfer_date,
        p_amount: amount,
        p_description: form.description.trim(),
        p_notes: form.notes.trim() || null,
      })
      if (error) throw error
      toast.success(`تم رفع طلب التحويل رقم #${data} لاعتماد المدير المالي. لم يتم صرف المبلغ أو تسجيل قيد.`)
      onSave()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'فشل إنشاء طلب التحويل')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" style={{ maxWidth: '520px' }} onMouseDown={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ArrowLeftRight style={{ width: '18px', height: '18px', color: '#7c3aed' }} />
            تحويل بين الحسابات
          </h3>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '4px', borderRadius: '6px' }}>
            <X style={{ width: '18px', height: '18px' }} />
          </button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '14px', background: '#f5f3ff', borderRadius: '12px', border: '1px solid #e9d5ff' }}>
            <div style={{ flex: 1, textAlign: 'center' }}>
              <div style={{ fontSize: '0.72rem', color: 'var(--text3)', marginBottom: '4px' }}>من</div>
              <div style={{ fontWeight: 700, color: '#c81e1e', fontSize: '0.9rem' }}>{fromAcc ? (fromAcc.account_type === 'صندوق' ? '💰 ' : '🏦 ') + fromAcc.name : '—'}</div>
              {fromAcc && <div style={{ fontSize: '0.72rem', color: 'var(--text3)', marginTop: '2px' }}>رصيد: {(fromAcc.balance || 0).toLocaleString()} ر.س</div>}
            </div>
            <ArrowLeftRight style={{ width: '24px', height: '24px', color: '#7c3aed', flexShrink: 0 }} />
            <div style={{ flex: 1, textAlign: 'center' }}>
              <div style={{ fontSize: '0.72rem', color: 'var(--text3)', marginBottom: '4px' }}>إلى</div>
              <div style={{ fontWeight: 700, color: '#0ea77b', fontSize: '0.9rem' }}>{toAcc ? (toAcc.account_type === 'صندوق' ? '💰 ' : '🏦 ') + toAcc.name : '—'}</div>
              {toAcc && <div style={{ fontSize: '0.72rem', color: 'var(--text3)', marginTop: '2px' }}>رصيد: {(toAcc.balance || 0).toLocaleString()} ر.س</div>}
            </div>
          </div>
          {sameAcc && <div style={{ padding: '8px 14px', background: '#fef2f2', borderRadius: '8px', fontSize: '0.82rem', color: '#c81e1e', fontWeight: 600 }}>⚠️ لا يمكن التحويل للحساب نفسه</div>}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <div>
              <label style={lbl}>من حساب *</label>
              <select value={form.from_account_id} onChange={e => set('from_account_id', e.target.value)} className="select">
                {cashAccounts.map(a => <option key={a.id} value={a.id}>{a.account_type === 'صندوق' ? '💰' : '🏦'} {a.name}</option>)}
              </select>
            </div>
            <div>
              <label style={lbl}>إلى حساب *</label>
              <select value={form.to_account_id} onChange={e => set('to_account_id', e.target.value)} className="select">
                {cashAccounts.map(a => <option key={a.id} value={a.id}>{a.account_type === 'صندوق' ? '💰' : '🏦'} {a.name}</option>)}
              </select>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <div>
              <label style={lbl}>المبلغ *</label>
              <input type="number" value={form.amount} onChange={e => set('amount', e.target.value)} className="input" dir="ltr" min="0" placeholder="0.00" />
            </div>
            <div>
              <label style={lbl}>التاريخ *</label>
              <input type="date" value={form.transfer_date} onChange={e => set('transfer_date', e.target.value)} className="input" />
            </div>
          </div>
          <div>
            <label style={lbl}>البيان *</label>
            <input value={form.description} onChange={e => set('description', e.target.value)} className="input" placeholder="مثال: تغذية صندوق الفرع" />
          </div>
          {Number(form.amount) > 0 && !sameAcc && fromAcc && toAcc && (
            <div style={{ padding: '12px 16px', background: '#f5f3ff', borderRadius: '10px', border: '1px solid #e9d5ff', fontSize: '0.8rem' }}>
              <div style={{ fontWeight: 700, marginBottom: '8px', color: '#7c3aed' }}>📋 القيد المحاسبي:</div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', borderBottom: '1px solid #e9d5ff' }}>
                <span>مدين — {toAcc.name}</span>
                <span style={{ fontWeight: 700, color: '#0ea77b' }}>{Number(form.amount).toLocaleString()} ر.س</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0' }}>
                <span>دائن — {fromAcc.name}</span>
                <span style={{ fontWeight: 700, color: '#c81e1e' }}>{Number(form.amount).toLocaleString()} ر.س</span>
              </div>
            </div>
          )}
        </div>
        <div className="modal-footer">
          <button onClick={onClose} className="btn btn-ghost">إلغاء</button>
          <button onClick={handleSave} disabled={saving || sameAcc} className="btn btn-primary" style={{ background: '#7c3aed' }}>
            {saving ? <span style={{ width: '14px', height: '14px', border: '2px solid rgba(255,255,255,0.3)', borderTopColor: 'white', borderRadius: '50%', display: 'inline-block', animation: 'spin 0.8s linear infinite' }} /> : <ArrowLeftRight style={{ width: '15px', height: '15px' }} />}
            تنفيذ التحويل
          </button>
        </div>
      </div>
    </div>
  )
}


// ════════════════════════════════════════
// الصفحة
// ════════════════════════════════════════
export default function TransfersPage() {
  const { tenantId, cashAccounts, reloadAll } = useTreasury()
  const [showTransferModal, setShowTransferModal] = useState(false)
  const [transferRequests, setTransferRequests] = useState<Array<{ id:number; from_cash_account_id:number; to_cash_account_id:number; amount:number; transfer_date:string; description:string; status:string; reference_no:string|null }>>([])
  const [loadingRequests, setLoadingRequests] = useState(false)
  const [loadError, setLoadError] = useState('')
  const activeCash = cashAccounts.filter(a => a.is_active)

  useEffect(() => {
    if (!tenantId) return
    let cancelled = false
    setLoadingRequests(true)
    supabase.from('wathiq_internal_transfer_requests')
      .select('id,from_cash_account_id,to_cash_account_id,amount,transfer_date,description,status,reference_no')
      .eq('tenant_id',tenantId).order('created_at',{ascending:false}).limit(100)
      .then(({data,error}) => {
        if (cancelled) return
        if (error) setLoadError('سجل التحويلات الجديد غير متاح قبل تفعيل ترحيل قاعدة البيانات')
        else { setTransferRequests((data || []) as typeof transferRequests); setLoadError('') }
        setLoadingRequests(false)
      })
    return () => { cancelled = true }
  },[tenantId, showTransferModal])

  function refreshRequests() {
    if (!tenantId) return
    void supabase.from('wathiq_internal_transfer_requests')
      .select('id,from_cash_account_id,to_cash_account_id,amount,transfer_date,description,status,reference_no')
      .eq('tenant_id',tenantId).order('created_at',{ascending:false}).limit(100)
      .then(({data,error}) => {
        if (error) { toast.error('تعذر تحديث طلبات التحويل'); return }
        setTransferRequests((data || []) as typeof transferRequests)
      })
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button onClick={() => setShowTransferModal(true)} className="btn btn-primary" style={{ background: '#7c3aed' }}>
          <ArrowLeftRight style={{ width: '16px', height: '16px' }} /> تحويل جديد
        </button>
      </div>

      <div className="card" style={{ padding: '20px' }}>
        <h2 style={{ marginBottom: '6px' }}>طلبات التحويل الداخلي</h2>
        <p style={{ fontSize: '0.83rem', marginBottom: '16px' }}>إنشاء الطلب لا يحرك النقد أو القيود. التنفيذ يتم في معاملة واحدة بعد اعتماد المالية.</p>
        {loadError && <p role="alert" style={{ color: '#b45309' }}>{loadError}</p>}
        {loadingRequests ? <p>جارٍ تحميل طلبات التحويل...</p> :
          transferRequests.length === 0 ? <p>لا توجد طلبات تحويل بعد</p> :
          <div className="wq-responsive-table"><table>
            <thead><tr><th>الطلب</th><th>من حساب</th><th>إلى حساب</th><th>المبلغ</th><th>التاريخ</th><th>الحالة</th></tr></thead>
            <tbody>{transferRequests.map(request => <tr key={request.id}>
              <td>{request.reference_no || `#${request.id}`}</td>
              <td>{cashAccounts.find(acc => acc.id === request.from_cash_account_id)?.name || request.from_cash_account_id}</td>
              <td>{cashAccounts.find(acc => acc.id === request.to_cash_account_id)?.name || request.to_cash_account_id}</td>
              <td>{Number(request.amount).toLocaleString('ar-SA')} ر.س</td>
              <td>{request.transfer_date}</td>
              <td><span className="badge badge-blue">{request.status}</span></td>
            </tr>)}</tbody>
          </table></div>}
      </div>

      {showTransferModal && (
        <TransferModal cashAccounts={activeCash} tenantId={tenantId!}
          onClose={() => setShowTransferModal(false)}
          onSave={() => { setShowTransferModal(false); refreshRequests(); reloadAll() }} />
      )}
    </div>
  )
}
