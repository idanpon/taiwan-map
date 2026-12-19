import test from 'node:test';
import assert from 'node:assert/strict';
import {routeFixture,ref,NOW} from './route-ui-fixture.mjs';
import {deriveSchedule} from '../public/planning-schedule.js';
import {routeUIScenario,manualRouteDemoScenario} from './route-ui-scenario.mjs';
import {preparePurchase,returnableTicket} from '../public/route-purchase.js';
import {detail,registry} from '../public/route-planning-details.js';
import {changeSummary} from '../public/route-change-summary.js';
import {preparationImpact} from '../public/route-preparation-view.js';
import {ticketTimeCommands,ticketTimeReviewFields} from '../public/route-ticket-timing.js';
import {normalizeAttachmentUrl} from '../public/route-attachment-fields.js';

test('attachment links accept a bare hostname and preserve safe absolute links',()=>{
 assert.equal(normalizeAttachmentUrl(' www.test.com '),'https://www.test.com/');
 assert.equal(normalizeAttachmentUrl('example.com/entry?group=2'),'https://example.com/entry?group=2');
 assert.equal(normalizeAttachmentUrl('http://example.com'),'http://example.com/');
 for(const value of ['javascript:example.com','/entry.pdf','user:secret@example.com','https://user:secret@example.com','www..example.com']){
  assert.equal(normalizeAttachmentUrl(value),'');
 }
});

for(const answer of ['fits','other'])test('ticket time review: '+answer,async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),ticketId=ids.ticket.service;
 const {booking_id}=f.row('services',ticketId);
 f.write([
  {key:'file',type:'create_document',data:{kind:'link',title:'Билет',external_url:'https://example.com/entry'}},
  {key:'attach',type:'attach_document',expected_version:0,document_id:ref('file','document'),booking_id,service_id:ticketId}
 ]);
 if(answer==='fits')f.write([f.change('services',ticketId,'correct_service',{data:{validity:'date_range',
  date_start:'2035-01-04',date_end:'2035-01-04'}})]);
 const ticket=f.row('services',ticketId),p=f.row('placements',ids.tower.placement);
 const slot={precision:p.precision,starts_at:'2035-01-04T09:20:00.000Z',ends_at:'2035-01-04T10:20:00.000Z',
  date_start:p.date_start,date_end:p.date_end,start_timezone:p.start_timezone,end_timezone:p.end_timezone};
 const old=f.preview([f.change('placements',p.id,'upsert_placement',{data:slot})]);
 assert.ok(old.preview.issues.some(i=>i.code==='TICKET_REVIEW_REQUIRED'&&i.blocking));
 const legacy=f.preview([f.change('placements',p.id,'request_reschedule',{data:slot,reason:'Перенос без сверки'})]);
 assert.ok(legacy.preview.issues.some(i=>i.code==='TICKET_REVIEW_REQUIRED'&&i.blocking));
 assert.match(detail(f.model(),'item',ids.ticketTask.item,true).html,/17:00–18:00/);
 const commands=ticketTimeCommands(f.model().sources,p,slot,[ticket],{['ticket_'+ticketId]:answer});
 const result=f.write(commands),model=f.model();
 assert.equal(f.row('placements',p.id).starts_at,slot.starts_at);
 assert.equal(f.row('items',ids.ticketTask.item).starts_at,null);
 assert.deepEqual(model.derived.tasks.find(t=>t.id===ids.ticketTask.item).ticket_placement_ids,[p.id]);
 assert.match(detail(model,'placement',p.id,true).html,/17:20–18:20/);
 assert.match(detail(model,'item',ids.ticketTask.item,true).html,/17:20–18:20/);
 assert.equal(f.row('services',ticketId).starts_at,ticket.starts_at);
 assert.equal(model.derived.needs.find(n=>n.id===ids.ticketNeed.need).status,answer==='fits'?'satisfied':'mismatch');
 if(answer==='other'){
  assert.equal(f.row('items',result.change.item).title,'Изменить билет: Taipei 101');
  assert.ok(model.sources.service_tasks.some(l=>l.service_id===ticketId&&l.task_id===result.change.item&&l.action==='exchange'));
 }else assert.equal(model.sources.reschedule_requests.length,0);
});


const attachment=(taskId,title)=>[
 {key:'file',type:'create_document',data:{kind:'link',title,external_url:'https://example.com/'+encodeURIComponent(title)}},
 {key:'attach',type:'attach_task_document',expected_version:0,task_id:taskId,document_id:ref('file','document')}
];

