'use client'
import { useEffect, useState, useCallback } from 'react'
import { usePathname } from 'next/navigation'
import { useStore } from '@/hooks/useStore'
import { fetchExecutionProjects, type ExecutionProject } from '@/lib/project-execution-service'
import { ExecutionContext, type ExecutionContextValue } from './ExecutionContext'

export default function ExecutionLayout({ children }: { children: React.ReactNode }) {
  const scope = useStore(state => `${state.tenant?.id ?? ''}:${state.activeBranch?.id ?? ''}`)
  return <ScopedLayout key={scope}>{children}</ScopedLayout>
}

function ScopedLayout({ children }: { children: React.ReactNode }) {
  const { tenant, activeBranch } = useStore()
  const tenantId = tenant?.id
  const branchId = activeBranch?.id
  const pathname = usePathname()
  const isProjectDetail = /\/projects\/execution\/\d+/.test(pathname || '')

  const [projects, setProjects] = useState<ExecutionProject[]>([])
  const [loading, setLoading] = useState(true)
  const [kpis, setKpis] = useState({ total: 0, assigned: 0, unassigned: 0 })

  const reload = useCallback(async () => {
    if (!tenantId) return
    const { data } = await fetchExecutionProjects(tenantId, branchId)
    const list = data || []
    setProjects(list)
    setKpis({
      total: list.length,
      assigned: list.filter(p => p.team_id).length,
      unassigned: list.filter(p => !p.team_id).length,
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
  const ctx: ExecutionContextValue = {
    tenantId: tenant?.id || null,
    branchId: activeBranch?.id || null,
    projects,
    loading,
    reload,
    kpis,
  }

  if (isProjectDetail) {
    return (
      <ExecutionContext.Provider value={ctx}>
        {children}
      </ExecutionContext.Provider>
    )
  }

  return (
    <ExecutionContext.Provider value={ctx}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px' }}>
          {[
            { label: 'في سلة التنفيذ', value: kpis.total, color: '#e6820a', bg: '#fffbeb' },
            { label: 'مسندة لفرق', value: kpis.assigned, color: '#0ea77b', bg: '#ecfdf5' },
            { label: 'بانتظار الإسناد', value: kpis.unassigned, color: '#c81e1e', bg: '#fef2f2' },
          ].map(k => (
            <div key={k.label} className="card" style={{ padding: '16px', background: k.bg }}>
              <div style={{ fontSize: '1.3rem', fontWeight: 700, color: k.color }}>{k.value}</div>
              <div style={{ fontSize: '0.72rem', color: '#9ca3af', marginTop: '3px' }}>{k.label}</div>
            </div>
          ))}
        </div>

        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '60px' }}>
            <div style={{
              width: '32px', height: '32px', border: '3px solid var(--border)',
              borderTopColor: '#e6820a', borderRadius: '50%',
              animation: 'spin 0.8s linear infinite',
            }} />
          </div>
        ) : children}
      </div>
    </ExecutionContext.Provider>
  )
}
