'use client'
import NextImage from 'next/image'
import { useCallback, useEffect, useState } from 'react'
import type { QhseCertificate, Tenant, Visit, VisitCorrection } from '@/types'
import { useStore } from '@/hooks/useStore'
import { supabase } from '@/lib/supabase'
import { Plus, X, Save, Search, Shield, AlertTriangle, Zap, BookOpen, Award } from 'lucide-react'
import InspectionVisitModal from './InspectionVisitModal'
import SafetyObservationModal from './SafetyObservationModal'
import toast from 'react-hot-toast'

// ════════════════════════════════════════
// Types
// ════════════════════════════════════════
type Incident = {
  id: number; incident_no: string; incident_date: string; title: string
  incident_type: string; severity: string; status: string
  injured_name?: string; location?: string; project_id?: number
  description?: string; immediate_action?: string; corrective_action?: string
  reported_by?: string; lost_time_days?: number
  incident_time?: string; injury_part?: string; injury_type?: string; root_cause?: string
}
type Risk = {
  id: number; risk_no: string; title: string; risk_category?: string
  likelihood: number; severity: number; risk_score: number
  risk_level?: string; control_measures?: string; description?: string
  responsible_name?: string; status: string; review_date?: string
}
type SWP = {
  id: number; proc_no: string; title: string; work_type: string
  description?: string; steps: { step: number; text: string }[]; ppe_required: string[]
  hazards?: string; precautions?: string; version: string
  approved_by?: string; is_active: boolean
}
type ProjectRisk = {
  id: number; risk_code: string; title: string; category?: string
  probability: string; impact: string; risk_score: number
  status: string; owner?: string; response_plan?: string
  project?: { name: string }
}
type Training = {
  id: number; training_no: string; title: string; training_date: string
  trainer?: string; duration_hours?: number; status: string
  attendees: { id: number; name: string; attended: boolean }[]; location?: string; content?: string
}
type Project  = { id: number; name: string }
type Employee = { id: number; name: string; job_title?: string }

const fmt = (d: string) => new Date(d).toLocaleDateString('ar-SA')
const SEVERITY_STYLE: Record<string, { bg: string; color: string }> = {
  'عالي':   { bg: '#fef2f2', color: '#c81e1e' },
  'متوسط':  { bg: '#fffbeb', color: '#e6820a' },
  'منخفض': { bg: '#ecfdf5', color: '#0ea77b' },
}
const LIFECYCLE_STYLE: Record<string, { bg: string; color: string; icon: string }> = {
  'رصد':     { bg: '#fffbeb', color: '#e6820a', icon: '👁️' },
  'إسناد':   { bg: '#f5f3ff', color: '#7c3aed', icon: '📌' },
  'تصحيح':  { bg: '#eff6ff', color: '#1a56db', icon: '🔧' },
  'اعتماد': { bg: '#ecfdf5', color: '#0ea77b', icon: '🛡️' },
}
const RISK_LEVEL = (score: number) =>
  score >= 15 ? { label: 'عالي جداً', color: '#c81e1e', bg: '#fef2f2' } :
  score >= 10 ? { label: 'عالي',      color: '#e6820a', bg: '#fffbeb' } :
  score >= 6  ? { label: 'متوسط',     color: '#e6820a', bg: '#fffbeb' } :
                { label: 'منخفض',    color: '#0ea77b', bg: '#ecfdf5' }

const lbl: React.CSSProperties = {
  display: 'block', fontSize: '0.875rem',
  fontWeight: 600, color: 'var(--text)', marginBottom: '6px'
}

// ════════════════════════════════════════
// مودال: تسجيل حادث
// ════════════════════════════════════════
function IncidentModal({ projects, employees, tenantId, onClose, onSave }: {
  projects: Project[]; employees: Employee[]; tenantId: string
  onClose: () => void; onSave: () => void
}) {
  const [saving, setSaving] = useState(false)
  const today = new Date().toISOString().split('T')[0]
  const [form, setForm] = useState({
    incident_date: today, incident_time: '',
    title: '', description: '', location: '',
    project_id: '', incident_type: 'حادث',
    severity: 'متوسط', injured_name: '', injured_id: '',
    injury_type: '', injury_part: '', lost_time_days: '0',
    immediate_action: '', root_cause: '', reported_by: '',
  })
  const set = <K extends keyof typeof form,>(key: K, value: typeof form[K]) =>
    setForm(previous => ({ ...previous, [key]: value }))

  async function handleSave() {
    if (!form.title.trim()) { toast.error('عنوان الحادث مطلوب'); return }
    setSaving(true)
    const { count } = await supabase.from('qhse_incidents').select('*', { count: 'exact', head: true }).eq('tenant_id', tenantId)
    const payload: Record<string, unknown> = {
      tenant_id: tenantId,
      incident_no: `INC-${new Date().getFullYear()}-${String((count||0)+1).padStart(4,'0')}`,
      incident_date: form.incident_date,
      incident_time: form.incident_time || null,
      title: form.title.trim(), description: form.description || null,
      location: form.location || null, incident_type: form.incident_type,
      severity: form.severity, status: 'مفتوح',
      injured_name: form.injured_name || null,
      injury_type: form.injury_type || null,
      injury_part: form.injury_part || null,
      lost_time_days: Number(form.lost_time_days) || 0,
      immediate_action: form.immediate_action || null,
      root_cause: form.root_cause || null,
      reported_by: form.reported_by || null,
    }
    if (form.project_id)  payload.project_id  = Number(form.project_id)
    if (form.injured_id)  payload.injured_id  = Number(form.injured_id)
    const { error } = await supabase.from('qhse_incidents').insert(payload)
    if (error) { toast.error('خطأ: ' + error.message); setSaving(false); return }
    toast.success('✅ تم تسجيل الحادث')
    onSave()
  }

  return (
    <div className="modal-overlay" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" style={{ maxWidth: '600px' }} onMouseDown={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
            <AlertTriangle style={{ width: '18px', height: '18px', color: '#c81e1e' }} />
            تسجيل حادث / إصابة
          </h3>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
            <X style={{ width: '18px', height: '18px' }} />
          </button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>

          {/* نوع الحادث والخطورة */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: '8px' }}>
            {['حادث','إصابة','كاد يقع','مرض مهني'].map(t => (
              <button key={t} type="button" onClick={() => set('incident_type', t)}
                style={{ padding: '8px', borderRadius: '8px', border: '2px solid', cursor: 'pointer', fontSize: '0.78rem', fontWeight: 700, fontFamily: 'inherit',
                  borderColor: form.incident_type === t ? '#c81e1e' : 'var(--border)',
                  background: form.incident_type === t ? '#fef2f2' : 'white',
                  color: form.incident_type === t ? '#c81e1e' : 'var(--text3)' }}>
                {t}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: '8px' }}>
            {['عالي','متوسط','منخفض'].map(s => {
              const st = SEVERITY_STYLE[s]
              return (
                <button key={s} type="button" onClick={() => set('severity', s)}
                  style={{ flex: 1, padding: '8px', borderRadius: '8px', border: '2px solid', cursor: 'pointer', fontSize: '0.82rem', fontWeight: 700, fontFamily: 'inherit',
                    borderColor: form.severity === s ? st.color : 'var(--border)',
                    background: form.severity === s ? st.bg : 'white',
                    color: form.severity === s ? st.color : 'var(--text3)' }}>
                  {s === 'عالي' ? '🔴' : s === 'متوسط' ? '🟡' : '🟢'} {s}
                </button>
              )
            })}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <div><label style={lbl}>التاريخ *</label><input type="date" value={form.incident_date} onChange={e => set('incident_date', e.target.value)} className="input" /></div>
            <div><label style={lbl}>الوقت</label><input type="time" value={form.incident_time} onChange={e => set('incident_time', e.target.value)} className="input" /></div>
          </div>

          <div><label style={lbl}>عنوان الحادث *</label>
            <input value={form.title} onChange={e => set('title', e.target.value)} className="input" placeholder="وصف مختصر للحادث" /></div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <div><label style={lbl}>الموقع</label><input value={form.location} onChange={e => set('location', e.target.value)} className="input" /></div>
            <div><label style={lbl}>المشروع</label>
              <select value={form.project_id} onChange={e => set('project_id', e.target.value)} className="select">
                <option value="">— بدون مشروع —</option>
                {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
          </div>

          <div><label style={lbl}>وصف الحادث</label>
            <textarea value={form.description} onChange={e => set('description', e.target.value)} className="input" style={{ minHeight: '70px', resize: 'none' }} /></div>

          {/* بيانات المصاب */}
          <div style={{ padding: '12px', background: '#fef2f2', borderRadius: '10px', border: '1px solid #fecaca' }}>
            <div style={{ fontWeight: 700, fontSize: '0.82rem', color: '#c81e1e', marginBottom: '10px' }}>🚑 بيانات المصاب (إن وجد)</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div><label style={lbl}>اسم المصاب</label>
                <select value={form.injured_id} onChange={e => { set('injured_id', e.target.value); const emp = employees.find(x => x.id === Number(e.target.value)); if (emp) set('injured_name', emp.name) }} className="select">
                  <option value="">— اختر الموظف —</option>
                  {employees.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
                </select>
                <input value={form.injured_name} onChange={e => set('injured_name', e.target.value)} className="input" style={{ marginTop: '6px' }} placeholder="أو اكتب الاسم..." />
              </div>
              <div>
                <div><label style={lbl}>نوع الإصابة</label>
                  <select value={form.injury_type} onChange={e => set('injury_type', e.target.value)} className="select">
                    <option value="">— اختر —</option>
                    {['كسر','جرح','حرق','صدمة كهربائية','سقوط','إجهاد','أخرى'].map(t => <option key={t}>{t}</option>)}
                  </select>
                </div>
              </div>
              <div><label style={lbl}>الجزء المصاب</label>
                <input value={form.injury_part} onChange={e => set('injury_part', e.target.value)} className="input" placeholder="اليد، القدم، الرأس..." />
              </div>
              <div><label style={lbl}>أيام الغياب</label>
                <input type="number" value={form.lost_time_days} onChange={e => set('lost_time_days', e.target.value)} className="input" min="0" dir="ltr" />
              </div>
            </div>
          </div>

          <div><label style={lbl}>الإجراء الفوري</label>
            <textarea value={form.immediate_action} onChange={e => set('immediate_action', e.target.value)} className="input" style={{ minHeight: '60px', resize: 'none' }} placeholder="ما تم فعله فور وقوع الحادث..." /></div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <div><label style={lbl}>السبب الجذري</label>
              <input value={form.root_cause} onChange={e => set('root_cause', e.target.value)} className="input" /></div>
            <div><label style={lbl}>بلّغ عنه</label>
              <input value={form.reported_by} onChange={e => set('reported_by', e.target.value)} className="input" /></div>
          </div>
        </div>
        <div className="modal-footer">
          <button onClick={onClose} className="btn btn-ghost">إلغاء</button>
          <button onClick={handleSave} disabled={saving} className="btn btn-primary" style={{ background: '#c81e1e' }}>
            {saving ? <span style={{ width: '14px', height: '14px', border: '2px solid rgba(255,255,255,0.3)', borderTopColor: 'white', borderRadius: '50%', display: 'inline-block', animation: 'spin 0.8s linear infinite' }} /> : <Save style={{ width: '15px', height: '15px' }} />}
            تسجيل الحادث
          </button>
        </div>
      </div>
    </div>
  )
}

// ════════════════════════════════════════
// مودال: تقييم مخاطر
// ════════════════════════════════════════
function RiskModal({ employees, tenantId, onClose, onSave }: {
  employees: Employee[]; tenantId: string
  onClose: () => void; onSave: () => void
}) {
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    title: '', description: '', location: '', project_id: '',
    risk_category: 'كهربائي', likelihood: 3, severity: 3,
    control_measures: '', responsible_id: '', responsible_name: '',
    review_date: '', notes: '',
  })
  const set = <K extends keyof typeof form,>(key: K, value: typeof form[K]) =>
    setForm(previous => ({ ...previous, [key]: value }))
  const score = form.likelihood * form.severity
  const rl = RISK_LEVEL(score)

  async function handleSave() {
    if (!form.title.trim()) { toast.error('عنوان المخاطرة مطلوب'); return }
    setSaving(true)
    const { count } = await supabase.from('qhse_risks').select('*', { count: 'exact', head: true }).eq('tenant_id', tenantId)
    const payload: Record<string, unknown> = {
      tenant_id: tenantId,
      risk_no: `RISK-${new Date().getFullYear()}-${String((count||0)+1).padStart(4,'0')}`,
      title: form.title.trim(), description: form.description || null,
      location: form.location || null, risk_category: form.risk_category,
      likelihood: form.likelihood, severity: form.severity,
      risk_level: rl.label, control_measures: form.control_measures || null,
      responsible_name: form.responsible_name || null,
      review_date: form.review_date || null, status: 'نشط', notes: form.notes || null,
    }
    if (form.project_id)     payload.project_id     = Number(form.project_id)
    if (form.responsible_id) payload.responsible_id = Number(form.responsible_id)
    const { error } = await supabase.from('qhse_risks').insert(payload)
    if (error) { toast.error('خطأ: ' + error.message); setSaving(false); return }
    toast.success('✅ تم تسجيل المخاطرة')
    onSave()
  }

  return (
    <div className="modal-overlay" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" style={{ maxWidth: '560px' }} onMouseDown={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Zap style={{ width: '18px', height: '18px', color: '#e6820a' }} />
            تقييم مخاطرة
          </h3>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X style={{ width: '18px', height: '18px' }} /></button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div><label style={lbl}>عنوان المخاطرة *</label>
            <input value={form.title} onChange={e => set('title', e.target.value)} className="input" /></div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <div><label style={lbl}>الفئة</label>
              <select value={form.risk_category} onChange={e => set('risk_category', e.target.value)} className="select">
                {['كهربائي','ميكانيكي','كيميائي','بيئي','بشري','أخرى'].map(c => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div><label style={lbl}>الموقع</label>
              <input value={form.location} onChange={e => set('location', e.target.value)} className="input" /></div>
          </div>
          {/* مصفوفة المخاطر */}
          <div style={{ background: '#fffbeb', padding: '14px', borderRadius: '10px', border: '1px solid #fde68a' }}>
            <div style={{ fontWeight: 700, fontSize: '0.82rem', marginBottom: '12px' }}>⚡ مصفوفة تقييم المخاطر</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
              <div>
                <label style={lbl}>الاحتمالية (1-5)</label>
                <input type="range" min="1" max="5" value={form.likelihood} onChange={e => set('likelihood', Number(e.target.value))} style={{ width: '100%' }} />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.7rem', color: 'var(--text3)' }}>
                  <span>نادر</span><span style={{ fontWeight: 700, color: '#e6820a' }}>{form.likelihood}</span><span>محقق</span>
                </div>
              </div>
              <div>
                <label style={lbl}>الخطورة (1-5)</label>
                <input type="range" min="1" max="5" value={form.severity} onChange={e => set('severity', Number(e.target.value))} style={{ width: '100%' }} />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.7rem', color: 'var(--text3)' }}>
                  <span>بسيط</span><span style={{ fontWeight: 700, color: '#e6820a' }}>{form.severity}</span><span>كارثي</span>
                </div>
              </div>
            </div>
            <div style={{ marginTop: '12px', textAlign: 'center', padding: '10px', borderRadius: '8px', background: rl.bg }}>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: rl.color }}>{score}</div>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: rl.color }}>مستوى الخطر: {rl.label}</div>
            </div>
          </div>
          <div><label style={lbl}>إجراءات السيطرة</label>
            <textarea value={form.control_measures} onChange={e => set('control_measures', e.target.value)} className="input" style={{ minHeight: '70px', resize: 'none' }} /></div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <div><label style={lbl}>المسؤول</label>
              <select value={form.responsible_id} onChange={e => { set('responsible_id', e.target.value); const emp = employees.find(x => x.id === Number(e.target.value)); if (emp) set('responsible_name', emp.name) }} className="select">
                <option value="">— اختر —</option>
                {employees.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
            </div>
            <div><label style={lbl}>تاريخ المراجعة</label>
              <input type="date" value={form.review_date} onChange={e => set('review_date', e.target.value)} className="input" /></div>
          </div>
        </div>
        <div className="modal-footer">
          <button onClick={onClose} className="btn btn-ghost">إلغاء</button>
          <button onClick={handleSave} disabled={saving} className="btn btn-primary" style={{ background: '#e6820a' }}>
            {saving ? <span style={{ width: '14px', height: '14px', border: '2px solid rgba(255,255,255,0.3)', borderTopColor: 'white', borderRadius: '50%', display: 'inline-block', animation: 'spin 0.8s linear infinite' }} /> : <Save style={{ width: '15px', height: '15px' }} />}
            حفظ التقييم
          </button>
        </div>
      </div>
    </div>
  )
}

