import test from 'node:test';
import assert from 'node:assert/strict';
import {routeFixture,ref,NOW} from './route-ui-fixture.mjs';
import {preparationEdges,taskConditions} from '../public/planning-preparation-graph.js';
import {preparationRows} from '../public/route-planning-model.js';
import {detail} from '../public/route-planning-details.js';
import {createPreparationEditors} from '../public/route-preparation-editors.js';
import {preparationPreview} from '../public/route-preparation-view.js';
import {manualRouteDemoScenario,routeUIScenario} from './route-ui-scenario.mjs';
import {stayPlan} from '../public/route-stay-editor.js';
import {preparationHtml} from '../public/route-planning-view.js';
import {run,all,one} from '../src/sqlite.mjs';
import {TRIP,SHARED_USER} from '../src/auth.mjs';
import {upgradePlanningModel} from '../src/planning-upgrade.mjs';
import {fingerprint} from '../src/planning-domain-store.mjs';
import {migrate} from '../server/database.mjs';
import {mkdtempSync,readdirSync,copyFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
const code=c=>e=>e.details?.code===c;
const create=key=>({key,type:'create_item',data:{kind:'task',title:key}});
const required=(key,from,to)=>({key,type:'set_prerequisite',expected_version:0,required_task_id:ref(from,'item'),task_id:ref(to,'item'),data:{}});
function completion(f,id,choices={}){return {key:'finish',type:'complete_preparation_task',id,expected_version:f.row('items',id).version,actions:taskConditions(f.model().sources,id).filter(e=>!e.satisfied).map(e=>({collection:e.collection,id:e.id,expected_version:e.version,source_version:f.row('items',e.from).version,action:choices[e.from]||'keep_open_once'}))};}
function oldItem(db,id,kind='task',state='open'){
 run(db,"INSERT INTO planning_items(id,trip_id,kind,title,state,event_timezone,created_at,updated_at,created_by,updated_by) VALUES(?,?,?,?,?,?,1,1,'editor','editor')",id,TRIP,kind,id,state,'Asia/Taipei');
}
test('one-time exception is scoped to one completion, retains blockers and survives metadata but not state changes',async t=>{
 const f=await routeFixture(t),ids=f.write([create('a'),create('b'),create('c'),required('ab','a','b'),required('ac','a','c')]),a=ids.a.item,b=ids.b.item;
 const p=f.preview([completion(f,b)]);assert.equal(f.row('items',b).state,'open');
 f.apply(p);f.apply(p);assert.equal(f.model().sources.task_completion_exceptions.length,1);
 assert.equal(f.model().derived.tasks.find(t=>t.id===b).blocked_by.length,0);assert.equal(f.row('items',a).state,'open');
 assert.equal(f.model().derived.tasks.find(t=>t.id===ids.c.item).blocked_by.length,1);
 f.write([f.change('items',a,'edit_item',{data:{title:'new label'}})]);
 assert.equal(taskConditions(f.model().sources,b)[0].exception!==null,true);
 f.write([f.change('items',a,'set_task_state',{state:'in_progress'})]);
 assert.equal(taskConditions(f.model().sources,b)[0].exception,null);
 assert.equal(f.row('items',b).state,'done');assert(f.model().derived.issues.some(i=>i.code==='COMPLETED_TASK_PREREQUISITE_CHANGED'));
 f.write([f.change('items',b,'set_task_state',{state:'open'})]);
 assert.equal(f.row('items',b).task_completion_key,null);
 assert.throws(()=>f.preview([f.change('items',b,'set_task_state',{state:'done'})]),code('TASK_PREREQUISITE_BLOCKED'));
 assert.equal(f.model().sources.task_completion_exceptions.length,1);
});
test('mixed per-condition completion closes selected source, softens only one edge, and records explicit exception',async t=>{
 const f=await routeFixture(t),i=f.write([create('a'),create('b'),create('c'),create('d'),create('e'),required('ab','a','b'),required('cb','c','b'),required('db','d','b'),required('ce','c','e')]);
 f.write([completion(f,i.b.item,{[i.a.item]:'complete_source',[i.c.item]:'soften_link'})]);
 assert.equal(f.row('items',i.a.item).state,'done');assert.equal(f.row('items',i.c.item).state,'open');
 const edges=preparationEdges(f.model().sources);assert.equal(edges.find(e=>e.from===i.c.item&&e.to===i.b.item).kind,'order');assert.equal(edges.find(e=>e.from===i.c.item&&e.to===i.e.item).kind,'required');
 assert.equal(f.model().sources.task_completion_exceptions.length,1);
 assert.equal(f.model().sources.services.length,0);assert.equal(f.model().sources.bookings.length,0);
});
test('own prerequisites reject whole package; explicit source completions satisfy final graph without recursive closing',async t=>{
 const f=await routeFixture(t),i=f.write([create('a'),create('b'),create('c'),required('ab','a','b'),required('bc','b','c')]),before=fingerprint(f.model().sources);
 assert.throws(()=>f.preview([completion(f,i.c.item,{[i.b.item]:'complete_source'})]),code('TASK_PREREQUISITE_BLOCKED'));
 assert.equal(fingerprint(f.model().sources),before);
 f.write([{...f.change('items',i.a.item,'set_task_state',{state:'done'}),key:'a'},completion(f,i.c.item,{[i.b.item]:'complete_source'})]);
 assert.equal(f.row('items',i.c.item).state,'done');
});
test('normalised relations preserve legacy ordering, day reachability, old decisions and filtering; required cycles are rejected',async t=>{
 const f=await routeFixture(t,{upgrade:false});for(const [id,kind,state] of [['a','task','open'],['b','task','open'],['v','visit','open'],['d','decision','open'],['closed','decision','done']])oldItem(f.db,id,kind,state);
 run(f.db,"UPDATE planning_items SET date_start='2035-01-04' WHERE id='v'");
 for(const [to,from] of [['b','a'],['v','b'],['a','d']])run(f.db,'INSERT INTO planning_dependencies VALUES(?,?)',to,from);
 upgradePlanningModel(f.db,f.users.editor,NOW);
 assert.equal(preparationEdges(f.model().sources).length,3);assert.equal(f.model().sources.legacy_dependencies.length,3);
 assert.deepEqual(preparationRows(f.model(),{state:'active',mode:'linked_day',day:'2035-01-04'}).map(i=>i.id).sort(),['a','b','d']);
 assert.doesNotMatch(preparationHtml(f.model(),{state:'active'}),/item:closed/);
 const e=preparationEdges(f.model().sources).find(e=>e.from==='a');
 f.write([{key:'edge',type:'change_preparation_link',id:e.id,collection:e.collection,expected_version:e.version,relation:'required'}]);
 assert.equal(f.model().derived.tasks.find(t=>t.id==='b').blocked_by[0],'a');
 assert.throws(()=>f.preview([{key:'cycle',type:'set_prerequisite',expected_version:0,required_task_id:'b',task_id:'a',data:{}}]),code('TASK_DEPENDENCY_CYCLE'));
 const html=detail(f.model(),'item','b',true).html;assert.match(html,/Обязательные задачи/);assert.match(html,/<details class="preparation-section preparation-next">/);assert.doesNotMatch(html,/Обязательные результаты/);
 assert.match(detail(f.model(),'item','d',true).html,/legacy-decision/);assert.doesNotMatch(detail(f.model(),'item','d',false).html,/data-route-action="legacy-decision"/);
});
test('completion rejects stale conditions, viewers and SQL failure atomically',async t=>{
 const f=await routeFixture(t),i=f.write([create('a'),create('b'),required('ab','a','b')]),c=completion(f,i.b.item);
 assert.throws(()=>f.preview([c],f.users.viewer),code('PLANNING_ACCESS_DENIED'));
 const p=f.preview([c]);f.write([f.change('items',i.a.item,'edit_item',{data:{note:'later'}})]);
 assert.throws(()=>f.apply(p),code('PREVIEW_STALE'));assert.throws(()=>f.preview([c]),code('VERSION_CONFLICT'));
 const fresh=f.preview([completion(f,i.b.item)]),before=fingerprint(f.model().sources);
 run(f.db,"CREATE TRIGGER fail_exception BEFORE INSERT ON planning_task_completion_exceptions BEGIN SELECT RAISE(ABORT,'test rollback'); END");
 assert.throws(()=>f.apply(fresh),/test rollback/);assert.equal(fingerprint(f.model().sources),before);
 run(f.db,'DROP TRIGGER fail_exception');f.apply(fresh);assert.equal(f.row('items',i.b.item).state,'done');
});
test('an option deep link returns to its original preparation choice for readers and editors',async t=>{
 const f=await routeFixture(t,{upgrade:false});oldItem(f.db,'d','decision');
 run(f.db,"INSERT INTO planning_options(id,item_id,label,sort_order) VALUES('x','d','Original',0)");
 upgradePlanningModel(f.db,f.users.editor,NOW);
 const model=f.model();
 for(const allowed of [false,true]){
  const option=detail(model,'option','x',allowed);
  assert.equal(option.appearance.label,'Вариант решения');
  assert.match(option.html,/data-id="item:d"/);
  assert.doesNotMatch(option.html,/Недоступная запись|decision:d/);
  const parent=detail(model,'item','d',allowed);
  assert.match(parent.html,/Original/);
  assert.equal(parent.html.includes('data-route-action="legacy-decision"'),allowed);
 }
});
test('legacy choice preview/apply/reopen preserves later place edits, notes and visibility by default',async t=>{
 const f=await routeFixture(t,{upgrade:false});oldItem(f.db,'d','decision');
 for(const id of ['x','y'])run(f.db,'INSERT INTO planning_options(id,item_id,label,sort_order) VALUES(?,?,?,0)',id,'d',id);
 run(f.db,"INSERT INTO planning_item_places(id,item_id,option_id,place_id,place_name,affects_visit,unselected_action) VALUES('lp','d','x','taipei-101','Tower',1,'hide')");
 upgradePlanningModel(f.db,f.users.editor,NOW);
 const command=(mode,option_id='x')=>f.change('items','d','resolve_legacy_decision',{mode,...(mode==='resolve'?{option_id}:{})});
 let p=f.preview([command('resolve','y')]);assert.equal(p.preview.decision_effects[0].effects[0].after.hidden,0);f.apply(p);assert.equal(f.row('items','d').selected_option_id,'y');
 f.write([command('reopen')]);f.write([command('resolve')]);
 assert.equal(one(f.db,'SELECT status_id FROM user_place_states WHERE user_id=? AND place_id=?',SHARED_USER,'taipei-101').status_id,'want');
 run(f.db,"UPDATE user_place_states SET status_id='visited',note='manual note',version=version+1 WHERE user_id=? AND place_id='taipei-101'",SHARED_USER);
 f.write([command('reopen')]);
 const state=one(f.db,"SELECT * FROM user_place_states WHERE user_id=? AND place_id='taipei-101'",SHARED_USER);assert.equal(state.status_id,'visited');assert.equal(state.note,'manual note');
 assert.equal(f.row('items','d').selected_option_id,null);assert.equal(all(f.db,"SELECT * FROM planning_events WHERE item_id='d' AND action='resolve'").length,2);
});
test('0020 migration preserves populated model3 records and legacy dependency rows',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'prep-migrations-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 for(const file of readdirSync('drizzle').filter(f=>f<'0020'))copyFileSync(join('drizzle',file),join(dir,file));
 const f=await routeFixture(t,{upgrade:false,migrations:dir});oldItem(f.db,'a');oldItem(f.db,'b');run(f.db,"INSERT INTO planning_dependencies VALUES('b','a')");upgradePlanningModel(f.db,f.users.editor,NOW);
 const before=all(f.db,'SELECT * FROM planning_items'),deps=all(f.db,'SELECT * FROM planning_dependencies');migrate(f.db,'drizzle');
 const after=all(f.db,'SELECT * FROM planning_items').map(({preparation_state_version,task_completion_key,...i})=>i);
 assert.deepEqual(after,before.map(i=>({...i})));assert.deepEqual(all(f.db,'SELECT * FROM planning_dependencies'),deps);assert.equal(f.model().sources.preparation_links.length,1);
 assert.deepEqual(all(f.db,'PRAGMA foreign_key_check'),[]);assert.equal(one(f.db,'PRAGMA integrity_check').integrity_check,'ok');
});
test('changing a required edge invalidates old exceptions; cancellation and archive can be excepted without false completion',async t=>{
 const f=await routeFixture(t),ids=f.write([create('a'),create('b'),required('ab','a','b')]),a=ids.a.item,b=ids.b.item;
 const initial=preparationEdges(f.model().sources)[0];
 f.write([{key:'soft',type:'change_preparation_link',id:initial.id,collection:initial.collection,expected_version:initial.version,relation:'order'}]);
 const change=relation=>{const e=preparationEdges(f.model().sources)[0];return {key:'edge',type:'change_preparation_link',id:e.id,collection:e.collection,expected_version:e.version,relation};};
 f.write([change('required')]);
 assert.throws(()=>f.preview([{key:'duplicate',type:'set_prerequisite',expected_version:0,task_id:b,required_task_id:a,data:{}}]),code('DUPLICATE_LINK'));
 f.write([f.change('items',a,'set_task_state',{state:'cancelled'})]);f.write([completion(f,b)]);
 assert.equal(f.row('items',a).state,'cancelled');assert(taskConditions(f.model().sources,b)[0].exception);
 f.write([change('order')]);f.write([change('required')]);assert.equal(taskConditions(f.model().sources,b)[0].exception,null);
 f.write([f.change('items',b,'set_task_state',{state:'open'})]);f.write([f.change('items',a,'archive_item')]);
 f.write([completion(f,b)]);assert(taskConditions(f.model().sources,b)[0].exception);assert(f.row('items',a).archived_at);
 const history=(await f.call('/api/planning/items/'+a+'/events')).data;
 assert(history.events.some(e=>e.payload?.changes?.some(c=>c.collection==='task_completion_exceptions')));
});
test('legacy decision is an explicit prerequisite, cannot be completed as a task, and working route places resist hiding',async t=>{
 const f=await routeFixture(t,{upgrade:false});oldItem(f.db,'d','decision');oldItem(f.db,'t');oldItem(f.db,'v','visit');
 for(const id of ['x','y'])run(f.db,'INSERT INTO planning_options(id,item_id,label,sort_order) VALUES(?,?,?,0)',id,'d',id);
 run(f.db,"INSERT INTO planning_item_places(id,item_id,option_id,place_id,place_name,affects_visit,unselected_action) VALUES('lp','d','x','taipei-101','Tower',1,'hide')");
 run(f.db,"INSERT INTO planning_item_places(id,item_id,place_id,place_name,affects_visit,unselected_action) VALUES('vp','v','taipei-101','Tower',0,'keep')");
 run(f.db,"INSERT INTO planning_dependencies VALUES('t','d')");upgradePlanningModel(f.db,f.users.editor,NOW);
 const e=preparationEdges(f.model().sources)[0];f.write([{key:'e',type:'change_preparation_link',id:e.id,collection:e.collection,expected_version:e.version,relation:'required'}]);
 assert.throws(()=>f.preview([completion(f,'t',{d:'complete_source'})]),code('TASK_NOT_OPEN'));
 const command=f.change('items','d','resolve_legacy_decision',{mode:'resolve',option_id:'y',alternatives:{'taipei-101':'hide'}}),p=f.preview([command]);
 assert.equal(p.preview.decision_effects[0].effects[0].after.hidden,0);assert(p.preview.decision_effects[0].warnings.length);f.apply(p);
 assert.equal(f.model().derived.tasks.find(t=>t.id==='t').blocked_by.length,0);
 f.write([f.change('items','d','resolve_legacy_decision',{mode:'reopen'})]);assert.equal(f.model().derived.tasks.find(t=>t.id==='t').blocked_by.length,1);
});

