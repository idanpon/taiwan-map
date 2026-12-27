import test from 'node:test';
import assert from 'node:assert/strict';
import {routeFixture,ref,NOW} from './route-ui-fixture.mjs';
import {deriveSchedule} from '../public/planning-schedule.js';
import {routeUIScenario,manualRouteDemoScenario,extendedStayScenario} from './route-ui-scenario.mjs';
import {viewedModel} from '../public/route-planning-model.js';
import {placementCard} from '../public/route-planning-view.js';
import {variantPurchase,prepareVariantPurchase,preparePurchase,returnableTicket} from '../public/route-purchase.js';
import {detail,registry} from '../public/route-planning-details.js';
import {changeSummary} from '../public/route-change-summary.js';
import {requiredTaskOutcome} from '../public/planning-preparation-graph.js';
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
 const ticketDetail=detail(f.model(),'service',ticketId,true).html;
 assert.match(ticketDetail,/Изменить название/);
 assert.doesNotMatch(ticketDetail,/Изменить условия/);
 assert.match(detail(f.model(),'service',ids.hotelService.service,true).html,/Изменить условия/);
 f.write([
  {key:'file',type:'create_document',data:{kind:'link',title:'Билет',external_url:'https://example.com/entry'}},
  {key:'attach',type:'attach_document',expected_version:0,document_id:ref('file','document'),booking_id,service_id:ticketId}
 ]);
 if(answer==='fits')f.write([f.change('services',ticketId,'correct_service',{data:{validity:'date_range',
  date_start:'2035-01-04',date_end:'2035-01-04'}})]);
 const ticket=f.row('services',ticketId),p=f.row('placements',ids.tower.placement);
 const slot={precision:p.precision,starts_at:'2035-01-04T09:20:00.000Z',ends_at:'2035-01-04T10:20:00.000Z',
  date_start:p.date_start,date_end:p.date_end,start_timezone:p.start_timezone,end_timezone:p.end_timezone};
 const review=ticketTimeReviewFields(f.model(),p,slot).html;
 assert.doesNotMatch(review,/value="other" disabled/);
 if(answer==='fits')assert.doesNotMatch(review,/value="fits" disabled/);
 else{
  assert.match(review,/По условиям билет не подходит/);
  assert.match(review,/Новое время · [^<]*17:20–18:20/);
  assert.match(review,/По билету · [^<]*17:00/);
  assert.doesNotMatch(review,/value="fits"/);
  assert.match(review,/type="checkbox"[^>]+value="other".*Учитываю/);
  const mismatch=ticketTimeCommands(f.model().sources,p,slot,[ticket],{['ticket_'+ticketId]:'fits'});
  assert.throws(()=>f.preview(mismatch),e=>e.details?.code==='TICKET_TERMS_CONFLICT');
 }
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
  const exchange=detail(model,'item',result.change.item,true).html;
  assert.match(exchange,/К обмену[\s\S]*Смотровая Taipei 101/);
  assert.doesNotMatch(exchange,/Один результат для всех позиций/);
  assert.ok(model.sources.service_tasks.some(l=>l.service_id===ticketId&&l.task_id===result.change.item&&l.action==='exchange'));
 }else assert.equal(model.sources.reschedule_requests.length,0);
});


async function startPairExchange(t){
 const f=await routeFixture(t),ids=routeUIScenario(f),p=f.row('placements',ids.tower.placement);
 const extra=f.write([
  {key:'tour',type:'create_need',data:{kind:'admission',label:'Экскурсия',required_units:1,unit_type:'person'}},
  {key:'target',type:'set_need_target',expected_version:0,need_id:ref('tour','need'),placement_id:p.id,data:{}},
  {key:'booking',type:'record_booking',data:{category:'activity',provider_name:'Экскурсии'}},
  {key:'service',type:'add_service',booking_id:ref('booking','booking'),data:{kind:'admission',title:'Гид <17:00>',state:'confirmed',validity:'exact_start',starts_at:p.starts_at,start_timezone:p.start_timezone,capacity_units:1,unit_type:'person'}},
  {key:'place',type:'set_service_place',expected_version:0,service_id:ref('service','service'),data:{role:'visit',place_id:'taipei-101'}},
  {key:'bind',type:'set_need_service',expected_version:0,need_id:ref('tour','need'),service_id:ref('service','service'),data:{allocated_units:1}}
 ]);
 const tickets=[ids.ticket.service,extra.service.service].map(id=>f.row('services',id));
 const slot={precision:'exact',starts_at:'2035-01-04T09:20:00.000Z',ends_at:'2035-01-04T10:20:00.000Z',
  date_start:p.date_start,date_end:p.date_end,start_timezone:p.start_timezone,end_timezone:p.end_timezone};
 const commands=ticketTimeCommands(f.model().sources,f.row('placements',p.id),slot,tickets,{['ticket_'+tickets[0].id]:'other',['ticket_'+tickets[1].id]:'other'});
 const change=f.write(commands).change;
 return {f,ids,p,extra,tickets,change};
}

