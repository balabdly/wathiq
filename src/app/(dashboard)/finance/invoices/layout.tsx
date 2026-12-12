// src/app/(dashboard)/finance/invoices/layout.tsx
'use client'
import { useEffect, useState, useCallback, useRef } from 'react'
import { usePathname } from 'next/navigation'
import { useStore } from '@/hooks/useStore'
import { supabase } from '@/lib/supabase'
import type { Client, Project, Company, CatalogItem } from '@/lib/sales-types'
import { SalesContext } from './SalesContext'

// ملاحظة: SalesContext وuseSales في ملف منفصل — layout.tsx في Next.js App Router
// يسمح فقط بصادرة المكوّن الافتراضي (named export آخر يكسر البناء)

export default function SalesLayout({ children }: { children: React.ReactNode }) {
  const scope = useStore(state => `${state.tenant?.id ?? ''}`)
  return <ScopedLayout key={scope}>{children}</ScopedLayout>
}

function ScopedLayout({ children }: { children: React.ReactNode }) {
  const { tenant } = useStore()
  const tenantId = tenant?.id
  const pathname = usePathname()
  const lastKpiLoadedAt = useRef(0)

  const [clients, setClients]         = useState<Client[]>([])
  const [projects, setProjects]       = useState<Project[]>([])
  const [company, setCompany]         = useState<Company>({} as Company)
  const [catalogItems, setCatalogItems] = useState<CatalogItem[]>([])
  const [loading, setLoading]         = useState(true)

  // ══ بطاقات KPI — استعلام مجمّع خفيف مستقل عن ترقيم الفواتير (إجمالي حقيقي دائماً) ══
  const [kpis, setKpis] = useState<{ totalInvoiced: number, totalCollected: number, totalPending: number } | null>(null)

  const reloadShared = useCallback(async () => {
    if (!tenantId) return
    const [clRes, compRes, projRes, catRes] = await Promise.all([
      supabase.from('finance_clients').select('*').eq('tenant_id', tenantId).order('name'),
      supabase.from('tenants').select('*').eq('id', tenantId).single(),
      supabase.from('projects').select('id, name').eq('tenant_id', tenantId).order('name'),
      supabase.from('finance_catalog_items').select('*').eq('tenant_id', tenantId).order('item_type').order('name'),
    ])
    setClients(clRes.data || [])
    if (compRes.data) setCompany(compRes.data)
    setProjects(projRes.data || [])
    setCatalogItems(catRes.data || [])
  }, [tenantId])

  const reloadKpis = useCallback(async () => {
    if (!tenantId) return
    const { data, error } = await supabase.from('finance_invoices').select('total_amount, status').eq('tenant_id', tenantId)
    if (error) return
    const inv = data || []
    const totalInvoiced  = inv.reduce((s, i) => s + Number(i.total_amount), 0)
    const totalCollected = inv.filter((i) => i.status === 'مدفوعة').reduce((s, i) => s + Number(i.total_amount), 0)
    const totalPending   = inv.filter((i) => i.status === 'مرسلة' || i.status === 'مسودة').reduce((s, i) => s + Number(i.total_amount), 0)
    lastKpiLoadedAt.current = Date.now()
    setKpis({ totalInvoiced, totalCollected, totalPending })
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
    <SalesContext.Provider value={{ tenantId: tenant?.id || null, clients, projects, company, catalogItems, loading, reloadShared, reloadKpis }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>

        <div className="wq-module-kpis" aria-busy={kpis === null}>
          {[
            { label: 'إجمالي الفواتير',  value: kpis?.totalInvoiced,  color: '#1a56db', bg: '#eff6ff' },
            { label: 'إجمالي المحصّل',   value: kpis?.totalCollected, color: '#0ea77b', bg: '#ecfdf5' },
            { label: 'قيد التحصيل',      value: kpis?.totalPending,   color: '#e6820a', bg: '#fffbeb' },
          ].map(kpi => (
            <div key={kpi.label} className="card" style={{ padding: '16px', background: kpi.bg }}>
              <div style={{ fontSize: '1.3rem', fontWeight: 700, color: kpi.color }}>{kpi.value?.toLocaleString() ?? '—'} <span style={{ fontSize: '0.72rem', fontWeight: 400 }}>ر.س</span></div>
              <div style={{ fontSize: '0.72rem', color: '#9ca3af', marginTop: '3px' }}>{kpi.label}</div>
            </div>
          ))}
        </div>

        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '60px' }}>
            <div style={{ width: '32px', height: '32px', border: '3px solid var(--border)', borderTopColor: 'var(--primary)', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
          </div>
        ) : children}
      </div>
    </SalesContext.Provider>
  )
}
