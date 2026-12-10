'use client'

import { useEffect, useState, type ChangeEvent } from 'react'
import { supabase } from '@/lib/supabase'

const bucket = supabase.storage.from('operations-attachments')
const accepted = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
const maxSize = 15 * 1024 * 1024
type Attachment = { name: string; id: string | null }

export default function OperationsAttachments({ orderId, canEdit }: { orderId: number; canEdit: boolean }) {
  const [items, setItems] = useState<Attachment[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function listFiles() {
    const result = await bucket.list(String(orderId), { limit: 100 })
    if (result.error) throw result.error
    setItems(result.data)
  }

  useEffect(() => {
    let cancelled = false
    void bucket.list(String(orderId), { limit: 100 }).then(result => {
      if (cancelled) return
      if (result.error) setError('تعذر تحميل المرفقات.')
      else setItems(result.data)
    })
    return () => { cancelled = true }
  }, [orderId])

  async function addFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (!files.length || busy) return
    if (files.some(file => !accepted.includes(file.type) || file.size > maxSize)) {
      setError('اختر صورة JPEG أو PNG أو WebP أو ملف PDF بحد أقصى 15 ميغابايت لكل ملف.')
      return
    }
    setBusy(true)
    setError('')
    for (const file of files) {
      const name = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-120)
      const result = await bucket.upload(orderId + '/' + crypto.randomUUID() + '_' + name, file)
      if (result.error) setError('تعذر رفع أحد المرفقات.')
    }
    try { await listFiles() } catch { setError('تعذر تحديث المرفقات.') }
    finally { setBusy(false) }
  }

  async function download(name: string) {
    const result = await bucket.download(orderId + '/' + name)
    if (result.error) { setError('تعذر تنزيل المرفق.'); return }
    const url = URL.createObjectURL(result.data)
    const link = document.createElement('a')
    link.href = url
    link.download = name.slice(37)
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function remove(name: string) {
    if (busy || !window.confirm('هل تريد حذف المرفق؟')) return
    setBusy(true)
    setError('')
    try {
      const result = await bucket.remove([orderId + '/' + name])
      if (result.error) throw result.error
      await listFiles()
    } catch { setError('تعذر حذف المرفق.') }
    finally { setBusy(false) }
  }

  return <section>
    <h3>المرفقات</h3>
    {error && <p role="alert">{error}</p>}
    {canEdit && <label>إضافة مرفقات<input type="file" multiple accept={accepted.join(',')} disabled={busy} onChange={event => void addFiles(event)} /></label>}
    {items.length ? <ul>{items.map(item => <li key={item.id ?? item.name}>
      <button type="button" onClick={() => void download(item.name)}>{item.name.slice(37)}</button>
      {canEdit && <button type="button" disabled={busy} onClick={() => void remove(item.name)}>حذف</button>}
    </li>)}</ul> : <p>لا توجد مرفقات.</p>}
  </section>
}