test('a replaced ticket never outranks the current attachment in a completed purchase',async t=>{
 const {f,ids,tickets,change}=await startPairExchange(t);
 const old=tickets[0],taskId=ids.ticketTask.item;
 const link=(key,title)=>({key,type:'create_document',data:{kind:'link',title,external_url:'https://example.com/'+key}});
 const service=(key,docId,serviceId)=>({key,type:'attach_document',expected_version:0,document_id:docId,booking_id:old.booking_id,service_id:serviceId});
 const task=(key,docId,id)=>({key,type:'attach_task_document',expected_version:0,document_id:docId,task_id:id});
 const x=f.write([
  link('old','Вход в 17'),service('entry',ref('old','document'),old.id),
  task('duplicate',ref('old','document'),taskId),
  link('common','Условия заказа'),service('order',ref('common','document'),null),
  link('new','Вход в 17-20'),task('updated',ref('new','document'),change.item)
 ]);
 f.write([f.change('items',change.item,'set_task_state',{state:'done'})]);
 const newService=f.model().sources.services.find(v=>v.replaces_service_id===old.id);
 const card=allowed=>detail(f.model(),'item',taskId,allowed).html;
 for(const allowed of [true,false]){
  const html=card(allowed);
  assert.match(html,/Вход в 17-20/);
  assert.equal((html.match(/Общее для заказа/g)||[]).length,1);
  assert.equal((html.match(/Прежний билет/g)||[]).length,1);
  assert.ok(html.indexOf('Вход в 17-20')<html.indexOf('Прежний билет'));
  assert.equal(html.includes('replace-attachment'),allowed);
 }
 // Attaching the old document to the replacement explicitly makes it current.
 f.write([service('adopt',x.old.document,newService.id)]);
 assert.doesNotMatch(card(true),/Прежний билет/);
 assert.equal((card(false).match(/href="https:\/\/example\.com\/old"/g)||[]).length,1);
 f.write([link('more','Сохранено в задаче'),task('extra',ref('more','document'),taskId)]);
 assert.match(card(false),/Из задачи/);
 assert.doesNotMatch(detail(f.model(),'service',newService.id,true).html,/Сохранено в задаче/);
});

test('one open exchange lists the affected services and identifies both requirement rows',async t=>{
 const {f,ids,p,extra,tickets,change}=await startPairExchange(t),task=change.item,model=f.model();
 const summary=detail(model,'placement-preparation',p.id,true).html;
 const card=detail(model,'item',task,true).html;
 for(const html of [summary,card]){
  assert.match(html,/Гид &lt;17:00&gt;/);
  assert.match(html,/Смотровая Taipei 101/);
 }
 assert.match(card,/Один результат для всех позиций/);
 assert.equal(summary.match(/Нужна проверка/g)?.length,2);
 f.write([f.change('reschedule_requests',change.request,'close_reschedule_request',{outcome:'exchange_unavailable',old_ticket_action:false})]);
 const next=f.model(),replacement=detail(next,'placement-preparation',p.id,true).html;
 assert.equal(replacement.match(/Нужны билеты/g)?.length,2);
 assert.doesNotMatch(replacement,/Нужна проверка/);
 assert.match(placementCard(next,f.row('placements',p.id)),/Нужна подготовка[\s\S]*0 из 2/);
 for(const ticket of tickets)assert.equal(f.row('services',ticket.id).state,'confirmed');
 const purchases=[ids.ticketNeed.need,extra.tour.need].map(id=>f.row('needs',id).purchase_task_id);
 for(const id of purchases)f.write([f.change('items',id,'set_task_state',{state:'done'})]);
 const bought=f.model(),current=f.row('placements',p.id);
 const review=ticketTimeReviewFields(bought,current,shifted(current,20));
 for(const html of [registry(bought),review.html]){
  assert.match(html,/Taipei 101 · Билеты на смотровую/);
  assert.match(html,/Taipei 101 · Экскурсия/);
 }
 assert.equal(review.html.match(/Оставлен без использования/g)?.length,2);
 assert.match(review.html,/Ещё 2 билета вне маршрута/);
 const active=review.tickets.filter(t=>purchases.includes(t.purchased_for_task_id));
 const answers=Object.fromEntries(active.map(t=>['ticket_'+t.id,'fits']));
 const nextMove=ticketTimeCommands(bought.sources,current,shifted(current,20),review.tickets,answers);
 assert.equal(nextMove[0].ticket_choices.length,2);
 const incomplete=structuredClone(nextMove);
 incomplete[0].ticket_choices.pop();
 assert.throws(()=>f.preview(incomplete),e=>e.details?.code==='TICKET_REVIEW_CHANGED');
 f.write(nextMove);
 for(const ticket of review.tickets.filter(t=>purchases.includes(t.purchased_for_task_id))){
  assert.equal(ticket.title,'Taipei 101');
  assert.match(detail(bought,'service',ticket.id,true).title,/Taipei 101 · (Билеты на смотровую|Экскурсия)/);
 }
});