// ════════════════════════════════════════
// مودال: إجراء عمل آمن (SWP)
// ════════════════════════════════════════
function SWPModal({ tenantId, onClose, onSave }: { tenantId: string; onClose: () => void; onSave: () => void }) {
  const [saving, setSaving] = useState(false)
  const [steps, setSteps] = useState<string[]>([''])
  const [ppe, setPpe] = useState<string[]>([])
  const [form, setForm] = useState({
    title: '', work_type: '', description: '',
    hazards: '', precautions: '', approved_by: '',
  })
  const set = <K extends keyof typeof form,>(key: K, value: typeof form[K]) =>
    setForm(previous => ({ ...previous, [key]: value }))
  const PPE_OPTIONS = ['خوذة','قفازات','نظارات واقية','حذاء أمان','صدرية عاكسة','حزام أمان','كمامة','سدادات أذن','واقي وجه']

  async function handleSave() {
    if (!form.title.trim() || !form.work_type.trim()) { toast.error('العنوان ونوع العمل مطلوبان'); return }
    setSaving(true)
    const { count } = await supabase.from('qhse_safe_work_procedures').select('*', { count: 'exact', head: true }).eq('tenant_id', tenantId)
    const { error } = await supabase.from('qhse_safe_work_procedures').insert({
      tenant_id: tenantId,
      proc_no: `SWP-${new Date().getFullYear()}-${String((count||0)+1).padStart(4,'0')}`,
      title: form.title.trim(), work_type: form.work_type.trim(),
      description: form.description || null,
      steps: steps.filter(s => s.trim()).map((s, i) => ({ step: i+1, text: s })),
      ppe_required: ppe,
      hazards: form.hazards || null, precautions: form.precautions || null,
      approved_by: form.approved_by || null, is_active: true,
    })
    if (error) { toast.error('خطأ: ' + error.message); setSaving(false); return }
    toast.success('✅ تم حفظ الإجراء')
    onSave()
  }

  return (
    <div className="modal-overlay" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" style={{ maxWidth: '580px' }} onMouseDown={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
            <BookOpen style={{ width: '18px', height: '18px', color: '#1a56db' }} />
            إجراء عمل آمن
          </h3>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X style={{ width: '18px', height: '18px' }} /></button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <div><label style={lbl}>عنوان الإجراء *</label>
              <input value={form.title} onChange={e => set('title', e.target.value)} className="input" placeholder="مثال: إجراء اللحام الآمن" /></div>
            <div><label style={lbl}>نوع العمل *</label>
              <input value={form.work_type} onChange={e => set('work_type', e.target.value)} className="input" placeholder="لحام، حفر، رفع أثقال..." /></div>
          </div>
          <div><label style={lbl}>الوصف العام</label>
            <textarea value={form.description} onChange={e => set('description', e.target.value)} className="input" style={{ minHeight: '60px', resize: 'none' }} /></div>
          {/* خطوات الإجراء */}
          <div>
            <label style={lbl}>خطوات الإجراء</label>
            {steps.map((step, i) => (
              <div key={i} style={{ display: 'flex', gap: '6px', marginBottom: '6px' }}>
                <span style={{ width: '24px', height: '24px', borderRadius: '50%', background: '#1a56db', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.72rem', fontWeight: 700, flexShrink: 0, marginTop: '8px' }}>{i+1}</span>
                <input value={step} onChange={e => { const s = [...steps]; s[i] = e.target.value; setSteps(s) }} className="input" placeholder={`الخطوة ${i+1}`} />
                {steps.length > 1 && (
                  <button type="button" onClick={() => setSteps(steps.filter((_,idx) => idx !== i))} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#c81e1e', padding: '4px' }}><X style={{ width: '14px', height: '14px' }} /></button>
                )}
              </div>
            ))}
            <button type="button" onClick={() => setSteps([...steps, ''])} style={{ fontSize: '0.78rem', color: '#1a56db', background: 'none', border: '1px dashed #1a56db', borderRadius: '6px', padding: '5px 12px', cursor: 'pointer', marginTop: '4px' }}>+ إضافة خطوة</button>
          </div>
          {/* معدات الوقاية */}
          <div>
            <label style={lbl}>معدات الوقاية الشخصية المطلوبة (PPE)</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {PPE_OPTIONS.map(p => (
                <button key={p} type="button" onClick={() => setPpe(ppe.includes(p) ? ppe.filter(x => x !== p) : [...ppe, p])}
                  style={{ padding: '4px 10px', borderRadius: '16px', border: '1px solid', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 600,
                    borderColor: ppe.includes(p) ? '#1a56db' : 'var(--border)',
                    background: ppe.includes(p) ? '#eff6ff' : 'white',
                    color: ppe.includes(p) ? '#1a56db' : 'var(--text3)' }}>
                  {ppe.includes(p) ? '✓ ' : ''}{p}
                </button>
              ))}
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <div><label style={lbl}>المخاطر المحتملة</label>
              <textarea value={form.hazards} onChange={e => set('hazards', e.target.value)} className="input" style={{ minHeight: '60px', resize: 'none' }} /></div>
            <div><label style={lbl}>الاحتياطات</label>
              <textarea value={form.precautions} onChange={e => set('precautions', e.target.value)} className="input" style={{ minHeight: '60px', resize: 'none' }} /></div>
          </div>
          <div><label style={lbl}>اعتمد بواسطة</label>
            <input value={form.approved_by} onChange={e => set('approved_by', e.target.value)} className="input" /></div>
        </div>
        <div className="modal-footer">
          <button onClick={onClose} className="btn btn-ghost">إلغاء</button>
          <button onClick={handleSave} disabled={saving} className="btn btn-primary">
            {saving ? <span style={{ width: '14px', height: '14px', border: '2px solid rgba(255,255,255,0.3)', borderTopColor: 'white', borderRadius: '50%', display: 'inline-block', animation: 'spin 0.8s linear infinite' }} /> : <Save style={{ width: '15px', height: '15px' }} />}
            حفظ الإجراء
          </button>
        </div>
      </div>
    </div>
  )
}

// ════════════════════════════════════════
// مودال: تسجيل تدريب
// ════════════════════════════════════════
function TrainingModal({ employees, tenantId, onClose, onSave }: {
  employees: Employee[]; tenantId: string; onClose: () => void; onSave: () => void
}) {
  const [saving, setSaving] = useState(false)
  const [selected, setSelected] = useState<number[]>([])
  const [form, setForm] = useState({
    title: '', trainer: '', training_date: new Date().toISOString().split('T')[0],
    duration_hours: '', location: '', content: '',
  })
  const set = <K extends keyof typeof form,>(key: K, value: typeof form[K]) =>
    setForm(previous => ({ ...previous, [key]: value }))

  async function handleSave() {
    if (!form.title.trim()) { toast.error('عنوان التدريب مطلوب'); return }
    setSaving(true)
    const { count } = await supabase.from('qhse_trainings').select('*', { count: 'exact', head: true }).eq('tenant_id', tenantId)
    const { error } = await supabase.from('qhse_trainings').insert({
      tenant_id: tenantId,
      training_no: `TRN-${new Date().getFullYear()}-${String((count||0)+1).padStart(4,'0')}`,
      title: form.title.trim(), training_type: 'سلامة',
      trainer: form.trainer || null,
      training_date: form.training_date,
      duration_hours: Number(form.duration_hours) || null,
      location: form.location || null, content: form.content || null,
      attendees: selected.map(id => ({ id, name: employees.find(e => e.id === id)?.name || '', attended: true })),
      status: 'مجدول',
    })
    if (error) { toast.error('خطأ: ' + error.message); setSaving(false); return }
    toast.success('✅ تم تسجيل التدريب')
    onSave()
  }

  return (
    <div className="modal-overlay" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" style={{ maxWidth: '540px' }} onMouseDown={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Award style={{ width: '18px', height: '18px', color: '#7c3aed' }} />
            تسجيل تدريب
          </h3>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X style={{ width: '18px', height: '18px' }} /></button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div><label style={lbl}>عنوان التدريب *</label>
            <input value={form.title} onChange={e => set('title', e.target.value)} className="input" placeholder="مثال: تدريب السلامة الكهربائية" /></div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <div><label style={lbl}>التاريخ *</label><input type="date" value={form.training_date} onChange={e => set('training_date', e.target.value)} className="input" /></div>
            <div><label style={lbl}>المدة (ساعات)</label><input type="number" value={form.duration_hours} onChange={e => set('duration_hours', e.target.value)} className="input" dir="ltr" /></div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <div><label style={lbl}>المدرب</label><input value={form.trainer} onChange={e => set('trainer', e.target.value)} className="input" /></div>
            <div><label style={lbl}>الموقع</label><input value={form.location} onChange={e => set('location', e.target.value)} className="input" /></div>
          </div>
          <div>
            <label style={lbl}>المشاركون ({selected.length} محدد)</label>
            <div style={{ maxHeight: '160px', overflowY: 'auto', border: '1px solid var(--border)', borderRadius: '8px', padding: '8px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
              {employees.map(e => (
                <label key={e.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 8px', borderRadius: '6px', cursor: 'pointer', background: selected.includes(e.id) ? '#eff6ff' : 'transparent' }}>
                  <input type="checkbox" checked={selected.includes(e.id)} onChange={() => setSelected(s => s.includes(e.id) ? s.filter(x => x !== e.id) : [...s, e.id])} />
                  <span style={{ fontSize: '0.85rem' }}>{e.name}</span>
                  {e.job_title && <span style={{ fontSize: '0.72rem', color: 'var(--text3)' }}>{e.job_title}</span>}
                </label>
              ))}
            </div>
          </div>
          <div><label style={lbl}>محتوى التدريب</label>
            <textarea value={form.content} onChange={e => set('content', e.target.value)} className="input" style={{ minHeight: '60px', resize: 'none' }} /></div>
        </div>
        <div className="modal-footer">
          <button onClick={onClose} className="btn btn-ghost">إلغاء</button>
          <button onClick={handleSave} disabled={saving} className="btn btn-primary" style={{ background: '#7c3aed' }}>
            {saving ? <span style={{ width: '14px', height: '14px', border: '2px solid rgba(255,255,255,0.3)', borderTopColor: 'white', borderRadius: '50%', display: 'inline-block', animation: 'spin 0.8s linear infinite' }} /> : <Save style={{ width: '15px', height: '15px' }} />}
            حفظ التدريب
          </button>
        </div>
      </div>
    </div>
  )
}

// ════════════════════════════════════════
// مودال: إضافة شهادة
// ════════════════════════════════════════
function CertModal({ employees, tenantId, onClose, onSave }: {
  employees: Employee[]; tenantId: string; onClose: () => void; onSave: () => void
}) {
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    title: '', cert_type: 'شهادة تأهيل', cert_number: '',
    holder_id: '', holder_name: '',
    issuer: '', issue_date: '', expiry_date: '',
    notes: '',
  })
  const set = <K extends keyof typeof form,>(key: K, value: typeof form[K]) =>
    setForm(previous => ({ ...previous, [key]: value }))

  const today = new Date()
  const daysLeft = form.expiry_date ? Math.round((new Date(form.expiry_date).getTime() - today.getTime()) / 86400000) : null

  async function handleSave() {
    if (!form.title.trim())    { toast.error('عنوان الشهادة مطلوب'); return }
    if (!form.holder_name.trim()) { toast.error('اسم الحامل مطلوب'); return }
    if (!form.expiry_date)     { toast.error('تاريخ الانتهاء مطلوب'); return }
    setSaving(true)
    const payload: Record<string, unknown> = {
      tenant_id: tenantId, title: form.title.trim(),
      cert_type: form.cert_type, cert_number: form.cert_number || null,
      holder_name: form.holder_name.trim(), issuer: form.issuer || null,
      issue_date: form.issue_date || null, expiry_date: form.expiry_date,
      notes: form.notes || null,
      status: daysLeft !== null && daysLeft < 0 ? 'منتهية' : 'سارية',
    }
    if (form.holder_id) payload.holder_id = Number(form.holder_id)
    const { error } = await supabase.from('qhse_certificates').insert(payload)
    if (error) { toast.error('خطأ: ' + error.message); setSaving(false); return }
    toast.success('✅ تم إضافة الشهادة')
    onSave()
  }

  return (
    <div className="modal-overlay" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" style={{ maxWidth: '500px' }} onMouseDown={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Award style={{ width: '18px', height: '18px', color: '#7c3aed' }} />
            إضافة شهادة / رخصة
          </h3>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X style={{ width: '18px', height: '18px' }} /></button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'flex', gap: '8px' }}>
            {['شهادة تأهيل','رخصة','اعتماد'].map(t => (
              <button key={t} type="button" onClick={() => set('cert_type', t)}
                style={{ flex: 1, padding: '8px', borderRadius: '8px', border: '2px solid', cursor: 'pointer', fontSize: '0.78rem', fontWeight: 700, fontFamily: 'inherit',
                  borderColor: form.cert_type === t ? '#7c3aed' : 'var(--border)',
                  background: form.cert_type === t ? '#f5f3ff' : 'white',
                  color: form.cert_type === t ? '#7c3aed' : 'var(--text3)' }}>{t}</button>
            ))}
          </div>
          <div><label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, marginBottom: '6px' }}>عنوان الشهادة *</label>
            <input value={form.title} onChange={e => set('title', e.target.value)} className="input" placeholder="مثال: شهادة السلامة الكهربائية" /></div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <div><label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, marginBottom: '6px' }}>الحامل *</label>
              <select value={form.holder_id} onChange={e => { set('holder_id', e.target.value); const emp = employees.find(x => x.id === Number(e.target.value)); if (emp) set('holder_name', emp.name) }} className="select">
                <option value="">— اختر الموظف —</option>
                {employees.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
              <input value={form.holder_name} onChange={e => set('holder_name', e.target.value)} className="input" style={{ marginTop: '6px' }} placeholder="أو اكتب الاسم..." />
            </div>
            <div><label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, marginBottom: '6px' }}>رقم الشهادة</label>
              <input value={form.cert_number} onChange={e => set('cert_number', e.target.value)} className="input" dir="ltr" /></div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px' }}>
            <div><label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, marginBottom: '6px' }}>الجهة المصدِرة</label>
              <input value={form.issuer} onChange={e => set('issuer', e.target.value)} className="input" /></div>
            <div><label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, marginBottom: '6px' }}>تاريخ الإصدار</label>
              <input type="date" value={form.issue_date} onChange={e => set('issue_date', e.target.value)} className="input" /></div>
            <div><label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, marginBottom: '6px' }}>تاريخ الانتهاء *</label>
              <input type="date" value={form.expiry_date} onChange={e => set('expiry_date', e.target.value)} className="input" /></div>
          </div>
          {daysLeft !== null && (
            <div style={{ padding: '8px 12px', borderRadius: '8px', fontSize: '0.78rem', fontWeight: 600,
              background: daysLeft < 0 ? '#fef2f2' : daysLeft <= 30 ? '#fffbeb' : '#ecfdf5',
              color:      daysLeft < 0 ? '#c81e1e' : daysLeft <= 30 ? '#e6820a' : '#0ea77b' }}>
              {daysLeft < 0 ? `❌ منتهية منذ ${Math.abs(daysLeft)} يوم` : daysLeft === 0 ? '⚠️ تنتهي اليوم!' : daysLeft <= 30 ? `⚠️ تنتهي خلال ${daysLeft} يوم` : `✅ سارية — ${daysLeft} يوم متبقي`}
            </div>
          )}
        </div>
        <div className="modal-footer">
          <button onClick={onClose} className="btn btn-ghost">إلغاء</button>
          <button onClick={handleSave} disabled={saving} className="btn btn-primary" style={{ background: '#7c3aed' }}>
            {saving ? <span style={{ width: '14px', height: '14px', border: '2px solid rgba(255,255,255,0.3)', borderTopColor: 'white', borderRadius: '50%', display: 'inline-block', animation: 'spin 0.8s linear infinite' }} /> : <Save style={{ width: '15px', height: '15px' }} />}
            حفظ الشهادة
          </button>
        </div>
      </div>
    </div>
  )
}

