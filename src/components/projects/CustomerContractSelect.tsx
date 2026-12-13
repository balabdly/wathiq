'use client'

import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

type ContractOption = { id: number; name: string; contract_no: string }

export default function CustomerContractSelect({ tenantId, clientId, value, onChange }: {
  tenantId: string
  clientId: string
  value: string
  onChange: (value: string) => void
}) {
  const [contracts, setContracts] = useState<ContractOption[]>([])
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    void supabase.from('framework_contracts').select('id, name, contract_no')
      .eq('tenant_id', tenantId).eq('client_id', Number(clientId))
      .order('contract_no').abortSignal(controller.signal).then(({ data, error }) => {
        if (!controller.signal.aborted) {
          setContracts(data ?? [])
          setFailed(Boolean(error))
        }
      })
    return () => controller.abort()
  }, [tenantId, clientId])

  return (
    <label className="mt-3 block">
      العقد الإطاري
      <select className="select" value={value} onChange={event => onChange(event.target.value)}>
        <option value="">بدون ربط بعقد</option>
        {value && !contracts.some(contract => String(contract.id) === value) &&
          <option value={value}>العقد المرتبط</option>}
        {contracts.map(contract => (
          <option key={contract.id} value={contract.id}>{contract.contract_no} · {contract.name}</option>
        ))}
      </select>
      {failed && <span role="alert">تعذّر تحميل عقود العميل.</span>}
    </label>
  )
}
