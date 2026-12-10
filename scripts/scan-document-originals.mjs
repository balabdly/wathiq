// Run only on an isolated, company-controlled scanner host with current ClamAV
// definitions. No document bytes or filenames are sent to external scanners.
import {createClient} from '@supabase/supabase-js'
import {createHash} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
const exec=promisify(execFile)
const MAX=15*1024*1024

async function matchesType(bytes,type){
  const starts=(hex)=>bytes.subarray(0,hex.length/2).toString('hex')===hex
  if(type==='application/pdf')return bytes.subarray(0,5).toString()==='%PDF-'
  if(type==='image/jpeg')return starts('ffd8ff')
  if(type==='image/png')return starts('89504e470d0a1a0a')
  if(type==='message/rfc822'){
    const header=bytes.subarray(0,65536).toString('latin1').split(/\r?\n\r?\n/,1)[0]
    return /^(?:From|Date|Message-ID|MIME-Version):[^\r\n]+/im.test(header)&&/\r?\n\r?\n/.test(bytes.subarray(0,65536).toString('latin1'))
  }
  const word=type==='application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  const sheet=type==='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  if((word||sheet)&&starts('504b0304')){
    try{
      const zip=await JSZip.loadAsync(bytes)
      const names=Object.keys(zip.files)
      return !!zip.file('[Content_Types].xml')&&!!zip.file(word?'word/document.xml':'xl/workbook.xml')&&
        !names.some(n=>/vbaProject\.bin$|(^|\/)embeddings\/|(^|\/)activeX\//i.test(n))
    }catch{return false}
  }
  return false
}

async function scan(bytes){
  const dir=await mkdtemp(join(tmpdir(),'wathiq-private-scan-'))
  try{
    const file=join(dir,'original')
    await writeFile(file,bytes,{mode:0o600,flag:'wx'})
    try{
      const {stdout}=await exec('clamscan',[
        '--no-summary','--official-db-only=yes','--alert-encrypted=yes',
        '--alert-exceeds-max=yes','--fail-if-cvd-older-than=3',
        '--max-filesize=20M','--max-scansize=100M',file
      ],{timeout:120000,maxBuffer:262144})
      return stdout.split(/\r?\n/).some(line=>line===file+': OK')?'clean':'pending'
    }catch(err){
      return err.code===1?'rejected':'pending'
    }
  }finally{await rm(dir,{recursive:true,force:true})}
}

async function inspect(bytes,row,scanner=scan){
  if(bytes.length!==row.expected_bytes||bytes.length<1||bytes.length>MAX)return {status:'rejected',sha:null}
  const status=await scanner(bytes)
  if(status!=='clean')return {status,sha:null}
  if(!await matchesType(bytes,row.content_type))return {status:'rejected',sha:null}
  return {status:'clean',sha:createHash('sha256').update(bytes).digest('hex')}
}

async function selfTest(){
  const bytes=Buffer.from('%PDF-1.7\nTEST')
  const row={expected_bytes:bytes.length,content_type:'application/pdf'}
  assert.equal((await inspect(bytes,row,async()=> 'pending')).status,'pending')
  assert.equal((await inspect(bytes,row,async()=> 'rejected')).status,'rejected')
  assert.equal((await inspect(bytes,{...row,expected_bytes:999},async()=> 'clean')).status,'rejected')
  assert.equal((await inspect(bytes,{...row,content_type:'image/png'},async()=> 'clean')).status,'rejected')
  const result=await inspect(bytes,row,async()=> 'clean')
  assert.equal(result.status,'clean')
  assert.equal(result.sha,createHash('sha256').update(bytes).digest('hex'))
  console.log('Scanner decision and hash unit tests passed (mock scanner; not a ClamAV integration test).')
}

async function main(){
  const ref=process.env.WATHIQ_SCANNER_PROJECT_REF
  const url=process.env.WATHIQ_SCANNER_SUPABASE_URL
  const key=process.env.WATHIQ_SCANNER_SERVICE_ROLE_KEY
  if(!ref||!url||!key||new URL(url).origin!=='https://'+ref+'.supabase.co')throw new Error('Scanner environment missing or project binding mismatch')
  const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}})
  return scanQueue(db)
}

