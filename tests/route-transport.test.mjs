import {escapeHtml} from '../public/client-runtime.js';
import {planningPlaceSummary} from '../public/planning-links.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {routeFixture,ref} from './route-ui-fixture.mjs';
import {routeDayGroups,calendarFacts,placementDays,preparationRows,ticketRequirements} from '../public/route-planning-model.js';
import {placementCard} from '../public/route-planning-view.js';
import {detail} from '../public/route-planning-details.js';
import {planRouteDrop} from '../public/route-drop-plan.js';
import {compactWhen} from '../public/route-time.js';

async function flight(t,{endpoints=true}={}){
 const f=await routeFixture(t);
 const {trip}=f.write([
  {key:'trip',type:'create_item',data:{kind:'transport',title:'Ночной перелёт'}},
  {key:'time',type:'upsert_placement',id:ref('trip','placement'),expected_version:1,data:{
   precision:'exact',starts_at:'2035-01-19T19:30:00Z',ends_at:'2035-01-20T05:15:00Z',
   start_timezone:'Europe/Moscow',end_timezone:'Asia/Taipei'}},
  ...(endpoints?['arrival','departure']:[]).map(role=>({key:role,type:'link_place',expected_version:0,placement_id:ref('trip','placement'),
   data:{role,label_snapshot:role==='arrival'?'Тайбэй':'Москва'}}))
 ]);
 const model=f.model(),s=model.sources,p=s.placements.find(p=>p.id===trip.placement),item=s.items.find(i=>i.id===trip.item);
 item.transport_json=JSON.stringify({mode:'plane',service_number:'QA 173',departure_details:'Терминал С',arrival_details:'Стойка 5',stops:['Гонконг','<вторая>']});
 return {model,s,p,item,f};
}

test('flight information follows endpoint roles and the same search applies to calendar and agenda',async t=>{
 const {model,s,p}=await flight(t);
 s.placement_places.sort((a,b)=>a.role.localeCompare(b.role));
 s.placement_places.unshift({placement_id:p.id,selection:'candidate',role:'departure',label_snapshot:'Запасной'});
 const card=placementCard(model,p);
 assert.match(card,/QA 173 · Москва → Тайбэй/);
 assert.doesNotMatch(card,/Запасной|Стойка/);
 const html=detail(model,'placement',p.id,false).html;
 assert.match(html,/Гонконг → &lt;вторая&gt;/);
 assert.doesNotMatch(html,/unlink-place|<вторая>/);
 for(const search of ['173','терминал с','ГОНКОНГ','стойка 5','самолёт','Тайбэй','Москва','Запасной']){
  const expected=search==='Запасной'?0:1;
  const groups=new Map(routeDayGroups(model,p.scope_id,{search,focusDay:p.date_end}));
  assert.equal(calendarFacts(model,p.date_start,{search}).count,expected,search);
  assert.equal(groups.get(p.date_start)?.length||0,expected,search);
  assert.equal(calendarFacts(model,p.date_end,{search}).count,0,search);
  assert.deepEqual(groups.get(p.date_end),[],search);
  if(expected)assert.equal(groups.get(p.date_start)[0].startsAt,p.starts_at);
 }
});

test('a date-line crossing only appears on its local departure day, regardless of selected day',async t=>{
 const {model,p,item}=await flight(t);
 Object.assign(p,{date_start:'2035-01-23',date_end:'2035-01-22',start_timezone:'Asia/Taipei',end_timezone:'Pacific/Honolulu',
  starts_at:'2035-01-22T16:30:00Z',ends_at:'2035-01-23T00:00:00Z'});
 assert.deepEqual(placementDays(p,item),[p.date_start]);
 assert.equal(calendarFacts(model,p.date_start).count,1);
 assert.equal(calendarFacts(model,p.date_end).count,0);
 assert.match(placementCard(model,p),/23 янв.*00:30.*22 янв.*14:00/);
 for(const focusDay of [p.date_end,p.date_start,'2035-01-01']){
  const grouped=new Map(routeDayGroups(model,p.scope_id,{focusDay}));
  assert.deepEqual(grouped.get(p.date_start).map(e=>e.row.id),[p.id]);
  assert.equal(grouped.get(p.date_end)?.length||0,0);
 }
 const moved=planRouteDrop(model,p,{day:'2035-01-26',calendar:true}).preview;
 assert.equal(moved.date_end,'2035-01-25');
 assert.equal(moved.intended_duration_minutes,450);
});

