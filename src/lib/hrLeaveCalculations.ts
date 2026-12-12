/**
 * Annual leave accrual under Saudi Labor Law art. 109.
 * 21 days for EACH of the first five completed service years; 30 days
 * per year thereafter. Partial service years are accrued pro rata.
 * Values are calendar-day entitlements, not working-day counts.
 */
export function calcAnnualLeaveBalance(
  hireDateStr: string,
  takenDays: number,
  asOfStr = new Date().toISOString().slice(0, 10),
): { yearsOfService: number; annualEntitlement: number; totalEarned: number; balance: number } {
  const empty = { yearsOfService: 0, annualEntitlement: 21, totalEarned: 0, balance: 0 }
  if (!hireDateStr) return empty
  const hire = new Date(hireDateStr + 'T00:00:00Z')
  const asOf = new Date(asOfStr + 'T00:00:00Z')
  if (Number.isNaN(hire.getTime()) || Number.isNaN(asOf.getTime()) || asOf <= hire) return empty

  const anniversary = (years: number): Date => {
    const d = new Date(hire)
    d.setUTCFullYear(hire.getUTCFullYear() + years)
    return d
  }
  let fullYears = asOf.getUTCFullYear() - hire.getUTCFullYear()
  if (anniversary(fullYears) > asOf) fullYears--
  const yearStart = anniversary(fullYears)
  const yearEnd = anniversary(fullYears + 1)
  const fraction = (asOf.getTime() - yearStart.getTime()) /
    (yearEnd.getTime() - yearStart.getTime())
  const yearsOfService = fullYears + fraction
  const totalEarned = Math.floor(Math.min(yearsOfService, 5) * 21 +
    Math.max(yearsOfService - 5, 0) * 30)
  return {
    yearsOfService,
    annualEntitlement: yearsOfService >= 5 ? 30 : 21,
    totalEarned,
    balance: Math.max(0, totalEarned - Math.max(0, takenDays || 0)),
  }
}

type SickLeaveDates = { start_date: string; end_date: string }
const DAY_MS = 86_400_000

function calendarDay(date: string): number {
  const instant = new Date(date + 'T00:00:00Z')
  return Number.isFinite(instant.getTime()) && instant.toISOString().slice(0, 10) === date
    ? instant.getTime() / DAY_MS
    : NaN
}

function sickYearEnd(day: number): number {
  const date = new Date(day * DAY_MS)
  date.setUTCFullYear(date.getUTCFullYear() + 1)
  return date.getTime() / DAY_MS
}

/** Article 117: a sick-leave year starts on the first sick day of that year. */
export function calcSickLeavePay(
  approvedHistory: SickLeaveDates[],
  requested: SickLeaveDates,
) {
  const start = calendarDay(requested.start_date)
  const end = calendarDay(requested.end_date)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null

  const approved = approvedHistory
    .map(leave => ({ start: calendarDay(leave.start_date), end: calendarDay(leave.end_date) }))
    .filter(range => Number.isFinite(range.start) && Number.isFinite(range.end) && range.end >= range.start)
    .sort((a, b) => a.start - b.start)
  const overlaps = approved.some(range => range.start <= end && range.end >= start)

  let cycleEnd = -Infinity
  let used = 0
  let countedThrough = -Infinity
  const result = { fullPayDays: 0, threeQuarterDays: 0, unpaidDays: 0, outsideEntitlementDays: 0, overlaps }

  function countRange(first: number, last: number, isRequest: boolean) {
    let day = first
    while (day <= last) {
      if (day >= cycleEnd) {
        cycleEnd = sickYearEnd(day)
        used = 0
      }
      const length = Math.min(last + 1, cycleEnd) - day
      const total = used + length
      if (isRequest) {
        const tier = (lower: number, upper: number) =>
          Math.max(0, Math.min(total, upper) - Math.max(used, lower))
        result.fullPayDays += tier(0, 30)
        result.threeQuarterDays += tier(30, 90)
        result.unpaidDays += tier(90, 120)
        result.outsideEntitlementDays += tier(120, Infinity)
      }
      used = total
      day += length
    }
  }

  for (const range of approved) {
    if (range.start >= start) break
    const last = Math.min(range.end, start - 1)
    countRange(Math.max(range.start, countedThrough + 1), last, false)
    countedThrough = Math.max(countedThrough, last)
  }
  countRange(start, end, true)
  return result
}
