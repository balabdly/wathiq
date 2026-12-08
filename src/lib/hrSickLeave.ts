/**
 * Saudi Labor Law Article 117.
 *
 * The 120-day entitlement uses a one-year interval starting on the first sick
 * leave day, not a January-to-December calendar bucket. A new entitlement
 * cycle starts on the first subsequent sickness AFTER that interval expires.
 * This module calculates a preview; final payroll is still subject to
 * documentary checks, approval and an authorized server-side calculation.
 */
export type ApprovedSickLeave = {
  id?: number
  start_date: string
  end_date: string
}

export type SickLeavePayPreview = {
  fullDays: number
  threeQuarterDays: number
  unpaidDays: number
  overlappingDays: number
  totalRequestedDays: number
  breakdown: string
}

const DAY = 86_400_000
function parseDate(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Invalid sick-leave date')
  const t = Date.parse(value + 'T00:00:00Z')
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== value) {
    throw new Error('Invalid sick-leave date')
  }
  return t
}
function nextAnniversary(firstDay: number): number {
  const d = new Date(firstDay)
  d.setUTCFullYear(d.getUTCFullYear() + 1)
  return d.getTime()
}
function enumerateDays(from: string, to: string): number[] {
  const start = parseDate(from)
  const end = parseDate(to)
  if (end < start || (end - start) / DAY > 365) throw new Error('Invalid sick leave range')
  const days: number[] = []
  for (let d = start; d <= end; d += DAY) days.push(d)
  return days
}

export function calculateSickLeavePayByCycle(
  approvedLeaves: ApprovedSickLeave[],
  requestedStart: string,
  requestedEnd: string,
): SickLeavePayPreview {
  const existing = new Set<number>()
  for (const leave of approvedLeaves) {
    for (const date of enumerateDays(leave.start_date, leave.end_date)) {
      existing.add(date)
    }
  }
  const requested = enumerateDays(requestedStart, requestedEnd)
  const requestDays = new Set(requested)
  const all = Array.from(new Set([...existing, ...requested])).sort((a, b) => a - b)
  let anchor = -1
  let cycleEnd = -1
  let cycleUsed = 0
  let fullDays = 0
  let threeQuarterDays = 0
  let unpaidDays = 0
  let overlappingDays = 0

  for (const date of all) {
    if (anchor < 0 || date >= cycleEnd) {
      anchor = date
      cycleEnd = nextAnniversary(anchor)
      cycleUsed = 0
    }
    const isRequested = requestDays.has(date)
    if (isRequested && existing.has(date)) {
      overlappingDays++
    }
    cycleUsed++
    if (!isRequested) continue
    if (cycleUsed <= 30) fullDays++
    else if (cycleUsed <= 90) threeQuarterDays++
    else unpaidDays++
  }

  const parts: string[] = []
  if (fullDays) parts.push(`${fullDays} يوم بأجر كامل`)
  if (threeQuarterDays) parts.push(`${threeQuarterDays} يوم بـ 75%`)
  if (unpaidDays) parts.push(`${unpaidDays} يوم بدون أجر`)
  return {
    fullDays, threeQuarterDays, unpaidDays, overlappingDays,
    totalRequestedDays: requested.length, breakdown: parts.join(' + '),
  }
}