test('an overnight arrival keeps its time and blocks overlap without a second card',async t=>{
 const {model,p,item}=await flight(t);
 const later={...p,id:'later',date_start:p.date_end,date_end:p.date_end,starts_at:'2035-01-20T07:00:00Z',ends_at:'2035-01-20T08:00:00Z',
  start_timezone:'Asia/Taipei',intended_duration_minutes:60,item_id:'ferry'};
 model.sources.items.push({...item,id:'ferry',title:'Паром'});
 model.sources.placements.push(later);
 const groups=new Map(routeDayGroups(model,p.scope_id,{focusDay:p.date_end}));
 assert.deepEqual(groups.get(p.date_end).map(e=>e.row.id),[later.id]);
 assert.equal(calendarFacts(model,p.date_end).count,1);
 assert.match(placementCard(model,p),/19 янв.*22:30.*20 янв.*13:15/);
 const early={...later,starts_at:'2035-01-21T02:00:00Z',ends_at:'2035-01-21T03:00:00Z',date_start:'2035-01-21',date_end:'2035-01-21'};
 assert.equal(planRouteDrop(model,early,{day:p.date_end}).status,'blocked');
});

test('a ticket follows the departure day while an explicit task deadline stays on arrival day',async t=>{
 const {p,f}=await flight(t);
 const {task}=f.write([
  {key:'need',type:'create_need',data:{kind:'transport',label:'Билет на рейс',required_units:1,unit_type:'person'}},
  {key:'target',type:'set_need_target',expected_version:0,need_id:ref('need','need'),placement_id:p.id,data:{}},
  {key:'task',type:'ensure_preparation',need_id:ref('need','need'),expected_version:1,purchase:true,data:{title:'Купить билет'}}
 ]);
 const model=f.model();
 model.derived.deadlines.push({task_id:task.item,local_date:p.date_end});
 for(const rows of [ticketRequirements,preparationRows]){
  assert.equal(rows(model,{mode:'linked_day',day:p.date_start}).length,1);
  assert.equal(rows(model,{mode:'linked_day',day:p.date_end}).length,0);
 }
 assert.deepEqual(preparationRows(model,{mode:'scheduled_day',day:p.date_end}).map(t=>t.id),[task.item]);
});

test('missing departure and multi-day journeys have at most one display day',async t=>{
 const {model,p,item}=await flight(t);
 const end=p.date_end;
 Object.assign(p,{date_end:'2035-01-22',ends_at:null});
 assert.deepEqual(placementDays(p,item),[p.date_start]);
 assert.equal(calendarFacts(model,end).count,0);
 Object.assign(p,{date_start:null,starts_at:null});
 assert.deepEqual(placementDays(p,item),[p.date_end]);
 assert.equal(calendarFacts(model,p.date_end).count,1);
 p.date_end=null;
 assert.deepEqual(placementDays(p,item),[]);
 assert.deepEqual(new Map(routeDayGroups(model,p.scope_id,{focusDay:end})).get('9999').map(e=>e.row.id),[p.id]);
});

test('moving an overnight flight by calendar preserves airport clocks and elapsed time after save',async t=>{
 const {model,p,f}=await flight(t);
 const fit=planRouteDrop(model,p,{day:'2035-01-26',calendar:true},{changes:[{at:0,zone:'Asia/Taipei'}]});
 assert.equal(fit.status,'fits');
 f.write([f.change('placements',p.id,'upsert_placement',{data:fit.preview,manual_route:true})]);
 const moved=f.row('placements',p.id);
 assert.deepEqual([moved.date_start,moved.date_end,moved.start_timezone,moved.end_timezone,moved.intended_duration_minutes],
  ['2035-01-26','2035-01-27','Europe/Moscow','Asia/Taipei',585]);
 assert.match(compactWhen(moved),/22:30.*13:15/);
});

