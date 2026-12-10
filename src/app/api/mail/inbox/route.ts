import {NextResponse} from 'next/server'
import {requireMailOwner,MailError} from '@/lib/mail/owner'
import {isProvider,exchange,providerGet,seal,unseal} from '@/lib/mail/oauth'
export const runtime='nodejs'
export const dynamic='force-dynamic'
const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'}
type Stored={access:string;refresh:string;expires:number}
type MailRow={id:string;subject:string;sender:string;date:string;preview:string}
type GmailMessage={id:string;snippet?:string;internalDate?:string;payload?:{headers?:{name:string;value:string}[]}}
type GraphMessage={id:string;subject?:string;from?:{emailAddress?:{name?:string;address?:string}};receivedDateTime?:string;bodyPreview?:string}
export async function GET(request:Request){
 try{
  const {db,tenantId,employeeId}=await requireMailOwner()
  const id=new URL(request.url).searchParams.get('account')||''
  if(!/^[0-9a-f-]{36}$/i.test(id))throw new MailError(400,'اختر حساباً.')
  const {data:a,error}=await db.from('mail_accounts').select('id,provider,provider_subject,token_ciphertext,revision').eq('id',id).eq('tenant_id',tenantId).eq('employee_id',employeeId).maybeSingle()
  if(error||!a||!isProvider(a.provider))throw new MailError(404,'الحساب غير متاح.')
  const provider=a.provider,aad=tenantId+':'+employeeId+':'+provider+':'+a.provider_subject
  let token=JSON.parse(unseal(a.token_ciphertext,aad)) as Stored
  if(token.expires<Date.now()+60000){
   const t=await exchange(provider,{grant_type:'refresh_token',refresh_token:token.refresh})
   token={access:t.access_token,refresh:t.refresh_token||token.refresh,expires:Date.now()+t.expires_in*1000}
   const saved=await db.from('mail_accounts').update({token_ciphertext:seal(JSON.stringify(token),aad),revision:crypto.randomUUID(),updated_at:new Date().toISOString()}).eq('id',id).eq('tenant_id',tenantId).eq('employee_id',employeeId).eq('revision',a.revision).select('id').maybeSingle()
   if(saved.error||!saved.data)throw new MailError(409,'تم تحديث الحساب بالتزامن. حاول مجدداً.')
  }
  let rows:MailRow[]
  if(provider==='google'){
   const list=await providerGet<{messages?:{id:string}[]}>(new URL('https://www.googleapis.com/gmail/v1/users/me/messages?labelIds=INBOX&maxResults=20'),token.access)
   rows=await Promise.all((list.messages||[]).slice(0,20).map(async item=>{
    const url=new URL('https://www.googleapis.com/gmail/v1/users/me/messages/'+encodeURIComponent(item.id))
    url.searchParams.set('format','metadata')
    for(const name of ['Subject','From','Date'])url.searchParams.append('metadataHeaders',name)
    const m=await providerGet<GmailMessage>(url,token.access)
    const h=(name:string)=>m.payload?.headers?.find(x=>x.name.toLowerCase()===name)?.value||''
    return {id:m.id,subject:h('subject'),sender:h('from'),date:m.internalDate?new Date(Number(m.internalDate)).toISOString():h('date'),preview:m.snippet||''}
   }))
  }else{
   const url=new URL('https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages')
   url.search=new URLSearchParams({'$top':'20','$select':'id,subject,from,receivedDateTime,bodyPreview','$orderby':'receivedDateTime desc'}).toString()
   const result=await providerGet<{value:GraphMessage[]}>(url,token.access)
   rows=(result.value||[]).map(m=>({id:m.id,subject:m.subject||'',sender:m.from?.emailAddress?.address||'',date:m.receivedDateTime||'',preview:m.bodyPreview||''}))
  }
  return NextResponse.json({messages:rows},{headers})
 }catch(e){return NextResponse.json({error:e instanceof MailError?e.publicMessage:'تعذر تحميل البريد. حاول مجدداً.'},{status:e instanceof MailError?e.status:503,headers})}
}
