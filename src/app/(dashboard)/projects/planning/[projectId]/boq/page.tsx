'use client'
import { Suspense, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { ClipboardList, Upload, FileText, CheckCircle2, Eye } from 'lucide-react'
import toast from 'react-hot-toast'
import { useStore } from '@/hooks/useStore'
import { ensureDefaultSecContract, fetchFrameworkBoqItems } from '@/lib/sec-workflow-service'
import { DEFAULT_SEC_CONTRACT } from '@/lib/sec-workflow'
import { updateProjectPlanning, uploadPlanningFile } from '@/lib/project-planning-service'
import { formatSupabaseError } from '@/lib/pmc-service'
import ProjectEstimateEditor from '@/components/projects/ProjectEstimateEditor'
import EditEstimateDropdown from '@/components/projects/EditEstimateDropdown'
import { useProjectPlanning } from '../ProjectPlanningContext'
import { supabase } from '@/lib/supabase'

type FrameworkBoqRow = {
  id: number
  item_code: string
  description_ar?: string
  unit: string
  unit_price: number
}

export default function PlanningBoqPage() {
  return (
    <Suspense fallback={
      <div className="card" style={{ padding: '24px', textAlign: 'center', color: 'var(--text3)' }}>
        جاري تحميل المقايسة...
      </div>
    }>
      <PlanningBoqPageInner />
    </Suspense>
  )
}

function PlanningBoqPageInner() {
  const searchParams = useSearchParams()
  const viewOnly = searchParams.get('view') === '1'
  const focusSection = searchParams.get('section') === 'materials'
    ? 'materials' as const
    : searchParams.get('section') === 'works'
      ? 'works' as const
      : null

  const { tenant } = useStore()
  const { tenantId, projectId, project, planning, reload, readOnly, hasEstimate = false } = useProjectPlanning()
  const contractId = project.customer_contract_id
  const editorReadOnly = !!readOnly || viewOnly
  const [frameworkItems, setFrameworkItems] = useState<FrameworkBoqRow[]>([])
  const [loadingFw, setLoadingFw] = useState(true)
  const [uploadingApproval, setUploadingApproval] = useState(false)

  const isRevision = !!planning?.cost_plan_notes?.includes('[تعديل مقايسة]')

  const revisionSnapshot = (planning?.boq_revision_snapshot || []) as import('@/lib/project-planning-service').BoqRevisionSnapshotLine[]

  useEffect(() => {
    if (!tenant) return
    let current = true
    const timer = window.setTimeout(() => {
      setLoadingFw(true)
      const contract = contractId ? Promise.resolve(contractId) : ensureDefaultSecContract(tenant.id, DEFAULT_SEC_CONTRACT)
      void contract.then(id => fetchFrameworkBoqItems(tenant.id, id))
        .then(({ data: items }) => {
          if (!current) return
          setFrameworkItems((items || []).map(i => ({
            id: i.id,
            item_code: i.item_code,
            description_ar: i.description_ar || i.description_en,
            unit: i.unit,
            unit_price: Number(i.unit_price),
          })))
        })
        .catch(() => { if (current) setFrameworkItems([]) })
        .finally(() => { if (current) setLoadingFw(false) })
    }, 0)
    return () => {
      current = false
      window.clearTimeout(timer)
    }
  }, [tenant, contractId])

  async function handleApprovalUpload(file: File) {
    if (!tenantId || readOnly) return
    setUploadingApproval(true)
    try {
      const { path, name } = await uploadPlanningFile(tenantId, projectId, file, 'boq_revision_approval')
      await updateProjectPlanning(tenantId, projectId, {
        boq_revision_approval_file_path: path,
        boq_revision_approval_file_name: name,
      })
      toast.success('تم رفع نموذج الموافقة ✅')
      await reload()
    } catch (e: unknown) {
      toast.error(formatSupabaseError(e, 'فشل الرفع'))
    }
    setUploadingApproval(false)
  }

  async function openApprovalFile() {
    if (!planning?.boq_revision_approval_file_path) return
    const { data } = await supabase.storage
      .from('project-attachments')
      .createSignedUrl(planning.boq_revision_approval_file_path, 3600)
    if (data?.signedUrl) window.open(data.signedUrl, '_blank')
  }

  if (loadingFw) {
    return (
      <div className="card" style={{ padding: '24px', textAlign: 'center', color: 'var(--text3)' }}>
        جاري تحميل بنود العقد الإطاري...
      </div>
    )
  }

  return (
    <div className="card" style={{ padding: '20px' }}>
      <div style={{ marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h3 style={{ fontSize: '0.95rem', fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ClipboardList style={{ width: '18px', height: '18px', color: '#1a56db' }} />
            {hasEstimate ? 'مقايسة SEC' : 'إنشاء مقايسة SEC'} — {project.name}
          </h3>
          <p style={{ margin: '4px 0 0', fontSize: '0.78rem', color: 'var(--text3)' }}>
            {hasEstimate
              ? 'المواد (اختياري) في الأعلى — الأعمال (إلزامي) في الأسفل — كما في نموذج الكهرباء'
              : 'أضف بنود الأعمال (إلزامي) — المواد اختيارية — ثم «حفظ المقايسة»'}
          </p>
        </div>
        {viewOnly && !readOnly && hasEstimate && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.75rem', color: '#0ea77b', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <Eye style={{ width: '14px', height: '14px' }} /> عرض فقط
            </span>
            <EditEstimateDropdown projectId={projectId} hasEstimate={hasEstimate} asButton />
          </div>
        )}
        {!viewOnly && !readOnly && hasEstimate && (
          <EditEstimateDropdown projectId={projectId} hasEstimate={hasEstimate} asButton />
        )}
      </div>

      {!hasEstimate && !readOnly && !viewOnly && (
        <div style={{
          padding: '12px 16px', borderRadius: '10px', marginBottom: '16px',
          background: '#ecfdf5', border: '1px solid #86efac', fontSize: '0.82rem', color: '#065f46',
        }}>
          <strong>إنشاء مقايسة جديدة</strong> — أضف بنود الأعمال (إلزامي)، والمواد اختيارية إن وُجدت، ثم احفظ.
        </div>
      )}

      {isRevision && !readOnly && (
        <div style={{ padding: '10px 14px', borderRadius: '10px', marginBottom: '16px', background: '#fffbeb', border: '1px solid #fcd34d', fontSize: '0.82rem', color: '#92400e' }}>
          <strong>تعديل مقايسة</strong> — عدّل الكميات للبنود الحالية، أو أضف مواد/أعمال جديدة يدوياً أو عبر Excel / PDF / صورة.
        </div>
      )}

      {isRevision && (
        <div className="card" style={{
          padding: '14px 16px', marginBottom: '16px',
          background: planning?.boq_revision_approval_file_path ? '#ecfdf5' : '#fef2f2',
          border: `1px solid ${planning?.boq_revision_approval_file_path ? '#86efac' : '#fecaca'}`,
        }}>
          <div style={{ fontWeight: 700, fontSize: '0.875rem', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
            {planning?.boq_revision_approval_file_path
              ? <CheckCircle2 style={{ width: '16px', height: '16px', color: '#0ea77b' }} />
              : <FileText style={{ width: '16px', height: '16px', color: '#c81e1e' }} />}
            موافقة الكهرباء على تعديل المقايسة
            {!planning?.boq_revision_approval_file_path && !readOnly && (
              <span style={{ fontSize: '0.72rem', color: '#c81e1e', fontWeight: 600 }}>— مطلوب قبل الاعتماد</span>
            )}
          </div>
          {planning?.boq_revision_approval_file_name ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <button type="button" onClick={openApprovalFile} className="btn btn-ghost" style={{ fontSize: '0.78rem', color: '#1a56db' }}>
                <FileText style={{ width: '14px', height: '14px' }} /> {planning.boq_revision_approval_file_name}
              </button>
              {!readOnly && (
                <label style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', color: '#6b7280' }}>
                  <Upload style={{ width: '14px', height: '14px' }} /> استبدال
                  <input type="file" accept=".pdf,.doc,.docx,image/*" style={{ display: 'none' }}
                    disabled={uploadingApproval}
                    onChange={e => { const f = e.target.files?.[0]; if (f) handleApprovalUpload(f) }} />
                </label>
              )}
            </div>
          ) : !readOnly ? (
            <label style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', color: '#1a56db', fontWeight: 600 }}>
              <Upload style={{ width: '16px', height: '16px' }} />
              {uploadingApproval ? 'جاري الرفع...' : 'رفع نموذج الموافقة'}
              <input type="file" accept=".pdf,.doc,.docx,image/*" style={{ display: 'none' }}
                disabled={uploadingApproval}
                onChange={e => { const f = e.target.files?.[0]; if (f) handleApprovalUpload(f) }} />
            </label>
          ) : null}
        </div>
      )}

      <ProjectEstimateEditor
        projectId={projectId}
        frameworkItems={frameworkItems}
        readOnly={editorReadOnly}
        isRevision={isRevision}
        revisionSnapshot={revisionSnapshot}
        saveLabel={isRevision ? 'حفظ تعديل المقايسة' : (hasEstimate ? 'حفظ المقايسة' : 'إنشاء وحفظ المقايسة')}
        tenantId={tenantId}
        projectName={project.name}
        clientName={project.client_name}
        planning={planning}
        focusSection={editorReadOnly ? null : focusSection}
        onSaved={() => reload()}
        onPlanningSaved={() => reload()}
      />
    </div>
  )
}
