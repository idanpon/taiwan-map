import test from 'node:test';
import assert from 'node:assert/strict';
import {routeFixture} from './route-ui-fixture.mjs';
import {routeUIScenario} from './route-ui-scenario.mjs';
import {calendarDeadlines} from '../public/route-planning-model.js';
import {routeHtml,deadlineTaskList} from '../public/route-planning-view.js';

const day='2035-01-04',next='2035-01-05';
const task=(f,title)=>f.write([{key:'t',type:'create_item',data:{kind:'task',title}}]).t.item;
const deadline=(f,task_id,fields)=>f.write([{key:'d',type:'set_deadline',expected_version:0,
 data:{task_id,kind:'target',mode:'manual',origin:'manual',timezone:'Asia/Taipei',...fields}}]).d.link;
const render=(m,options)=>routeHtml(m,{focusDay:day,today:day,...options});
const button=(html,date)=>html.match(new RegExp('<button [^>]+data-drop-day="'+date+'"[^>]*>[^]*?</button>'))[0];

test('one corner groups open tasks in the target zone, independently of points, housing and supplier dates',async t=>{
 const f=await routeFixture(t);routeUIScenario(f);
 assert.equal(calendarDeadlines(f.model()).size,0);
 const untimed=task(f,'Без времени'),late=task(f,'Вечер'),early=task(f,'Утро');
 deadline(f,untimed,{local_date:day});
 deadline(f,late,{at:'2035-01-04T10:00:00.000Z'});
 deadline(f,early,{at:'2035-01-03T17:00:00.000Z'});
 const m=f.model(),days=calendarDeadlines(m);
 assert.equal(days.size,1);
 assert.deepEqual(days.get(day).map(t=>t.id),[early,late,untimed]);
 const html=render(m),cell=button(html,day);
 assert.match(cell,/data-route-day-count="3".*data-night.*data-deadline-count="3"/);
 assert.equal(cell.match(/class="route-deadline-corner"/g).length,1);
 assert.match(cell,/задач со сроком в этот день — 3/);
 assert.equal(html.match(/Сроки · 3/g).length,1);
 const list=deadlineTaskList(m,day);
 assert.match(list,/Утро[^]*01:00 · Тайбэй[^]*Вечер[^]*18:00 · Тайбэй[^]*Без времени/);
 assert.doesNotMatch(list,/2035/);
 assert.match(button(render(m,{kind:'transport'}),day),/data-deadline-count="3"/);
 assert.match(button(render(m,{search:'Утро'}),day),/data-deadline-count="1"/);
 assert.match(button(render(m,{state:'done'}),day),/data-deadline-count="3"/);
 assert.doesNotMatch(button(render(m,{prepState:'done'}),day),/data-deadline-count/);
 assert.equal(deadlineTaskList(m,day,{state:'cancelled'}),list);
 assert.doesNotMatch(deadlineTaskList(m,day,{prepState:'cancelled'}),/Без времени/);
});

test('moving and completing the last task updates empty days and the count',async t=>{
 const f=await routeFixture(t),id=task(f,'Встреча'),d=deadline(f,id,{local_date:day});
 assert.match(button(render(f.model()),day),/data-deadline-count="1"/);
 f.write([f.change('deadlines',d,'set_deadline',{data:{local_date:next}})]);
 const html=render(f.model(),{focusDay:next});
 assert.doesNotMatch(button(html,day),/data-deadline-count/);
 assert.match(button(html,next),/data-deadline-count="1"/);
 assert.match(html,/Сроки · 1/);
 f.write([f.change('items',id,'set_task_state',{state:'done'})]);
 assert.doesNotMatch(render(f.model(),{focusDay:next}),/route-deadline-corner|Сроки · 1/);
});

test('browsing another option leaves markers unchanged until the working route changes',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),id=task(f,'Нужна только для раннего переезда');
 const scope_id=f.model().sources.scopes.find(s=>s.option_id===ids.early.option).id;
 f.write([f.change('items',id,'set_task_scope',{scope_id})]);
 deadline(f,id,{local_date:day});
 const decision=ids.decision.decision;
 assert.doesNotMatch(render(f.model(),{choices:{[decision]:ids.early.option}}),/route-deadline-corner/);
 f.write([f.change('decisions',decision,'choose_working',{option_id:ids.early.option})]);
 assert.match(button(render(f.model()),day),/data-deadline-count="1"/);
});

test('route and preparation states are independent, including all tasks and shared search',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f);
 const open=task(f,'Обед открытый'),done=task(f,'Обед готовый'),cancelled=task(f,'Обед отменённый');
 task(f,'Другой запрос');
 deadline(f,open,{local_date:day});
 f.write([f.change('items',ids.lunch.item,'set_route_state',{state:'cancelled'})]);
 f.write([f.change('items',done,'set_task_state',{state:'done'})]);
 f.write([f.change('items',cancelled,'set_task_state',{state:'cancelled'})]);
 const m=f.model();
 function check(prepState,expected){
  const html=render(m,{kind:'visit',state:'cancelled',search:'Обед',prepState});
  assert.match(html,/value="cancelled" selected>Пропущено/);
  assert.match(html,/Обед перед прогулкой/);
  assert.doesNotMatch(html,/Другой запрос/);
  assert.ok(html.includes('Подготовка · '+expected.length+'<'));
  for(const id of [open,done,cancelled])assert.equal(html.includes('data-id="item:'+id+'"'),expected.includes(id));
  assert.equal(button(html,day).includes('data-deadline-count'),expected.includes(open));
 }
 check(undefined,[open]);
 check('',[open,done,cancelled]);
 check('done',[done]);
 check('cancelled',[cancelled]);
});
