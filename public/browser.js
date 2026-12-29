// All browser state changes are serialized by IndexedDB, including across tabs.
import {titles} from './engine.js'
const keys=Object.keys(titles)
const stamp=()=>new Date().toISOString().slice(0,19).replace('T',' ')
const empty=()=>({
  versions:[{id:0,source:'初始化',created:stamp(),card:Object.fromEntries(keys.map(k=>[k,'']))}],
  pending:[],next:1
})
function change(s,body){
  const latest=s.versions.at(-1)
  const {action,id,note=''}=body
  let {patch,base}=body
  let source='浏览器编辑'
  if(action==='approve'||action==='reject'){
    const pos=s.pending.findIndex(p=>p.id===id)
    if(pos<0)throw Error('提案已处理，请刷新')
    const p=s.pending.splice(pos,1)[0]
    if(action==='reject')return
    patch=p.patch
    base=p.base
    source=p.source
  }else if(action==='restore'){
    patch=s.versions.find(v=>v.id===id)?.card
    source='恢复 v'+id
  }else if(!['save','propose'].includes(action))throw Error('操作无效')
  if(base!==latest.id)throw Error('版本已变化，请保留草稿并刷新')
  if(!patch||typeof patch!=='object'||!Object.keys(patch).length||
    Object.entries(patch).some(([k,v])=>!keys.includes(k)||typeof v!=='string'||v.length>16000))
    throw Error('字段无效，每项最多 16000 字符')
  if(action==='propose'){
    if(s.pending.length>=30)throw Error('请先处理待审核的提案')
    if(typeof note!=='string'||note.length>400)throw Error('说明过长')
    s.pending.unshift({id:s.next++,base,patch,source:'本地提案',note,created:stamp()})
  }else s.versions.push({id:latest.id+1,card:{...latest.card,...patch},source,created:stamp()})
}
let connection
function open(){
  return new Promise((resolve,reject)=>{
    const q=indexedDB.open('mindport-pages-v1',1)
    q.onupgradeneeded=()=>q.result.createObjectStore('cards')
    q.onsuccess=()=>resolve(q.result)
    q.onerror=()=>reject(Error('无法使用浏览器存储，请检查网站数据设置'))
  })
}
export async function browserCard(body){
  const db=await (connection??=open())
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('cards',body?'readwrite':'readonly')
    const store=tx.objectStore('cards')
    const request=store.get('primary')
    let result,failure
    request.onsuccess=()=>{
      try{
        const s=request.result??empty()
        if(body){change(s,body);store.put(s,'primary')}
        const {id,card}=s.versions.at(-1)
        result={revision:id,card,pending:s.pending,history:s.versions.map(({id,created,source})=>({id,created,source})).reverse()}
      }catch(e){failure=e;tx.abort()}
    }
    tx.oncomplete=()=>resolve(result)
    tx.onabort=()=>reject(failure??Error('读写失败，请检查浏览器存储空间'))
  })
}

export function makeConfig(client,input,fields,mode){
  const path=input.trim().replace(/^"(.+)"$/,'$1').replaceAll('\\','/')
  if(!fields.length)throw Error('请至少选择一个栏目。')
  if(!/^(?:[a-z]:\/|\/)(?:[^/]+\/)*mcp\.js$/i.test(path)||/[\x00-\x1f\x7f"$]/.test(path))
    throw Error('请填写以 mcp.js 结尾的本机绝对路径。')
  const env={MINDPORT_FIELDS:fields.join(','),MINDPORT_READONLY:mode}
  const server={command:'node',args:[path],env}
  if(client==='codex')return [
    '[mcp_servers.mindport]','command = "node"','args = '+JSON.stringify(server.args),
    '','[mcp_servers.mindport.env]',
    ...Object.entries(env).map(([k,v])=>k+' = '+JSON.stringify(v))
  ].join('\n')
  return JSON.stringify(client==='vscode'?{servers:{mindport:{type:'stdio',...server}}}:{mcpServers:{mindport:server}},null,2)
}

export function setupCenter(){
  const el=id=>document.getElementById(id)
  const client=el('client'),path=el('scriptPath'),mode=el('writeMode')
  const copy=el('copyConfig'),download=el('downloadConfig'),preview=el('configText')
  const help={
    codex:'Codex · 将这两段 TOML 合并到用户目录下的 .codex/config.toml。Windows 默认位置为 %USERPROFILE%\\.codex\\config.toml，macOS 和 Linux 为 ~/.codex/config.toml。',
    vscode:'VS Code · 在命令面板中运行 MCP: Open User Configuration，将 mindport 合并到 servers 对象。若只在一个项目使用，可选项目内的 .vscode/mcp.json，请勿提交个人路径。',
    json:'通用 JSON · 适用于使用 mcpServers 的本地客户端。在客户端设置中打开 MCP 配置文件，将 mindport 合并到 mcpServers 对象。若只有表单，分别填写 command、args 与 env。'
  }
  const boxes=keys.map(k=>{
    const label=document.createElement('label'),box=document.createElement('input')
    box.type='checkbox'
    box.value=k
    label.append(box,titles[k])
    el('clientFields').append(label)
    return box
  })
  function update(){
    const selected=boxes.filter(b=>b.checked).map(b=>b.value)
    el('clientHelp').textContent=help[client.value]
    el('clientScope').textContent='已选 '+selected.length+' / 6 栏 · '+(mode.value==='1'?'只读':'可提交提案，需人工批准')
    copy.textContent='复制配置'
    try{
      preview.textContent=makeConfig(client.value,path.value,selected,mode.value)
      copy.disabled=download.disabled=false
    }catch(e){
      preview.textContent=e.message
      copy.disabled=download.disabled=true
    }
  }
  function reset(){
    for(const box of boxes)box.checked=['preferences','handoff'].includes(box.value)
    mode.value='1'
    update()
  }
  el('resetFields').onclick=reset
  el('clearFields').onclick=()=>{for(const b of boxes)b.checked=false;update()}
  for(const input of [client,path,mode,...boxes])input.addEventListener('input',update)
  copy.onclick=async()=>{
    try{await navigator.clipboard.writeText(preview.textContent);copy.textContent='已复制'}
    catch{copy.textContent='请手动复制预览内容'}
  }
  download.onclick=()=>{
    const link=document.createElement('a')
    const toml=client.value==='codex'
    link.download='mindport-'+client.value+(toml?'.toml':'.json')
    link.href=URL.createObjectURL(new Blob([preview.textContent+'\n'],{type:toml?'text/plain':'application/json'}))
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),2000)
  }
  reset()
}
