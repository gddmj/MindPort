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
