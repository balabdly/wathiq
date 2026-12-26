'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { useStore } from '@/hooks/useStore'
import { supabase } from '@/lib/supabase'
import { renderCorrespondenceLetter, type LetterStyle } from '@/lib/correspondenceLetterPrint'
import LetterSealSettings from './LetterSealSettings'

type PrintStyle = NonNullable<LetterStyle['print']>

export default function LetterTemplates() {
  const tenant = useStore(state => state.tenant)
  const user = useStore(state => state.currentUser)
  if (!tenant || (user?.role !== 'مدير عام' && !user?.is_tenant_owner)) {
    return <p>إعداد قوالب الخطابات والترقيم متاح لمسؤول الشركة.</p>
  }
  return <Templates key={tenant.id} tenantId={tenant.id} />
}

function Templates({ tenantId }: { tenantId: string }) {
  const [identity, setIdentity] = useState<LetterStyle | null>(null)
  const [original, setOriginal] = useState<PrintStyle>({})
  const [style, setStyle] = useState<PrintStyle>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    void supabase.from('tenants').select('name,logo_url,print_settings,cr_number,phone,address')
      .eq('id', tenantId).abortSignal(controller.signal).single().then(({data, error}) => {
        if (controller.signal.aborted) return
        if (error || !data) { setError('تعذر تحميل قالب الخطاب.'); return }
        const stored = data.print_settings ?? {}
        setIdentity({ name: data.name, logo: data.logo_url, cr: data.cr_number, phone: data.phone, address: data.address })
        setOriginal(stored)
        const letter = { ...stored, ...stored.letter_override }
        setStyle({ template: stored.letter_override?.template ?? stored.doc_types?.letter ?? stored.template ?? 'classic',
          primary_color: letter.primary_color ?? '#1a56db', header_text: letter.header_text ?? '',
          footer_text: letter.footer_text ?? '', show_logo: letter.show_logo !== false })
      })
    return () => controller.abort()
  }, [tenantId])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!identity || busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const { error } = await supabase.rpc('wathiq_save_document_template', {
        p_tenant: tenantId, p_settings: style,
      })
      if (error) setError('تعذر حفظ قالب الخطابات. تحقق من صلاحية الإعدادات.')
      else setNotice('تم حفظ قالب الخطابات.')
    } catch {
      setError('تعذر الاتصال لحفظ القالب.')
    } finally {
      setBusy(false)
    }
  }

  const preview = { ...identity, print: { ...original, letter_override: style } }
  return <div className="space-y-4">
    <h1>قوالب الخطابات والترقيم</h1>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {identity && <div className="correspondence-editor-grid">
      <form className="card correspondence-fields" onSubmit={save}>
        <h2>قالب الخطابات</h2>
        <label>تصميم الترويسة<select className="input" value={style.template} onChange={e => setStyle({...style, template:e.target.value})}>
          <option value="classic">كلاسيكي</option><option value="modern">ترويسة ملونة</option><option value="minimal">مبسّط</option>
        </select></label>
        <label>لون الترويسة <input type="color" value={style.primary_color} onChange={e => setStyle({...style,primary_color:e.target.value})} /></label>
        <label>نص الترويسة<input className="input" maxLength={300} value={style.header_text} onChange={e => setStyle({...style,header_text:e.target.value})} /></label>
        <label>نص التذييل<input className="input" maxLength={300} value={style.footer_text} onChange={e => setStyle({...style,footer_text:e.target.value})} /></label>
        <label><input type="checkbox" checked={style.show_logo} onChange={e => setStyle({...style,show_logo:e.target.checked})} /> إظهار شعار الشركة</label>
        <button className="btn btn-primary" disabled={busy}>حفظ قالب الخطابات</button>
      </form>
      <div className="correspondence-preview">
        <h2>معاينة القالب</h2>
        <iframe title="معاينة قالب الخطابات" sandbox="" referrerPolicy="no-referrer"
          srcDoc={renderCorrespondenceLetter({body:'نأمل التكرم بمراجعة الطلب واستكمال الإجراءات.',style:preview,issued_at:null,reference:null},
            'خطاب تجريبي','الجهة الموجه إليها','')} />
      </div>
    </div>}
    <LetterSealSettings tenant={tenantId} />
  </div>
}