test('cancellation while exchanging one of two tickets keeps only the other in the exchange',async t=>{
 const {f,ids,extra,tickets,change}=await startPairExchange(t);
 const request=()=>f.row('reschedule_requests',change.request);
 f.write([f.change('services',tickets[0].id,'set_service_state',{state:'cancelled'})]);
 assert.equal(request().state,'open');
 assert.deepEqual(JSON.parse(request().ticket_subjects_json).map(part=>part.service_id),[tickets[1].id]);
 const task=f.row('needs',ids.ticketNeed.need).purchase_task_id;
 assert.equal(f.row('items',task).state,'open');
 const html=detail(f.model(),'item',change.item,true).html;
 assert.match(html,/Гид &lt;17:00&gt;/);
 assert.doesNotMatch(html,/Смотровая Taipei 101/);
 f.write([f.change('items',change.item,'set_task_state',{state:'done'})]);
 assert.equal(request().state,'closed');
 assert.equal(f.row('services',tickets[0].id).state,'cancelled');
 assert.equal(f.row('items',task).state,'open');
 assert.equal(f.model().derived.needs.find(n=>n.id===extra.tour.need).status,'satisfied');
 assert.deepEqual(f.model().sources.services.filter(v=>v.replaces_service_id).map(v=>v.replaces_service_id),[tickets[1].id]);
});

async function restoreWithExchange(t){
 const f=await routeFixture(t),ids=routeUIScenario(f),id=ids.tower.placement,service=ids.ticket.service;
 const participation=value=>f.change('placements',id,'set_participation',{key:'participation',participation:value,manual_route:true});
 const current=()=>f.row('services',service);
 const reviews=()=>f.model().sources.items.filter(v=>v.id.startsWith('ticket-follow-up-')&&v.state==='open');
 const exchanges=()=>f.model().sources.reschedule_requests.filter(r=>r.state==='open');
 f.write([participation('excluded')]);
 assert.equal(current().route_disposition,'follow_up');
 assert.equal(reviews().length,1);
 const p=f.row('placements',id);
 const change=f.write([participation('included'),...ticketTimeCommands(f.model().sources,p,shifted(p,20),[current()],
  {['ticket_'+service]:'other'},[],{manualRoute:true})]).change;
 assert.equal(exchanges().length,1);
 return {f,ids,id,service,current,reviews,exchanges,participation,change};
}

for(const followUp of [true,false])test('restoring an unused ticket keeps a single exchange until refusal, follow up '+followUp,async t=>{
 const {f,ids,reviews,exchanges,current,change}=await restoreWithExchange(t);
 assert.equal(reviews().length,0);
 f.write([f.change('reschedule_requests',change.request,'close_reschedule_request',{outcome:'exchange_unavailable',old_ticket_action:followUp})]);
 assert.equal(exchanges().length,0);
 assert.equal(reviews().length,Number(followUp));
 assert.equal(current().state,'confirmed');
 assert.equal(current().route_disposition,followUp?'follow_up':'unused');
 assert.equal(f.row('items',f.row('needs',ids.ticketNeed.need).purchase_task_id).state,'open');
});

test('excluding again replaces the pending exchange with a reminder about the actual ticket',async t=>{
 const {f,reviews,exchanges,current,participation}=await restoreWithExchange(t);
 assert.equal(reviews().length,0);
 f.write([participation('excluded')]);
 assert.equal(current().state,'confirmed');
 assert.equal(current().route_disposition,'follow_up');
 assert.equal(exchanges().length,0);
 assert.equal(reviews().length,1);
});

