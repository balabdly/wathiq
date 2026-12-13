import { escapeHtml } from './escape-html'

export type PayslipAmounts = {
  basic_salary: number | null; housing_allow: number | null; transport_allow: number | null
  other_allow: number | null; overtime_pay: number | null; bonuses: number | null
  gosi_deduction: number | null; absence_deduct: number | null; other_deduct: number | null
  gross_salary: number | null; net_salary: number | null
}

export function payslipHtml(company: { name: string; logo_url?: string }, employee: string,
  period: string, status: string, amounts: PayslipAmounts) {
  const logo = company.logo_url && (/^https:\/\//i.test(company.logo_url)
    || /^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(company.logo_url))
    ? `<img src="${escapeHtml(company.logo_url)}" alt="شعار الشركة" referrerpolicy="no-referrer">` : ''
  const money = new Intl.NumberFormat('ar-SA', { style: 'currency', currency: 'SAR' })
  const items: [string, number | null][] = [
    ['الراتب الأساسي', amounts.basic_salary], ['بدل السكن', amounts.housing_allow],
    ['بدل النقل', amounts.transport_allow], ['بدلات أخرى', amounts.other_allow],
    ['العمل الإضافي', amounts.overtime_pay], ['المكافآت', amounts.bonuses],
    ['الإجمالي', amounts.gross_salary], ['استقطاع التأمينات', amounts.gosi_deduction],
    ['خصم الغياب', amounts.absence_deduct], ['استقطاعات أخرى', amounts.other_deduct],
    ['صافي الراتب', amounts.net_salary],
  ]
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
    <meta name="referrer" content="no-referrer"><title>كشف راتب ${escapeHtml(period)}</title>
    <style>
    body{font:15px Arial,sans-serif;color:#172032;margin:40px auto;padding:0 20px;max-width:680px}
    header{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #234d92;padding-bottom:14px}
    img{max-width:160px;max-height:65px} table{border-collapse:collapse;width:100%}
    td,th{text-align:right;border-bottom:1px solid #e2e8f0;padding:10px} tr:last-child{font-weight:bold}
    </style></head><body><header><strong>${escapeHtml(company.name)}</strong>${logo}</header>
    <h1>كشف راتب</h1><p>${escapeHtml(employee)} · ${escapeHtml(period)} · ${escapeHtml(status)}</p>
    <table><thead><tr><th>البند</th><th>المبلغ</th></tr></thead><tbody>
    ${items.map(([label, amount]) => `<tr><td>${label}</td><td>${amount == null ? '—' : money.format(amount)}</td></tr>`).join('')}
    </tbody></table></body></html>`
}

export function openPayslipPreview(html: string) {
  const preview = window.open('', '_blank')
  if (!preview) return false
  preview.opener = null
  preview.document.write(html)
  preview.document.close()
  const print = preview.document.createElement('button')
  print.textContent = 'طباعة أو حفظ PDF'
  print.style.cssText = 'margin-top:18px;padding:8px 12px;cursor:pointer'
  print.addEventListener('click', () => preview.print())
  const css = preview.document.createElement('style')
  css.textContent = '@media print {button{display:none}}'
  preview.document.head.append(css)
  preview.document.body.append(print)
  return true
}