test('a purchase task keeps a flat document list and manually controls readiness',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),p=ids.walk.placement;
 const {need}=f.write([
  {key:'need',type:'create_need',data:{kind:'admission',label:'Вход на двоих',required_units:2,unit_type:'person',criteria:{schema_version:1,ticket_count:2}}},
  {key:'target',type:'set_need_target',expected_version:0,need_id:ref('need','need'),placement_id:p,data:{}}
 ]).need;
 const purchase=preparePurchase(f.model().sources,need);
 const first=f.write([...purchase.commands,...attachment(purchase.task_id,'PDF билета')]);
 const taskId=first.purchase?.item||purchase.task_id;
 const snapshot=()=>f.model(),ready=()=>snapshot().derived.placements.find(row=>row.id===p).readiness;
 assert.equal(ready(),'needs_preparation');
 assert.equal(snapshot().sources.needs.find(n=>n.id===need).purchase_task_id,taskId);
 const second=f.write(attachment(taskId,'Инструкция'));
 const m=snapshot(),task=detail(m,'item',taskId,true).html,visit=detail(m,'placement',p,true).html;
 assert.match(task,/Билетов<\/dt><dd>2/);
 assert.doesNotMatch(task,/Человек<\/dt>/);
 assert.equal(f.row('needs',need).required_units,2);
 assert.match(task,/PDF билета.*Добавить ещё файл/s);
 assert.match(task,/Инструкция.*Добавить ещё файл/s);
 assert.doesNotMatch(task,/Билет неполный|из 2/);
 assert.doesNotMatch(visit,/PDF билета|Добавить файл|Добавить ещё файл/);
 assert.ok(visit.includes('data-id="item:'+taskId+'"'));
 assert.doesNotMatch(detail(m,'item',taskId,false).html,/Добавить ещё файл|Отметить выполненной/);
 assert.equal(m.sources.task_documents.filter(l=>l.task_id===taskId).length,2);
 assert.equal(m.sources.services.length,2);
 assert.equal(ready(),'needs_preparation');
 f.write([f.change('items',taskId,'set_task_state',{state:'done'})]);
 assert.equal(ready(),'ready');
 f.write([f.change('items',taskId,'set_task_state',{state:'open'})]);
 assert.equal(ready(),'needs_preparation');
 assert.throws(()=>f.preview([{key:'wrong',type:'attach_task_document',expected_version:0,
  task_id:ids.walk.item,document_id:second.file.document}]),/должно относиться к задаче/);
});

test('moving a purchase with attachments asks once per task and opens a separate change task',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),p=ids.walk.placement;
 const result=f.write([
  {key:'need',type:'create_need',data:{kind:'admission',label:'Вход'}},
  {key:'target',type:'set_need_target',expected_version:0,need_id:ref('need','need'),placement_id:p,data:{}},
  {key:'purchase',type:'ensure_preparation',need_id:ref('need','need'),expected_version:1,purchase:true,data:{title:'Купить билеты'}},
  ...attachment(ref('purchase','item'),'Подтверждение')
 ]);
 const taskId=result.purchase.item;
 f.write([f.change('items',taskId,'set_task_state',{state:'done'})]);
 const placement=f.row('placements',p),ticket=f.model().sources.services.find(v=>v.purchased_for_task_id===taskId),data={starts_at:'2035-01-04T07:20:00.000Z',ends_at:placement.ends_at};
 const blind=f.preview([f.change('placements',p,'upsert_placement',{data})]);
 assert.ok(blind.preview.issues.some(issue=>issue.code==='TICKET_REVIEW_REQUIRED'&&issue.blocking));
 const write=answer=>ticketTimeCommands(f.model().sources,placement,data,[ticket],{['ticket_'+ticket.id]:answer});
 const fits=f.preview(write('fits'));
 assert.equal(fits.preview.can_apply,true);
 assert.ok(!fits.preview.changes.some(change=>change.collection==='reschedule_requests'));
 const changed=f.write(write('other'));
 assert.equal(f.row('items',taskId).state,'done');
 assert.equal(f.model().derived.placements.find(v=>v.id===p).readiness,'needs_preparation');
 const reviseId=changed.change.item;
 assert.match(f.row('items',reviseId).title,/Изменить билет/);
 assert.match(detail(f.model(),'item',reviseId,true).html,/Добавить ещё файл/);
 f.write([f.change('items',reviseId,'set_task_state',{state:'done'})]);
 assert.equal(f.model().derived.placements.find(v=>v.id===p).readiness,'ready');
});

const shifted=(p,minutes)=>({
 starts_at:new Date(Date.parse(p.starts_at)+minutes*60_000).toISOString(),
 ends_at:new Date(Date.parse(p.ends_at)+minutes*60_000).toISOString()
});

