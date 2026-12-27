import test from 'node:test';
import assert from 'node:assert/strict';
import {routeFixture,ref} from './route-ui-fixture.mjs';
import {routeDayGroups,calendarFacts,placementDays} from '../public/route-planning-model.js';
import {placementCard} from '../public/route-planning-view.js';
import {detail} from '../public/route-planning-details.js';
import {planRouteDrop} from '../public/route-drop-plan.js';
import {compactWhen} from '../public/route-time.js';

async function flight(t){
 const f=await routeFixture(t);
 const {trip}=f.write([
  {key:'trip',type:'create_item',data:{kind:'transport',title:'Ночной перелёт'}},
  {key:'time',type:'upsert_placement',id:ref('trip','placement'),expected_version:1,data:{
   precision:'exact',starts_at:'2035-01-19T19:30:00Z',ends_at:'2035-01-20T05:15:00Z',
   start_timezone:'Europe/Moscow',end_timezone:'Asia/Taipei'}},
  ...['arrival','departure'].map(role=>({key:role,type:'link_place',expected_version:0,placement_id:ref('trip','placement'),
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
  for(const day of [p.date_start,p.date_end]){
   assert.equal(calendarFacts(model,day,{search}).count,expected,search);
   assert.equal(groups.get(day)?.length||0,expected,search);
  }
  if(expected)assert.equal(groups.get(p.date_end)[0].startsAt,p.ends_at);
 }
});

test('both local dates of a date-line crossing are reachable, regardless of selected day',async t=>{
 const {model,p,item}=await flight(t);
 Object.assign(p,{date_start:'2035-01-23',date_end:'2035-01-22',start_timezone:'Asia/Taipei',end_timezone:'Pacific/Honolulu',
  starts_at:'2035-01-22T16:30:00Z',ends_at:'2035-01-23T00:00:00Z'});
 assert.deepEqual(placementDays(p,item),[p.date_end,p.date_start]);
 for(const focusDay of [p.date_end,p.date_start,'2035-01-01']){
  const grouped=new Map(routeDayGroups(model,p.scope_id,{focusDay}));
  for(const day of [p.date_start,p.date_end]){
   assert.equal(calendarFacts(model,day).count,1);
   assert.deepEqual(grouped.get(day).map(e=>e.row.id),[p.id]);
  }
 }
 const moved=planRouteDrop(model,p,{day:'2035-01-26',calendar:true}).preview;
 assert.equal(moved.date_end,'2035-01-25');
 assert.equal(moved.intended_duration_minutes,450);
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
