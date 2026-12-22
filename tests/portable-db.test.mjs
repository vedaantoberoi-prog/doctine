// Local disposable PostgreSQL with the repo's auth/storage stubs. No live credentials.
import {PGlite} from '@electric-sql/pglite'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
import {readFileSync,readdirSync} from 'node:fs'
import assert from 'node:assert/strict'
const read=f=>readFileSync(f,'utf8'), opts={extensions:{pgcrypto}}
const db=new PGlite(opts)
const migrations=readdirSync('supabase/migrations').filter(f=>f.endsWith('.sql')).sort()
await db.exec(read('tests/supabase-stubs.sql'))
for(const file of migrations)await db.exec(read('supabase/migrations/'+file))
console.log('Migrated',migrations.length)
const files=read('tests/run-db-tests.sh').match(/for t in (.+); do/)[1].split(' ')
const includes={'rollback_incident_email.sql':'20261218000000_manual_incident_email_down.sql','rollback_interest.sql':'20261216000000_interest_list_down.sql'}
// Small psql fixture adapter for the trusted repository scripts only.
async function execute(sql){
 const vars=new Map()
 const quote=s=>"'"+String(s).replaceAll("'","''")+"'"
 const expand=s=>s.replace(/(?<!:):(?:'(\w+)'|(\w+))/g,(m,q,n)=>vars.has(q||n)?q?quote(vars.get(q)):vars.get(n):m)
 let buffer=''
 for(const line of sql.split(/\r?\n/)){
   if(/^\\(echo|set ON_ERROR_STOP)/.test(line))continue
   const binding=line.match(/^\\set\s+(\w+)\s+'''([^']+)'''/)
   if(binding){vars.set(binding[1],quote(binding[2]));continue}
   if(/\\gset\s*$/.test(line)){
     if(buffer.trim())await db.exec(expand(buffer))
     buffer=''
     const result=await db.query(expand(line.replace(/\\gset\s*$/,'')))
     assert.equal(result.rows.length,1)
     for(const [key,val] of Object.entries(result.rows[0]))vars.set(key,typeof val==='object'?JSON.stringify(val):String(val))
   }else{
     buffer+=line+'\n'
     if(line.includes('select pg_sleep(')||/^reset role;/i.test(line)){await db.exec(expand(buffer));buffer=''}
   }
 }
 if(buffer.trim())await db.exec(expand(buffer))
}
for(const file of files){
 const sql=read('tests/'+file).replace(/^\\ir ([\w.]+)\s*$/gm,(_,name)=>read(includes[name]?'supabase/rollback/'+includes[name]:'supabase/migrations/'+name))
 try{await db.exec('discard all');await execute(sql);console.log('PASS',file)}
 catch(e){console.error('FAIL',file,e.message?.slice(0,220));process.exitCode=1;await db.exec('rollback')}
}

await db.exec('discard all')
const owner='51111111-1111-4111-8111-111111111111',other='52222222-2222-4222-8222-222222222222'
await db.exec("insert into auth.users(id) values ('"+owner+"'),('"+other+"');insert into public.documents(user_id,client_id,title) values ('"+owner+"',1001,'Recovery fixture');")
const blob=await db.dumpDataDir()
await db.close()
const restored=new PGlite({...opts,loadDataDir:blob})
try{
 for(const uid of [owner,other]){
   await restored.exec("reset role;select set_config('request.jwt.claim.sub','"+uid+"',false);set role authenticated;")
   const result=await restored.query("select title from public.documents where title='Recovery fixture'")
   assert.equal(result.rows.length,uid===owner?1:0)
 }
 console.log('PASS restored synthetic snapshot into a separate instance with owner isolation')
}finally{await restored.close()}
