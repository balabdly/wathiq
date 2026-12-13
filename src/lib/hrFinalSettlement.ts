import { calcAnnualLeaveBalance } from './hrLeaveCalculations'
import type { ApprovedAnnualLeave } from './payrollAttendance'

const DAY_MS = 86_400_000

function day(date: string) {
  const parsed = new Date(`${date}T00:00:00Z`)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date
    ? parsed.getTime() : NaN
}

export function getFinalSalaryDays(hireDate: string, lastWorkingDay: string) {
  const hire = day(hireDate)
  const last = day(lastWorkingDay)
  if (!Number.isFinite(hire) || !Number.isFinite(last) || last < hire) return null
  const date = new Date(last)
  const monthStart = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)
  const monthEnd = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)
  if (hire <= monthStart && last === monthEnd) return 30
  return Math.min(30, (last - Math.max(monthStart, hire)) / DAY_MS + 1)
}

type SettlementAmounts = { error: string } | {
  salaryDays: number; salary: number; leaveBalance: number; leaveCompensation: number; total: number
}

export function calculateSettlementAmounts({
  hireDate, lastWorkingDay, monthlyWage, gratuity, payrollStatuses, annualLeaves,
}: {
  hireDate: string; lastWorkingDay: string; monthlyWage: number; gratuity: number;
  payrollStatuses: (string | null)[]; annualLeaves: ApprovedAnnualLeave[]
}): SettlementAmounts {
  const days = getFinalSalaryDays(hireDate, lastWorkingDay)
  if (days === null || !Number.isFinite(monthlyWage) || !Number.isFinite(gratuity) || monthlyWage < 0 || gratuity < 0) {
    return { error: 'بيانات تاريخ الخدمة أو الأجر غير مكتملة' }
  }
  if (payrollStatuses.some(status => status !== 'مدفوع')) {
    return { error: 'يوجد مسير غير مدفوع لآخر شهر. راجع المسير قبل إنشاء التسوية لتجنب تكرار صرف الراتب.' }
  }

  const hire = day(hireDate)
  const last = day(lastWorkingDay)
  let taken = 0
  for (const leave of annualLeaves) {
    const start = day(leave.start_date)
    const end = day(leave.end_date)
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
      return { error: 'تعذر احتساب الرصيد بسبب تواريخ إجازة سنوية غير صحيحة' }
    }
    const overlappingDays = Math.max(0, (Math.min(end, last) - Math.max(start, hire)) / DAY_MS + 1)
    taken += Math.min(overlappingDays, leave.days === null ? overlappingDays : Math.max(0, leave.days))
  }

  const salaryDays = payrollStatuses.length === 0 ? days : 0
  const salary = Math.round(monthlyWage / 30 * salaryDays * 100) / 100
  const leaveBalance = calcAnnualLeaveBalance(hireDate, taken, lastWorkingDay).balance
  const leaveCompensation = Math.round(monthlyWage / 30 * leaveBalance * 100) / 100
  const total = Math.round((gratuity + salary + leaveCompensation) * 100) / 100
  return { salaryDays, salary, leaveBalance, leaveCompensation, total }
}