test('calendar drop checks actual time even when a neighbour uses another local date',async t=>{
 const {model,p,f}=await flight(t);
 f.write([
  {key:'other',type:'create_item',data:{kind:'visit',title:'Встреча'}},
  {key:'time',type:'upsert_placement',id:ref('other','placement'),expected_version:1,data:{
   precision:'exact',starts_at:'2035-01-26T20:00:00Z',ends_at:'2035-01-26T20:30:00Z',
   start_timezone:'Asia/Taipei',end_timezone:'Asia/Taipei'}}
 ]);
 model.sources=f.model().sources;
 assert.equal(planRouteDrop(model,p,{day:'2035-01-26',calendar:true}).status,'blocked');
});

test('estimated duration cannot overwrite a ferry arrival known only to the day',async t=>{
 const {model,p}=await flight(t);
 Object.assign(p,{ends_at:null,precision:'approximate',end_timezone:'Europe/Moscow',intended_duration_minutes:30});
 const {preview}=planRouteDrop(model,p,{day:'2035-01-26',calendar:true});
 assert.equal(preview.ends_at,null);
 assert.equal(preview.date_end,'2035-01-27');
});

test('partial timetable retains the local date without inventing a missing time',()=>{
 const partial={precision:'approximate',date_start:'2035-01-21',date_end:'2035-01-22',start_timezone:'Asia/Taipei',end_timezone:'Asia/Taipei'};
 assert.match(compactWhen({...partial,starts_at:'2035-01-21T14:00:00Z'},{transport:true}),/21 янв.*22:00.*→ 22 янв.*время уточняется/);
 assert.match(compactWhen({...partial,ends_at:'2035-01-22T09:45:00Z'},{transport:true}),/21 янв.*время уточняется.*→ 22 янв.*17:45/);
});

test('transport documents follow the matching endpoints only, even when other places are linked',async t=>{
 const {p,f}=await flight(t,{endpoints:false});
 const timetable={starts_at:p.starts_at,ends_at:p.ends_at,start_timezone:p.start_timezone,end_timezone:p.end_timezone};
 const endpoints=[['departure','chimei'],['arrival','taipei-101']];
 f.write([
  {key:'need',type:'create_need',data:{kind:'transport',label:'Билет',required_units:1,unit_type:'person'}},
  {key:'target',type:'set_need_target',expected_version:0,need_id:ref('need','need'),placement_id:p.id,data:{}},
  {key:'order',type:'record_booking',data:{}},
  {key:'ride',type:'add_service',booking_id:ref('order','booking'),data:{kind:'transport',state:'confirmed',title:'Рейс',
   validity:'exact_interval',...timetable,capacity_units:1,unit_type:'person'}},
  ...endpoints.flatMap(([role,place_id])=>[
   {key:role,type:'link_place',expected_version:0,placement_id:p.id,data:{role,place_id,selection:'chosen'}},
   {key:role+'Service',type:'set_service_place',expected_version:0,service_id:ref('ride','service'),data:{role,place_id}}
  ]),
  {key:'extra',type:'link_place',expected_version:0,placement_id:p.id,data:{role:'reference',place_id:'daan-park',selection:'chosen'}},
  {key:'bind',type:'set_need_service',expected_version:0,service_id:ref('ride','service'),need_id:ref('need','need'),data:{allocated_units:1}},
  {key:'doc',type:'create_document',data:{kind:'link',external_url:'https://example.test/flight',title:'Маршрутная квитанция'}},
  {key:'file',type:'attach_document',expected_version:0,document_id:ref('doc','document'),booking_id:ref('order','booking')}
 ]);
 const model=f.model(),summary=id=>planningPlaceSummary(model,id,escapeHtml);
 assert.match(detail(model,'placement',p.id,false).html,/example.test\/flight/);
 for(const [,place] of endpoints)assert.match(summary(place),/example.test\/flight/);
 assert.doesNotMatch(summary('daan-park'),/example.test\/flight/);
 model.sources.service_places.find(l=>l.role==='arrival').role='departure';
 assert.doesNotMatch(summary('taipei-101'),/example.test\/flight/);
});
