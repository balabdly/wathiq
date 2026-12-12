export const JOINING_METHODS = ['توظيف محلي مباشر', 'نقل خدمات', 'استقدام بتأشيرة عمل جديدة'] as const

export function isRecruitmentEmail(value: string) {
  const email = value.trim()
  return email.length <= 254 && /^[^\s@<>",;:?&#]+@[^\s@<>",;:?&#]+\.[^\s@<>",;:?&#]+$/.test(email)
}

export function createOfferEmailLink(email: string, candidate: string, job: string, company: string) {
  if (!isRecruitmentEmail(email)) return null
  const subject = `عرض وظيفي — ${job}`
  const body = `السلام عليكم ${candidate}،\n\nنرفق لكم العرض الوظيفي من ${company} لشغل وظيفة ${job}. نرجو مراجعة العرض والرد قبل آخر موعد للقبول الموضح في الملف.\n\nمع التحية،\nالموارد البشرية`
  const address = encodeURIComponent(email.trim()).replace('%40', '@')
  return `mailto:${address}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

export function getPrintableCompanyLogo(value?: string | null) {
  if (!value) return null
  try {
    const url = new URL(value)
    return ['https:', 'http:'].includes(url.protocol) ? url.href : null
  } catch {
    return null
  }
}
