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
window.onbeforeunload=e=>{if(data&&dirty()){e.preventDefault();e.returnValue=true}}
let pending=Promise.resolve()
function sync(body){
  pending=pending.then(()=>request(body))
  return pending
}
async function request(body){
  if(body) $('main').inert=true
  try{
    if(body && body.action!=='save' && dirty()) throw Error('请先保存编辑内容')
    const r=await fetch('/card',{method:body?'POST':'GET',headers:{'X-MindPort':'local'},body:JSON.stringify(body)})
    const next=await r.json()
    if(!r.ok) throw Error(next.error)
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
    if(body) toast(body.action==='propose'?'已加入待审核':'已更新')
    return true
  }catch(e){toast(e.message);$('#error').textContent=e.message;return false}finally{$('main').inert=false}
}
function render(){
  const queue=$('#queue'),history=$('#history')
  queue.replaceChildren()
  history.replaceChildren()
  if(!data.pending.length) add(queue,'p','暂无提案。AI 通过 MCP 提交或你导入 JSON 后，修改会显示在这里。')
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
tabs.forEach((btn,i)=>btn.onclick=()=>{
  tabs.forEach((el,j)=>el.classList.toggle('active',i===j))
  ;['#editor','#queue','#history'].forEach((id,j)=>$(id).hidden=i!==j)
  sync()
})
window.addEventListener('focus',()=>sync())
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
await sync()
