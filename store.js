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
  function state() {
    return {...current(), pending:all('SELECT * FROM pending ORDER BY id DESC')
      .map(p => ({...p,patch:JSON.parse(p.patch)})),
      history:all('SELECT id,source,created FROM revisions ORDER BY id DESC')}
  }
  function apply({action,base,patch,id,note=''}, source='本机编辑') {
    db.exec('BEGIN IMMEDIATE')
    try {
      const {revision,card} = current()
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
  return {current,state,apply,close:()=>db.close()}
}
