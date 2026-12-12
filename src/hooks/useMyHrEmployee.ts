'use client'

import { useEffect, useState } from 'react'
import { useStore } from '@/hooks/useStore'
import { supabase } from '@/lib/supabase'
import {
  canAccessSelfService,
  resolveHrEmployeeId,
  type HrEmployeeProfile,
} from '@/lib/hrSelfService'

export function useMyHrEmployee() {
  const { tenant, currentUser } = useStore()
  const tenantId = tenant?.id
  const userId = currentUser?.id
  const linkedId = currentUser?.hr_employee_id
  const key = `${tenantId ?? ''}:${userId ?? ''}:${linkedId ?? ''}`
  const [loaded, setLoaded] = useState<{ key: string; profile: HrEmployeeProfile | null } | null>(null)
  const profile = loaded?.key === key ? loaded.profile : null
  const loading = Boolean(tenantId && userId && loaded?.key !== key)

  useEffect(() => {
    if (!tenantId || !userId) return
    let current = true
    void supabase.from('hr_employees')
      .select('id, employee_id, name, job_title, department, hire_date, direct_manager')
      .eq('tenant_id', tenantId)
      .eq('is_active', true)
      .overrideTypes<HrEmployeeProfile[], { merge: false }>()
      .then(({ data }) => {
        if (!current) return
        const employees = data || []
        const hrId = resolveHrEmployeeId({ id: userId, hr_employee_id: linkedId }, employees)
        setLoaded({ key, profile: employees.find(employee => employee.id === hrId) ?? null })
      })
    return () => { current = false }
  }, [tenantId, userId, linkedId, key])

  const hrEmployeeId = profile?.id ?? null
  const allowed = canAccessSelfService(currentUser?.permissions, hrEmployeeId, currentUser?.role)

  return {
    profile,
    hrEmployeeId,
    allowed,
    loading,
    currentUser,
    tenant,
  }
}
