import test from 'node:test';
import assert from 'node:assert/strict';
import {routeFixture,ref} from './route-ui-fixture.mjs';
import {routeUIScenario} from './route-ui-scenario.mjs';
import {one,run} from '../src/sqlite.mjs';
import {TRIP,sha} from '../src/auth.mjs';
import {createPushScheduler} from '../server/push-scheduler.mjs';
import {refreshItemReminders} from '../src/reminders.mjs';

const day='2035-01-05',fire=Date.parse(day+'T06:00:00Z');
const at=day=>({precision:'exact',starts_at:'2035-01-0'+day+'T02:00:00.000Z',ends_at:'2035-01-0'+day+'T03:00:00.000Z',start_timezone:'Asia/Taipei',end_timezone:'Asia/Taipei'});

async function device(f){
 run(f.db,`INSERT INTO push_devices(id,user_id,session_hash,installation_id,name,endpoint,p256dh,auth,enabled_from,last_seen)
  VALUES('device','viewer',?,'installation','Test','https://fcm.googleapis.com/test','test','test',1,1)`,await sha(f.tokens.viewer));
}

async function setup(t){
 const f=await routeFixture(t),r=routeUIScenario(f);
 const x=f.write([{key:'train',type:'create_item',scope_id:r.normal.scope,data:{kind:'transport',title:'Поезд'}},
  {key:'time',type:'upsert_placement',id:ref('train','placement'),expected_version:1,data:at(7)},
  {key:'n',type:'create_need',data:{kind:'transport',label:'Билеты на поезд',criteria:{schema_version:1,ticket_count:2}}},
  {key:'task',type:'ensure_preparation',need_id:ref('n','need'),expected_version:1,purchase:true,data:{title:'Купить билеты на поезд'}},
  {key:'target',type:'set_need_target',expected_version:0,need_id:ref('n','need'),placement_id:ref('train','placement'),data:{}}]);
 const id=x.task.item,path='/api/planning/items/'+id+'/reminder';
 const read=async(who='viewer')=>(await f.call(path,'GET',undefined,who)).data.reminder;
 const save=(props={},who='viewer')=>f.call(path,'PUT',{item_version:f.row('items',id).version,
  enabled:true,version:null,timezone_revision:1,personal_day:day,local_time:'09:00',...props},who);
 const choose=option=>f.write([f.change('decisions',r.decision.decision,'choose_working',{option_id:option,manual_route:true})]);
 const change=state=>f.write([f.change('items',id,'set_task_state',{state})]);
 return {f,r,x,id,read,save,choose,change};
}

test('private purchase dates survive a train move and stay separate for each participant',async t=>{
 const {f,x,id,read,save}=await setup(t);
 const before=f.row('items',id);
 const saved=await save();
 assert.equal(saved.status,200,JSON.stringify(saved.data));
 assert.equal((await read()).scheduled.at,fire);
 assert.equal(await read('editor'),null);
 assert.equal((await save({personal_day:'2035-01-06'},'editor')).status,200);
 assert.equal((await save()).status,409);
 assert.deepEqual(f.row('items',id),before);
 const p=f.preview([f.change('placements',x.train.placement,'upsert_placement',{data:at(8)})]);
 assert.deepEqual(p.preview.reminder_impact,{mine:[],others_count:0});
 assert(!JSON.stringify(p.preview).includes('personal_day'));
 f.apply(p);
 assert.deepEqual(await read(),saved.data.reminder);
 assert.equal((await read('editor')).personal_day,'2035-01-06');
 const disabled=await save({version:saved.data.reminder.version,enabled:false});
 assert.equal(disabled.data.reminder.enabled,false);
 assert.equal((await read('editor')).enabled,true);
});

