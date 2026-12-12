'use client'
import { useEffect, useState, useCallback, useRef } from 'react'
import { usePathname } from 'next/navigation'
import { useStore } from '@/hooks/useStore'
import { fetchAllPlanningProjects } from '@/lib/project-planning-service'
import { PlanningContext, type PlanningContextValue } from './PlanningContext'

export default function PlanningLayout({ children }: { children: React.ReactNode }) {
  const scope = useStore(state => `${state.tenant?.id ?? ''}`)
  return <ScopedLayout key={scope}>{children}</ScopedLayout>
}

function ScopedLayout({ children }: { children: React.ReactNode }) {
  const { tenant } = useStore()
  const tenantId = tenant?.id
  const pathname = usePathname()
  const lastKpiPath = useRef(pathname)
  const isProjectDetail = /\/projects\/planning\/\d+/.test(pathname || '')

  const [projects, setProjects] = useState<PlanningContextValue['projects']>([])
  const [loading, setLoading] = useState(true)
  const [kpis, setKpis] = useState({ total: 0, complete: 0, inProgress: 0 })

  const reload = useCallback(async () => {
    if (!tenantId) return
    const { data } = await fetchAllPlanningProjects(tenantId)
    setProjects(data || [])
  }, [tenantId])

  const reloadKpis = useCallback(async () => {
    if (!tenantId) return
    const { data } = await fetchAllPlanningProjects(tenantId)
    const list = data || []
    const complete = list.filter(p => p.planningProgress?.isComplete).length
    setKpis({
      total: list.length,
      complete,
      inProgress: list.length - complete,
    })
  }, [tenantId])

  useEffect(() => {
    if (!tenantId) return
    let current = true
    const timer = window.setTimeout(() => {
      void Promise.all([reload(), reloadKpis()]).finally(() => { if (current) setLoading(false) })
    }, 0)
    return () => {
      current = false
      window.clearTimeout(timer)
    }
  }, [reload, reloadKpis, tenantId])

  useEffect(() => {
    if (lastKpiPath.current === pathname) return
    lastKpiPath.current = pathname
    const timer = window.setTimeout(() => { void reloadKpis() }, 0)
    return () => { window.clearTimeout(timer) }
  }, [pathname, reloadKpis])
  const ctx: PlanningContextValue = {
    tenantId: tenant?.id || null,
    projects,
    loading,
    reload,
    reloadKpis,
    kpis,
  }

  if (isProjectDetail) {
    return (
      <PlanningContext.Provider value={ctx}>
        {children}
      </PlanningContext.Provider>
    )
  }

  return (
    <PlanningContext.Provider value={ctx}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
        {!isProjectDetail && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px' }}>
            {[
              { label: 'في سلة التخطيط', value: kpis.total, color: '#0ea77b', bg: '#ecfdf5' },
              { label: 'قيد الإعداد', value: kpis.inProgress, color: '#1a56db', bg: '#eff6ff' },
              { label: 'جاهز للاعتماد', value: kpis.complete, color: '#7c3aed', bg: '#f5f3ff' },
            ].map(k => (
              <div key={k.label} className="card" style={{ padding: '16px', background: k.bg }}>
                <div style={{ fontSize: '1.3rem', fontWeight: 700, color: k.color }}>{k.value}</div>
                <div style={{ fontSize: '0.72rem', color: '#9ca3af', marginTop: '3px' }}>{k.label}</div>
              </div>
            ))}
          </div>
        )}

        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '60px' }}>
            <div style={{
              width: '32px', height: '32px', border: '3px solid var(--border)',
              borderTopColor: '#0ea77b', borderRadius: '50%',
              animation: 'spin 0.8s linear infinite',
            }} />
          </div>
        ) : children}
      </div>
    </PlanningContext.Provider>
  )
}
