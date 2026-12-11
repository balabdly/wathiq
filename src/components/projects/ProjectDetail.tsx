'use client'
import type { Tenant, Visit } from '@/types'
import { useState, useEffect, useCallback } from 'react'
import { useStore } from '@/hooks/useStore'
import { supabase } from '@/lib/supabase'
import { formatDate, formatCurrency, daysUntil } from '@/lib/utils'
import { fetchAssigneeOptions, fetchTeamWithMembers, formatTeamTypeLabel, TEAM_TYPE_STYLE, type AssigneeOption, type TeamMember } from '@/lib/project-teams'
import { isTaskOpen } from '@/lib/project-tasks'
import { ArrowRight, Pencil, Upload, Package, Trash2, Download, FileText, Image as ImageIcon, File, Users } from 'lucide-react'
import type { Project } from '@/types'
import toast from 'react-hot-toast'

interface Props {
  project: Project; onBack: () => void
  onEdit: (p: Project) => void; onRefresh: () => void
}

type Attachment = {
  id: number; file_name: string; file_path: string
  file_size: number; file_type: string; category: string
  created_at: string; public_url?: string
}

// مستندات كل مرحلة — اختيارية للتنظيم
const PHASE_DOCS: Record<string, { category: string; example: string; icon: string }[]> = {
  'التخطيط': [
    { category: 'مخططات المشروع',  example: 'مخطط الكهرباء، المخططات الهندسية',           icon: '📐' },
    { category: 'تصريح الحفر',     example: 'تصريح الحفر الصادر من البلدية أو الجهة المختصة', icon: '🪛' },
  ],
  'التنفيذ': [
    { category: 'تصاريح العمل',         example: 'تصاريح الدخول للموقع، تصاريح الرفع',        icon: '📋' },
    { category: 'إجراءات العمل الآمنة', example: 'JSA، MSDS، خطة السلامة',                    icon: '🦺' },
    { category: 'صور الموقع',           example: 'صور قبل البدء وأثناء التنفيذ',              icon: '📷' },
    { category: 'مستندات الاختبار',     example: 'نتائج الاختبارات والفحوصات',               icon: '🔬' },
    { category: 'طلبات الفصل',          example: 'طلبات فصل الكهرباء الصادرة للشركة',        icon: '⚡' },
  ],
  'الإغلاق': [
    { category: 'أعمال البلدية',         example: 'شهادة إتمام الأعمال البلدية',              icon: '🏛️' },
    { category: 'إخلاء طرف البلدية',    example: 'وثيقة إخلاء الطرف الصادرة من البلدية',    icon: '✅' },
    { category: 'المستخلص',             example: 'المستخلص النهائي المعتمد',                 icon: '📄' },
    { category: 'فواتير',               example: 'فواتير المشروع النهائية',                  icon: '🧾' },
  ],
}

// أنواع المشاريع بأسماء واضحة
const PROJECT_TYPE_NAMES: Record<string, string> = {
  '801':   'مشاريع الربط الكهربائي 801',
  '802':   'مشاريع التوزيع 802',
  '405':   'مشاريع كهرباء 405',
  '441':   'مشاريع المحولات 441',
  '442':   'محطات التوزيع 442',
  '805':   'مشاريع النقل 805',
  'O&M':   'صيانة وتشغيل O&M',
  'EPC':   'هندسة وتوريد وتنفيذ EPC',
  'CIVIL': 'أعمال مدنية',
  'OTHER': 'أخرى',
}

function fileIcon(type: string) {
  if (type?.startsWith('image/')) return <ImageIcon aria-hidden="true" style={{ width: '16px', height: '16px', color: '#0ea77b' }} />
  if (type?.includes('pdf'))      return <FileText style={{ width: '16px', height: '16px', color: '#c81e1e' }} />
  return <File style={{ width: '16px', height: '16px', color: '#1a56db' }} />
}

