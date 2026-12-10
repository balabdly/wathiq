'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { supabase } from '@/lib/supabase'

type Team = { id: number; name: string; fixed_amount: number }
type Option = { id: number; label: string }
type Assignment = { id: number; team_id: number; employee_id: number | null; vehicle_id: number | null; starts_on: string; ends_on: string | null }
type Margin = { payroll: number; fleet: number; direct: number; missingPayrollMonths: number; amount: number; margin: number }
const money = new Intl.NumberFormat('ar-SA', { style: 'currency', currency: 'SAR' })

export default function OperationsTeams({ tenant, edit }: { tenant: string; edit: boolean }) {
  const [teams, setTeams] = useState<Team[]>([])
  const [assignments, setAssignments] = useState<Assignment[]>([])
  const [options, setOptions] = useState<{ employees: Option[]; vehicles: Option[] }>({ employees: [], vehicles: [] })
  const [selected, setSelected] = useState('')
  const [kind, setKind] = useState<'employee' | 'vehicle'>('employee')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    const [teamList, assignmentList, lookup] = await Promise.all([
      supabase.from('operations_teams').select('id,name,fixed_amount').eq('tenant_id', tenant).order('name'),
      supabase.from('operations_team_assignments').select('*').eq('tenant_id', tenant).order('starts_on'),
      supabase.rpc('wathiq_operations_team_options', { p_tenant: tenant }),
    ])
    if (teamList.error || assignmentList.error || lookup.error) setError('تعذر تحميل فرق الصيانة.')
    else {
      setTeams(teamList.data)
      setAssignments(assignmentList.data)
      setOptions(lookup.data)
    }
  }, [tenant])
  useEffect(() => {
    const timer = window.setTimeout(() => { void load() }, 0)
    return () => window.clearTimeout(timer)
  }, [load])

  async function save(event: FormEvent<HTMLFormElement>, action: string) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    setBusy(true)
    setError('')
    const result = await supabase.rpc('wathiq_operations_team_change', {
      p_tenant: tenant, p_action: action, p_team: selected ? Number(selected) : null,
      p_data: Object.fromEntries(new FormData(form)),
    })
    if (result.error) setError('تعذر حفظ الفريق أو التخصيص. تحقق من التواريخ ومن عدم تداخل الفترات.')
    else {
      form.reset()
      if (action === 'create') setSelected(String(result.data))
      await load()
    }
    setBusy(false)
  }

  return <details className="wq-om-panel">
    <summary>فرق الصيانة الثابتة</summary>
    {error && <p role="alert">{error}</p>}
    {edit && <form className="wq-om-fields" onSubmit={event => void save(event, 'create')}>
      <label>اسم الفريق<input className="wq-om-input" name="name" maxLength={150} required /></label>
      <label>المبلغ الثابت لكل فترة<input className="wq-om-input" name="amount" type="number" min=".01" step=".01" required /></label>
      <button className="btn btn-primary" disabled={busy}>إضافة فريق</button>
    </form>}
    <label>الفريق<select className="wq-om-input" value={selected} onChange={event => setSelected(event.target.value)}>
      <option value="">اختر الفريق</option>
      {teams.map(team => <option key={team.id} value={team.id}>{team.name} · {money.format(team.fixed_amount)}</option>)}
    </select></label>
    {selected && <>
      {edit && <form className="wq-om-fields" onSubmit={event => void save(event, 'assign')}>
        <label>نوع التخصيص<select className="wq-om-input" value={kind} onChange={event => setKind(event.target.value === 'vehicle' ? 'vehicle' : 'employee')}>
          <option value="employee">موظف</option><option value="vehicle">مركبة</option>
        </select></label>
        <label>{kind === 'employee' ? 'الموظف' : 'المركبة'}<select key={kind} className="wq-om-input" name={kind} required>
          <option value="">اختر</option>
          {(kind === 'employee' ? options.employees : options.vehicles).map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select></label>
        <label>بداية التخصيص<input className="wq-om-input" name="start" type="date" required /></label>
        <label>نهاية التخصيص (اختياري)<input className="wq-om-input" name="end" type="date" /></label>
        <button className="btn btn-secondary" disabled={busy}>حفظ التخصيص</button>
      </form>}
      {assignments.filter(item => String(item.team_id) === selected).map(item => <div key={item.id} className="wq-om-panel">
        {(item.employee_id ? options.employees : options.vehicles).find(option => option.id === (item.employee_id ?? item.vehicle_id))?.label}
        {' · '}{item.starts_on} — {item.ends_on ?? 'مستمر'}
        {edit && !item.ends_on && <form className="wq-om-actions" onSubmit={event => void save(event, 'end_assignment')}>
          <input type="hidden" name="assignment" value={item.id} />
          <label>تاريخ إنهاء التخصيص<input className="wq-om-input" name="end" type="date" min={item.starts_on} required /></label>
          <button className="btn btn-secondary" disabled={busy}>إنهاء التخصيص</button>
        </form>}
      </div>)}
    </>}
  </details>
}