test('only a real change of role can proceed, with one summary of the affected pair',async t=>{
 const f=await routeFixture(t),ids=f.write([create('a'),create('b'),required('ab','a','b')]);
 const m=f.model(),[edge]=taskConditions(m.sources,ids.b.item);
 let form;
 const editors=createPreparationEditors({getModel:()=>m,showForm:(title,html,submit,options)=>{form=options;}});
 editors.handle('preparation-link',edge.collection+':'+edge.id);
 const changed=value=>form.hasChanges({elements:{relation:{value}}});
 assert.equal(changed('required'),false);
 assert.equal(changed('order'),true);
 const {html}=preparationPreview([{type:'change_preparation_link',collection:edge.collection,id:edge.id,relation:'order'}],m.sources);
 assert.match(html,/Обязательная задача → Связь по порядку/);
 assert.equal((html.match(/class="preparation-flow"/g)||[]).length,1);
 const result=preparationPreview([completion(f,ids.b.item,{[ids.a.item]:'complete_source'})],m.sources);
 assert.deepEqual(result.completedTasks,new Set([ids.a.item,ids.b.item]));
 assert.deepEqual(preparationPreview([completion(f,ids.b.item)],m.sources).completedTasks,new Set([ids.b.item]));
});

for(const kind of ['stay','ticket'])test('a dependent task cannot choose a '+kind+' outcome',async t=>{
 const f=await routeFixture(t);
 let source;
 if(kind==='stay'){
  const ids=routeUIScenario(f),segment={start:'2035-01-04',end:'2035-01-07'};
  f.write(stayPlan(f.model(),f.row('placements',ids.hotel.placement),{...segment,end:'2035-01-06',segment}).commands);
  source=f.model().sources.service_tasks.find(l=>l.stay_followup_json).task_id;
 }else{
  const ids=manualRouteDemoScenario(f);
  f.write([f.change('decisions',ids.morningChoice.decision,'choose_working',{option_id:ids.workshops.option,manual_route:true})]);
  source=f.model().sources.service_tasks.find(l=>l.service_id===ids.museumTicket.service&&l.action==='review').task_id;
 }
 const next=f.write([create('budget'),{...required('link','source','budget'),required_task_id:source}]).budget.item;
 const before=f.model(),services=before.sources.services;
 let content;
 const editor=createPreparationEditors({getModel:()=>before,showForm:(title,html)=>{content=html;}});
 editor.handle('complete-preparation',next);
 assert.doesNotMatch(content,/complete_source/);
 assert.ok(content.includes('data-id="item:'+source+'"'));
 assert.throws(()=>f.preview([completion(f,next,{[source]:'complete_source'})]),code('TASK_OUTCOME_REQUIRED'));
 assert.equal(f.row('items',next).state,'open');
 f.write([completion(f,next)]);
 assert.equal(f.row('items',source).state,'open');
 assert.deepEqual(f.model().sources.services,services);
});

