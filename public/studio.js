import {atoms,compressed,context,estimate,titles,similar} from './engine.js'

export function studio({$,add,toast,sync,dirty,checks,state,showQueue}){
  const modes=[...document.querySelectorAll('.modes button')]
  let mode=0,limit=30
  const dialog=$('#editAtom')
  const keys=Object.keys(titles)
  for(const k of keys){
    for(const node of [$('#filter'),$('#category')])add(node,'option',titles[k]).value=k
    checks[k].addEventListener('change',refresh)
  }
  function visible(){
    return Object.fromEntries(keys.filter(k=>checks[k].checked).map(k=>[k,state().card[k]]))
  }
  function refresh(){
    $('#result').replaceChildren()
    if(!state()||$('#studio').hidden)return
    modes.forEach((b,i)=>b.classList.toggle('selected',i===mode))
    ;['#library','#compress','#taskPanel'].forEach((id,i)=>$(id).hidden=i!==mode)
    if(mode===0)library()
    if(mode===1)compression()
  }
  modes.forEach((b,i)=>b.onclick=()=>{mode=i;refresh()})
  function edit(a){
    if(dirty())return toast('请先保存卡片编辑')
    const {revision,card}=state()
    $('#category').value=a?.key||$('#filter').value||'memory'
    $('#atomText').value=a?.text||''
    dialog.querySelector('b').textContent=a?'编辑记忆':'新增记忆'
    $('#saveAtom').onclick=async()=>{
      const text=$('#atomText').value.trim(),key=$('#category').value
      if(!text)return $('#atomText').focus()
      const patch={}
      if(a)patch[a.key]=card[a.key].slice(0,a.start)+(a.key===key?text:'')+card[a.key].slice(a.end)
      if(!a||a.key!==key)patch[key]=[card[key],text].filter(Boolean).join('\n')
      if(Object.values(patch).some(v=>v.length>16000))return alert('每栏最多 16000 字符')
      if(await sync({action:'save',base:revision,patch}))dialog.close()
      else dialog.querySelector('p').textContent=$('#error').textContent
    }
    dialog.showModal()
    $('#atomText').focus()
  }
  $('#create').onclick=()=>edit()
  $('#cancelAtom').onclick=()=>dialog.close()
  $('#split').onclick=()=>{
    const t=$('#atomText')
    t.value=t.value.replace(/([。！？]|[.!?](?= +[A-Z]))[ \t]*(?=[^\r\n。！？])/g,'$1\n')
  }
  $('#search').oninput=$('#filter').onchange=()=>{limit=30;library()}
  $('#more').onclick=()=>{limit+=30;library()}
  function library(){
    const {card,revision}=state()
    const query=$('#search').value.trim().toLowerCase(),filter=$('#filter').value
    const all=atoms(card),list=all.filter(a=>(!filter||filter===a.key)&&
      [a.text,...a.tags,titles[a.key]].join(' ').toLowerCase().includes(query))
    $('#stats').textContent='匹配 '+list.length+' / '+all.length+' 条 · 基于已保存的卡片 v'+revision+' · 每行一条，可编辑拆分'
    const root=$('#items')
    root.replaceChildren()
    for(const a of list.slice(0,limit)){
      const row=add(root,'article'),top=add(row,'div')
      add(top,'b',titles[a.key])
      const actions=add(top,'span')
      add(actions,'button','编辑').onclick=()=>edit(a)
      add(actions,'button','删除').onclick=()=>{
        if(confirm('删除这一条记忆？可以从版本历史恢复。')){
          const value=card[a.key]
          sync({action:'save',base:revision,patch:{[a.key]:value.slice(0,a.start)+value.slice(a.end).replace(/^\r?\n/,'')}})
        }
      }
      add(row,'section',a.text)
      add(row,'p',[...a.tags,'约 '+estimate(a.text)+' tokens'].join(' · '))
    }
    $('#more').hidden=list.length<=limit
  }
  function compression(){
    const orig=visible(),base=state().revision
    const {card,duplicates,rows}=compressed(orig)
    const patch=Object.fromEntries(Object.entries(card).filter(([k,v])=>v!==orig[k]))
    const bytes=obj=>new TextEncoder().encode(JSON.stringify({schema:'mindport/1',revision:base,card:obj})).length
    const counts=obj=>estimate(Object.values(obj).join('\n'))
    const stats=$('#metrics')
    stats.textContent=Object.keys(card).length?
      '正文约 '+counts(orig)+' → '+counts(card)+' tokens · 文件 '+bytes(orig)+' → '+bytes(card)+' B · 合并 '+duplicates.length+' 条':'请先勾选要分享的栏目'
    $('#smallFile').disabled=!Object.keys(card).length
    $('#review').disabled=!Object.keys(patch).length
    $('#smallFile').onclick=()=>{
      if(dirty())return toast('请先保存卡片编辑')
      const a=document.createElement('a')
      a.href=URL.createObjectURL(new Blob([JSON.stringify({schema:'mindport/1',revision:base,card})],{type:'application/json'}))
      a.download='mindport-compact-v'+base+'.json'
      a.click()
      setTimeout(()=>URL.revokeObjectURL(a.href),1000)
    }
    $('#review').onclick=async()=>{
      if(await sync({action:'propose',base,patch,note:'本地压缩建议，请核对完整语义后批准'}))showQueue()
    }
    const root=$('#diff')
    root.replaceChildren()
    if(!Object.keys(patch).length)add(root,'p','当前范围没有需要自动精简的内容。')
    for(const [k,v] of Object.entries(patch)){
      const row=add(root,'article')
      add(row,'b',titles[k]+' · 原文与精简稿')
      add(row,'pre',orig[k])
      add(row,'pre',v).className='new'
    }
    for(const [a,b] of similar(rows)){
      const row=add(root,'article')
      add(row,'b',titles[a.key]+' · 内容相近，保留两条供你判断')
      for(const item of [a,b]){
        add(row,'pre',item.original)
        add(row,'button','编辑原文').onclick=()=>edit({...item,text:item.original})
      }
    }
  }
  const out=$('#result')
  $('#task').oninput=$('#budget').oninput=()=>out.replaceChildren()
  $('#generate').onclick=()=>{
    out.replaceChildren()
    if(dirty())return toast('请先保存卡片编辑')
    try{
      const card=visible(),r=context(card,$('#task').value,Number($('#budget').value))
      const source=new Map(atoms(card).map(a=>[a.id,a]))
      add(out,'p','选取 '+r.included.length+' 条 · 合并 '+r.duplicates+' 条 · 跳过 '+r.skipped.length+' 条 · 约 '+r.estimated_tokens+' / '+r.token_budget+' tokens')
      if(r.rules_omitted)add(out,'strong','预算不足，部分协作要求未纳入。请提高预算。')
      if(r.text){
        add(out,'pre',r.text)
        add(out,'button','复制上下文').onclick=async()=>{
          try{await navigator.clipboard.writeText(r.text);toast('已复制正文')}catch{toast('请手动复制正文')}
        }
      }else add(out,'p','没有可用内容，请检查分享栏目、任务和预算。')
      const details=add(out,'details')
      add(details,'summary','查看选取与省略原因')
      details.ontoggle=()=>{
        if(!details.open||details.children.length>1)return
        for(const item of [...r.included,...r.skipped].slice(0,200))
          add(details,'p',item.reason+' · '+source.get(item.id).text)
        if(source.size>200)add(details,'p','仅展示前 200 条')
      }
    }catch(e){toast(e.message)}
  }
  return refresh
}
