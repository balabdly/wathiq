'use client'

import { useEffect, useState } from 'react'
import { useStore } from '@/hooks/useStore'
import { supabase } from '@/lib/supabase'
import Terminations, { type TerminationEmployee } from '../components/Terminations'

export default function TerminationsPage() {
  const tenantId = useStore(state => state.tenant?.id)
  return tenantId ? <TenantTerminations key={tenantId} tenantId={tenantId} /> : null
}

function TenantTerminations({ tenantId }: { tenantId: string }) {
  const role = useStore(state => state.currentUser?.role)
  const canFinalize = role === 'مدير عام' || role === 'مدير الموارد البشرية'
  const [result, setResult] = useState<{ employees: TerminationEmployee[]; failed: boolean } | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    void supabase.from('hr_employees')
      .select('id, employee_id, name, job_title, department, nationality, is_active, hire_date, basic_salary, housing_allow, transport_allow, other_allow')
      .eq('tenant_id', tenantId)
      .order('employee_number').abortSignal(controller.signal)
      .overrideTypes<TerminationEmployee[], { merge: false }>()
      .then(({ data, error }) => {
        if (!controller.signal.aborted) setResult({ employees: data ?? [], failed: Boolean(error) })
      })
    return () => controller.abort()
  }, [tenantId])

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">إنهاء الخدمة</h1>
      {result === null ? <p role="status">جاري تحميل الموظفين…</p>
        : result.failed ? <p role="alert" className="card p-4">تعذّر تحميل الموظفين. أعد تحميل الصفحة للمحاولة مجددًا.</p>
          : <Terminations tenantId={tenantId} hrEmployees={result.employees} canFinalize={canFinalize} />}
    </div>
  )
}
