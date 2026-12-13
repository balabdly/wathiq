'use client'
import { Suspense, useCallback, useEffect, useState, useRef } from 'react'
import { useSearchParams } from 'next/navigation'
import { saudiCalendarToday } from '@/lib/hrRecruitment'
import { DEFAULT_DOCUMENT_NOTICE_DAYS, documentAlertLevel, documentDaysRemaining } from '@/lib/hrDocumentExpiry'
import { useStore } from '@/hooks/useStore'
import { supabase } from '@/lib/supabase'
import { formatDate } from '@/lib/utils'
import { FileText, Plus, Pencil, Trash2, X, Save, Upload, Download, Search, Bell } from 'lucide-react'
import toast from 'react-hot-toast'

// ══════════════════════════════════════
// Types
// ══════════════════════════════════════
type Document = {
  id: number; employee_id: number; doc_type: string; name: string
  doc_number?: string; issue_date?: string; expiry_date?: string
  place_of_issue?: string; notify_days: number | null
  file_data?: string; file_name?: string
  profileField?: 'iqama' | 'passport'
  notes?: string; employee?: { name: string; job_title?: string | null }
}

type HREmployee = {
  id: number; employee_number?: string
  iqama_number: string | null; iqama_expiry: string | null
  passport_number: string | null; passport_expiry: string | null
  employee?: { name: string; job_title?: string | null }
}

// ══════════════════════════════════════
// حساب مستوى التنبيه
// ══════════════════════════════════════
function getAlertLevel(days: number | null, noticeDays: number | null): {
  level: 'none' | 'early' | 'warning' | 'critical' | 'urgent' | 'expired'
  label: string; color: string; bg: string; rowBg: string
} {
  if (days === null) return { level: 'none', label: 'بدون انتهاء', color: 'var(--text3)', bg: 'transparent', rowBg: 'transparent' }
  const level = documentAlertLevel(days, noticeDays ?? DEFAULT_DOCUMENT_NOTICE_DAYS)
  if (level === 'expired')  return { level: 'expired',  label: `منتهي منذ ${Math.abs(days)} يوم`, color: '#7f1d1d', bg: '#fee2e2', rowBg: '#fff5f5' }
  if (level === 'urgent')  return { level: 'urgent',   label: days === 0 ? 'تنتهي اليوم' : `${days} يوم — حرج جداً`,        color: '#c81e1e', bg: '#fecaca', rowBg: '#fff5f5' }
  if (level === 'critical') return { level: 'critical', label: `🔴 ${days} يوم — حرج`,             color: '#dc2626', bg: '#fef2f2', rowBg: '#fff8f8' }
  if (level === 'warning') return { level: 'warning',  label: `🟠 ${days} يوم — تحذير`,           color: '#c2410c', bg: '#ffedd5', rowBg: '#fffbf5' }
  if (level === 'early') return { level: 'early',    label: `🟡 ${days} يوم — تحذير مبكر`,      color: '#92400e', bg: '#fef9c3', rowBg: '#fefff5' }
  return { level: 'none', label: `✓ ${days} يوم`, color: '#0ea77b', bg: '#dcfce7', rowBg: 'transparent' }
}

// ══════════════════════════════════════
// مودال إضافة / تعديل وثيقة
// ══════════════════════════════════════
type DocumentSubmission = Omit<Document, 'id' | 'employee' | 'profileField' | 'issue_date' | 'expiry_date' | 'file_data' | 'file_name'> & {
  id?: number; issue_date: string | null; expiry_date: string | null; file_data: string | null; file_name: string | null
}

