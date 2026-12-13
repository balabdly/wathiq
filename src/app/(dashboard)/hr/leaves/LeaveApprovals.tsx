'use client'

import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { supabase } from '@/lib/supabase'
import { saudiCalendarToday } from '@/lib/hrRecruitment'

type Stage = 'direct' | 'department'
type Review = {
  id: number; employee_name: string; leave_type: string; start_date: string
  end_date: string; days: number; reason: string | null; stage: Stage; delegated: boolean
}
type Delegation = {
  id: number; delegate_name: string; stage: Stage; leave_type: string
  starts_on: string; ends_on: string; revoked_at: string | null
}

const stages: Record<Stage, string> = { direct: 'المدير المباشر', department: 'مدير الإدارة' }

export function LeaveApprovals({ tenantId, actorId, names, leaveTypes, revision, onDecision }: {
  tenantId: string; actorId: number; names: Record<number, string>; leaveTypes: string[]; revision: number; onDecision: () => void
}) {
  const [inbox, setInbox] = useState<Review[]>([])
  const [delegations, setDelegations] = useState<Delegation[]>([])
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [delegate, setDelegate] = useState('')
  const [stage, setStage] = useState<Stage>('direct')
  const [leaveType, setLeaveType] = useState('')
  const [startsOn, setStartsOn] = useState(saudiCalendarToday)
  const [endsOn, setEndsOn] = useState('')

  const load = useCallback(async (isCurrent: () => boolean = () => true) => {
    const [reviews, grants] = await Promise.all([
      supabase.rpc('wathiq_leave_inbox', { p_tenant: tenantId }).overrideTypes<Review[], { merge: false }>(),
      supabase.rpc('wathiq_leave_delegations', { p_tenant: tenantId }).overrideTypes<Delegation[], { merge: false }>(),
    ])
    if (!isCurrent()) return
    setLoadError(Boolean(reviews.error || grants.error))
    setInbox(Array.isArray(reviews.data) ? reviews.data : [])
    setDelegations(Array.isArray(grants.data) ? grants.data : [])
  }, [tenantId])

  useEffect(() => {
    let current = true
    const refresh = () => { void load(() => current) }
    const timer = window.setTimeout(refresh, 0)
    window.addEventListener('focus', refresh)
    return () => {
      current = false
      window.clearTimeout(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [load, revision])

  async function decide(request: Review, decision: 'approve' | 'reject') {
    setBusy(true)
    try {
      const { error } = await supabase.rpc('wathiq_decide_leave', {
        p_tenant: tenantId, p_leave: request.id, p_stage: request.stage, p_decision: decision,
      })
      if (error) toast.error('تعذر تسجيل القرار. تحقق من أن الطلب ما زال ضمن صلاحياتك.')
      else {
        toast.success('تم تسجيل القرار')
        onDecision()
      }
      await load()
    } finally {
      setBusy(false)
    }
  }

  async function saveDelegation(revoke?: number) {
    setBusy(true)
    try {
      const { error } = await supabase.rpc('wathiq_set_leave_delegation', {
        p_tenant: tenantId, p_delegate: revoke ? null : Number(delegate), p_stage: revoke ? null : stage,
        p_leave_type: revoke ? null : leaveType, p_starts_on: revoke ? null : startsOn,
        p_ends_on: revoke ? null : endsOn, p_revoke: revoke ?? null,
      })
      if (error) toast.error('تعذر حفظ التفويض. تحقق من صلاحيتك والموظف والمدة.')
      else {
        toast.success(revoke ? 'تم إلغاء التفويض' : 'تم حفظ التفويض')
        setDelegate('')
        setEndsOn('')
        await load()
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">طلبات بانتظار قراري {inbox.length > 0 && `(${inbox.length})`}</h2>
        <div className="flex gap-2">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()}>تحديث</button>
          <button type="button" className="btn btn-ghost btn-sm" aria-expanded={open} onClick={() => setOpen(!open)}>تفويض الاعتماد</button>
        </div>
      </div>
      {loadError ? <p role="alert">تعذر تحميل طلبات الاعتماد والتفويضات.</p>
        : inbox.length === 0 ? <p className="text-sm text-gray-500">لا توجد طلبات بانتظار قرارك.</p>
        : inbox.map(request => (
          <div key={request.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 pt-3">
            <div>
              <p className="font-medium">{request.employee_name} · {request.leave_type}</p>
              <p className="text-sm text-gray-500">
                {request.start_date} إلى {request.end_date} · {request.days} يوم · {stages[request.stage]}{request.delegated ? ' · بالتفويض' : ''}
              </p>
              {request.reason && <p className="text-sm">{request.reason}</p>}
            </div>
            <div className="flex gap-2">
              <button type="button" disabled={busy} className="btn btn-primary btn-sm" onClick={() => void decide(request, 'approve')}>موافقة</button>
              <button type="button" disabled={busy} className="btn btn-ghost btn-sm" onClick={() => void decide(request, 'reject')}>رفض</button>
            </div>
          </div>
        ))}
      {open && (
        <div className="space-y-3 border-t border-gray-200 pt-3">
          <form className="grid grid-cols-1 items-end gap-2 sm:grid-cols-3" onSubmit={e => { e.preventDefault(); void saveDelegation() }}>
            <div><label htmlFor="leave-delegate">المفوّض</label><select id="leave-delegate" className="select" required value={delegate} onChange={e => setDelegate(e.target.value)}>
              <option value="">اختر موظفًا</option>
              {Object.entries(names).filter(([id]) => Number(id) !== actorId).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select></div>
            <div><label htmlFor="leave-delegation-stage">مرحلة الاعتماد</label><select id="leave-delegation-stage" className="select" value={stage} onChange={e => setStage(e.target.value as Stage)}>
              <option value="direct">{stages.direct}</option><option value="department">{stages.department}</option>
            </select></div>
            <div><label htmlFor="leave-delegation-type">نوع الإجازة</label><select id="leave-delegation-type" className="select" value={leaveType} required onChange={e => setLeaveType(e.target.value)}>
              <option value="">اختر النوع</option>
              {leaveTypes.map(type => <option key={type}>{type}</option>)}
            </select></div>
            <label>بداية التفويض<input className="input" type="date" required value={startsOn} onChange={e => setStartsOn(e.target.value)} /></label>
            <label>نهاية التفويض<input className="input" type="date" required min={startsOn} value={endsOn} onChange={e => setEndsOn(e.target.value)} /></label>
            <button type="submit" disabled={busy} className="btn btn-primary">حفظ التفويض</button>
          </form>
          {delegations.map(grant => (
            <div key={grant.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 pt-2">
              <span>{grant.delegate_name} · {stages[grant.stage]} · {grant.leave_type} · {grant.starts_on} إلى {grant.ends_on}</span>
              {grant.revoked_at ? <span>ملغى</span> : grant.ends_on < saudiCalendarToday() ? <span>منتهٍ</span>
                : <button type="button" disabled={busy} className="btn btn-ghost btn-sm" onClick={() => void saveDelegation(grant.id)}>إلغاء التفويض</button>}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
