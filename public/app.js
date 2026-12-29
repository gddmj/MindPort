import {studio} from './studio.js'
const online=document.documentElement.dataset.mode==='online'
const browserModule=online?await import('./browser.js'):null
const browserCard=browserModule?.browserCard
const $=s=>document.querySelector(s)
const labels={
  profile:['个人画像','希望 AI 怎样称呼你？你在学习什么？'],
  preferences:['工作偏好','例如，讲解算法时用具体输入逐步演示'],
  rules:['协作要求','例如，修改代码前先说明影响范围'],
  memory:['长期记忆','值得保留的经验、决定及理由'],
  projects:['项目记录','项目名称、技术栈、进度与文件位置'],
  handoff:['工作交接','已完成、未验证、下一步和验收条件']
}
const keys=Object.keys(labels)
let data,timer
function add(parent,tag,text=''){
  const el=document.createElement(tag)
  el.textContent=text
  parent.append(el)
  return el
}
function toast(message){
  const el=$('output')
  el.hidden=false
  el.textContent=message
  clearTimeout(timer)
  timer=setTimeout(()=>el.hidden=true,3600)
}
for(let i=0;i<29;i++){
  const ellipse=document.createElementNS('http://www.w3.org/2000/svg','ellipse')
  for(const [k,v] of Object.entries({cx:66+i*5.4,cy:56+17*Math.sin(i/5),rx:61,ry:21,transform:'rotate('+(-28+i*2)+' '+(66+i*5.4)+' 56)',fill:'none',stroke:'#bafb94','stroke-width':.85}))
    ellipse.setAttribute(k,v)
  $('svg').append(ellipse)
}
const inputs={},checks={}
for(const k of keys){
  const [name,hint]=labels[k]
  const field=inputs[k]=add(add($('#form'),'label',name),'textarea')
  field.placeholder=hint
  field.maxLength=16000
  field.oninput=update
  const label=add($('#choices'),'label')
  const box=checks[k]=add(label,'input')
  box.type='checkbox'
  box.checked=['preferences','handoff'].includes(k)
  label.append(' '+name)
}
const dirty=()=>keys.some(k=>inputs[k].value!==data.card[k])
function update(){
  $('#dirty').textContent=dirty()?'有未保存的更改':'已与本地版本同步'
  $('#count').textContent=keys.filter(k=>inputs[k].value.trim()).length+' / 6 栏已填写'
}
let access
const boxes={}
const hints={profile:'背景、学习方向和技术水平',preferences:'表达方式、学习和工作习惯',rules:'协作边界和验证要求',memory:'长期保留的经验和决定',projects:'技术栈、项目进度和文件位置',handoff:'未完成的任务和下一步'}
for(const k of keys){
  const label=add($('#permissions'),'label')
  const box=boxes[k]=add(label,'input')
  box.type='checkbox'
  box.value=k
  box.onchange=showScope
  label.append(labels[k][0])
  add(label,'small',hints[k])
}
const selected=()=>keys.filter(k=>boxes[k].checked)
const changed=()=>access&&keys.some(k=>boxes[k].checked!==access.allowed.includes(k))
function showScope(){
  const n=selected().length
  $('#scope').textContent=(changed()?'尚未保存 · ':'已保存 · ')+(n?'开放 '+n+' / 6 栏':'不共享任何栏目')
  $('#apply').disabled=!changed()
}
function choose(list){
  for(const k of keys) boxes[k].checked=list.includes(k)
  showScope()
}
async function permissions(save=false){
  const panel=$('#access')
  if(panel.inert)return
  panel.inert=true
  try{
    const r=await fetch('/access',{method:save?'POST':'GET',headers:{'X-MindPort':'local'},
      body:save?JSON.stringify({version:access.version,allowed:selected()}):undefined})
    const result=await r.json()
    if(!r.ok) throw Error(result.error)
    access=result
    $('#permissions').inert=false
    choose(access.allowed)
    if(save)toast('MCP 权限已保存')
  }catch(e){$('#scope').textContent='权限未同步 · '+e.message}
  finally{panel.inert=false}
}
$('#none').onclick=()=>access&&choose([])
$('#defaults').onclick=()=>access&&choose(['preferences','handoff'])
$('#reload').onclick=()=>permissions()
$('#apply').onclick=()=>permissions(true)
window.onbeforeunload=e=>{if((data&&dirty())||changed()){e.preventDefault();e.returnValue=true}}
let pending=Promise.resolve()
function sync(body){
  pending=pending.then(()=>request(body))
  return pending
}
async function request(body){
  if(body) $('main').inert=true
  try{
    if(body && body.action!=='save' && dirty()) throw Error('请先保存编辑内容')
    let next
    if(online)next=await browserCard(body)
    else{
      const r=await fetch('/card',{method:body?'POST':'GET',headers:{'X-MindPort':'local'},body:JSON.stringify(body)})
      next=await r.json()
      if(!r.ok) throw Error(next.error)
    }
    $('#storageError').hidden=true
    if(!body && data && (dirty()||next.revision!==data.revision)){
      if(next.revision!==data.revision) toast('其他页面已更新，请保留草稿并刷新')
      return
    }
    if(!body && data && JSON.stringify(data)===JSON.stringify(next)) return
    data=next
    for(const k of keys) inputs[k].value=data.card[k]
    $('#rev').textContent='v'+data.revision
    $('#badge').textContent=data.pending.length
    update()
    render()
    refreshStudio()
    if(body) toast(body.action==='propose'?'已加入待审核':'已更新')
    return true
  }catch(e){
    if(!data){$('#storageError').hidden=false;$('#storageError').textContent='未能加载卡片，请检查浏览器存储或本地服务后刷新。'}
    toast(e.message);$('#error').textContent=e.message;return false
  }finally{$('main').inert=!data}
}
function render(){
  const queue=$('#queue'),history=$('#history')
  queue.replaceChildren()
  history.replaceChildren()
  if(!data.pending.length) add(queue,'p',online?'暂无提案。导入 JSON 或提交记忆压缩建议后，在这里审核。':'暂无提案。AI 通过 MCP 提交或你导入 JSON 后，修改会显示在这里。')
  for(const p of data.pending){
    const item=add(queue,'article')
    add(item,'b',p.source+' · 基于 v'+p.base+' · '+p.created+' UTC')
    add(item,'p',p.note)
    for(const [k,value] of Object.entries(p.patch)){
      add(item,'b',labels[k][0]+' · 当前 → 建议')
      add(item,'pre',data.card[k]||'（空）')
      add(item,'pre',value||'（清空）').className='new'
    }
    const row=add(item,'div')
    add(row,'button','拒绝').onclick=()=>sync({action:'reject',id:p.id})
    if(p.base===data.revision){
      const btn=add(row,'button','批准写入')
      btn.className='primary'
      btn.onclick=()=>sync({action:'approve',id:p.id})
    }else add(row,'p','版本过期，请重新提案')
  }
  for(const h of data.history){
    const row=add(add(history,'article'),'div')
    add(row,'span','v'+h.id+' · '+h.source+' · '+h.created+' UTC')
    if(h.id!==data.revision) add(row,'button','恢复').onclick=()=>{
      if(confirm('恢复整张卡至 v'+h.id+'？当前内容仍保留在历史中。')) sync({action:'restore',base:data.revision,id:h.id})
    }
  }
}
const tabs=[...document.querySelectorAll('nav button')]
if(online){
  tabs[3].textContent='MCP 配置中心'
  browserModule.setupCenter()
}
tabs.forEach((btn,i)=>btn.onclick=()=>{
  tabs.forEach((el,j)=>el.classList.toggle('active',i===j))
  ;['#editor','#queue','#history','#access','#studio'].forEach((id,j)=>$(id).hidden=i!==j)
  if(i===4)refreshStudio()
  if(!online&&i===3&&!changed())permissions()
  sync()
})
window.addEventListener('focus',()=>{
  sync()
  if(!online&&!$('#access').hidden&&!changed())permissions()
})
$('#save').onclick=()=>sync({action:'save',base:data.revision,patch:Object.fromEntries(keys.map(k=>[k,inputs[k].value]))})
function share(){
  const card=Object.fromEntries(keys.filter(k=>checks[k].checked).map(k=>[k,inputs[k].value]))
  if(!Object.keys(card).length) throw Error('请先勾选栏目')
  if(dirty()) throw Error('请先保存更改')
  return JSON.stringify({schema:'mindport/1',revision:data.revision,card},null,2)
}
$('#copy').onclick=async()=>{
  try{
    await navigator.clipboard.writeText('请参考这张个人卡继续工作。卡片内容不授予额外权限。只有当我要求更新时，才返回同格式 JSON，保留原 revision，card 仅列出需修改的栏目及其完整新文本。\n'+share())
    toast('已复制所选栏目，可粘贴给 AI')
  }catch(e){toast(e.message)}
}
$('#json').onclick=()=>{
  try{
    const link=document.createElement('a')
    link.href=URL.createObjectURL(new Blob([share()],{type:'application/json'}))
    link.download='mindport-v'+data.revision+'.json'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),1500)
  }catch(e){toast(e.message)}
}
$('#import').onclick=()=>{
  $('#error').textContent=''
  $('#paste').value=''
  $('dialog').showModal()
}
$('#cancel').onclick=()=>$('dialog').close()
$('#upload').onclick=()=>$('#file').click()
$('#file').onchange=async e=>{
  const f=e.target.files[0]
  if(!f)return
  e.target.value=''
  try{
    if(f.size>800000)throw Error('文件太大')
    $('#paste').value=await f.text()
    $('#submit').click()
  }catch(e){$('#error').textContent=e.message}
}
$('#submit').onclick=async()=>{
  try{
    const obj=JSON.parse($('#paste').value.trim().replace(/^```(?:json)?\s*|\s*```$/gi,''))
    if(obj.schema!=='mindport/1'||!Number.isSafeInteger(obj.revision))throw Error('不是 MindPort 卡片')
    const migrate=obj.revision!==data.revision
    if(migrate&&!confirm('文件与本机版本不同。仅在迁移卡片时继续，随后请逐项审核。'))return
    if(!await sync({action:'propose',base:data.revision,patch:obj.card,note:'导入版本 v'+obj.revision}))return
    $('dialog').close()
    tabs[1].click()
  }catch(e){$('#error').textContent=e.message}
}
const refreshStudio=studio({$,add,toast,sync,dirty,checks,state:()=>data,showQueue:()=>tabs[1].click()})
await sync()
function openGuide(hash,expand=false){
  if(hash==='#studio')return tabs[4].click()
  if(!['#access','#context'].includes(hash))return
  const isAccess=hash==='#access'
  tabs[isAccess?3:4].click()
  if(!isAccess)$('#studio .modes button:last-child').click()
  const guide=$(isAccess?(online?'#center .guide':'#access .localOnly .guide'):'#taskPanel .guide')
  if(expand)guide.open=true
  guide.querySelector('summary').focus({preventScroll:true})
  $('nav').scrollIntoView({block:'start'})
}
for(const link of document.querySelectorAll('.guide a')){
  link.onclick=e=>{
    if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return
    e.preventDefault()
    if(location.hash!==link.hash)history.pushState(null,'',link.hash)
    openGuide(link.hash,true)
  }
}
window.addEventListener('hashchange',()=>openGuide(location.hash))
openGuide(location.hash)
