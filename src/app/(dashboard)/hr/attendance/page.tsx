'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useStore } from '@/hooks/useStore'
import { supabase } from '@/lib/supabase'
import AttendanceHistory from '@/components/hr/AttendanceHistory'
import { formatDate } from '@/lib/utils'
import { Clock, Plus, Search, Pencil, X, Save, Upload, Download, AlertCircle, CheckCircle2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { downloadExcelWorkbook, readFileAsJson } from '@/lib/excel-io'

type Attendance = {
  id: number
  employee_id: number
  date: string
  status: string
  check_in?: string
  check_out?: string
  hours_worked?: number
  overtime_hours?: number
  notes?: string
  employee?: { name: string; job_title?: string }
}

// ─── ثوابت الاستيراد ────────────────────────────────────────────────────────
const VALID_STATUSES = ['حضور', 'غياب', 'إجازة', 'مأمورية', 'عطلة']

const TEMPLATE_COLUMNS = [
  'اسم الموظف',
  'التاريخ',
  'الحالة',
  'وقت الحضور',
  'وقت الانصراف',
  'ساعات العمل',
  'ساعات إضافية',
  'ملاحظات',
]

// أعمدة اختيارية — لا يُمنع الاستيراد عند غيابها
const OPTIONAL_COLUMNS = ['وقت الحضور', 'وقت الانصراف', 'ساعات العمل', 'ساعات إضافية', 'ملاحظات']
const REQUIRED_COLUMNS = TEMPLATE_COLUMNS.filter(c => !OPTIONAL_COLUMNS.includes(c))

type ImportRow = {
  rowIndex: number
  اسم_الموظف: string
  التاريخ: string
  الحالة: string
  وقت_الحضور: string
  وقت_الانصراف: string
  ساعات_العمل: string
  ساعات_إضافية: string
  ملاحظات: string
  employee_id?: number
  errors: string[]
  valid: boolean
}

// ─── تحميل قالب Excel ────────────────────────────────────────────────────────
async function downloadTemplate() {
  await downloadExcelWorkbook([{
    name: 'الحضور',
    rows: [
      TEMPLATE_COLUMNS,
      ['أحمد محمد', new Date().toISOString().split('T')[0], 'حضور', '08:00', '17:00', '8', '0', ''],
    ],
    colWidths: TEMPLATE_COLUMNS.map(() => 20),
  }], 'قالب_الحضور.xlsx')
}

// ─── تحليل وتحقق من صف الاستيراد ─────────────────────────────────────────
function parseAndValidateRow(
  raw: Record<string, unknown>,
  rowIndex: number,
  employees: { id: number; name: string }[]
): ImportRow {
  const errors: string[] = []

  const اسم_الموظف    = String(raw['اسم الموظف']    ?? '').trim()
  const التاريخ       = String(raw['التاريخ']        ?? '').trim()
  const الحالة        = String(raw['الحالة']          ?? '').trim()
  const وقت_الحضور   = String(raw['وقت الحضور']     ?? '').trim()
  const وقت_الانصراف = String(raw['وقت الانصراف']   ?? '').trim()
  const ساعات_العمل   = String(raw['ساعات العمل']    ?? '').trim()
  const ساعات_إضافية  = String(raw['ساعات إضافية']   ?? '').trim()
  const ملاحظات       = String(raw['ملاحظات']         ?? '').trim()

  // التحقق من الموظف
  let employee_id: number | undefined
  if (!اسم_الموظف) {
    errors.push('اسم الموظف مطلوب')
  } else {
    const match = employees.find(e => e.name.trim() === اسم_الموظف)
    if (!match) errors.push(`الموظف "${اسم_الموظف}" غير موجود في النظام`)
    else employee_id = match.id
  }

  // التحقق من التاريخ
  if (!التاريخ) {
    errors.push('التاريخ مطلوب')
  } else if (!/^\d{4}-\d{2}-\d{2}$/.test(التاريخ) || isNaN(Date.parse(التاريخ))) {
    errors.push('صيغة التاريخ غير صحيحة (المطلوب: YYYY-MM-DD)')
  }

  // التحقق من الحالة
  if (!الحالة) {
    errors.push('الحالة مطلوبة')
  } else if (!VALID_STATUSES.includes(الحالة)) {
    errors.push(`الحالة "${الحالة}" غير مقبولة. القيم المسموح بها: ${VALID_STATUSES.join('، ')}`)
  }

  // التحقق من وقت الحضور (اختياري لكن يجب أن يكون صيغة HH:MM)
  const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)$/
  if (وقت_الحضور !== '' && !timeRegex.test(وقت_الحضور)) {
    errors.push('وقت الحضور غير صحيح (المطلوب: HH:MM مثال: 08:00)')
  }

  // التحقق من وقت الانصراف (اختياري)
  if (وقت_الانصراف !== '' && !timeRegex.test(وقت_الانصراف)) {
    errors.push('وقت الانصراف غير صحيح (المطلوب: HH:MM مثال: 17:00)')
  }

  // التحقق من منطق الحضور/الانصراف
  if (وقت_الحضور !== '' && وقت_الانصراف !== '' &&
      timeRegex.test(وقت_الحضور) && timeRegex.test(وقت_الانصراف)) {
    if (وقت_الانصراف <= وقت_الحضور) {
      errors.push('وقت الانصراف يجب أن يكون بعد وقت الحضور')
    }
  }

  // وقت الانصراف بدون وقت حضور غير منطقي
  if (وقت_الانصراف !== '' && وقت_الحضور === '') {
    errors.push('لا يمكن تسجيل وقت الانصراف بدون وقت الحضور')
  }

  // التحقق من ساعات العمل (اختياري عند غياب/إجازة/مأمورية/عطلة)
  if (ساعات_العمل !== '') {
    const v = Number(ساعات_العمل)
    if (isNaN(v) || v < 0 || v > 24) errors.push('ساعات العمل يجب أن تكون رقمًا بين 0 و 24')
  }

  // التحقق من ساعات إضافية (اختياري)
  if (ساعات_إضافية !== '') {
    const v = Number(ساعات_إضافية)
    if (isNaN(v) || v < 0 || v > 12) errors.push('ساعات إضافية يجب أن تكون رقمًا بين 0 و 12')
  }

  return {
    rowIndex,
    اسم_الموظف,
    التاريخ,
    الحالة,
    وقت_الحضور,
    وقت_الانصراف,
    ساعات_العمل,
    ساعات_إضافية,
    ملاحظات,
    employee_id,
    errors,
    valid: errors.length === 0,
  }
}

