'use client'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import type { FormEvent } from 'react'
import { useStore } from '@/hooks/useStore'
import { supabase } from '@/lib/supabase'
import DocumentAttachments from './DocumentAttachments'
import LetterEditor from './LetterEditor'
import { openCorrespondencePrint, renderCorrespondenceLetter, type LetterStyle, type LetterContent } from '@/lib/correspondenceLetterPrint'

const kinds = {legal:'وثيقة قانونية', incoming:'وارد', outgoing:'صادر', internal:'داخلي'} as const
const channels = {email:'بريد إلكتروني',letter:'خطاب رسمي',portal:'منصة',hand:'مناولة',internal:'داخلي'} as const
const states = {registered:'مسجلة',draft:'مسودة',submitted:'بانتظار الاعتماد',approved:'معتمدة',numbered:'صادر'} as const
type Status = keyof typeof states
type Kind = keyof typeof kinds
type Channel = keyof typeof channels
type RecordRow = {id:number;kind:Kind;subject:string;channel:Channel|null;counterparty:string|null;external_reference:string|null;record_date:string;expires_on:string|null;reply_due_on:string|null;confidentiality:string;workflow_status:Status;internal_reference:string|null;created_by:number}
type LinkRow = {record_id:number;project_id:number}
type ProjectChoice = {id:number;name:string}
const newForm = () => ({kind:'incoming' as Kind,subject:'',body:'',channel:'letter' as Channel,counterparty:'',reference:'',date:new Date().toISOString().slice(0,10),expires:'',due:'',restricted:true,project:''})

export default function DocumentRegister({projectId}: {projectId?:number}) {
  const tenantId=useStore(s=>s.tenant?.id)
  const user=useStore(s=>s.currentUser)
  const admin=user?.role==='مدير عام'||user?.is_tenant_owner===true
  const canView=admin||user?.permissions?.some(p=>p==='documents_view'||p==='documents_edit')
  const canEdit=admin||user?.permissions?.includes('documents_edit')
  const restricted=admin||user?.permissions?.includes('documents_restricted')
  const canApprove=admin||user?.permissions?.includes('documents_approve')
  const canLink=admin||user?.permissions?.some(p=>p==='projects_view'||p==='projects_edit')
  if (!tenantId||!user||!canView) return <p className="card" style={{padding:16}}>لا توجد صلاحية للاطلاع على سجل الوثائق والمراسلات.</p>
  return <Register key={tenantId+':'+user.id+':'+String(projectId)+':'+String(restricted)+':'+String(canEdit)+':'+String(canLink)+':'+String(canApprove)} actorId={user.id} canApprove={!!canApprove} tenantId={tenantId} projectId={projectId} canEdit={!!canEdit} restricted={!!restricted} canLink={!!canLink}/>
}

