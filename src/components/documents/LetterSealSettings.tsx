'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { supabase } from '@/lib/supabase'

const numberingLabels: Record<string, string> = {
  outgoing: 'الخطابات الصادرة', invitation: 'الدعوات', incoming: 'الوارد', internal: 'المراسلات الداخلية', legal: 'الوثائق القانونية',
}

type Series = { kind: string; prefix: string; year: number; last: number | null; next: number }

function numberReference(series: Series, number: number) {
  return `${series.prefix}-${series.year}-${String(number).padStart(5, '0')}`
}

type SealSettings = {
  signer_id: number | null; signer_title: string | null; use_signature: boolean | null; use_stamp: boolean | null
  numbering?: Series[]
  signature_exists: boolean; stamp_exists: boolean; employees: { id: number; name: string }[]
}

function pngData(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (file.type !== 'image/png' || file.size > 250 * 1024) {
      reject(new Error('اختر صورة PNG لا تتجاوز ٢٥٠ كيلوبايت.'))
      return
    }
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('تعذّر قراءة الصورة.'))
    reader.onload = () => resolve(String(reader.result))
    reader.readAsDataURL(file)
  })
}

export default function LetterSealSettings({ tenant }: { tenant: string }) {
  const [settings, setSettings] = useState<SealSettings | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    void supabase.rpc('wathiq_document_letter_setup', { p_tenant: tenant }).abortSignal(controller.signal)
      .then(({ data, error: fault }) => {
        if (controller.signal.aborted) return
        if (fault) setError('تعذّر تحميل إعدادات المفوّض والختم.')
        else setSettings(data)
      })
    return () => controller.abort()
  }, [tenant])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!settings || busy) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const changes: Record<string, string | number | boolean | null> = {
      signer_id: fields.get('signer') ? Number(fields.get('signer')) : null,
      signer_title: String(fields.get('title') ?? ''),
      use_signature: fields.has('use_signature'), use_stamp: fields.has('use_stamp'),
    }
    setBusy(true); setError(''); setNotice('')
    try {
      if ((changes.use_signature || changes.use_stamp) && !changes.signer_id) {
        setError('حدّد المفوّض بإصدار الخطابات أولًا.'); return
      }
      for (const key of ['signature', 'stamp']) {
        const file = fields.get(key)
        if (file instanceof File && file.size) changes[key + '_png'] = await pngData(file)
        else if (fields.has('remove_' + key)) changes[key + '_png'] = null
        if (changes['use_' + key] && (changes[key + '_png'] === null ||
          (!changes[key + '_png'] && !settings[key === 'signature' ? 'signature_exists' : 'stamp_exists']))) {
          setError('ارفع صورة لكل توقيع أو ختم مطلوب في الإصدار.'); return
        }
      }
      const { data, error: fault } = await supabase.rpc('wathiq_document_letter_setup', { p_tenant: tenant, p_changes: changes })
      if (fault) { setError('تعذّر حفظ إعدادات الإصدار. تحقق من صلاحية المفوّض والصور.'); return }
      setSettings(data)
      for (const input of form.querySelectorAll<HTMLInputElement>('input[type=file]')) input.value = ''
      for (const input of form.querySelectorAll<HTMLInputElement>('input[name^=remove_]')) input.checked = false
      setNotice('تم حفظ إعدادات إصدار المراسلات.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر قراءة الصورة.')
    } finally { setBusy(false) }
  }

  return <section className="card space-y-3" style={{ padding: 18 }}>
    <h2>المفوّض بإصدار الخطابات والتوقيع والختم</h2>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!settings ? !error && <p>جاري تحميل إعدادات الإصدار…</p> :
      <form className="space-y-3" onSubmit={save}>
        <label className="block">المفوّض<select className="input" name="signer" defaultValue={settings.signer_id ?? ''}>
          <option value="">اختر المفوّض</option>
          {(settings.employees ?? []).map(employee => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
        </select></label>
        <label className="block">المسمى أسفل التوقيع<input className="input" name="title" defaultValue={settings.signer_title ?? ''} maxLength={150} /></label>
        <label className="block"><input type="checkbox" name="use_signature" defaultChecked={Boolean(settings.use_signature)} /> إضافة صورة التوقيع عند إصدار الخطاب</label>
        <label className="block">صورة التوقيع <input className="input" type="file" name="signature" accept="image/png" /></label>
        {settings.signature_exists && <label className="block"><input type="checkbox" name="remove_signature" /> حذف صورة التوقيع المحفوظة</label>}
        <label className="block"><input type="checkbox" name="use_stamp" defaultChecked={Boolean(settings.use_stamp)} /> إضافة الختم عند إصدار الخطاب</label>
        <label className="block">صورة الختم <input className="input" type="file" name="stamp" accept="image/png" /></label>
        {settings.stamp_exists && <label className="block"><input type="checkbox" name="remove_stamp" /> حذف صورة الختم المحفوظة</label>}
        <p>الصور بصيغة PNG حتى ٢٥٠ كيلوبايت. يصدر الخطاب المختوم أو الموقّع من حساب المفوّض المحدد.</p>
        <button className="btn btn-primary" disabled={busy}>حفظ إعدادات الإصدار</button>
      </form>}
    {Boolean(settings?.numbering?.length) && <div className="space-y-2">
      <h3>ترقيم المراسلات</h3>
      <p>الرقم التالي تقديري حتى تُسجّل الوثيقة أو يُصدر الخطاب.</p>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', textAlign: 'start' }}>
          <thead><tr>{['النوع', 'آخر رقم مخصص', 'الرقم التالي'].map(label => <th key={label} scope="col" style={{ textAlign: 'start', padding: 8 }}>{label}</th>)}</tr></thead>
          <tbody>{settings?.numbering?.map(series => <tr key={series.kind}>
            <td style={{ padding: 8 }}>{numberingLabels[series.kind] ?? series.kind}</td>
            <td style={{ padding: 8 }}>{series.last === null ? '—' : <bdi>{numberReference(series, series.last)}</bdi>}</td>
            <td style={{ padding: 8 }}><bdi>{numberReference(series, series.next)}</bdi></td>
          </tr>)}</tbody>
        </table>
      </div>
    </div>}
  </section>
}
