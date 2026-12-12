// src/app/(dashboard)/finance/expenses/layout.tsx
'use client'
import { useEffect, useState, useCallback } from 'react'
import { useStore } from '@/hooks/useStore'
import { supabase } from '@/lib/supabase'
import type { Account, CostCenter, Project, Vendor, Client, CashAccount } from '@/lib/expenses-types'
import { ExpensesContext } from './ExpensesContext'

export default function ExpensesLayout({ children }: { children: React.ReactNode }) {
  const scope = useStore(state => `${state.tenant?.id ?? ''}`)
  return <ScopedLayout key={scope}>{children}</ScopedLayout>
}

function ScopedLayout({ children }: { children: React.ReactNode }) {
  const { tenant } = useStore()
  const tenantId = tenant?.id

  const [accounts, setAccounts]         = useState<Account[]>([])
  const [costCenters, setCostCenters]   = useState<CostCenter[]>([])
  const [projects, setProjects]         = useState<Project[]>([])
  const [vendors, setVendors]           = useState<Vendor[]>([])
  const [clients, setClients]           = useState<Client[]>([])
  const [cashAccounts, setCashAccounts] = useState<CashAccount[]>([])
  const [loading, setLoading]           = useState(true)

  const reloadShared = useCallback(async () => {
    if (!tenantId) return
    const [accRes, ccRes, projRes, venRes, cliRes, cashRes] = await Promise.all([
      supabase.from('finance_accounts').select('id,code,name,account_type,is_parent').eq('tenant_id', tenantId).eq('is_active', true).order('code'),
      supabase.from('finance_cost_centers').select('id,code,name').eq('tenant_id', tenantId).eq('is_active', true),
      supabase.from('projects').select('id,name').eq('tenant_id', tenantId).order('name'),
      supabase.from('finance_vendors').select('id,name').eq('tenant_id', tenantId).eq('is_active', true).order('name'),
      supabase.from('finance_clients').select('id,name').eq('tenant_id', tenantId).eq('is_active', true).order('name'),
      supabase.from('finance_cash_accounts').select('id,name,account_type,account_id').eq('tenant_id', tenantId).eq('is_active', true),
    ])
    setAccounts(accRes.data || [])
    setCostCenters(ccRes.data || [])
    setProjects(projRes.data || [])
    setVendors(venRes.data || [])
    setClients(cliRes.data || [])
    setCashAccounts(cashRes.data || [])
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

  return (
    <ExpensesContext.Provider value={{ tenantId: tenant?.id || null, accounts, costCenters, projects, vendors, clients, cashAccounts, loading, reloadShared }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>

        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '60px' }}>
            <div style={{ width: '32px', height: '32px', border: '3px solid var(--border)', borderTopColor: 'var(--primary)', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
          </div>
        ) : children}
      </div>
    </ExpensesContext.Provider>
  )
}
