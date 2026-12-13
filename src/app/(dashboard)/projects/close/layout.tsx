'use client'
import SummaryCards from '@/components/ui/SummaryCards'
import { useEffect, useState, useCallback } from 'react'
import { usePathname } from 'next/navigation'
import { useStore } from '@/hooks/useStore'
import { fetchCloseProjects, hasClosureHardBlockers, type CloseProject } from '@/lib/project-close-service'
import { CloseContext, type CloseContextValue } from './CloseContext'

export default function CloseLayout({ children }: { children: React.ReactNode }) {
  const scope = useStore(state => `${state.tenant?.id ?? ''}:${state.activeBranch?.id ?? ''}`)
  return <ScopedLayout key={scope}>{children}</ScopedLayout>
}

function ScopedLayout({ children }: { children: React.ReactNode }) {
  const { tenant, activeBranch } = useStore()
  const tenantId = tenant?.id
  const branchId = activeBranch?.id
  const pathname = usePathname()
  const isProjectDetail = /\/projects\/close\/\d+/.test(pathname || '')

  const [projects, setProjects] = useState<CloseProject[]>([])
  const [loading, setLoading] = useState(true)
  const [kpis, setKpis] = useState({ total: 0, ready: 0, blocked: 0 })

  const reload = useCallback(async () => {
    if (!tenantId) return
    const { data } = await fetchCloseProjects(tenantId, branchId)
    const list = data || []
    setProjects(list)
    setKpis({
      total: list.length,
      ready: list.filter(p => p.closureProgress?.isComplete).length,
      blocked: list.filter(p => hasClosureHardBlockers(p.blockers)).length,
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
  const ctx: CloseContextValue = {
    tenantId: tenant?.id || null,
    branchId: activeBranch?.id || null,
    projects,
    loading,
    reload,
    kpis,
  }

  if (isProjectDetail) {
    return (
      <CloseContext.Provider value={ctx}>
        {children}
      </CloseContext.Provider>
    )
  }

  return (
    <CloseContext.Provider value={ctx}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
        <SummaryCards metrics={[
          { label: 'جاهزة للاعتماد', value: kpis.ready, tone: kpis.ready > 0 ? 'warning' : undefined },
          { label: 'بها موانع إغلاق', value: kpis.blocked, tone: kpis.blocked > 0 ? 'danger' : undefined },
        ]} />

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
    </CloseContext.Provider>
  )
}
