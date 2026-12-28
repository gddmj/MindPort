import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { openStore } from './store.js'

const store = openStore()
const assets = new Map([['/','index.html'],['/style.css','style.css'],['/app.js','app.js'],['/engine.js','engine.js'],['/studio.js','studio.js']]
  .map(([path,file])=>[path,readFileSync(new URL('./public/'+file,import.meta.url))]))
const host = '127.0.0.1'
assets.set('/',Buffer.from(assets.get('/').toString()
  .replace('data-mode="online"','data-mode="local"')
  .replace("connect-src 'none'","connect-src 'self'")))
const server = createServer(async (req,res)=>{
  const address = host+':'+server.address().port
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
  if(req.headers.host!==address || (req.headers.origin && req.headers.origin!=='http://'+address))
    return res.writeHead(403).end()
  if(req.method==='GET' && assets.has(req.url)){
    const type = req.url==='/'?'text/html':req.url.endsWith('js')?'text/javascript':'text/css'
    return res.writeHead(200,{'Content-Type':type+'; charset=utf-8'}).end(assets.get(req.url))
  }
  if(!['/card','/access'].includes(req.url)||req.headers['x-mindport']!=='local') return res.writeHead(403).end()
  res.setHeader('Content-Type','application/json')
  try {
    if(req.method==='POST'){
      if(req.headers.origin!=='http://'+address) return res.writeHead(403).end()
      let body=''
      req.setEncoding('utf8')
      for await(const chunk of req){
        body+=chunk
        if(body.length>800000) throw Error('请求太大')
      }
      const data=JSON.parse(body)
      if(req.url==='/access') store.setAccess(data)
      else store.apply(data,data.action==='propose'?'本地提案':'本机编辑')
    } else if(req.method!=='GET') return res.writeHead(405).end()
    res.end(JSON.stringify(req.url==='/access'?store.access():store.state()))
  } catch(e){res.writeHead(400).end(JSON.stringify({error:e.message}))}
})
server.listen(Number(process.env.PORT ?? 4173),host,()=>{
  const url='http://'+host+':'+server.address().port
  console.log('MindPort '+url)
  if(process.argv.includes('--open') && process.platform==='win32')
    spawn('rundll32.exe',['url.dll,FileProtocolHandler',url],{windowsHide:true})
})