test('a ticket cancelled by the supplier during exchange needs a purchase, never another exchange',async t=>{
 const {f,ids,service,reviews,exchanges,current,change}=await restoreWithExchange(t);
 f.write([f.change('services',service,'set_service_state',{state:'cancelled'})]);
 assert.equal(current().state,'cancelled');
 assert.equal(reviews().length,0);
 assert.equal(exchanges().length,0);
 assert.equal(f.row('items',change.item).state,'done');
 assert.equal(f.row('items',f.row('needs',ids.ticketNeed.need).purchase_task_id).state,'open');
 assert.equal(f.model().sources.services.some(s=>s.replaces_service_id===service),false);
});

test('an unrelated new task preserves a reopened purchase with an existing valid ticket',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),original=ids.ticket.service;
 const need=()=>f.row('needs',ids.ticketNeed.need);
 f.write([f.change('services',original,'set_service_state',{state:'cancelled'})]);
 const purchase=need().purchase_task_id;
 assert.notEqual(purchase,ids.ticketTask.item);
 const task=()=>f.row('items',purchase);
 const set=state=>f.write([f.change('items',purchase,'set_task_state',{state})]);
 const results=()=>f.model().sources.services.filter(v=>v.purchased_for_task_id===purchase);
 assert.equal(task().state,'open');
 set('done');
 const [ticket]=results();
 assert.equal(ticket.state,'confirmed');
 set('open');
 const opened=task();
 const change=f.preview([{type:'create_item',key:'new',data:{kind:'task',title:'Проверить розетки в поезде'}}]);
 assert.equal(change.preview.changes.some(c=>c.id===purchase),false);
 f.apply(change);
 assert.deepEqual(task(),opened);
 assert.equal(task().state,'open');
 assert.equal(need().purchase_task_id,purchase);
 assert.equal(f.row('services',ticket.id).state,'confirmed');
 set('done');
 assert.deepEqual(results().map(v=>v.id),[ticket.id]);
 assert.equal(f.model().derived.placements.find(d=>d.id===ids.tower.placement).readiness,'ready');
});

// Both new tickets take the title of the visit. The old ones still have their original terms.
for(const followUp of [false,true])test('repeating a move with a replacement does not exchange an unused ticket again '+followUp,async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),id=ids.tower.placement,service=ids.ticket.service;
 const placement=()=>f.row('placements',id),readiness=()=>f.model().derived.placements.find(d=>d.id===id).readiness;
 const move=answers=>{
  const p=placement(),slot=shifted(p,20),model=f.model(),fields=ticketTimeReviewFields(model,p,slot);
  return f.write(ticketTimeCommands(model.sources,p,slot,fields.tickets,answers));
 };
 const first=move({['ticket_'+service]:'other'}).change;
 f.write([f.change('reschedule_requests',first.request,'close_reschedule_request',{outcome:'exchange_unavailable',old_ticket_action:followUp})]);
 const purchase=f.row('needs',ids.ticketNeed.need).purchase_task_id;
 f.write([f.change('items',purchase,'set_task_state',{state:'done'})]);
 const newTicket=f.model().sources.services.find(v=>v.purchased_for_task_id===purchase);
 assert.equal(readiness(),'ready');
 const answers={['ticket_'+newTicket.id]:'fits'};
 move(answers);
 const after=f.model().sources;
 assert.equal(after.reschedule_requests.filter(r=>r.state==='open').length,0);
 assert.equal(readiness(),'ready');
 assert.equal(f.row('services',service).route_disposition,followUp?'follow_up':'unused');
 assert.equal(after.items.filter(t=>t.state==='open'&&t.id.startsWith('ticket-follow-up-')).length,Number(followUp));
 move({...answers,['ticket_'+newTicket.id]:'other'});
 const active=f.model().sources.reschedule_requests.find(r=>r.state==='open');
 assert.deepEqual(JSON.parse(active.ticket_subjects_json).map(part=>part.service_id),[newTicket.id]);
 assert.notEqual(readiness(),'ready');
});

test('before buying the replacement a second move preserves the one open purchase',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),id=ids.tower.placement,service=ids.ticket.service;
 const move=()=>{
  const p=f.row('placements',id);
  return f.write(ticketTimeCommands(f.model().sources,p,shifted(p,20),[f.row('services',service)],{['ticket_'+service]:'other'}));
 };
 const first=move().change;
 f.write([f.change('reschedule_requests',first.request,'close_reschedule_request',{outcome:'exchange_unavailable',old_ticket_action:false})]);
 const purchase=f.row('needs',ids.ticketNeed.need).purchase_task_id;
 move();
 const m=f.model();
 assert.equal(m.sources.reschedule_requests.filter(r=>r.state==='open').length,0);
 assert.equal(f.row('needs',ids.ticketNeed.need).purchase_task_id,purchase);
 assert.equal(f.row('items',purchase).state,'open');
 assert.equal(m.derived.placements.find(d=>d.id===id).readiness,'needs_preparation');
});

