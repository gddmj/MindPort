import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const fields = ['profile','preferences','rules','memory','projects','handoff']
export const blank = Object.fromEntries(fields.map(k => [k,'']))

export function openStore(dir = process.env.MINDPORT_HOME || join(homedir(), '.mindport')) {
  mkdirSync(dir, {recursive:true, mode:0o700})
  const db = new DatabaseSync(join(dir,'card.sqlite'))
  db.exec(`PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS mcp_access (
      id INTEGER PRIMARY KEY CHECK(id=1), version INTEGER NOT NULL, allowed TEXT NOT NULL);
    INSERT OR IGNORE INTO mcp_access VALUES(1,0,'["preferences","handoff"]');
    CREATE TABLE IF NOT EXISTS revisions (
      id INTEGER PRIMARY KEY, data TEXT, source TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS pending (
      id INTEGER PRIMARY KEY AUTOINCREMENT, base INTEGER, patch TEXT, source TEXT,
      note TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);`)
  db.prepare("INSERT OR IGNORE INTO revisions(id,data,source) VALUES(0,?,'初始化')").run(JSON.stringify(blank))
  const one = (sql,...args) => db.prepare(sql).get(...args)
  const all = sql => db.prepare(sql).all()
  function current() {
    const {id,data} = one('SELECT id,data FROM revisions ORDER BY id DESC LIMIT 1')
    return {revision:id, card:JSON.parse(data)}
  }
  function access() {
    const row=one('SELECT version,allowed FROM mcp_access WHERE id=1')
    return {version:row.version,allowed:JSON.parse(row.allowed)}
  }
  function setAccess({version,allowed}) {
    if(!Number.isSafeInteger(version)||!Array.isArray(allowed)||allowed.length>fields.length||
       allowed.some(k=>!fields.includes(k))||new Set(allowed).size!==allowed.length)
      throw Error('无效的 MCP 栏目设置')
    const result=db.prepare('UPDATE mcp_access SET allowed=?,version=version+1 WHERE id=1 AND version=?')
      .run(JSON.stringify(allowed),version)
    if(!result.changes) throw Error('权限已在其他页面更新，请重新加载权限')
  }
  function state() {
    return {...current(), pending:all('SELECT * FROM pending ORDER BY id DESC')
      .map(p => ({...p,patch:JSON.parse(p.patch)})),
      history:all('SELECT id,source,created FROM revisions ORDER BY id DESC')}
  }
  function apply({action,base,patch,id,note=''}, source='本机编辑') {
    db.exec('BEGIN IMMEDIATE')
    try {
      const {revision,card} = current()
      if(source==='MCP 提案' && (action!=='propose'||Object.keys(patch??{}).some(k=>!access().allowed.includes(k))))
        throw Error('该栏目未向 MCP 开放')
      if (action==='reject') {
        db.prepare('DELETE FROM pending WHERE id=?').run(id)
      } else {
        if (action==='approve') {
          const row = one('SELECT * FROM pending WHERE id=?',id)
          if (!row) throw Error('提案已处理')
          base = row.base
          source = row.source
          patch = JSON.parse(row.patch)
          db.prepare('DELETE FROM pending WHERE id=?').run(id)
        } else if (action==='restore') {
          patch = JSON.parse(one('SELECT data FROM revisions WHERE id=?',id).data)
          source = '恢复 v'+id
        } else if (!['save','propose'].includes(action)) throw Error('操作无效')
        if (base!==revision) throw Error('版本已变化，请重新读取后再提交')
        if (!patch || typeof patch!=='object' || !Object.keys(patch).length ||
          Object.entries(patch).some(([k,v])=>!fields.includes(k)||typeof v!=='string'||v.length>16000))
          throw Error('字段无效，每项最多 16000 字符')
        if (action==='propose') {
          if(typeof note!=='string'||note.length>400) throw Error('说明最多 400 字符')
          if(one('SELECT count(*) AS n FROM pending').n>=30) throw Error('请先清理待审核提案')
          db.prepare('INSERT INTO pending(base,patch,source,note) VALUES(?,?,?,?)')
            .run(base,JSON.stringify(patch),source,note)
        } else {
          db.prepare('INSERT INTO revisions(data,source) VALUES(?,?)')
            .run(JSON.stringify({...card,...patch}),source)
        }
      }
      db.exec('COMMIT')
    } catch(e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  return {current,state,apply,access,setAccess,close:()=>db.close()}
}
