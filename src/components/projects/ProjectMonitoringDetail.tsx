'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import DocumentRegister from '@/components/documents/DocumentRegister'
import { useStore } from '@/hooks/useStore'
import { supabase } from '@/lib/supabase'
import { fetchProjectPlanning, type ProjectPlanning } from '@/lib/project-planning-service'
import { fetchBoqVersions } from '@/lib/pmc-service'
import { fetchProjectTeamAssignments } from '@/lib/project-execution-service'
import { fetchTeamWithMembers } from '@/lib/project-teams'
import { lifecycleForPmoLabel } from '@/lib/project-lifecycle'
import {
  fetchProjectPhaseHistory,
  formatPhaseDuration,
  phaseHistoryLabel,
  type ProjectPhaseHistoryRow,
} from '@/lib/project-phase-history-service'
import { formatDate, formatCurrency } from '@/lib/utils'
import { attachmentsForPhase, categorizeMonitoringAttachment } from '@/lib/monitoring-attachments'
import type { ProjectClosure } from '@/lib/project-close-service'
import {
  ArrowRight, Download, FileText, Image as ImageIcon, File, ClipboardList, HardHat, Archive, Rocket, Clock,
} from 'lucide-react'
import { formatTeamTypeLabel, ASSIGNMENT_STATUS_LABEL, ASSIGNMENT_STATUS_STYLE } from '@/lib/project-teams'
import type { ProjectTeamAssignment } from '@/lib/project-teams'
import type { Project, Visit } from '@/types'

type Attachment = {
  id?: number; file_name: string; file_path: string
  file_size?: number; file_type?: string; category: string
  created_at?: string; public_url?: string
}

const PHASE_TABS = [
  { id: 'initiation', label: 'البدء', icon: Rocket },
  { id: 'planning', label: 'التخطيط', icon: ClipboardList },
  { id: 'execution', label: 'التنفيذ', icon: HardHat },
  { id: 'close', label: 'الإغلاق', icon: Archive },
  { id: 'visits', label: 'الزيارات', icon: FileText },
  { id: 'correspondence', label: 'المراسلات', icon: FileText },
] as const

type PhaseTab = typeof PHASE_TABS[number]['id']

const TAB_TO_LIFECYCLE: Record<Exclude<PhaseTab, 'visits' | 'correspondence'>, ProjectPhaseHistoryRow['lifecycle_phase']> = {
  initiation: 'initiation',
  planning: 'planning',
  execution: 'execution',
  close: 'closure',
}