function createPurchase(f,p){
 const {purchase,need}=f.write([
  {key:'need',type:'create_need',data:{kind:'admission',label:'Посещение музея'}},
  {key:'target',type:'set_need_target',expected_version:0,placement_id:p.id,need_id:ref('need','need'),data:{}},
  {key:'purchase',type:'ensure_preparation',need_id:ref('need','need'),expected_version:1,purchase:true}
 ]);
 f.write([f.change('items',purchase.item,'set_task_state',{state:'done'})]);
 return {taskId:purchase.item,needId:need.need,serviceId:f.model().sources.services.find(v=>v.purchased_for_task_id===purchase.item).id};
}

test('a confirmed ticket covers its reviewed interval without releasing group move constraints',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),p=f.row('placements',ids.walk.placement);
 const {serviceId}=createPurchase(f,p);
 const s=f.model().sources,service=s.services.find(v=>v.id===serviceId);
 const issues=()=>deriveSchedule(s,NOW).issues.filter(i=>i.sources.some(q=>q.id===serviceId)).map(i=>i.code);
 assert.deepEqual(issues(),[]);
 assert.ok(deriveSchedule(s,NOW).constraints.some(c=>c.source_id===serviceId));
 const slot=s.placements.find(v=>v.id===p.id);
 Object.assign(slot,shifted(p,10));
 assert.deepEqual(issues(),['TIME_CONSTRAINT_UNKNOWN']);
 Object.assign(slot,p);
 assert.deepEqual(issues(),[]);
 service.validity='exact_start';
 service.starts_at=shifted(p,10).starts_at;
 assert.deepEqual(issues(),['PIN_MISMATCH']);
});

test('a fileless ticket remembers multiple full intervals and restoring one closes obsolete exchange work',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f);
 const first=f.row('placements',ids.walk.placement),{serviceId,needId}=createPurchase(f,first);
 const original={starts_at:first.starts_at,ends_at:first.ends_at};
 const intervalA=shifted(first,5),intervalB=shifted(first,10),intervalC=shifted(first,15);
 // Give the test enough room before the next item and exercise independent full intervals.
 const move=(slot,answer)=>ticketTimeCommands(f.model().sources,f.row('placements',first.id),slot,
  [f.row('services',serviceId)],answer?{['ticket_'+serviceId]:answer}:{});
 const needed=()=>f.model().derived.needs.find(n=>n.id===needId).status;
 for(const target of [intervalA,intervalB])f.write(move(target,'fits'));
 assert.equal(needed(),'satisfied');
 const result=f.write(move(intervalC,'other'));
 assert.equal(needed(),'missing');
 assert.equal(f.row('reschedule_requests',result.change.request).state,'open');
 for(const target of [intervalA,intervalB,original]){
  const preview=ticketTimeReviewFields(f.model(),f.row('placements',first.id),target);
  assert.match(preview.html,/Билет для этого времени уже проверен/);
  f.write(move(target));
  assert.equal(needed(),'satisfied');
  assert.equal(f.row('reschedule_requests',result.change.request).state,'closed');
  assert.equal(f.row('items',result.change.item).state,'done');
 }
 assert.equal(f.row('services',serviceId).starts_at,first.starts_at);
 assert.equal(f.model().sources.ticket_reviews.filter(v=>v.service_id===serviceId).length,4);
 assert.match(detail(f.model(),'service',serviceId,true).html,/Вложений нет/);
});

for(const oldTicketAction of [false,true])test('exchange unavailable starts one replacement purchase and retains the old ticket '+oldTicketAction,async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),p=f.row('placements',ids.walk.placement);
 const {serviceId,needId,taskId}=createPurchase(f,p);
 const changed=f.write(ticketTimeCommands(f.model().sources,f.row('placements',p.id),shifted(p,15),[f.row('services',serviceId)],{['ticket_'+serviceId]:'other'}));
 const request=f.row('reschedule_requests',changed.change.request);
 assert.match(detail(f.model(),'item',request.task_id,true).html,/Обмен невозможен/);
 f.write([f.change('reschedule_requests',request.id,'close_reschedule_request',{outcome:'exchange_unavailable',old_ticket_action:oldTicketAction})]);
 assert.equal(f.row('reschedule_requests',request.id).state,'closed');
 assert.equal(f.row('items',request.task_id).state,'done');
 assert.equal(f.row('items',taskId).state,'done');
 assert.equal(f.row('services',serviceId).state,'confirmed');
 assert.equal(f.row('services',serviceId).route_disposition,oldTicketAction?'follow_up':'unused');
 const newPurchase=f.row('needs',needId).purchase_task_id;
 assert.notEqual(newPurchase,taskId);
 assert.equal(f.row('items',newPurchase).state,'open');
 const associated=f.model().sources.service_tasks.filter(l=>l.service_id===serviceId&&f.row('items',l.task_id).state==='open');
 assert.equal(associated.length,oldTicketAction?1:0);
 if(oldTicketAction){
  f.write([f.change('items',associated[0].task_id,'set_task_state',{state:'done'})]);
  assert.equal(f.row('services',serviceId).route_disposition,'unused');
 }
 f.write([f.change('items',newPurchase,'set_task_state',{state:'done'})]);
 assert.equal(f.model().derived.needs.find(n=>n.id===needId).status,'satisfied');
 assert.equal(f.model().sources.services.find(v=>v.purchased_for_task_id===newPurchase).state,'confirmed');
});