function formatSize(bytes: number) {
  if (!bytes) return '—'
  if (bytes < 1024)        return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

// ══════════════════════════════════════
// تاب المرفقات — مقسّمة حسب مراحل المشروع
// ══════════════════════════════════════
function AttachmentsTab({ project, tenant }: { project: Project; tenant: Pick<Tenant, 'id'> | null }) {
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [uploading,  setUploading]    = useState(false)
  const [activePhase,setActivePhase]  = useState<string>('التخطيط')

  const tenantId = tenant?.id
  const projectId = project.id

  const loadAttachments = useCallback(async (isCurrent: () => boolean = () => true) => {
    if (!tenantId) return
    const { data } = await supabase
      .from('project_attachments')
      .select('*')
      .eq('project_id', projectId)
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false })
    const withUrls = await Promise.all((data || []).map(async (a: Attachment) => {
      const { data: urlData } = await supabase.storage
        .from('project-attachments')
        .createSignedUrl(a.file_path, 3600)
      return { ...a, public_url: urlData?.signedUrl }
    }))
    if (isCurrent()) setAttachments(withUrls)
  }, [projectId, tenantId])

  useEffect(() => {
    let current = true
    const timer = window.setTimeout(() => { void loadAttachments(() => current) }, 0)
    return () => {
      current = false
      window.clearTimeout(timer)
    }
  }, [loadAttachments])

  async function handleUpload(files: FileList | null, category: string, timestamp: number) {
    if (!files || !tenant) return
    setUploading(true)
    for (const file of Array.from(files)) {
      const filePath = `${tenant.id}/${project.id}/${timestamp}_${file.name}`
      const { error: uploadError } = await supabase.storage
        .from('project-attachments').upload(filePath, file)
      if (uploadError) { toast.error(`خطأ في رفع ${file.name}`); continue }
      const { error: dbError } = await supabase.from('project_attachments').insert({
        tenant_id: tenant.id, project_id: project.id,
        file_name: file.name, file_path: filePath,
        file_size: file.size, file_type: file.type,
        category: `${activePhase} — ${category}`,
      })
      if (dbError) toast.error(`خطأ في حفظ ${file.name}`)
      else toast.success(`✅ تم رفع ${file.name}`)
    }
    await loadAttachments()
    setUploading(false)
  }

  async function handleDelete(a: Attachment) {
    if (!confirm(`حذف "${a.file_name}"؟`)) return
    await supabase.storage.from('project-attachments').remove([a.file_path])
    await supabase.from('project_attachments').delete().eq('id', a.id)
    setAttachments(prev => prev.filter(x => x.id !== a.id))
    toast.success('تم الحذف')
  }

  const phases = Object.keys(PHASE_DOCS)
  const PHASE_COLORS: Record<string, { bg: string; color: string; border: string }> = {
    'التخطيط': { bg: '#eff6ff', color: '#1a56db', border: '#bfdbfe' },
    'التنفيذ': { bg: '#fffbeb', color: '#e6820a', border: '#fde68a' },
    'الإغلاق': { bg: '#ecfdf5', color: '#0ea77b', border: '#bbf7d0' },
  }

  return (
    <div className="space-y-4">

      {/* تبويبات المراحل */}
      <div style={{ display: 'flex', gap: '6px', background: '#f3f4f6', padding: '5px', borderRadius: '12px', width: 'fit-content' }}>
        {phases.map(phase => {
          const phaseAttachments = attachments.filter(a => a.category.startsWith(phase))
          const pc = PHASE_COLORS[phase]
          return (
            <button key={phase} onClick={() => setActivePhase(phase)}
              style={{
                padding: '7px 16px', borderRadius: '8px', border: 'none', cursor: 'pointer',
                fontSize: '0.875rem', fontWeight: 600, transition: 'all 0.2s',
                background: activePhase === phase ? pc.color : 'transparent',
                color:      activePhase === phase ? 'white'   : 'var(--text3)',
                boxShadow:  activePhase === phase ? `0 2px 8px ${pc.color}44` : 'none',
              }}>
              {phase === 'التخطيط' ? '📋' : phase === 'التنفيذ' ? '🔄' : '🔒'} {phase}
              {phaseAttachments.length > 0 && (
                <span style={{ marginRight: '6px', background: activePhase === phase ? 'rgba(255,255,255,0.3)' : pc.bg, color: activePhase === phase ? 'white' : pc.color, borderRadius: '10px', padding: '1px 7px', fontSize: '0.7rem' }}>
                  {phaseAttachments.length}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {/* فئات المرحلة الحالية */}
      {PHASE_DOCS[activePhase]?.map(doc => {
        const pc = PHASE_COLORS[activePhase]
        const catKey = `${activePhase} — ${doc.category}`
        const catAttachments = attachments.filter(a => a.category === catKey)

        return (
          <div key={doc.category} className="card" style={{ overflow: 'hidden', border: `1px solid ${pc.border}` }}>
            {/* رأس الفئة */}
            <div style={{ padding: '12px 16px', background: pc.bg, borderBottom: `1px solid ${pc.border}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.875rem', color: pc.color, display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span>{doc.icon}</span> {doc.category}
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text3)', marginTop: '2px' }}>
                  مثال: {doc.example}
                </div>
              </div>
              {/* زر رفع */}
              <label style={{ cursor: uploading ? 'not-allowed' : 'pointer' }}>
                <input type="file" multiple style={{ display: 'none' }}
                  onChange={e => handleUpload(e.currentTarget.files, doc.category, Date.now())}
                  disabled={uploading} />
                <span style={{
                  display: 'flex', alignItems: 'center', gap: '5px',
                  padding: '6px 12px', borderRadius: '8px',
                  background: uploading ? '#9ca3af' : pc.color,
                  color: 'white', fontSize: '0.78rem', fontWeight: 600,
                }}>
                  <Upload style={{ width: '13px', height: '13px' }} />
                  {uploading ? 'جاري...' : 'رفع'}
                </span>
              </label>
            </div>

            {/* الملفات */}
            {catAttachments.length === 0 ? (
              <div style={{ padding: '16px', textAlign: 'center', color: '#9ca3af', fontSize: '0.8rem' }}>
                لا توجد ملفات — اضغط &quot;رفع&quot; لإضافة مستند
              </div>
            ) : (
              catAttachments.map(a => (
                <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 16px', borderBottom: '1px solid var(--bg2)' }}>
                  {fileIcon(a.file_type)}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '0.82rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {a.file_name}
                    </div>
                    <div style={{ fontSize: '0.7rem', color: '#9ca3af' }}>
                      {formatSize(a.file_size)} · {a.created_at?.split('T')[0]}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    {a.public_url && (
                      <a href={a.public_url} target="_blank" rel="noopener noreferrer"
                        style={{ padding: '5px 10px', borderRadius: '7px', border: `1px solid ${pc.border}`, background: pc.bg, color: pc.color, fontSize: '0.75rem', fontWeight: 600, textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '3px' }}>
                        <Download style={{ width: '12px', height: '12px' }} /> فتح
                      </a>
                    )}
                    <button onClick={() => handleDelete(a)}
                      style={{ padding: '5px 8px', borderRadius: '7px', border: '1px solid #fca5a5', background: '#fff5f5', color: '#ef4444', cursor: 'pointer', display: 'flex', alignItems: 'center' }}>
                      <Trash2 style={{ width: '12px', height: '12px' }} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )
      })}

      {/* إجمالي */}
      {attachments.length > 0 && (
        <div style={{ fontSize: '0.78rem', color: '#9ca3af', textAlign: 'center' }}>
          {attachments.length} ملف إجمالاً · {formatSize(attachments.reduce((s, a) => s + (a.file_size || 0), 0))}
        </div>
      )}
    </div>
  )
}

// ══════════════════════════════════════
// مكوّن تحديث نسبة الإنجاز — مُصلح
// ══════════════════════════════════════
function ProgressUpdater({ project, tenant, onRefresh }: { project: Project; tenant: Pick<Tenant, 'id'> | null; onRefresh: () => void }) {
  const [progress, setProgress] = useState(project.progress)
  const [saving, setSaving]     = useState(false)

  async function handleSave() {
    if (!tenant) return
    setSaving(true)
    const now = new Date().toLocaleDateString('ar-EG')
    const history = [...(project.history || []), `${now}: تحديث نسبة الإنجاز إلى ${progress}%`]

    // ✅ استخدام update مباشرة بدل upsert لتجنب مشكلة branch_id
    const { error } = await supabase
      .from('projects')
      .update({ progress, history, updated_at: new Date().toISOString() })
      .eq('id', project.id)

    if (error) {
      toast.error('خطأ في الحفظ: ' + error.message)
      setSaving(false)
      return
    }

    // تسجيل في سجل الإنجاز للتتبع
    await supabase.from('project_progress_logs').insert({
      project_id: project.id,
      tenant_id:  tenant.id,
      progress,
      note: `تحديث يدوي إلى ${progress}%`,
    }).then(() => {})

    await onRefresh()
    setSaving(false)
    toast.success(`✅ تم تحديث الإنجاز إلى ${progress}%`)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        <input type="range" min="0" max="100" step="5" value={progress}
          onChange={e => setProgress(Number(e.target.value))}
          style={{ flex: 1 }} />
        <span style={{ fontWeight: 700, color: '#1a56db', fontSize: '1.1rem', minWidth: '48px', textAlign: 'center' }}>
          {progress}%
        </span>
      </div>
      <div style={{ height: '8px', background: '#f3f4f6', borderRadius: '6px', overflow: 'hidden' }}>
        <div style={{
          height: '100%', borderRadius: '6px',
          width: `${progress}%`, transition: 'width 0.2s',
          background: progress >= 100 ? '#0ea77b' : progress >= 60 ? '#1a56db' : '#e6820a'
        }} />
      </div>
      {progress !== project.progress && (
        <button onClick={handleSave} disabled={saving}
          className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-end' }}>
          {saving
            ? <span style={{ width: '12px', height: '12px', border: '2px solid rgba(255,255,255,0.3)', borderTopColor: 'white', borderRadius: '50%', display: 'inline-block', animation: 'spin 0.8s linear infinite' }} />
            : null}
          حفظ التحديث
        </button>
      )}
    </div>
  )
}

// ══════════════════════════════════════
// ProjectDetail الرئيسي
// ══════════════════════════════════════
type DetailTab = 'info' | 'attachments' | 'visits' | 'inventory' | 'tasks' | 'team' | 'history'
type ProjectTaskRow = {
  id: number
  title: string
  status: string
  priority: string
  assignee?: string | null
  due_date?: string | null
  notes?: string | null
}
type ProjectInventoryRow = {
  name: string
  unit: string
  warehouse: string
  totalIn: number
  totalOut: number
  loans: number
  balance: number
}
type MaterialBalanceRow = {
  material: { name: string; unit: string } | null
  warehouse: { name: string } | null
  qty_received: number | string
  qty_issued: number | string
  qty_balance: number | string
}
type ProjectStockMovement = {
  id: number
  mat_name: string
  unit: string
  wh_name?: string | null
  type: string
  qty: number | string
  is_loan?: boolean
}

export default function ProjectDetail({ project, onBack, onEdit, onRefresh }: Props) {
  const { currentUser, tenant } = useStore()
  const [activeTab, setActiveTab]     = useState<DetailTab>('info')
  const [tasks,        setTasks]        = useState<ProjectTaskRow[]>([])
  const [assignees,    setAssignees]    = useState<AssigneeOption[]>([])
  const [loadingTasks, setLoadingTasks] = useState(false)
  const [showTaskForm, setShowTaskForm] = useState(false)
  const [editTask,     setEditTask]     = useState<ProjectTaskRow | null>(null)
  const [taskForm,     setTaskForm]     = useState({ title: '', assignee: '', priority: 'متوسط', due_date: '', notes: '' })
  const [inventoryData, setInventoryData] = useState<ProjectInventoryRow[]>([])
  const [loadingInv, setLoadingInv]   = useState(false)
  const [visitsData,  setVisitsData]  = useState<Visit[]>([])
  const [loadingVis,  setLoadingVis]  = useState(false)
  const [teamData,    setTeamData]    = useState<{ name: string; team_type: string; specialization?: string | null; description?: string | null; members: TeamMember[] } | null>(null)
  const [loadingTeam, setLoadingTeam] = useState(false)
  const canEdit = currentUser?.permissions?.includes('projects_edit')
  const days    = daysUntil(project.end_date)
  const isLate  = days !== null && days < 0 && project.progress < 100





  async function loadVisits() {
    if (!tenant || loadingVis) return
    setLoadingVis(true)
    const { data } = await supabase
      .from('visits')
      .select('*')
      .eq('project_id', project.id)
      .eq('tenant_id', tenant.id)
      .order('date', { ascending: false })
    setVisitsData(data || [])
    setLoadingVis(false)
  }

  async function loadInventory() {
    if (!tenant || loadingInv) return
    setLoadingInv(true)

    // أولاً: من project_materials (مستودعات نوع مشاريع)
    const { data: pmData } = await supabase
      .from('project_materials')
      .select('*, material:materials(name, unit), warehouse:warehouses(name)')
      .eq('tenant_id', tenant.id)
      .eq('project_id', project.id)
      .overrideTypes<MaterialBalanceRow[], { merge: false }>()

    if (pmData && pmData.length > 0) {
      const result = pmData.map(pm => ({
        name:     pm.material?.name  || '—',
        unit:     pm.material?.unit  || '—',
        warehouse:pm.warehouse?.name || '—',
        totalIn:  Number(pm.qty_received),
        totalOut: Number(pm.qty_issued),
        balance:  Number(pm.qty_balance),
        loans:    0,
      }))
      setInventoryData(result)
      setLoadingInv(false)
      return
    }

    // fallback: من stock_ledger بالـ project_id أو project_name
    const { data: ledger1 } = await supabase.from('stock_ledger')
      .select('*').eq('project_id', project.id)
      .order('created_at', { ascending: false })
    const { data: ledger2 } = await supabase.from('stock_ledger')
      .select('*').eq('project_name', project.name)
      .order('created_at', { ascending: false })

    // دمج وإزالة التكرار بالـ id
    const seen = new Set<number>()
    const movements = [...(ledger1 || []), ...(ledger2 || [])] as ProjectStockMovement[]
    const ledgerData = movements.filter(l => {
      if (seen.has(l.id)) return false
      seen.add(l.id); return true
    })

    const matMap: Record<string, ProjectInventoryRow> = {}
    ledgerData.forEach(l => {
      if (!matMap[l.mat_name]) matMap[l.mat_name] = { name: l.mat_name, unit: l.unit, warehouse: l.wh_name || '—', totalIn: 0, totalOut: 0, loans: 0, balance: 0 }
      if (l.type === 'استلام' || l.type === 'توريد') matMap[l.mat_name].totalIn  += Number(l.qty)
      if (l.type === 'صرف' && !l.is_loan)            matMap[l.mat_name].totalOut += Number(l.qty)
      if (l.is_loan)                                  matMap[l.mat_name].loans    += Number(l.qty)
    })
    Object.values(matMap).forEach(m => { m.balance = m.totalIn - m.totalOut })
    setInventoryData(Object.values(matMap))
    setLoadingInv(false)
  }

  const tenantId = tenant?.id
  const teamId = project.team_id
  const loadTeam = useCallback(async (isCurrent: () => boolean = () => true) => {
    if (!tenantId || !teamId) {
      setTeamData(null)
      setLoadingTeam(false)
      return
    }
    setLoadingTeam(true)
    const { team, members } = await fetchTeamWithMembers(supabase, tenantId, teamId)
    if (!isCurrent()) return
    setTeamData(team ? {
      name: team.name,
      team_type: team.team_type,
      specialization: team.specialization,
      description: team.description,
      members,
    } : null)
    setLoadingTeam(false)
  }, [tenantId, teamId])

  useEffect(() => {
    if (!tenantId) return
    let current = true
    void fetchAssigneeOptions(supabase, tenantId, teamId).then(options => {
      if (current) setAssignees(options)
    })
    const timer = window.setTimeout(() => { void loadTeam(() => current) }, 0)
    return () => {
      current = false
      window.clearTimeout(timer)
    }
  }, [tenantId, teamId, loadTeam])

  async function loadTasks() {
    if (!tenant || loadingTasks) return
    setLoadingTasks(true)
    const { data } = await supabase.from('project_tasks')
      .select('*')
      .eq('tenant_id', tenant.id)
      .eq('project_id', project.id)
      .order('created_at', { ascending: false })
    setTasks(data || [])
    fetchAssigneeOptions(supabase, tenant.id, project.team_id).then(setAssignees)
    setLoadingTasks(false)
  }

  async function saveTask() {
    if (!taskForm.title.trim()) { return }
    const payload = {
      tenant_id:  tenant!.id,
      project_id: project.id,
      title:      taskForm.title.trim(),
      assignee:   taskForm.assignee || null,
      priority:   taskForm.priority,
      due_date:   taskForm.due_date || null,
      notes:      taskForm.notes || null,
      status:     editTask?.status || 'لم تبدأ',
    }
    if (editTask) {
      await supabase.from('project_tasks').update(payload).eq('id', editTask.id)
    } else {
      await supabase.from('project_tasks').insert(payload)
    }
    setShowTaskForm(false)
    setEditTask(null)
    setTaskForm({ title: '', assignee: '', priority: 'متوسط', due_date: '', notes: '' })
    loadTasks()
  }

  async function closeTask(id: number) {
    await supabase.from('project_tasks').update({ status: 'مكتملة', completed_at: new Date().toISOString(), progress: 100 }).eq('id', id)
    loadTasks()
  }

  async function deleteTask(id: number) {
    if (!confirm('حذف هذه المهمة؟')) return
    await supabase.from('project_tasks').delete().eq('id', id)
    loadTasks()
  }

  const openTasks   = tasks.filter(t => isTaskOpen(t.status))
  const closedTasks = tasks.filter(t => !isTaskOpen(t.status))

  const TABS: { id: DetailTab; label: string }[] = [
    { id: 'info',        label: '📋 المعلومات'  },
    { id: 'team',        label: '👥 الفريق'     },
    { id: 'attachments', label: '📎 المرفقات'   },
    { id: 'visits',      label: '🔍 الزيارات'   },
    { id: 'inventory',   label: '📦 المخزون'    },
    { id: 'tasks',       label: '✅ المهام'       },
    { id: 'history',     label: '📜 السجل'       },
  ]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }} className="fade-in">
      {/* Back + header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
        <button onClick={onBack} className="btn btn-ghost btn-sm">
          <ArrowRight style={{ width: '16px', height: '16px' }} /> العودة
        </button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 style={{ fontSize: '1.1rem', fontWeight: 700, color: '#1a1a2e', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
            {project.name}
          </h1>
          <p style={{ fontSize: '0.82rem', color: '#9ca3af' }}>
            {project.code || ''} {project.type ? `· ${PROJECT_TYPE_NAMES[project.type] || project.type}` : ''}
          </p>
        </div>
        {canEdit && (
          <button onClick={() => onEdit(project)} className="btn btn-ghost btn-sm">
            <Pencil style={{ width: '14px', height: '14px' }} /> تعديل
          </button>
        )}
      </div>

      {/* Progress banner */}
      <div className={`card p-4 ${isLate ? 'border-red-200' : ''}`} style={{ padding: '16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
          <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#6b7280' }}>نسبة الإنجاز</span>
          <span style={{ fontWeight: 700, fontSize: '1.1rem', color: project.progress >= 100 ? '#0ea77b' : '#1a56db' }}>
            {project.progress}%
          </span>
        </div>
        <div style={{ height: '10px', background: '#f3f4f6', borderRadius: '6px', overflow: 'hidden' }}>
          <div style={{
            height: '100%', borderRadius: '6px',
            width: `${project.progress}%`, transition: 'width 0.4s',
            background: project.progress >= 100 ? '#0ea77b' : isLate ? '#c81e1e' : '#1a56db'
          }} />
        </div>
        {days !== null && (
          <div style={{ marginTop: '6px', fontSize: '0.75rem', color: isLate ? '#c81e1e' : '#9ca3af' }}>
            {isLate
              ? `⚠️ متأخر ${Math.abs(days)} يوم`
              : days === 0 ? '⏰ تسليم اليوم'
              : `📅 متبقي ${days} يوم`}
          </div>
        )}
      </div>



      {/* التابات */}
      <div style={{ display: 'flex', gap: '0', borderBottom: '2px solid var(--border)', overflowX: 'auto' }}>
        {TABS.map(t => (
          <button key={t.id}
            onClick={() => { setActiveTab(t.id); if (t.id === 'inventory') loadInventory(); if (t.id === 'visits') loadVisits(); if (t.id === 'tasks') loadTasks(); if (t.id === 'team' && !loadingTeam) loadTeam() }}
            style={{
              padding: '10px 18px', fontSize: '0.875rem', fontWeight: 600,
              border: 'none', background: 'none', cursor: 'pointer',
              color:         activeTab === t.id ? 'var(--primary)' : 'var(--text3)',
              borderBottom:  activeTab === t.id ? '2px solid var(--primary)' : '2px solid transparent',
              marginBottom:  '-2px', whiteSpace: 'nowrap',
            }}>
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab: المعلومات */}
      {activeTab === 'info' && (
        <div className="space-y-4">
          <div className="card" style={{ padding: '20px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
              {[
                { label: 'رقم المشروع',      value: project.code },
                { label: 'نوع المشروع',      value: PROJECT_TYPE_NAMES[project.type || ''] || project.type },
                { label: 'الجهة المنفذة',    value: project.client_name || project.client },
                { label: 'الحالة',            value: project.status },
                { label: 'المهندس المسؤول',  value: project.engineer },
                { label: 'فريق العمل',       value: project.team_id ? (teamData?.name || '—') : 'غير مسند' },
                { label: 'موقع المشروع',     value: project.location },
                { label: 'قيمة المشروع',     value: project.value ? formatCurrency(project.value) : null },
                { label: 'تاريخ البداية',    value: formatDate(project.start_date) },
                { label: 'تاريخ التسليم',    value: formatDate(project.end_date) },
              ].map(({ label, value }) => value ? (
                <div key={label}>
                  <div style={{ fontSize: '0.75rem', color: '#9ca3af', marginBottom: '3px' }}>{label}</div>
                  <div style={{ fontWeight: 600, color: '#1a1a2e' }}>{value}</div>
                </div>
              ) : null)}
            </div>
            {project.description && (
              <div style={{ marginTop: '16px', paddingTop: '16px', borderTop: '1px solid var(--border)' }}>
                <div style={{ fontSize: '0.75rem', color: '#9ca3af', marginBottom: '6px' }}>وصف المشروع</div>
                <p style={{ fontSize: '0.875rem', color: '#374151', lineHeight: 1.6 }}>{project.description}</p>
              </div>
            )}
          </div>

          {/* تحديث نسبة الإنجاز */}
          {canEdit && (
            <div className="card" style={{ padding: '18px' }}>
              <div style={{ fontWeight: 700, fontSize: '0.875rem', marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span>📊</span> تحديث نسبة الإنجاز
              </div>
              <ProgressUpdater key={`${project.id}:${project.progress}`} project={project} tenant={tenant} onRefresh={onRefresh} />
            </div>
          )}
        </div>
      )}

      {/* Tab: الفريق */}
      {activeTab === 'team' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {loadingTeam ? (
            <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}>
              <div style={{ width: '24px', height: '24px', border: '3px solid var(--border)', borderTopColor: '#1a56db', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
            </div>
          ) : !project.team_id || !teamData ? (
            <div className="card" style={{ padding: '50px', textAlign: 'center', color: '#9ca3af' }}>
              <Users style={{ width: '32px', height: '32px', margin: '0 auto 10px', opacity: 0.3 }} />
              <div style={{ fontWeight: 600, marginBottom: '6px' }}>لا يوجد فريق مسند لهذا المشروع</div>
              <div style={{ fontSize: '0.8rem' }}>يمكن إسناد فريق من صفحة إدارة الفرق أو عند تعديل المشروع</div>
            </div>
          ) : (
            <>
              <div className="card" style={{ padding: '18px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px' }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '1rem', color: '#1a1a2e' }}>{teamData.name}</div>
                    {teamData.description && (
                      <div style={{ fontSize: '0.82rem', color: 'var(--text3)', marginTop: '4px' }}>{teamData.description}</div>
                    )}
                  </div>
                  <span style={{
                    padding: '4px 12px', borderRadius: '20px', fontSize: '0.75rem', fontWeight: 700,
                    color: TEAM_TYPE_STYLE[teamData.team_type]?.color || '#4b5563',
                    background: TEAM_TYPE_STYLE[teamData.team_type]?.bg || '#f3f4f6',
                  }}>
                    {formatTeamTypeLabel(teamData)}
                  </span>
                </div>
                <div style={{ marginTop: '12px', fontSize: '0.82rem', color: 'var(--text3)' }}>
                  👤 قائد المشروع: <strong style={{ color: 'var(--text)' }}>{project.engineer || '—'}</strong>
                  {' · '}الأعضاء: <strong style={{ color: 'var(--text)' }}>{teamData.members.length}</strong>
                </div>
              </div>

              <div className="card" style={{ overflow: 'hidden' }}>
                <div style={{ padding: '12px 16px', background: 'var(--bg2)', borderBottom: '1px solid var(--border)', fontWeight: 700, fontSize: '0.875rem' }}>
                  أعضاء الفريق
                </div>
                {teamData.members.length === 0 ? (
                  <div style={{ padding: '30px', textAlign: 'center', color: 'var(--text3)', fontSize: '0.82rem' }}>لا يوجد أعضاء</div>
                ) : (
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                    <thead>
                      <tr style={{ background: '#fafafa', borderBottom: '1px solid var(--border)' }}>
                        {['الاسم', 'المسمى', 'الدور في الفريق', 'القسم'].map(h => (
                          <th key={h} style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 700, color: 'var(--text3)', fontSize: '0.72rem' }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {teamData.members.map(m => (
                        <tr key={m.id} style={{ borderBottom: '1px solid var(--bg2)' }}>
                          <td style={{ padding: '10px 14px', fontWeight: 600 }}>{m.employee?.name || '—'}</td>
                          <td style={{ padding: '10px 14px', color: 'var(--text3)', fontSize: '0.82rem' }}>{m.employee?.job_title || '—'}</td>
                          <td style={{ padding: '10px 14px' }}>
                            <span style={{ padding: '2px 9px', borderRadius: '10px', fontSize: '0.72rem', fontWeight: 600, background: '#eff6ff', color: '#1a56db' }}>
                              {m.role_in_team}
                            </span>
                          </td>
                          <td style={{ padding: '10px 14px', color: 'var(--text3)', fontSize: '0.82rem' }}>{m.employee?.department || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* Tab: المرفقات */}
      {activeTab === 'attachments' && (
        <AttachmentsTab project={project} tenant={tenant} />
      )}


      {/* Tab: الزيارات */}
      {activeTab === 'visits' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {loadingVis ? (
            <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}>
              <div style={{ width: '24px', height: '24px', border: '3px solid var(--border)', borderTopColor: '#1a56db', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
            </div>
          ) : visitsData.length === 0 ? (
            <div className="card" style={{ padding: '50px', textAlign: 'center', color: '#9ca3af' }}>
              <div style={{ fontSize: '2.5rem', marginBottom: '10px' }}>🔍</div>
              <div style={{ fontWeight: 600, marginBottom: '6px' }}>لا توجد زيارات مسجلة لهذا المشروع</div>
              <div style={{ fontSize: '0.8rem', marginBottom: 16 }}>أضف الزيارات من صفحة السلامة أو الجودة في QHSE</div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                {[
                  { label: '🛡️ صفحة السلامة', path: '/qhse/safety',  color: '#e6820a', bg: '#fffbeb' },
                  { label: '🔍 صفحة الجودة',   path: '/qhse/quality', color: '#1a56db', bg: '#eff6ff' },
                  { label: '🌿 صفحة البيئة',   path: '/qhse/environment', color: '#059669', bg: '#ecfdf5' },
                ].map(link => (
                  <a key={link.path} href={link.path}
                    style={{ padding: '7px 14px', borderRadius: 8, border: `1px solid ${link.color}30`,
                      background: link.bg, color: link.color, fontSize: '0.78rem', fontWeight: 600,
                      textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    {link.label}
                  </a>
                ))}
              </div>
            </div>
          ) : (() => {
            // إحصائيات
            const total    = visitsData.length
            const matched  = visitsData.filter(v => v.specs === 'مطابق').length
            const ncr      = visitsData.filter(v => v.specs === 'غير مطابق').length
            const open     = visitsData.filter(v => v.status === 'مفتوح').length
            const safety   = visitsData.filter(v => v.type === 'سلامة').length
            const quality  = visitsData.filter(v => v.type === 'جودة').length
            const env      = visitsData.filter(v => v.type === 'بيئة').length

            const TYPE_CFG: Record<string, { icon: string; color: string; bg: string; border: string }> = {
              'سلامة': { icon: '🛡️', color: '#e6820a', bg: '#fffbeb', border: '#fcd34d' },
              'جودة':  { icon: '🔍', color: '#1a56db', bg: '#eff6ff', border: '#bfdbfe' },
              'بيئة':  { icon: '🌿', color: '#059669', bg: '#ecfdf5', border: '#6ee7b7' },
            }
            const LC_COLOR: Record<string, string> = {
              'رصد': '#e6820a', 'إسناد': '#7c3aed', 'تصحيح': '#1a56db', 'اعتماد': '#0ea77b'
            }

            return (
              <>
                {/* KPIs */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 8 }}>
                  {[
                    { label: 'الإجمالي',   value: total,   color: '#374151', bg: '#f9fafb', border: '#e5e7eb' },
                    { label: 'مطابق',      value: matched, color: '#065f46', bg: '#f0fdf4', border: '#bbf7d0' },
                    { label: 'غير مطابق', value: ncr,     color: ncr > 0 ? '#b91c1c' : '#374151', bg: ncr > 0 ? '#fef2f2' : '#f9fafb', border: ncr > 0 ? '#fecaca' : '#e5e7eb' },
                    { label: 'مفتوحة',    value: open,    color: open > 0 ? '#b91c1c' : '#065f46', bg: open > 0 ? '#fef2f2' : '#f0fdf4', border: open > 0 ? '#fecaca' : '#bbf7d0' },
                    { label: 'سلامة',     value: safety,  color: '#92400e', bg: '#fffbeb', border: '#fde68a' },
                    { label: 'جودة',      value: quality, color: '#1d4ed8', bg: '#eff6ff', border: '#bfdbfe' },
                    { label: 'بيئة',      value: env,     color: '#065f46', bg: '#ecfdf5', border: '#6ee7b7' },
                  ].map((k, i) => (
                    <div key={i} style={{ padding: '10px 8px', borderRadius: 8, background: k.bg, border: `1px solid ${k.border}`, textAlign: 'center' }}>
                      <div style={{ fontSize: '1.25rem', fontWeight: 800, color: k.color }}>{k.value}</div>
                      <div style={{ fontSize: '0.62rem', color: '#374151', marginTop: 1, fontWeight: 600 }}>{k.label}</div>
                    </div>
                  ))}
                </div>

                {/* روابط QHSE */}
                <div style={{ display: 'flex', gap: 8, padding: '10px 14px', background: '#f8fafc', borderRadius: 10, border: '1px solid var(--border)', alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text3)', fontWeight: 600 }}>إضافة زيارة جديدة:</span>
                  {[
                    { label: '🛡️ زيارة سلامة', path: '/qhse/safety',      color: '#e6820a', bg: '#fffbeb' },
                    { label: '🔍 زيارة جودة',   path: '/qhse/quality',     color: '#1a56db', bg: '#eff6ff' },
                    { label: '🌿 زيارة بيئية',  path: '/qhse/environment', color: '#059669', bg: '#ecfdf5' },
                  ].map(link => (
                    <a key={link.path} href={link.path}
                      style={{ padding: '5px 12px', borderRadius: 8, border: `1px solid ${link.color}30`,
                        background: link.bg, color: link.color, fontSize: '0.75rem', fontWeight: 600,
                        textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      {link.label} ↗
                    </a>
                  ))}
                </div>

                {/* الجدول */}
                <div className="card" style={{ overflow: 'hidden' }}>
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                      <thead>
                        <tr style={{ background: 'var(--bg2)', borderBottom: '2px solid var(--border)' }}>
                          {['النوع', 'التاريخ', 'المهندس', 'الموقع', 'النتيجة', 'دورة الحياة', 'الحالة'].map(h => (
                            <th key={h} style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 700, color: 'var(--text3)', fontSize: '0.72rem', whiteSpace: 'nowrap' }}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {visitsData.map(v => {
                          const cfg = TYPE_CFG[v.type]
                          const lcColor = LC_COLOR[v.lifecycle || '']
                          return (
                            <tr key={v.id} style={{ borderBottom: '1px solid var(--bg2)' }}
                              onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg2)')}
                              onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                              <td style={{ padding: '10px 12px' }}>
                                {cfg ? (
                                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 9px', borderRadius: 10,
                                    fontSize: '0.72rem', fontWeight: 700, background: cfg.bg, color: cfg.color, border: `1px solid ${cfg.border}` }}>
                                    {cfg.icon} {v.type}
                                  </span>
                                ) : (
                                  <span style={{ fontSize: '0.78rem', color: 'var(--text3)' }}>{v.type}</span>
                                )}
                              </td>
                              <td style={{ padding: '10px 12px', fontSize: '0.82rem', color: 'var(--text3)', whiteSpace: 'nowrap' }}>
                                {new Date(v.date).toLocaleDateString('ar-SA')}
                              </td>
                              <td style={{ padding: '10px 12px', fontSize: '0.82rem', fontWeight: 600 }}>{v.engineer || '—'}</td>
                              <td style={{ padding: '10px 12px', fontSize: '0.78rem', color: 'var(--text3)', maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {v.location || '—'}
                              </td>
                              <td style={{ padding: '10px 12px' }}>
                                <span style={{ padding: '3px 9px', borderRadius: 10, fontSize: '0.72rem', fontWeight: 700,
                                  background: v.specs === 'مطابق' ? '#ecfdf5' : '#fef2f2',
                                  color:      v.specs === 'مطابق' ? '#065f46' : '#b91c1c' }}>
                                  {v.specs === 'مطابق' ? '✅ مطابق' : '❌ غير مطابق'}
                                </span>
                              </td>
                              <td style={{ padding: '10px 12px' }}>
                                {v.lifecycle ? (
                                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: lcColor || 'var(--text3)',
                                    background: lcColor ? lcColor + '15' : 'var(--bg2)', padding: '2px 8px', borderRadius: 8 }}>
                                    {v.lifecycle}
                                  </span>
                                ) : <span style={{ color: 'var(--text3)', fontSize: '0.75rem' }}>—</span>}
                              </td>
                              <td style={{ padding: '10px 12px' }}>
                                <span style={{ padding: '3px 9px', borderRadius: 10, fontSize: '0.72rem', fontWeight: 600,
                                  background: v.status === 'مغلق' ? '#ecfdf5' : '#fef3c7',
                                  color:      v.status === 'مغلق' ? '#065f46' : '#92400e' }}>
                                  {v.status === 'مغلق' ? '✅ مغلق' : '🔴 مفتوح'}
                                </span>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )
          })()}
        </div>
      )}

      {/* Tab: المخزون */}
      {activeTab === 'inventory' && (
        <div className="space-y-4">
          {loadingInv ? (
            <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}>
              <div style={{ width: '24px', height: '24px', border: '3px solid var(--border)', borderTopColor: 'var(--primary)', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
            </div>
          ) : inventoryData.length === 0 ? (
            <div className="card" style={{ padding: '40px', textAlign: 'center', color: '#9ca3af' }}>
              <Package style={{ width: '32px', height: '32px', margin: '0 auto 8px', opacity: 0.3 }} />
              <div>لا توجد حركات مخزون مرتبطة بهذا المشروع</div>
            </div>
          ) : (
            <div className="card" style={{ overflow: 'hidden' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                <thead>
                  <tr style={{ background: 'var(--bg2)', borderBottom: '2px solid var(--border)' }}>
                    {['المادة', 'الوحدة', 'المستودع', 'مستلم', 'مصروف', 'الرصيد المتاح'].map(h => (
                      <th key={h} style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 700, color: 'var(--text3)', fontSize: '0.75rem' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {inventoryData.map((m, i) => (
                    <tr key={i} style={{ borderBottom: '1px solid var(--bg2)' }}>
                      <td style={{ padding: '10px 14px', fontWeight: 600 }}>{m.name}</td>
                      <td style={{ padding: '10px 14px', color: 'var(--text3)' }}>{m.unit}</td>
                      <td style={{ padding: '10px 14px', color: 'var(--text3)', fontSize: '0.82rem' }}>{m.warehouse}</td>
                      <td style={{ padding: '10px 14px', color: '#0ea77b', fontWeight: 600 }}>{m.totalIn}</td>
                      <td style={{ padding: '10px 14px', color: '#c81e1e', fontWeight: 600 }}>{m.totalOut}</td>
                      <td style={{ padding: '10px 14px', fontWeight: 700, color: m.balance > 0 ? '#1a56db' : '#c81e1e' }}>{m.balance}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab: السجل */}
      {/* ══ تاب المهام ══ */}
      {activeTab === 'tasks' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

          {/* رأس + زر إضافة */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
              <span style={{ fontSize: '0.82rem', color: '#9ca3af' }}>
                {openTasks.length > 0
                  ? <span style={{ color: '#c81e1e', fontWeight: 600 }}>⚠️ {openTasks.length} مهمة مفتوحة</span>
                  : <span style={{ color: '#0ea77b', fontWeight: 600 }}>✅ لا توجد مهام مفتوحة</span>}
              </span>
            </div>
            <button onClick={() => { setShowTaskForm(true); setEditTask(null); setTaskForm({ title: '', assignee: '', priority: 'متوسط', due_date: '', notes: '' }) }}
              style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '7px 14px', borderRadius: '8px', border: '1px solid #bfdbfe', background: '#eff6ff', color: '#1a56db', cursor: 'pointer', fontSize: '0.82rem', fontWeight: 600 }}>
              + إضافة مهمة
            </button>
          </div>

          {/* فورم إضافة/تعديل مهمة */}
          {showTaskForm && (
            <div style={{ background: '#f8fafc', borderRadius: '12px', padding: '16px', border: '1px solid #bfdbfe', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ fontWeight: 700, fontSize: '0.875rem', color: '#1a56db' }}>
                {editTask ? '✏️ تعديل مهمة' : '➕ مهمة جديدة'}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div style={{ gridColumn: '1/-1' }}>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '5px' }}>عنوان المهمة *</label>
                  <input value={taskForm.title} onChange={e => setTaskForm(f => ({ ...f, title: e.target.value }))}
                    className="input" placeholder="وصف المهمة..." />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '5px' }}>المسؤول</label>
                  {assignees.length === 0 ? (
                    <input value={taskForm.assignee} onChange={e => setTaskForm(f => ({ ...f, assignee: e.target.value }))}
                      className="input" placeholder="اسم المسؤول" />
                  ) : (
                    <select value={taskForm.assignee} onChange={e => setTaskForm(f => ({ ...f, assignee: e.target.value }))} className="select">
                      <option value="">— اختر من الفريق —</option>
                      {assignees.map(m => (
                        <option key={m.id} value={m.name}>
                          {m.name}{m.role_in_team ? ` (${m.role_in_team})` : m.job_title ? ` — ${m.job_title}` : ''}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '5px' }}>الأولوية</label>
                  <select value={taskForm.priority} onChange={e => setTaskForm(f => ({ ...f, priority: e.target.value }))} className="select">
                    {['عالي', 'متوسط', 'منخفض'].map(p => <option key={p}>{p}</option>)}
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '5px' }}>تاريخ الاستحقاق</label>
                  <input type="date" value={taskForm.due_date} onChange={e => setTaskForm(f => ({ ...f, due_date: e.target.value }))} className="input" />
                </div>
                <div style={{ gridColumn: '1/-1' }}>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '5px' }}>ملاحظات</label>
                  <textarea value={taskForm.notes} onChange={e => setTaskForm(f => ({ ...f, notes: e.target.value }))}
                    className="input" style={{ minHeight: '60px', resize: 'none' }} placeholder="تفاصيل إضافية..." />
                </div>
              </div>
              <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                <button onClick={() => { setShowTaskForm(false); setEditTask(null) }}
                  className="btn btn-ghost" style={{ fontSize: '0.82rem' }}>إلغاء</button>
                <button onClick={saveTask} disabled={!taskForm.title.trim()}
                  className="btn btn-primary" style={{ fontSize: '0.82rem' }}>
                  {editTask ? 'حفظ التعديل' : 'إضافة المهمة'}
                </button>
              </div>
            </div>
          )}

          {/* قائمة المهام المفتوحة */}
          {loadingTasks ? (
            <div style={{ display: 'flex', justifyContent: 'center', padding: '30px' }}>
              <div style={{ width: '24px', height: '24px', border: '3px solid var(--border)', borderTopColor: '#1a56db', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
            </div>
          ) : tasks.length === 0 ? (
            <div style={{ padding: '40px', textAlign: 'center', color: '#9ca3af', background: '#f9fafb', borderRadius: '12px', border: '1px solid var(--border)' }}>
              لا توجد مهام لهذا المشروع
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {/* المهام المفتوحة */}
              {openTasks.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#c81e1e', padding: '4px 0' }}>مهام مفتوحة ({openTasks.length})</div>
                  {openTasks.map(t => {
                    const isOverdue = t.due_date && new Date(t.due_date) < new Date()
                    const PRIORITY_COLOR: Record<string, string> = { 'عالي': '#c81e1e', 'متوسط': '#e6820a', 'منخفض': '#6b7280', 'عالية': '#c81e1e', 'منخفضة': '#6b7280' }
                    return (
                      <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '12px 14px', borderRadius: '10px', background: 'white', border: `1px solid ${isOverdue ? '#fca5a5' : '#e5e7eb'}` }}>
                        <div style={{ flex: 1 }}>
                          <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>{t.title}</div>
                          <div style={{ display: 'flex', gap: '10px', marginTop: '4px', flexWrap: 'wrap' }}>
                            {t.assignee && <span style={{ fontSize: '0.72rem', color: '#9ca3af' }}>👤 {t.assignee}</span>}
                            {t.due_date && <span style={{ fontSize: '0.72rem', color: isOverdue ? '#c81e1e' : '#9ca3af' }}>📅 {t.due_date}</span>}
                            <span style={{ fontSize: '0.68rem', padding: '1px 7px', borderRadius: '10px', background: '#fef2f2', color: PRIORITY_COLOR[t.priority] || '#6b7280', fontWeight: 600 }}>{t.priority}</span>
                          </div>
                        </div>
                        <button onClick={() => closeTask(t.id)}
                          style={{ padding: '5px 10px', borderRadius: '7px', border: '1px solid #86efac', background: '#ecfdf5', color: '#0ea77b', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 600, whiteSpace: 'nowrap' }}>
                          ✓ إغلاق
                        </button>
                        <button onClick={() => { setEditTask(t); setTaskForm({ title: t.title, assignee: t.assignee || '', priority: t.priority || 'متوسط', due_date: t.due_date || '', notes: t.notes || '' }); setShowTaskForm(true) }}
                          style={{ padding: '5px 8px', borderRadius: '7px', border: '1px solid var(--border)', background: 'white', cursor: 'pointer', color: '#6b7280', fontSize: '0.75rem' }}>✏️</button>
                        <button onClick={() => deleteTask(t.id)}
                          style={{ padding: '5px 8px', borderRadius: '7px', border: '1px solid #fecaca', background: '#fef2f2', cursor: 'pointer', color: '#c81e1e', fontSize: '0.75rem' }}>🗑️</button>
                      </div>
                    )
                  })}
                </div>
              )}

              {/* المهام المغلقة */}
              {closedTasks.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '8px' }}>
                  <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#0ea77b', padding: '4px 0' }}>مهام مغلقة ({closedTasks.length})</div>
                  {closedTasks.map(t => (
                    <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 14px', borderRadius: '10px', background: '#f9fafb', border: '1px solid #e5e7eb', opacity: 0.7 }}>
                      <span style={{ color: '#0ea77b', fontSize: '1rem' }}>✅</span>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontWeight: 500, fontSize: '0.82rem', textDecoration: 'line-through', color: '#9ca3af' }}>{t.title}</div>
                        {t.assignee && <div style={{ fontSize: '0.72rem', color: '#9ca3af' }}>👤 {t.assignee}</div>}
                      </div>
                      <button onClick={() => deleteTask(t.id)}
                        style={{ padding: '4px 7px', borderRadius: '6px', border: '1px solid #fecaca', background: '#fef2f2', cursor: 'pointer', color: '#c81e1e', fontSize: '0.72rem' }}>🗑️</button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {activeTab === 'history' && (
        <div className="card" style={{ padding: '16px' }}>
          {(!project.history || project.history.length === 0) ? (
            <div style={{ textAlign: 'center', padding: '40px', color: '#9ca3af' }}>لا توجد سجلات</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {[...project.history].reverse().map((entry, i) => (
                <div key={i} style={{
                  padding: '10px 14px', borderRadius: '8px',
                  background: i === 0 ? '#eff6ff' : '#fafafa',
                  border: `1px solid ${i === 0 ? '#bfdbfe' : '#f3f4f6'}`,
                  fontSize: '0.82rem', color: '#374151',
                }}>
                  {entry}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
