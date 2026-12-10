import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {runInNewContext} from 'node:vm'
import assert from 'node:assert/strict'
import ts from 'typescript'
import {randomBytes,createHash} from 'node:crypto'
const require=createRequire(import.meta.url)
const source=readFileSync('src/lib/mail/oauth.ts','utf8')
const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
const env={WATHIQ_MAIL_ENCRYPTION_KEY:randomBytes(32).toString('hex'),WATHIQ_GOOGLE_CLIENT_ID:'synthetic-google-id',WATHIQ_GOOGLE_CLIENT_SECRET:'synthetic-google-secret',WATHIQ_MICROSOFT_CLIENT_ID:'synthetic-microsoft-id',WATHIQ_MICROSOFT_CLIENT_SECRET:'synthetic-microsoft-secret'}
class MailError extends Error {constructor(status,message){super(message);this.status=status}}
const exports={}
let mockedResponse
const mockedFetch=async(url,options)=>{assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');return mockedResponse(url,options)}
runInNewContext(code,{exports,require:id=>id==='server-only'?{}:id==='./owner'?{MailError,configuredOrigin:()=> 'https://fixture.example.test'}:require(id),process:{env},Buffer,URL,URLSearchParams,AbortSignal,fetch:mockedFetch})
const {seal,unseal,randomState,hashState,pkceChallenge,authUrl,providerReady,assertGrantedScopes,exchange,providerGet}=exports
const aad='tenant-a:employee-a:google:subject'
const encrypted=seal('synthetic-refresh-token',aad)
assert.notEqual(encrypted,seal('synthetic-refresh-token',aad))
assert.equal(unseal(encrypted,aad),'synthetic-refresh-token')
assert.throws(()=>unseal(encrypted,'tenant-b:employee-a:google:subject'))
const parts=encrypted.split('.');const bytes=Buffer.from(parts[2],'base64url');bytes[0]^=1;parts[2]=bytes.toString('base64url')
assert.throws(()=>unseal(parts.join('.'),aad))
const state=randomState(),verifier=randomState()
assert.match(state,/^[A-Za-z0-9_-]{43}$/)
assert.notEqual(state,randomState())
assert.equal(hashState(state),createHash('sha256').update(state).digest('hex'))
assert.equal(pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'),'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')
for(const provider of ['google','microsoft']){
 const url=new URL(authUrl(provider,state,verifier))
 assert.equal(url.origin,provider==='google'?'https://accounts.google.com':'https://login.microsoftonline.com')
 assert.equal(url.searchParams.get('state'),state)
 assert.equal(url.searchParams.get('code_challenge'),pkceChallenge(verifier))
 assert.equal(url.searchParams.get('code_challenge_method'),'S256')
 assert.equal(url.searchParams.get('redirect_uri'),'https://fixture.example.test/api/mail/callback/'+provider)
 assert.equal(url.searchParams.has('client_secret'),false)
}
assertGrantedScopes('google','openid email https://www.googleapis.com/auth/gmail.readonly')
assertGrantedScopes('microsoft','https://graph.microsoft.com/Mail.Read User.Read offline_access')
assert.throws(()=>assertGrantedScopes('google','openid email'))
assert.throws(()=>assertGrantedScopes('microsoft','User.Read'))
assert.throws(()=>assertGrantedScopes('google',undefined))
mockedResponse=(url,options)=>{assert.equal(url,'https://oauth2.googleapis.com/token');assert.equal(options.body.get('grant_type'),'authorization_code');return {ok:true,json:async()=>({access_token:'fixture-access',refresh_token:'fixture-refresh',expires_in:3600,scope:'openid email https://www.googleapis.com/auth/gmail.readonly'})}}
assert.equal((await exchange('google',{grant_type:'authorization_code',code:'fixture-code',code_verifier:verifier})).access_token,'fixture-access')
mockedResponse=()=>({ok:true,json:async()=>({access_token:'fixture-access',expires_in:3600,scope:'openid'})})
await assert.rejects(exchange('google',{grant_type:'authorization_code',code:'fixture-code'}))
await assert.rejects(providerGet(new URL('https://untrusted.example.test'), 'fixture-access'))
delete env.WATHIQ_MAIL_ENCRYPTION_KEY
assert.equal(providerReady('google'),false)
assert.equal(providerReady('microsoft'),false)
console.log('PASS: actual AES-GCM, wrong-owner and tamper rejection, PKCE, provider origins, consent scopes and simulated token exchange. No live provider credentials or messages used.')
