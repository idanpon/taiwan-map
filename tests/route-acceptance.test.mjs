import test from 'node:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {seedRouteDemo} from '../scripts/route-demo.mjs';
import assert from 'node:assert/strict';
import {routeFixture} from './route-ui-fixture.mjs';
import {routeUIScenario,manualRouteDemoScenario} from './route-ui-scenario.mjs';
import {routeHtml} from '../public/route-planning-view.js';
import {itinerary,printItinerary} from '../public/route-print.js';
import {viewedModel} from '../public/route-planning-model.js';
import {serviceDates} from '../public/route-ticket-summary.js';
import {derivePlanning} from '../public/planning-projection.js';
import {purchaseDestinations} from '../public/route-attachments.js';
import {detail,registry} from '../public/route-planning-details.js';
import {acknowledgementGroups,changeSummary} from '../public/route-change-summary.js';
import {createItemCommands} from '../public/route-planning-forms.js';
import {localReminder} from '../public/planning-reminders-ui.js';

test('late purchase files only offer current tickets from this task',()=>{
 const s={items:[{id:'paid',state:'done'}],services:['confirmed','confirmed','superseded','cancelled'].map((state,i)=>({state,id:String(i),purchased_for_task_id:'paid'}))};
 s.services.push({...s.services[0],id:'unused',route_disposition:'unused'},{...s.services[0],id:'other',purchased_for_task_id:'older'});
 assert.deepEqual(purchaseDestinations(s,'paid').map(v=>v.id),['0','1']);
 s.items[0].state='open';
 assert.deepEqual(purchaseDestinations(s,'paid'),[]);
});

test('registry shows real nights, preserves titles and keeps undated orders last',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f);
 manualRouteDemoScenario(f);
 const m=f.model(),s=m.sources,v=s.services.find(v=>v.id===ids.hotelService.service);
 v.cancelled_nights_json='["2035-01-06"]';
 m.derived=derivePlanning(s,m.evaluated_at);
 assert.match(serviceDates(m,v),/Забронировано 4–6 января · Нужна бронь 6–7 января/);
 const p=m.derived.needs.find(n=>n.id===ids.hotelNeed.need).targets[0].placement_id;
 assert.match(detail(m,'placement',p,true).html,/Номер 4–7 января[\s\S]*Забронировано 4–6 января · Нужна бронь 6–7 января/);
 assert.equal(detail(m,'service',v.id,true).title,'Номер 4–7 января');
 s.bookings.unshift({id:'empty',provider_name:'Нет позиций'});
 assert.match(registry(m),/Номер 4–7 января[\s\S]*Музей изящных искусств[\s\S]*Нет позиций/);
 const ticket=s.services.find(v=>v.id===ids.ticket.service);
 ticket.capacity_units=1;
 assert.doesNotMatch(detail(m,'service',ticket.id,true).html,/split-service/);
 assert.match(serviceDates(m,{...ticket,validity:'unknown'}),/^По плану/);
});

test('changing the working hotel groups only matching keys and keeps the separate blocker',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),m=f.model(),s=structuredClone(m.sources);
 const p=f.preview([f.change('decisions',ids.decision.decision,'choose_working',{option_id:ids.early.option,manual_route:true})]).preview;
 for(const c of p.changes){
  const rows=s[c.collection],i=rows.findIndex(r=>r.id===c.id);
  if(i<0)rows.push(c.after);else rows[i]=c.after;
 }
 const groups=acknowledgementGroups(p,s);
 const result=changeSummary(p,s,m,groups);
 assert.equal(groups[0].keys.length,2);
 assert.equal(result.bookings.length,0);
 assert.match(result.combined.get(groups[0]),/6–7 января[\s\S]*Подходит для варианта 1[\s\S]*placement:[\s\S]*service:/);
 p.issues.find(i=>i.code==='PIN_MISMATCH').blocking=true;
 assert.equal(changeSummary(p,s,m,groups).combined.size,0);
});