function DocumentModal({ doc, employees, defaultEmployeeId, onClose, onSave }: {
  doc: Document | null
  employees: HREmployee[]
  defaultEmployeeId?: number
  onClose: () => void
  onSave: (d: DocumentSubmission) => Promise<void>
}) {
  const [saving, setSaving] = useState(false)
  const [fileData, setFileData] = useState<{ name: string; data: string } | null>(
    doc?.file_data ? { name: doc.file_name || 'file', data: doc.file_data } : null
  )
  const fileRef = useRef<HTMLInputElement>(null)
  const initialEmployeeId = String(doc?.employee_id || defaultEmployeeId || '')
  const initialDocType = doc?.doc_type || 'هوية وطنية'
  function suggestedDocumentName(employeeId: string, docType: string) {
    const employee = employees.find(item => String(item.id) === employeeId)
    const firstName = employee?.employee?.name?.split(' ')[0]
    return firstName && docType ? `${docType} — ${firstName}` : ''
  }
  const [form, setForm] = useState({
    employee_id:    initialEmployeeId,
    doc_type:       initialDocType,
    name:           doc?.name || suggestedDocumentName(initialEmployeeId, initialDocType),
    doc_number:     doc?.doc_number     || '',
    place_of_issue: doc?.place_of_issue || '',
    issue_date:     doc?.issue_date     || '',
    expiry_date:    doc?.expiry_date    || '',
    notify_days:    doc?.notify_days    ?? DEFAULT_DOCUMENT_NOTICE_DAYS,
    notes:          doc?.notes          || '',
  })
  const set = <K extends keyof typeof form,>(key: K, value: typeof form[K]) =>
    setForm(previous => ({ ...previous, [key]: value }))

  function changeDocumentIdentity(employeeId: string, docType: string) {
    setForm(previous => ({
      ...previous,
      employee_id: employeeId,
      doc_type: docType,
      name: suggestedDocumentName(employeeId, docType) || previous.name,
    }))
  }

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; if (!file) return
    if (!['application/pdf', 'image/jpeg', 'image/png'].includes(file.type)) {
      toast.error('اختر ملف PDF أو صورة JPEG أو PNG')
      return
    }
    if (file.size > 5 * 1024 * 1024) { toast.error('الملف أكبر من 5MB'); return }
    const reader = new FileReader()
    reader.onload = ev => setFileData({ name: file.name, data: ev.target?.result as string })
    reader.readAsDataURL(file)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.employee_id) { toast.error('اختر الموظف'); return }
    if (!form.name.trim()) { toast.error('أدخل اسم الوثيقة'); return }
    if (form.issue_date && form.expiry_date && form.expiry_date < form.issue_date) {
      toast.error('تاريخ الانتهاء يجب ألا يسبق تاريخ الإصدار')
      return
    }
    setSaving(true)
    await onSave({
      ...(doc ? { id: doc.id } : {}), ...form,
      employee_id: Number(form.employee_id),
      issue_date: form.issue_date || null,
      expiry_date: form.expiry_date || null,
      file_data: fileData?.data || null,
      file_name: fileData?.name || null,
    })
    setSaving(false)
  }

  const DOC_TYPES = ['هوية وطنية','إقامة','جواز سفر','عقد عمل','شهادة خبرة','شهادة دراسية','رخصة قيادة','تأمين صحي','رخصة عمل','تصريح عمل','بطاقة الكهرباء','شهادة هيئة المهندسين','تأهيل فني','أخرى']

  return (
    <div className="modal-overlay" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" style={{ maxWidth: '580px' }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="font-bold text-gray-800">{doc ? 'تعديل وثيقة' : 'إضافة وثيقة'}</h3>
          <button onClick={onClose} style={{ padding: '4px', borderRadius: '8px', border: 'none', background: 'none', cursor: 'pointer' }}><X style={{ width: '20px', height: '20px', color: 'var(--text3)' }} /></button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>

            {/* الموظف */}
            <div>
              <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, color: 'var(--text2, #374151)', marginBottom: '6px' }}>الموظف <span style={{ color: '#ef4444' }}>*</span></label>
              <select value={form.employee_id} onChange={e => changeDocumentIdentity(e.target.value, form.doc_type)} className="select" required>
                <option value="">— اختر موظف —</option>
                {employees.map(e => (
                  <option key={e.id} value={e.id}>
                    {e.employee_number ? `#${e.employee_number} — ` : ''}{e.employee?.name} — {e.employee?.job_title}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, color: 'var(--text2, #374151)', marginBottom: '6px' }}>نوع الوثيقة</label>
                <select value={form.doc_type} onChange={e => changeDocumentIdentity(form.employee_id, e.target.value)} className="select">
                  {!DOC_TYPES.includes(form.doc_type) && <option>{form.doc_type}</option>}
                  {DOC_TYPES.map(t => <option key={t}>{t}</option>)}
                </select>

              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, color: 'var(--text2, #374151)', marginBottom: '6px' }}>الاسم <span style={{ color: '#ef4444' }}>*</span></label>
                <input
                  value={form.name}
                  onChange={e => set('name', e.target.value)}
                  className="input" required
                  placeholder={form.doc_type === 'أخرى' ? 'اكتب اسم الوثيقة...' : 'مثال: هوية محمد'}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, color: 'var(--text2, #374151)', marginBottom: '6px' }}>رقم الوثيقة</label>
                <input value={form.doc_number} onChange={e => set('doc_number', e.target.value)} className="input" dir="ltr" placeholder="1XXXXXXXXX" />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, color: 'var(--text2, #374151)', marginBottom: '6px' }}>مكان الإصدار</label>
                <input value={form.place_of_issue} onChange={e => set('place_of_issue', e.target.value)} className="input" placeholder="مثال: الرياض، جدة..." />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, color: 'var(--text2, #374151)', marginBottom: '6px' }}>تاريخ الإصدار</label>
                <input type="date" value={form.issue_date} onChange={e => set('issue_date', e.target.value)} className="input" />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, color: 'var(--text2, #374151)', marginBottom: '6px' }}>تاريخ الانتهاء</label>
                <input type="date" value={form.expiry_date} onChange={e => set('expiry_date', e.target.value)} className="input" />
              </div>
            </div>

            {/* مستويات التنبيه المرئية */}
            <div>
              <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, color: 'var(--text2, #374151)', marginBottom: '6px' }}>
                التنبيه قبل الانتهاء
                <span style={{ fontSize: '0.72rem', color: 'var(--text3)', marginRight: '8px' }}>
                  (اختر متى تبدأ الوثيقة بالظهور في التنبيهات)
                </span>
              </label>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {[
                  { days: 60, label: '60 يوم', color: '#92400e', bg: '#fef9c3' },
                  { days: 30, label: '30 يوم', color: '#c2410c', bg: '#ffedd5' },
                  { days: 10, label: '10 أيام', color: '#dc2626', bg: '#fef2f2' },
                  { days: 3,  label: '3 أيام',  color: '#c81e1e', bg: '#fecaca' },
                ].map(opt => (
                  <button key={opt.days} type="button"
                    onClick={() => set('notify_days', opt.days)}
                    style={{
                      padding: '6px 12px', borderRadius: '20px', border: '2px solid',
                      cursor: 'pointer', fontSize: '0.78rem', fontWeight: 600,
                      borderColor: form.notify_days === opt.days ? opt.color : 'var(--border)',
                      background: form.notify_days === opt.days ? opt.bg : 'transparent',
                      color: form.notify_days === opt.days ? opt.color : 'var(--text3)',
                    }}>
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* رفع ملف */}
            <div>
              <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, color: 'var(--text2, #374151)', marginBottom: '6px' }}>رفع ملف (PDF/صورة)</label>
              <input ref={fileRef} type="file" accept=".pdf,.jpg,.jpeg,.png" className="hidden" onChange={handleFile} />
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <button type="button" onClick={() => fileRef.current?.click()} className="btn btn-ghost btn-sm" style={{ border: '1px solid var(--border)' }}>
                  <Upload style={{ width: '14px', height: '14px' }} /> {fileData ? 'تغيير' : 'رفع ملف'}
                </button>
                {fileData && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.8rem', color: '#0ea77b' }}>
                    <FileText style={{ width: '16px', height: '16px' }} />
                    <span>{fileData.name}</span>
                    <button type="button" onClick={() => setFileData(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#c81e1e' }}>
                      <X style={{ width: '14px', height: '14px' }} />
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, color: 'var(--text2, #374151)', marginBottom: '6px' }}>ملاحظات</label>
              <textarea value={form.notes} onChange={e => set('notes', e.target.value)} className="input" style={{ minHeight: '60px', resize: 'none' }} />
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" onClick={onClose} className="btn btn-ghost">إلغاء</button>
            <button type="submit" disabled={saving} className="btn btn-primary">
              {saving ? <span style={{ width: '16px', height: '16px', border: '2px solid rgba(255,255,255,0.3)', borderTopColor: 'white', borderRadius: '50%', animation: 'spin 0.8s linear infinite', display: 'inline-block' }} /> : <Save style={{ width: '16px', height: '16px' }} />} حفظ
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ══════════════════════════════════════
// الصفحة الرئيسية
// ══════════════════════════════════════
function DocsTable({ list, showEmp = true, isAdmin, getDays, onEdit, onDelete }: {
  list: Document[]
  showEmp?: boolean
  isAdmin: boolean
  getDays: (document: Document) => number | null
  onEdit: (document: Document) => void
  onDelete: (id: number) => void
}) {
  if (list.length === 0) return (
    <div style={{ padding: '50px', textAlign: 'center', color: 'var(--text3)' }}>
      <FileText style={{ width: '40px', height: '40px', color: 'var(--border)', margin: '0 auto 10px' }} />
      <p>لا توجد وثائق</p>
    </div>
  )
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
        <thead>
          <tr style={{ background: 'var(--bg2)', borderBottom: '2px solid var(--border)' }}>
            {showEmp && <th style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 700, color: 'var(--text3)', fontSize: '0.75rem' }}>الموظف</th>}
            <th style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 700, color: 'var(--text3)', fontSize: '0.75rem' }}>نوع الوثيقة</th>
            <th style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 700, color: 'var(--text3)', fontSize: '0.75rem' }}>الرقم</th>
            <th style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 700, color: 'var(--text3)', fontSize: '0.75rem' }}>مكان الإصدار</th>
            <th style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 700, color: 'var(--text3)', fontSize: '0.75rem' }}>تاريخ الإصدار</th>
            <th style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 700, color: 'var(--text3)', fontSize: '0.75rem' }}>تاريخ الانتهاء</th>
            <th style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 700, color: 'var(--text3)', fontSize: '0.75rem' }}>الحالة</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {list.map(d => {
            const days = getDays(d)
            const alert = getAlertLevel(days, d.notify_days)
            const isUrgent = alert.level === 'urgent'
            return (
              <tr key={d.profileField ? `${d.employee_id}-${d.profileField}` : d.id} style={{ borderBottom: '1px solid var(--bg2)', background: alert.rowBg }}>
                {showEmp && (
                  <td style={{ padding: '10px 14px' }}>
                    <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>{d.employee?.name || '—'}</div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text3)' }}>{d.employee?.job_title}</div>
                  </td>
                )}
                <td style={{ padding: '10px 14px' }}>
                  <span className="badge badge-blue" style={{ fontSize: '0.72rem' }}>{d.doc_type}</span>
                  <div style={{ fontSize: '0.75rem', fontWeight: 600, marginTop: '2px' }}>{d.name}</div>
                </td>
                <td style={{ padding: '10px 14px', fontFamily: 'monospace', fontSize: '0.8rem', color: 'var(--text3)' }}>{d.doc_number || '—'}</td>
                <td style={{ padding: '10px 14px', fontSize: '0.8rem', color: 'var(--text3)' }}>{d.place_of_issue || '—'}</td>
                <td style={{ padding: '10px 14px', fontSize: '0.82rem' }}>{formatDate(d.issue_date)}</td>
                <td style={{ padding: '10px 14px', fontSize: '0.82rem', fontWeight: days !== null && days <= 10 ? 700 : 400 }}>{formatDate(d.expiry_date)}</td>
                <td style={{ padding: '10px 14px' }}>
                  {days !== null ? (
                    <span style={{
                      background: alert.bg, color: alert.color,
                      borderRadius: '20px', padding: '3px 10px',
                      fontSize: '0.72rem', fontWeight: 700,
                      animation: isUrgent ? 'pulse 1.5s infinite' : 'none',
                      display: 'inline-block',
                    }}>
                      {alert.label}
                    </span>
                  ) : (
                    <span style={{ color: 'var(--text3)', fontSize: '0.78rem' }}>بدون انتهاء</span>
                  )}
                </td>
                <td style={{ padding: '10px 14px' }}>
                  <div style={{ display: 'flex', gap: '4px', justifyContent: 'flex-end' }}>
                    {d.file_data && /^data:(application\/pdf|image\/jpeg|image\/png);base64,/i.test(d.file_data) && (
                      <a href={d.file_data} download={d.file_name} className="btn btn-ghost btn-xs" style={{ color: '#1a56db' }}>
                        <Download style={{ width: '13px', height: '13px' }} />
                      </a>
                    )}
                    {isAdmin && !d.profileField && (
                      <button onClick={() => onEdit(d)} className="btn btn-ghost btn-xs">
                        <Pencil style={{ width: '13px', height: '13px' }} />
                      </button>
                    )}
                    {isAdmin && !d.profileField && (
                      <button onClick={() => onDelete(d.id)} className="btn btn-ghost btn-xs" style={{ color: '#c81e1e' }}>
                        <Trash2 style={{ width: '13px', height: '13px' }} />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export default function DocumentsPage() {
  return <Suspense fallback={<p role="status">جاري تحميل الوثائق…</p>}><DocumentsRegister /></Suspense>
}

function DocumentsRegister() {
  const searchParams = useSearchParams()
  const { tenant, currentUser } = useStore()
  const [docs, setDocs] = useState<Document[]>([])
  const [hrEmployees, setHrEmployees] = useState<HREmployee[]>([])
  const [loading, setLoading] = useState(false)
  const [showModal, setShowModal] = useState(false)
  const [editDoc, setEditDoc] = useState<Document | null>(null)
  const [activeTab, setActiveTab] = useState<'by_employee' | 'alerts' | 'all'>('by_employee')
  const [employeeSelection, setSelectedEmpId] = useState<number | null | undefined>()
  const [searchEmp, setSearchEmp] = useState('')
  const [filterType, setFilterType] = useState('')
  const isAdmin = currentUser?.role === 'مدير عام'
  const today = saudiCalendarToday()
  const requestedEmployeeId = Number(searchParams.get('employee'))
  const selectedEmpId = employeeSelection === undefined
    ? hrEmployees.find(employee => employee.id === requestedEmployeeId)?.id ?? null
    : employeeSelection

  const tenantId = tenant?.id
  const load = useCallback(async (isCurrent: () => boolean = () => true) => {
    if (!tenantId) return
    setLoading(true)
    const [docsRes, empRes] = await Promise.all([
      supabase.from('hr_documents')
        .select('*, employee:hr_employees!hr_documents_employee_id_fkey(name, job_title)')
        .eq('tenant_id', tenantId)
        .order('expiry_date').overrideTypes<Document[], { merge: false }>(),
      supabase.from('hr_employees')
        .select('id, employee_number, name, job_title, iqama_number, iqama_expiry, passport_number, passport_expiry')
        .eq('tenant_id', tenantId)
        .order('employee_number'),
    ])
    if (!isCurrent()) return
    if (docsRes.error || empRes.error) {
      toast.error('تعذر تحميل سجل الوثائق')
      setLoading(false)
      return
    }
    const registered = docsRes.data || []
    const registeredKeys = new Set(registered.map(document => `${document.employee_id}:${document.doc_type}:${document.doc_number || ''}`))
    const profileDocuments = (empRes.data || []).flatMap(employee => {
      const entries = [
        { profileField: 'iqama' as const, doc_type: 'إقامة', doc_number: employee.iqama_number, expiry_date: employee.iqama_expiry },
        { profileField: 'passport' as const, doc_type: 'جواز سفر', doc_number: employee.passport_number, expiry_date: employee.passport_expiry },
      ]
      return entries.flatMap(({ profileField, doc_type, doc_number, expiry_date }) => {
        if (!expiry_date || registeredKeys.has(`${employee.id}:${doc_type}:${doc_number || ''}`)) return []
        return [{
          id: employee.id, employee_id: employee.id, profileField, doc_type,
          doc_number: doc_number ?? undefined, expiry_date, name: 'من ملف الموظف',
          notify_days: DEFAULT_DOCUMENT_NOTICE_DAYS, employee: { name: employee.name, job_title: employee.job_title },
        }]
      })
    })
    setDocs([...registered, ...profileDocuments])
    setHrEmployees((empRes.data || []).map((e) => ({
      ...e,
      employee: { name: e.name, job_title: e.job_title },
    })))
    setLoading(false)
  }, [tenantId])

  useEffect(() => {
    if (!tenantId) return
    let current = true
    const timer = window.setTimeout(() => { void load(() => current) }, 0)
    return () => {
      current = false
      window.clearTimeout(timer)
    }
  }, [tenantId, load])

  async function handleSave(data: DocumentSubmission) {
    if (!tenant) return
    const { id, ...fields } = data
    const payload = { ...fields, tenant_id: tenant.id }
    const operation = id
      ? supabase.from('hr_documents').update(payload).eq('id', id).eq('tenant_id', tenant.id)
      : supabase.from('hr_documents').insert(payload)
    const { error } = await operation.select('id').single()
    if (error) { toast.error('تعذر حفظ الوثيقة'); return }
    await load()
    setShowModal(false); setEditDoc(null)
    toast.success('تم الحفظ ✅')
  }

  async function handleDelete(id: number) {
    if (!tenantId || !confirm('حذف هذه الوثيقة؟')) return
    const { error } = await supabase.from('hr_documents').delete()
      .eq('id', id).eq('tenant_id', tenantId).select('id').single()
    if (error) { toast.error('تعذر حذف الوثيقة'); return }
    setDocs(d => d.filter(x => x.profileField || x.id !== id))
    toast.success('تم الحذف')
  }

  // ── حسابات التنبيهات ──
  const getDays = (document: Document) => documentDaysRemaining(document.expiry_date, today)
  const getLevel = (document: Document) => documentAlertLevel(
    getDays(document), document.notify_days ?? DEFAULT_DOCUMENT_NOTICE_DAYS,
  )
  const levelCounts = { none: 0, expired: 0, urgent: 0, critical: 0, warning: 0, early: 0 }
  const employeeCounts = new Map<number, { documents: number; alerts: number }>()
  for (const document of docs) {
    const level = getLevel(document)
    levelCounts[level] += 1
    const counts = employeeCounts.get(document.employee_id) ?? { documents: 0, alerts: 0 }
    counts.documents += 1
    if (level !== 'none') counts.alerts += 1
    employeeCounts.set(document.employee_id, counts)
  }
  const { expired, urgent, critical, warning, early } = levelCounts
  const alertCount = docs.length - levelCounts.none

  // ── الموظفون المفلترون للبحث ──
  const filteredEmps = hrEmployees.filter(e =>
    !searchEmp || e.employee?.name?.includes(searchEmp) ||
    (e.employee_number && e.employee_number.includes(searchEmp))
  )

  // ── وثائق الموظف المختار ──
  const empDocs = selectedEmpId
    ? docs.filter(d => d.employee_id === selectedEmpId)
    : []

  // ── وثائق التنبيهات مرتبة ──
  const alertDocs = docs
    .filter(d => getLevel(d) !== 'none')
    .sort((a, b) => getDays(a)! - getDays(b)!)

  // ── كل الوثائق مع فلتر ──
  const allFiltered = filterType ? docs.filter(d => d.doc_type === filterType) : docs
  const docTypes = Array.from(new Set(docs.map(d => d.doc_type)))

  // ── جدول الوثائق المشترك ──
  function handleEditDocument(document: Document) {
    setEditDoc(document)
    setShowModal(true)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }} className="fade-in">
      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.6; }
        }
      `}</style>

      <div>
        <h1 className="text-xl font-bold text-gray-800" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <FileText style={{ width: '20px', height: '20px', color: 'var(--primary)' }} /> وثائق الموظفين
        </h1>
        <p className="text-gray-400 text-sm" style={{ marginTop: '2px' }}>إدارة ومتابعة وثائق وهويات الموظفين مع تنبيهات الانتهاء</p>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'إجمالي الوثائق', value: docs.length,  color: '#1a56db', bg: '#eff6ff' },
          { label: 'تحذير مبكر (60)',  value: early,       color: '#92400e', bg: '#fef9c3' },
          { label: 'تحذير (30)',       value: warning,     color: '#c2410c', bg: '#ffedd5' },
          { label: 'حرج (10)',         value: critical,    color: '#dc2626', bg: '#fef2f2' },
          { label: 'حرج جداً (3)',     value: urgent,      color: '#c81e1e', bg: '#fecaca' },
          { label: 'منتهية',           value: expired,     color: '#7f1d1d', bg: '#fee2e2' },
        ].map(kpi => (
          <div key={kpi.label} className="card" style={{ padding: '12px', textAlign: 'center' }}>
            <div style={{ fontSize: '1.4rem', fontWeight: 700, color: kpi.color }}>{kpi.value}</div>
            <div style={{ fontSize: '0.68rem', color: 'var(--text3)', marginTop: '3px' }}>{kpi.label}</div>
          </div>
        ))}
      </div>

      {/* التابات */}
      <div style={{ display: 'flex', gap: '6px', background: '#e5e7eb', padding: '5px', borderRadius: '12px', width: 'fit-content' }}>
        {[
          { id: 'by_employee' as const, label: '👤 بالموظف' },
          { id: 'alerts' as const,      label: `🔔 التنبيهات${alertCount > 0 ? ` (${alertCount})` : ''}` },
          { id: 'all' as const,         label: '📋 كل الوثائق' },
        ].map(t => (
          <button key={t.id} onClick={() => setActiveTab(t.id)}
            style={{
              padding: '7px 16px', borderRadius: '8px', fontSize: '0.85rem',
              fontWeight: 600, border: 'none', cursor: 'pointer', transition: 'all 0.2s',
              background: activeTab === t.id ? 'white' : 'transparent',
              color: activeTab === t.id ? 'var(--primary)' : 'var(--text3)',
              boxShadow: activeTab === t.id ? '0 1px 4px rgba(0,0,0,0.1)' : 'none',
            }}>
            {t.label}
          </button>
        ))}
      </div>

      {/* ══ تاب بالموظف ══ */}
      {activeTab === 'by_employee' && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {/* قائمة الموظفين */}
          <div className="card" style={{ padding: '0', overflow: 'hidden', height: 'fit-content' }}>
            <div style={{ padding: '12px', borderBottom: '1px solid var(--border)' }}>
              <div style={{ position: 'relative' }}>
                <Search style={{ width: '14px', height: '14px', color: 'var(--text3)', position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)' }} />
                <input value={searchEmp} onChange={e => setSearchEmp(e.target.value)}
                  className="input" style={{ paddingRight: '28px', fontSize: '0.82rem' }}
                  placeholder="بحث بالاسم أو الرقم..." />
              </div>
            </div>
            <div style={{ maxHeight: '500px', overflowY: 'auto' }}>
              {filteredEmps.map(e => {
                const { documents: empDocCount, alerts: empAlerts } = employeeCounts.get(e.id) ?? { documents: 0, alerts: 0 }
                const isSelected = selectedEmpId === e.id
                return (
                  <div key={e.id}
                    onClick={() => setSelectedEmpId(isSelected ? null : e.id)}
                    style={{
                      padding: '10px 14px', cursor: 'pointer', borderBottom: '1px solid var(--bg2)',
                      background: isSelected ? 'var(--primary-light)' : 'transparent',
                      borderRight: isSelected ? '3px solid var(--primary)' : '3px solid transparent',
                      transition: 'all 0.15s',
                    }}
                    onMouseEnter={e2 => { if (!isSelected) e2.currentTarget.style.background = 'var(--bg2)' }}
                    onMouseLeave={e2 => { if (!isSelected) e2.currentTarget.style.background = 'transparent' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: '0.82rem' }}>{e.employee?.name}</div>
                        {e.employee_number && <div style={{ fontSize: '0.68rem', color: 'var(--text3)' }}>#{e.employee_number}</div>}
                      </div>
                      <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                        {empAlerts > 0 && (
                          <span style={{ background: '#fef2f2', color: '#c81e1e', borderRadius: '10px', padding: '1px 6px', fontSize: '0.65rem', fontWeight: 700 }}>
                            ⚠{empAlerts}
                          </span>
                        )}
                        <span style={{ background: 'var(--bg2)', color: 'var(--text3)', borderRadius: '10px', padding: '1px 6px', fontSize: '0.65rem' }}>
                          {empDocCount}
                        </span>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* وثائق الموظف المختار */}
          <div style={{ gridColumn: 'span 3' }}>
            {!selectedEmpId ? (
              <div className="card" style={{ padding: '60px', textAlign: 'center' }}>
                <Users style={{ width: '44px', height: '44px', color: 'var(--border)', margin: '0 auto 12px' }} />
                <p style={{ color: 'var(--text3)' }}>اختر موظفاً من القائمة لعرض وثائقه</p>
              </div>
            ) : (
              <div className="card" style={{ overflow: 'hidden' }}>
                <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ fontWeight: 700 }}>
                    {hrEmployees.find(e => e.id === selectedEmpId)?.employee?.name} —
                    <span style={{ color: 'var(--text3)', fontWeight: 400, fontSize: '0.82rem', marginRight: '6px' }}>{empDocs.length} وثيقة</span>
                  </div>
                  {isAdmin && (
                    <button onClick={() => { setEditDoc(null); setShowModal(true) }} className="btn btn-primary btn-sm">
                      <Plus style={{ width: '14px', height: '14px' }} /> إضافة وثيقة
                    </button>
                  )}
                </div>
                <DocsTable isAdmin={isAdmin} getDays={getDays} onEdit={handleEditDocument} onDelete={handleDelete} list={empDocs} showEmp={false} />
              </div>
            )}
          </div>
        </div>
      )}

      {/* ══ تاب التنبيهات ══ */}
      {activeTab === 'alerts' && (
        <div className="space-y-4">
          {alertDocs.length === 0 ? (
            <div className="card" style={{ padding: '60px', textAlign: 'center' }}>
              <Bell style={{ width: '44px', height: '44px', color: '#0ea77b', margin: '0 auto 12px' }} />
              <p style={{ color: '#0ea77b', fontWeight: 600 }}>لا توجد وثائق ضمن مهلة التنبيه</p>
            </div>
          ) : (
            <>
              {/* تجميع حسب المستوى */}
              {[
                { level: 'expired',  title: 'منتهية الصلاحية',      color: '#7f1d1d' },
                { level: 'urgent',   title: 'حرج جداً — حتى 3 أيام', color: '#c81e1e' },
                { level: 'critical', title: 'حرج — حتى 10 أيام',  color: '#dc2626' },
                { level: 'warning',  title: 'تحذير — حتى 30 يوم', color: '#c2410c' },
                { level: 'early',    title: 'تحذير مبكر — أكثر من 30 يوم', color: '#92400e' },
              ].map(group => {
                const groupDocs = alertDocs.filter(d => getLevel(d) === group.level)
                if (groupDocs.length === 0) return null
                return (
                  <div key={group.level}>
                    <div style={{ fontWeight: 700, color: group.color, marginBottom: '8px', fontSize: '0.875rem' }}>
                      {group.title} ({groupDocs.length})
                    </div>
                    <div className="card" style={{ overflow: 'hidden' }}>
                      <DocsTable isAdmin={isAdmin} getDays={getDays} onEdit={handleEditDocument} onDelete={handleDelete} list={groupDocs} showEmp={true} />
                    </div>
                  </div>
                )
              })}
            </>
          )}
        </div>
      )}

      {/* ══ تاب كل الوثائق ══ */}
      {activeTab === 'all' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'space-between', flexWrap: 'wrap', alignItems: 'center' }}>
            <select value={filterType} onChange={e => setFilterType(e.target.value)} className="select" style={{ width: 'auto' }}>
              <option value="">كل الأنواع</option>
              {docTypes.map(t => <option key={t}>{t}</option>)}
            </select>
            {isAdmin && (
              <button onClick={() => { setEditDoc(null); setShowModal(true) }} className="btn btn-primary">
                <Plus style={{ width: '16px', height: '16px' }} /> إضافة وثيقة
              </button>
            )}
          </div>
          <div className="card" style={{ overflow: 'hidden' }}>
            {loading ? (
              <div style={{ display: 'flex', justifyContent: 'center', padding: '60px' }}>
                <div style={{ width: '32px', height: '32px', border: '3px solid var(--border)', borderTopColor: '#1a56db', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
              </div>
            ) : (
              <DocsTable isAdmin={isAdmin} getDays={getDays} onEdit={handleEditDocument} onDelete={handleDelete} list={allFiltered} showEmp={true} />
            )}
          </div>
        </div>
      )}

      {/* Modal */}
      {showModal && (
        <DocumentModal
          doc={editDoc}
          employees={hrEmployees}
          defaultEmployeeId={selectedEmpId || undefined}
          onClose={() => { setShowModal(false); setEditDoc(null) }}
          onSave={handleSave}
        />
      )}
    </div>
  )
}

// مكوّن Users للاستخدام داخل الصفحة
function Users({ style }: { style?: React.CSSProperties }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={style}>
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>
      <path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>
    </svg>
  )
}
