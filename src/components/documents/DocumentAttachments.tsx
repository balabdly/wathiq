'use client'
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

type Attachment = {id:string;original_name:string;content_type:string;expected_bytes:number;object_path:string;scan_status:'pending'|'clean'|'rejected';verified_sha256:string|null}
const allowedTypes = ['application/pdf','image/jpeg','image/png','message/rfc822','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']
const statusLabel = {pending:'بانتظار الفحص',clean:'اجتاز الفحص',rejected:'مرفوض أمنياً'}
const uploadsEnabled = process.env.NEXT_PUBLIC_WATHIQ_DOCUMENT_UPLOADS_ENABLED === 'true'

export default function DocumentAttachments({tenantId,recordId,canUpload}:{tenantId:string;recordId:number;canUpload:boolean}){
  const [files,setFiles]=useState<Attachment[]>([])
  const [busy,setBusy]=useState(false)
  const [loading,setLoading]=useState(true)
  const [error,setError]=useState('')
  const load=useCallback(async()=>{
    const {data,error:err}=await supabase.from('document_attachments').select('id,original_name,content_type,expected_bytes,object_path,scan_status,verified_sha256').eq('tenant_id',tenantId).eq('record_id',recordId).order('created_at')
    setFiles(err?[]:(data||[]) as Attachment[])
    if(err)setError('تعذر تحميل المرفقات.')
    setLoading(false)
  },[tenantId,recordId])
  useEffect(()=>{void Promise.resolve().then(load)},[load])
  async function upload(file:File){
    if(busy||!canUpload||!uploadsEnabled)return
    setError('')
    const contentType = (!file.type || file.type === 'application/octet-stream') && /\.eml$/i.test(file.name) ? 'message/rfc822' : file.type
    if(!allowedTypes.includes(contentType)||file.size<1||file.size>15728640){setError('نوع الملف غير مدعوم أو تجاوز الحد الأقصى 15 ميجابايت.');return}
    setBusy(true)
    try{
      const {data:path,error:reservationError}=await supabase.rpc('wathiq_document_reserve_attachment',{p_tenant:tenantId,p_record:recordId,p_name:file.name,p_mime:contentType,p_bytes:file.size})
      if(reservationError||typeof path!=='string'){setError('تعذر حجز مساحة للمرفق.');return}
      const {error:uploadError}=await supabase.storage.from('document-originals').upload(path,file,{contentType,upsert:false})
      if(uploadError)setError('تعذر إكمال الرفع. لا تعد المحاولة على نفس المسار؛ تواصل مع المسؤول لمعالجة الحجز.')
      await load()
    }catch{setError('تعذر رفع المستند.')}finally{setBusy(false)}
  }
  async function download(file:Attachment){
    if(busy||file.scan_status!=='clean')return
    setBusy(true);setError('')
    try{
      const {data,error:err}=await supabase.storage.from('document-originals').download(file.object_path)
      if(err||!data){setError('تعذر تنزيل الملف.');return}
      const blob=new Blob([data],{type:'application/octet-stream'})
      const url=URL.createObjectURL(blob)
      const a=document.createElement('a')
      a.href=url;a.download=file.original_name;a.rel='noopener'
      document.body.appendChild(a);a.click();a.remove()
      window.setTimeout(()=>URL.revokeObjectURL(url),30000)
    }catch{setError('تعذر تنزيل الملف.')}finally{setBusy(false)}
  }
  return <div style={{display:'grid',gap:8,padding:12,border:'1px solid var(--border)',borderRadius:8}}>
    <div style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap'}}><strong>المرفقات الأصلية</strong><button type="button" className="btn btn-ghost" disabled={busy} onClick={()=>void load()}>تحديث</button></div>
    {canUpload&&uploadsEnabled&&<label>إضافة مرفق (حتى 15 MB)<input className="input" type="file" accept={[...allowedTypes,'.eml'].join(',')} disabled={busy} onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void upload(file)}}/></label>}
    {canUpload&&!uploadsEnabled&&<small>رفع الملفات غير مفعل حتى اجتياز اختبار خدمة الفحص الأمني.</small>}
    {loading?<p>جاري التحميل…</p>:files.length===0?<p>لا توجد مرفقات.</p>:files.map(f=><div key={f.id} style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap'}}><span>{f.original_name}</span><small>{statusLabel[f.scan_status]} · {Math.ceil(f.expected_bytes/1024)} KB</small>{f.scan_status==='clean'&&<button type="button" className="btn btn-ghost" disabled={busy} onClick={()=>void download(f)}>تنزيل الأصل</button>}</div>)}
    {error&&<p role="alert" style={{color:'#b91c1c'}}>{error}</p>}
  </div>
}