test('returning to the original ticket leaves a follow-up for the spare rather than another exchange',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),id=ids.tower.placement,service=ids.ticket.service;
 const start=f.row('placements',id);
 const first=f.write(ticketTimeCommands(f.model().sources,start,shifted(start,20),[f.row('services',service)],{['ticket_'+service]:'other'})).change;
 f.write([f.change('reschedule_requests',first.request,'close_reschedule_request',{outcome:'exchange_unavailable',old_ticket_action:true})]);
 const purchase=f.row('needs',ids.ticketNeed.need).purchase_task_id;
 f.write([f.change('items',purchase,'set_task_state',{state:'done'})]);
 const p=f.row('placements',id),before=f.model(),slot=shifted(p,-20);
 const fresh=before.sources.services.find(v=>v.purchased_for_task_id===purchase);
 const {tickets}=ticketTimeReviewFields(before,p,slot);
 f.write(ticketTimeCommands(before.sources,p,slot,tickets,{['ticket_'+service]:'fits',['ticket_'+fresh.id]:'other'}));
 const after=f.model();
 assert.equal(after.sources.reschedule_requests.filter(r=>r.state==='open').length,0);
 assert.equal(after.derived.placements.find(d=>d.id===id).readiness,'ready');
 assert.equal(f.row('services',service).route_disposition,null);
 assert.equal(f.row('services',fresh.id).route_disposition,'follow_up');
 const follow=after.sources.items.filter(t=>t.state==='open'&&t.id.startsWith('ticket-follow-up-'));
 assert.equal(follow.length,1);
 assert.ok(after.sources.service_tasks.some(l=>l.task_id===follow[0].id&&l.service_id===fresh.id));
});

const attachment=(taskId,title)=>[
 {key:'file',type:'create_document',data:{kind:'link',title,external_url:'https://example.com/'+encodeURIComponent(title)}},
 {key:'attach',type:'attach_task_document',expected_version:0,task_id:taskId,document_id:ref('file','document')}
];

test('the readiness strip counts a purchase and a task result once each, including after completion',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),p=ids.tower.placement;
 const x=f.write([
  {key:'need',type:'create_need',data:{kind:'task_result',label:'Подтверждение встречи'}},
  {key:'target',type:'set_need_target',expected_version:0,need_id:ref('need','need'),placement_id:p,data:{}},
  {key:'task',type:'ensure_preparation',need_id:ref('need','need'),expected_version:1,as_result:true,data:{title:'Уточнить время встречи'}}
 ]);
 const card=()=>placementCard(f.model(),f.row('placements',p));
 assert.match(card(),/Нужна подготовка[\s\S]*1 из 2/);
 assert.ok(card().includes('data-id="placement-preparation:'+p+'"'));
 for(const allowed of [true,false]){
  const summary=detail(f.model(),'placement-preparation',p,allowed).html.split('<details')[0];
  assert.equal(summary.match(/data-id="item:/g)?.length,2);
  assert.ok(summary.includes('data-id="item:'+x.task.item+'"'));
  assert.ok(summary.includes('data-id="item:'+ids.ticketTask.item+'"'));
  assert.doesNotMatch(summary,/Подтверждение встречи|Не обеспечено/);
 }
 f.write([f.change('items',x.task.item,'set_task_state',{state:'done'})]);
 assert.match(card(),/Всё готово[\s\S]*2 из 2/);
 f.write([f.change('needs',x.need.need,'set_need_lifecycle',{lifecycle:'waived',reason:'Встреча не нужна'})]);
 assert.match(card(),/Всё готово[\s\S]*1 из 1/);
 assert.ok(card().includes('data-id="item:'+ids.ticketTask.item+'"'));
});