test('completion requires a deliberate answer to each unsatisfied condition, separately from dirty state',async t=>{
 const f=await routeFixture(t),ids=f.write([create('a'),create('b'),create('c'),required('ac','a','c'),required('bc','b','c')]);
 const editor=()=>{
  let ui;
  createPreparationEditors({getModel:()=>f.model(),showForm:(title,html,submit,options)=>{ui={html,...options};}})
   .handle('complete-preparation',ids.c.item);
  return ui;
 };
 const ui=editor(),answers=(...values)=>({elements:Object.fromEntries(values.map((value,n)=>['condition_'+n,{value}]))});
 assert.equal((ui.html.match(/<option value="" selected>Выберите действие/g)||[]).length,2);
 assert.doesNotMatch(ui.html,/value="keep_open_once" selected/);
 assert.equal(ui.hasChanges(answers('','')),false);
 assert.equal(ui.hasChanges(answers('keep_open_once','')),true);
 assert.equal(ui.canSubmit(answers('keep_open_once','')),false);
 assert.equal(ui.canSubmit(answers('complete_source','soften_link')),true);
 assert.equal(ui.canSubmit(answers('','soften_link')),false);
 f.write([completion(f,ids.a.item)]);
 assert.equal(editor().canSubmit(answers('keep_open_once')),true);
 f.write([completion(f,ids.b.item)]);
 assert.equal(editor().canSubmit(answers()),true);
});
