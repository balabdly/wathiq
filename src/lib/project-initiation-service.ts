import { supabase } from '@/lib/supabase'
import { ensureProjectPlanning } from '@/lib/project-planning-service'
import { updateProjectPmoPhase } from '@/lib/project-phase-history-service'

export type InitiationBasketProject = {
  id: number
  name: string
  code?: string
  client_id?: number | null
  client_name?: string
  customer_contract_id?: number | null
  wo_number?: string | null
  type?: string
  status?: string
  pmo_phase?: string
  estimated_value?: number
  responsible_consultant?: string
  start_date?: string
  end_date?: string
  description?: string
  created_at?: string
  hasBoq?: boolean
  cancellation_reason?: string | null
  cancelled_at?: string | null
}

export async function fetchInitiationBasketProjects(
  tenantId: string,
  options?: { cancelledOnly?: boolean },
) {
  let query = supabase
    .from('projects')
    .select('id, name, code, client_id, client_name, customer_contract_id, wo_number, type, status, pmo_phase, estimated_value, responsible_consultant, start_date, end_date, description, created_at, cancellation_reason, cancelled_at')
    .eq('tenant_id', tenantId)
    .eq('pmo_phase', '1_RECEIPT')

  if (options?.cancelledOnly) {
    query = query.eq('status', 'ملغي')
  } else {
    query = query.neq('status', 'ملغي')
  }

  const { data: projects, error } = await query.order('created_at', { ascending: false })

  const list = projects || []
  const ids = list.map(p => p.id)
  const withBoq = new Set<number>()

  if (ids.length > 0) {
    const { data: boqRows } = await supabase
      .from('project_boq_versions')
      .select('project_id')
      .eq('tenant_id', tenantId)
      .eq('version_type', 'INITIAL')
      .in('project_id', ids)
    for (const row of boqRows || []) withBoq.add(row.project_id)
  }

  return {
    data: list.map(p => ({ ...p, hasBoq: withBoq.has(p.id) })) as InitiationBasketProject[],
    error,
  }
}

export async function completeProjectInitiation(
  tenantId: string,
  projectId: number,
  project?: { pmo_phase?: string; start_date?: string; end_date?: string; client_id?: number | null },
) {
  let p = project
  if (!p) {
    const { data, error } = await supabase
      .from('projects')
      .select('id, pmo_phase, client_id, start_date, end_date')
      .eq('tenant_id', tenantId)
      .eq('id', projectId)
      .single()
    if (error) throw error
    p = data
  }

  if (p.pmo_phase !== '1_RECEIPT') {
    throw new Error('المشروع ليس في سلة مرحلة البدء')
  }
  if (!p.client_id) {
    throw new Error('يجب تحديد العميل قبل إرسال المشروع للتخطيط')
  }

  await ensureProjectPlanning(tenantId, projectId, p)
}

/** إلغاء مشروع (حذف منطقي) — يبقى محفوظاً مع السبب */
export async function cancelProject(tenantId: string, projectId: number, reason: string) {
  const trimmed = reason.trim()
  if (!trimmed) throw new Error('سبب الإلغاء مطلوب')

  const { error } = await supabase
    .from('projects')
    .update({
      status: 'ملغي',
      cancellation_reason: trimmed,
      cancelled_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('tenant_id', tenantId)
    .eq('id', projectId)

  if (error) throw error
}

/** إرجاع مشروع من التخطيط إلى سلة البدء (تصحيح بيانات المشروع) */
export async function reopenProjectToInitiation(tenantId: string, projectId: number) {
  const { data: project, error: pErr } = await supabase
    .from('projects')
    .select('id, pmo_phase')
    .eq('tenant_id', tenantId)
    .eq('id', projectId)
    .single()
  if (pErr) throw pErr
  if (project.pmo_phase !== '2_PREP') {
    throw new Error('يمكن إرجاع مشاريع في مرحلة التخطيط فقط')
  }

  await updateProjectPmoPhase(tenantId, projectId, '1_RECEIPT')
}
