import { escapeHtml } from './escape-html'

type PrintStyle = { template?: string; primary_color?: string; header_text?: string; footer_text?: string; show_logo?: boolean }

export type LetterStyle = {
  name?: string; logo?: string; cr?: string; phone?: string; address?: string
  signer?: string; signer_title?: string; signature?: string; stamp?: string
  print?: PrintStyle & { doc_types?: Record<string, string>; letter_override?: PrintStyle }
}

export type LetterContent = { body: string | null; style: LetterStyle | null; issued_at: string | null; reference: string | null }

export function renderCorrespondenceLetter(letter: LetterContent, subject: string, recipient: string | null, date: string) {
  const e = escapeHtml
  const identity = letter.style ?? {}
  const settings = { ...identity.print, ...identity.print?.letter_override }
  const template = identity.print?.letter_override?.template ?? settings.doc_types?.letter ?? settings.template
  const accent = /^#[a-f\d]{6}$/i.test(settings?.primary_color ?? '') ? settings?.primary_color : '#1a56db'
  const banner = template === 'modern' || template === 'branded'
  const logo = identity.logo && /^https:\/\//i.test(identity.logo) && settings?.show_logo !== false ? identity.logo : ''
  const mark = (value: string | undefined, alt: string) => value && /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(value)
    ? `<img class="mark" src="${e(value)}" alt="${alt}">` : ''
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
  <meta name="referrer" content="no-referrer"><title>${e(subject)}</title>
  <style>
  @page{size:A4;margin:18mm}*{box-sizing:border-box}body{font:15px/1.95 Arial,sans-serif;color:#182334;max-width:780px;margin:24px auto;padding:0 15px}
  header{display:flex;align-items:center;justify-content:space-between;gap:20px;border-bottom:2px solid ${accent};padding:14px;margin-bottom:22px;
  background:${banner ? accent : 'white'};color:${banner ? 'white' : '#182334'};print-color-adjust:exact}
  h1{font-size:20px;margin:16px 0}header strong{font-size:21px}header img{max-height:78px;max-width:165px;object-fit:contain}
  .meta,.marks{display:flex;justify-content:space-between;gap:20px;flex-wrap:wrap}.body{white-space:pre-wrap;overflow-wrap:anywhere}
  .marks{margin-top:30px;break-inside:avoid}.mark{object-fit:contain;max-width:145px;max-height:85px}
  footer{border-top:1px solid #ddd;margin-top:35px;padding-top:10px;text-align:center}.preview{background:#f3f4f6;padding:7px;text-align:center}
  button{margin-bottom:15px;cursor:pointer}@media print{button{display:none}body{margin:0;padding:0}}
  </style></head><body>
  ${letter.issued_at ? '' : '<p class="preview">مسودة للمعاينة</p>'}
  <header><div><strong>${e(identity.name ?? '')}</strong><div>${e(settings?.header_text ?? '')}</div>
  <div>${e([identity.cr,identity.phone,identity.address].filter(Boolean).join(' · '))}</div></div>
  ${logo ? `<img src="${e(logo)}" alt="شعار الشركة">` : ''}</header>
  <div class="meta"><span>${letter.reference ? 'رقم الصادر ' + e(letter.reference) : ''}</span><bdi>${e(date)}</bdi></div>
  <h1>${e(subject)}</h1>${recipient ? `<p>إلى ${e(recipient)}</p>` : ''}
  <div class="body" dir="auto">${e(letter.body ?? '')}</div>
  ${letter.issued_at ? `<section class="marks"><div>${mark(identity.signature,'التوقيع')}<div>${e(identity.signer ?? '')}</div><div>${e(identity.signer_title ?? '')}</div></div>${mark(identity.stamp,'ختم الشركة')}</section>` : ''}
  <footer>${e(settings?.footer_text ?? '')}</footer></body></html>`
}

export function openCorrespondencePrint(letter: LetterContent, subject: string, recipient: string | null, date: string) {
  const target = window.open('', '_blank', 'width=900,height=870')
  if (!target) return false
  target.opener = null
  target.document.open()
  target.document.write(renderCorrespondenceLetter(letter, subject, recipient, date))
  target.document.close()
  if (letter.issued_at) {
    const button = target.document.createElement('button')
    button.textContent = 'طباعة أو حفظ PDF'
    button.addEventListener('click', () => target.print())
    target.document.body.prepend(button)
  }
  return true
}