// ════════════════════════════════════════
// الصفحة الرئيسية
// ════════════════════════════════════════
export default function SafetyPage() {
  const { tenant, currentUser, visits, setVisits } = useStore()
  const perms: string[] = currentUser?.permissions || []
  const canManageApprovers = perms.includes('qhse_manage_approvers')
  const [tab,       setTab]       = useState('visits')
  const [incidents, setIncidents] = useState<Incident[]>([])
  const [risks,     setRisks]     = useState<Risk[]>([])
  const [swps,      setSwps]      = useState<SWP[]>([])
  const [trainings, setTrainings] = useState<Training[]>([])
  const [projects,  setProjects]  = useState<Project[]>([])
  const [employees, setEmployees] = useState<Employee[]>([])
  const [,   setLoading]   = useState(true)
  const [search,    setSearch]    = useState('')
  const [showModal,      setShowModal]      = useState<string | null>(null)
  const [detailVisit,    setDetailVisit]    = useState<Visit | null>(null)
  const [detailSWP,      setDetailSWP]      = useState<SWP | null>(null)
  const [detailRisk,     setDetailRisk]     = useState<Risk | null>(null)
  const [detailIncident, setDetailIncident] = useState<Incident | null>(null)
  const [detailTraining, setDetailTraining] = useState<Training | null>(null)
  const [certs,          setCerts]          = useState<QhseCertificate[]>([])
  const [visitSubTab,    setVisitSubTab]    = useState<'inspection' | 'observation'>('inspection')
  const [riskSubTab,     setRiskSubTab]     = useState<'general' | 'projects'>('general')
  const [projectRisks,   setProjectRisks]   = useState<ProjectRisk[]>([])
  const [selectedRisks,  setSelectedRisks]  = useState<number[]>([])
  const [importing,      setImporting]      = useState(false)
  // ══ RBAC ودورة التصحيح/الاعتماد ══
  const [approvers,       setApprovers]       = useState<{ employee_id: number; employee_name: string }[]>([])
  const [corrections,     setCorrections]     = useState<Record<number, VisitCorrection[]>>({}) // visit_id -> سجل المحاولات
  const [showCorrectModal, setShowCorrectModal] = useState<Visit | null>(null) // الزيارة المراد تصحيحها
  const [showReviewModal,  setShowReviewModal]  = useState<Visit | null>(null) // الزيارة المراد مراجعتها
  const [showAssignModal,  setShowAssignModal]  = useState<Visit | null>(null) // الزيارة المراد إسنادها

  // هل المستخدم الحالي معتمد معتمد (مهندس سلامة أو نائبه)؟
  const isApprover = approvers.some(a => a.employee_id === currentUser?.hr_employee_id || a.employee_name === currentUser?.name)
  // هل المستخدم الحالي هو المسؤول المُسنَد لهذه الزيارة تحديداً؟
  function isResponsibleFor(v: Visit) {
    if (!currentUser) return false
    return v.responsible_name === currentUser.name
      || (currentUser.hr_employee_id != null && v.responsible_id === currentUser.hr_employee_id)
  }

  const tid = tenant?.id
  const loadAll = useCallback(async () => {
    if (!tid) return
    setLoading(true)
    const isCurrentTenant = () => useStore.getState().tenant?.id === tid
    const [incRes, riskRes, swpRes, trnRes, projRes, empRes, visRes, apprRes] = await Promise.all([
      supabase.from('qhse_incidents').select('*').eq('tenant_id', tid).order('incident_date', { ascending: false }),
      supabase.from('qhse_risks').select('*').eq('tenant_id', tid).order('created_at', { ascending: false }),
      supabase.from('qhse_safe_work_procedures').select('*').eq('tenant_id', tid).order('created_at', { ascending: false }),
      supabase.from('qhse_trainings').select('*').eq('tenant_id', tid).order('training_date', { ascending: false }),
      supabase.from('projects').select('id,name').eq('tenant_id', tid).order('name'),
      supabase.from('hr_employees').select('id,name,job_title').eq('tenant_id', tid).eq('is_active', true).order('name'),
      supabase.from('visits').select('*').eq('tenant_id', tid).in('type', ['سلامة']).order('date', { ascending: false }),
      supabase.from('qhse_approvers').select('employee_id,employee_name').eq('tenant_id', tid).eq('module', 'سلامة').eq('is_active', true),
    ])
    if (!isCurrentTenant()) return
    setIncidents(incRes.data || [])
    setRisks(riskRes.data || [])
    setSwps(swpRes.data || [])
    setTrainings(trnRes.data || [])
    setProjects(projRes.data || [])
    setEmployees(empRes.data || [])
    if (visRes.data) setVisits([...useStore.getState().visits.filter(v => v.type !== 'سلامة'), ...visRes.data])
    setApprovers(apprRes.data || [])
    // جلب مخاطر المشاريع
    const pRiskRes = await supabase.from('project_risks').select('*, project:projects(name)').eq('tenant_id', tid).order('risk_score', { ascending: false })
    if (!isCurrentTenant()) return
    setProjectRisks(pRiskRes.data || [])
    // جلب الشهادات
    const certRes = await supabase.from('qhse_certificates').select('*').eq('tenant_id', tid).order('expiry_date')
    if (!isCurrentTenant()) return
    setCerts(certRes.data || [])
    // جلب سجل التصحيحات لكل الزيارات غير المطابقة دفعة واحدة
    const visitIds = (visRes.data || []).filter((v: Visit) => v.specs === 'غير مطابق').map((v: Visit) => v.id)
    if (visitIds.length > 0) {
      const { data: corrData } = await supabase.from('visit_corrections').select('*').eq('tenant_id', tid).in('visit_id', visitIds).order('attempt_no', { ascending: true })
      const grouped: Record<number, VisitCorrection[]> = {}
      ;((corrData || []) as VisitCorrection[]).forEach(c => {
        if (!grouped[c.visit_id]) grouped[c.visit_id] = []
        grouped[c.visit_id].push(c)
      })
      if (!isCurrentTenant()) return
      setCorrections(grouped)
    } else {
      setCorrections({})
    }
    setLoading(false)
  }, [tid, setVisits])

  useEffect(() => {
    const timer = setTimeout(loadAll, 0)
    return () => clearTimeout(timer)
  }, [loadAll])

  // ══ إسناد المسؤول عن التصحيح — يقوم بها فقط مهندس السلامة/نائبه ══
  async function submitAssignment(visit: Visit, responsibleId: number, responsibleName: string) {
    if (!tenant) return
    await supabase.from('visits').update({
      responsible_id:   responsibleId,
      responsible_name: responsibleName,
      assigned_by_id:   currentUser?.hr_employee_id || null,
      assigned_by_name: currentUser?.name || null,
      assigned_at:      new Date().toISOString(),
      lifecycle:        'إسناد',
    }).eq('id', visit.id)
    toast.success(`✅ تم إسناد المهمة إلى ${responsibleName}`)
    setShowAssignModal(null)
    setDetailVisit(null)
    loadAll()
  }

  // ══ تسجيل محاولة تصحيح جديدة ══
  async function submitCorrection(visit: Visit, notes: string, files: { name: string; data: string }[]) {
    if (!tenant) return
    const prevAttempts = corrections[visit.id] || []
    const attemptNo = prevAttempts.length + 1
    await supabase.from('visit_corrections').insert({
      tenant_id: tenant.id, visit_id: visit.id, attempt_no: attemptNo,
      correction_notes: notes,
      correction_files: files.length > 0 ? files : [],
      corrected_by_name: currentUser?.name || null,
      corrected_by_id: currentUser?.hr_employee_id || null,
      review_status: 'بانتظار المراجعة',
    })
    await supabase.from('visits').update({ lifecycle: 'تصحيح', current_attempt: attemptNo }).eq('id', visit.id)
    toast.success(`✅ تم تسجيل محاولة التصحيح رقم ${attemptNo} — بانتظار اعتماد مهندس السلامة`)
    setShowCorrectModal(null)
    setDetailVisit(null)
    loadAll()
  }

  // ══ اعتماد أو رفض آخر محاولة تصحيح ══
  async function reviewCorrection(visit: Visit, decision: 'معتمد' | 'مرفوض', reasonOrNotes: string) {
    if (!tenant) return
    const attempts = corrections[visit.id] || []
    const last = attempts[attempts.length - 1]
    if (!last) return
    await supabase.from('visit_corrections').update({
      review_status: decision,
      reviewed_by_name: currentUser?.name || null,
      reviewed_by_id: currentUser?.hr_employee_id || null,
      reviewed_at: new Date().toISOString(),
      ...(decision === 'مرفوض' ? { rejection_reason: reasonOrNotes } : { approval_notes: reasonOrNotes }),
    }).eq('id', last.id)

    if (decision === 'معتمد') {
      await supabase.from('visits').update({
        lifecycle: 'اعتماد', status: 'مغلق',
        resolved_report: reasonOrNotes || 'تم الاعتماد',
        resolved_by: currentUser?.name || null,
        resolved_date: new Date().toISOString().split('T')[0],
        approved_by: currentUser?.name || null,
        approved_date: new Date().toISOString().split('T')[0],
      }).eq('id', visit.id)
      toast.success('✅ تم اعتماد التصحيح نهائياً')
    } else {
      await supabase.from('visits').update({
        lifecycle: 'إسناد', // يرجع لنفس المسؤول المُسنَد لإعادة التصحيح، لا يحتاج إسناداً جديداً
        rejection_count: (visit.rejection_count || 0) + 1,
      }).eq('id', visit.id)
      toast('🔁 تم رفض التصحيح وإرجاعه للمسؤول', { icon: '⚠️' })
    }
    setShowReviewModal(null)
    setDetailVisit(null)
    loadAll()
  }

  const safetyVisits = visits.filter(v => v.type === 'سلامة')
  const openNCR      = safetyVisits.filter(v => v.specs === 'غير مطابق' && v.lifecycle !== 'اعتماد').length
  const openIncidents = incidents.filter(i => i.status !== 'مغلق').length
  const highRisks    = risks.filter(r => r.risk_score >= 10 && r.status === 'نشط').length

  async function importRisksToGeneral() {
    if (!tenant || selectedRisks.length === 0) return
    setImporting(true)
    for (const riskId of selectedRisks) {
      const r = projectRisks.find(x => x.id === riskId)
      if (!r) continue
      const { count } = await supabase.from('qhse_risks').select('*', { count: 'exact', head: true }).eq('tenant_id', tenant.id)
      await supabase.from('qhse_risks').insert({
        tenant_id: tenant.id,
        risk_no: `RISK-${new Date().getFullYear()}-${String((count||0)+1).padStart(4,'0')}`,
        title: r.title,
        risk_category: r.category || null,
        likelihood: r.probability === 'عالية' ? 4 : r.probability === 'متوسطة' ? 3 : 2,
        severity:   r.impact     === 'عالي'  ? 4 : r.impact     === 'متوسط'   ? 3 : 2,
        risk_level: r.risk_score >= 10 ? 'عالي' : r.risk_score >= 6 ? 'متوسط' : 'منخفض',
        control_measures: r.response_plan || null,
        responsible_name: r.owner || null,
        status: 'نشط',
      })
    }
    toast.success(`✅ تم نقل ${selectedRisks.length} مخاطرة للسجل العام`)
    setSelectedRisks([])
    setImporting(false)
    loadAll()
  }

  const TABS = [
    { id: 'visits',    label: 'الزيارات وملاحظات السلامة', icon: '📋' },
    { id: 'incidents', label: 'الحوادث والإصابات',          icon: '🚨' },
    { id: 'risks',     label: 'تقييم المخاطر',              icon: '⚡' },
    { id: 'swp',       label: 'إجراءات العمل الآمنة',       icon: '🔐' },
    { id: 'trainings', label: 'التدريبات',                  icon: '🎓' },
    { id: 'certs',     label: 'الشهادات',                   icon: '🏅' },
    ...(canManageApprovers ? [{ id: 'approvers', label: 'مهندسو الاعتماد', icon: '🛡️' }] : []),
  ]
  const safetyVisitsFiltered = safetyVisits.filter(v => {
    const et = v.entry_type || 'زيارة'
    return visitSubTab === 'inspection' ? et === 'زيارة' : et === 'ملاحظة'
  })

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>

      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 style={{ fontSize: '1.15rem', fontWeight: 700, color: '#1a1a2e', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Shield style={{ width: '20px', height: '20px', color: '#c81e1e' }} />
            السلامة والصحة المهنية
          </h1>
          <p style={{ color: '#9ca3af', fontSize: '0.82rem', marginTop: '2px' }}>إدارة الزيارات الميدانية والحوادث والمخاطر والتدريبات</p>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          {tab === 'visits' && (
            <>
              <button onClick={() => setShowModal('inspection')} className="btn btn-primary" style={{ background: '#1B3A6B' }}>
                <Plus style={{ width: '16px', height: '16px' }} /> زيارة تفتيشية
              </button>
              <button onClick={() => setShowModal('observation')} className="btn btn-primary" style={{ background: '#e6820a' }}>
                <Plus style={{ width: '16px', height: '16px' }} /> ملاحظة فورية
              </button>
            </>
          )}
          {tab === 'incidents' && <button onClick={() => setShowModal('incident')} className="btn btn-primary" style={{ background: '#c81e1e' }}><Plus style={{ width: '16px', height: '16px' }} /> تسجيل حادث</button>}
          {tab === 'risks'     && <button onClick={() => setShowModal('risk')}     className="btn btn-primary" style={{ background: '#e6820a' }}><Plus style={{ width: '16px', height: '16px' }} /> تقييم مخاطرة</button>}
          {tab === 'swp'       && <button onClick={() => setShowModal('swp')}      className="btn btn-primary"                                  ><Plus style={{ width: '16px', height: '16px' }} /> إجراء عمل آمن</button>}
          {tab === 'trainings' && <button onClick={() => setShowModal('training')} className="btn btn-primary" style={{ background: '#7c3aed' }}><Plus style={{ width: '16px', height: '16px' }} /> تسجيل تدريب</button>}
        </div>
      </div>

      {/* KPIs */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '10px' }}>
        {[
          { label: 'زيارات السلامة', value: safetyVisits.length, color: '#1a56db', bg: '#eff6ff' },
          { label: 'ملاحظات مفتوحة', value: openNCR,            color: '#c81e1e', bg: '#fef2f2' },
          { label: 'حوادث مفتوحة',   value: openIncidents,      color: '#e6820a', bg: '#fffbeb' },
          { label: 'مخاطر عالية',    value: highRisks,           color: '#c81e1e', bg: '#fef2f2' },
          { label: 'تدريبات',        value: trainings.length,    color: '#7c3aed', bg: '#f5f3ff' },
        ].map(kpi => (
          <div key={kpi.label} className="card" style={{ padding: '14px', background: kpi.bg, textAlign: 'center' }}>
            <div style={{ fontSize: '1.8rem', fontWeight: 800, color: kpi.color }}>{kpi.value}</div>
            <div style={{ fontSize: '0.68rem', color: 'var(--text3)', marginTop: '3px' }}>{kpi.label}</div>
          </div>
        ))}
      </div>

      {/* التابات */}
      <div style={{ display: 'flex', gap: '4px', background: '#f1f5f9', padding: '4px', borderRadius: '10px', overflowX: 'auto' }}>
        {TABS.map(t => (
          <button key={t.id} onClick={() => { setTab(t.id); setSearch('') }}
            style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 14px', borderRadius: '8px', border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.82rem', fontWeight: 600, whiteSpace: 'nowrap', transition: 'all 0.15s',
              background: tab === t.id ? 'white' : 'transparent',
              color: tab === t.id ? '#c81e1e' : 'var(--text3)',
              boxShadow: tab === t.id ? '0 1px 4px rgba(0,0,0,0.1)' : 'none' }}>
            <span>{t.icon}</span> {t.label}
          </button>
        ))}
      </div>

      {/* بحث */}
      <div style={{ position: 'relative', maxWidth: '340px' }}>
        <Search style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', width: '15px', height: '15px', color: '#9ca3af' }} />
        <input value={search} onChange={e => setSearch(e.target.value)} className="input" style={{ paddingRight: '32px' }} placeholder="بحث..." />
      </div>

      {/* ══ تاب: الزيارات وملاحظات السلامة ══ */}
      {tab === 'visits' && (
        <>
          {/* Sub-tabs */}
          <div style={{ display: 'flex', gap: '4px', background: '#f1f5f9', padding: '4px', borderRadius: '8px', width: 'fit-content' }}>
            {([
              { id: 'inspection',  label: '📋 الزيارات التفتيشية', count: safetyVisits.filter(v => (v.entry_type || 'زيارة') === 'زيارة').length },
              { id: 'observation', label: '⚠️ الملاحظات الفورية',  count: safetyVisits.filter(v => v.entry_type === 'ملاحظة').length },
            ] as const).map(st => (
              <button key={st.id} onClick={() => setVisitSubTab(st.id)}
                style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 14px', borderRadius: '6px', border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.82rem', fontWeight: 600, transition: 'all 0.15s',
                  background: visitSubTab === st.id ? 'white' : 'transparent',
                  color: visitSubTab === st.id ? '#c81e1e' : 'var(--text3)',
                  boxShadow: visitSubTab === st.id ? '0 1px 4px rgba(0,0,0,0.1)' : 'none' }}>
                {st.label}
                <span style={{ background: visitSubTab === st.id ? '#fef2f2' : '#e5e7eb', color: visitSubTab === st.id ? '#c81e1e' : '#6b7280', padding: '1px 6px', borderRadius: '10px', fontSize: '0.7rem' }}>{st.count}</span>
              </button>
            ))}
          </div>
        <div className="card" style={{ overflow: 'hidden' }}>
          {safetyVisitsFiltered.length === 0 ? (
            <div style={{ padding: '60px', textAlign: 'center', color: '#9ca3af' }}>
              <Shield style={{ width: '48px', height: '48px', color: 'var(--border)', margin: '0 auto 12px' }} />
              <p>{visitSubTab === 'inspection' ? 'لا توجد زيارات تفتيشية' : 'لا توجد ملاحظات فورية'}</p>
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                <thead>
                  <tr style={{ background: 'var(--bg2)', borderBottom: '2px solid var(--border)' }}>
                    {['التاريخ','المهندس','الموقع','النتيجة','الخطورة','الحالة','المسؤول',''].map(h => (
                      <th key={h} style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 700, color: 'var(--text3)', fontSize: '0.72rem', whiteSpace: 'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {safetyVisitsFiltered.filter(v => !search || v.engineer.includes(search) || (v.notes || '').includes(search) || (v.location || '').includes(search)).map(v => {
                    const lc = v.lifecycle || 'رصد'
                    const lcS = LIFECYCLE_STYLE[lc] || LIFECYCLE_STYLE['رصد']
                    const sev = v.severity
                    const sevS = sev ? SEVERITY_STYLE[sev] : null
                    const attempts = corrections[v.id] || []
                    const lastAttempt = attempts[attempts.length - 1]
                    const awaitingReview = lc === 'تصحيح' && lastAttempt?.review_status === 'بانتظار المراجعة'
                    const canAssign  = v.specs === 'غير مطابق' && lc === 'رصد' && isApprover
                    const canCorrect = v.specs === 'غير مطابق' && lc === 'إسناد' && isResponsibleFor(v)
                    const canReview  = v.specs === 'غير مطابق' && awaitingReview && isApprover
                    return (
                      <tr key={v.id} style={{ borderBottom: '1px solid var(--bg2)' }}
                        onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg2)')}
                        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                        <td style={{ padding: '10px 12px', fontSize: '0.82rem', whiteSpace: 'nowrap' }}>{fmt(v.date)}</td>
                        <td style={{ padding: '10px 12px', fontWeight: 600 }}>{v.engineer}</td>
                        <td style={{ padding: '10px 12px', fontSize: '0.82rem', color: 'var(--text3)' }}>{v.location || '—'}</td>
                        <td style={{ padding: '10px 12px' }}>
                          <span style={{ padding: '2px 8px', borderRadius: '10px', fontSize: '0.72rem', fontWeight: 700,
                            background: v.specs === 'مطابق' ? '#ecfdf5' : '#fef2f2',
                            color: v.specs === 'مطابق' ? '#0ea77b' : '#c81e1e' }}>
                            {v.specs === 'مطابق' ? '✅ مطابق' : '❌ غير مطابق'}
                          </span>
                        </td>
                        <td style={{ padding: '10px 12px' }}>
                          {sevS ? <span style={{ padding: '2px 8px', borderRadius: '10px', fontSize: '0.72rem', fontWeight: 700, background: sevS.bg, color: sevS.color }}>{sev}</span> : '—'}
                        </td>
                        <td style={{ padding: '10px 12px' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                            <span style={{ padding: '2px 8px', borderRadius: '10px', fontSize: '0.72rem', fontWeight: 700, background: lcS.bg, color: lcS.color, width: 'fit-content' }}>
                              {lcS.icon} {lc}
                            </span>
                            {awaitingReview && (
                              <span style={{ fontSize: '0.65rem', color: '#1a56db', fontWeight: 600 }}>بانتظار المراجعة (محاولة {lastAttempt.attempt_no})</span>
                            )}
                            {v.specs === 'غير مطابق' && lc === 'رصد' && !canAssign && (
                              <span style={{ fontSize: '0.65rem', color: '#7c3aed', fontWeight: 600 }}>بانتظار إسناد مهندس السلامة</span>
                            )}
                            {(v.rejection_count || 0) > 0 && lc === 'إسناد' && (
                              <span style={{ fontSize: '0.65rem', color: '#c81e1e', fontWeight: 700 }}>🔁 مرفوضة سابقاً ({v.rejection_count})</span>
                            )}
                          </div>
                        </td>
                        <td style={{ padding: '10px 12px', fontSize: '0.78rem', color: 'var(--text3)' }}>{v.responsible_name || '—'}</td>
                        <td style={{ padding: '8px' }}>
                          <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                            {canAssign && (
                              <button onClick={() => setShowAssignModal(v)}
                                style={{ padding: '4px 10px', borderRadius: '6px', border: 'none', background: '#f5f3ff', cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700, color: '#7c3aed', fontFamily: 'inherit' }}>
                                📌 إسناد
                              </button>
                            )}
                            {canCorrect && (
                              <button onClick={() => setShowCorrectModal(v)}
                                style={{ padding: '4px 10px', borderRadius: '6px', border: 'none', background: '#fef2f2', cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700, color: '#c81e1e', fontFamily: 'inherit' }}>
                                🔧 تصحيح
                              </button>
                            )}
                            {canReview && (
                              <button onClick={() => setShowReviewModal(v)}
                                style={{ padding: '4px 10px', borderRadius: '6px', border: 'none', background: '#eff6ff', cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700, color: '#1a56db', fontFamily: 'inherit' }}>
                                🛡️ مراجعة
                              </button>
                            )}
                            <button onClick={() => setDetailVisit(v)}
                              style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid var(--border)', background: 'white', cursor: 'pointer', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text3)', fontFamily: 'inherit' }}>
                              👁️ تفاصيل
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
        </>
      )}

      {/* ══ تاب: الحوادث ══ */}
      {tab === 'incidents' && (
        <div className="card" style={{ overflow: 'hidden' }}>
          {incidents.length === 0 ? (
            <div style={{ padding: '60px', textAlign: 'center', color: '#9ca3af' }}>
              <AlertTriangle style={{ width: '48px', height: '48px', color: 'var(--border)', margin: '0 auto 12px' }} />
              <p>لا توجد حوادث مسجلة — هذا جيد! 👍</p>
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                <thead>
                  <tr style={{ background: 'var(--bg2)', borderBottom: '2px solid var(--border)' }}>
                    {['رقم الحادث','التاريخ','العنوان','النوع','الخطورة','المصاب','أيام غياب','الحالة',''].map(h => (
                      <th key={h} style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 700, color: 'var(--text3)', fontSize: '0.72rem', whiteSpace: 'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {incidents.filter(i => !search || i.title.includes(search) || (i.location || '').includes(search)).map(inc => {
                    const sevS = SEVERITY_STYLE[inc.severity] || SEVERITY_STYLE['متوسط']
                    return (
                      <tr key={inc.id} style={{ borderBottom: '1px solid var(--bg2)' }}
                        onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg2)')}
                        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                        <td style={{ padding: '10px 12px', fontFamily: 'monospace', fontSize: '0.8rem', color: '#c81e1e', fontWeight: 700 }}>{inc.incident_no}</td>
                        <td style={{ padding: '10px 12px', fontSize: '0.82rem', whiteSpace: 'nowrap' }}>{fmt(inc.incident_date)}</td>
                        <td style={{ padding: '10px 12px', fontWeight: 600, maxWidth: '180px' }}>
                          <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{inc.title}</div>
                        </td>
                        <td style={{ padding: '10px 12px' }}>
                          <span style={{ padding: '2px 8px', borderRadius: '10px', fontSize: '0.72rem', fontWeight: 600, background: '#fef2f2', color: '#c81e1e' }}>{inc.incident_type}</span>
                        </td>
                        <td style={{ padding: '10px 12px' }}>
                          <span style={{ padding: '2px 8px', borderRadius: '10px', fontSize: '0.72rem', fontWeight: 700, background: sevS.bg, color: sevS.color }}>{inc.severity}</span>
                        </td>
                        <td style={{ padding: '10px 12px', fontSize: '0.82rem' }}>{inc.injured_name || '—'}</td>
                        <td style={{ padding: '10px 12px', fontSize: '0.82rem', textAlign: 'center' }}>{inc.lost_time_days || 0}</td>
                        <td style={{ padding: '10px 12px' }}>
                          <span style={{ padding: '2px 8px', borderRadius: '10px', fontSize: '0.72rem', fontWeight: 700,
                            background: inc.status === 'مغلق' ? '#ecfdf5' : inc.status === 'تحت التحقيق' ? '#eff6ff' : '#fffbeb',
                            color: inc.status === 'مغلق' ? '#0ea77b' : inc.status === 'تحت التحقيق' ? '#1a56db' : '#e6820a' }}>
                            {inc.status}
                          </span>
                        </td>
                        <td style={{ padding: '8px' }}>
                          <button onClick={() => setDetailIncident(inc)}
                            style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid var(--border)', background: 'white', cursor: 'pointer', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text3)', fontFamily: 'inherit' }}>
                            👁️ تفاصيل
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ══ تاب: تقييم المخاطر ══ */}
      {tab === 'risks' && (
        <>
          {/* Sub-tabs المخاطر */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', gap: '4px', background: '#f1f5f9', padding: '4px', borderRadius: '8px', width: 'fit-content' }}>
              {([
                { id: 'general',  label: '📋 السجل العام',      count: risks.length },
                { id: 'projects', label: '🏗️ مخاطر المشاريع', count: projectRisks.length },
              ] as const).map(st => (
                <button key={st.id} onClick={() => { setRiskSubTab(st.id); setSelectedRisks([]) }}
                  style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 14px', borderRadius: '6px', border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.82rem', fontWeight: 600, transition: 'all 0.15s',
                    background: riskSubTab === st.id ? 'white' : 'transparent',
                    color: riskSubTab === st.id ? '#e6820a' : 'var(--text3)',
                    boxShadow: riskSubTab === st.id ? '0 1px 4px rgba(0,0,0,0.1)' : 'none' }}>
                  {st.label}
                  <span style={{ background: riskSubTab === st.id ? '#fffbeb' : '#e5e7eb', color: riskSubTab === st.id ? '#e6820a' : '#6b7280', padding: '1px 6px', borderRadius: '10px', fontSize: '0.7rem' }}>{st.count}</span>
                </button>
              ))}
            </div>
            {riskSubTab === 'projects' && selectedRisks.length > 0 && (
              <button onClick={importRisksToGeneral} disabled={importing}
                style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 16px', borderRadius: '8px', border: 'none', cursor: 'pointer', background: '#e6820a', color: 'white', fontWeight: 600, fontSize: '0.82rem', fontFamily: 'inherit' }}>
                {importing ? '...' : `📤 نقل ${selectedRisks.length} للسجل العام`}
              </button>
            )}
          </div>

          {/* السجل العام */}
          {riskSubTab === 'general' && <div className="card" style={{ overflow: 'hidden' }}>
          {risks.length === 0 ? (
            <div style={{ padding: '60px', textAlign: 'center', color: '#9ca3af' }}>
              <Zap style={{ width: '48px', height: '48px', color: 'var(--border)', margin: '0 auto 12px' }} />
              <p>لا توجد مخاطر مسجلة</p>
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                <thead>
                  <tr style={{ background: 'var(--bg2)', borderBottom: '2px solid var(--border)' }}>
                    {['رقم المخاطرة','العنوان','الفئة','الاحتمالية','الخطورة','الدرجة','المستوى','المسؤول','الحالة',''].map(h => (
                      <th key={h} style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 700, color: 'var(--text3)', fontSize: '0.72rem', whiteSpace: 'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {risks.filter(r => !search || r.title.includes(search)).map(r => {
                    const rl = RISK_LEVEL(r.risk_score)
                    return (
                      <tr key={r.id} style={{ borderBottom: '1px solid var(--bg2)' }}
                        onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg2)')}
                        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                        <td style={{ padding: '10px 12px', fontFamily: 'monospace', fontSize: '0.8rem', color: '#e6820a', fontWeight: 700 }}>{r.risk_no}</td>
                        <td style={{ padding: '10px 12px', fontWeight: 600, maxWidth: '160px' }}>
                          <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.title}</div>
                        </td>
                        <td style={{ padding: '10px 12px', fontSize: '0.82rem' }}>{r.risk_category || '—'}</td>
                        <td style={{ padding: '10px 12px', textAlign: 'center', fontWeight: 700 }}>{r.likelihood}</td>
                        <td style={{ padding: '10px 12px', textAlign: 'center', fontWeight: 700 }}>{r.severity}</td>
                        <td style={{ padding: '10px 12px', textAlign: 'center' }}>
                          <span style={{ display: 'inline-block', width: '32px', height: '32px', borderRadius: '50%', background: rl.bg, color: rl.color, fontWeight: 800, fontSize: '0.85rem', lineHeight: '32px', textAlign: 'center' }}>{r.risk_score}</span>
                        </td>
                        <td style={{ padding: '10px 12px' }}>
                          <span style={{ padding: '2px 8px', borderRadius: '10px', fontSize: '0.72rem', fontWeight: 700, background: rl.bg, color: rl.color }}>{rl.label}</span>
                        </td>
                        <td style={{ padding: '10px 12px', fontSize: '0.82rem', color: 'var(--text3)' }}>{r.responsible_name || '—'}</td>
                        <td style={{ padding: '10px 12px' }}>
                          <span style={{ padding: '2px 8px', borderRadius: '10px', fontSize: '0.72rem', fontWeight: 700,
                            background: r.status === 'مغلق' ? '#ecfdf5' : r.status === 'تحت المعالجة' ? '#eff6ff' : '#fffbeb',
                            color: r.status === 'مغلق' ? '#0ea77b' : r.status === 'تحت المعالجة' ? '#1a56db' : '#e6820a' }}>
                            {r.status}
                          </span>
                        </td>
                        <td style={{ padding: '8px' }}>
                          <button onClick={() => setDetailRisk(r)}
                            style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid var(--border)', background: 'white', cursor: 'pointer', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text3)', fontFamily: 'inherit' }}>
                            👁️ تفاصيل
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          </div>}

          {/* مخاطر المشاريع */}
          {riskSubTab === 'projects' && (
            <div className="card" style={{ overflow: 'hidden' }}>
              {projectRisks.length === 0 ? (
                <div style={{ padding: '60px', textAlign: 'center', color: '#9ca3af' }}>
                  <Zap style={{ width: '48px', height: '48px', color: 'var(--border)', margin: '0 auto 12px' }} />
                  <p>لا توجد مخاطر مسجلة في المشاريع</p>
                </div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                    <thead>
                      <tr style={{ background: 'var(--bg2)', borderBottom: '2px solid var(--border)' }}>
                        <th style={{ padding: '10px 12px', width: '32px' }}>
                          <input type="checkbox" onChange={e => setSelectedRisks(e.target.checked ? projectRisks.map(r => r.id) : [])} checked={selectedRisks.length === projectRisks.length && projectRisks.length > 0} />
                        </th>
                        {['الكود','المشروع','العنوان','الفئة','الاحتمالية','التأثير','الدرجة','الحالة'].map(h => (
                          <th key={h} style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 700, color: 'var(--text3)', fontSize: '0.72rem', whiteSpace: 'nowrap' }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {projectRisks.filter(r => !search || r.title.includes(search)).map(r => {
                        const rl = RISK_LEVEL(r.risk_score)
                        const isSelected = selectedRisks.includes(r.id)
                        return (
                          <tr key={r.id} style={{ borderBottom: '1px solid var(--bg2)', background: isSelected ? '#fffbeb' : 'transparent' }}
                            onMouseEnter={e => { if (!isSelected) (e.currentTarget.style.background = 'var(--bg2)') }}
                            onMouseLeave={e => { if (!isSelected) (e.currentTarget.style.background = 'transparent') }}>
                            <td style={{ padding: '10px 12px' }}>
                              <input type="checkbox" checked={isSelected} onChange={e => setSelectedRisks(s => e.target.checked ? [...s, r.id] : s.filter(x => x !== r.id))} />
                            </td>
                            <td style={{ padding: '10px 12px', fontFamily: 'monospace', fontSize: '0.78rem', color: '#e6820a', fontWeight: 700 }}>{r.risk_code}</td>
                            <td style={{ padding: '10px 12px', fontSize: '0.78rem', color: '#1a56db' }}>{r.project?.name || '—'}</td>
                            <td style={{ padding: '10px 12px', fontWeight: 600, maxWidth: '180px' }}>
                              <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.title}</div>
                            </td>
                            <td style={{ padding: '10px 12px', fontSize: '0.78rem' }}>{r.category || '—'}</td>
                            <td style={{ padding: '10px 12px', fontSize: '0.78rem' }}>{r.probability}</td>
                            <td style={{ padding: '10px 12px', fontSize: '0.78rem' }}>{r.impact}</td>
                            <td style={{ padding: '10px 12px', textAlign: 'center' }}>
                              <span style={{ display: 'inline-block', width: '28px', height: '28px', borderRadius: '50%', background: rl.bg, color: rl.color, fontWeight: 800, fontSize: '0.8rem', lineHeight: '28px', textAlign: 'center' }}>{r.risk_score}</span>
                            </td>
                            <td style={{ padding: '10px 12px' }}>
                              <span style={{ padding: '2px 8px', borderRadius: '10px', fontSize: '0.72rem', fontWeight: 700,
                                background: r.status === 'مغلق' ? '#ecfdf5' : '#fffbeb',
                                color:      r.status === 'مغلق' ? '#0ea77b' : '#e6820a' }}>
                                {r.status}
                              </span>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* ══ تاب: إجراءات العمل الآمنة ══ */}
      {tab === 'swp' && (
        <div className="card" style={{ overflow: 'hidden' }}>
          {swps.length === 0 ? (
            <div style={{ padding: '60px', textAlign: 'center', color: '#9ca3af' }}>
              <BookOpen style={{ width: '48px', height: '48px', color: 'var(--border)', margin: '0 auto 12px' }} />
              <p>لا توجد إجراءات مسجلة</p>
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                <thead>
                  <tr style={{ background: 'var(--bg2)', borderBottom: '2px solid var(--border)' }}>
                    {['رقم الإجراء','العنوان','نوع العمل','الإصدار','معدات الوقاية','الخطوات','الحالة',''].map(h => (
                      <th key={h} style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 700, color: 'var(--text3)', fontSize: '0.72rem', whiteSpace: 'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {swps.filter(s => !search || s.title.includes(search) || s.work_type.includes(search)).map(s => (
                    <tr key={s.id} style={{ borderBottom: '1px solid var(--bg2)' }}
                      onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg2)')}
                      onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                      <td style={{ padding: '10px 12px', fontFamily: 'monospace', fontSize: '0.8rem', color: '#1a56db', fontWeight: 700 }}>{s.proc_no}</td>
                      <td style={{ padding: '10px 12px', fontWeight: 600, maxWidth: '200px' }}>
                        <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.title}</div>
                      </td>
                      <td style={{ padding: '10px 12px' }}>
                        <span style={{ padding: '2px 10px', borderRadius: '10px', background: '#f5f3ff', color: '#7c3aed', fontSize: '0.75rem', fontWeight: 600 }}>🔧 {s.work_type}</span>
                      </td>
                      <td style={{ padding: '10px 12px', fontSize: '0.78rem', color: 'var(--text3)' }}>{s.version}</td>
                      <td style={{ padding: '10px 12px', fontSize: '0.78rem', color: 'var(--text3)' }}>{s.ppe_required?.length || 0} عنصر</td>
                      <td style={{ padding: '10px 12px', fontSize: '0.78rem', color: 'var(--text3)', textAlign: 'center' }}>{s.steps?.length || 0}</td>
                      <td style={{ padding: '10px 12px' }}>
                        <span style={{ padding: '2px 8px', borderRadius: '10px', fontSize: '0.68rem', fontWeight: 700,
                          background: s.is_active ? '#eff6ff' : '#f3f4f6', color: s.is_active ? '#1a56db' : '#6b7280' }}>
                          {s.is_active ? 'فعّال' : 'موقوف'}
                        </span>
                      </td>
                      <td style={{ padding: '8px' }}>
                        <button onClick={() => setDetailSWP(s)}
                          style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid var(--border)', background: 'white', cursor: 'pointer', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text3)', fontFamily: 'inherit' }}>
                          👁️ تفاصيل
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ══ تاب: التدريبات ══ */}
      {tab === 'trainings' && (
        <div className="card" style={{ overflow: 'hidden' }}>
          {trainings.length === 0 ? (
            <div style={{ padding: '60px', textAlign: 'center', color: '#9ca3af' }}>
              <Award style={{ width: '48px', height: '48px', color: 'var(--border)', margin: '0 auto 12px' }} />
              <p>لا توجد تدريبات مسجلة</p>
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                <thead>
                  <tr style={{ background: 'var(--bg2)', borderBottom: '2px solid var(--border)' }}>
                    {['رقم التدريب','العنوان','التاريخ','المدرب','المشاركون','المدة','الحالة',''].map(h => (
                      <th key={h} style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 700, color: 'var(--text3)', fontSize: '0.72rem', whiteSpace: 'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {trainings.filter(t => !search || t.title.includes(search)).map(t => (
                    <tr key={t.id} style={{ borderBottom: '1px solid var(--bg2)' }}
                      onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg2)')}
                      onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                      <td style={{ padding: '10px 12px', fontFamily: 'monospace', fontSize: '0.8rem', color: '#7c3aed', fontWeight: 700 }}>{t.training_no}</td>
                      <td style={{ padding: '10px 12px', fontWeight: 600 }}>{t.title}</td>
                      <td style={{ padding: '10px 12px', fontSize: '0.82rem', whiteSpace: 'nowrap' }}>{fmt(t.training_date)}</td>
                      <td style={{ padding: '10px 12px', fontSize: '0.82rem' }}>{t.trainer || '—'}</td>
                      <td style={{ padding: '10px 12px', textAlign: 'center', fontWeight: 700 }}>{t.attendees.length}</td>
                      <td style={{ padding: '10px 12px', fontSize: '0.82rem' }}>{t.duration_hours ? `${t.duration_hours} ساعة` : '—'}</td>
                      <td style={{ padding: '10px 12px' }}>
                        <span style={{ padding: '2px 8px', borderRadius: '10px', fontSize: '0.72rem', fontWeight: 700,
                          background: t.status === 'منعقد' ? '#ecfdf5' : t.status === 'ملغي' ? '#fef2f2' : '#eff6ff',
                          color: t.status === 'منعقد' ? '#0ea77b' : t.status === 'ملغي' ? '#c81e1e' : '#1a56db' }}>
                          {t.status}
                        </span>
                      </td>
                      <td style={{ padding: '8px' }}>
                        <button onClick={() => setDetailTraining(t)}
                          style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid var(--border)', background: 'white', cursor: 'pointer', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text3)', fontFamily: 'inherit' }}>
                          👁️ تفاصيل
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ══ تاب: الشهادات ══ */}
      {tab === 'certs' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ fontSize: '0.82rem', color: 'var(--text3)' }}>شهادات السلامة والتأهيل للموظفين والمعدات</div>
            <button onClick={() => setShowModal('cert')} className="btn btn-primary" style={{ background: '#7c3aed' }}>
              <Plus style={{ width: '16px', height: '16px' }} /> إضافة شهادة
            </button>
          </div>
          {certs.length === 0 ? (
            <div className="card" style={{ padding: '60px', textAlign: 'center', color: '#9ca3af' }}>
              <Award style={{ width: '48px', height: '48px', color: 'var(--border)', margin: '0 auto 12px' }} />
              <p>لا توجد شهادات مسجلة</p>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '14px' }}>
              {certs.map(c => {
                const today   = new Date()
                const expiry  = new Date(c.expiry_date)
                const daysLeft = Math.round((expiry.getTime() - today.getTime()) / 86400000)
                const isExp   = daysLeft < 0
                const isSoon  = daysLeft >= 0 && daysLeft <= 30
                return (
                  <div key={c.id} className="card" style={{ padding: '16px', borderTop: `3px solid ${isExp ? '#c81e1e' : isSoon ? '#e6820a' : '#0ea77b'}` }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                      <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>{c.title}</div>
                      <span style={{ padding: '2px 8px', borderRadius: '10px', fontSize: '0.68rem', fontWeight: 700,
                        background: isExp ? '#fef2f2' : isSoon ? '#fffbeb' : '#ecfdf5',
                        color:      isExp ? '#c81e1e' : isSoon ? '#e6820a' : '#0ea77b' }}>
                        {isExp ? '❌ منتهية' : isSoon ? `⚠️ ${daysLeft} يوم` : '✅ سارية'}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text3)' }}>👤 {c.holder_name}</div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text3)', marginTop: '3px' }}>📅 تنتهي: {c.expiry_date}</div>
                    {c.cert_number && <div style={{ fontSize: '0.72rem', color: 'var(--text3)', fontFamily: 'monospace', marginTop: '3px' }}>{c.cert_number}</div>}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* ══ تاب: إدارة مهندسي الاعتماد — محمي بصلاحية qhse_manage_approvers ══ */}
      {tab === 'approvers' && canManageApprovers && tenant && (
        <ApproversPanel tenant={tenant} employees={employees} approvers={approvers} onChanged={loadAll} />
      )}

      {/* المودالات */}
      {/* مودال تفاصيل الزيارة */}
      {detailVisit && (
        <div className="modal-overlay" onMouseDown={e => e.target === e.currentTarget && setDetailVisit(null)}>
          <div className="modal-box" style={{ maxWidth: '680px', maxHeight: '90vh' }} onMouseDown={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3 style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
                {detailVisit.entry_type === 'ملاحظة' ? '⚠️ ملاحظة سلامة' : '📋 زيارة تفتيشية'}
                <span style={{ fontSize: '0.72rem', fontWeight: 400, color: 'var(--text3)' }}>{fmt(detailVisit.date)}</span>
              </h3>
              <button onClick={() => setDetailVisit(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X style={{ width: '18px', height: '18px' }} /></button>
            </div>
            <div className="modal-body" style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '14px' }}>

              {/* البيانات الأساسية */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px' }}>
                {[
                  { label: 'المهندس',  value: detailVisit.engineer },
                  { label: 'الموقع',   value: detailVisit.location || '—' },
                  { label: 'التاريخ',  value: fmt(detailVisit.date) },
                  ...(detailVisit.supervisor_name ? [{ label: 'مشرف الموقع', value: detailVisit.supervisor_name }] : []),
                  ...(detailVisit.work_order_source ? [{ label: 'مصدر أمر العمل', value: detailVisit.work_order_source }] : []),
                  ...(detailVisit.work_order_receiver ? [{ label: 'مستلم أمر العمل', value: detailVisit.work_order_receiver }] : []),
                ].map((item, i) => (
                  <div key={i} style={{ background: '#f8fafc', borderRadius: '8px', padding: '10px 12px' }}>
                    <div style={{ fontSize: '0.68rem', color: 'var(--text3)', marginBottom: '3px' }}>{item.label}</div>
                    <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>{item.value}</div>
                  </div>
                ))}
              </div>

              {/* الإحداثيات */}
              {detailVisit.latitude && (
                <div style={{ padding: '8px 12px', background: '#ecfdf5', borderRadius: '8px', fontSize: '0.78rem', color: '#0ea77b', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  📍 الموقع الجغرافي: {Number(detailVisit.latitude).toFixed(5)}, {Number(detailVisit.longitude).toFixed(5)}
                  <a href={`https://maps.google.com/?q=${detailVisit.latitude},${detailVisit.longitude}`} target="_blank"
                    style={{ color: '#1a56db', fontSize: '0.72rem', marginRight: 'auto' }}>فتح في الخريطة ↗</a>
                </div>
              )}

              {/* الخطورة والحالة */}
              {detailVisit.specs === 'غير مطابق' && (
                <div style={{ display: 'flex', gap: '10px' }}>
                  {detailVisit.severity && (() => {
                    const s = SEVERITY_STYLE[detailVisit.severity] || SEVERITY_STYLE['متوسط']
                    return <span style={{ padding: '4px 12px', borderRadius: '20px', fontWeight: 700, fontSize: '0.78rem', background: s.bg, color: s.color }}>خطورة: {detailVisit.severity}</span>
                  })()}
                  {(() => {
                    const lc = detailVisit.lifecycle || 'رصد'
                    const ls = LIFECYCLE_STYLE[lc] || LIFECYCLE_STYLE['رصد']
                    return <span style={{ padding: '4px 12px', borderRadius: '20px', fontWeight: 700, fontSize: '0.78rem', background: ls.bg, color: ls.color }}>{ls.icon} {lc}</span>
                  })()}
                  {detailVisit.responsible_name && (
                    <span style={{ padding: '4px 12px', borderRadius: '20px', fontWeight: 700, fontSize: '0.78rem', background: '#f5f3ff', color: '#7c3aed' }}>👤 {detailVisit.responsible_name}</span>
                  )}
                </div>
              )}

              {/* وصف الملاحظة */}
              {detailVisit.corrective && (
                <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '8px', padding: '12px 14px' }}>
                  <div style={{ fontSize: '0.72rem', color: '#c81e1e', fontWeight: 700, marginBottom: '5px' }}>⚠️ {detailVisit.entry_type === 'ملاحظة' ? 'وصف الملاحظة' : 'البنود غير المطابقة'}</div>
                  <div style={{ fontSize: '0.85rem', color: '#c81e1e', whiteSpace: 'pre-line' }}>{detailVisit.corrective}</div>
                </div>
              )}

              {/* checklist الزيارة التفتيشية */}
              {detailVisit.entry_type !== 'ملاحظة' && !!detailVisit.checklist?.length && (
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.88rem', marginBottom: '10px' }}>
                    قائمة الفحص ({detailVisit.checklist.filter((c) => c.result === 'نعم').length} مطابق /
                    {' '}{detailVisit.checklist.filter((c) => c.result === 'لا').length} غير مطابق)
                  </div>
                  <div style={{ border: '1px solid var(--border)', borderRadius: '8px', overflow: 'hidden' }}>
                    {detailVisit.checklist.map((c, i: number) => (
                      <div key={i} style={{
                        display: 'grid', gridTemplateColumns: '28px 1fr auto', gap: '8px',
                        padding: '8px 12px', alignItems: 'center',
                        borderBottom: i < (detailVisit.checklist?.length ?? 0) - 1 ? '1px solid #f1f5f9' : 'none',
                        background: c.result === 'نعم' ? '#f0fdf4' : c.result === 'لا' ? '#fef2f2' : 'white',
                      }}>
                        <div style={{ fontSize: '0.72rem', color: '#6b7280', textAlign: 'center', fontWeight: 700 }}>{c.no}</div>
                        <div style={{ fontSize: '0.8rem', lineHeight: 1.4 }}>{c.item}</div>
                        <span style={{ padding: '2px 8px', borderRadius: '6px', fontSize: '0.72rem', fontWeight: 700, whiteSpace: 'nowrap',
                          background: c.result === 'نعم' ? '#ecfdf5' : c.result === 'لا' ? '#fef2f2' : '#f3f4f6',
                          color:      c.result === 'نعم' ? '#0ea77b' : c.result === 'لا' ? '#c81e1e' : '#6b7280' }}>
                          {c.result}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* الصور */}
              {!!detailVisit.attachments?.length && (
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.88rem', marginBottom: '8px' }}>📷 الصور والمرفقات ({detailVisit.attachments.length})</div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
                    {detailVisit.attachments.map((a, i) => (
                      <a key={i} href={a.data} target="_blank" style={{ borderRadius: '8px', overflow: 'hidden', aspectRatio: '1', display: 'block' }}>
                        <NextImage unoptimized width={96} height={96} src={a.data || a.url || ''} alt={a.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {/* الملاحظات العامة */}
              {detailVisit.general_notes && (
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.88rem', marginBottom: '6px' }}>ملاحظات عامة</div>
                  <div style={{ background: '#f8fafc', borderRadius: '8px', padding: '10px 12px', fontSize: '0.85rem' }}>{detailVisit.general_notes}</div>
                </div>
              )}

              {/* سجل محاولات التصحيح الكامل */}
              {detailVisit.specs === 'غير مطابق' && (
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.88rem', marginBottom: '10px' }}>
                    📜 سجل محاولات التصحيح {(corrections[detailVisit.id]?.length || 0) > 0 ? `(${corrections[detailVisit.id].length})` : ''}
                  </div>
                  {(!corrections[detailVisit.id] || corrections[detailVisit.id].length === 0) ? (
                    <div style={{ padding: '14px', textAlign: 'center', background: '#f8fafc', borderRadius: '8px', fontSize: '0.82rem', color: 'var(--text3)' }}>
                      لم يُسجَّل أي تصحيح بعد
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      {corrections[detailVisit.id].map((c) => (
                        <div key={c.id} style={{
                          border: `1px solid ${c.review_status === 'معتمد' ? '#bbf7d0' : c.review_status === 'مرفوض' ? '#fecaca' : '#fde68a'}`,
                          borderRadius: '8px', overflow: 'hidden',
                        }}>
                          <div style={{
                            display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px',
                            background: c.review_status === 'معتمد' ? '#ecfdf5' : c.review_status === 'مرفوض' ? '#fef2f2' : '#fffbeb',
                          }}>
                            <span style={{ fontWeight: 700, fontSize: '0.8rem', color: c.review_status === 'معتمد' ? '#0ea77b' : c.review_status === 'مرفوض' ? '#c81e1e' : '#92400e' }}>
                              محاولة {c.attempt_no} — {c.corrected_by_name}
                            </span>
                            <span style={{ padding: '2px 8px', borderRadius: '10px', fontSize: '0.68rem', fontWeight: 700,
                              background: c.review_status === 'معتمد' ? '#0ea77b' : c.review_status === 'مرفوض' ? '#c81e1e' : '#e6820a', color: 'white' }}>
                              {c.review_status === 'معتمد' ? '✅ معتمد' : c.review_status === 'مرفوض' ? '❌ مرفوض' : '⏳ بانتظار المراجعة'}
                            </span>
                          </div>
                          <div style={{ padding: '10px 12px', fontSize: '0.82rem' }}>
                            <div>{c.correction_notes}</div>
                            {!!c.correction_files?.length && (
                              <div style={{ display: 'flex', gap: '6px', marginTop: '8px', flexWrap: 'wrap' }}>
                                {c.correction_files.map((f, i) => (
                                  <a key={i} href={f.data} target="_blank" style={{ width: '50px', height: '50px', borderRadius: '6px', overflow: 'hidden', display: 'block' }}>
                                    <NextImage unoptimized width={96} height={96} src={f.data} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                  </a>
                                ))}
                              </div>
                            )}
                            {c.review_status === 'مرفوض' && c.rejection_reason && (
                              <div style={{ marginTop: '8px', padding: '8px 10px', background: '#fef2f2', borderRadius: '6px', fontSize: '0.78rem', color: '#c81e1e' }}>
                                <strong>سبب الرفض ({c.reviewed_by_name}):</strong> {c.rejection_reason}
                              </div>
                            )}
                            {c.review_status === 'معتمد' && c.approval_notes && (
                              <div style={{ marginTop: '8px', padding: '8px 10px', background: '#ecfdf5', borderRadius: '6px', fontSize: '0.78rem', color: '#0ea77b' }}>
                                <strong>ملاحظات الاعتماد ({c.reviewed_by_name}):</strong> {c.approval_notes}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* أزرار الإجراء — نفس منطق RBAC في الجدول */}
                  {(() => {
                    const lc = detailVisit.lifecycle || 'رصد'
                    const attempts = corrections[detailVisit.id] || []
                    const lastAttempt = attempts[attempts.length - 1]
                    const awaitingReview = lc === 'تصحيح' && lastAttempt?.review_status === 'بانتظار المراجعة'
                    const canAssign  = lc === 'رصد' && isApprover
                    const canCorrect = lc === 'إسناد' && isResponsibleFor(detailVisit)
                    const canReview  = awaitingReview && isApprover
                    if (!canAssign && !canCorrect && !canReview) return null
                    return (
                      <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
                        {canAssign && (
                          <button onClick={() => setShowAssignModal(detailVisit)}
                            style={{ flex: 1, padding: '10px', borderRadius: '8px', border: 'none', background: '#7c3aed', color: 'white', cursor: 'pointer', fontWeight: 700, fontSize: '0.85rem', fontFamily: 'inherit' }}>
                            📌 إسناد المسؤول
                          </button>
                        )}
                        {canCorrect && (
                          <button onClick={() => setShowCorrectModal(detailVisit)}
                            style={{ flex: 1, padding: '10px', borderRadius: '8px', border: 'none', background: '#c81e1e', color: 'white', cursor: 'pointer', fontWeight: 700, fontSize: '0.85rem', fontFamily: 'inherit' }}>
                            🔧 تسجيل تصحيح
                          </button>
                        )}
                        {canReview && (
                          <button onClick={() => setShowReviewModal(detailVisit)}
                            style={{ flex: 1, padding: '10px', borderRadius: '8px', border: 'none', background: '#1a56db', color: 'white', cursor: 'pointer', fontWeight: 700, fontSize: '0.85rem', fontFamily: 'inherit' }}>
                            🛡️ مراجعة التصحيح
                          </button>
                        )}
                      </div>
                    )
                  })()}
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button onClick={() => setDetailVisit(null)} className="btn btn-ghost">إغلاق</button>
              <button onClick={() => {
                const win = window.open('', '_blank')
                if (!win) return
                const v = detailVisit
                const corrs = corrections[v.id] || []
                win.document.write(`<!DOCTYPE html><html dir="rtl"><head>
                  <meta charset="utf-8"/><title>تفاصيل الزيارة — ${v.engineer} — ${v.date}</title>
                  <style>
                    * { box-sizing: border-box; margin: 0; padding: 0; }
                    body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 13px; color: #1a1a1a; padding: 24px; direction: rtl; }
                    h1 { font-size: 18px; font-weight: 700; margin-bottom: 4px; }
                    .sub { font-size: 12px; color: #6b7280; margin-bottom: 16px; }
                    .grid { display: grid; grid-template-columns: repeat(3,1fr); gap: 10px; margin-bottom: 14px; }
                    .card { background: #f8fafc; border-radius: 6px; padding: 8px 10px; }
                    .card .lbl { font-size: 10px; color: #9ca3af; margin-bottom: 2px; }
                    .card .val { font-weight: 600; font-size: 12px; }
                    .section { margin-bottom: 14px; }
                    .section h3 { font-size: 13px; font-weight: 700; margin-bottom: 6px; border-bottom: 2px solid #e5e7eb; padding-bottom: 4px; }
                    .checklist-row { display: grid; grid-template-columns: 24px 1fr 70px; gap: 6px; padding: 5px 8px; border-bottom: 1px solid #f1f5f9; align-items: center; font-size: 11px; }
                    .green-bg { background: #f0fdf4; }
                    .red-bg   { background: #fef2f2; }
                    .badge { display: inline-block; padding: 1px 6px; border-radius: 8px; font-size: 10px; font-weight: 700; }
                    .badge-green { background: #ecfdf5; color: #065f46; }
                    .badge-red   { background: #fef2f2; color: #b91c1c; }
                    .badge-warn  { background: #fef3c7; color: #92400e; }
                    .badge-blue  { background: #eff6ff; color: #1d4ed8; }
                    .badge-purple { background: #f5f3ff; color: #6d28d9; }
                    .correction { border: 1px solid #e5e7eb; border-radius: 6px; margin-bottom: 8px; overflow: hidden; }
                    .corr-header { padding: 6px 10px; font-weight: 700; font-size: 11px; }
                    .corr-body { padding: 8px 10px; font-size: 12px; }
                    .image-grid { display: grid; grid-template-columns: repeat(4,1fr); gap: 6px; margin-top: 8px; }
                    .image-grid img { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 4px; }
                    .footer { margin-top: 24px; padding-top: 12px; border-top: 1px solid #e5e7eb; font-size: 10px; color: #9ca3af; display: flex; justify-content: space-between; }
                    @media print { body { padding: 12px; } button { display: none; } }
                  </style>
                </head><body>
                  <h1>${v.entry_type === 'ملاحظة' ? '⚠️ ملاحظة سلامة' : '📋 زيارة تفتيشية — سلامة'}</h1>
                  <div class="sub">${v.date} — ${v.location || ''}</div>
                  <div class="grid">
                    <div class="card"><div class="lbl">المهندس</div><div class="val">${v.engineer}</div></div>
                    <div class="card"><div class="lbl">الموقع</div><div class="val">${v.location || '—'}</div></div>
                    <div class="card"><div class="lbl">التاريخ</div><div class="val">${v.date}</div></div>
                    ${v.supervisor_name ? `<div class="card"><div class="lbl">مشرف الموقع</div><div class="val">${v.supervisor_name}</div></div>` : ''}
                    <div class="card"><div class="lbl">النتيجة</div><div class="val">${v.specs === 'مطابق' ? '✅ مطابق' : '❌ غير مطابق'}</div></div>
                    ${v.severity ? `<div class="card"><div class="lbl">الخطورة</div><div class="val">${v.severity}</div></div>` : ''}
                    ${v.lifecycle ? `<div class="card"><div class="lbl">الحالة</div><div class="val">${v.lifecycle}</div></div>` : ''}
                    ${v.responsible_name ? `<div class="card"><div class="lbl">المسؤول عن التصحيح</div><div class="val">${v.responsible_name}</div></div>` : ''}
                  </div>
                  ${v.corrective ? `<div class="section"><h3>⚠️ البنود غير المطابقة / الملاحظة</h3><p style="background:#fef2f2;padding:10px;border-radius:6px;color:#b91c1c;font-size:12px">${v.corrective}</p></div>` : ''}
                  ${v.checklist?.length ? `
                    <div class="section"><h3>قائمة الفحص (${v.checklist.filter((c)=>c.result==='نعم').length} مطابق / ${v.checklist.filter((c)=>c.result==='لا').length} غير مطابق)</h3>
                    ${v.checklist.map((c)=>`
                      <div class="checklist-row ${c.result==='نعم'?'green-bg':c.result==='لا'?'red-bg':''}">
                        <span style="text-align:center;color:#9ca3af;font-weight:700">${c.no}</span>
                        <span>${c.item}</span>
                        <span class="badge ${c.result==='نعم'?'badge-green':c.result==='لا'?'badge-red':''}">${c.result==='نعم'?'✅ مطابق':c.result==='لا'?'❌ غير مطابق':'—'}</span>
                      </div>`).join('')}
                    </div>` : ''}
                  ${v.general_notes ? `<div class="section"><h3>ملاحظات عامة</h3><p style="background:#f8fafc;padding:10px;border-radius:6px;font-size:12px">${v.general_notes}</p></div>` : ''}
                  ${corrs.length > 0 ? `
                    <div class="section"><h3>📜 سجل محاولات التصحيح (${corrs.length})</h3>
                    ${corrs.map((c)=>`
                      <div class="correction">
                        <div class="corr-header" style="background:${c.review_status==='معتمد'?'#ecfdf5':c.review_status==='مرفوض'?'#fef2f2':'#fffbeb'};color:${c.review_status==='معتمد'?'#065f46':c.review_status==='مرفوض'?'#b91c1c':'#92400e'}">
                          محاولة ${c.attempt_no} — ${c.corrected_by_name} — ${c.review_status==='معتمد'?'✅ معتمد':c.review_status==='مرفوض'?'❌ مرفوض':'⏳ بانتظار المراجعة'}
                        </div>
                        <div class="corr-body">
                          <p>${c.correction_notes || ''}</p>
                          ${c.rejection_reason ? `<p style="color:#b91c1c;margin-top:4px">سبب الرفض: ${c.rejection_reason}</p>` : ''}
                          ${c.approval_notes   ? `<p style="color:#065f46;margin-top:4px">ملاحظات الاعتماد: ${c.approval_notes}</p>` : ''}
                        </div>
                      </div>`).join('')}
                    </div>` : ''}
                  ${v.attachments?.length ? `
                    <div class="section"><h3>📷 الصور والمرفقات (${v.attachments.length})</h3>
                    <div class="image-grid">${v.attachments.map(a=>`<img src="${a.data}" alt=""/>`).join('')}</div></div>` : ''}
                  <div class="footer">
                    <span>وثيق — نظام إدارة مقاولي الكهرباء</span>
                    <span>طُبع في: ${new Date().toLocaleString('ar-SA')}</span>
                  </div>
                  <script>setTimeout(()=>window.print(),300)</script>
                </body></html>`)
                win.document.close()
              }} className="btn btn-primary" style={{ background: '#1a56db', display: 'flex', alignItems: 'center', gap: 6 }}>
                🖨️ طباعة
              </button>
            </div>
          </div>
        </div>
      )}

      {showModal === 'inspection' && (
        <InspectionVisitModal projects={projects} employees={employees}
          onClose={() => setShowModal(null)} onSave={() => { setShowModal(null); loadAll() }} />
      )}
      {showModal === 'observation' && (
        <SafetyObservationModal projects={projects} employees={employees}
          onClose={() => setShowModal(null)} onSave={() => { setShowModal(null); loadAll() }} />
      )}
      {showModal === 'incident' && (
        <IncidentModal projects={projects} employees={employees} tenantId={tenant!.id}
          onClose={() => setShowModal(null)} onSave={() => { setShowModal(null); loadAll() }} />
      )}
      {showModal === 'risk' && (
        <RiskModal employees={employees} tenantId={tenant!.id}
          onClose={() => setShowModal(null)} onSave={() => { setShowModal(null); loadAll() }} />
      )}
      {showModal === 'swp' && (
        <SWPModal tenantId={tenant!.id}
          onClose={() => setShowModal(null)} onSave={() => { setShowModal(null); loadAll() }} />
      )}
      {showModal === 'training' && (
        <TrainingModal employees={employees} tenantId={tenant!.id}
          onClose={() => setShowModal(null)} onSave={() => { setShowModal(null); loadAll() }} />
      )}

      {/* مودال تفاصيل SWP */}
      {detailSWP && (
        <div className="modal-overlay" onMouseDown={e => e.target === e.currentTarget && setDetailSWP(null)}>
          <div className="modal-box" style={{ maxWidth: '600px', maxHeight: '90vh' }} onMouseDown={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3 style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <BookOpen style={{ width: '18px', height: '18px', color: '#1a56db' }} />
                {detailSWP.title}
              </h3>
              <button onClick={() => setDetailSWP(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X style={{ width: '18px', height: '18px' }} /></button>
            </div>
            <div className="modal-body" style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
                {[
                  { label: 'رقم الإجراء', value: detailSWP.proc_no },
                  { label: 'نوع العمل',   value: detailSWP.work_type },
                  { label: 'الإصدار',     value: detailSWP.version },
                ].map((item, i) => (
                  <div key={i} style={{ background: '#f8fafc', borderRadius: '8px', padding: '10px 12px' }}>
                    <div style={{ fontSize: '0.68rem', color: 'var(--text3)', marginBottom: '3px' }}>{item.label}</div>
                    <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>{item.value}</div>
                  </div>
                ))}
              </div>
              {detailSWP.description && <div style={{ fontSize: '0.85rem', color: 'var(--text3)' }}>{detailSWP.description}</div>}
              {detailSWP.ppe_required?.length > 0 && (
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: '8px' }}>🦺 معدات الوقاية الشخصية المطلوبة</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {detailSWP.ppe_required.map((p: string) => <span key={p} style={{ padding: '3px 10px', borderRadius: '16px', background: '#ecfdf5', color: '#0ea77b', fontSize: '0.78rem', fontWeight: 600 }}>✓ {p}</span>)}
                  </div>
                </div>
              )}
              {detailSWP.steps?.length > 0 && (
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: '10px' }}>📋 خطوات الإجراء</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {detailSWP.steps.map(s => (
                      <div key={s.step} style={{ display: 'flex', gap: '10px', padding: '8px 12px', background: '#f8fafc', borderRadius: '8px', alignItems: 'flex-start' }}>
                        <span style={{ width: '24px', height: '24px', borderRadius: '50%', background: '#1a56db', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.72rem', fontWeight: 700, flexShrink: 0 }}>{s.step}</span>
                        <span style={{ fontSize: '0.85rem', lineHeight: 1.5 }}>{s.text}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {detailSWP.hazards && <div><div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: '6px' }}>⚠️ المخاطر المحتملة</div><div style={{ background: '#fef2f2', borderRadius: '8px', padding: '10px 12px', fontSize: '0.85rem', color: '#c81e1e' }}>{detailSWP.hazards}</div></div>}
              {detailSWP.precautions && <div><div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: '6px' }}>🛡️ الاحتياطات</div><div style={{ background: '#eff6ff', borderRadius: '8px', padding: '10px 12px', fontSize: '0.85rem' }}>{detailSWP.precautions}</div></div>}
              {detailSWP.approved_by && <div style={{ fontSize: '0.78rem', color: 'var(--text3)' }}>اعتمد بواسطة: {detailSWP.approved_by}</div>}
            </div>
            <div className="modal-footer"><button onClick={() => setDetailSWP(null)} className="btn btn-ghost">إغلاق</button></div>
          </div>
        </div>
      )}

      {/* مودال تفاصيل المخاطرة */}
      {detailRisk && (
        <div className="modal-overlay" onMouseDown={e => e.target === e.currentTarget && setDetailRisk(null)}>
          <div className="modal-box" style={{ maxWidth: '520px' }} onMouseDown={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3 style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Zap style={{ width: '18px', height: '18px', color: '#e6820a' }} />
                {detailRisk.title}
              </h3>
              <button onClick={() => setDetailRisk(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X style={{ width: '18px', height: '18px' }} /></button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {(() => { const rl = RISK_LEVEL(detailRisk.risk_score); return (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
                  <div style={{ textAlign: 'center', padding: '12px', background: '#fffbeb', borderRadius: '8px' }}>
                    <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#e6820a' }}>{detailRisk.likelihood}</div>
                    <div style={{ fontSize: '0.68rem', color: 'var(--text3)' }}>الاحتمالية</div>
                  </div>
                  <div style={{ textAlign: 'center', padding: '12px', background: '#fffbeb', borderRadius: '8px' }}>
                    <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#e6820a' }}>{detailRisk.severity}</div>
                    <div style={{ fontSize: '0.68rem', color: 'var(--text3)' }}>الخطورة</div>
                  </div>
                  <div style={{ textAlign: 'center', padding: '12px', background: rl.bg, borderRadius: '8px' }}>
                    <div style={{ fontSize: '1.4rem', fontWeight: 800, color: rl.color }}>{detailRisk.risk_score}</div>
                    <div style={{ fontSize: '0.68rem', color: rl.color, fontWeight: 700 }}>{rl.label}</div>
                  </div>
                </div>
              )})()}
              {detailRisk.risk_category && <div style={{ padding: '6px 12px', background: '#f5f3ff', borderRadius: '6px', fontSize: '0.82rem', color: '#7c3aed', fontWeight: 600 }}>الفئة: {detailRisk.risk_category}</div>}
              {detailRisk.description && <div><div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: '5px' }}>الوصف</div><div style={{ fontSize: '0.85rem', color: 'var(--text3)' }}>{detailRisk.description}</div></div>}
              {detailRisk.control_measures && <div><div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: '5px' }}>🛡️ إجراءات السيطرة</div><div style={{ background: '#ecfdf5', borderRadius: '8px', padding: '10px 12px', fontSize: '0.85rem' }}>{detailRisk.control_measures}</div></div>}
              {detailRisk.responsible_name && <div style={{ fontSize: '0.78rem', color: 'var(--text3)' }}>المسؤول: {detailRisk.responsible_name}</div>}
              {detailRisk.review_date && <div style={{ fontSize: '0.78rem', color: 'var(--text3)' }}>تاريخ المراجعة: {fmt(detailRisk.review_date)}</div>}
            </div>
            <div className="modal-footer"><button onClick={() => setDetailRisk(null)} className="btn btn-ghost">إغلاق</button></div>
          </div>
        </div>
      )}

      {/* مودال تفاصيل الحادث */}
      {detailIncident && (
        <div className="modal-overlay" onMouseDown={e => e.target === e.currentTarget && setDetailIncident(null)}>
          <div className="modal-box" style={{ maxWidth: '600px', maxHeight: '90vh' }} onMouseDown={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3 style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <AlertTriangle style={{ width: '18px', height: '18px', color: '#c81e1e' }} />
                {detailIncident.title}
              </h3>
              <button onClick={() => setDetailIncident(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X style={{ width: '18px', height: '18px' }} /></button>
            </div>
            <div className="modal-body" style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ padding: '4px 12px', borderRadius: '20px', fontWeight: 700, fontSize: '0.78rem', fontFamily: 'monospace', background: '#f3f4f6', color: '#374151' }}>{detailIncident.incident_no}</span>
                <span style={{ padding: '4px 12px', borderRadius: '20px', fontWeight: 700, fontSize: '0.78rem', background: '#fef2f2', color: '#c81e1e' }}>{detailIncident.incident_type}</span>
                {(() => { const s = SEVERITY_STYLE[detailIncident.severity] || SEVERITY_STYLE['متوسط']; return <span style={{ padding: '4px 12px', borderRadius: '20px', fontWeight: 700, fontSize: '0.78rem', background: s.bg, color: s.color }}>{detailIncident.severity}</span> })()}
                <span style={{ padding: '4px 12px', borderRadius: '20px', fontWeight: 700, fontSize: '0.78rem',
                  background: detailIncident.status === 'مغلق' ? '#ecfdf5' : detailIncident.status === 'تحت التحقيق' ? '#eff6ff' : '#fffbeb',
                  color:      detailIncident.status === 'مغلق' ? '#0ea77b' : detailIncident.status === 'تحت التحقيق' ? '#1a56db' : '#e6820a' }}>{detailIncident.status}</span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
                {[
                  { label: 'التاريخ', value: fmt(detailIncident.incident_date) },
                  { label: 'الوقت',   value: detailIncident.incident_time || '—' },
                  { label: 'الموقع',  value: detailIncident.location || '—' },
                ].map((item, i) => (
                  <div key={i} style={{ background: '#f8fafc', borderRadius: '8px', padding: '10px 12px' }}>
                    <div style={{ fontSize: '0.68rem', color: 'var(--text3)', marginBottom: '3px' }}>{item.label}</div>
                    <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>{item.value}</div>
                  </div>
                ))}
              </div>

              {detailIncident.description && (
                <div><div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: '6px' }}>وصف الحادث</div>
                  <div style={{ background: '#f8fafc', borderRadius: '8px', padding: '10px 12px', fontSize: '0.85rem' }}>{detailIncident.description}</div></div>
              )}

              {/* بيانات المصاب */}
              {detailIncident.injured_name && (
                <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '10px', padding: '12px 14px' }}>
                  <div style={{ fontWeight: 700, fontSize: '0.82rem', color: '#c81e1e', marginBottom: '10px' }}>🚑 بيانات المصاب</div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', fontSize: '0.82rem' }}>
                    <div><span style={{ color: 'var(--text3)' }}>الاسم: </span><strong>{detailIncident.injured_name}</strong></div>
                    <div><span style={{ color: 'var(--text3)' }}>نوع الإصابة: </span><strong>{detailIncident.injury_type || '—'}</strong></div>
                    <div><span style={{ color: 'var(--text3)' }}>الجزء المصاب: </span><strong>{detailIncident.injury_part || '—'}</strong></div>
                    <div><span style={{ color: 'var(--text3)' }}>أيام الغياب: </span><strong>{detailIncident.lost_time_days || 0}</strong></div>
                  </div>
                </div>
              )}

              {detailIncident.immediate_action && (
                <div><div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: '6px' }}>⚡ الإجراء الفوري</div>
                  <div style={{ background: '#fffbeb', borderRadius: '8px', padding: '10px 12px', fontSize: '0.85rem' }}>{detailIncident.immediate_action}</div></div>
              )}

              {detailIncident.root_cause && (
                <div><div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: '6px' }}>🔍 السبب الجذري</div>
                  <div style={{ background: '#f8fafc', borderRadius: '8px', padding: '10px 12px', fontSize: '0.85rem' }}>{detailIncident.root_cause}</div></div>
              )}

              {detailIncident.corrective_action && (
                <div><div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: '6px' }}>✅ الإجراء التصحيحي</div>
                  <div style={{ background: '#ecfdf5', borderRadius: '8px', padding: '10px 12px', fontSize: '0.85rem' }}>{detailIncident.corrective_action}</div></div>
              )}

              {detailIncident.reported_by && <div style={{ fontSize: '0.78rem', color: 'var(--text3)' }}>بلّغ عنه: {detailIncident.reported_by}</div>}
            </div>
            <div className="modal-footer"><button onClick={() => setDetailIncident(null)} className="btn btn-ghost">إغلاق</button></div>
          </div>
        </div>
      )}

      {/* مودال تفاصيل التدريب */}
      {detailTraining && (
        <div className="modal-overlay" onMouseDown={e => e.target === e.currentTarget && setDetailTraining(null)}>
          <div className="modal-box" style={{ maxWidth: '560px', maxHeight: '90vh' }} onMouseDown={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3 style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Award style={{ width: '18px', height: '18px', color: '#7c3aed' }} />
                {detailTraining.title}
              </h3>
              <button onClick={() => setDetailTraining(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X style={{ width: '18px', height: '18px' }} /></button>
            </div>
            <div className="modal-body" style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
                {[
                  { label: 'التاريخ', value: fmt(detailTraining.training_date) },
                  { label: 'المدرب',  value: detailTraining.trainer || '—' },
                  { label: 'المدة',   value: detailTraining.duration_hours ? `${detailTraining.duration_hours} ساعة` : '—' },
                ].map((item, i) => (
                  <div key={i} style={{ background: '#f8fafc', borderRadius: '8px', padding: '10px 12px' }}>
                    <div style={{ fontSize: '0.68rem', color: 'var(--text3)', marginBottom: '3px' }}>{item.label}</div>
                    <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>{item.value}</div>
                  </div>
                ))}
              </div>
              {detailTraining.location && <div style={{ fontSize: '0.82rem', color: 'var(--text3)' }}>📍 {detailTraining.location}</div>}
              {detailTraining.content && (
                <div><div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: '6px' }}>محتوى التدريب</div>
                  <div style={{ background: '#f8fafc', borderRadius: '8px', padding: '10px 12px', fontSize: '0.85rem' }}>{detailTraining.content}</div></div>
              )}
              {detailTraining.attendees?.length > 0 && (
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: '8px' }}>👥 المشاركون ({detailTraining.attendees.length})</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    {detailTraining.attendees.map((a, i) => (
                      <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', background: '#f8fafc', borderRadius: '6px', fontSize: '0.82rem' }}>
                        <span>{a.name}</span>
                        <span style={{ color: a.attended ? '#0ea77b' : '#c81e1e', fontWeight: 700 }}>{a.attended ? '✓ حضر' : '✗ غاب'}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="modal-footer"><button onClick={() => setDetailTraining(null)} className="btn btn-ghost">إغلاق</button></div>
          </div>
        </div>
      )}

      {/* مودال إضافة شهادة */}
      {showModal === 'cert' && (
        <CertModal employees={employees} tenantId={tenant!.id}
          onClose={() => setShowModal(null)} onSave={() => { setShowModal(null); loadAll() }} />
      )}

      {/* مودال إسناد المسؤول — لمهندس السلامة ونائبه فقط */}
      {showAssignModal && (
        <AssignmentModal visit={showAssignModal} employees={employees}
          onClose={() => setShowAssignModal(null)}
          onSubmit={(responsibleId, responsibleName) => submitAssignment(showAssignModal, responsibleId, responsibleName)} />
      )}

      {/* مودال تسجيل محاولة تصحيح — للمسؤول المُسنَد فقط */}
      {showCorrectModal && (
        <CorrectionModal visit={showCorrectModal}
          attemptNo={(corrections[showCorrectModal.id]?.length || 0) + 1}
          onClose={() => setShowCorrectModal(null)}
          onSubmit={(notes, files) => submitCorrection(showCorrectModal, notes, files)} />
      )}

      {/* مودال المراجعة (اعتماد/رفض) — لمهندس السلامة ونائبه فقط */}
      {showReviewModal && (
        <ReviewModal visit={showReviewModal}
          lastAttempt={(corrections[showReviewModal.id] || [])[(corrections[showReviewModal.id] || []).length - 1]}
          onClose={() => setShowReviewModal(null)}
          onDecide={(decision, text) => reviewCorrection(showReviewModal, decision, text)} />
      )}

      <style jsx global>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  )
}

// ════════════════════════════════════════
// مكوّن: إدارة مهندسي الاعتماد (سلامة) — يضيفها مدير المشروع
// ════════════════════════════════════════
function ApproversPanel({ tenant, employees, approvers, onChanged }: {
  tenant: Pick<Tenant, 'id'>; employees: Employee[]
  approvers: { employee_id: number; employee_name: string }[]
  onChanged: () => void
}) {
  const [selected, setSelected] = useState('')
  const [saving, setSaving] = useState(false)

  async function addApprover() {
    if (!selected || !tenant) return
    const emp = employees.find(e => e.id === Number(selected))
    if (!emp) return
    setSaving(true)
    const { error } = await supabase.from('qhse_approvers').insert({
      tenant_id: tenant.id, employee_id: emp.id, employee_name: emp.name,
      module: 'سلامة', is_active: true,
    })
    if (error) toast.error('خطأ: ' + error.message)
    else toast.success(`✅ تم تعيين ${emp.name} كمعتمد`)
    setSelected('')
    setSaving(false)
    onChanged()
  }

  async function removeApprover(employeeId: number) {
    if (!tenant) return
    await supabase.from('qhse_approvers').delete().eq('tenant_id', tenant.id).eq('employee_id', employeeId).eq('module', 'سلامة')
    toast.success('تم إلغاء صلاحية الاعتماد')
    onChanged()
  }

  const availableEmployees = employees.filter(e => !approvers.some(a => a.employee_id === e.id))

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxWidth: '560px' }}>
      <div style={{ padding: '12px 16px', background: '#eff6ff', borderRadius: '10px', border: '1px solid #bfdbfe', fontSize: '0.82rem', color: '#1a56db' }}>
        🛡️ المعتمدون هنا (مهندس السلامة ونائبه) هم وحدهم المخوّلون باعتماد أو رفض محاولات تصحيح ملاحظات السلامة. هذه صلاحية مستقلة تُمنح يدوياً ولا ترتبط بالمسمى الوظيفي.
      </div>

      <div style={{ display: 'flex', gap: '8px' }}>
        <select value={selected} onChange={e => setSelected(e.target.value)} className="select" style={{ flex: 1 }}>
          <option value="">— اختر موظفاً لتعيينه معتمداً —</option>
          {availableEmployees.map(e => <option key={e.id} value={e.id}>{e.name}{e.job_title ? ` — ${e.job_title}` : ''}</option>)}
        </select>
        <button onClick={addApprover} disabled={!selected || saving} className="btn btn-primary" style={{ background: '#1a56db' }}>
          <Plus style={{ width: '15px', height: '15px' }} /> تعيين
        </button>
      </div>

      <div className="card" style={{ overflow: 'hidden' }}>
        {approvers.length === 0 ? (
          <div style={{ padding: '40px', textAlign: 'center', color: '#9ca3af' }}>
            <Shield style={{ width: '36px', height: '36px', color: 'var(--border)', margin: '0 auto 10px' }} />
            <p style={{ fontSize: '0.85rem' }}>لا يوجد معتمدون بعد — لن تستطيع أي ملاحظة الانتقال لمرحلة الاعتماد</p>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {approvers.map(a => (
              <div key={a.employee_id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', borderBottom: '1px solid var(--bg2)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{ width: '32px', height: '32px', borderRadius: '50%', background: '#eff6ff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '14px' }}>🛡️</div>
                  <span style={{ fontWeight: 600, fontSize: '0.88rem' }}>{a.employee_name}</span>
                </div>
                <button onClick={() => removeApprover(a.employee_id)}
                  style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid #fecaca', background: '#fef2f2', cursor: 'pointer', fontSize: '0.72rem', fontWeight: 600, color: '#c81e1e', fontFamily: 'inherit' }}>
                  إلغاء الصلاحية
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// ════════════════════════════════════════
// مودال: إسناد المسؤول عن التصحيح (RBAC: مهندس السلامة/نائبه فقط)
// ════════════════════════════════════════
function AssignmentModal({ visit, employees, onClose, onSubmit }: {
  visit: Visit; employees: Employee[]
  onClose: () => void
  onSubmit: (responsibleId: number, responsibleName: string) => void
}) {
  const [selectedId, setSelectedId] = useState('')
  const [saving, setSaving] = useState(false)

  function submit() {
    if (!selectedId) { toast.error('اختر الموظف المسؤول عن التصحيح'); return }
    const emp = employees.find(e => e.id === Number(selectedId))
    if (!emp) return
    setSaving(true)
    onSubmit(emp.id, emp.name)
  }

  return (
    <div className="modal-overlay" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" style={{ maxWidth: '480px' }} onMouseDown={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>📌 إسناد المسؤول عن التصحيح</h3>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X style={{ width: '18px', height: '18px' }} /></button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '8px', padding: '12px 14px', fontSize: '0.82rem', color: '#c81e1e', whiteSpace: 'pre-line' }}>
            ⚠️ {visit.corrective}
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, marginBottom: '6px' }}>اختر الموظف المسؤول عن تنفيذ التصحيح *</label>
            <select value={selectedId} onChange={e => setSelectedId(e.target.value)} className="select" autoFocus>
              <option value="">— اختر الموظف —</option>
              {employees.map(emp => <option key={emp.id} value={emp.id}>{emp.name}{emp.job_title ? ` — ${emp.job_title}` : ''}</option>)}
            </select>
          </div>
          <div style={{ padding: '8px 12px', background: '#f5f3ff', borderRadius: '8px', fontSize: '0.76rem', color: '#7c3aed' }}>
            بعد الإسناد، يصبح هذا الموظف وحده المخوّل بتسجيل التصحيح لهذه المخالفة
          </div>
        </div>
        <div className="modal-footer">
          <button onClick={onClose} className="btn btn-ghost">إلغاء</button>
          <button onClick={submit} disabled={saving} className="btn btn-primary" style={{ background: '#7c3aed' }}>
            {saving ? '...' : '📌 تأكيد الإسناد'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ════════════════════════════════════════
// مودال: تسجيل محاولة تصحيح (RBAC: المسؤول المُسنَد فقط)
// ════════════════════════════════════════
function CorrectionModal({ visit, attemptNo, onClose, onSubmit }: {
  visit: Visit; attemptNo: number
  onClose: () => void
  onSubmit: (notes: string, files: { name: string; data: string }[]) => void
}) {
  const [notes, setNotes] = useState('')
  const [photos, setPhotos] = useState<{ name: string; data: string }[]>([])
  const [saving, setSaving] = useState(false)

  function handlePhotos(e: React.ChangeEvent<HTMLInputElement>) {
    Array.from(e.target.files || []).forEach(file => {
      if (!file.type.startsWith('image/')) return
      const reader = new FileReader()
      reader.onload = ev => setPhotos(p => [...p, { name: file.name, data: ev.target?.result as string }])
      reader.readAsDataURL(file)
    })
  }

  function submit() {
    if (!notes.trim()) { toast.error('تفاصيل التصحيح مطلوبة'); return }
    setSaving(true)
    onSubmit(notes.trim(), photos)
  }

  return (
    <div className="modal-overlay" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" style={{ maxWidth: '520px' }} onMouseDown={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>🔧 تسجيل تصحيح — محاولة {attemptNo}</h3>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X style={{ width: '18px', height: '18px' }} /></button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '8px', padding: '12px 14px', fontSize: '0.82rem', color: '#c81e1e', whiteSpace: 'pre-line' }}>
            ⚠️ {visit.corrective}
          </div>
          {attemptNo > 1 && (
            <div style={{ padding: '8px 12px', background: '#fffbeb', borderRadius: '8px', fontSize: '0.78rem', color: '#92400e' }}>
              هذه محاولتك رقم {attemptNo} — تم رفض المحاولة السابقة، يُرجى معالجة سبب الرفض الموضح في سجل المحاولات
            </div>
          )}
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, marginBottom: '6px' }}>تفاصيل التصحيح المُنفَّذ *</label>
            <textarea value={notes} onChange={e => setNotes(e.target.value)} className="input" style={{ minHeight: '90px', resize: 'none' }}
              placeholder="صف الإجراء التصحيحي الذي تم تنفيذه..." autoFocus />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, marginBottom: '6px' }}>📷 صور إثبات التصحيح</label>
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '12px', borderRadius: '8px', border: '2px dashed var(--border)', cursor: 'pointer', fontSize: '0.82rem', color: 'var(--text3)' }}>
              📎 اضغط لإضافة صور
              <input type="file" accept="image/*" multiple onChange={handlePhotos} style={{ display: 'none' }} />
            </label>
            {photos.length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px', marginTop: '8px' }}>
                {photos.map((p, i) => (
                  <div key={i} style={{ position: 'relative', borderRadius: '8px', overflow: 'hidden', aspectRatio: '1' }}>
                    <NextImage unoptimized width={96} height={96} src={p.data} alt={p.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    <button type="button" onClick={() => setPhotos(ph => ph.filter((_, idx) => idx !== i))}
                      style={{ position: 'absolute', top: '3px', left: '3px', width: '18px', height: '18px', borderRadius: '50%', background: '#c81e1e', color: 'white', border: 'none', cursor: 'pointer', fontSize: '11px' }}>×</button>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div style={{ padding: '8px 12px', background: '#eff6ff', borderRadius: '8px', fontSize: '0.76rem', color: '#1a56db' }}>
            سيُرسَل هذا التصحيح لمهندس السلامة لاعتماده أو رفضه
          </div>
        </div>
        <div className="modal-footer">
          <button onClick={onClose} className="btn btn-ghost">إلغاء</button>
          <button onClick={submit} disabled={saving} className="btn btn-primary" style={{ background: '#c81e1e' }}>
            {saving ? '...' : '✅ إرسال للمراجعة'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ════════════════════════════════════════
// مودال: مراجعة التصحيح — اعتماد أو رفض (RBAC: مهندس السلامة ونائبه فقط)
// ════════════════════════════════════════
function ReviewModal({ visit, lastAttempt, onClose, onDecide }: {
  visit: Visit; lastAttempt: VisitCorrection | undefined
  onClose: () => void
  onDecide: (decision: 'معتمد' | 'مرفوض', text: string) => void
}) {
  const [mode, setMode] = useState<'review' | 'reject'>('review')
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)

  function approve() {
    setSaving(true)
    onDecide('معتمد', text)
  }
  function reject() {
    if (!text.trim()) { toast.error('سبب الرفض مطلوب'); return }
    setSaving(true)
    onDecide('مرفوض', text.trim())
  }

  return (
    <div className="modal-overlay" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" style={{ maxWidth: '540px' }} onMouseDown={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>🛡️ مراجعة التصحيح</h3>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X style={{ width: '18px', height: '18px' }} /></button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ background: '#f8fafc', borderRadius: '8px', padding: '12px 14px', fontSize: '0.82rem', border: '1px solid var(--border)' }}>
            <div style={{ fontWeight: 600, marginBottom: '4px' }}>الملاحظة الأصلية:</div>
            <div style={{ color: 'var(--text3)', whiteSpace: 'pre-line' }}>{visit.corrective}</div>
          </div>

          {lastAttempt && (
            <div style={{ background: '#ecfdf5', border: '1px solid #bbf7d0', borderRadius: '8px', padding: '12px 14px' }}>
              <div style={{ fontSize: '0.72rem', color: '#0ea77b', fontWeight: 700, marginBottom: '6px' }}>
                ✅ التصحيح المُقدَّم (محاولة {lastAttempt.attempt_no}) — {lastAttempt.corrected_by_name}
              </div>
              <div style={{ fontSize: '0.85rem' }}>{lastAttempt.correction_notes}</div>
              {!!lastAttempt.correction_files?.length && (
                <div style={{ display: 'flex', gap: '6px', marginTop: '10px', flexWrap: 'wrap' }}>
                  {lastAttempt.correction_files.map((f, i) => (
                    <a key={i} href={f.data} target="_blank" style={{ width: '64px', height: '64px', borderRadius: '8px', overflow: 'hidden', display: 'block' }}>
                      <NextImage unoptimized width={96} height={96} src={f.data} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}

          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" onClick={() => setMode('review')}
              style={{ flex: 1, padding: '10px', borderRadius: '8px', border: '2px solid', cursor: 'pointer', fontWeight: 700, fontSize: '0.85rem', fontFamily: 'inherit',
                borderColor: mode === 'review' ? '#0ea77b' : 'var(--border)', background: mode === 'review' ? '#ecfdf5' : 'white', color: mode === 'review' ? '#0ea77b' : 'var(--text3)' }}>
              ✅ اعتماد
            </button>
            <button type="button" onClick={() => setMode('reject')}
              style={{ flex: 1, padding: '10px', borderRadius: '8px', border: '2px solid', cursor: 'pointer', fontWeight: 700, fontSize: '0.85rem', fontFamily: 'inherit',
                borderColor: mode === 'reject' ? '#c81e1e' : 'var(--border)', background: mode === 'reject' ? '#fef2f2' : 'white', color: mode === 'reject' ? '#c81e1e' : 'var(--text3)' }}>
              ❌ رفض وإعادة
            </button>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, marginBottom: '6px' }}>
              {mode === 'review' ? 'ملاحظات الاعتماد (اختياري)' : 'سبب الرفض *'}
            </label>
            <textarea value={text} onChange={e => setText(e.target.value)} className="input" style={{ minHeight: '80px', resize: 'none' }}
              placeholder={mode === 'review' ? 'أي ملاحظات إضافية عند الاعتماد...' : 'وضّح للمسؤول ما الذي يحتاج إعادة معالجته...'} />
          </div>
        </div>
        <div className="modal-footer">
          <button onClick={onClose} className="btn btn-ghost">إلغاء</button>
          {mode === 'review' ? (
            <button onClick={approve} disabled={saving} className="btn btn-primary" style={{ background: '#0ea77b' }}>
              {saving ? '...' : '✅ اعتماد نهائي'}
            </button>
          ) : (
            <button onClick={reject} disabled={saving} className="btn btn-primary" style={{ background: '#c81e1e' }}>
              {saving ? '...' : '🔁 رفض وإرجاع للمسؤول'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
