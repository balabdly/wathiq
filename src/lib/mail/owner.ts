import 'server-only'
import {createHmac,timingSafeEqual} from 'node:crypto'
import {cookies} from 'next/headers'
import {createAdminClient} from '@/lib/supabase/admin'
import {assertTenantLoginAllowed} from '@/lib/super-admin-auth'

export class MailError extends Error {
  constructor(public status:number,public publicMessage:string){super(publicMessage)}
}
export async function requireMailOwner(){
  const secret=process.env.WATHIQ_SESSION_SECRET
  const signed=(await cookies()).get('wathiq_access')?.value
  const denied=()=>new MailError(401,'سجل الدخول مجدداً.')
  if(!secret||Buffer.byteLength(secret)<32||!signed||signed.length>16384)throw denied()
  const dot=signed.lastIndexOf('.')
  if(dot<1)throw denied()
  const payload=signed.slice(0,dot)
  const sig=Buffer.from(signed.slice(dot+1))
  const expected=Buffer.from(createHmac('sha256',secret).update(payload).digest('base64url'))
  if(sig.length!==expected.length||!timingSafeEqual(sig,expected))throw denied()
  let session:{employeeId:number;tenantId:string;exp:number}
  try{session=JSON.parse(Buffer.from(payload,'base64url').toString('utf8'))}catch{throw denied()}
  if(!session||!Number.isSafeInteger(session.employeeId)||session.employeeId<1||typeof session.tenantId!=='string'||!Number.isFinite(session.exp)||session.exp<=Date.now()||session.exp>Date.now()+28800000)throw denied()
  const db=createAdminClient()
  const [employee,tenant]=await Promise.all([
    db.from('employees').select('id,is_active,role,is_tenant_owner,permissions').eq('tenant_id',session.tenantId).eq('id',session.employeeId).maybeSingle(),
    db.from('tenants').select('is_active,expires_at,maintenance_mode,modules').eq('id',session.tenantId).maybeSingle()
  ])
  if(employee.error||tenant.error)throw new MailError(503,'تعذر التحقق من الصلاحيات.')
  if(!employee.data?.is_active||!tenant.data)throw denied()
  const permitted=assertTenantLoginAllowed(tenant.data)
  if(!permitted.ok)throw new MailError(permitted.status,permitted.error)
  if(tenant.data.modules?.mail===false||!(employee.data.is_tenant_owner||employee.data.role==='مدير عام'||(Array.isArray(employee.data.permissions)&&employee.data.permissions.includes('mail_use'))))throw new MailError(403,'لا توجد صلاحية للبريد.')
  return {db,tenantId:session.tenantId,employeeId:session.employeeId}
}
export function configuredOrigin(){
  const url=process.env.WATHIQ_MAIL_ORIGIN
  if(!url)throw new MailError(503,'إعدادات البريد غير مكتملة.')
  const parsed=new URL(url)
  if(parsed.protocol!=='https:'||parsed.origin!==url)throw new MailError(503,'إعدادات البريد غير مكتملة.')
  return parsed.origin
}
export function requireSameOrigin(request:Request){
  if(request.headers.get('origin')!==configuredOrigin())throw new MailError(403,'مصدر الطلب غير مسموح.')
}
