import test from 'node:test';
import assert from 'node:assert/strict';
import {routeFixture,ref} from './route-ui-fixture.mjs';
import {routeUIScenario} from './route-ui-scenario.mjs';
import {one,all,run} from '../src/sqlite.mjs';
import {TRIP,sha} from '../src/auth.mjs';
import {createPushScheduler} from '../server/push-scheduler.mjs';
import {migrate} from '../server/database.mjs';
import {presentChanges} from '../public/planning-presentation.js';
import {deadlineChange} from '../public/route-deadline-preview.js';
import {detail} from '../public/route-planning-details.js';
import {mkdtempSync,rmSync,copyFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const day='2035-01-05',taipei=Date.parse(day+'T01:00Z');
async function setup(t,options){
 const f=await routeFixture(t,options),r=routeUIScenario(f),task=r.hotelTask.item;
 const {d}=f.write([{key:'d',type:'set_deadline',expected_version:0,
  data:{task_id:task,kind:'target',mode:'manual',origin:'manual',local_date:day,timezone:'Asia/Taipei'}}]);
 const target=d.link;
 const path=type=>'/api/planning/'+type+'/'+(type==='items'?task:target)+'/reminder';
 const read=async(type,who='viewer')=>(await f.call(path(type),'GET',undefined,who)).data.reminder;
 const save=(type,props={},who='viewer')=>f.call(path(type),'PUT',{version:null,item_version:f.row(type,type==='items'?task:target).version,
  enabled:true,local_time:'09:00',timezone_revision:1,...props},who);
 const edit=data=>f.change('deadlines',target,'set_deadline',{data});
 const state=state=>f.write([f.change('items',task,'set_task_state',{state})]);
 return {f,task,target,read,save,edit,state};
}
const zoneDraft=f=>({version:one(f.db,'select planning_version v from trips where id=?',TRIP).v,timezone_revision:1,
 departure_date:'2035-01-03',start_date:'2035-01-04',end_date:'2035-01-23',
 changes:[{day,time:'13:00',zone:'Asia/Taipei',region:'Тайвань'}]});

test('a late task links to its own target and the supplier deadline in a service warning',async t=>{
 const {f,task,target}=await setup(t);
 const model=f.model(),issue=model.derived.issues.find(i=>i.code==='TARGET_AFTER_SUPPLIER_DEADLINE');
 assert.equal(issue.refs.task_id,task);
 const {service_id:service,deadline_id:supplier}=issue.refs;
 const html=detail(model,'service',service,true).html;
 assert.doesNotMatch(html,/Недоступная запись|target_deadline:/);
 for(const [kind,id,title] of [['item',task,'Выбрать и забронировать жильё'],['deadline',target,'Целевой срок'],['deadline',supplier,'Отмена без штрафа']]){
  assert.ok(html.includes('data-id="'+kind+':'+id+'"'));
  assert.ok(html.includes(title));
  assert.ok(detail(model,kind,id,false).title.includes(title));
 }
});

test('one target, two entry points, one private version and a consistent deadline zone',async t=>{
 const {f,task,target,save,read,edit}=await setup(t);
 for(const [type,id] of [['item',task],['deadline',target]]){
  const card=detail(f.model(),type,id,false);
  assert.equal(card.reminder.id,task);assert.equal(card.reminder._reminder_timezone,'Asia/Taipei');
  assert.equal(card.reminder._purchase,true);
  assert(!card.html.includes('Добавить срок'));
 }
 const saved=await save('items');
 assert.equal(saved.status,200);
 const rule=await read('deadlines');
 assert.deepEqual(rule,saved.data.reminder);
 assert.equal(rule.scheduled.at,taipei);
 assert.equal(await read('deadlines','editor'),null);
 assert.equal((await save('deadlines')).status,409);
 const changed=await save('deadlines',{version:rule.version,local_time:'10:00'});
 assert.equal(changed.status,200);
 assert.equal((await read('items')).scheduled.at,taipei+3600000);
 assert.equal((await save('items',{version:rule.version,enabled:false})).status,409);
 assert.equal(all(f.db,'SELECT id FROM planning_reminders').length,1);
 const p=f.preview([edit({timezone:'Europe/Moscow'})]);
 assert.equal(p.preview.reminder_impact.others_count,1);
 f.apply(p);const moved=await read('items');assert.equal(moved.scheduled.at,taipei+6*3600000);
 assert.equal((await save('deadlines',{version:moved.version,enabled:false})).status,200);
 assert.equal((await read('items')).enabled,false);
});

test('itinerary zone changes skip fixed task targets but include personal purchase dates',async t=>{
 const {f,save,read,edit}=await setup(t);
 assert.equal((await save('deadlines')).status,200);
 const personal=await save('items',{personal_day:day},'editor');
 assert.equal(personal.data.reminder.scheduled.at,taipei+5*3600000);
 const preview=await f.call('/api/planning/timezones/preview','POST',zoneDraft(f));
 assert.equal(preview.data.mine.length,1);assert.equal(preview.data.mine[0].check.kind,'gap');
 assert.deepEqual(preview.data.others,{frozen:0,shifted:0});
 const p=f.preview([edit({local_date:'2035-01-06'})]);
 assert.equal(p.preview.reminder_impact.others_count,1);assert.deepEqual(p.preview.reminder_impact.mine,[]);
 f.apply(p);
 assert.equal((await read('deadlines','editor')).scheduled.day,day);
 assert.equal((await read('items')).scheduled.day,'2035-01-06');
});

test('date precision changes pause a reminder, exact times follow the deadline and send once',async t=>{
 const {f,task,read,save,edit,state}=await setup(t);
 const original=await save('items');
 f.write([edit({local_date:null,at:'2035-01-05T05:00:00Z'})]);
 const paused=await read('deadlines');
 assert.equal(paused.review,'date_changed');assert.equal(paused.scheduled,null);
 assert.equal((await save('items',{version:original.data.reminder.version})).status,409);
 const result=await save('deadlines',{version:paused.version,offset_minutes:15});
 assert.equal(result.status,200);
 assert.equal(result.data.reminder.scheduled.time,'12:45');
 run(f.db,`INSERT INTO push_devices(id,user_id,session_hash,installation_id,name,endpoint,p256dh,auth,enabled_from,last_seen)
  VALUES('device','viewer',?,'installation','Test','https://fcm.googleapis.com/test','test','test',1,1)`,await sha(f.tokens.viewer));
 const sent=[];let now=Date.parse('2035-01-05T04:45Z');
 const scheduler=createPushScheduler(f.db,async(_dev,payload)=>{sent.push(payload);return 'sent';},{now:()=>now});
 state('done');await scheduler.tick();assert.equal(sent.length,0);
 state('open');await scheduler.tick();assert.equal(sent.length,1);
 assert.equal(sent[0].path,'planning.html#item='+task);assert.match(sent[0].body,/13:00/);
 f.write([edit({at:'2035-01-05T06:00:00Z'})]);now+=3600000;await scheduler.tick();
 assert.equal(sent.length,1);
});

test('the preview shows one readable deadline without the projected task date or storage fields',async t=>{
 const {f,edit}=await setup(t);
 const before=f.model().sources;
 const p=f.preview([edit({local_date:'2035-01-06',note:'<часы работы>'})]);
 const changes=presentChanges(p.preview.changes,before);
 assert.deepEqual(changes.map(c=>c.entity),['deadlines']);
 const html=deadlineChange(changes[0],before);
 assert.match(html,/Целевой срок.*Сейчас.*5 янв.*После изменения.*6 янв.*Тайбэй/);
 assert.match(html,/&lt;часы работы&gt;/);
 assert.doesNotMatch(html,/target|manual|aggregate|local_date|Asia\/Taipei/);
});

test('old working periods are distinct from the task deadline',async t=>{
 const {f,task,save,read}=await setup(t);
 run(f.db,"UPDATE planning_items SET date_start='2035-01-03',date_end='2035-01-04' WHERE id=?",task);
 assert.equal((await save('items')).status,200);
 assert.equal(await read('deadlines'),null);
 assert.equal((await save('deadlines')).status,200);
 assert.equal((await read('items')).scheduled.day,'2035-01-03');
 assert.equal((await read('deadlines')).scheduled.at,taipei);
});

test('0026 preserves delivery history and refuses to overwrite an existing personal rule',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'before-task-anchor-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')&&f<'0026'))copyFileSync(join('drizzle',file),join(dir,file));
 const {f,task,target,save}=await setup(t,{migrations:dir});
 assert.equal((await save('items')).status,200);
 run(f.db,`INSERT INTO planning_reminders(id,user_id,deadline_id,enabled,mode,local_time,fires_at,version,generation,sent_generation,updated_at)
  VALUES('legacy','viewer',?,1,'day','09:00',?,7,3,3,1)`,target,taipei);
 run(f.db,`INSERT INTO push_devices(id,user_id,session_hash,installation_id,name,endpoint,p256dh,auth,enabled_from,last_seen)
  VALUES('device','viewer',?,'installation','Test','https://fcm.googleapis.com/test','test','test',1,1)`,await sha(f.tokens.viewer));
 run(f.db,"INSERT INTO push_deliveries VALUES('delivery','legacy',3,'device','sent',1,100,200)");
 const before=all(f.db,'SELECT * FROM planning_reminders ORDER BY id');
 assert.throws(()=>migrate(f.db,'drizzle'),/UNIQUE/);
 assert.deepEqual(all(f.db,'SELECT * FROM planning_reminders ORDER BY id'),before);
 run(f.db,"DELETE FROM planning_reminders WHERE item_id=?",task);
 migrate(f.db,'drizzle');migrate(f.db,'drizzle');
 const row=one(f.db,"SELECT * FROM planning_reminders WHERE id='legacy'");
 assert.equal(row.item_id,task);assert.equal(row.deadline_id,null);assert.equal(row.sent_generation,row.generation);
 assert.equal(row.fires_at,taipei);assert.equal(row.version,8);
 assert.equal(one(f.db,'SELECT reminder_id FROM push_deliveries').reminder_id,'legacy');
 assert.deepEqual(all(f.db,'PRAGMA foreign_key_check'),[]);
});

test('closing or reopening a task previews pending reminders from either entry without exposing other settings',async t=>{
 const {f,task,save,read}=await setup(t);
 assert.equal((await save('deadlines')).status,200);
 assert.equal((await save('items',{},'editor')).status,200);
 const preview=state=>f.preview([f.change('items',task,'set_task_state',{state})]);
 assert.deepEqual(preview('in_progress').preview.reminder_impact,{mine:[],others_count:0});
 for(const state of ['cancelled','open','done','open']){
  const p=preview(state),impact=p.preview.reminder_impact;
  assert.equal(impact.others_count,1);
  assert.deepEqual(impact.mine.map(r=>r.action),['recheck_applicability']);
  assert.deepEqual(Object.keys(impact).sort(),['mine','others_count']);
  f.apply(p);
  assert.equal((await read('items')).active,state==='open');
 }
});