test('nonworking alternatives share the event and only the working interval has actionable ticket tasks',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),p=ids.walk.placement;
 const old=f.row('placements',p);
 f.write([f.change('placements',p,'upsert_placement',{data:shifted(old,5*24*60)})]);
 const {serviceId,needId}=createPurchase(f,f.row('placements',p));
 const {decision,first,second}=f.write([
  {key:'decision',type:'create_decision',data:{title:'Время посещения'}},
  {key:'first',type:'add_option',decision_id:ref('decision','decision'),expected_version:1,data:{label:'Обычное время',sort_order:0}},
  {key:'second',type:'add_option',decision_id:ref('decision','decision'),expected_version:1,data:{label:'Позднее время',sort_order:1}},
  {key:'owner',type:'reassign_route_owner',id:ids.walk.item,decision_id:ref('decision','decision'),expected_version:f.row('items',ids.walk.item).version,
   mappings:[{placement_id:p,option_id:ref('first','option')}]},
  {key:'choose',type:'choose_working',id:ref('decision','decision'),expected_version:1,option_id:ref('first','option')}
 ]);
 const placement=f.row('placements',p),service=f.row('services',serviceId);
 const added=f.write([
  {key:'copy',type:'add_variant_placement',item_id:placement.item_id,expected_version:f.row('items',placement.item_id).version,
   option_id:second.option,source_placement_id:p},
  ...ticketTimeCommands(f.model().sources,placement,shifted(placement,15),[service],{['ticket_'+serviceId]:'other'},[],
   {placementId:ref('copy','placement'),expectedVersion:1})
 ]);
 assert.equal(f.row('placements',added.copy.placement).item_id,placement.item_id);
 assert.equal(f.model().sources.reschedule_requests.filter(r=>r.state==='open').length,0);
 assert.equal(f.model().derived.needs.find(n=>n.id===needId).status,'satisfied');
 f.write([f.change('decisions',decision.decision,'choose_working',{option_id:second.option})]);
 const replacementTask=f.row('needs',needId).purchase_task_id;
 assert.equal(f.row('items',replacementTask).state,'open');
 assert.equal(f.row('services',serviceId).route_disposition,'follow_up');
 assert.match(registry(f.model()),/Билеты вне маршрута/);
 assert.match(detail(f.model(),'service',serviceId,true).html,/Подходит для варианта 1/);
 assert.match(registry(f.model()),/Подходит для варианта 1/);
 assert.equal(f.model().derived.needs.find(n=>n.id===needId).status,'missing');
 f.write([f.change('decisions',decision.decision,'choose_working',{option_id:first.option})]);
 assert.equal(f.row('services',serviceId).route_disposition,null);
 assert.equal(f.row('items',replacementTask).state,'done');
 assert.equal(f.model().derived.needs.find(n=>n.id===needId).status,'satisfied');
});

