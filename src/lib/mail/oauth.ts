import 'server-only'
import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto'
import {configuredOrigin,MailError} from './owner'

export type Provider='google'|'microsoft'
export const isProvider=(v:unknown):v is Provider=>v==='google'||v==='microsoft'
export const hashState=(v:string)=>createHash('sha256').update(v).digest('hex')
export const randomState=()=>randomBytes(32).toString('base64url')
export const pkceChallenge=(v:string)=>createHash('sha256').update(v).digest('base64url')
function key(){
  const value=process.env.WATHIQ_MAIL_ENCRYPTION_KEY||''
  if(!/^[a-f0-9]{64}$/i.test(value))throw new MailError(503,'تشفير البريد غير مهيأ.')
  return Buffer.from(value,'hex')
}
export function seal(value:string,aad:string){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),iv)
  cipher.setAAD(Buffer.from(aad))
  return ['v1',iv.toString('base64url'),cipher.update(value,'utf8','base64url')+cipher.final('base64url'),cipher.getAuthTag().toString('base64url')].join('.')
}
export function unseal(value:string,aad:string){
  const [v,iv,data,tag]=value.split('.')
  if(v!=='v1'||!iv||!data||!tag)throw new MailError(503,'تعذر فتح بيانات الربط.')
  const decipher=createDecipheriv('aes-256-gcm',key(),Buffer.from(iv,'base64url'))
  decipher.setAAD(Buffer.from(aad));decipher.setAuthTag(Buffer.from(tag,'base64url'))
  return Buffer.concat([decipher.update(Buffer.from(data,'base64url')),decipher.final()]).toString('utf8')
}
export function configured(provider:Provider){
  const prefix=provider==='google'?'WATHIQ_GOOGLE':'WATHIQ_MICROSOFT'
  const clientId=process.env[prefix+'_CLIENT_ID']
  const secret=process.env[prefix+'_CLIENT_SECRET']
  if(!clientId||!secret)throw new MailError(503,'مزود البريد غير مهيأ.')
  key()
  const redirect=configuredOrigin()+'/api/mail/callback/'+provider
  const google=provider==='google'
  return {clientId,secret,redirect,authorize:google?'https://accounts.google.com/o/oauth2/v2/auth':'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',token:google?'https://oauth2.googleapis.com/token':'https://login.microsoftonline.com/common/oauth2/v2.0/token',scope:google?'openid email https://www.googleapis.com/auth/gmail.readonly':'offline_access User.Read Mail.Read'}
}
export function providerReady(provider:Provider){try{configured(provider);return true}catch{return false}}
export function authUrl(provider:Provider,state:string,verifier:string){
  const cfg=configured(provider)
  const url=new URL(cfg.authorize)
  const params={client_id:cfg.clientId,redirect_uri:cfg.redirect,response_type:'code',scope:cfg.scope,state,code_challenge:pkceChallenge(verifier),code_challenge_method:'S256',...(provider==='google'?{access_type:'offline',prompt:'consent select_account'}:{response_mode:'query',prompt:'select_account'})}
  url.search=new URLSearchParams(params).toString()
  return url.toString()
}
export function assertGrantedScopes(provider:Provider,scope:unknown){
  if(typeof scope!=='string')throw new MailError(403,'تعذر التحقق من صلاحية قراءة البريد.')
  const granted=new Set(scope.toLowerCase().split(/\s+/).map(s=>s.replace(/^https:\/\/graph\.microsoft\.com\//,'')))
  const required=provider==='google'?['https://www.googleapis.com/auth/gmail.readonly']:['mail.read','user.read']
  if(!required.every(s=>granted.has(s)))throw new MailError(403,'لم يتم منح صلاحية قراءة البريد.')
}
type Tokens={access_token:string;refresh_token?:string;expires_in:number;scope?:string}
export async function exchange(provider:Provider,params:Record<string,string>):Promise<Tokens>{
  const cfg=configured(provider)
  const response=await fetch(cfg.token,{method:'POST',body:new URLSearchParams({client_id:cfg.clientId,client_secret:cfg.secret,...params}),headers:{'Content-Type':'application/x-www-form-urlencoded'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)})
  if(!response.ok)throw new MailError(502,'تعذر الحصول على تفويض البريد. أعد الربط.')
  const t=await response.json() as Tokens
  if(typeof t.access_token!=='string'||!t.access_token||!Number.isFinite(t.expires_in)||t.expires_in<1)throw new MailError(502,'استجابة التفويض غير مكتملة.')
  if(params.grant_type==='authorization_code'||t.scope!==undefined)assertGrantedScopes(provider,t.scope)
  return t
}
export async function providerGet<T>(url:URL,token:string):Promise<T>{
  if(!['https://www.googleapis.com','https://openidconnect.googleapis.com','https://graph.microsoft.com'].includes(url.origin))throw new MailError(500,'مزود غير مسموح.')
  const response=await fetch(url,{headers:{Authorization:'Bearer '+token,Accept:'application/json'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)})
  if(!response.ok)throw new MailError(response.status===429?429:502,'تعذر قراءة البريد من المزود.')
  return await response.json() as T
}
export async function profile(provider:Provider,token:string){
  if(provider==='google'){
    const user=await providerGet<{sub:string;email:string;email_verified:boolean}>(new URL('https://openidconnect.googleapis.com/v1/userinfo'),token)
    const mailbox=await providerGet<{emailAddress:string}>(new URL('https://www.googleapis.com/gmail/v1/users/me/profile'),token)
    if(!user.email_verified||!user.sub||!user.email||user.email.toLowerCase()!==mailbox.emailAddress?.toLowerCase())throw new MailError(403,'تعذر التحقق من هوية البريد.')
    return {subject:user.sub,email:mailbox.emailAddress}
  }
  const user=await providerGet<{id:string;mail?:string;userPrincipalName?:string}>(new URL('https://graph.microsoft.com/v1.0/me?$select=id,mail,userPrincipalName'),token)
  const email=user.mail||user.userPrincipalName
  if(!user.id||!email)throw new MailError(403,'تعذر التحقق من هوية البريد.')
  return {subject:user.id,email}
}
