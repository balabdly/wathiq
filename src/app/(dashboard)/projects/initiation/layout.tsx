'use client'
import { useEffect, useState, useCallback, useRef } from 'react'
import { usePathname } from 'next/navigation'
import { useStore } from '@/hooks/useStore'
import { supabase } from '@/lib/supabase'
import { fetchInitiationBasketProjects } from '@/lib/project-initiation-service'
import { ensureDefaultSecContract, fetchFrameworkBoqItems } from '@/lib/sec-workflow-service'
import { DEFAULT_SEC_CONTRACT } from '@/lib/sec-workflow'
import { InitiationContext, type InitiationProject, type FrameworkBoqRow } from './InitiationContext'

export default function InitiationLayout({ children }: { children: React.ReactNode }) {
  const scope = useStore(state => `${state.tenant?.id ?? ''}:${state.activeBranch?.id ?? ''}`)
  return <ScopedLayout key={scope}>{children}</ScopedLayout>
}

function ScopedLayout({ children }: { children: React.ReactNode }) {
  const { tenant, activeBranch } = useStore()
  const tenantId = tenant?.id
  const branchId = activeBranch?.id
  const pathname = usePathname()
  const lastKpiPath = useRef(pathname)

  const [projects, setProjects] = useState<InitiationProject[]>([])
  const [projectTypes, setProjectTypes] = useState<{ id: number; code: string; name: string }[]>([])
  const [consultants, setConsultants] = useState<{ id: number; name: string }[]>([])
  const [frameworkItems, setFrameworkItems] = useState<FrameworkBoqRow[]>([])
  const [loading, setLoading] = useState(true)
  const [kpis, setKpis] = useState({ total: 0, readyForPlanning: 0, noClient: 0 })

  const reloadShared = useCallback(async () => {
    if (!tenantId) return
    const [basketRes, typesRes, consultantsRes] = await Promise.all([
      fetchInitiationBasketProjects(tenantId),
      supabase.from('project_types')
        .select('id, code, name')
        .eq('tenant_id', tenantId)
        .eq('is_active', true)
        .order('name'),
      supabase.from('project_consultants')
        .select('id, name')
        .eq('tenant_id', tenantId)
        .eq('is_active', true)
        .order('name'),
    ])
    setProjects(basketRes.data || [])
    setProjectTypes(typesRes.data || [])
    setConsultants(consultantsRes.data || [])

    try {
      const contractId = await ensureDefaultSecContract(tenantId, DEFAULT_SEC_CONTRACT)
      const { data: items } = await fetchFrameworkBoqItems(tenantId, contractId)
      setFrameworkItems((items || []).map(i => ({
        id: i.id,
        item_code: i.item_code,
        description_ar: i.description_ar || i.description_en,
        unit: i.unit,
        unit_price: Number(i.unit_price),
      })))
    } catch {
      setFrameworkItems([])
    }
  }, [tenantId])

  const reloadKpis = useCallback(async () => {
    if (!tenantId) return
    const { data } = await fetchInitiationBasketProjects(tenantId)
    const list = data || []
    setKpis({
      total: list.length,
      readyForPlanning: list.filter(p => p.client_id).length,
      noClient: list.filter(p => !p.client_id).length,
    })
  }, [tenantId])

  useEffect(() => {
    if (!tenantId) return
    let current = true
    const timer = window.setTimeout(() => {
      void Promise.all([reloadShared(), reloadKpis()]).finally(() => { if (current) setLoading(false) })
    }, 0)
    return () => {
      current = false
      window.clearTimeout(timer)
    }
  }, [reloadShared, reloadKpis, tenantId])

  useEffect(() => {
    if (lastKpiPath.current === pathname) return
    lastKpiPath.current = pathname
    const timer = window.setTimeout(() => { void reloadKpis() }, 0)
    return () => { window.clearTimeout(timer) }
  }, [pathname, reloadKpis])
  const isDetail = /\/projects\/initiation\/\d+/.test(pathname || '')

  return (
    <InitiationContext.Provider value={{
      tenantId: tenant?.id || null,
      branchId: branchId || null,
      projects,
      projectTypes,
      consultants,
      frameworkItems,
      loading,
      reloadShared,
      reloadKpis,
    }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
        {!isDetail && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px' }}>
            {[
              { label: 'في سلة البدء', value: kpis.total, color: '#1a56db', bg: '#eff6ff' },
              { label: 'جاهز للتخطيط', value: kpis.readyForPlanning, color: '#0ea77b', bg: '#ecfdf5' },
              { label: 'بدون عميل', value: kpis.noClient, color: '#e6820a', bg: '#fffbeb' },
            ].map(kpi => (
              <div key={kpi.label} className="card" style={{ padding: '16px', background: kpi.bg }}>
                <div style={{ fontSize: '1.3rem', fontWeight: 700, color: kpi.color }}>{kpi.value}</div>
                <div style={{ fontSize: '0.72rem', color: '#9ca3af', marginTop: '3px' }}>{kpi.label}</div>
              </div>
            ))}
          </div>
        )}

        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '60px' }}>
            <div style={{
              width: '32px', height: '32px', border: '3px solid var(--border)',
              borderTopColor: '#1a56db', borderRadius: '50%',
              animation: 'spin 0.8s linear infinite',
            }} />
          </div>
        ) : children}
      </div>
    </InitiationContext.Provider>
  )
}
