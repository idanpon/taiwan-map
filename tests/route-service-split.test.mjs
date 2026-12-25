import test from 'node:test';
import assert from 'node:assert/strict';
import {routeFixture,ref} from './route-ui-fixture.mjs';
import {routeUIScenario} from './route-ui-scenario.mjs';
import {splitOptions,splitEditor} from '../public/route-service-split.js';
import {changeSummary} from '../public/route-change-summary.js';

test('Только выполнимые способы разделения, у каждой части остаётся хотя бы одна действующая ночь',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),s=f.model().sources;
 const ticket=f.row('services',ids.ticket.service),hotel=f.row('services',ids.hotelService.service);
 for(const attrs of [{capacity_units:null},{capacity_units:1},{state:'superseded'}]){
  const item={...ticket,...attrs};
  assert.ok(!splitOptions(s,item).mode&&splitOptions(s,item).hint);
  assert.throws(()=>splitEditor(s,item));
 }
 const {html,build}=splitEditor(s,hotel);
 assert.doesNotMatch(html,/name="first_units"|name="connection_place"/);
 assert.throws(()=>build({mode:'capacity',first_units:'1'}),/изменились/);
 for(const split_date of ['','2035-01-04','2035-01-07'])
  assert.throws(()=>build({mode:'nights',split_date}),/между заселением и выездом/);
 assert.equal(build({mode:'nights',split_date:'2035-01-05'}).parts[1].date_end,'2035-01-07');
 const partial={...hotel,cancelled_nights_json:'["2035-01-04","2035-01-06"]'};
 assert.equal(splitOptions(s,partial).mode,undefined);
});

test('Пересадка требует обоих мест и времени внутри поездки с учётом пояса',()=>{
 const trip={id:'flight',kind:'transport',state:'confirmed',validity:'exact_interval',title:'Тайбэй — Токио',
  start_timezone:'Asia/Taipei',end_timezone:'Asia/Tokyo',starts_at:'2035-01-11T15:45:00.000Z',ends_at:'2035-01-11T18:55:00.000Z'};
 const s={service_places:[],booking_documents:[],need_services:[]};
 assert.equal(splitOptions(s,trip).mode,undefined);
 for(const role of ['departure','arrival'])s.service_places.push({role,service_id:trip.id,place_id:role});
 const {build}=splitEditor(s,trip,()=>'');
 const data={mode:'segments',connection_timezone:'Asia/Taipei',connection_place:'connection',
  connection_arrival:'2035-01-12T00:35',connection_departure:'2035-01-12T01:50'};
 for(const patch of [{connection_place:''},{connection_arrival:''},{connection_arrival:'2035-01-11T23:45'},
  {connection_arrival:'2035-01-12T02:00'},{connection_departure:'2035-01-12T02:55'}])
  assert.throws(()=>build({...data,...patch}),/пересадк/i);
 const [first,second]=build(data).parts;
 assert.equal(first.ends_at,'2035-01-11T16:35:00.000Z');
 assert.equal(second.starts_at,'2035-01-11T17:50:00.000Z');
 assert.deepEqual([first,second].flatMap(p=>p.places.map(l=>l.place_id)),['departure','connection','connection','arrival']);
});

test('Разделение двух билетов учитывает количество и показывает только теряемые связи до сохранения',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),id=ids.ticket.service,need=ids.ticketNeed.need;
 const {booking_id}=f.row('services',id);
 const {file}=f.write([
  {key:'file',type:'create_document',data:{kind:'link',title:'Пропуск <вечер>',external_url:'https://example.com/entry'}},
  {key:'attach',type:'attach_document',expected_version:0,document_id:ref('file','document'),booking_id,service_id:id}
 ]);
 const before=f.model(),{build}=splitEditor(before.sources,f.row('services',id));
 const data={mode:'capacity',first_units:'1'};
 for(const first_units of ['0','2','1.5'])assert.throws(()=>build({...data,first_units}),/в каждой части/i);
 assert.throws(()=>build({...data,['need0_'+need]:'on',['units0_'+need]:'2'}),/Часть 1/);
 const preview=values=>f.preview([f.change('services',id,'split_service',build(values))]);
 const omitted=preview(data);
 const missing=changeSummary(omitted.preview,before.sources,before).html;
 assert.match(missing,/Не перейдут ни в одну часть/);
 assert.match(missing,/Пропуск &lt;вечер&gt;/);
 assert.doesNotMatch(missing,/<вечер>/);
 assert.match(missing,/Билеты на смотровую/);
 const draft=preview({...data,['need0_'+need]:'on',['units0_'+need]:'1',['need1_'+need]:'on',['units1_'+need]:'1',['doc1_'+file.document]:'on'});
 f.apply(draft);
 const s=f.model().sources,parts=draft.preview.resolved_ids.change;
 const html=changeSummary(draft.preview,s,before).html;
 assert.doesNotMatch(html,/Не перейдут ни в одну часть/);
 assert.match(html,/Часть 1 · Смотровая[\s\S]*Часть 2 · Смотровая[\s\S]*Пропуск &lt;вечер&gt;/);
 assert.equal(s.services.filter(v=>v.replaces_service_id===id&&v.capacity_units===1).length,2);
 assert.deepEqual(s.booking_documents.filter(l=>l.document_id===file.document&&!l.archived_at).map(l=>l.service_id),[parts.service_1]);
 for(const service_id of [parts.service_0,parts.service_1])
  assert.equal(s.need_services.find(l=>l.need_id===need&&l.service_id===service_id&&!l.archived_at).allocated_units,1);
});