test('a legacy producer stays open and linked below the confirmed booking',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),p=ids.hotel.placement,need=ids.hotelNeed.need,task=ids.hotelTask.item;
 const m=f.model(),before=JSON.stringify(m.sources);
 const card=placementCard(m,f.row('placements',p));
 assert.match(card,/Всё готово[\s\S]*1 из 1/);
 assert.ok(card.includes('data-id="purchase:'+need+'"'));
 assert.ok(!card.includes('data-id="item:'+task+'"'));
 for(const allowed of [true,false]){
  const summary=detail(m,'placement-preparation',p,allowed).html;
  assert.ok(summary.includes('data-id="purchase:'+need+'"'));
  const receipt=detail(m,'purchase',need,allowed).html;
  assert.match(receipt,/Подтверждено[\s\S]*Связанная задача[\s\S]*Выбрать и забронировать жильё[\s\S]*Открыта/);
  assert.equal(receipt.split('data-id="item:'+task+'"').length,2);
  assert.doesNotMatch(receipt,/complete-purchase|new-document/);
  if(!allowed)assert.doesNotMatch(receipt,/edit-slot/);
 }
 assert.equal(JSON.stringify(m.sources),before);
 assert.equal(f.row('items',task).state,'open');
 const reserve=viewedModel(m,{[ids.decision.decision]:ids.early.option});
 assert.match(placementCard(reserve,f.row('placements',ids.alternative.placement)),/Нужна проверка[\s\S]*1 из 2/);
 assert.match(detail(reserve,'placement-preparation',ids.alternative.placement,true).html,/data-id="variant-purchase:/);
 f.write([f.change('services',ids.hotelService.service,'set_service_state',{state:'cancelled',reason:'Бронь отменена'})]);
 const pending=placementCard(f.model(),f.row('placements',p));
 assert.match(pending,/0 из 1/);
 assert.ok(!pending.includes('data-id="purchase:'+need+'"'));
});

test('a confirmed stay without a purchase task opens its existing reservation and shared file once',async t=>{
 const f=await routeFixture(t),ids=extendedStayScenario(f),p=ids.riverHotel.placement,id=ids.riverHotelNeed.need;
 f.write([
  {key:'file',type:'create_document',data:{kind:'link',title:'Ваучер проживания',external_url:'https://example.test/booking'}},
  ...[null,ids.riverService.service].map((service,i)=>({key:'bind'+i,type:'attach_document',expected_version:0,
   document_id:ref('file','document'),booking_id:ids.riverBooking.booking,...(service?{service_id:service}:{})}))
 ]);
 const model=f.model(),card=placementCard(model,f.row('placements',p));
 assert.ok(card.includes('data-id="purchase:'+id+'"'));
 assert.match(card,/Всё готово[\s\S]*1 из 1/);
 for(const allowed of [true,false]){
  const view=detail(model,'purchase',id,allowed);
  assert.equal(view.title,'Отель у реки');
  assert.match(view.html,/Всё готово[\s\S]*Проживание у реки[\s\S]*Подтверждено/);
  assert.equal(view.html.match(/Ваучер проживания/g)?.length,1);
  assert.doesNotMatch(view.html,/Открыта|complete-purchase|new-document|remove-attachment/);
  if(!allowed)assert.doesNotMatch(view.html,/edit-slot/);
 }
});

test('a time check with two neighbours counts once and does not imply a ticket',async t=>{
 const f=await routeFixture(t),ids=manualRouteDemoScenario(f),p=ids.coffee.placement;
 const card=placementCard(f.model(),f.row('placements',p));
 assert.match(card,/Нужна проверка[\s\S]*0 из 1/);
 const summary=detail(f.model(),'placement-preparation',p,false).html;
 assert.match(summary,/Время из маршрута[\s\S]*Проверка времени/);
 assert.doesNotMatch(summary,/для билета|edit-slot/);
 assert.equal(summary.match(/недостаточно запаса/g)?.length,2);
});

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
  assert.doesNotMatch(detail(f.model(),'item',result.change.item,true).html,/Вернуть в работу/);
  assert.throws(()=>f.preview([f.change('items',result.change.item,'set_task_state',{state:'open'})]),
   e=>e.details?.code==='EXCHANGE_ALREADY_RESOLVED');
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
 assert.equal(requiredTaskOutcome(f.model().sources,request.task_id),'exchange');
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
 assert.doesNotMatch(taskHtml(true),/data-route-action="task-state"/);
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

