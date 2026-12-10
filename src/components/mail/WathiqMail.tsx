'use client'
import {useCallback,useEffect,useState} from 'react'
import {Mail,Inbox,RefreshCw,ShieldCheck,Link2} from 'lucide-react'
import {useStore} from '@/hooks/useStore'
type Provider='google'|'microsoft'
type Account={id:string;provider:Provider;email:string}
type Message={id:string;subject:string;sender:string;date:string;preview:string}
const providerName={google:'Gmail',microsoft:'Microsoft 365 / Outlook'}
async function request<T>(path:string,options?:RequestInit):Promise<T>{
 const response=await fetch('/api/mail/'+path,{...options,cache:'no-store',credentials:'same-origin'})
 const data=await response.json()
 if(!response.ok)throw new Error(data.error||'تعذر الاتصال بالبريد.')
 return data as T
}
export default function WathiqMail(){
 const user=useStore(s=>s.currentUser),tenant=useStore(s=>s.tenant?.id)
 if(!tenant||!user)return <p>سجل الدخول للوصول إلى بريدك.</p>
 return <Mailbox key={tenant+':'+user.id}/>
}
function Mailbox(){
 const [accounts,setAccounts]=useState<Account[]>([])
 const [providers,setProviders]=useState({google:false,microsoft:false})
 const [account,setAccount]=useState('')
 const [messages,setMessages]=useState<Message[]>([])
 const [selected,setSelected]=useState<Message|null>(null)
 const [search,setSearch]=useState('')
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 const [loading,setLoading]=useState(true)
 const load=useCallback(async()=>{
  setLoading(true)
  try{const r=await request<{accounts:Account[];providers:{google:boolean;microsoft:boolean}}>('accounts');setAccounts(r.accounts);setProviders(r.providers);setAccount(old=>r.accounts.some(a=>a.id===old)?old:r.accounts[0]?.id||'')}
  catch(e){setError(e instanceof Error?e.message:'تعذر تحميل الحسابات.')}
  finally{setLoading(false)}
 },[])
 useEffect(()=>{void Promise.resolve().then(load)},[load])
 useEffect(()=>{
  if(!account)return
  let active=true
  void request<{messages:Message[]}>('inbox?account='+encodeURIComponent(account)).then(r=>{if(active)setMessages(r.messages)}).catch(e=>{if(active)setError(e instanceof Error?e.message:'تعذر تحميل الرسائل.')})
  return ()=>{active=false}
 },[account])
 async function connect(provider:Provider){
  setBusy(true);setError('')
  try{const r=await request<{url:string}>('accounts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({provider})});const url=new URL(r.url);if(!['https://accounts.google.com','https://login.microsoftonline.com'].includes(url.origin))throw new Error('رابط غير مسموح.');window.location.assign(url)}
  catch(e){setError(e instanceof Error?e.message:'تعذر الربط.');setBusy(false)}
 }
 async function refresh(){
  if(!account||busy)return
  setBusy(true);setError('')
  try{const r=await request<{messages:Message[]}>('inbox?account='+encodeURIComponent(account));setMessages(r.messages);setSelected(null)}
  catch(e){setError(e instanceof Error?e.message:'تعذر التحديث.')}
  finally{setBusy(false)}
 }
 async function disconnect(){
  if(!account||busy||!window.confirm('إزالة الربط من وثيق؟ لن تحذف رسائلك من مزود البريد. لإلغاء التفويض بالكامل، راجع إعدادات المزود.'))return
  setBusy(true);setError('')
  try{await request('accounts?id='+encodeURIComponent(account),{method:'DELETE'});setAccount('');setMessages([]);setSelected(null);await load()}
  catch(e){setError(e instanceof Error?e.message:'تعذر إزالة الربط.')}
  finally{setBusy(false)}
 }
 const filtered=messages.filter(m=>(m.subject+' '+m.sender+' '+m.preview).toLowerCase().includes(search.toLowerCase()))
 return <section dir="rtl" style={{display:'grid',gap:12}}>
  <div className="card" style={{padding:16,display:'flex',gap:12,alignItems:'center',flexWrap:'wrap'}}>
   <Mail size={28}/><div style={{flex:1}}><h2 style={{margin:0}}>بريد وثيق | Wathiq Mail</h2><p style={{margin:0}}>صندوق بريدك المهني المستقل — قراءة أولية آمنة</p></div>
   <button className="btn btn-ghost" disabled={!account||busy} onClick={refresh}><RefreshCw size={16}/> تحديث</button>
  </div>
  <div className="card" style={{padding:12,display:'flex',gap:8,flexWrap:'wrap',alignItems:'center'}}>
   <ShieldCheck size={18}/><span>لا يطلع مدير الشركة على بريد الموظف تلقائياً.</span>
   {(['google','microsoft'] as const).map(p=><button key={p} className="btn btn-primary" disabled={busy||!providers[p]} onClick={()=>void connect(p)}><Link2 size={16}/> ربط {providerName[p]}</button>)}
   {!loading&&!providers.google&&!providers.microsoft&&<span>الربط يحتاج إلى إعداد OAuth لدى مسؤول النظام.</span>}
  </div>
  {error&&<p role="alert" className="card" style={{padding:12}}>{error}</p>}
  {loading?<p>جارٍ تحميل الحسابات...</p>:accounts.length===0?<div className="card" style={{padding:32,textAlign:'center'}}><Inbox size={36}/><h3>لا توجد حسابات بريد مرتبطة</h3><p>أضف حسابك بعد اكتمال إعداد المزود. لا توجد رسائل تجريبية.</p></div>:<>
   <div style={{display:'flex',gap:8,flexWrap:'wrap'}}><select className="input" aria-label="حساب البريد" disabled={busy} value={account} onChange={e=>{setAccount(e.target.value);setMessages([]);setSelected(null);setError('')}}>{accounts.map(a=><option key={a.id} value={a.id}>{a.email} — {providerName[a.provider]}</option>)}</select><input className="input" aria-label="بحث في الرسائل المعروضة" placeholder="بحث في آخر 20 رسالة" value={search} onChange={e=>setSearch(e.target.value)}/><button className="btn btn-ghost" disabled={busy} onClick={disconnect}>إزالة الربط</button></div>
   <div className="card" style={{padding:12,overflowX:'auto'}}><h3>الوارد</h3><table className="table" style={{width:'100%'}}><thead><tr><th>المرسل</th><th>الموضوع</th><th>التاريخ</th></tr></thead><tbody>{filtered.map(m=><tr key={m.id}><td dir="auto">{m.sender}</td><td><button type="button" className="btn btn-ghost" onClick={()=>setSelected(m)} dir="auto">{m.subject||'(دون موضوع)'}</button></td><td>{m.date?new Date(m.date).toLocaleString('ar-SA'):''}</td></tr>)}</tbody></table>{!filtered.length&&<p>لا توجد رسائل معروضة.</p>}</div>
   {selected&&<article className="card" style={{padding:16,whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}><h3 dir="auto">{selected.subject}</h3><p dir="auto">{selected.sender}</p><p dir="auto">{selected.preview||'لا توجد معاينة نصية.'}</p><small>معاينة فقط؛ قراءة الرسالة الكاملة والمرفقات والإرسال والأرشفة قيد التطوير.</small></article>}
  </>}
 </section>
}