export function TeamPeriod({ tenant, orderId, edit, finance, teamId, periodStart, periodEnd, onChange }: {
  tenant: string; orderId: number; edit: boolean; finance: boolean; teamId: number | null
  periodStart: string | null; periodEnd: string | null; onChange: () => Promise<void>
}) {
  const [teams, setTeams] = useState<Team[]>([])
  const [margin, setMargin] = useState<Margin | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let active = true
    void supabase.from('operations_teams').select('id,name,fixed_amount').eq('tenant_id', tenant).order('name').then(result => {
      if (active && !result.error) setTeams(result.data)
    })
    return () => { active = false }
  }, [tenant])

  async function link(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    const data = new FormData(event.currentTarget)
    const result = await supabase.rpc('wathiq_operations_team_change', {
      p_tenant: tenant, p_action: 'link_period', p_team: Number(data.get('team')),
      p_data: { order: orderId, start: data.get('start'), end: data.get('end') },
    })
    if (result.error) setError('تعذر ربط الفترة. تحقق من حالة التكليف ومن عدم تداخل الفترات.')
    else {
      setMargin(null)
      await onChange()
    }
    setBusy(false)
  }

  async function calculate() {
    const result = await supabase.rpc('wathiq_operations_team_margin', { p_tenant: tenant, p_order: orderId })
    if (result.error) setError('تعذر تحميل هامش الفريق لهذه الفترة.')
    else setMargin(result.data)
  }

  if (!teamId && (!edit || !teams.length)) return null
  return <section>
    <h3>مستحقات فريق الصيانة الثابت</h3>
    {error && <p role="alert">{error}</p>}
    {teamId && <p>{teams.find(team => team.id === teamId)?.name} · {periodStart} — {periodEnd}</p>}
    {edit && <form className="wq-om-fields" onSubmit={event => void link(event)}>
      <label>الفريق<select className="wq-om-input" name="team" defaultValue={teamId ?? ''} required>
        <option value="" disabled>اختر الفريق</option>
        {teams.filter(team => !teamId || team.id === teamId).map(team => <option key={team.id} value={team.id}>{team.name}</option>)}
      </select></label>
      <label>بداية الفترة<input className="wq-om-input" type="date" name="start" defaultValue={periodStart ?? ''} required /></label>
      <label>نهاية الفترة<input className="wq-om-input" type="date" name="end" defaultValue={periodEnd ?? ''} required /></label>
      <button className="btn btn-secondary" disabled={busy}>ربط الفترة بالتكليف</button>
    </form>}
    {teamId && finance && <button type="button" className="btn btn-secondary" onClick={() => void calculate()}>عرض تكاليف الفترة</button>}
    {margin && <dl className="wq-om-fields">
      <div><dt>قيمة التكليف</dt><dd>{money.format(margin.amount)}</dd></div>
      <div><dt>الرواتب الإجمالية المعتمدة</dt><dd>{money.format(margin.payroll)}</dd></div>
      <div><dt>وقود وصيانة المركبات</dt><dd>{money.format(margin.fleet)}</dd></div>
      <div><dt>مصروفات التكليف المرتبطة</dt><dd>{money.format(margin.direct)}</dd></div>
      <div><dt>الهامش على التكاليف المسجلة</dt><dd>{money.format(margin.margin)}</dd></div>
      {margin.missingPayrollMonths > 0 && <div><dt>مسيرات موظفين غير متوفرة للفترة</dt><dd>{margin.missingPayrollMonths}</dd></div>}
    </dl>}
  </section>
}
