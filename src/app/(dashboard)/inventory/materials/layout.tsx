// src/app/(dashboard)/inventory/materials/layout.tsx
'use client'
import SummaryCards from '@/components/ui/SummaryCards'
import { useEffect, useState, useCallback, useRef } from 'react'
import { usePathname } from 'next/navigation'
import { useStore } from '@/hooks/useStore'
import { supabase } from '@/lib/supabase'
import type { Warehouse } from './opsShared'
import { MaterialsContext, type ProjectLite } from './MaterialsContext'

// ملاحظة: useMaterials وتعريف Context في ملف MaterialsContext.tsx منفصل
// لأن ملفات layout.tsx في Next.js App Router تسمح فقط بصادرة المكوّن الافتراضي
// (تصدير named export من نفس layout.tsx يكسر البناء)

export default function MaterialsLayout({ children }: { children: React.ReactNode }) {
  const scope = useStore(state => `${state.tenant?.id ?? ''}:${state.activeBranch?.id ?? ''}`)
  return <ScopedLayout key={scope}>{children}</ScopedLayout>
}

function ScopedLayout({ children }: { children: React.ReactNode }) {
  const { tenant, activeBranch } = useStore()
  const tenantId = tenant?.id
  const branchId = activeBranch?.id
  const pathname = usePathname()
  const lastKpiLoadedAt = useRef(0)

  const [warehouses, setWarehouses] = useState<Warehouse[]>([])
  const [projects, setProjects]     = useState<ProjectLite[]>([])
  const [loading, setLoading]       = useState(true)

  // ══ بطاقات KPI — عدّادات خفيفة (head:true لا تجلب صفوفاً) ══
  const [kpis, setKpis] = useState<{ total: number, out: number, low: number, sec: number } | null>(null)

  const reloadShared = useCallback(async () => {
    if (!tenantId) return
    const [whRes, projRes] = await Promise.all([
      supabase.from('warehouses').select('*').eq('tenant_id', tenantId).order('name'),
      supabase.from('projects').select('id, name, status').eq('tenant_id', tenantId)
        .not('status', 'eq', 'مكتمل')
        .not('status', 'eq', 'ملغي').order('name'),
    ])
    setWarehouses(whRes.data || [])
    setProjects(projRes.data || [])
  }, [tenantId])

  const reloadKpis = useCallback(async () => {
    if (!tenantId) return
    const base = () => supabase.from('materials').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId)
    const [t, o, l, s] = await Promise.all([
      base(),
      base().lte('qty', 0),
      base().gt('qty', 0).lte('qty', 10),
      base().eq('source', 'SEC'),
    ])
    if (t.error || o.error || l.error || s.error) return
    lastKpiLoadedAt.current = Date.now()
    setKpis({ total: t.count || 0, out: o.count || 0, low: l.count || 0, sec: s.count || 0 })
  }, [tenantId])

  useEffect(() => {
    if (!tenantId) return
    let current = true
    const timer = window.setTimeout(() => {
      void reloadShared().finally(() => { if (current) setLoading(false) })
    }, 0)
    return () => {
      current = false
      window.clearTimeout(timer)
    }
  }, [reloadShared, tenantId])

  useEffect(() => {
    if (Date.now() - lastKpiLoadedAt.current < 15_000) return
    const timer = window.setTimeout(() => { void reloadKpis() }, 0)
    return () => { window.clearTimeout(timer) }
  }, [pathname, reloadKpis])

  return (
    <MaterialsContext.Provider value={{
      tenantId: tenant?.id || null, branchId: branchId ?? null,
      warehouses, projects, loading, reloadShared, reloadKpis,
    }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>

        {/* ══ بطاقات KPI ══ */}
        <SummaryCards busy={kpis === null} metrics={[
          { label: 'إجمالي أصناف المواد', value: kpis?.total },
          { label: 'مواد نفدت', value: kpis?.out, tone: kpis && kpis.out > 0 ? 'danger' : undefined },
          { label: 'مواد بكميات منخفضة', value: kpis?.low, tone: kpis && kpis.low > 0 ? 'warning' : undefined },
        ]} />

        {/* ══ محتوى التبويب الحالي ══ */}
        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '60px' }}>
            <div style={{ width: '32px', height: '32px', border: '3px solid var(--border)', borderTopColor: 'var(--primary)', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
          </div>
        ) : children}

      </div>
    </MaterialsContext.Provider>
  )
}
