import test from 'node:test';
import assert from 'node:assert/strict';
import {routeFixture,ref} from './route-ui-fixture.mjs';
import {routeUIScenario} from './route-ui-scenario.mjs';
import {splitOptions,splitEditor} from '../public/route-service-split.js';
import {ticketTimeReviewFields,ticketTimeCommands} from '../public/route-ticket-timing.js';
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
 assert.throws(()=>build({mode:'nights',split_date:'2035-01-05'}),/Не переносить/);
 assert.equal(build({mode:'nights',split_date:'2035-01-05',['need0_'+ids.hotelNeed.need]:'on'}).parts[1].date_end,'2035-01-07');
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
 assert.throws(()=>build(data),/Не переносить.*Пропуск/);
 data['skip_doc_'+file.document]='on';
 assert.throws(()=>build(data),/Не переносить.*смотровую/);
 data['skip_need_'+need]='on';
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

for(const scenario of ['both','one','cancel'])test('split admission counts the two assigned places once after '+scenario,async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),id=ids.ticket.service,need=ids.ticketNeed.need;
 const {build}=splitEditor(f.model().sources,f.row('services',id));
 const form={mode:'capacity',first_units:'1'};
 for(const i of [0,1])Object.assign(form,{['need'+i+'_'+need]:'on',['units'+i+'_'+need]:'1'});
 const parts=f.write([f.change('services',id,'split_service',build(form))]).change;
 const coverage=()=>f.model().derived.needs.find(n=>n.id===need).targets[0].units[0];
 assert.equal(coverage().covered_units,2);
 if(scenario==='cancel'){
  f.write([f.change('services',parts.service_1,'set_service_state',{state:'cancelled'})]);
  assert.equal(coverage().covered_units,1);
  f.write([f.change('items',f.row('needs',need).purchase_task_id,'set_task_state',{state:'done'})]);
  assert.equal(f.row('services',parts.service_0).state,'confirmed');
  assert.equal(f.row('services',parts.service_1).state,'cancelled');
 }else{
  const single=scenario==='one';
  if(single)f.write([f.change('services',parts.service_1,'correct_service',{data:{validity:'date_range',
   date_start:'2035-01-04',date_end:'2035-01-04'}})]);
  const p=f.row('placements',ids.tower.placement);
  const slot={starts_at:'2035-01-04T09:20:00.000Z',ends_at:'2035-01-04T10:20:00.000Z'};
  const tickets=ticketTimeReviewFields(f.model(),p,slot).tickets;
  const {change}=f.write(ticketTimeCommands(f.model().sources,p,slot,tickets,
   {['ticket_'+parts.service_0]:'other',['ticket_'+parts.service_1]:single?'fits':'other'}));
  assert.equal(coverage().covered_units,Number(single));
  f.write([f.change('items',change.item,'set_task_state',{state:'done'})]);
  assert.equal(f.row('services',parts.service_0).state,'superseded');
  assert.equal(f.row('services',parts.service_1).state,single?'confirmed':'superseded');
 }
 assert.equal(coverage().covered_units,2);
 assert.equal(coverage().status,'satisfied');
 const s=f.model().sources;
 const current=s.services.filter(v=>v.kind==='admission'&&v.state==='confirmed');
 assert.deepEqual(current.map(v=>v.capacity_units),[1,1]);
 assert.deepEqual(current.map(v=>s.need_services.find(l=>l.need_id===need&&l.service_id===v.id&&!l.archived_at).allocated_units),[1,1]);
});

for(const singleMiddle of [false,true])test('only missing rooms get booked, grouped by adjacent nights and count '+singleMiddle,async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),need=ids.hotelNeed.need,id=ids.hotelService.service;
 const original=singleMiddle?'2035-01-05':'2035-01-04';
 f.write([f.change('needs',need,'edit_need',{data:{required_units:2}}),
  f.change('services',id,'correct_service',{key:'dates',data:{date_start:original,date_end:'2035-01-06'}})]);
 const coverage=()=>f.model().derived.needs.find(n=>n.id===need).targets[0].units.map(n=>n.covered_units);
 assert.deepEqual(coverage(),[singleMiddle?0:1,1,0]);
 const before=f.row('services',id);
 f.write([{key:'buy',type:'ensure_preparation',need_id:need,expected_version:f.row('needs',need).version,purchase:true,data:{title:'Забронировать номер'}}]);
 const task=f.row('needs',need).purchase_task_id;
 const proof=f.write([{key:'proof',type:'create_document',data:{kind:'link',title:'Новые номера',external_url:'https://example.com/rooms'}},
  {key:'attach',type:'attach_task_document',expected_version:0,task_id:task,document_id:ref('proof','document')}]).proof.document;
 const finish=state=>f.write([f.change('items',task,'set_task_state',{state})]);
 finish('done');
 assert.deepEqual(coverage(),[2,2,2]);
 assert.deepEqual(f.row('services',id),before);
 const added=f.model().sources.services.filter(v=>v.purchased_for_task_id===task).sort((a,b)=>a.date_start.localeCompare(b.date_start));
 assert.equal(new Set(added.map(v=>v.booking_id)).size,1);
 finish('open');finish('done');
 assert.deepEqual(coverage(),[2,2,2]);
 assert.deepEqual(f.row('services',id),before);
 const linked=f.model().sources.booking_documents.filter(l=>l.document_id===proof&&!l.archived_at);
 assert.deepEqual(linked.map(l=>l.service_id).sort(),added.map(v=>v.id).sort());
 assert.deepEqual(added.map(v=>[v.date_start.slice(-2),v.date_end.slice(-2),v.capacity_units]),singleMiddle?
  [['04','05',2],['05','06',1],['06','07',2]]:[['04','06',1],['06','07',2]]);
});
