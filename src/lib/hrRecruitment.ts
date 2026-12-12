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

export type AcceptedHireOffer = {
  id: number
  tenant_id: string
  candidate_name: string
  candidate_email?: string | null
  candidate_phone?: string | null
  job_title: string
  department: string | null
  start_date: string | null
  contract_type: string | null
  basic_salary: number
  housing_allow: number
  transport_allow: number
  other_allow: number
}

export function hireFieldsFromOffer(offer?: AcceptedHireOffer | null) {
  return {
    email: offer?.candidate_email ?? '',
    mobile: offer?.candidate_phone ?? '',
    hire_date: offer?.start_date ?? '',
    contract_type: offer?.contract_type || 'دوام كامل',
    job_title: offer?.job_title ?? '',
    department: offer?.department ?? '',
    basic_salary: offer ? String(offer.basic_salary ?? 0) : '',
    housing_allow: offer ? String(offer.housing_allow ?? 0) : '',
    transport_allow: offer ? String(offer.transport_allow ?? 0) : '',
    other_allow: offer ? String(offer.other_allow ?? 0) : '',
  }
}
