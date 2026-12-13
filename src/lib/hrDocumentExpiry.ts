const DAY_MS = 86_400_000
export const DEFAULT_DOCUMENT_NOTICE_DAYS = 60

export function documentDaysRemaining(expiryDate: string | null | undefined, today: string) {
  if (!expiryDate) return null
  const days = (Date.parse(expiryDate) - Date.parse(today)) / DAY_MS
  return Number.isFinite(days) ? days : null
}

export function documentAlertLevel(days: number | null, noticeDays = DEFAULT_DOCUMENT_NOTICE_DAYS) {
  if (days === null) return 'none'
  if (days < 0) return 'expired'
  if (days > noticeDays) return 'none'
  if (days <= 3) return 'urgent'
  if (days <= 10) return 'critical'
  if (days <= 30) return 'warning'
  return 'early'
}
