'use client'
import { getErrorMessage } from '@/lib/utils'
import { useState } from 'react'
import { Save, Upload, Paperclip, CheckCircle2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { useProjectPlanning } from '../ProjectPlanningContext'
import { updateProjectPlanning, uploadPlanningFile, skipPlanningSection } from '@/lib/project-planning-service'
import PlanningSectionSkip from '@/components/projects/PlanningSectionSkip'

const lbl: React.CSSProperties = { display: 'block', fontSize: '0.875rem', fontWeight: 600, marginBottom: '6px' }

export default function QualityTabPage() {
  const { tenantId, projectId, planning, reload, readOnly } = useProjectPlanning()
  const [saving, setSaving] = useState(false)
  const [content, setContent] = useState(planning?.quality_plan_content || '')

  async function handleSave(file?: File) {
    setSaving(true)
    try {
      const payload: Record<string, string | null> = { quality_plan_content: content || null }
      if (file) {
        const { path, name } = await uploadPlanningFile(tenantId, projectId, file, 'quality')
        payload.quality_plan_file_path = path
        payload.quality_plan_file_name = name
      }
      await updateProjectPlanning(tenantId, projectId, payload)
      await reload()
      toast.success('تم الحفظ ✅')
    } catch (e) {
      toast.error(getErrorMessage(e))
    }
    setSaving(false)
  }

  async function handleSkip() {
    try {
      await skipPlanningSection(tenantId, projectId, 'quality')
      await reload()
      toast.success('تم تجاوز خطط الجودة')
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'فشل التجاوز')
    }
  }

  const skipped = !!planning?.quality_skipped

  return (
    <div className="card" style={{ padding: '20px' }}>
      <PlanningSectionSkip sectionLabel="خطط الجودة" skipped={skipped} readOnly={readOnly} onSkip={handleSkip} />
      <h3 style={{ fontWeight: 700, fontSize: '0.95rem', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
        <CheckCircle2 style={{ width: '17px', height: '17px', color: '#0ea77b' }} /> خطط الجودة
      </h3>
      <div style={{ opacity: skipped ? 0.55 : 1, pointerEvents: skipped ? 'none' : 'auto' }}>
      <div style={{ marginBottom: '14px' }}>
        <label style={lbl}>خطة الجودة</label>
        <textarea value={content} onChange={e => setContent(e.target.value)} className="input" rows={8} placeholder="معايير الجودة، نقاط الفحص، ITP..." />
      </div>
      <div style={{ marginBottom: '16px' }}>
        <label style={lbl}>مرفق خطة الجودة</label>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <label className="btn btn-ghost" style={{ cursor: 'pointer', margin: 0 }}>
            <Upload style={{ width: '14px', height: '14px' }} /> رفع PDF / صورة
            <input type="file" accept=".pdf,image/*" hidden onChange={e => { const f = e.target.files?.[0]; if (f) handleSave(f) }} />
          </label>
          {planning?.quality_plan_file_name && (
            <span style={{ fontSize: '0.78rem', color: '#1a56db', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <Paperclip style={{ width: '13px', height: '13px' }} /> {planning.quality_plan_file_name}
            </span>
          )}
        </div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button onClick={() => handleSave()} disabled={saving || skipped || readOnly} className="btn btn-primary" style={{ background: '#0ea77b' }}>
          <Save style={{ width: '14px', height: '14px' }} /> {saving ? 'جاري الحفظ...' : 'حفظ'}
        </button>
      </div>
      </div>
    </div>
  )
}
