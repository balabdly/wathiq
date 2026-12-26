'use client'

import { useState } from 'react'

export default function LetterEditor({ tenant, recordId, restricted, body, onChange }: {
  tenant: string; recordId?: number; restricted: boolean; body: string; onChange: (body: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [notes, setNotes] = useState('')
  const [mode, setMode] = useState('draft')
  const [suggestion, setSuggestion] = useState('')
  const [error, setError] = useState('')
  const [previousBody, setPreviousBody] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function generate() {
    const text = mode === 'draft' ? notes : body
    if (busy || restricted || !text.trim()) return
    setBusy(true); setError(''); setSuggestion('')
    try {
      const response = await fetch('/api/documents/assist', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenant, recordId, mode, text, restricted }),
      })
      const result = await response.json() as { text?: string; error?: string }
      if (!response.ok || !result.text) { setError(result.error ?? 'تعذّر إعداد المسودة.'); return }
      setSuggestion(result.text)
    } catch {
      setError('تعذّر الاتصال بمساعد الكتابة.')
    } finally { setBusy(false) }
  }

  return <div className="space-y-2">
    <label className="block">متن الخطاب<textarea className="input" rows={12} maxLength={12000}
      value={body} onChange={event => onChange(event.target.value)} /></label>
    {previousBody !== null && <button className="btn btn-ghost" type="button"
      onClick={() => { onChange(previousBody); setPreviousBody(null) }}>التراجع عن إدراج الاقتراح</button>}
    {restricted && <p>هذا الخطاب مقيد. استخدم المحرر اليدوي.</p>}
    {!restricted && <button className="btn btn-secondary" type="button" aria-expanded={open}
      onClick={() => setOpen(value => !value)}>مساعد الكتابة بالذكاء الاصطناعي</button>}
    {open && !restricted && <div className="card space-y-2" style={{ padding: 12 }}>
      <label className="block">المساعدة المطلوبة<select className="input" value={mode} disabled={busy} onChange={event => setMode(event.target.value)}>
        <option value="draft">صياغة من نقاط</option><option value="polish">تحسين الصياغة</option>
        <option value="shorten">اختصار الخطاب</option><option value="english">ترجمة إلى الإنجليزية</option>
      </select></label>
      {mode === 'draft' && <label className="block">نقاط الخطاب<textarea className="input" maxLength={8000}
        placeholder="الجهة، الغرض من الخطاب، وأي تفاصيل تريد تضمينها" value={notes} onChange={event => setNotes(event.target.value)} /></label>}
      <p>يُرسل النص المحدد إلى مزوّد الذكاء الاصطناعي عند طلب الاقتراح. راجع الأسماء والتواريخ والأرقام قبل استخدام النص.</p>
      <button className="btn btn-primary" type="button" onClick={() => void generate()}
        disabled={busy || !(mode === 'draft' ? notes : body).trim()}>{busy ? 'جاري إعداد الاقتراح…' : 'اقتراح صياغة'}</button>
      {error && <p role="alert">{error}</p>}
      {suggestion && <>
        <label className="block">الصياغة المقترحة<textarea className="input" rows={8} value={suggestion} maxLength={12000}
          onChange={event => setSuggestion(event.target.value)} /></label>
        <button className="btn btn-secondary" type="button" onClick={() => { setPreviousBody(body); onChange(suggestion); setSuggestion(''); setOpen(false) }}>
          استبدال المتن بالاقتراح
        </button>
      </>}
    </div>}
  </div>
}
