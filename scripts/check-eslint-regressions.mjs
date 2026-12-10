// Allow existing lint debt, but fail on new errors or an invalid lint run.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, symlinkSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import assert from 'node:assert/strict'

// React Compiler diagnostics embed absolute worktree paths, line numbers
// and code excerpts in the message. Those are presentation, not error identity.
function diagnosticIdentity(message, root, ruleId) {
  const normalized=message.replaceAll('\\','/').replaceAll(root.replaceAll('\\','/')+'/','')
  if (!ruleId?.startsWith('react-hooks/')) return normalized
  const lines=normalized.split('\n')
  const location=lines.findIndex(line=>/^(?:\.\/)?(?:src|app|pages|components|lib|hooks|scripts)\/.*:\d+:\d+\s*$/.test(line.trim()))
  return (location<0?normalized:lines.slice(0,location).join('\n')).trim()
}

function errorCounts(results, root) {
  const counts = new Map()
  for (const file of results) {
    for (const m of file.messages) {
      if (m.severity !== 2) continue
      if (m.fatal) throw new Error('Fatal ESLint error: '+file.filePath+' '+m.message)
      const key = JSON.stringify([relative(root,file.filePath).replaceAll('\\','/'),m.ruleId,diagnosticIdentity(m.message,root,m.ruleId)])
      counts.set(key,(counts.get(key)||0)+1)
    }
  }
  return counts
}
function regressions(base, head) {
  return [...head].flatMap(([key,n]) => n>(base.get(key)||0) ? [{key,added:n-(base.get(key)||0)}] : [])
}
function selfTest() {
  const root=resolve('.')
  const result=(messages)=>[{filePath:join(root,'src/example.ts'),messages}]
  const err={severity:2,ruleId:'test-rule',message:'existing'}
  const base=errorCounts(result([err]),root)
  assert.deepEqual(regressions(base,errorCounts(result([{...err,line:50}]),root)),[])
  assert.equal(regressions(base,errorCounts(result([err,err]),root))[0].added,1)
  assert.equal(regressions(base,errorCounts(result([{...err,message:'new'}]),root)).length,1)
  assert.deepEqual(regressions(base,errorCounts(result([]),root)),[])
  assert.throws(()=>errorCounts(result([{...err,fatal:true}]),root))
  const baseRoot=join(root,'worktree-base')
  const headRoot=join(root,'worktree-head')
  const compiler=(dir,line,explanation='Cannot call impure function during render')=>[{
    filePath:join(dir,'src/example.ts'),
    messages:[{severity:2,ruleId:'react-hooks/purity',message:'Error: '+explanation+'\n\n'+join(dir,'src/example.ts')+':'+line+':4\n> '+line+' | Date.now()'}]
  }]
  const compilerBase=errorCounts(compiler(baseRoot,10),baseRoot)
  assert.deepEqual(regressions(compilerBase,errorCounts(compiler(headRoot,99),headRoot)),[])
  assert.equal(regressions(compilerBase,errorCounts(compiler(headRoot,99,'Different failure'),headRoot)).length,1)
  console.log('ESLint baseline policy self-test passed.')
}
function run(cmd,args,cwd,accept=[0]){
  const p=spawnSync(cmd,args,{cwd,encoding:'utf8',maxBuffer:64*1024*1024})
  if(p.error||!accept.includes(p.status)) throw new Error(cmd+' failed: '+(p.error?.message||p.stderr||p.status))
  return p.stdout
}
function lint(root,eslint){
  const output=run(process.execPath,[eslint,'.','--format','json'],root,[0,1])
  const data=JSON.parse(output)
  if(!Array.isArray(data)) throw new Error('Invalid ESLint report')
  return errorCounts(data,root)
}
selfTest()
if(process.argv[2]!=='--self-test'){
  const baseSha=process.argv[2]
  if(!baseSha||!/^[a-f0-9]{40}$/.test(baseSha)) throw new Error('Expected exact base commit SHA')
  const root=resolve('.')
  const eslint=join(root,'node_modules','eslint','bin','eslint.js')
  const scratch=mkdtempSync(join(tmpdir(),'wathiq-lint-base-'))
  const baseRoot=join(scratch,'base')
  let attached=false
  try{
    run('git',['worktree','add','--detach',baseRoot,baseSha],root)
    attached=true
    if(!existsSync(join(baseRoot,'node_modules'))) symlinkSync(join(root,'node_modules'),join(baseRoot,'node_modules'),'dir')
    const base=lint(baseRoot,eslint)
    const head=lint(root,eslint)
    const total=(m)=>[...m.values()].reduce((sum,n)=>sum+n,0)
    const added=regressions(base,head)
    console.log('Baseline errors:',total(base),'Current errors:',total(head),'New errors:',added.reduce((sum,x)=>sum+x.added,0))
    for(const item of added) console.error('New ESLint error:',item.key,'count:',item.added)
    if(added.length) process.exitCode=1
  }finally{
    if(attached) run('git',['worktree','remove','--force',baseRoot],root)
    rmSync(scratch,{recursive:true,force:true})
  }
}