function Register({tenantId,projectId,canEdit,restricted,canLink,canApprove,actorId}:{tenantId:string;projectId?:number;canEdit:boolean;restricted:boolean;canLink:boolean;canApprove:boolean;actorId:number}) {
  const tenant = useStore(state => state.tenant)
  const [previewStyle, setPreviewStyle] = useState<LetterStyle | null>(null)
  const [status, setStatus] = useState<Status | 'all'>('all')
  const [rows,setRows]=useState<RecordRow[]>([])
  const [links,setLinks]=useState<LinkRow[]>([])
  const [projects,setProjects]=useState<ProjectChoice[]>([])
  const [form,setForm]=useState(newForm)
  const [letter,setLetter]=useState<{ row:RecordRow; data:LetterContent; body:string }|null>(null)
  const [open,setOpen]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [filter,setFilter]=useState<Kind|'all'>(projectId === undefined ? 'outgoing' : 'all')
  const [search,setSearch]=useState('')
  const [linkRecord,setLinkRecord]=useState('')
  const [linkProject,setLinkProject]=useState('')
  const [loading,setLoading]=useState(true)
  const [attachmentRecord,setAttachmentRecord]=useState<number|null>(null)
  const [dueFilter,setDueFilter]=useState<'all'|'expired'|'soon'>('all')
  const [today]=useState(()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Riyadh',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()))
  const daysUntil=(date:string|null)=>date?Math.round((Date.parse(date)-Date.parse(today))/86400000):null
  const load=useCallback(async()=>{
    setLoading(true);setError('')
    const [r,l,p]=await Promise.all([
      supabase.from('document_records').select('id,kind,subject,channel,counterparty,external_reference,record_date,expires_on,reply_due_on,confidentiality,workflow_status,internal_reference,created_by').eq('tenant_id',tenantId).order('record_date',{ascending:false}).order('id',{ascending:false}),
      supabase.from('document_project_links').select('record_id,project_id').eq('tenant_id',tenantId),
      canLink ? supabase.from('projects').select('id,name').eq('tenant_id',tenantId).order('name') : Promise.resolve({data:[],error:null})
    ])
    if(r.error||l.error||p.error){setRows([]);setLinks([]);setProjects([]);setError('تعذر تحميل السجل. تحقق من الصلاحيات وجاهزية قاعدة البيانات.')}
    else {setRows((r.data||[]) as RecordRow[]);setLinks((l.data||[]) as LinkRow[]);setProjects((p.data||[]) as ProjectChoice[])}
    setLoading(false)
  },[tenantId,canLink])
  useEffect(()=>{void Promise.resolve().then(load)},[load])
  const projectSet=new Set(links.filter(l=>l.project_id===projectId).map(l=>l.record_id))
  const scoped=rows.filter(r=>projectId===undefined||(r.kind!=='legal'&&projectSet.has(r.id)))
  const dueDate=(r:RecordRow)=>r.expires_on||r.reply_due_on
  const overdue=scoped.filter(r=>{const n=daysUntil(dueDate(r));return n!==null&&n<0}).length
  const upcoming=scoped.filter(r=>{const n=daysUntil(dueDate(r));return n!==null&&n>=0&&n<=30}).length
  const visible=scoped.filter(r=>(projectId===undefined||(r.kind!=='legal'&&projectSet.has(r.id)))&&(filter==='all'||r.kind===filter)&&(status==='all'||r.workflow_status===status)&&(dueFilter==='all'||(dueFilter==='expired'?(daysUntil(dueDate(r))??Infinity)<0:((daysUntil(dueDate(r))??Infinity)>=0&&(daysUntil(dueDate(r))??Infinity)<=30)))&&[r.subject,r.counterparty,r.external_reference,r.internal_reference,String(r.id)].join(' ').toLowerCase().includes(search.toLowerCase()))
  async function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    if(busy||!canEdit)return
    const isLetter = form.kind === 'outgoing' && form.channel === 'letter'
    if (isLetter && !form.body.trim()) {
      setError('أدخل متن الخطاب قبل حفظ المسودة.')
      return
    }
    setBusy(true);setError('')
    try {
      const {data,error:err}=await (isLetter ? supabase.rpc('wathiq_create_outgoing_letter',{
        p_tenant:tenantId,p_request:crypto.randomUUID(),p_subject:form.subject,p_counterparty:form.counterparty||null,
        p_reference:form.reference||null,p_date:form.date,p_due:form.due||null,
        p_confidentiality:form.restricted&&restricted?'restricted':'normal',p_body:form.body,
      }) : supabase.rpc('wathiq_document_create',{p_tenant:tenantId,p_request:crypto.randomUUID(),p_kind:form.kind,p_subject:form.subject,p_channel:form.kind==='legal'?null:form.channel,p_counterparty:form.counterparty||null,p_external_reference:form.reference||null,p_date:form.date,p_expires:form.kind==='legal'&&form.expires?form.expires:null,p_reply_due:form.kind!=='legal'&&form.due?form.due:null,p_confidentiality:form.restricted&&restricted?'restricted':'normal'}))
      if(err||data==null){setError('تعذر تسجيل المستند.');return}
      const target=projectId??(form.project?Number(form.project):undefined)
      setOpen(false);setForm(newForm())
      await load()
      if(target!==undefined){
        const {error:linkError}=await supabase.rpc('wathiq_document_link_project',{p_tenant:tenantId,p_record:data,p_project:target,p_link:true})
        if(linkError){setError('تم تسجيل المراسلة ولكن تعذر ربطها بالمشروع. استخدم الربط من السجل الرئيسي.');return}
        await load()
      }
    }catch{setError('تعذر إتمام العملية. تحقق من السجل قبل إعادة المحاولة.')}finally{setBusy(false)}
  }
  async function showLetter(row:RecordRow){
    setError('')
    const {data,error:err}=await supabase.rpc('wathiq_document_letter_read',{p_tenant:tenantId,p_record:row.id})
    if(err||!data){setError('تعذّر فتح الخطاب.');return}
    setOpen(false)
    setLetter({row,data,body:data.body??''})
  }

  async function saveLetter(){
    if(!letter||busy||!letter.body.trim())return
    setBusy(true);setError('')
    try{
      const {error:err}=await supabase.rpc('wathiq_update_outgoing_letter',{p_tenant:tenantId,p_record:letter.row.id,p_body:letter.body})
      if(err){setError('تعذّر حفظ المسودة.');return}
      await showLetter(letter.row)
    }finally{setBusy(false)}
  }

  async function changeLink(record:number,project:number,link:boolean){
    if(busy||!canEdit||!canLink)return
    setBusy(true);setError('')
    try{
      const {error:err}=await supabase.rpc('wathiq_document_link_project',{p_tenant:tenantId,p_record:record,p_project:project,p_link:link})
      if(err){setError('تعذر تعديل ارتباط المشروع.');return}
      await load()
    }catch{setError('تعذر تعديل الارتباط.')}finally{setBusy(false)}
  }
  async function transition(record:number,action:string){
    if(busy||!canEdit)return
    setBusy(true);setError('')
    try{
      const {error:err}=await supabase.rpc('wathiq_document_transition',{p_tenant:tenantId,p_record:record,p_action:action})
      if(err){setError('تعذر تنفيذ الإجراء؛ تحقق من الصلاحيات وحالة المعاملة.');return}
      setLetter(null)
      await load()
    }catch{setError('تعذر تنفيذ الإجراء.')}finally{setBusy(false)}
  }
  async function openNew() {
    if (open) { setOpen(false); return }
    setForm({ ...newForm(), kind: filter === 'all' ? 'outgoing' : filter })
    setLetter(null)
    setOpen(true)
    const { data } = await supabase.from('tenants').select('name,logo_url,print_settings,cr_number,phone,address')
      .eq('id', tenantId).maybeSingle()
    if (data) setPreviewStyle({
      name: data.name, logo: data.logo_url, print: data.print_settings,
      cr: data.cr_number, phone: data.phone, address: data.address,
    })
  }

  const draftStyle = previewStyle ?? { name: tenant?.name, logo: tenant?.logo_url }
  const newLetter = form.kind === 'outgoing' && form.channel === 'letter'
  const selected=rows.find(r=>r.id===Number(linkRecord))
  const options=projects.filter(p=>!links.some(l=>l.record_id===Number(linkRecord)&&l.project_id===p.id))
  return <section dir="rtl" style={{display:'grid',gap:12}}>
    <div style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap'}}>
      <h2 style={{margin:0,fontSize:'1rem'}}>{projectId===undefined?'سجل الوثائق والمراسلات':'مراسلات المشروع'}</h2>
      {canEdit && (projectId === undefined || canLink) && <button type="button" className="btn btn-primary" onClick={() => void openNew()}>{open ? 'إغلاق النموذج' : 'مراسلة جديدة'}</button>}
      {projectId === undefined && <Link className="btn btn-secondary" href="/settings/print#letter-templates">قوالب الخطابات والترقيم</Link>}
    </div>
    <div className="correspondence-filters">
      <input className="input" aria-label="بحث" placeholder="ابحث بالرقم أو الموضوع أو الجهة" value={search} onChange={e=>setSearch(e.target.value)}/>
      <select className="input" aria-label="نوع المراسلة" value={filter} onChange={e=>{setFilter(e.target.value as Kind|'all');setStatus('all')}}><option value="all">كل الأنواع</option>{Object.entries(kinds).filter(([k])=>projectId===undefined||k!=='legal').map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
      <select className="input" aria-label="حالة المراسلة" value={status} onChange={e=>setStatus(e.target.value as Status|'all')}><option value="all">كل الحالات</option>{Object.entries(states).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select>
    </div>
    <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
      <button type="button" className="btn btn-ghost" aria-pressed={dueFilter==='all'} onClick={()=>setDueFilter('all')}>كل السجلات</button>
      <button type="button" className="btn btn-ghost" aria-pressed={dueFilter==='expired'} onClick={()=>setDueFilter('expired')}>تجاوز الموعد ({overdue})</button>
      <button type="button" className="btn btn-ghost" aria-pressed={dueFilter==='soon'} onClick={()=>setDueFilter('soon')}>خلال 30 يوماً ({upcoming})</button>
    </div>
    {open&&<form className="card" style={{padding:12,display:'grid',gap:8}} onSubmit={save}>
      <label>النوع <select className="input" value={form.kind} onChange={e=>setForm({...form,kind:e.target.value as Kind})}>{Object.entries(kinds).filter(([k])=>projectId===undefined||k!=='legal').map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      <label>الموضوع <input className="input" required maxLength={300} value={form.subject} onChange={e=>setForm({...form,subject:e.target.value})}/></label>
      {form.kind!=='legal'&&<label>الوسيلة <select className="input" value={form.channel} onChange={e=>setForm({...form,channel:e.target.value as Channel})}>{Object.entries(channels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>}
      <label>الجهة <input className="input" maxLength={300} value={form.counterparty} onChange={e=>setForm({...form,counterparty:e.target.value})}/></label>
      <details className="correspondence-options"><summary>خيارات المراسلة</summary>
      <label>المرجع الخارجي <input className="input" maxLength={200} value={form.reference} onChange={e=>setForm({...form,reference:e.target.value})}/></label>
      <label>التاريخ <input className="input" required type="date" value={form.date} onChange={e=>setForm({...form,date:e.target.value})}/></label>
      {form.kind==='legal'?<label>تاريخ الانتهاء <input className="input" type="date" min={form.date} value={form.expires} onChange={e=>setForm({...form,expires:e.target.value})}/></label>:<label>موعد الرد <input className="input" type="date" value={form.due} onChange={e=>setForm({...form,due:e.target.value})}/></label>}
      {restricted&&<label><input type="checkbox" checked={form.restricted} onChange={e=>setForm({...form,restricted:e.target.checked})}/> سجل مقيد</label>}
      {projectId===undefined&&canLink&&form.kind!=='legal'&&<label>المشروع (اختياري) <select className="input" value={form.project} onChange={e=>setForm({...form,project:e.target.value})}><option value="">بدون ارتباط</option>{projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
      </details>
      {newLetter && <div className="correspondence-editor-grid">
        <LetterEditor tenant={tenantId} restricted={form.restricted && restricted} body={form.body}
          onChange={body=>setForm(previous=>({...previous,body}))} />
        <LetterPreview letter={{ body: form.body, style: draftStyle, issued_at: null, reference: null }}
          subject={form.subject} recipient={form.counterparty} date={form.date} />
      </div>}
      <div className="correspondence-save"><button className="btn btn-primary" disabled={busy} type="submit">{newLetter ? 'حفظ مسودة الخطاب' : 'حفظ بيانات السجل'}</button></div>
    </form>}
    {error&&<p role="alert" style={{color:'#b91c1c'}}>{error}</p>}
    {loading?<p>جاري تحميل السجل…</p>:<div className="card" style={{overflowX:'auto'}}><table style={{width:'100%',borderCollapse:'collapse',fontSize:13}}><thead><tr>{['التاريخ / الرقم','الموضوع','النوع / الوسيلة','الجهة / المرجع','الانتهاء / الرد','المشاريع','الحالة / الإجراء'].map(h=><th key={h} style={{textAlign:'right',padding:8}}>{h}</th>)}</tr></thead><tbody>
      {visible.map(r=><tr key={r.id} style={{borderTop:'1px solid var(--border)'}}><td style={{padding:8}}>{r.record_date}<br/>{r.internal_reference||'—'}</td><td style={{padding:8}}>{r.subject}{r.confidentiality==='restricted'?' 🔒':''}<br/><button className="btn btn-ghost" type="button" onClick={()=>setAttachmentRecord(r.id)}>المرفقات</button></td><td style={{padding:8}}>{kinds[r.kind]}{r.channel?' / '+channels[r.channel]:''}</td><td style={{padding:8}}>{r.counterparty||'—'}<br/>{r.external_reference}</td><td style={{padding:8}}>{r.expires_on||r.reply_due_on||'—'}</td><td style={{padding:8}}>{links.filter(l=>l.record_id===r.id).map(l=><div key={l.project_id}>{projects.find(p=>p.id===l.project_id)?.name||'مشروع مرتبط'} {canEdit&&canLink&&<button type="button" className="btn btn-ghost" disabled={busy} onClick={()=>void changeLink(r.id,l.project_id,false)}>فك الربط</button>}</div>)}</td><td style={{padding:8}}>{states[r.workflow_status]}
      {r.kind==='outgoing'&&r.channel==='letter'&&<button className="btn btn-ghost" type="button"
        onClick={()=>void showLetter(r)}>فتح الخطاب</button>}
      {canEdit&&r.kind==='outgoing'&&r.workflow_status==='draft'&&<button className="btn btn-ghost" type="button" disabled={busy} onClick={()=>void transition(r.id,'submitted')}>رفع للاعتماد</button>}
      {canEdit&&canApprove&&r.kind==='outgoing'&&r.workflow_status==='submitted'&&r.created_by!==actorId&&<><button className="btn btn-ghost" type="button" disabled={busy} onClick={()=>void transition(r.id,'approved')}>اعتماد</button><button className="btn btn-ghost" type="button" disabled={busy} onClick={()=>void transition(r.id,'returned')}>إعادة</button></>}
      {canEdit&&canApprove&&r.kind==='outgoing'&&r.workflow_status==='approved'&&<button className="btn btn-ghost" type="button" disabled={busy} onClick={()=>void transition(r.id,'numbered')}>إصدار وتخصيص رقم</button>}
      </td></tr>)}
      {!visible.length&&<tr><td colSpan={7} style={{padding:16,textAlign:'center'}}>لا توجد سجلات مطابقة.</td></tr>}
    </tbody></table></div>}
    {letter&&<div className="card space-y-3" style={{padding:16}}>
      <div style={{display:'flex',justifyContent:'space-between',gap:8}}><h3>{letter.row.subject}</h3>
        <button className="btn btn-ghost" onClick={()=>setLetter(null)}>إغلاق</button></div>
      {canEdit&&letter.row.workflow_status==='draft' ?
        <><div className="correspondence-editor-grid">
          <LetterEditor key={letter.row.id} tenant={tenantId} recordId={letter.row.id} restricted={letter.row.confidentiality==='restricted'} body={letter.body}
            onChange={body=>setLetter(previous=>previous?{...previous,body}:null)} />
          <LetterPreview letter={{ ...letter.data, body: letter.body }} subject={letter.row.subject}
            recipient={letter.row.counterparty} date={letter.row.record_date} />
        </div><button className="btn btn-primary" disabled={busy||!letter.body.trim()} onClick={()=>void saveLetter()}>حفظ متن المسودة</button></>
        : <p style={{whiteSpace:'pre-wrap'}}>{letter.body||'هذه المراسلة مسجّلة من دون متن محرر.'}</p>}
      {letter.body.trim()&&<button className="btn btn-secondary" onClick={()=>{
        if(!openCorrespondencePrint({...letter.data,body:letter.body},letter.row.subject,letter.row.counterparty,letter.row.record_date))
          setError('اسمح بفتح نافذة المعاينة من المتصفح.')
      }}>{letter.data.issued_at?'عرض الخطاب الصادر وحفظ PDF':'معاينة الترويسة والخطاب'}</button>}
    </div>}
    {attachmentRecord!==null&&visible.some(r=>r.id===attachmentRecord)&&<div className="card" style={{padding:12}}>
      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}><strong>{rows.find(r=>r.id===attachmentRecord)?.subject}</strong><button type="button" className="btn btn-ghost" onClick={()=>setAttachmentRecord(null)}>إغلاق</button></div>
      <DocumentAttachments key={attachmentRecord} tenantId={tenantId} recordId={attachmentRecord} canUpload={canEdit&&rows.some(r=>r.id===attachmentRecord&&['registered','draft'].includes(r.workflow_status))}/>
    </div>}
    {projectId===undefined&&canEdit&&canLink&&<div className="card" style={{padding:12,display:'flex',gap:8,flexWrap:'wrap'}}>
      <select className="input" aria-label="المراسلة" value={linkRecord} onChange={e=>{setLinkRecord(e.target.value);setLinkProject('')}}><option value="">اختر مراسلة سابقة</option>{rows.filter(r=>r.kind!=='legal'&&(r.confidentiality!=='restricted'||restricted)).map(r=><option key={r.id} value={r.id}>{r.subject}</option>)}</select>
      <select className="input" aria-label="المشروع الإضافي" value={linkProject} onChange={e=>setLinkProject(e.target.value)}><option value="">اختر مشروعًا</option>{options.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>
      <button type="button" className="btn btn-primary" disabled={busy||!selected||!linkProject} onClick={()=>void changeLink(Number(linkRecord),Number(linkProject),true)}>ربط بمشروع</button>
    </div>}
  </section>
}

function LetterPreview({ letter, subject, recipient, date }: {
  letter: LetterContent; subject: string; recipient: string | null; date: string
}) {
  return <details className="correspondence-preview" open>
    <summary>معاينة الخطاب</summary>
    <iframe title="معاينة الخطاب" sandbox="" referrerPolicy="no-referrer"
      srcDoc={renderCorrespondenceLetter(letter, subject || 'موضوع الخطاب', recipient, date)} />
  </details>
}
