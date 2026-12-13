'use client'
import SummaryCards from '@/components/ui/SummaryCards'
import { useEffect, useState, useCallback } from 'react'
import { usePathname } from 'next/navigation'
import { useStore } from '@/hooks/useStore'
import { fetchMeasureProjects, type MeasureProject } from '@/lib/project-measure-service'
import { MeasureContext, type MeasureContextValue } from './MeasureContext'

export default function MeasureLayout({ children }: { children: React.ReactNode }) {
  const scope = useStore(state => `${state.tenant?.id ?? ''}:${state.activeBranch?.id ?? ''}`)
  return <ScopedLayout key={scope}>{children}</ScopedLayout>
}

function ScopedLayout({ children }: { children: React.ReactNode }) {
  const { tenant, activeBranch } = useStore()
  const tenantId = tenant?.id
  const branchId = activeBranch?.id
  const pathname = usePathname()
  const isProjectDetail = /\/projects\/measure\/\d+/.test(pathname || '')

  const [projects, setProjects] = useState<MeasureProject[]>([])
  const [loading, setLoading] = useState(true)
  const [kpis, setKpis] = useState({ total: 0, ready: 0, inProgress: 0 })

  const reload = useCallback(async () => {
    if (!tenantId) return
    const { data } = await fetchMeasureProjects(tenantId, branchId)
    const list = data || []
    setProjects(list)
    setKpis({
      total: list.length,
      ready: list.filter(p => p.measureProgress?.isComplete).length,
      inProgress: list.filter(p => !p.measureProgress?.isComplete).length,
    })
  }, [tenantId, branchId])

  useEffect(() => {
    if (!tenantId) return
    let current = true
    const timer = window.setTimeout(() => {
      void reload().finally(() => { if (current) setLoading(false) })
    }, 0)
    return () => {
      current = false
      window.clearTimeout(timer)
    }
  }, [pathname, reload, tenantId])
  const ctx: MeasureContextValue = {
    tenantId: tenant?.id || null,
    branchId: activeBranch?.id || null,
    projects,
    loading,
    reload,
    kpis,
  }

  if (isProjectDetail) {
    return (
      <MeasureContext.Provider value={ctx}>
        {children}
      </MeasureContext.Provider>
    )
  }

  return (
    <MeasureContext.Provider value={ctx}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
        <SummaryCards metrics={[
          { label: 'جاهزة للإغلاق', value: kpis.ready },
          { label: 'قيد الإكمال', value: kpis.inProgress },
        ]} />

        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '60px' }}>
            <div style={{
              width: '32px', height: '32px', border: '3px solid var(--border)',
              borderTopColor: '#7c3aed', borderRadius: '50%',
              animation: 'spin 0.8s linear infinite',
            }} />
          </div>
        ) : children}
      </div>
    </MeasureContext.Provider>
  )
}