test('a replaced museum time no longer conflicts with a spare ticket, but still needs transfer time',async t=>{
 const f=await routeFixture(t),ids=manualRouteDemoScenario(f);
 const old=ids.museumTicket.service,slot=ids.museumworkshops.placement,choice=ids.morningChoice.decision;
 const change=option_id=>f.write([f.change('decisions',choice,'choose_working',{option_id,manual_route:true})]);
 change(ids.workshops.option);
 const issues=()=>f.model().derived.schedule.issues.filter(i=>i.refs.some(r=>r.id===slot)).map(i=>i.code);
 assert.ok(issues().includes('PIN_MISMATCH'));
 const purchase=f.row('needs',ids.museumNeed.need).purchase_task_id;
 const before=f.model(),preview=f.preview([f.change('items',purchase,'set_task_state',{state:'done'})]);
 assert.match(preparationImpact(preview.preview,before.sources),/Нужна проверка.*не хватает 10 мин/);
 f.apply(preview);
 assert.ok(!issues().includes('PIN_MISMATCH'));
 assert.ok(issues().includes('TRANSITION_BUFFER_SHORT'));
 assert.equal(f.row('services',old).route_disposition,'follow_up');
 const html=detail(f.model(),'service',old,true).html;
 assert.match(html,/10:00/);
 assert.match(html,/10:30/);
 assert.match(html,/Подходит для варианта 1/);
 change(ids.museums.option);
 assert.equal(f.row('services',old).route_disposition,null);
 assert.ok(f.model().derived.schedule.constraints.some(c=>c.source_id===old));
 assert.ok(!f.model().derived.schedule.issues.some(i=>i.code==='TIME_CONSTRAINT_UNKNOWN'&&i.refs.some(r=>r.id===ids.museum.placement)));
});

for(const refund of [true,false])test('old ticket from preparation: '+(refund?'confirmed refund':'keep unused'),async t=>{
 const f=await routeFixture(t),ids=manualRouteDemoScenario(f);
 const choose=option_id=>f.write([f.change('decisions',ids.morningChoice.decision,'choose_working',{option_id,manual_route:true})]);
 choose(ids.workshops.option);
 const serviceId=ids.museumTicket.service,needId=ids.museumNeed.need;
 const {booking_id}=f.row('services',serviceId);
 const document=f.write([
  {key:'file',type:'create_document',data:{kind:'link',title:'Квитанция',external_url:'https://example.com/receipt'}},
  {key:'attach',type:'attach_document',expected_version:0,document_id:ref('file','document'),booking_id,service_id:serviceId}
 ]).file.document;
 const taskId=f.model().sources.service_tasks.find(l=>l.service_id===serviceId&&l.action==='review').task_id;
 const purchase=f.row('needs',needId).purchase_task_id;
 const taskHtml=edit=>detail(f.model(),'item',taskId,edit).html;
 const buttons=/Возврат подтверждён|Оставить без использования/g;
 assert.deepEqual(taskHtml(true).match(buttons),['Возврат подтверждён','Оставить без использования']);
 assert.doesNotMatch(taskHtml(false),buttons);
 assert.doesNotMatch(detail(f.model(),'item',purchase,true).html,buttons);
 assert.equal(returnableTicket(f.model(),taskId).id,serviceId);
 const commands=[refund?f.change('services',serviceId,'set_service_state',{state:'cancelled'}):
  f.change('items',taskId,'set_task_state',{state:'done'})];
 assert.throws(()=>f.preview(commands,f.users.viewer));
 const draft=f.preview(commands);
 assert.match(changeSummary(draft.preview,f.model().sources).html,refund?/перестанет действовать во всех вариантах/:/останется действующим/);
 assert.equal(f.row('services',serviceId).state,'confirmed');
 assert.equal(f.row('items',taskId).state,'open');
 f.apply(draft);
 assert.equal(f.row('items',taskId).state,'done');
 assert.equal(f.row('items',ids.museumPurchase.item).state,'done');
 assert.equal(f.row('items',purchase).state,'open');
 assert.equal(f.row('services',serviceId).state,refund?'cancelled':'confirmed');
 assert.equal(f.row('services',serviceId).route_disposition,refund?null:'unused');
 assert.equal(returnableTicket(f.model(),taskId),null);
 assert.match(taskHtml(true),/data-id="service:/);
 assert.ok(f.model().sources.booking_documents.some(d=>d.document_id===document&&d.service_id===serviceId&&d.archived_at==null));
 assert.match(taskHtml(false),/Квитанция/);
 assert.doesNotMatch(taskHtml(true),/Вернуть в работу/);
 assert.doesNotMatch(taskHtml(true),buttons);
 choose(ids.museums.option);
 assert.equal(f.row('items',purchase).state,refund?'open':'done');
 assert.equal(f.model().derived.needs.find(n=>n.id===needId).status,refund?'missing':'satisfied');
});

test('the integrated demo purchase keeps the one explicitly recorded museum ticket',async t=>{
 const f=await routeFixture(t),{museum,museumTicket,museumPurchase}=manualRouteDemoScenario(f);
 const p=f.row('placements',museum.placement);
 const service=f.row('services',museumTicket.service);
 assert.equal(service.purchased_for_task_id,museumPurchase.item);
 const review=ticketTimeReviewFields(f.model(),p,shifted(p,15));
 assert.deepEqual(review.tickets.map(v=>v.id),[service.id]);
});