function trainChoices(f){
 const r=routeUIScenario(f),idx=r.decision.decision;
 const at=day=>({precision:'exact',starts_at:'2035-01-0'+day+'T02:00:00.000Z',ends_at:'2035-01-0'+day+'T03:00:00.000Z',start_timezone:'Asia/Taipei',end_timezone:'Asia/Taipei'});
 const x=f.write([{key:'train',type:'create_item',scope_id:r.normal.scope,data:{kind:'transport',title:'Поезд'}},
 {key:'time',type:'upsert_placement',id:ref('train','placement'),expected_version:1,data:at(7)},
 {key:'n',type:'create_need',data:{kind:'transport',label:'Билеты на поезд',criteria:{schema_version:1,ticket_count:2}}},
 {key:'task',type:'ensure_preparation',need_id:ref('n','need'),expected_version:1,purchase:true,data:{title:'Купить билеты на поезд'}},
 {key:'target',type:'set_need_target',expected_version:0,need_id:ref('n','need'),placement_id:ref('train','placement'),data:{}}]);
 const added=f.write([{key:'copy',type:'add_variant_placement',item_id:x.train.item,expected_version:f.row('items',x.train.item).version,option_id:r.early.option,source_placement_id:x.train.placement},
 {key:'time',type:'upsert_placement',id:ref('copy','placement'),expected_version:1,data:at(6)}]);
 const pid=added.copy.placement, tid=f.model().sources.need_targets.find(l=>l.placement_id===pid).id;
 const choose=option_id=>f.write([f.change('decisions',idx,'choose_working',{option_id,manual_route:true})]);
 const reserve=()=>viewedModel(f.model(),{[idx]:r.early.option});
 const followUps=()=>f.model().sources.items.filter(t=>t.state==='open'&&t.id.startsWith('ticket-follow-up-'));
 const buy=()=>{
  const owner=prepareVariantPurchase(f.model(),tid);
  return f.preview([...owner.commands,{key:'complete',type:'set_task_state',id:owner.task_id,expected_version:owner.version,state:'done'}]);
 };
 return {r,x,tid,pid,reserve,choose,followUps,buy};
}

test('the reserve train keeps its own date and attachments through working option changes',async t=>{
 const f=await routeFixture(t),{r,x,tid,pid,reserve,choose,followUps,buy}=trainChoices(f);
 const card=(model,p)=>placementCard(model,f.row('placements',p));
 assert.match(card(reserve(),pid),new RegExp('variant-purchase:'+tid));
 const view=allowed=>detail(f.model(),'variant-purchase',tid,allowed).html;
 assert.doesNotMatch(view(false),/complete-variant-purchase|new-document/);
 assert.match(view(true),/Вариант 2[\s\S]*6 янв\./);
 const owner=prepareVariantPurchase(f.model(),tid);
 assert.throws(()=>f.preview([{...owner.commands[0],placement_version:999}]),/Пункт или вариант изменился/);
 const draft=f.write([...owner.commands,...attachment(owner.task_id,'Только 6 января')]);
 assert.match(view(true),/Только 6 января/);
 assert.equal(prepareVariantPurchase(f.model(),tid).task_id,draft.purchase.item);
 assert.equal(followUps().length,0);
 assert.match(card(reserve(),pid),/0 из 1/);
 const proposal=buy(),before=f.model();
 f.apply(proposal);
 const summary=changeSummary(proposal.preview,f.model().sources,before).html;
 assert.match(summary,/Билет вне рабочего маршрута\. Появится задача\. Подходит для варианта 2/);
 assert.doesNotMatch(summary,/Прежний билет/);
 assert.match(card(f.model(),x.train.placement),/0 из 1/);
 assert.doesNotMatch(card(f.model(),x.train.placement),/Нужна проверка/);
 assert.match(card(reserve(),pid),/1 из 1/);
 for(const allowed of [true,false]){
  const receipt=view(allowed);
  assert.match(receipt,/Вариант 2 · Всё готово/);
  assert.equal(receipt.match(/Только 6 января/g)?.length,1);
  assert.doesNotMatch(receipt,/complete-variant-purchase|new-document|remove-attachment|7 янв\./);
 }
 assert.doesNotMatch(detail(f.model(),'item',x.task.item,true).html,/Только 6 января/);
 assert.equal(f.row('items',x.task.item).state,'open');
 assert.equal(followUps().length,1);
 const review=followUps()[0],ticket=returnableTicket(f.model(),review.id);
 assert.equal(ticket.date_start,'2035-01-06');
 assert.throws(()=>f.preview([f.change('items',review.id,'set_task_state',{state:'in_progress'})]),/результат возврата билета/);
 assert.match(detail(f.model(),'item',review.id,true).html,/Только 6 января[\s\S]*Подходит для варианта 2/);
 choose(r.early.option);
 assert.equal(followUps().length,0);
 assert.equal(returnableTicket(f.model(),review.id),null);
 assert.equal(f.row('needs',x.n.need).purchase_task_id,draft.purchase.item);
 assert.equal(f.model().derived.tasks.find(d=>d.id===x.task.item).applicable,false);
 assert.equal(variantPurchase(f.model(),tid),null);
 choose(r.normal.option);
 assert.equal(f.row('needs',x.n.need).purchase_task_id,x.task.item);
 assert.equal(followUps().length,1);
 assert.equal(returnableTicket(f.model(),followUps()[0].id).id,ticket.id);
 assert.equal(f.model().sources.booking_documents.filter(l=>l.service_id===ticket.id).length,1);
});

