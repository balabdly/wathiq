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
type View = 'outgoing' | 'incoming' | 'topics' | 'register' | 'project'
type Topic = { id: number; title: string; project_id: number | null; confidentiality: string }
type Context = {
  record_id: number; topic_id: number | null; reply_to: number | null
  quotation_id: number | null; quotation_reference: string | null
  correspondence_type: 'letter' | 'invitation'; email_at: string | null
}
type EmailOriginal = { email_from: string; email_to: string; email_body: string | null; email_at: string }
const viewNames: Record<View, string> = {
  outgoing: 'الصادر', incoming: 'الوارد', topics: 'ملفات المواضيع',
  register: 'السجل الرسمي', project: 'مراسلات المشروع',
}
const outgoingTabs = { all: 'الكل', drafts: 'المسودات', issued: 'الصادرة' } as const
type OutgoingTab = keyof typeof outgoingTabs
const hijriDate = new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura', {
  year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'UTC',
})
const riyadhDay = () => new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Riyadh',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
const normalizeSearch = (value: string) => value.toLowerCase().replace(/[٠-٩۰-۹]/g,
  digit => String(digit.charCodeAt(0) - (digit.charCodeAt(0) >= 1776 ? 1776 : 1632))).replace(/[^\p{L}\p{N}]/gu,'')
type ProjectChoice = {id:number;name:string}
const newForm = () => ({
  kind:'incoming' as Kind, subject:'', body:'', channel:'letter' as Channel, counterparty:'', reference:'',
  date:riyadhDay(), expires:'', due:'', restricted:true, project:'', topic:'',
  type:'letter' as 'letter' | 'invitation', replyTo: null as number | null, quotation: null as number | null,
  emailFrom:'', emailTo:'', emailAt:'',
})

export default function DocumentRegister({projectId,view = 'project',quotationId}: {projectId?:number;view?:View;quotationId?:number}) {
  const tenantId=useStore(s=>s.tenant?.id)
  const user=useStore(s=>s.currentUser)
  const admin=user?.role==='مدير عام'||user?.is_tenant_owner===true
  const canView=admin||user?.permissions?.some(p=>p==='documents_view'||p==='documents_edit')
  const canEdit=admin||user?.permissions?.includes('documents_edit')
  const restricted=admin||user?.permissions?.includes('documents_restricted')
  const canApprove=admin||user?.permissions?.includes('documents_approve')
  const canLink=admin||user?.permissions?.some(p=>p==='projects_view'||p==='projects_edit')
  if (!tenantId||!user||!canView) return <p className="card" style={{padding:16}}>لا توجد صلاحية للاطلاع على سجل الوثائق والمراسلات.</p>
  return <Register key={tenantId+':'+user.id+':'+String(projectId)+':'+String(restricted)+':'+String(canEdit)+':'+String(canLink)+':'+String(canApprove)+':'+view+':'+String(quotationId)} view={view} quotationId={quotationId} actorId={user.id} canApprove={!!canApprove} tenantId={tenantId} projectId={projectId} canEdit={!!canEdit} restricted={!!restricted} canLink={!!canLink}/>
}