test('accept only proper future local dates for purchases and allow switching back to a shared due date',async t=>{
 const {f,r,id,save,read}=await setup(t);
 for(const props of [{personal_day:'2035-02-31'},{personal_day:'2020-01-01'},{offset_minutes:5},{local_time:'27:01'},{personal_day:null}])
  assert.equal((await save(props)).status,400);
 const ordinary=f.write([{key:'task',type:'create_item',data:{kind:'task',title:'Проверить документы'}}]);
 for(const [kind,target] of [['items',ordinary.task.item],['items',r.hotel.item],['deadlines',r.cancelDeadline.link]]){
  const res=await f.call('/api/planning/'+kind+'/'+target+'/reminder','PUT',{enabled:true,personal_day:day,local_time:'09:00',
   item_version:f.row(kind,target).version,timezone_revision:1,version:null});
  assert.equal(res.status,400);
 }
 const hotel=r.hotelTask.item;
 const booked=await f.call('/api/planning/items/'+hotel+'/reminder','PUT',{enabled:true,personal_day:'2035-01-03',
  local_time:'12:00',item_version:f.row('items',hotel).version,timezone_revision:1,version:null});
 assert.equal(booked.status,200,JSON.stringify(booked.data));
 run(f.db,'UPDATE planning_items SET date_end=? WHERE id=?','2035-01-06',id);
 assert.equal((await save()).status,200);
 const local=await read();
 assert.equal(local.scheduled.day,day);
 const relative=await save({version:local.version,personal_day:null});
 assert.equal(relative.status,200);
 assert.equal(relative.data.reminder.scheduled.day,'2035-01-06');
 assert.equal(relative.data.reminder.personal_day,null);
});

test('working route and completion gate delivery and never replay a sent personal reminder',async t=>{
 const {f,r,id,read,save,choose,change}=await setup(t);
 await device(f);
 assert.equal((await save()).status,200);
 const sent=[];
 const scheduler=createPushScheduler(f.db,async(_device,payload)=>{sent.push(payload);return 'sent';},{now:()=>fire});
 choose(r.early.option);
 assert.equal((await read()).active,false);
 assert.equal((await save({version:(await read()).version})).status,400);
 await scheduler.tick();assert.equal(sent.length,0);
 choose(r.normal.option);
 assert.equal((await read()).scheduled.at,fire);
 change('done');await scheduler.tick();assert.equal(sent.length,0);
 change('open');await scheduler.tick();
 assert.equal(sent.length,1);assert.equal(sent[0].path,'planning.html#item='+id);
 assert.match(sent[0].body,/09:00/);
 choose(r.early.option);choose(r.normal.option);await scheduler.tick();
 assert.equal(sent.length,1);
});

test('a reminder missed while the option was dormant needs a new date on return',async t=>{
 const {f,id,save,read}=await setup(t);
 assert.equal((await save()).status,200);
 const task=f.row('items',id);
 await device(f);
 run(f.db,`INSERT INTO push_deliveries SELECT 'queued',id,generation,'device','queued',0,?,? FROM planning_reminders WHERE item_id=?`,fire,fire+60000,id);
 refreshItemReminders(f.db,task,task,fire,{beforeApplicable:true,applicable:false});
 assert.equal(one(f.db,"SELECT state FROM push_deliveries WHERE id='queued'").state,'expired');
 refreshItemReminders(f.db,task,task,fire+1,{beforeApplicable:false,applicable:true});
 assert.equal((await read()).scheduled,null);
 assert.equal((await read()).review,'date_changed');
});

test('time zone preview checks the personal day and only reports counts to another editor',async t=>{
 const {f,save,read}=await setup(t);
 assert.equal((await save()).status,200);
 const draft={version:one(f.db,'SELECT planning_version FROM trips WHERE id=?',TRIP).planning_version,timezone_revision:1,
  departure_date:'2035-01-03',start_date:'2035-01-04',end_date:'2035-01-23',
  changes:[{day,time:'13:00',zone:'Asia/Taipei',region:'Тайвань'}]};
 const preview=await f.call('/api/planning/timezones/preview','POST',draft);
 assert.equal(preview.status,200,JSON.stringify(preview.data));
 assert.equal(preview.data.others.frozen,1);assert.deepEqual(preview.data.mine,[]);
 const applied=await f.call('/api/planning/timezones','PUT',{...draft,fingerprint:preview.data.fingerprint,choices:{}});
 assert.equal(applied.status,200);
 const rule=await read();
 assert.equal(rule.review,'gap');assert.equal(rule.scheduled.at,fire);
 const res=await save({version:rule.version,timezone_revision:2});
 assert.equal(res.status,409);
 assert.equal(res.data.details.code,'reminder_time_check');
});
