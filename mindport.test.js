import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync,spawn} from 'node:child_process'
import {once} from 'node:events'
import {openStore} from './store.js'

function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'mindport-test-'))
  const db=openStore(dir)
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true,maxRetries:3})})
  return {db,dir}
}
const proposal={action:'propose',base:0,patch:{handoff:'next'}}
test('approval is explicit, competing edits go stale, restore appends a revision',t=>{
  const {db,dir}=fixture(t)
  const other=openStore(dir)
  db.apply(proposal)
  other.apply({...proposal,patch:{handoff:'other'}})
  other.close()
  assert.equal(db.current().card.handoff,'')
  db.apply({action:'approve',id:1})
  assert.equal(db.current().card.handoff,'next')
  assert.throws(()=>db.apply({action:'approve',id:2}),/版本/)
  assert.equal(db.state().pending.length,1)
  db.apply({action:'reject',id:2})
  db.apply({action:'restore',base:1,id:0})
  assert.equal(db.current().card.handoff,'')
  assert.equal(db.current().revision,2)
  assert.equal(db.state().history.length,3)
})
test('reject malformed updates without changing the card',t=>{
  const {db}=fixture(t)
  for(const patch of [{},null,{foo:'x'},{handoff:[]},{memory:'x'.repeat(16001)}])
    assert.throws(()=>db.apply({...proposal,patch}))
  assert.equal(db.state().pending.length,0)
})
function rpc(dir,readonly='0'){
  const args={base:0,note:'user request',patch:{handoff:'new'}}
  const messages=[['initialize',{protocolVersion:'2025-06-18'}],['tools/list'],
    ['tools/call',{name:'read_identity'}],['tools/call',{name:'propose_update',arguments:args}],
    ['tools/call',{name:'propose_update',arguments:{...args,patch:{profile:'no'}}}],
    ['tools/call',{name:'propose_update',arguments:{...args,action:'save'}}]]
  const run=spawnSync(process.execPath,['mcp.js'],{
    env:{...process.env,MINDPORT_HOME:dir,MINDPORT_FIELDS:'handoff',MINDPORT_READONLY:readonly},
    encoding:'utf8',input:messages.map(([method,params],id)=>JSON.stringify({jsonrpc:'2.0',id,method,params})).join('\n')+'\n'
  })
  assert.equal(run.status,0,run.stderr)
  return run.stdout.trim().split('\n').map(l=>JSON.parse(l).result)
}
test('MCP limits fields and never commits changes',t=>{
  const {db,dir}=fixture(t)
  const [init,list,read,write,denied]=rpc(dir)
  assert.equal(init.protocolVersion,'2025-06-18')
  assert.equal(list.tools.length,2)
  assert.deepEqual(JSON.parse(read.content[0].text).card,{handoff:''})
  assert.ok(!write.isError)
  assert.ok(denied.isError)
  assert.equal(db.current().revision,0)
  assert.equal(db.state().pending.length,2)
})
test('read only mode blocks direct calls too',t=>{
  const {dir,db}=fixture(t)
  const [,list,,write]=rpc(dir,'1')
  assert.equal(list.tools.length,1)
  assert.ok(write.isError)
  assert.equal(db.state().pending.length,0)
})
test('HTTP rejects cross-origin writes and simple reads',async t=>{
  const {dir}=fixture(t)
  const server=spawn(process.execPath,['server.js'],{env:{...process.env,PORT:'0',MINDPORT_HOME:dir}})
  try{
    const url=(await once(server.stdout,'data'))[0].toString().trim().split(' ')[1]
    const headers={'x-mindport':'local'}
    assert.equal((await fetch(url+'/card')).status,403)
    assert.equal((await fetch(url+'/card',{method:'POST',headers:{...headers,origin:'https://example.org'}})).status,403)
    assert.equal((await (await fetch(url+'/card',{headers})).json()).revision,0)
  }finally{
    const stopped=once(server,'exit')
    server.kill()
    await stopped
  }
})
