// Emit SQL only. This fixture requires a fresh disposable PostgreSQL cluster.
import { readFileSync, readdirSync } from 'node:fs'
const read = path => readFileSync(path,'utf8').replace(/^\uFEFF/,'')
const database = ['tests/local-bootstrap.sql','supabase/schema.sql'].map(read)
for(const file of readdirSync('supabase/migrations').filter(f=>f.endsWith('.sql')).sort()){
  if(file.endsWith('_restrict_staff_and_link_guests.sql')) database.push(read('tests/local-roles.sql'))
  let sql = read('supabase/migrations/'+file)
  // The plain Postgres image has no Supabase scheduler. Tests invoke its functions directly.
  if(file.endsWith('_missed_arrivals.sql')) sql=sql.split('create extension if not exists pg_cron')[0]
  if(file.endsWith('_desk_operations.sql')) sql=sql.split('-- Supabase Cron')[0]
  database.push('begin;',sql,'commit;')
}
for(const name of ['stays','role-access','chat-booking','permission-boundaries','arrival','desk','till']){
  database.push(read('tests/'+name+'.sql'))
}
process.stdout.write(database.join('\n'))
