/**
 * payrollAttendance.ts — ربط الحضور بالرواتب
 */

import type { SupabaseClient } from '@supabase/supabase-js'

export const DEFAULT_WORKING_DAYS = 26

export type AttendancePayrollStats = {
  present_days: number
  absent_days: number
  leave_days: number
  overtime_hours: number
  absence_deduct: number
  overtime_pay: number
  working_days: number
  has_records: boolean
}

const PRESENT_STATUSES = new Set(['حضور', 'مأمورية', 'إجازة'])
const ABSENT_STATUSES  = new Set(['غياب'])

/** أيام العمل القياسية في الشهر (26 يوم — ممارسة سعودية شائعة) */
export function getWorkingDaysInMonth(month: number, year: number): number {
  // يمكن تخصيصه لاحقاً حسب تقويم الشركة — حالياً 26 يوم عمل
  void month; void year
  return DEFAULT_WORKING_DAYS
}

/** الراتب اليومي للخصومات */
export function dailyRate(basic: number, housing: number, transport: number, other: number, workingDays = DEFAULT_WORKING_DAYS): number {
  // For monthly-paid employees the daily wage is based on a 30-day month,
  // not the number of scheduled working days (26 was over-deducting).
  void workingDays
  return (basic + housing + transport + other) / 30
}

/** أجر الساعة الإضافية — 150% من الأجر الأساسي/ساعة */
export function overtimeHourlyRate(basic: number, housing = 0, transport = 0, other = 0): number {
  // Saudi Labor Law art. 107: ACTUAL hourly wage plus half BASIC hourly wage.
  // Ordinary fixed allowances are included in the actual hourly wage.
  const actualHourly = (basic + housing + transport + other) / 30 / 8
  const basicHourly = basic / 30 / 8
  return actualHourly + basicHourly * 0.5
}

type AttendanceRow = {
  employee_id: number
  status: string
  date?: string
  overtime_hours?: number | null
}

/** حساب إحصائيات الحضور لموظف واحد */
export function calcAttendanceStats(
  records: AttendanceRow[],
  salary: { basic: number; housing: number; transport: number; other: number },
  workingDays = DEFAULT_WORKING_DAYS,
  excusedDate?: (date: string) => boolean,
): AttendancePayrollStats {
  if (!records.length) {
    return {
      // No attendance rows means UNKNOWN attendance, never assume 26 present.
      present_days: 0,
      absent_days: 0,
      leave_days: 0,
      overtime_hours: 0,
      absence_deduct: 0,
      overtime_pay: 0,
      working_days: workingDays,
      has_records: false,
    }
  }

  let present = 0
  let absent = 0
  let leave = 0
  let overtimeHours = 0

  for (const r of records) {
    if (PRESENT_STATUSES.has(r.status)) {
      if (r.status === 'إجازة') leave++
      else present++
    } else if (ABSENT_STATUSES.has(r.status)) {
      if (r.date && excusedDate?.(r.date)) leave++
      else absent++
    }
    overtimeHours += Number(r.overtime_hours || 0)
  }

  const daily = dailyRate(salary.basic, salary.housing, salary.transport, salary.other, workingDays)
  const absenceDeduct = Math.round(daily * absent)
  const overtimePay = Math.round(overtimeHourlyRate(salary.basic, salary.housing, salary.transport, salary.other) * overtimeHours)

  return {
    present_days: present + leave,
    absent_days: absent,
    leave_days: leave,
    overtime_hours: overtimeHours,
    absence_deduct: absenceDeduct,
    overtime_pay: overtimePay,
    working_days: workingDays,
    has_records: true,
  }
}

export function getPayrollMonthDates(month: number, year: number) {
  const prefix = `${year}-${String(month).padStart(2, '0')}`
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return { start: `${prefix}-01`, end: `${prefix}-${String(lastDay).padStart(2, '0')}` }
}

type ApprovedSickLeave = { employee_id: number; start_date: string; end_date: string }

export async function fetchApprovedSickLeaveByEmployee(
  supabase: Pick<SupabaseClient, 'from'>,
  tenantId: string,
  employeeIds: number[],
  end: string,
): Promise<Record<number, ApprovedSickLeave[]>> {
  const map: Record<number, ApprovedSickLeave[]> = {}
  const pageSize = 500
  const batchSize = 100
  for (let batch = 0; batch < employeeIds.length; batch += batchSize) {
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await supabase.from('hr_leaves')
        .select('employee_id, start_date, end_date')
        .eq('tenant_id', tenantId)
        .eq('leave_type', 'مرضية')
        .eq('status', 'موافق')
        .in('employee_id', employeeIds.slice(batch, batch + batchSize))
        .lte('start_date', end)
        .order('id')
        .range(offset, offset + pageSize - 1)
        .overrideTypes<ApprovedSickLeave[], { merge: false }>()
      if (error) throw error
      for (const leave of data || []) (map[leave.employee_id] ??= []).push(leave)
      if (!data || data.length < pageSize) break
    }
  }
  return map
}

/** جلب سجلات الحضور لشهر معين وتجميعها حسب الموظف */
export async function fetchAttendanceByEmployee(
  supabase: Pick<SupabaseClient, 'from'>,
  tenantId: string,
  month: number,
  year: number
): Promise<Record<number, AttendanceRow[]>> {
  const { start, end } = getPayrollMonthDates(month, year)
  const map: Record<number, AttendanceRow[]> = {}
  const pageSize = 500
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from('hr_attendance')
      .select('employee_id, date, status, overtime_hours')
      .eq('tenant_id', tenantId)
      .gte('date', start)
      .lte('date', end)
      .order('id')
      .range(offset, offset + pageSize - 1)

    if (error) throw error
    for (const row of (data || []) as AttendanceRow[]) {
      if (!map[row.employee_id]) map[row.employee_id] = []
      map[row.employee_id].push(row)
    }
    if (!data || data.length < pageSize) break
  }
  return map
}

/** خصم الإنذارات التأديبية (أيام × الراتب اليومي) */
export function calcDisciplinaryDeduct(
  deducts: { salary_deduct_days: number }[],
  daily: number
): number {
  return Math.round(
    deducts.reduce((s, d) => s + Number(d.salary_deduct_days || 0), 0) * daily
  )
}

export type ApprovedAnnualLeave = { employee_id: number; start_date: string; end_date: string; days: number | null }

export async function fetchApprovedAnnualLeaveByEmployee(
  supabase: Pick<SupabaseClient, 'from'>,
  tenantId: string,
  employeeIds: number[],
  start: string,
  end: string,
): Promise<Record<number, ApprovedAnnualLeave[]>> {
  const byEmployee: Record<number, ApprovedAnnualLeave[]> = {}
  const pageSize = 500
  const batchSize = 100
  for (let batch = 0; batch < employeeIds.length; batch += batchSize) {
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await supabase.from('hr_leaves')
        .select('employee_id, start_date, end_date, days')
        .eq('tenant_id', tenantId).eq('leave_type', 'سنوية').in('status', ['موافق', 'معتمد'])
        .in('employee_id', employeeIds.slice(batch, batch + batchSize))
        .gte('end_date', start).lte('start_date', end)
        .order('id').range(offset, offset + pageSize - 1)
        .overrideTypes<ApprovedAnnualLeave[], { merge: false }>()
      if (error) throw error
      for (const leave of data ?? []) (byEmployee[leave.employee_id] ??= []).push(leave)
      if (!data || data.length < pageSize) break
    }
  }
  return byEmployee
}
