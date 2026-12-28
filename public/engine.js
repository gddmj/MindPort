// The same deterministic engine runs in the browser and the stdio server.
export const titles={profile:'个人画像',preferences:'工作偏好',rules:'协作要求',memory:'长期记忆',projects:'项目记录',handoff:'工作交接'}
const topics={
  编程:['java','代码','编程','程序','开发','debug','code','coding'],
  并发:['并发','线程','锁机制','异步','thread','concurrency'],
  算法:['算法','动态规划','leetcode','dp','递归','algorithm'],
  英语:['英语','听力','词汇','语法','跟读','english','grammar'],
  检索:['rag','检索','向量','知识库','embedding'],
  智能体:['mindport','智能体','身份卡','mcp','agent'],
  文档:['文档','实验报告','排版','word','docx','论文']
}
function tags(text){
  const s=text.toLowerCase()
  return Object.keys(topics).filter(t=>topics[t].some(w=>s.includes(w)))
}
export function estimate(s){
  let n=0
  for(const word of s.match(/[a-z0-9]+|[^\x00-\x7f]|./gis)??[])
    n+=/^[a-z0-9]/i.test(word)?Math.ceil(word.length/4):word.length
  return n
}
// A line is the safe default boundary. Keep conditions and exceptions together.
export function atoms(card){
  const out=[]
  for(const key of Object.keys(titles)){
    if(typeof card[key]!=='string')continue
    for(const m of card[key].matchAll(/[^\r\n]+/g)){
      const text=m[0].trim()
      if(!text)continue
      const start=m.index+m[0].indexOf(text)
      out.push({key,start,end:start+text.length,id:key+'@'+start,text,tags:tags(text)})
    }
  }
  return out
}
function compact(text){
  // Only rewrite a few explicit, positive preference patterns.
  return text.replace(/^•\s*/,'')
    .replace(/^(?:用户希望(?:AI|助手)|我希望(?:AI|助手|你))(?:能够|可以)?(?=[在对用按先将为给根使讲])/, '请')
    .replace(/^用户在([\u4e00-\u9fffA-Za-z ]{2,18})时，希望(?:AI|助手)(?:能够|可以)?/, '$1时，请')
    .replace(/^(?:用户通常偏好|用户更倾向于)(?=使用|采用|通过)/,'倾向于')
    .replace(/^(?:用户喜欢|用户偏好|我喜欢|我偏好)(?:使用|采用)?中文(?:代码)?注释[。.]?$/,'偏好中文代码注释')
    .replace(/^(?:用户希望|我希望)(?:在)?讲解算法时(?:能够)?结合具体(?:的)?(?:例子|实例|案例)[。.]?$/,'算法讲解需结合实例')
    .replace(/^(?:用户希望|我希望)(?:AI|你)?使用中文(?:进行)?回答[。.]?$/,'请用中文回答')
}
export function compressed(card){
  const rows=[],seen=new Map(), duplicates=[]
  for(const a of atoms(card)){
    const text=['preferences','profile','memory'].includes(a.key)?compact(a.text)||a.text:a.text
    const key=a.key+'\n'+text
    if(seen.has(key)){
      duplicates.push({id:a.id,kept:seen.get(key)})
      continue
    }
    seen.set(key,a.id)
    rows.push({...a,original:a.text,text})
  }
  const result={}
  for(const k of Object.keys(titles)){
    if(typeof card[k]!=='string')continue
    const value=rows.filter(a=>a.key===k).map(a=>a.text).join('\n')
    result[k]=value.length<=card[k].length?value:card[k]
  }
  return {rows,duplicates,card:result}
}
function words(s){
  const set=new Set()
  for(const chunk of s.toLowerCase().match(/[a-z0-9_+#]+|\p{Script=Han}+/gu)??[]){
    if(/^[a-z0-9_+#]/.test(chunk)||chunk.length===1)set.add(chunk)
    else for(let i=1;i<chunk.length;i++)set.add(chunk.slice(i-1,i+1))
  }
  return set
}
// Similarity is a review hint only. Bound comparisons for very large imports.
export function similar(rows){
  const pairs=[],index=new Map()
  for(const a of rows){
    const terms=words(a.text)
    if(terms.size<3)continue
    const counts=new Map()
    for(const term of terms){
      const id=a.key+'|'+term
      const bucket=index.get(id)??[]
      for(const b of bucket)counts.set(b,(counts.get(b)??0)+1)
      if(bucket.length<12)bucket.push(a)
      index.set(id,bucket)
    }
    for(const [b,n] of counts){
      if(n>=3&&2*n/(terms.size+words(b.text).size)>=0.62){
        pairs.push([b,a])
        break
      }
    }
    if(pairs.length>=12)break
  }
  return pairs
}
export function context(card,task,budget=800){
  if(typeof task!=='string'||!task.trim()||task.length>500)throw Error('请输入 1 到 500 字的任务')
  if(!Number.isInteger(budget)||budget<50||budget>16000)throw Error('预算应为 50 到 16000 的整数')
  const {rows,duplicates}=compressed(card)
  const query=words(task), themes=tags(task)
  const ranked=rows.map(a=>{
    const terms=words(a.text)
    let hits=0
    for(const word of terms)if(query.has(word))hits++
    const related=a.tags.filter(t=>themes.includes(t))
    const direct=a.text.toLowerCase().includes(task.trim().toLowerCase())
    const priority={rules:10000,profile:3,preferences:4,handoff:2,memory:0,projects:0}[a.key]
    const score=a.key==='rules'?priority:priority+hits*8+related.length*6+(direct?30:0)
    const core=a.key==='rules'||(priority>0&&(!a.tags.length||a.key==='profile'))
    return {...a,score,eligible:core||direct||hits>0||related.length>0,
      reason:a.key==='rules'?'协作要求优先':direct||hits?'关键词匹配':related.join('、')||'通用背景'}
  }).sort((a,b)=>b.score-a.score)
  let text='',used=0
  const included=[],skipped=[]
  for(const a of ranked){
    const line=(text?'\n':'')+titles[a.key]+'｜'+a.text
    const cost=estimate(line)
    if(!a.eligible||used+cost>budget){
      skipped.push({id:a.id,key:a.key,reason:a.eligible?'预算不足':'关联度低'})
      continue
    }
    text+=line
    used+=cost
    included.push({id:a.id,reason:a.reason})
  }
  return {text,estimated_tokens:used,token_budget:budget,included,skipped,
    duplicates:duplicates.length,rules_omitted:skipped.some(a=>a.key==='rules')}
}
