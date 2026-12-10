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
}
async function integrationTest(){
  // Standard EICAR harmless antivirus test marker; never uploaded to Supabase.
  const marker=Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*')
  assert.equal(marker.length,68)
  assert.equal(await scan(Buffer.from('Wathiq synthetic clean test fixture\n')),'clean','Real ClamAV must report the clean fixture clean')
  assert.equal(await scan(marker),'rejected','Real ClamAV must reject the EICAR test marker')
  console.log('Real ClamAV clean and EICAR rejection tests passed.')
}
if(process.argv[2]==='--self-test')await selfTest()
else if(process.argv[2]==='--integration-test')await integrationTest()
else if(process.argv[2]==='--run-once')await main()
else throw new Error('Use --self-test, --integration-test or --run-once')