async function scanQueue(db){
  const {data,error}=await db.from('document_attachments').select('id,object_path,expected_bytes,content_type').eq('scan_status','pending').order('created_at').limit(10)
  if(error)throw new Error('Unable to read scan queue')
  const counts={clean:0,rejected:0,pending:0}
  for(const row of data||[]){
    try{
      const {data:blob,error:fetchError}=await db.storage.from('document-originals').download(row.object_path)
      if(fetchError||!blob){counts.pending++;continue}
      const result=await inspect(Buffer.from(await blob.arrayBuffer()),row)
      if(result.status==='pending'){counts.pending++;continue}
      const {error:reportError}=await db.rpc('wathiq_document_scan_result',{p_id:row.id,p_clean:result.status==='clean',p_sha256:result.sha})
      if(reportError){counts.pending++;continue}
      counts[result.status]++
    }catch{counts.pending++}
  }
  console.log('Scanner batch:',JSON.stringify(counts))
  return counts
}
async function integrationTest(){
  // Standard EICAR harmless antivirus test marker; never uploaded to Supabase.
  const marker=Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*')
  assert.equal(marker.length,68)
  assert.equal(await scan(Buffer.from('Wathiq synthetic clean test fixture\n')),'clean','Real ClamAV must report the clean fixture clean')
  assert.equal(await scan(marker),'rejected','Real ClamAV must reject the EICAR test marker')
  console.log('Real ClamAV clean and EICAR rejection tests passed.')
}
async function storageIntegrationTest(){
  // Only a fresh loopback Supabase stack and synthetic users/files are allowed.
  const url=process.env.API_URL
  const anon=process.env.ANON_KEY
  const service=process.env.SERVICE_ROLE_KEY
  if(!url||!anon||!service||!['127.0.0.1','localhost'].includes(new URL(url).hostname))throw new Error('Storage integration requires disposable local Supabase')
  const opts={auth:{persistSession:false,autoRefreshToken:false}}
  const db=createClient(url,service,opts)
  const A='10000000-0000-4000-8000-000000000001'
  const B='10000000-0000-4000-8000-000000000002'
  const ok=(result,label)=>{if(result.error)throw new Error(label+': '+result.error.message);return result.data}
  const deny=(result,label)=>assert.ok(result.error,label)
  async function user(id,tenant){
    const email='fixture-'+id+'@example.test'
    const password='local-fixture-only-'+id+'-X8!'
    ok(await db.auth.admin.createUser({email,password,email_confirm:true,app_metadata:{employee_id:id,tenant_id:tenant}}),'create local auth fixture')
    const client=createClient(url,anon,opts)
    ok(await client.auth.signInWithPassword({email,password}),'authenticate local fixture')
    return client
  }
  const author=await user(101,A), approver=await user(102,A), outsider=await user(103,B), viewer=await user(104,A)
  const create=async(kind,subject)=>ok(await author.rpc('wathiq_document_create',{
    p_tenant:A,p_request:crypto.randomUUID(),p_kind:kind,p_subject:subject,p_channel:'letter',
    p_counterparty:null,p_external_reference:null,p_date:'2026-12-10',p_expires:null,p_reply_due:null,p_confidentiality:'restricted'
  }),'create synthetic record')
  const rid=await create('outgoing','Synthetic outgoing original')
  ok(await author.rpc('wathiq_document_link_project',{p_tenant:A,p_record:rid,p_project:201,p_link:true}),'link own project')
  deny(await author.rpc('wathiq_document_link_project',{p_tenant:A,p_record:rid,p_project:202,p_link:true}),'cross-tenant project must fail')
  const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=','base64')
  const reserve=async(id,buf,name,type)=>ok(await author.rpc('wathiq_document_reserve_attachment',{
    p_tenant:A,p_record:id,p_name:name,p_mime:type,p_bytes:buf.length
  }),'reserve original')
  const path=await reserve(rid,bytes,'fixture.png','image/png')
  const storage=c=>c.storage.from('document-originals')
  deny(await storage(outsider).upload(path,bytes,{contentType:'image/png',upsert:false}),'foreign upload must fail')
  ok(await storage(author).upload(path,bytes,{contentType:'image/png',upsert:false}),'upload synthetic original')
  deny(await storage(author).download(path),'pending original must be unreadable')
  deny(await author.rpc('wathiq_document_transition',{p_tenant:A,p_record:rid,p_action:'submitted'}),'submission before scan must fail')
  const pending=ok(await author.from('document_attachments').select('id').eq('object_path',path).single(),'read metadata')
  deny(await author.rpc('wathiq_document_scan_result',{p_id:pending.id,p_clean:true,p_sha256:'a'.repeat(64)}),'client cannot issue verdict')
  const other=await create('incoming','Synthetic incorrect MIME')
  const invalid=Buffer.from('This is harmless text, not a PDF.')
  const badPath=await reserve(other,invalid,'fixture.pdf','application/pdf')
  ok(await storage(author).upload(badPath,invalid,{contentType:'application/pdf',upsert:false}),'upload harmless invalid-type fixture')
  const counts=await scanQueue(db)
  assert.deepEqual(counts,{clean:1,rejected:1,pending:0})
  const original=ok(await author.from('document_attachments').select('scan_status,verified_sha256').eq('id',pending.id).single(),'verify verdict')
  assert.equal(original.scan_status,'clean')
  assert.equal(original.verified_sha256,createHash('sha256').update(bytes).digest('hex'))
  const downloaded=ok(await storage(author).download(path),'download scanned original')
  assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()),bytes)
  deny(await storage(outsider).download(path),'foreign download must fail')
  deny(await storage(viewer).download(path),'restricted download must fail')
  deny(await storage(author).download(badPath),'rejected download must fail')
  deny(await storage(author).upload(path,bytes,{contentType:'image/png',upsert:true}),'original overwrite must fail')
  ok(await author.rpc('wathiq_document_transition',{p_tenant:A,p_record:rid,p_action:'submitted'}),'submit verified original')
  deny(await author.rpc('wathiq_document_transition',{p_tenant:A,p_record:rid,p_action:'approved'}),'self approval must fail')
  ok(await approver.rpc('wathiq_document_transition',{p_tenant:A,p_record:rid,p_action:'approved'}),'approve distinct user')
  ok(await approver.rpc('wathiq_document_transition',{p_tenant:A,p_record:rid,p_action:'numbered'}),'allocate number')
  const row=ok(await author.from('document_records').select('workflow_status,internal_reference,approved_by').eq('id',rid).single(),'verify final state')
  assert.equal(row.workflow_status,'numbered')
  assert.match(row.internal_reference,/^OUT-/)
  assert.equal(Number(row.approved_by),102)
  const events=ok(await author.from('document_record_events').select('action').eq('record_id',rid),'verify audit')
  for(const action of ['created','project_linked','submitted','approved','numbered'])assert.ok(events.some(e=>e.action===action),'missing audit '+action)
  const hidden=ok(await outsider.from('document_records').select('id').eq('id',rid),'check tenant isolation')
  assert.equal(hidden.length,0)
  console.log('PASS: actual Storage upload, quarantine, ClamAV scan, SHA-256, original download, rejected file denial, cross-tenant and role checks, approval, numbering, audit.')
}
if(process.argv[2]==='--self-test')await selfTest()
else if(process.argv[2]==='--integration-test')await integrationTest()
else if(process.argv[2]==='--storage-integration-test')await storageIntegrationTest()
else if(process.argv[2]==='--run-once')await main()
else throw new Error('Use --self-test, --integration-test, --storage-integration-test or --run-once')