test('new visit shows one card with a chosen place, never exposes notes in summary',async t=>{
 const f=await routeFixture(t),m=f.model(),s=m.sources;
 const p=f.preview(createItemCommands({kind:'visit',title:'Прогулка <у реки>',precision:'unscheduled',place_id:s.places[0].id,note:'Личная заметка'})).preview;
 const after={...s};
 for(const c of p.changes)if(!c.before)after[c.collection]=[...after[c.collection],c.after];
 const html=changeSummary(p,after,m).html;
 assert.equal(html.match(/route-change-summary/g).length,1);
 assert.ok(html.includes(s.places[0].name));
 assert.match(html,/Прогулка &lt;у реки&gt;/);
 assert.doesNotMatch(html,/Личная заметка/);
});

test('reminder distinguishes both clocks including a midnight crossing, never overrides the task zone',()=>{
 const item={kind:'visit',start_timezone:'Asia/Taipei',starts_at:'2035-01-04T09:00:00Z'};
 const point={at:Date.parse('2035-01-04T08:45:00Z'),day:'2035-01-04',zone:'Europe/Moscow'};
 assert.equal(localReminder(item,point,15),'16:45 · Тайбэй, за 15 минут до начала');
 assert.equal(localReminder({...item,kind:'task'},point,15),'');
 assert.equal(localReminder(item,{...point,zone:item.start_timezone},15),'');
 assert.match(localReminder(item,{...point,at:Date.parse('2035-01-04T17:00:00Z')},15),/5 янв.*01:00/);
});

test('print uses the working branch regardless of viewed tab and exposes only itinerary fields',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f);
 manualRouteDemoScenario(f);
 const m=f.model(),s=m.sources;
 s.items.find(i=>i.id===ids.tower.item).note='SECRET';
 s.items.find(i=>i.id===ids.walk.item).description='SECRET';
 s.documents.push({title:'SECRET'});
 s.items.find(i=>i.id===ids.lunch.item).title='Обед <в парке>';
 const html=printItinerary(m);
 const data=itinerary(m);
 assert.deepEqual(itinerary(viewedModel(m,{[ids.decision.decision]:ids.early.option})),data);
 assert.doesNotMatch(JSON.stringify(data),/SECRET|DEMO-|Купить билеты|напоминани/);
 for(const allowed of [true,false]){
  const page=routeHtml(m,{focusDay:'2035-01-04',search:'101',allowed});
  assert.match(page,/data-route-action="export-route"[^>]*><svg[^]*?Рабочий маршрут в PDF/);
 }
 assert.equal(printItinerary(viewedModel(m,{[ids.decision.decision]:ids.early.option})),html);
 assert.match(html,/Обед &lt;в парке&gt;/);
 assert.match(html,/7 янв[^<]*<\/h2><article><strong>Жильё[^<]*<\/strong><span>Выезд/);
 assert.doesNotMatch(html,/SECRET|DEMO-|Купить билеты|напоминани/);
});

test('demo search separates lodging and Taipei 101 without losing confirmed nights',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'trip-search-'));
 t.after(()=>rmSync(dir,{recursive:true}));
 const {model}=await seedRouteDemo(dir);
 const search=q=>routeHtml(model,{focusDay:'2035-01-04',search:q});
 assert.match(search('101'),/Прогулка по Синьи/);
 assert.doesNotMatch(search('101'),/data-kind="stay"/);
 assert.match(search('Отель у реки'),/data-kind="stay"/);
 const coverage=model.derived.housing_coverage;
 assert.deepEqual(coverage.map(r=>r.night).sort(),[4,5,6,18,19,20,21,22].map(d=>'2035-01-'+String(d).padStart(2,'0')));
 assert.ok(coverage.every(r=>model.sources.places.some(p=>p.id===r.place_id&&p.category_id==='lodging')));
});
