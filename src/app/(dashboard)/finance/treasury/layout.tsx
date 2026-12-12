// src/app/(dashboard)/finance/treasury/layout.tsx
'use client'
import { useEffect, useState, useCallback } from 'react'
import { useStore } from '@/hooks/useStore'
import { supabase } from '@/lib/supabase'
import type { CashAccount, Custody, Project, Employee } from '@/lib/treasury-types'
import { TreasuryContext } from './TreasuryContext'

export default function TreasuryLayout({ children }: { children: React.ReactNode }) {
  const scope = useStore(state => `${state.tenant?.id ?? ''}`)
  return <ScopedLayout key={scope}>{children}</ScopedLayout>
}

function ScopedLayout({ children }: { children: React.ReactNode }) {
  const { tenant } = useStore()
  const tenantId = tenant?.id

  const [cashAccounts, setCashAccounts] = useState<CashAccount[]>([])
  const [custodies, setCustodies]       = useState<Custody[]>([])
  const [employees, setEmployees]       = useState<Employee[]>([])
  const [projects, setProjects]         = useState<Project[]>([])
  const [loading, setLoading]           = useState(true)

  const reloadAll = useCallback(async () => {
    if (!tenantId) return
    setLoading(true)
    const [balRes, cusRes, caRes, projRes, empRes] = await Promise.all([
      supabase.rpc('get_cash_account_balances', { p_tenant_id: tenantId }),
      supabase.from('finance_employee_custody').select('*, project:projects(name)').eq('tenant_id', tenantId).order('custody_date', { ascending: false }),
      supabase.from('finance_cash_accounts').select('*').eq('tenant_id', tenantId).order('is_active', { ascending: false }).order('name'),
      supabase.from('projects').select('id,name').eq('tenant_id', tenantId).order('name'),
      supabase.from('hr_employees').select('id, employee_id, employee:employees!hr_employees_employee_id_fkey(name)').eq('tenant_id', tenantId).eq('is_active', true)
        .overrideTypes<{ id: number; employee: { name: string } | { name: string }[] | null }[], { merge: false }>(),
    ])
    setCustodies(cusRes.data || [])
    // ══ الرصيد من دفتر الأستاذ (القيود المعتمدة) — مصدر الحقيقة الوحيد ══
    // أي صرف/قبض من أي صفحة (مشتريات، مصروفات، تحصيل، تحويلات...) ينشئ قيداً
    // فينعكس تلقائياً على الرصيد هنا — بدون الاعتماد على سجلات finance_treasury
    const balMap = new Map<number, number>(
      ((balRes.data || []) as { cash_account_id: number | string; ledger_balance: number | string | null }[]).map(b => [Number(b.cash_account_id), Number(b.ledger_balance)])
    )
    const caData = (caRes.data || []).map((ca: CashAccount) => ({ ...ca, balance: balMap.get(ca.id) ?? 0 }))
    setCashAccounts(caData)
    setProjects(projRes.data || [])
    setEmployees((empRes.data || []).map((e) => ({
      id: e.id,
      name: Array.isArray(e.employee) ? e.employee[0]?.name : e.employee?.name || '—',
    })).filter((e) => e.name !== '—'))
    setLoading(false)
  }, [tenantId])

  useEffect(() => {
    if (!tenantId) return
    const timer = window.setTimeout(() => { void reloadAll() }, 0)
    return () => { window.clearTimeout(timer) }
  }, [tenantId, reloadAll])

  const netBalance    = cashAccounts.reduce((s, a) => s + (a.balance || 0), 0)
  const openCustodies = custodies.filter(c => c.status === 'مفتوحة').reduce((s, c) => s + Number(c.amount) - Number(c.settled_amount), 0)

  return (
    <TreasuryContext.Provider value={{ tenantId: tenant?.id || null, cashAccounts, employees, projects, loading, reloadAll }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>

        {/* KPIs */}
        <div className="wq-finance-kpis">
          {[
            { label: 'الرصيد الإجمالي',     value: netBalance.toLocaleString(),   color: 'white',   bg: 'linear-gradient(135deg, #1a56db, #3b82f6)' },
            { label: 'عدد الحسابات',        value: String(cashAccounts.length),   color: '#1a56db', bg: '#eff6ff' },
            { label: 'عهد مفتوحة (ر.س)',   value: openCustodies.toLocaleString(), color: '#e6820a', bg: '#fffbeb' },
            { label: 'عدد العهد المفتوحة', value: String(custodies.filter(c => c.status === 'مفتوحة').length), color: '#e6820a', bg: '#fffbeb' },
          ].map(kpi => (
            <div key={kpi.label} className="card" style={{ padding: '16px', background: kpi.bg }}>
              <div style={{ fontSize: '1.3rem', fontWeight: 700, color: kpi.color }}>{kpi.value}</div>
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
    </TreasuryContext.Provider>
  )
}
