import {NextResponse} from 'next/server'
import {configuredOrigin,requireMailOwner} from '@/lib/mail/owner'
import {configured,exchange,hashState,isProvider,profile,seal,unseal} from '@/lib/mail/oauth'
export const runtime='nodejs'
export const dynamic='force-dynamic'
export async function GET(request:Request,{params}:{params:Promise<{provider:string}>}){
 let origin:string
 try{origin=configuredOrigin()}catch{return NextResponse.json({error:'إعدادات البريد غير مكتملة.'},{status:503,headers:{'Cache-Control':'no-store'}})}
 const finish=(status:string)=>NextResponse.redirect(origin+'/mail?connection='+status,{status:303,headers:{'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'}})
 try{
  const {provider}=await params
  if(!isProvider(provider))return finish('failed')
  const {db,tenantId,employeeId}=await requireMailOwner()
  const query=new URL(request.url).searchParams
  const state=query.get('state')||'',code=query.get('code')||''
  if(!/^[A-Za-z0-9_-]{43}$/.test(state)||code.length>8192)return finish('failed')
  const digest=hashState(state)
  const {data,error}=await db.from('mail_oauth_states').delete().eq('state_hash',digest).eq('tenant_id',tenantId).eq('employee_id',employeeId).eq('provider',provider).gt('expires_at',new Date().toISOString()).select('verifier_ciphertext').maybeSingle()
  if(error||!data||query.has('error')||!code)return finish('failed')
  const verifier=unseal(data.verifier_ciphertext,tenantId+':'+employeeId+':'+provider+':'+digest)
  const token=await exchange(provider,{grant_type:'authorization_code',code,redirect_uri:configured(provider).redirect,code_verifier:verifier})
  if(!token.refresh_token)return finish('failed')
  const account=await profile(provider,token.access_token)
  const aad=tenantId+':'+employeeId+':'+provider+':'+account.subject
  const ciphertext=seal(JSON.stringify({access:token.access_token,refresh:token.refresh_token,expires:Date.now()+token.expires_in*1000}),aad)
  const saved=await db.from('mail_accounts').upsert({tenant_id:tenantId,employee_id:employeeId,provider,provider_subject:account.subject,email:account.email,token_ciphertext:ciphertext,revision:crypto.randomUUID(),updated_at:new Date().toISOString()},{onConflict:'tenant_id,employee_id,provider,provider_subject'})
  return finish(saved.error?'failed':'connected')
 }catch{return finish('failed')}
}
