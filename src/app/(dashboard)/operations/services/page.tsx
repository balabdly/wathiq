'use client'

import { useEffect, useState } from 'react'
import { useStore } from '@/hooks/useStore'
import { supabase } from '@/lib/supabase'
import OperationsTeams from '../teams'

export default function ServicesPage() {
  const tenant = useStore(state => state.tenant?.id)
  return tenant ? <Services key={tenant} tenant={tenant} /> : null
}

function Services({ tenant }: { tenant: string }) {
  const [result, setResult] = useState<{ access: string | null; contracts: { id: number; label: string }[] } | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    void Promise.all([
      supabase.rpc('wathiq_operations_access', { p_tenant: tenant }).abortSignal(controller.signal),
      supabase.from('framework_contracts').select('id,name,contract_no').eq('tenant_id', tenant)
        .eq('is_active', true).order('contract_no').abortSignal(controller.signal),
    ]).then(([access, contracts]) => {
      if (controller.signal.aborted) return
      if (access.error || contracts.error) { setFailed(true); return }
      setResult({ access: access.data, contracts: contracts.data.map(c => ({ id: c.id, label: c.contract_no + ' · ' + c.name })) })
    })
    return () => controller.abort()
  }, [tenant])

  return <main className="wq-om">
    <h1>الخدمات الثابتة والتغطية</h1>
    {failed ? <p role="alert">تعذّر تحميل الخدمات والعقود.</p>
      : !result ? <p role="status">جاري التحميل…</p>
        : result.access ? <OperationsTeams tenant={tenant} edit={result.access === 'edit'} contracts={result.contracts} />
          : <p role="alert">يلزم توفر صلاحية العمليات والصيانة.</p>}
  </main>
}
