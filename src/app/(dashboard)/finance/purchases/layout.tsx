// src/app/(dashboard)/finance/purchases/layout.tsx
'use client'
import SummaryCards from '@/components/ui/SummaryCards'
import { useEffect, useState, useCallback, useRef } from 'react'
import { usePathname } from 'next/navigation'
import { useStore } from '@/hooks/useStore'
import { supabase } from '@/lib/supabase'
import type { Vendor, Project, Warehouse } from '@/lib/purchases-types'
import { PurchasesContext } from './PurchasesContext'

// ملاحظة: usePurchases وتعريف Context انتقلا لملف PurchasesContext.tsx منفصل
// لأن ملفات layout.tsx في Next.js App Router تسمح فقط بصادرة المكوّن الافتراضي
// (تصدير named export مثل usePurchases من نفس layout.tsx يكسر البناء)

export default function PurchasesLayout({ children }: { children: React.ReactNode }) {
  const scope = useStore(state => `${state.tenant?.id ?? ''}`)
  return <ScopedLayout key={scope}>{children}</ScopedLayout>
}

function ScopedLayout({ children }: { children: React.ReactNode }) {
  const { tenant } = useStore()
  const tenantId = tenant?.id
  const pathname = usePathname()
  const lastKpiLoadedAt = useRef(0)

  const [vendors, setVendors]       = useState<Vendor[]>([])
  const [projects, setProjects]     = useState<Project[]>([])
  const [warehouses, setWarehouses] = useState<Warehouse[]>([])
  const [loading, setLoading]       = useState(true)

  // ══ بطاقات KPI — استعلام مجمّع خفيف مستقل عن ترقيم الجداول (يعطي الإجمالي الحقيقي دائماً) ══
  const [kpis, setKpis] = useState<{ totalPO: number, totalInv: number, totalDue: number } | null>(null)

  const reloadShared = useCallback(async () => {
    if (!tenantId) return
    const [venRes, projRes, whRes] = await Promise.all([
      supabase.from('finance_vendors').select('*').eq('tenant_id', tenantId).order('name'),
      supabase.from('projects').select('id, name').eq('tenant_id', tenantId).order('name'),
      supabase.from('warehouses').select('id, name, wh_type').eq('tenant_id', tenantId),
    ])
    setVendors(venRes.data || [])
    setProjects(projRes.data || [])
    setWarehouses(whRes.data || [])
  }, [tenantId])

  const reloadKpis = useCallback(async () => {
    if (!tenantId) return
    const [poRes, invRes] = await Promise.all([
      supabase.from('finance_purchase_orders').select('total_amount').eq('tenant_id', tenantId),
      supabase.from('finance_vendor_invoices').select('total_amount, status').eq('tenant_id', tenantId),
    ])
    if (poRes.error || invRes.error) return
    const totalPO  = (poRes.data || []).reduce((s, p) => s + Number(p.total_amount), 0)
    const invData  = invRes.data || []
    const totalInv = invData.reduce((s, i) => s + Number(i.total_amount), 0)
    const totalDue = invData.filter((i) => i.status !== 'مدفوعة' && i.status !== 'ملغاة' && i.status !== 'مرتجعة').reduce((s, i) => s + Number(i.total_amount), 0)
    lastKpiLoadedAt.current = Date.now()
    setKpis({ totalPO, totalInv, totalDue })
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
    <PurchasesContext.Provider value={{ tenantId: tenant?.id || null, vendors, projects, warehouses, loading, reloadShared, reloadKpis }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>

        {/* ══ بطاقات KPI — إجمالي حقيقي بغض النظر عن الترقيم ══ */}
        {(pathname === '/finance/purchases/orders' || pathname === '/finance/purchases/invoices') && <SummaryCards busy={kpis === null} metrics={[
          { label: 'إجمالي أوامر الشراء', value: kpis?.totalPO, unit: 'ر.س' },
          { label: 'إجمالي فواتير الموردين', value: kpis?.totalInv, unit: 'ر.س' },
          { label: 'المستحق للموردين', value: kpis?.totalDue, unit: 'ر.س', tone: kpis && kpis.totalDue > 0 ? 'warning' : undefined },
        ]} />}

        {/* ══ محتوى التبويب الحالي ══ */}
        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '60px' }}>
            <div style={{ width: '32px', height: '32px', border: '3px solid var(--border)', borderTopColor: 'var(--primary)', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
          </div>
        ) : children}
      </div>
    </PurchasesContext.Provider>
  )
}