function Register({tenantId,projectId,view,quotationId,canEdit,restricted,canLink,canApprove,actorId}:{tenantId:string;projectId?:number;view:View;quotationId?:number;canEdit:boolean;restricted:boolean;canLink:boolean;canApprove:boolean;actorId:number}) {
  const tenant = useStore(state => state.tenant)
  const [previewStyle, setPreviewStyle] = useState<LetterStyle | null>(null)
  const outgoing = view === 'outgoing'
  const [outgoingTab, setOutgoingTab] = useState<OutgoingTab>('all')
  const [pageNumber, setPageNumber] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [status, setStatus] = useState<Status | 'all'>('all')
  const [topics, setTopics] = useState<Topic[]>([])
  const [contexts, setContexts] = useState<Context[]>([])
  const [topicFilter, setTopicFilter] = useState('')
  const [projectFilter, setProjectFilter] = useState('')
  const [typeFilter, setTypeFilter] = useState('all')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [topicTitle, setTopicTitle] = useState('')
  const [topicProject, setTopicProject] = useState('')
  const [topicRestricted, setTopicRestricted] = useState(restricted)
  const [email, setEmail] = useState<{ row: RecordRow; original: EmailOriginal } | null>(null)
  const [thread, setThread] = useState<number | null>(null)
  const [requestId, setRequestId] = useState('')
  const [notice, setNotice] = useState('')
  const [rows,setRows]=useState<RecordRow[]>([])
  const [links,setLinks]=useState<LinkRow[]>([])
  const [projects,setProjects]=useState<ProjectChoice[]>([])
  const [form,setForm]=useState(newForm)
  const [letter,setLetter]=useState<{ row:RecordRow; data:LetterContent; body:string }|null>(null)
  const [open,setOpen]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [filter,setFilter]=useState<Kind|'all'>(view === 'outgoing' ? 'outgoing' : view === 'incoming' ? 'incoming' : 'all')
  const [search,setSearch]=useState('')
  const [searchBody, setSearchBody] = useState(false)
  const [bodyMatches, setBodyMatches] = useState<{ term: string; ids: number[]; failed: boolean } | null>(null)
  const [linkRecord,setLinkRecord]=useState('')
  const [linkProject,setLinkProject]=useState('')
  const [loading,setLoading]=useState(true)
  const [attachmentRecord,setAttachmentRecord]=useState<number|null>(null)
  const [dueFilter,setDueFilter]=useState<'all'|'expired'|'soon'>('all')
  const [today]=useState(()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Riyadh',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()))
  const daysUntil=(date:string|null)=>date?Math.round((Date.parse(date)-Date.parse(today))/86400000):null
  const load=useCallback(async()=>{
    setLoading(true);setError('')
    const [r,l,p,t,c]=await Promise.all([
      supabase.from('document_records').select('id,kind,subject,channel,counterparty,external_reference,record_date,expires_on,reply_due_on,confidentiality,workflow_status,internal_reference,created_by').eq('tenant_id',tenantId).order('record_date',{ascending:false}).order('id',{ascending:false}),
      supabase.from('document_project_links').select('record_id,project_id').eq('tenant_id',tenantId),
      canLink ? supabase.from('projects').select('id,name').eq('tenant_id',tenantId).order('name') : Promise.resolve({data:[],error:null}),
      supabase.from('document_topics').select('id,title,project_id,confidentiality').eq('tenant_id',tenantId).order('title'),
      supabase.from('document_context').select('record_id,topic_id,reply_to,quotation_id,quotation_reference,correspondence_type,email_at').eq('tenant_id',tenantId),
    ])
    if(r.error||l.error||p.error||t.error||c.error){setRows([]);setLinks([]);setProjects([]);setTopics([]);setContexts([]);setError('تعذر تحميل السجل. تحقق من الصلاحيات وجاهزية قاعدة البيانات.')}
    else {setRows((r.data||[]) as RecordRow[]);setLinks((l.data||[]) as LinkRow[]);setProjects((p.data||[]) as ProjectChoice[]);setTopics(t.data||[]);setContexts(c.data||[])}
    setLoading(false)
  },[tenantId,canLink])
  useEffect(()=>{void Promise.resolve().then(load)},[load])
  const bodyTerm = search.trim().slice(0,150)
  useEffect(() => {
    if (!searchBody || bodyTerm.length < 2) return
    const controller = new AbortController()
    const timeout = window.setTimeout(() => {
      void supabase.rpc('wathiq_search_correspondence_text', { p_tenant: tenantId, p_term: bodyTerm })
        .abortSignal(controller.signal).then(({data,error}) => {
          if (!controller.signal.aborted) setBodyMatches({ term: bodyTerm, ids: (data ?? []).map(Number), failed: Boolean(error) })
        })
    }, 300)
    return () => { window.clearTimeout(timeout); controller.abort() }
  }, [searchBody, bodyTerm, tenantId])

  const projectSet=new Set(links.filter(l=>l.project_id===projectId).map(l=>l.record_id))
  const scoped=rows.filter(r=>projectId===undefined||(r.kind!=='legal'&&projectSet.has(r.id)))
  const dueDate=(r:RecordRow)=>r.expires_on||r.reply_due_on
  const overdue=scoped.filter(r=>{const n=daysUntil(dueDate(r));return n!==null&&n<0}).length
  const upcoming=scoped.filter(r=>{const n=daysUntil(dueDate(r));return n!==null&&n>=0&&n<=30}).length
  const contextById = new Map(contexts.map(context => [context.record_id, context]))
  const outboundIds = new Set(scoped.filter(row => row.kind === 'outgoing').map(row => row.id))
  const sentLetterIds = new Set(contexts.filter(context => context.email_at && context.reply_to !== null
    && outboundIds.has(context.record_id)).map(context => context.reply_to))
  const term = normalizeSearch(search)
  const visible = scoped.filter(row => {
    const context = contextById.get(row.id)
    const days = daysUntil(dueDate(row))
    return (view !== 'register' || ['registered','numbered'].includes(row.workflow_status))
      && (view !== 'topics' || Boolean(topicFilter))
      && (!outgoing || outgoingTab === 'all' || (outgoingTab === 'drafts'
        ? row.workflow_status === 'draft'
        : ['registered','numbered'].includes(row.workflow_status)))
      && (filter === 'all' || row.kind === filter)
      && (status === 'all' || row.workflow_status === status)
      && (!topicFilter || context?.topic_id === Number(topicFilter))
      && (!projectFilter || links.some(link => link.record_id === row.id && link.project_id === Number(projectFilter)))
      && (!fromDate || row.record_date >= fromDate) && (!toDate || row.record_date <= toDate)
      && (typeFilter === 'all' || (typeFilter === 'email' ? row.channel === 'email'
        : row.channel === 'letter' && (context?.correspondence_type ?? 'letter') === typeFilter))
      && (dueFilter === 'all' || (days !== null && (dueFilter === 'expired' ? days < 0 : days >= 0 && days <= 30)))
      && (!term || (searchBody && bodyMatches?.term === bodyTerm && bodyMatches.ids.includes(row.id)) || [row.subject, row.counterparty, row.external_reference, row.internal_reference, context?.quotation_reference]
        .some(value => normalizeSearch(value ?? '').includes(term)))
  }).sort((left,right) => Number(Boolean(term && normalizeSearch(right.internal_reference ?? '') === term))
    - Number(Boolean(term && normalizeSearch(left.internal_reference ?? '') === term)))

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || !canEdit || !requestId) return
    const isLetter = form.kind === 'outgoing' && form.channel === 'letter'
    if (isLetter && !form.body.trim()) { setError('أدخل متن الخطاب قبل حفظ المسودة.'); return }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const isEmail = form.channel === 'email' && form.kind !== 'legal'
      const { data, error } = await supabase.rpc('wathiq_save_correspondence', {
        p_tenant: tenantId, p_request: requestId,
        p_fields: {
          kind: form.kind, channel: form.kind === 'legal' ? null : form.channel,
          subject: form.subject, body: isLetter ? form.body : null,
          counterparty: form.counterparty || null, reference: form.reference || null,
          date: form.date, expires: form.kind === 'legal' ? form.expires || null : null,
          due: form.kind === 'legal' ? null : form.due || null,
          confidentiality: form.restricted && restricted ? 'restricted' : 'normal',
          project: projectId ?? (form.project ? Number(form.project) : null),
          topic: form.topic ? Number(form.topic) : null,
          type: isLetter ? form.type : 'letter', reply_to: form.replyTo, quotation: form.quotation,
          email_from: isEmail ? form.emailFrom : null, email_to: isEmail ? form.emailTo : null,
          email_body: isEmail ? form.body : null, email_at: isEmail && form.emailAt ? `${form.emailAt}:00+03:00` : null,
        },
      })
      if (error || data == null) {
        setError(error?.code === '22023' ? 'تحقق من بيانات البريد وتاريخ الإرسال الفعلي بتوقيت السعودية.' : 'تعذر تسجيل المراسلة. تحقق من الصلاحيات والارتباطات.')
        return
      }
      setOpen(false)
      setNotice(isEmail ? 'تم توثيق البريد. أرفق الرسالة الأصلية أو النسخة المرسلة عند توفرها.' : isLetter ? 'تم حفظ مسودة الخطاب.' : 'تم تسجيل المراسلة.')
      await load()
      if (isEmail) setAttachmentRecord(Number(data))
    } catch {
      setError('تعذر إتمام العملية. يمكنك إعادة محاولة الحفظ.')
    } finally { setBusy(false) }
  }

  async function createTopic(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || !topicTitle.trim()) return
    setBusy(true)
    setError('')
    try {
      const { data, error } = await supabase.rpc('wathiq_create_document_topic', {
        p_tenant: tenantId, p_title: topicTitle, p_project: topicProject ? Number(topicProject) : null,
        p_restricted: topicRestricted && restricted,
      })
      if (error || data == null) { setError('تعذر إنشاء ملف الموضوع.'); return }
      setTopicTitle('')
      setTopicFilter(String(data))
      await load()
    } finally { setBusy(false) }
  }

  async function changeTopic(record: number, topic: string) {
    if (busy || !canEdit) return
    setBusy(true)
    setError('')
    try {
      const { error } = await supabase.rpc('wathiq_link_document_topic', {
        p_tenant: tenantId, p_record: record, p_topic: topic ? Number(topic) : null,
      })
      if (error) setError('تعذر تغيير ملف الموضوع. تحقق من الصلاحيات وتصنيف السرية.')
      else await load()
    } finally { setBusy(false) }
  }

  async function showEmail(row: RecordRow) {
    setError('')
    const {data,error} = await supabase.from('document_context').select('email_from,email_to,email_body,email_at')
      .eq('tenant_id', tenantId).eq('record_id', row.id).maybeSingle()
    if (error || !data) { setError('تعذّر فتح البريد المحفوظ.'); return }
    setLetter(null)
    setEmail({row,original:data})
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
      if(err){setError(err.code === '23514' ? 'احفظ متن الخطاب أو أرفق أصلًا معتمدًا، وتأكد من اجتياز المرفقات للفحص.' : 'تعذر تنفيذ الإجراء؛ تحقق من الصلاحيات وحالة المعاملة.');return}
      setLetter(null)
      await load()
    }catch{setError('تعذر تنفيذ الإجراء.')}finally{setBusy(false)}
  }
  async function openNew(kind: Kind, type: 'letter' | 'invitation' = 'letter', reply?: RecordRow, channel: Channel = 'letter') {
    const parent = reply ? contextById.get(reply.id) : undefined
    setRequestId(crypto.randomUUID())
    setForm({
      ...newForm(), kind, type, channel, replyTo: reply?.id ?? null, quotation: parent?.quotation_id ?? null,
      subject: reply ? `رد على: ${reply.subject}`.slice(0,300) : '',
      counterparty: reply?.counterparty ?? '',
      topic: parent?.topic_id ? String(parent.topic_id) : topicFilter,
      project: projectFilter,
      restricted: Boolean(reply ? reply.confidentiality === 'restricted' : restricted),
    })
    setLetter(null)
    setEmail(null)
    setOpen(true)
    const { data } = await supabase.from('tenants').select('name,logo_url,print_settings,cr_number,phone,address')
      .eq('id', tenantId).maybeSingle()
    if (data) setPreviewStyle({
      name: data.name, logo: data.logo_url, print: data.print_settings,
      cr: data.cr_number, phone: data.phone, address: data.address,
    })
  }

  const startQuote = useCallback(async (id: number) => {
    const {data,error} = await supabase.from('finance_quotations').select('id,quote_number,client_name')
      .eq('tenant_id',tenantId).eq('id',id).maybeSingle()
    if (error || !data) {setError('عرض السعر غير متاح لحسابك.');return}
    setRequestId(crypto.randomUUID())
    setForm({...newForm(),kind:'outgoing',channel:'email',quotation:id,
      subject:`إرسال عرض سعر ${data.quote_number}`,counterparty:data.client_name ?? ''})
    setOpen(true)
  },[tenantId])
  useEffect(() => {
    if (quotationId && canEdit) void Promise.resolve().then(() => startQuote(quotationId))
  }, [quotationId,canEdit,startQuote])

  const draftStyle = previewStyle ?? { name: tenant?.name, logo: tenant?.logo_url }
  const newLetter = form.kind === 'outgoing' && form.channel === 'letter'
  const selected=rows.find(r=>r.id===Number(linkRecord))
  const options=projects.filter(p=>!links.some(l=>l.record_id===Number(linkRecord)&&l.project_id===p.id))
  function rowActions(r: RecordRow) {
    return <>
      {contextById.get(r.id)?.email_at && <button className="btn btn-ghost" type="button" onClick={()=>void showEmail(r)}>عرض البريد</button>}
      {(contextById.get(r.id)?.reply_to || contexts.some(context=>context.reply_to===r.id)) &&
        <button className="btn btn-ghost" type="button" onClick={()=>setThread(r.id)}>سلسلة المراسلات</button>}
      {canEdit && r.kind==='incoming' && <button className="btn btn-ghost" type="button" onClick={()=>void openNew('outgoing','letter',r)}>رد بخطاب</button>}
      {canEdit && r.kind==='outgoing' && r.workflow_status==='numbered' && r.channel==='letter' &&
        <button className="btn btn-ghost" type="button" onClick={()=>void openNew('outgoing','letter',r,'email')}>توثيق الإرسال</button>}
      {r.kind==='outgoing'&&r.channel==='letter'&&<button className="btn btn-ghost" type="button"
        onClick={()=>void showLetter(r)}>فتح الخطاب</button>}
      {canEdit && topics.length > 0 && r.kind !== 'legal' && <label>
        <span className="sr-only">ملف موضوع مراسلة {r.subject}</span>
        <select className="input" disabled={busy} value={contextById.get(r.id)?.topic_id ?? ''} onChange={e=>void changeTopic(r.id,e.target.value)}>
          <option value="">بدون ملف موضوع</option>
          {topics.filter(topic=>topic.confidentiality!=='restricted'||r.confidentiality==='restricted')
            .map(topic=><option value={topic.id} key={topic.id}>{topic.title}</option>)}
        </select>
      </label>}
      {canEdit&&r.kind==='outgoing'&&r.workflow_status==='draft'&&<button className="btn btn-ghost" type="button" disabled={busy} onClick={()=>void transition(r.id,'submitted')}>رفع للاعتماد</button>}
      {canEdit&&canApprove&&r.kind==='outgoing'&&r.workflow_status==='submitted'&&r.created_by!==actorId&&<><button className="btn btn-ghost" type="button" disabled={busy} onClick={()=>void transition(r.id,'approved')}>اعتماد</button><button className="btn btn-ghost" type="button" disabled={busy} onClick={()=>void transition(r.id,'returned')}>إعادة</button></>}
      {canEdit&&canApprove&&r.kind==='outgoing'&&r.workflow_status==='approved'&&<button className="btn btn-ghost" type="button" disabled={busy} onClick={()=>void transition(r.id,'numbered')}>إصدار وتخصيص رقم</button>}
    </>
  }
  const totalPages = Math.max(1, Math.ceil(visible.length / pageSize))
  const page = Math.min(pageNumber, totalPages)
  const pageStart = (page - 1) * pageSize
  const pageEnd = Math.min(pageStart + pageSize, visible.length)
  const openRecord = (row: RecordRow) => {
    if (contextById.get(row.id)?.email_at) void showEmail(row)
    else if (row.channel === 'letter') void showLetter(row)
    else setAttachmentRecord(row.id)
  }
  const recordStatus = (row: RecordRow) => contextById.get(row.id)?.email_at || sentLetterIds.has(row.id)
    ? 'إرسال موثّق' : states[row.workflow_status]

  return <section dir="rtl" className={outgoing ? "outgoing-workspace" : undefined} style={{display:'grid',gap:12}}>
    <div className={outgoing ? 'correspondence-toolbar outgoing-heading' : 'correspondence-toolbar'}>
      <h1>{outgoing ? 'المراسلات الصادرة' : viewNames[view]}</h1>
      {outgoing && <div className="outgoing-actions">
        {canEdit && (open
          ? <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>إغلاق النموذج</button>
          : <>
            <button type="button" className="btn btn-primary" onClick={() => void openNew('outgoing')}>＋ خطاب جديد</button>
            <button type="button" className="btn btn-secondary" onClick={() => void openNew('outgoing','invitation')}>دعوة جديدة</button>
            <details className="correspondence-new">
              <summary className="btn btn-secondary">المزيد</summary>
              <div className="card"><button type="button" className="btn btn-ghost" onClick={() => void openNew('outgoing','letter',undefined,'email')}>توثيق بريد مرسل</button></div>
            </details>
          </>)}
        <Link className="btn btn-secondary" href="/documents/register">السجل الرسمي</Link>
      </div>}
      {!outgoing && canEdit && (projectId === undefined || canLink) && view !== 'topics' && (
        open ? <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>إغلاق النموذج</button>
          : <details className="correspondence-new">
            <summary className="btn btn-primary">{view === 'incoming' ? 'تسجيل وارد' : 'مراسلة جديدة'}</summary>
            <div className="card">
              {view !== 'incoming' && view !== 'register' && <>
                <button type="button" className="btn btn-ghost" onClick={() => void openNew('outgoing')}>خطاب جديد</button>
                <button type="button" className="btn btn-ghost" onClick={() => void openNew('outgoing','invitation')}>دعوة جديدة</button>
                <button type="button" className="btn btn-ghost" onClick={() => void openNew('outgoing','letter',undefined,'email')}>توثيق بريد مرسل</button>
              </>}
              {view !== 'outgoing' && view !== 'register' && <>
                <button type="button" className="btn btn-ghost" onClick={() => void openNew('incoming')}>خطاب وارد</button>
                <button type="button" className="btn btn-ghost" onClick={() => void openNew('incoming','letter',undefined,'email')}>حفظ بريد وارد</button>
              </>}
              {view === 'register' && <>
                <button type="button" className="btn btn-ghost" onClick={() => void openNew('legal')}>تسجيل وثيقة قانونية</button>
                <button type="button" className="btn btn-ghost" onClick={() => void openNew('internal','letter',undefined,'internal')}>تسجيل مراسلة داخلية</button>
              </>}
            </div>
          </details>
      )}
    </div>
    {view === 'topics' && <section className="card correspondence-fields">
      {canEdit && <details className="correspondence-options">
        <summary>ملف موضوع جديد</summary>
        <form className="correspondence-fields" onSubmit={createTopic}>
          <label>اسم الموضوع<input className="input" required maxLength={160} value={topicTitle} onChange={e=>setTopicTitle(e.target.value)} /></label>
          {canLink && <label>المشروع<select className="input" value={topicProject} onChange={e=>setTopicProject(e.target.value)}>
            <option value="">موضوع مستقل</option>{projects.map(project=><option key={project.id} value={project.id}>{project.name}</option>)}
          </select></label>}
          {restricted && <label><input type="checkbox" checked={topicRestricted} onChange={e=>setTopicRestricted(e.target.checked)} /> ملف مقيد</label>}
          <button className="btn btn-primary" disabled={busy}>حفظ ملف الموضوع</button>
        </form>
      </details>}
      <div className="correspondence-topic-list">{topics.map(topic=><button key={topic.id} type="button"
        className={'btn '+(String(topic.id)===topicFilter?'btn-primary':'btn-secondary')}
        aria-pressed={String(topic.id)===topicFilter} onClick={()=>setTopicFilter(String(topic.id))}>{topic.title}</button>)}</div>
      {!topics.length && <p>لا توجد ملفات مواضيع متاحة.</p>}
      {topicFilter && canEdit && !open && <button className="btn btn-secondary" type="button" onClick={()=>void openNew('outgoing')}>خطاب جديد في الموضوع</button>}
    </section>}
    {!outgoing && <>
    <div className="correspondence-filters">
      <input className="input" aria-label="بحث" placeholder="ابحث بالرقم أو الموضوع أو الجهة" value={search} onChange={e=>setSearch(e.target.value)}/>
      {view !== 'incoming' && view !== 'outgoing' && <select className="input" aria-label="اتجاه المراسلة" value={filter} onChange={e=>{setFilter(e.target.value as Kind|'all');setStatus('all')}}><option value="all">كل الأنواع</option>{Object.entries(kinds).filter(([k])=>projectId===undefined||k!=='legal').map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>}
      <select className="input" aria-label="حالة المراسلة" value={status} onChange={e=>setStatus(e.target.value as Status|'all')}><option value="all">كل الحالات</option>{Object.entries(states).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select>
      <select className="input" aria-label="نوع المستند" value={typeFilter} onChange={e=>setTypeFilter(e.target.value)}>
        <option value="all">كل المستندات</option><option value="letter">خطابات</option>
        <option value="invitation">دعوات</option><option value="email">بريد إلكتروني</option>
      </select>
      {projectId === undefined && canLink && <select className="input" aria-label="المشروع" value={projectFilter} onChange={e=>setProjectFilter(e.target.value)}>
        <option value="">كل المشاريع</option>{projects.map(project=><option key={project.id} value={project.id}>{project.name}</option>)}
      </select>}
      {view !== 'topics' && topics.length > 0 && <select className="input" aria-label="ملف الموضوع" value={topicFilter} onChange={e=>setTopicFilter(e.target.value)}>
        <option value="">كل المواضيع</option>{topics.map(topic=><option key={topic.id} value={topic.id}>{topic.title}</option>)}
      </select>}
      <label><input type="checkbox" checked={searchBody} onChange={e=>setSearchBody(e.target.checked)} /> شمول متن الخطاب والبريد</label>
      {searchBody && bodyTerm.length >= 2 && (
        bodyMatches?.term !== bodyTerm ? <span role="status">جارٍ البحث في النص…</span>
          : bodyMatches.failed ? <span role="alert">تعذّر البحث في المتن.</span> : null
      )}
      <label>من تاريخ<input className="input" type="date" value={fromDate} onChange={e=>setFromDate(e.target.value)} /></label>
      <label>إلى تاريخ<input className="input" type="date" min={fromDate} value={toDate} onChange={e=>setToDate(e.target.value)} /></label>
    </div>
    <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
      <button type="button" className="btn btn-ghost" aria-pressed={dueFilter==='all'} onClick={()=>setDueFilter('all')}>كل السجلات</button>
      <button type="button" className="btn btn-ghost" aria-pressed={dueFilter==='expired'} onClick={()=>setDueFilter('expired')}>تجاوز الموعد ({overdue})</button>
      <button type="button" className="btn btn-ghost" aria-pressed={dueFilter==='soon'} onClick={()=>setDueFilter('soon')}>خلال 30 يوماً ({upcoming})</button>
    </div>
    </>}
    {open&&<form className="card" style={{padding:12,display:'grid',gap:8}} onSubmit={save}>
      <label>الاتجاه <select className="input" disabled={Boolean(form.replyTo || form.quotation) || view === 'incoming' || view === 'outgoing'} value={form.kind} onChange={e=>setForm({...form,kind:e.target.value as Kind})}>{Object.entries(kinds).filter(([k])=>projectId===undefined||k!=='legal').map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      <label>الموضوع <input className="input" required maxLength={300} value={form.subject} onChange={e=>setForm({...form,subject:e.target.value})}/></label>
      {form.kind!=='legal'&&<label>الوسيلة <select className="input" disabled={Boolean(form.quotation)} value={form.channel} onChange={e=>setForm({...form,channel:e.target.value as Channel})}>{Object.entries(channels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>}
      <label>الجهة <input className="input" maxLength={300} value={form.counterparty} onChange={e=>setForm({...form,counterparty:e.target.value})}/></label>
      {form.replyTo && <p>رد على {rows.find(row => row.id === form.replyTo)?.subject ?? 'المراسلة المرتبطة'}</p>}
      {newLetter && <label>نوع الصادر<select className="input" value={form.type} onChange={e=>setForm({...form,type:e.target.value as 'letter'|'invitation'})}>
        <option value="letter">خطاب</option><option value="invitation">دعوة</option>
      </select></label>}
      {form.channel === 'email' && form.kind !== 'legal' && <div className="correspondence-fields">
        <label>من<input className="input" required type="email" dir="ltr" maxLength={320} value={form.emailFrom} onChange={e=>setForm({...form,emailFrom:e.target.value})} /></label>
        <label>إلى<input className="input" required type="email" multiple dir="ltr" maxLength={1200} value={form.emailTo} onChange={e=>setForm({...form,emailTo:e.target.value})} /></label>
        <label>تاريخ ووقت البريد الفعلي بتوقيت السعودية<input className="input" type="datetime-local" required value={form.emailAt} onChange={e=>setForm({...form,emailAt:e.target.value})} /></label>
        <label>نص البريد<textarea className="input" rows={8} maxLength={20000} value={form.body} onChange={e=>setForm({...form,body:e.target.value})} /></label>
      </div>}
      <details className="correspondence-options"><summary>خيارات المراسلة</summary>
      <label>المرجع الخارجي <input className="input" maxLength={200} value={form.reference} onChange={e=>setForm({...form,reference:e.target.value})}/></label>
      <label>التاريخ <input className="input" required type="date" value={form.date} onChange={e=>setForm({...form,date:e.target.value})}/></label>
      {form.kind==='legal'?<label>تاريخ الانتهاء <input className="input" type="date" min={form.date} value={form.expires} onChange={e=>setForm({...form,expires:e.target.value})}/></label>:<label>موعد الرد <input className="input" type="date" value={form.due} onChange={e=>setForm({...form,due:e.target.value})}/></label>}
      {projectId===undefined&&canLink&&form.kind!=='legal'&&<label>المشروع (اختياري) <select className="input" value={form.project} onChange={e=>setForm({...form,project:e.target.value})}><option value="">بدون ارتباط</option>{projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
      {form.kind !== 'legal' && topics.length > 0 && <label>ملف الموضوع<select className="input" value={form.topic} onChange={e=>setForm({...form,topic:e.target.value,restricted:form.restricted || topics.some(topic=>String(topic.id)===e.target.value && topic.confidentiality==='restricted')})}>
        <option value="">بدون ملف موضوع</option>{topics.map(topic=><option key={topic.id} value={topic.id}>{topic.title}</option>)}
      </select></label>}
      </details>
      {restricted&&<label><input type="checkbox" checked={form.restricted} onChange={e=>setForm({...form,restricted:e.target.checked})}/> سجل مقيد</label>}
      {newLetter && <div className="correspondence-editor-grid">
        <LetterEditor tenant={tenantId} restricted={form.restricted && restricted} body={form.body}
          onChange={body=>setForm(previous=>({...previous,body}))} />
        <LetterPreview letter={{ body: form.body, style: draftStyle, issued_at: null, reference: null }}
          subject={form.subject} recipient={form.counterparty} date={form.date} />
      </div>}
      <div className="correspondence-save"><button className="btn btn-primary" disabled={busy} type="submit">{newLetter ? 'حفظ مسودة الخطاب' : 'حفظ بيانات السجل'}</button></div>
    </form>}
    {notice && <p role="status">{notice}</p>}
    {error&&<p role="alert" style={{color:'#b91c1c'}}>{error}</p>}
    {outgoing && <div className="outgoing-tabs" role="group" aria-label="حالة الصادر">
      {Object.entries(outgoingTabs).map(([key, label]) => <button key={key} type="button" className="btn btn-ghost"
        aria-pressed={outgoingTab === key} onClick={() => {setOutgoingTab(key as OutgoingTab);setPageNumber(1)}}>{label}</button>)}
    </div>}
    {outgoing ? <div className="card outgoing-list">
      <div className="outgoing-search">
        <input className="input" type="search" aria-label="بحث في الصادر" placeholder="ابحث بالرقم أو الموضوع أو الجهة"
          value={search} onChange={e=>{setSearch(e.target.value);setPageNumber(1)}} />
      </div>
      {loading ? <p className="outgoing-empty" role="status">جارٍ تحميل الصادر…</p> :
        !visible.length ? <p className="outgoing-empty">لا توجد مراسلات مطابقة.</p> :
          <table className="outgoing-table">
            <thead><tr>
              <th scope="col">الرقم</th><th scope="col">الموضوع</th><th scope="col">التاريخ</th>
              <th scope="col">الحالة</th><th scope="col"><span className="sr-only">الإجراءات</span></th>
            </tr></thead>
            <tbody>{visible.slice(pageStart,pageEnd).map(row => {
              const context = contextById.get(row.id)
              return <tr key={row.id}>
                <td data-label="الرقم"><bdi>{row.internal_reference ?? context?.quotation_reference ?? '—'}</bdi></td>
                <td data-label="الموضوع">
                  <button className="outgoing-subject" type="button" onClick={()=>openRecord(row)}>{row.subject}</button>
                  {row.counterparty && <small>إلى {row.counterparty}</small>}
                </td>
                <td data-label="التاريخ"><bdi>{hijriDate.format(new Date(row.record_date + 'T00:00:00Z'))}</bdi><small><bdi>{row.record_date}</bdi></small></td>
                <td data-label="الحالة"><span className={`badge ${['registered','numbered'].includes(row.workflow_status)?'badge-green':'badge-gray'}`}>{recordStatus(row)}</span></td>
                <td>
                  <details className="outgoing-row-menu" name="outgoing-actions">
                    <summary className="btn btn-ghost" aria-label={`إجراءات ${row.subject}`}>⋮</summary>
                    <div className="card" onClick={event=>{
                      if (event.target instanceof Element && event.target.closest('button')) event.currentTarget.parentElement?.removeAttribute('open')
                    }}>
                      <button className="btn btn-ghost" type="button" onClick={()=>setAttachmentRecord(row.id)}>المرفقات</button>
                      {rowActions(row)}
                    </div>
                  </details>
                </td>
              </tr>
            })}</tbody>
          </table>}
      {!loading && visible.length > 0 && <div className="outgoing-footer">
        <span>عرض {pageStart + 1} إلى {pageEnd} من {visible.length}</span>
        <div className="outgoing-actions">
          {totalPages > 1 && <>
            <button className="btn btn-secondary" type="button" disabled={page <= 1} onClick={()=>setPageNumber(page-1)}>السابق</button>
            <button className="btn btn-secondary" type="button" disabled={page >= totalPages} onClick={()=>setPageNumber(page+1)}>التالي</button>
          </>}
          <label>لكل صفحة <select className="input" value={pageSize} onChange={e=>{setPageSize(Number(e.target.value));setPageNumber(1)}}>
            {[10,25,50].map(size=><option key={size} value={size}>{size}</option>)}
          </select></label>
        </div>
      </div>}
    </div> : (loading ?<p>جاري تحميل السجل…</p>:<div className="card" style={{overflowX:'auto'}}><table style={{width:'100%',borderCollapse:'collapse',fontSize:13}}><thead><tr>{['الرقم والتاريخ','الموضوع','النوع','الجهة والمرجع','موعد الرد','المشاريع','الحالة والإجراء'].map(h=><th key={h} style={{textAlign:'right',padding:8}}>{h}</th>)}</tr></thead><tbody>
      {visible.map(r=><tr key={r.id} style={{borderTop:'1px solid var(--border)'}}><td style={{padding:8}}>{r.record_date}<br/>{r.internal_reference||contextById.get(r.id)?.quotation_reference||'—'}</td><td style={{padding:8}}>{r.subject}{r.confidentiality==='restricted'?' 🔒':''}<br/><button className="btn btn-ghost" type="button" onClick={()=>setAttachmentRecord(r.id)}>المرفقات</button></td><td style={{padding:8}}>{kinds[r.kind]}{r.channel?' / '+(contextById.get(r.id)?.correspondence_type==='invitation'?'دعوة':channels[r.channel]):''}</td><td style={{padding:8}}>{r.counterparty||'—'}<br/>{r.external_reference}</td><td style={{padding:8}}>{r.expires_on||r.reply_due_on||'—'}</td><td style={{padding:8}}>{links.filter(l=>l.record_id===r.id).map(l=><div key={l.project_id}>{projects.find(p=>p.id===l.project_id)?.name||'مشروع مرتبط'} {canEdit&&canLink&&<button type="button" className="btn btn-ghost" disabled={busy} onClick={()=>void changeLink(r.id,l.project_id,false)}>فك الربط</button>}</div>)}</td><td style={{padding:8}}>{(contextById.get(r.id)?.email_at && r.kind === 'outgoing') || sentLetterIds.has(r.id) ? 'إرسال موثّق' : states[r.workflow_status]}
      {rowActions(r)}
      </td></tr>)}
      {!visible.length&&<tr><td colSpan={7} style={{padding:16,textAlign:'center'}}>لا توجد سجلات مطابقة.</td></tr>}
    </tbody></table></div>)}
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
    {email && <section className="card correspondence-fields">
      <div className="correspondence-toolbar"><h2>{email.row.subject}</h2><button className="btn btn-ghost" type="button" onClick={()=>setEmail(null)}>إغلاق</button></div>
      <p>من <bdi>{email.original.email_from}</bdi> إلى <bdi>{email.original.email_to}</bdi></p>
      <time dateTime={email.original.email_at}>{new Date(email.original.email_at).toLocaleString('ar-SA',{timeZone:'Asia/Riyadh'})}</time>
      <p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{email.original.email_body}</p>
      <button className="btn btn-secondary" type="button" onClick={()=>setAttachmentRecord(email.row.id)}>المرفقات والرسالة الأصلية</button>
    </section>}
    {thread !== null && <section className="card correspondence-fields">
      <div className="correspondence-toolbar"><h2>سلسلة المراسلات</h2><button className="btn btn-ghost" type="button" onClick={()=>setThread(null)}>إغلاق</button></div>
      <ol>{getThreadRows(thread,rows,contexts).map(row=><li key={row.id}>
        <span>{row.record_date} · {row.subject}</span>
        {contextById.get(row.id)?.email_at ? <button className="btn btn-ghost" type="button" onClick={()=>void showEmail(row)}>عرض البريد</button>
          : row.kind==='outgoing' && row.channel==='letter' && <button className="btn btn-ghost" type="button" onClick={()=>void showLetter(row)}>فتح الخطاب</button>}
        <button className="btn btn-ghost" type="button" onClick={()=>setAttachmentRecord(row.id)}>المرفقات</button>
      </li>)}</ol>
    </section>}
    {attachmentRecord!==null&&scoped.some(r=>r.id===attachmentRecord)&&<div className="card" style={{padding:12}}>
      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}><strong>{rows.find(r=>r.id===attachmentRecord)?.subject}</strong><button type="button" className="btn btn-ghost" onClick={()=>setAttachmentRecord(null)}>إغلاق</button></div>
      <DocumentAttachments key={attachmentRecord} tenantId={tenantId} recordId={attachmentRecord} canUpload={canEdit&&rows.some(r=>r.id===attachmentRecord&&['registered','draft'].includes(r.workflow_status))}/>
    </div>}
    {!outgoing&&projectId===undefined&&canEdit&&canLink&&<div className="card" style={{padding:12,display:'flex',gap:8,flexWrap:'wrap'}}>
      <select className="input" aria-label="المراسلة" value={linkRecord} onChange={e=>{setLinkRecord(e.target.value);setLinkProject('')}}><option value="">اختر مراسلة سابقة</option>{rows.filter(r=>r.kind!=='legal'&&(r.confidentiality!=='restricted'||restricted)).map(r=><option key={r.id} value={r.id}>{r.subject}</option>)}</select>
      <select className="input" aria-label="المشروع الإضافي" value={linkProject} onChange={e=>setLinkProject(e.target.value)}><option value="">اختر مشروعًا</option>{options.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>
      <button type="button" className="btn btn-primary" disabled={busy||!selected||!linkProject} onClick={()=>void changeLink(Number(linkRecord),Number(linkProject),true)}>ربط بمشروع</button>
    </div>}
  </section>
}

function getThreadRows(id: number, rows: RecordRow[], contexts: Context[]) {
  const visible = new Set(rows.map(row => row.id))
  const ids = new Set([id])
  let added = true
  while (added) {
    added = false
    for (const context of contexts) {
      if (!context.reply_to || !visible.has(context.reply_to) || !visible.has(context.record_id)) continue
      if (ids.has(context.record_id) === ids.has(context.reply_to)) continue
      ids.add(context.record_id)
      ids.add(context.reply_to)
      added = true
    }
  }
  return rows.filter(row => ids.has(row.id)).sort((a,b)=>a.record_date.localeCompare(b.record_date)||a.id-b.id)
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
