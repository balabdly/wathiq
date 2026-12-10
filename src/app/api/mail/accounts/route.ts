import {NextResponse} from 'next/server'
import {requireMailOwner,requireSameOrigin,MailError} from '@/lib/mail/owner'
import {authUrl,hashState,isProvider,randomState,seal,providerReady} from '@/lib/mail/oauth'

export const runtime='nodejs'
export const dynamic='force-dynamic'
const noCache={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'}
function failure(e:unknown){return NextResponse.json({error:e instanceof MailError?e.publicMessage:'تعذر تنفيذ طلب البريد.'},{status:e instanceof MailError?e.status:503,headers:noCache})}
export async function GET(){
 try{
  const {db,tenantId,employeeId}=await requireMailOwner()
  const {data,error}=await db.from('mail_accounts').select('id,provider,email,updated_at').eq('tenant_id',tenantId).eq('employee_id',employeeId).order('created_at')
  if(error)throw new MailError(503,'سجل حسابات البريد غير متاح.')
  return NextResponse.json({accounts:data,providers:{google:providerReady('google'),microsoft:providerReady('microsoft')}},{headers:noCache})
 }catch(e){return failure(e)}
}
export async function POST(request:Request){
 try{
  requireSameOrigin(request)
  const {db,tenantId,employeeId}=await requireMailOwner()
  const body=await request.json()
  const provider=body?.provider
  if(!isProvider(provider))throw new MailError(400,'مزود غير مدعوم.')
  const state=randomState(),verifier=randomState(),digest=hashState(state)
  const url=authUrl(provider,state,verifier)
  const now=new Date().toISOString()
  const cleanup=await db.from('mail_oauth_states').delete().eq('tenant_id',tenantId).eq('employee_id',employeeId).lt('expires_at',now)
  if(cleanup.error)throw new MailError(503,'تعذر بدء الربط.')
  const {count,error:countError}=await db.from('mail_oauth_states').select('state_hash',{count:'exact',head:true}).eq('tenant_id',tenantId).eq('employee_id',employeeId)
  if(countError||count===null||count>=5)throw new MailError(429,'محاولات ربط كثيرة. حاول لاحقاً.')
  const {error}=await db.from('mail_oauth_states').insert({state_hash:digest,tenant_id:tenantId,employee_id:employeeId,provider,verifier_ciphertext:seal(verifier,tenantId+':'+employeeId+':'+provider+':'+digest),expires_at:new Date(Date.now()+600000).toISOString()})
  if(error)throw new MailError(503,'تعذر بدء الربط.')
  return NextResponse.json({url},{headers:noCache})
 }catch(e){return failure(e)}
}
export async function DELETE(request:Request){
 try{
  requireSameOrigin(request)
  const {db,tenantId,employeeId}=await requireMailOwner()
  const id=new URL(request.url).searchParams.get('id')
  if(!id||!(/^[0-9a-f-]{36}$/i.test(id)))throw new MailError(400,'معرف الحساب غير صالح.')
  const {data,error}=await db.from('mail_accounts').delete().eq('id',id).eq('tenant_id',tenantId).eq('employee_id',employeeId).select('id').maybeSingle()
  if(error||!data)throw new MailError(404,'الحساب غير متاح.')
  return NextResponse.json({ok:true},{headers:noCache})
 }catch(e){return failure(e)}
}