function PhaseTimingBlock({ rows, lifecycle, fallbackExit }: {
  rows: ProjectPhaseHistoryRow[]
  lifecycle: ProjectPhaseHistoryRow['lifecycle_phase']
  fallbackExit?: string | null
}) {
  const matches = rows.filter(r => r.lifecycle_phase === lifecycle)
  if (!matches.length) {
    return (
      <p style={{ fontSize: '0.78rem', color: '#9ca3af', margin: '0 0 12px', padding: '8px 10px', background: '#f9fafb', borderRadius: '8px' }}>
        لا توجد بيانات توقيت مسجّلة لهذه المرحلة
      </p>
    )
  }
  return (
    <div style={{ marginBottom: '16px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
      {matches.map((row, idx) => {
        const exitAt = row.exited_at || (idx === matches.length - 1 ? fallbackExit : null)
        return (
        <div key={`${row.lifecycle_phase}-${row.entered_at}-${idx}`} style={{ padding: '10px 12px', borderRadius: '8px', border: '1px solid #e5e7eb', background: '#fafafa', fontSize: '0.78rem' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
            <span><strong>دخول:</strong> {formatDate(row.entered_at)}</span>
            <span><strong>خروج:</strong> {exitAt ? formatDate(String(exitAt).slice(0, 10)) : '— جاري —'}</span>
            <span><strong>المدة:</strong> {formatPhaseDuration(row.entered_at, exitAt)}</span>
          </div>
          {row.synthetic && (
            <div style={{ marginTop: '4px', fontSize: '0.72rem', color: '#e6820a' }}>
              تقدير من تاريخ إنشاء المشروع — سيُحدَّث عند الانتقال بين المراحل
            </div>
          )}
        </div>
        )
      })}
    </div>
  )
}

function fileIcon(type?: string) {
  if (type?.startsWith('image/')) return <ImageIcon aria-hidden="true" style={{ width: '16px', height: '16px', color: '#0ea77b' }} />
  if (type?.includes('pdf')) return <FileText style={{ width: '16px', height: '16px', color: '#c81e1e' }} />
  return <File style={{ width: '16px', height: '16px', color: '#1a56db' }} />
}

function InfoRow({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null
  return (
    <div style={{ display: 'flex', gap: '8px', fontSize: '0.82rem', padding: '6px 0', borderBottom: '1px solid #f3f4f6' }}>
      <span style={{ color: '#6b7280', minWidth: '120px', fontWeight: 600 }}>{label}</span>
      <span style={{ flex: 1 }}>{value}</span>
    </div>
  )
}

function AttachmentsList({ items }: { items: Attachment[] }) {
  if (!items.length) {
    return <p style={{ fontSize: '0.8rem', color: '#9ca3af', margin: 0 }}>لا توجد مرفقات لهذه المرحلة</p>
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      {items.map(a => (
        <div key={a.id ?? a.file_path} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 12px', borderRadius: '8px', border: '1px solid #e5e7eb', background: '#fafafa' }}>
          {fileIcon(a.file_type)}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: '0.82rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.file_name}</div>
            <div style={{ fontSize: '0.72rem', color: '#9ca3af' }}>{a.category}</div>
          </div>
          {a.public_url && (
            <a href={a.public_url} target="_blank" rel="noopener noreferrer" className="btn btn-ghost" style={{ fontSize: '0.72rem' }}>
              <Download style={{ width: '12px', height: '12px' }} /> فتح
            </a>
          )}
        </div>
      ))}
    </div>
  )
}

export default function ProjectMonitoringDetail({
  project,
  onBack,
}: {
  project: Project
  onBack: () => void
}) {
  const { tenant } = useStore()
  const [tab, setTab] = useState<PhaseTab>('initiation')
  const [loading, setLoading] = useState(true)
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [visits, setVisits] = useState<(Visit & { visit_type?: string })[]>([])
  const [planning, setPlanning] = useState<ProjectPlanning | null>(null)
  const [execution, setExecution] = useState<{
    team: Awaited<ReturnType<typeof fetchTeamWithMembers>>['team']
    engineer?: string
    logCount: number
    lastLogDate?: string
  } | null>(null)
  const [closure, setClosure] = useState<ProjectClosure | null>(null)
  const [boqSummary, setBoqSummary] = useState({ materials: 0, works: 0, lines: 0 })
  const [teamAssignments, setTeamAssignments] = useState<ProjectTeamAssignment[]>([])
  const [phaseHistory, setPhaseHistory] = useState<ProjectPhaseHistoryRow[]>([])
  const [closureFiles, setClosureFiles] = useState<Attachment[]>([])

  const tenantId = tenant?.id
  const { id: projectId, team_id: teamId, pmo_phase: pmoPhase, created_at: createdAt, engineer } = project

  useEffect(() => {
    if (!tenantId) return
    let current = true
    async function loadAll(tenantId: string) {
      const [planRes, attachRes, visitsRes, boqRes, closureRes, logsRes, logCountRes, teamRes, assignRes, historyRes] = await Promise.all([
        fetchProjectPlanning(tenantId, projectId),
        supabase.from('project_attachments').select('*').eq('tenant_id', tenantId).eq('project_id', projectId).order('created_at', { ascending: false }),
        supabase.from('visits').select('*').eq('tenant_id', tenantId).eq('project_id', projectId).order('date', { ascending: false }).overrideTypes<(Visit & { visit_type?: string })[], { merge: false }>(),
        fetchBoqVersions(tenantId, projectId),
        supabase.from('project_closure').select('*').eq('tenant_id', tenantId).eq('project_id', projectId).limit(1).overrideTypes<ProjectClosure[], { merge: false }>(),
        supabase.from('team_project_logs').select('log_date, created_at').eq('tenant_id', tenantId).eq('project_id', projectId).order('created_at', { ascending: false }).limit(1),
        supabase.from('team_project_logs').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).eq('project_id', projectId),
        teamId
          ? fetchTeamWithMembers(supabase, tenantId, teamId)
          : Promise.resolve({ team: null, members: [] }),
        fetchProjectTeamAssignments(tenantId, projectId, teamId),
        fetchProjectPhaseHistory(tenantId, projectId, {
          pmo_phase: pmoPhase,
          created_at: createdAt,
        }),
      ])

      if (!current) return
      setPlanning(planRes.planning)
      const c = closureRes.data?.[0] ?? null
      setClosure(c)
      setTeamAssignments(assignRes)
      setPhaseHistory(historyRes)

      if (c) {
        const fileEntries: { category: string; path?: string | null; name?: string | null }[] = [
          { category: 'الإغلاق — شهادة الإنجاز', path: c.completion_certificate_file_path, name: c.completion_certificate_file_name },
          { category: 'الإغلاق — المستخلص الجزئي', path: c.partial_invoice_file_path, name: c.partial_invoice_file_name },
          { category: 'الإغلاق — المستخلص النهائي', path: c.final_invoice_file_path, name: c.final_invoice_file_name },
          { category: 'الإغلاق — إتمام الأعمال', path: c.work_completion_file_path, name: c.work_completion_file_name },
          { category: 'الإغلاق — إخلاء الطرف', path: c.clearance_file_path, name: c.clearance_file_name },
        ]
        const signed = await Promise.all(fileEntries.filter(e => e.path).map(async e => {
          const { data: urlData } = await supabase.storage.from('project-attachments').createSignedUrl(e.path!, 3600)
          return {
            file_path: e.path!,
            file_name: e.name || e.category,
            category: e.category,
            file_type: 'application/pdf',
            public_url: urlData?.signedUrl,
          } as Attachment
        }))
        if (!current) return
        setClosureFiles(signed)
      } else {
        setClosureFiles([])
      }

      setExecution({
        team: teamRes.team,
        engineer: engineer,
        logCount: logCountRes.count ?? 0,
        lastLogDate: logsRes.data?.[0]?.log_date || logsRes.data?.[0]?.created_at?.slice(0, 10),
      })

      const withUrls = await Promise.all((attachRes.data || []).map(async (a: Attachment) => {
        const { data: urlData } = await supabase.storage.from('project-attachments').createSignedUrl(a.file_path, 3600)
        return { ...a, public_url: urlData?.signedUrl }
      }))
      if (!current) return
      setAttachments(withUrls)
      setVisits(visitsRes.data || [])

      const active = (boqRes.data || []).find(v => v.status === 'ACTIVE') || (boqRes.data || [])[0]
      let mats = 0
      let works = 0
      for (const l of active?.lines || []) {
        const cat = l.line_category === 'MATERIAL' || l.notes?.includes('line_category:MATERIAL') ? 'MATERIAL' : 'WORK'
        if (cat === 'MATERIAL') mats++
        else works++
      }
      setBoqSummary({ materials: mats, works: works, lines: (active?.lines || []).length })
      setLoading(false)
    }
    void loadAll(tenantId)
    return () => { current = false }
  }, [tenantId, projectId, teamId, pmoPhase, createdAt, engineer])

  const p = project as Project & {
    pmo_phase?: string
    estimated_value?: number
    responsible_consultant?: string
    client_name?: string
    description?: string
    status?: string
  }

  const initiationAtt = attachmentsForPhase(attachments, 'initiation')
  const planningAtt = attachmentsForPhase(attachments, 'planning')
  const executionAtt = attachmentsForPhase(attachments, 'execution')
  const closeAtt = [
    ...attachmentsForPhase(attachments, 'close'),
    ...closureFiles.filter(cf => !attachments.some(a => a.file_path === cf.file_path)),
  ]
  const otherAtt = attachments.filter(a => categorizeMonitoringAttachment(a.category) === 'other')
  const isCompleted = p.status === 'مكتمل' || p.progress >= 100
  const closureExit = closure?.closed_at || null

  const tabCounts: Partial<Record<PhaseTab, number>> = {
    initiation: initiationAtt.length,
    planning: planningAtt.length,
    execution: executionAtt.length,
    close: closeAtt.length,
    visits: visits.length,
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }} className="fade-in">
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
        <button onClick={onBack} className="btn btn-ghost btn-sm">
          <ArrowRight style={{ width: '16px', height: '16px' }} /> العودة للمتابعة
        </button>
        <div>
          <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>{p.name}</h2>
          <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#9ca3af' }}>
            {p.code || '—'} · {isCompleted ? 'مكتمل' : lifecycleForPmoLabel(p.pmo_phase)} · أرشيف المراحل
          </p>
        </div>
      </div>

      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', background: '#f3f4f6', padding: '6px', borderRadius: '12px' }}>
        {PHASE_TABS.map(t => {
          const Icon = t.icon
          const active = tab === t.id
          return (
            <button key={t.id} type="button" onClick={() => setTab(t.id)}
              style={{
                padding: '8px 14px', borderRadius: '10px', border: 'none', cursor: 'pointer',
                background: active ? '#1a56db' : 'transparent', color: active ? 'white' : '#6b7280',
                fontWeight: 600, fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '6px',
              }}>
              <Icon style={{ width: '14px', height: '14px' }} /> {t.label}
              {(tabCounts[t.id] ?? 0) > 0 && (
                <span style={{
                  fontSize: '0.65rem', padding: '1px 6px', borderRadius: '8px',
                  background: active ? 'rgba(255,255,255,0.25)' : '#e5e7eb', color: active ? 'white' : '#6b7280',
                }}>
                  {tabCounts[t.id]}
                </span>
              )}
            </button>
          )
        })}
      </div>

      <div className="card" style={{ padding: '16px 20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
          <Clock style={{ width: '16px', height: '16px', color: '#1a56db' }} />
          <h3 style={{ margin: 0, fontSize: '0.9rem' }}>سجل مراحل المشروع</h3>
        </div>
        {loading ? (
          <p style={{ fontSize: '0.8rem', color: '#9ca3af', margin: 0 }}>جاري تحميل السجل...</p>
        ) : !phaseHistory.length ? (
          <p style={{ fontSize: '0.8rem', color: '#9ca3af', margin: 0 }}>لا يوجد سجل مراحل بعد</p>
        ) : (
          <div style={{ overflow: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
              <thead>
                <tr style={{ background: '#f9fafb' }}>
                  {['المرحلة', 'تاريخ الدخول', 'تاريخ الخروج', 'المدة'].map(h => (
                    <th key={h} style={{ padding: '8px', textAlign: 'right', fontWeight: 700, color: '#6b7280' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {phaseHistory.map((row, idx) => (
                  <tr key={`${row.lifecycle_phase}-${row.entered_at}-${idx}`} style={{ borderTop: '1px solid #e5e7eb' }}>
                    <td style={{ padding: '8px', fontWeight: 600 }}>{phaseHistoryLabel(row)}</td>
                    <td style={{ padding: '8px' }}>{formatDate(row.entered_at)}</td>
                    <td style={{ padding: '8px' }}>{row.exited_at ? formatDate(row.exited_at) : '—'}</td>
                    <td style={{ padding: '8px' }}>{formatPhaseDuration(row.entered_at, row.exited_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: '40px', color: '#9ca3af' }}>جاري التحميل...</div>
      ) : (
        <div className="card" style={{ padding: '20px' }}>
          {tab === 'initiation' && (
            <>
              <h3 style={{ margin: '0 0 12px', fontSize: '0.9rem' }}>مرحلة البدء</h3>
              <PhaseTimingBlock rows={phaseHistory} lifecycle={TAB_TO_LIFECYCLE.initiation} />
              <InfoRow label="العميل" value={p.client_name} />
              <InfoRow label="نوع المشروع" value={p.type} />
              <InfoRow label="الاستشاري" value={p.responsible_consultant} />
              <InfoRow label="القيمة التقديرية" value={p.estimated_value ? formatCurrency(Number(p.estimated_value)) : undefined} />
              <InfoRow label="تاريخ البداية" value={p.start_date ? formatDate(p.start_date) : undefined} />
              <InfoRow label="تاريخ النهاية" value={p.end_date ? formatDate(p.end_date) : undefined} />
              <InfoRow label="الوصف" value={p.description} />
              <div style={{ marginTop: '16px' }}>
                <div style={{ fontWeight: 700, fontSize: '0.82rem', marginBottom: '8px' }}>مرفقات البدء</div>
                <AttachmentsList items={initiationAtt} />
              </div>
            </>
          )}

          {tab === 'planning' && (
            <>
              <h3 style={{ margin: '0 0 12px', fontSize: '0.9rem' }}>مرحلة التخطيط</h3>
              <PhaseTimingBlock rows={phaseHistory} lifecycle={TAB_TO_LIFECYCLE.planning} />
              {!planning ? (
                <p style={{ color: '#9ca3af', fontSize: '0.82rem' }}>لم تبدأ التخطيط بعد</p>
              ) : (
                <>
                  <InfoRow label="حالة التخطيط" value={planning.planning_status === 'closed' ? 'معتمد' : 'نشط'} />
                  <InfoRow label="رقم الحجز" value={planning.material_reservation_number} />
                  <InfoRow label="تصريح البلدية" value={planning.permit_number} />
                  <InfoRow label="المقايسة" value={boqSummary.lines ? `${boqSummary.materials} مواد · ${boqSummary.works} أعمال` : '—'} />
                  {(planning as { estimate_total_note?: string }).estimate_total_note && (
                    <InfoRow label="ملاحظة المبلغ" value={(planning as { estimate_total_note?: string }).estimate_total_note} />
                  )}
                  {planning.boq_revision_approval_file_name && (
                    <InfoRow label="موافقة تعديل المقايسة" value={planning.boq_revision_approval_file_name} />
                  )}
                  <div style={{ marginTop: '12px' }}>
                    <Link href={`/projects/planning/${project.id}/boq`} className="btn btn-ghost" style={{ fontSize: '0.78rem' }}>
                      فتح المقايسة (للاطلاع)
                    </Link>
                  </div>
                </>
              )}
              <div style={{ marginTop: '16px' }}>
                <div style={{ fontWeight: 700, fontSize: '0.82rem', marginBottom: '8px' }}>مرفقات التخطيط</div>
                <AttachmentsList items={planningAtt} />
              </div>
            </>
          )}

          {tab === 'execution' && (
            <>
              <h3 style={{ margin: '0 0 12px', fontSize: '0.9rem' }}>مرحلة التنفيذ</h3>
              <PhaseTimingBlock rows={phaseHistory} lifecycle={TAB_TO_LIFECYCLE.execution} />
              {!execution ? (
                <p style={{ color: '#9ca3af', fontSize: '0.82rem' }}>لم يبدأ التنفيذ بعد</p>
              ) : (
                <>
                  <InfoRow label="الفريق النشط" value={execution.team?.name} />
                  <InfoRow label="المهندس" value={execution.engineer} />
                  {teamAssignments.length > 0 && (
                    <div style={{ margin: '12px 0' }}>
                      <div style={{ fontWeight: 700, fontSize: '0.82rem', marginBottom: '8px' }}>تسلسل الفرق</div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        {teamAssignments.map((a, idx) => {
                          const st = ASSIGNMENT_STATUS_STYLE[a.status]
                          return (
                            <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.78rem', padding: '6px 10px', borderRadius: '8px', background: st.bg }}>
                              <span style={{ fontWeight: 700, color: '#9ca3af' }}>{idx + 1}.</span>
                              <span style={{ flex: 1, fontWeight: 600 }}>{a.team?.name || '—'}</span>
                              <span style={{ fontSize: '0.68rem', color: st.color, fontWeight: 700 }}>{ASSIGNMENT_STATUS_LABEL[a.status]}</span>
                              {a.team && (
                                <span style={{ fontSize: '0.65rem', color: '#9ca3af' }}>{formatTeamTypeLabel(a.team)}</span>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}
                  <InfoRow label="سجلات يومية" value={String(execution.logCount ?? 0)} />
                  <InfoRow label="آخر سجل" value={execution.lastLogDate} />
                  <div style={{ marginTop: '12px' }}>
                    <Link href={`/projects/execution/${project.id}`} className="btn btn-ghost" style={{ fontSize: '0.78rem' }}>
                      فتح صفحة التنفيذ (للاطلاع)
                    </Link>
                  </div>
                </>
              )}
              <div style={{ marginTop: '16px' }}>
                <div style={{ fontWeight: 700, fontSize: '0.82rem', marginBottom: '8px' }}>مرفقات التنفيذ</div>
                <AttachmentsList items={executionAtt} />
              </div>
            </>
          )}

          {tab === 'close' && (
            <>
              <h3 style={{ margin: '0 0 12px', fontSize: '0.9rem' }}>مرحلة الإغلاق</h3>
              <PhaseTimingBlock rows={phaseHistory} lifecycle={TAB_TO_LIFECYCLE.close} fallbackExit={closureExit} />
              {!closure ? (
                <p style={{ color: '#9ca3af', fontSize: '0.82rem' }}>لم تُسجَّل بيانات إغلاق بعد</p>
              ) : (
                <>
                  <InfoRow label="حالة الإغلاق" value={closure.closure_status === 'closed' ? 'مُغلق' : 'قيد الإغلاق'} />
                  <InfoRow label="تاريخ الإغلاق" value={closure.closed_at ? formatDate(closure.closed_at.slice(0, 10)) : undefined} />
                  <InfoRow label="تسليم العميل" value={closure.client_handover_date ? formatDate(closure.client_handover_date) : undefined} />
                  <InfoRow label="شهادة الإنجاز" value={closure.completion_certificate_date ? formatDate(closure.completion_certificate_date) : undefined} />
                  <InfoRow label="إتمام الأعمال (البلدية)" value={closure.work_completion_number} />
                  <InfoRow label="إخلاء الطرف" value={closure.clearance_number} />
                  {!closure.partial_invoice_skipped && (
                    <>
                      <InfoRow label="المستخلص الجزئي" value={closure.partial_invoice_number} />
                      <InfoRow label="مبلغ الجزئي" value={closure.partial_invoice_amount != null ? `${Number(closure.partial_invoice_amount).toLocaleString('ar-SA')} ر.س` : undefined} />
                    </>
                  )}
                  <InfoRow label="المستخلص النهائي" value={closure.final_invoice_number} />
                  <InfoRow label="مبلغ النهائي" value={closure.final_invoice_amount != null ? `${Number(closure.final_invoice_amount).toLocaleString('ar-SA')} ر.س` : undefined} />
                  <InfoRow label="الدروس المستفادة" value={closure.lessons_learned} />
                  <InfoRow label="ملاحظات الإغلاق" value={closure.closure_notes} />
                  <div style={{ marginTop: '12px' }}>
                    <Link href={`/projects/close/${project.id}`} className="btn btn-ghost" style={{ fontSize: '0.78rem' }}>
                      فتح صفحة الإغلاق (للاطلاع)
                    </Link>
                  </div>
                </>
              )}
              <div style={{ marginTop: '16px' }}>
                <div style={{ fontWeight: 700, fontSize: '0.82rem', marginBottom: '8px' }}>مرفقات الإغلاق ({closeAtt.length})</div>
                <AttachmentsList items={closeAtt} />
              </div>
            </>
          )}

          {tab === 'correspondence' && <DocumentRegister projectId={project.id} />}
          {tab === 'visits' && (
            <>
              <h3 style={{ margin: '0 0 12px', fontSize: '0.9rem' }}>الزيارات المسجلة ({visits.length})</h3>
              {!visits.length ? (
                <p style={{ color: '#9ca3af', fontSize: '0.82rem' }}>لا توجد زيارات</p>
              ) : (
                <div style={{ overflow: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                    <thead>
                      <tr style={{ background: '#f9fafb' }}>
                        {['النوع', 'التاريخ', 'المهندس', 'الموقع', 'المطابقة', 'الحالة'].map(h => (
                          <th key={h} style={{ padding: '8px', textAlign: 'right', fontWeight: 700, color: '#6b7280' }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {visits.map(v => (
                        <tr key={v.id} style={{ borderTop: '1px solid #e5e7eb' }}>
                          <td style={{ padding: '8px' }}>{v.type || v.visit_type || '—'}</td>
                          <td style={{ padding: '8px' }}>{v.date || '—'}</td>
                          <td style={{ padding: '8px' }}>{v.engineer || '—'}</td>
                          <td style={{ padding: '8px' }}>{v.location || '—'}</td>
                          <td style={{ padding: '8px' }}>{v.specs || '—'}</td>
                          <td style={{ padding: '8px' }}>{v.status || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {otherAtt.length > 0 && tab !== 'visits' && tab !== 'correspondence' && (
            <div style={{ marginTop: '20px', paddingTop: '16px', borderTop: '1px dashed #e5e7eb' }}>
              <div style={{ fontWeight: 700, fontSize: '0.82rem', marginBottom: '8px', color: '#92400e' }}>
                مرفقات أخرى ({otherAtt.length})
              </div>
              <AttachmentsList items={otherAtt} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