// ─── مودال الاستيراد ─────────────────────────────────────────────────────────
function ImportModal({
  employees,
  tenantId,
  branchId,
  onClose,
  onDone,
}: {
  employees: { id: number; name: string }[]
  tenantId: string
  branchId?: number
  onClose: () => void
  onDone: () => void
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [rows, setRows] = useState<ImportRow[]>([])
  const [importing, setImporting] = useState(false)
  const [fileName, setFileName] = useState('')
  const [importReason, setImportReason] = useState('')

  const validRows   = rows.filter(r => r.valid)
  const invalidRows = rows.filter(r => !r.valid)

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return

    const ext = file.name.split('.').pop()?.toLowerCase()
    if (!['xlsx', 'csv'].includes(ext ?? '')) {
      toast.error('نوع الملف غير مدعوم. يُرجى رفع ملف .xlsx أو .csv')
      return
    }
    setFileName(file.name)

    try {
      const json = await readFileAsJson<Record<string, unknown>>(file)

      if (json.length === 0) {
        toast.error('الملف فارغ أو لا يحتوي على بيانات')
        return
      }

      // التحقق من وجود الأعمدة الإلزامية
      const headers = Object.keys(json[0])
      const missing = REQUIRED_COLUMNS.filter(c => !headers.includes(c))
      if (missing.length > 0) {
        toast.error(`الأعمدة التالية مفقودة: ${missing.join('، ')}`)
        setRows([])
        return
      }

      const parsed = json.map((raw, i) => parseAndValidateRow(raw, i + 2, employees))
      setRows(parsed)
    } catch {
      toast.error('تعذّر قراءة الملف. تأكد أن الملف غير تالف.')
    }
  }

  async function handleImport() {
    if (validRows.length === 0 || !importReason.trim()) return
    setImporting(true)
    try {
      const payload = validRows.map(r => ({
        tenant_id: tenantId,
        branch_id: branchId ?? null,
        employee_id: r.employee_id!,
        date: r.التاريخ,
        status: r.الحالة,
        check_in: r.وقت_الحضور || null,
        check_out: r.وقت_الانصراف || null,
        hours_worked: r.ساعات_العمل !== '' ? Number(r.ساعات_العمل) : null,
        overtime_hours: r.ساعات_إضافية !== '' ? Number(r.ساعات_إضافية) : null,
        notes: [importReason.trim(), r.ملاحظات?.trim()].filter(Boolean).join(' · ').slice(0,1000),
      }))

      const { error } = await supabase.from('hr_attendance').insert(payload)
      if (error) throw error

      toast.success(`تم استيراد ${validRows.length} سجل بنجاح ✅`)
      onDone()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'حدث خطأ أثناء الاستيراد'
      toast.error(msg)
    } finally {
      setImporting(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" style={{ maxWidth: '780px', width: '95vw' }} onClick={e => e.stopPropagation()}>
        {/* رأس المودال */}
        <div className="modal-header">
          <h3 className="font-bold text-gray-800" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Upload style={{ width: '18px', height: '18px', color: 'var(--primary)' }} />
            استيراد سجلات الحضور من Excel
          </h3>
          <button onClick={onClose} style={{ padding: '4px', borderRadius: '8px', border: 'none', background: 'none', cursor: 'pointer' }}>
            <X style={{ width: '20px', height: '20px', color: 'var(--text3)' }} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* قسم رفع الملف */}
          <div
            style={{
              border: '2px dashed var(--border)',
              borderRadius: '10px',
              padding: '24px',
              textAlign: 'center',
              background: 'var(--bg2)',
              cursor: 'pointer',
            }}
            onClick={() => fileRef.current?.click()}
          >
            <Upload style={{ width: '32px', height: '32px', color: 'var(--text3)', margin: '0 auto 8px' }} />
            <p style={{ color: 'var(--text2)', fontSize: '0.9rem', fontWeight: 600 }}>
              {fileName || 'انقر أو اسحب ملف Excel هنا'}
            </p>
            <p style={{ color: 'var(--text3)', fontSize: '0.78rem', marginTop: '4px' }}>
              الصيغ المدعومة: .xlsx، .xls، .csv
            </p>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              style={{ display: 'none' }}
              onChange={handleFile}
            />
          </div>

          {/* ملاحظة أسماء الأعمدة */}
          <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '8px', padding: '10px 14px', fontSize: '0.8rem', color: '#1d4ed8' }}>
            <strong>الأعمدة الإلزامية: </strong>{REQUIRED_COLUMNS.join(' | ')}
            <br />
            <strong style={{ color: '#64748b' }}>الأعمدة الاختيارية: </strong>
            <span style={{ color: '#64748b' }}>{OPTIONAL_COLUMNS.join(' | ')}</span>
            <br />
            <span style={{ color: '#64748b', fontSize: '0.75rem' }}>
              أسماء الأعمدة يجب أن تكون مطابقة تمامًا. صيغة الوقت: HH:MM (مثال: 08:00). اسم الموظف يجب أن يطابق الاسم المُسجّل في النظام.
            </span>
          </div>

          {/* ملخص */}
          {rows.length > 0 && (
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <span style={{ background: '#ecfdf5', color: '#0ea77b', borderRadius: '6px', padding: '4px 12px', fontSize: '0.82rem', fontWeight: 600 }}>
                <CheckCircle2 style={{ width: '14px', height: '14px', display: 'inline', marginLeft: '4px' }} />
                {validRows.length} صف صحيح
              </span>
              {invalidRows.length > 0 && (
                <span style={{ background: '#fef2f2', color: '#c81e1e', borderRadius: '6px', padding: '4px 12px', fontSize: '0.82rem', fontWeight: 600 }}>
                  <AlertCircle style={{ width: '14px', height: '14px', display: 'inline', marginLeft: '4px' }} />
                  {invalidRows.length} صف به أخطاء
                </span>
              )}
            </div>
          )}

          {/* جدول المعاينة */}
          {rows.length > 0 && (
            <div style={{ maxHeight: '320px', overflowY: 'auto', overflowX: 'auto', borderRadius: '8px', border: '1px solid var(--border)' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                <thead>
                  <tr style={{ background: 'var(--bg2)', borderBottom: '2px solid var(--border)' }}>
                    <th style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 600, color: 'var(--text2)', whiteSpace: 'nowrap' }}>الصف</th>
                    <th style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 600, color: 'var(--text2)', whiteSpace: 'nowrap' }}>اسم الموظف</th>
                    <th style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 600, color: 'var(--text2)', whiteSpace: 'nowrap' }}>التاريخ</th>
                    <th style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 600, color: 'var(--text2)', whiteSpace: 'nowrap' }}>الحالة</th>
                    <th style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 600, color: 'var(--text2)', whiteSpace: 'nowrap' }}>وقت الحضور</th>
                    <th style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 600, color: 'var(--text2)', whiteSpace: 'nowrap' }}>وقت الانصراف</th>
                    <th style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 600, color: 'var(--text2)', whiteSpace: 'nowrap' }}>ساعات العمل</th>
                    <th style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 600, color: 'var(--text2)', whiteSpace: 'nowrap' }}>ساعات إضافية</th>
                    <th style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 600, color: 'var(--text2)', whiteSpace: 'nowrap' }}>ملاحظات</th>
                    <th style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 600, color: 'var(--text2)', whiteSpace: 'nowrap' }}>الحالة</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(r => (
                    <tr
                      key={r.rowIndex}
                      style={{
                        borderBottom: '1px solid var(--border)',
                        background: r.valid ? undefined : '#fff5f5',
                      }}
                    >
                      <td style={{ padding: '7px 10px', color: 'var(--text3)' }}>{r.rowIndex}</td>
                      <td style={{ padding: '7px 10px', fontWeight: 600 }}>{r.اسم_الموظف || '—'}</td>
                      <td style={{ padding: '7px 10px' }}>{r.التاريخ || '—'}</td>
                      <td style={{ padding: '7px 10px' }}>{r.الحالة || '—'}</td>
                      <td style={{ padding: '7px 10px', textAlign: 'center' }}>{r.وقت_الحضور || '—'}</td>
                      <td style={{ padding: '7px 10px', textAlign: 'center' }}>{r.وقت_الانصراف || '—'}</td>
                      <td style={{ padding: '7px 10px', textAlign: 'center' }}>{r.ساعات_العمل || '—'}</td>
                      <td style={{ padding: '7px 10px', textAlign: 'center' }}>{r.ساعات_إضافية || '—'}</td>
                      <td style={{ padding: '7px 10px', color: 'var(--text3)' }}>{r.ملاحظات || '—'}</td>
                      <td style={{ padding: '7px 10px', minWidth: '160px' }}>
                        {r.valid ? (
                          <span style={{ color: '#0ea77b', fontSize: '0.75rem', fontWeight: 600 }}>✓ صحيح</span>
                        ) : (
                          <div>
                            {r.errors.map((err, i) => (
                              <div key={i} style={{ color: '#c81e1e', fontSize: '0.73rem', display: 'flex', alignItems: 'flex-start', gap: '4px' }}>
                                <AlertCircle style={{ width: '12px', height: '12px', flexShrink: 0, marginTop: '2px' }} />
                                {err}
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {validRows.length>0&&<div className="modal-body"><label>سبب الاستيراد أو مرجع الكشف<input className="input" maxLength={500}
          value={importReason} onChange={event=>setImportReason(event.target.value)} /></label></div>}
        {/* تذييل المودال */}
        <div className="modal-footer">
          <button type="button" onClick={onClose} className="btn btn-ghost">إلغاء</button>
          {rows.length > 0 && validRows.length > 0 && (
            <button
              type="button"
              onClick={handleImport}
              disabled={importing || !importReason.trim()}
              className="btn btn-primary"
            >
              {importing
                ? <span style={{ width: '16px', height: '16px', border: '2px solid rgba(255,255,255,0.3)', borderTopColor: 'white', borderRadius: '50%', animation: 'spin 0.8s linear infinite', display: 'inline-block' }} />
                : <Upload style={{ width: '16px', height: '16px' }} />
              }
              استيراد {validRows.length} سجل صحيح
              {invalidRows.length > 0 && ` (تجاهل ${invalidRows.length} صف بأخطاء)`}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── مودال الانصراف السريع ────────────────────────────────────────────────────
function attendanceTimeError(date: string, checkIn: string, checkOut: string, now = Date.now()) {
  if (checkOut && !checkIn) return 'لا يمكن تسجيل الانصراف بدون وقت الحضور.'
  const start = checkIn ? Date.parse(`${date}T${checkIn}+03:00`) : null
  const end = checkOut ? Date.parse(`${date}T${checkOut}+03:00`) : null
  if (start !== null && start > now) return 'وقت الحضور في المستقبل بتوقيت السعودية.'
  if (end !== null && start !== null) {
    if (end === start) return 'أدخل وقت انصراف مختلفًا عن وقت الحضور.'
    const checkout = end < start ? end + 86_400_000 : end
    if (checkout > now) return 'وقت الانصراف في المستقبل بتوقيت السعودية. احفظ وقت الحضور وأضف الانصراف بعد حدوثه.'
  }
  return ''
}

function attendanceSaveError(error: { code: string; message: string }) {
  if (error.code === '55000') return 'الفترة مقفلة بعد اعتماد الرواتب. يلزم إجراء تسوية.'
  if (error.code === '23505') return 'السجل موجود لهذا اليوم. افتحه لتصحيحه.'
  if (error.code === '42501') return 'لا تملك صلاحية تعديل هذا السجل.'
  if (error.code === 'PGRST116') return 'لم يُحفظ التعديل. حدّث السجل وتحقق من صلاحية تعديله.'
  if (error.message === 'Attendance cannot be entered in the future') return 'وقت الحضور أو الانصراف في المستقبل بتوقيت السعودية.'
  if (error.message === 'Attendance record identity is locked') return 'تاريخ السجل والموظف ثابتان بعد إنشائه.'
  if (error.message === 'A reason is required for manual attendance') return 'أدخل سبب التسجيل أو التصحيح.'
  if (error.message === 'Check-out must follow check-in') return 'تحقق من وقت الحضور والانصراف.'
  return 'تعذّر حفظ السجل. حاول مرة أخرى.'
}

function CheckoutModal({ record, onClose, onSave }: {
  record: Attendance
  onClose: () => void
  onSave: (id: number, checkOut: string, reason: string) => Promise<void>
}) {
  const [checkOut, setCheckOut] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!checkOut) {
      setError('يرجى إدخال وقت الانصراف')
      return
    }
    const validation = attendanceTimeError(record.date, record.check_in || '', checkOut)
    if (validation || !reason.trim()) {
      setError(validation || 'أدخل سبب تسجيل الانصراف.')
      return
    }
    setError('')
    setSaving(true)
    await onSave(record.id, checkOut, reason.trim())
    setSaving(false)
  }

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" style={{ maxWidth: '400px', width: '95vw' }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="font-bold text-gray-800" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Clock style={{ width: '18px', height: '18px', color: '#1a56db' }} />
            تسجيل الانصراف
          </h3>
          <button onClick={onClose} style={{ padding: '4px', borderRadius: '8px', border: 'none', background: 'none', cursor: 'pointer' }}><X style={{ width: '20px', height: '20px', color: 'var(--text3)' }} /></button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '8px', padding: '10px 14px', fontSize: '0.85rem', color: '#1e40af', display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span><strong>الموظف:</strong> {record.employee?.name || `#${record.employee_id}`}</span>
              <span><strong>التاريخ:</strong> {record.date}</span>
              <span><strong>وقت الحضور:</strong> {record.check_in}</span>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, color: 'var(--text2, #374151)', marginBottom: '6px' }}>وقت الانصراف <span style={{ color: '#ef4444' }}>*</span></label>
              <input
                type="time"
                value={checkOut}
                onChange={e => { setCheckOut(e.target.value); setError('') }}
                className="input"
                autoFocus
                required
              />
            </div>
            {error && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#c81e1e', fontSize: '0.82rem', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '6px', padding: '8px 12px' }}>
                <AlertCircle style={{ width: '14px', height: '14px', flexShrink: 0 }} />
                {error}
              </div>
            )}
          </div>
          <div className="modal-body">
            <label>سبب تسجيل الانصراف<textarea className="input" required maxLength={1000}
              value={reason} onChange={event=>setReason(event.target.value)} /></label>
            <p>إذا سبق وقت الانصراف وقت الحضور، يُحتسب في اليوم التالي.</p>
          </div>
          <div className="modal-footer">
            <button type="button" onClick={onClose} className="btn btn-ghost">إلغاء</button>
            <button type="submit" disabled={saving} className="btn btn-primary" style={{ background: '#1a56db' }}>
              {saving
                ? <span style={{ width: '16px', height: '16px', border: '2px solid rgba(255,255,255,0.3)', borderTopColor: 'white', borderRadius: '50%', animation: 'spin 0.8s linear infinite', display: 'inline-block' }} />
                : <Save style={{ width: '16px', height: '16px' }} />
              }
              تسجيل الانصراف
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

type AttendanceEmployee = { id: number; name: string; job_title?: string | null }
type AttendanceSubmission = Omit<Attendance, 'id' | 'employee' | 'check_in' | 'check_out'> & {
  id?: number; check_in: string | null; check_out: string | null
}

function AttendanceModal({ record, employees, onClose, onSave }: {
  record: Attendance | null
  employees: AttendanceEmployee[]
  onClose: () => void
  onSave: (d: AttendanceSubmission) => Promise<void>
}) {
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    employee_id: record?.employee_id ? String(record.employee_id) : '',
    date: record?.date || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()),
    status: record?.status || 'حضور',
    check_in: record?.check_in || '',
    check_out: record?.check_out || '',
    hours_worked: record?.hours_worked || 8,
    overtime_hours: record?.overtime_hours || 0,
    notes: '',
  })
  const [timeError, setTimeError] = useState('')
  const set = <K extends keyof typeof form,>(key: K, value: typeof form[K]) =>
    setForm(previous => ({ ...previous, [key]: value }))

  const isPresent = form.status === 'حضور'

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const validation = attendanceTimeError(form.date, form.check_in, form.check_out)
    if (validation || !form.notes.trim()) {
      setTimeError(validation || 'سبب التسجيل أو التصحيح مطلوب.')
      return
    }
    setTimeError('')
    setSaving(true)
    await onSave({
      ...(record ? { id: record.id } : {}),
      ...form,
      employee_id: Number(form.employee_id),
      check_in: form.check_in || null,
      check_out: form.check_out || null,
    })
    setSaving(false)
  }

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="font-bold text-gray-800">{record ? 'تعديل سجل حضور' : 'تسجيل حضور'}</h3>
          <button onClick={onClose} style={{ padding: '4px', borderRadius: '8px', border: 'none', background: 'none', cursor: 'pointer' }}><X style={{ width: '20px', height: '20px', color: 'var(--text3)' }} /></button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, color: 'var(--text2, #374151)', marginBottom: '6px' }}>الموظف <span style={{ color: '#ef4444' }}>*</span></label>
              <select disabled={Boolean(record)} value={form.employee_id} onChange={e => set('employee_id', e.target.value)} className="select" required>
                <option value="">— اختر موظف —</option>
                {employees.map(e => <option key={e.id} value={e.id}>{e.name} — {e.job_title || '—'}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, color: 'var(--text2, #374151)', marginBottom: '6px' }}>التاريخ</label>
                <input type="date" disabled={Boolean(record)} value={form.date} onChange={e => set('date', e.target.value)} className="input" required />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, color: 'var(--text2, #374151)', marginBottom: '6px' }}>الحالة</label>
                <select value={form.status} onChange={e => { set('status', e.target.value); setTimeError('') }} className="select">
                  {['حضور','غياب','إجازة','مأمورية','عطلة'].map(s => <option key={s}>{s}</option>)}
                </select>
              </div>
            </div>
            {isPresent && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, color: 'var(--text2, #374151)', marginBottom: '6px' }}>وقت الحضور</label>
                    <input
                      type="time"
                      value={form.check_in}
                      onChange={e => { set('check_in', e.target.value); setTimeError('') }}
                      className="input"
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, color: 'var(--text2, #374151)', marginBottom: '6px' }}>وقت الانصراف</label>
                    <input
                      type="time"
                      value={form.check_out}
                      onChange={e => { set('check_out', e.target.value); setTimeError('') }}
                      className="input"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, color: 'var(--text2, #374151)', marginBottom: '6px' }}>ساعات العمل</label>
                    <input type="number" value={form.hours_worked} onChange={e => set('hours_worked', Number(e.target.value))} className="input" min="0" max="24" step="0.01" />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, color: 'var(--text2, #374151)', marginBottom: '6px' }}>ساعات إضافية</label>
                    <input type="number" value={form.overtime_hours} onChange={e => set('overtime_hours', Number(e.target.value))} className="input" min="0" max="12" step="0.5" />
                  </div>
                </div>
              </>
            )}
            <div>
              <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, color: 'var(--text2, #374151)', marginBottom: '6px' }}>ملاحظات</label>
              <textarea aria-label="سبب التسجيل أو التصحيح" required maxLength={1000} value={form.notes} onChange={e => set('notes', e.target.value)} className="input" style={{ minHeight: '70px', resize: 'none' }} />
            </div>
            {timeError && <p role="alert" style={{ color: '#c81e1e' }}>{timeError}</p>}
          </div>
          <div className="modal-footer">
            <button type="button" onClick={onClose} className="btn btn-ghost">إلغاء</button>
            <button type="submit" disabled={saving} className="btn btn-primary">
              {saving ? <span style={{ width: '16px', height: '16px', border: '2px solid rgba(255,255,255,0.3)', borderTopColor: 'white', borderRadius: '50%', animation: 'spin 0.8s linear infinite', display: 'inline-block' }} /> : <Save style={{ width: '16px', height: '16px' }} />}
              حفظ
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default function AttendancePage() {
  const { tenant, activeBranch, currentUser } = useStore()
  const [records, setRecords] = useState<Attendance[]>([])
  const [hrEmployees, setHrEmployees] = useState<AttendanceEmployee[]>([])
  const [loading, setLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [filterDate, setFilterDate] = useState('')
  const [showModal, setShowModal] = useState(false)
  const [editRecord, setEditRecord] = useState<Attendance | null>(null)
  const [showImport, setShowImport] = useState(false)
  const [showCheckout, setShowCheckout] = useState(false)
  const [checkoutRecord, setCheckoutRecord] = useState<Attendance | null>(null)
  const [history, setHistory] = useState<number | null>(null)
  const isAdmin = currentUser?.is_tenant_owner || ['مدير عام','مدير الموارد البشرية'].includes(currentUser?.role ?? '')
    || currentUser?.permissions?.some(p=>['hr','employees','attendance_edit'].includes(p))
  const canSeeHistory = isAdmin || currentUser?.permissions?.includes('attendance_view')

  const tenantId = tenant?.id
  const load = useCallback(async (isCurrent: () => boolean = () => true) => {
    if (!tenantId) return
    setLoading(true)
    const [attendanceRes, empRes] = await Promise.all([
      supabase.from('hr_attendance')
        .select('*, employee:hr_employees!hr_attendance_employee_id_fkey(name, job_title)')
        .eq('tenant_id', tenantId)
        .order('date', { ascending: false })
        .limit(200).overrideTypes<Attendance[], { merge: false }>(),
      supabase.from('hr_employees')
        .select('id, name, job_title')
        .eq('tenant_id', tenantId)
        .eq('is_active', true)
        .order('name'),
    ])
    if (!isCurrent()) return
    setRecords(attendanceRes.data || [])
    setHrEmployees(empRes.data || [])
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

  async function handleSave(data: AttendanceSubmission) {
    if (!tenant) return
    const { id, ...changes } = data
    const payload = { ...changes, tenant_id: tenant.id, ...(id ? {} : {branch_id: activeBranch?.id}) }
    const query = id ? supabase.from('hr_attendance').update(payload).eq('tenant_id',tenant.id).eq('id',id)
      : supabase.from('hr_attendance').insert(payload)
    const { error } = await query.select('id').single()
    if (error) {
      toast.error(attendanceSaveError(error))
      return
    }
    await load()
    setShowModal(false); setEditRecord(null)
    toast.success('تم الحفظ ✅')
  }

  async function handleCheckout(id: number, checkOut: string, reason: string) {
    if (!tenantId) return
    const {error}=await supabase.from('hr_attendance').update({check_out:checkOut,notes:reason})
      .eq('tenant_id',tenantId).eq('id',id).is('check_out',null).select('id').single()
    if (error) { toast.error(attendanceSaveError(error)); return }
    await load()
    setShowCheckout(false)
    setCheckoutRecord(null)
    toast.success('تم تسجيل الانصراف ✅')
  }

  const filtered = records.filter(r =>
    (!search || r.employee?.name.toLowerCase().includes(search.toLowerCase())) &&
    (!filterDate || r.date === filterDate)
  )

  const STATUS_COLOR: Record<string, string> = {
    'حضور': 'badge-green', 'غياب': 'badge-red',
    'إجازة': 'badge-amber', 'مأمورية': 'badge-blue', 'عطلة': 'badge-gray'
  }

  const totalPresent = records.filter(r => r.status === 'حضور').length
  const totalAbsent = records.filter(r => r.status === 'غياب').length
  const totalOvertime = records.reduce((s, r) => s + (r.overtime_hours || 0), 0)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }} className="fade-in">
      <div>
        <h1 className="text-xl font-bold text-gray-800" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Clock style={{ width: '20px', height: '20px', color: 'var(--primary)' }} /> الحضور والغياب
        </h1>
        <p className="text-gray-400 text-sm" style={{ marginTop: '2px' }}>تسجيل ومتابعة حضور وغياب الموظفين</p>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: 'إجمالي الحضور', value: totalPresent, color: '#0ea77b', bg: '#ecfdf5' },
          { label: 'إجمالي الغياب', value: totalAbsent, color: totalAbsent > 0 ? '#c81e1e' : '#0ea77b', bg: totalAbsent > 0 ? '#fef2f2' : '#ecfdf5' },
          { label: 'ساعات إضافية', value: `${totalOvertime} س`, color: '#e6820a', bg: '#fffbeb' },
        ].map(kpi => (
          <div key={kpi.label} className="card" style={{ padding: '16px', textAlign: 'center' }}>
            <div style={{ fontSize: '1.5rem', fontWeight: 700, color: kpi.color }}>{kpi.value}</div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text3)', marginTop: '4px' }}>{kpi.label}</div>
          </div>
        ))}
      </div>

      {/* Controls */}
      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <div style={{ position: 'relative' }}>
            <Search style={{ width: '16px', height: '16px', color: 'var(--text3)', position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)' }} />
            <input value={search} onChange={e => setSearch(e.target.value)} className="input" style={{ paddingRight: '36px', width: '200px' }} placeholder="بحث بالاسم..." />
          </div>
          <input type="date" value={filterDate} onChange={e => setFilterDate(e.target.value)} className="input" style={{ width: 'auto' }} />
          {filterDate && <button onClick={() => setFilterDate('')} className="btn btn-ghost btn-sm">مسح</button>}
        </div>
        {isAdmin && (
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button onClick={downloadTemplate} className="btn btn-ghost btn-sm" title="تحميل قالب Excel">
              <Download style={{ width: '15px', height: '15px' }} /> قالب Excel
            </button>
            <button onClick={() => setShowImport(true)} className="btn btn-ghost btn-sm" title="استيراد من Excel">
              <Upload style={{ width: '15px', height: '15px' }} /> استيراد
            </button>
            <button onClick={() => { setEditRecord(null); setShowModal(true) }} className="btn btn-primary">
              <Plus style={{ width: '16px', height: '16px' }} /> تسجيل حضور
            </button>
          </div>
        )}
      </div>

      {/* Table */}
      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '60px' }}>
          <div style={{ width: '32px', height: '32px', border: '3px solid var(--border)', borderTopColor: '#1a56db', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
        </div>
      ) : filtered.length === 0 ? (
        <div className="card" style={{ padding: '60px', textAlign: 'center' }}>
          <Clock style={{ width: '48px', height: '48px', color: 'var(--border)', margin: '0 auto 12px' }} />
          <p style={{ color: 'var(--text3)' }}>لا توجد سجلات حضور</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>الموظف</th><th>الدور</th><th>التاريخ</th><th>الحالة</th><th>وقت الحضور</th><th>وقت الانصراف</th><th>ساعات العمل</th><th>الإضافي</th><th>ملاحظات</th><th></th></tr>
            </thead>
            <tbody>
              {filtered.map(r => (
                <tr key={r.id}>
                  <td style={{ fontWeight: 600 }}>{r.employee?.name || `#${r.employee_id}`}</td>
                  <td style={{ fontSize: '0.8rem', color: 'var(--text3)' }}>{r.employee?.job_title}</td>
                  <td style={{ fontSize: '0.875rem' }}>{formatDate(r.date)}</td>
                  <td><span className={`badge ${STATUS_COLOR[r.status] || 'badge-gray'}`}>{r.status}</span></td>
                  <td style={{ textAlign: 'center', fontWeight: 600, color: '#0ea77b' }}>{r.check_in || '—'}</td>
                  <td style={{ textAlign: 'center' }}>
                    {r.check_out ? (
                      <span style={{ fontWeight: 600, color: '#1a56db' }}>{r.check_out}</span>
                    ) : r.status === 'حضور' && r.check_in ? (
                      <span style={{ fontSize: '0.73rem', color: '#e6820a', fontWeight: 600, background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '4px', padding: '2px 6px', whiteSpace: 'nowrap' }}>
                        لم يُسجَّل
                      </span>
                    ) : (
                      <span style={{ color: 'var(--text3)' }}>—</span>
                    )}
                  </td>
                  <td style={{ textAlign: 'center', fontWeight: 600 }}>{r.hours_worked || '—'}</td>
                  <td style={{ textAlign: 'center', color: r.overtime_hours ? '#e6820a' : 'var(--text3)', fontWeight: 600 }}>{r.overtime_hours || '—'}</td>
                  <td style={{ fontSize: '0.8rem', color: 'var(--text3)' }}>{r.notes || '—'}</td>
                  <td>
                    {canSeeHistory&&<button className="btn btn-ghost btn-xs" onClick={()=>setHistory(r.id)}>الموقع والتدقيق</button>}
                    {isAdmin && (
                      <div style={{ display: 'flex', gap: '4px', justifyContent: 'flex-end' }}>
                        {r.status === 'حضور' && r.check_in && !r.check_out && (
                          <button
                            onClick={() => { setCheckoutRecord(r); setShowCheckout(true) }}
                            className="btn btn-ghost btn-xs"
                            style={{ color: '#1a56db', fontWeight: 600, gap: '3px' }}
                            title="تسجيل الانصراف"
                          >
                            <Clock style={{ width: '13px', height: '13px' }} />
                            انصراف
                          </button>
                        )}
                        <button onClick={() => { setEditRecord(r); setShowModal(true) }} className="btn btn-ghost btn-xs"><Pencil style={{ width: '14px', height: '14px' }} /></button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tenantId&&history!==null&&canSeeHistory&&
        <AttendanceHistory key={history} tenant={tenantId} record={history} onClose={()=>setHistory(null)} />}
      {showModal && (
        <AttendanceModal record={editRecord} employees={hrEmployees}
          onClose={() => { setShowModal(false); setEditRecord(null) }}
          onSave={handleSave} />
      )}

      {showImport && tenant && (
        <ImportModal
          employees={hrEmployees.map(e => ({ id: e.id, name: e.name }))}
          tenantId={tenant.id}
          branchId={activeBranch?.id}
          onClose={() => setShowImport(false)}
          onDone={() => { setShowImport(false); load() }}
        />
      )}

      {showCheckout && checkoutRecord && (
        <CheckoutModal
          record={checkoutRecord}
          onClose={() => { setShowCheckout(false); setCheckoutRecord(null) }}
          onSave={handleCheckout}
        />
      )}
    </div>
  )
}