test('removing the unused alternative keeps the purchase and its review without a stale warning',async t=>{
 const f=await routeFixture(t),{r,tid,followUps,buy}=trainChoices(f);
 f.apply(buy());
 const [review]=followUps(),before=f.model(),ticket=returnableTicket(before,review.id);
 assert.match(detail(before,'item',review.id,true).html,/Подходит для варианта 2/);
 f.write([f.change('options',r.early.option,'archive_option')]);
 assert.deepEqual(followUps().map(t=>t.id),[review.id]);
 assert.equal(returnableTicket(f.model(),review.id).id,ticket.id);
 assert.doesNotMatch(detail(f.model(),'item',review.id,true).html,/Подходит для варианта/);
 assert.throws(()=>prepareVariantPurchase(f.model(),tid),/Покупка изменилась/);
});

test('a ticket purchased on the working train does not move to a different departure',async t=>{
 const f=await routeFixture(t),{r,x,pid,reserve,choose,followUps}=trainChoices(f);
 f.write(attachment(x.task.item,'Только 7 января'));
 f.write([f.change('items',x.task.item,'set_task_state',{state:'done'})]);
 assert.match(placementCard(reserve(),f.row('placements',pid)),/0 из 1/);
 const before=f.model(),swap=f.preview([f.change('decisions',r.decision.decision,'choose_working',{option_id:r.early.option,manual_route:true})]);
 f.apply(swap);
 assert.equal(followUps().length,1);
 const summary=changeSummary(swap.preview,f.model().sources,before).html;
 assert.match(summary,/7 янв\. · 10:00[^]*Прежний билет останется действующим[^]*Подходит для варианта 1/);
 const next=f.row('needs',x.n.need).purchase_task_id;
 assert.ok(next&&next!==x.task.item);
 assert.doesNotMatch(detail(f.model(),'item',next,true).html,/Только 7 января/);
 f.write([f.change('items',next,'set_task_state',{state:'done'})]);
 choose(r.normal.option);
 assert.equal(followUps().length,1);
 assert.equal(returnableTicket(f.model(),followUps()[0].id).date_start,'2035-01-06');
 assert.equal(f.model().sources.services.filter(v=>v.title==='Поезд').length,2);
 const [active,other]=registry(f.model()).split('Билеты вне маршрута');
 assert.match(active,/Поезд[^]*7 янв\. · 10:00/);
 assert.match(other,/Поезд[^]*6 янв\. · 10:00/);
});

test('a visit that only exists in a spare option reuses its own task without adding it to the working list',async t=>{
 const f=await routeFixture(t),r=routeUIScenario(f);
 const at=day=>({precision:'exact',starts_at:'2035-01-0'+day+'T02:00:00.000Z',ends_at:'2035-01-0'+day+'T03:00:00.000Z',start_timezone:'Asia/Taipei',end_timezone:'Asia/Taipei'});
 const x=f.write([{key:'event',type:'create_item',scope_id:r.early.scope,data:{kind:'visit',title:'Вход в галерею'}},{key:'time',type:'upsert_placement',id:ref('event','placement'),expected_version:1,data:at(6)},{key:'n',type:'create_need',data:{kind:'admission',label:'Билет в галерею'}},{key:'task',type:'ensure_preparation',need_id:ref('n','need'),expected_version:1,purchase:true,data:{title:'Купить билет в галерею'}},{key:'target',type:'set_need_target',expected_version:0,need_id:ref('n','need'),placement_id:ref('event','placement'),data:{}}]);
 const tid=f.model().sources.need_targets.find(l=>l.placement_id===x.event.placement).id;
 const taskId=x.task.item;
 assert.equal(f.model().derived.tasks.find(d=>d.id===taskId).applicable,false);
 const owner=prepareVariantPurchase(f.model(),tid);
 assert.equal(owner.task_id,taskId);
 f.write([f.change('items',taskId,'set_task_state',{state:'done'})]);
 assert.equal(variantPurchase(f.model(),tid).coverage.status,'satisfied');
 const reviews=()=>f.model().sources.items.filter(t=>t.state==='open'&&t.id.startsWith('ticket-follow-up-'));
 assert.equal(reviews().length,1);
 assert.match(detail(f.model(),'item',reviews()[0].id,true).html,/Подходит для варианта 2/);
 f.write([f.change('decisions',r.decision.decision,'choose_working',{option_id:r.early.option,manual_route:true})]);
 assert.equal(reviews().length,0);
 assert.equal(f.row('items',taskId).state,'done');
});
