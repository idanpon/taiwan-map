import {plannedNights,bookedNights,nightLabel,nightRanges} from './planning-stay-nights.js';
import {invalid,reference} from './planning-domain-common.js';
import {activeNeedTargets,activePlacement,derivePreparation,live,matchTime,matchPlace} from './planning-readiness.js';
import {recordTicketFit,rememberedTicketFit} from './planning-ticket-reviews.js';

const purchaseKinds={admission:'admission',transport:'transport',accommodation:'stay'};
const open=task=>live(task)&&['open','in_progress'].includes(task.state);
const subjects=request=>JSON.parse(request.ticket_subjects_json||'[]');
const hasResult=projection=>projection?.status==='satisfied';
const inUse=projection=>Boolean(projection?.placement_ids.length);

export function reconcileTickets({sources:s,before,ids,trip,audit,mark,now,createItem},commands){
 const row=(collection,id)=>s[collection].find(r=>r.id===id&&live(r));
 const by=(collection,field,value)=>s[collection].filter(r=>live(r)&&r[field]===value);
 const activeNeeding=()=>s.needs.filter(n=>live(n)&&Object.hasOwn(purchaseKinds,n.kind)&&n.lifecycle==='active'&&activeNeedTargets(s,n).length);
 const nextId=(collection,prefix)=>{
  let count=s[collection].length;
  while(s[collection].some(r=>r.id===prefix+count))count++;
  return prefix+count;
 };
 const add=(collection,prefix,properties)=>{
  const value={id:nextId(collection,prefix),trip_id:trip.id,...properties,...audit};
  s[collection].push(value);mark(collection,value);return value;
 };
 const complete=task=>{
  if(!open(task))return;
  task.state='done';task.completed_at=now;mark('items',task);
 };
 const close=request=>{
  request.state='closed';mark('reschedule_requests',request);
  if(!by('reschedule_requests','task_id',request.task_id).some(r=>r.state==='open'))complete(row('items',request.task_id));
 };
 const completed=new Set(s.items.filter(task=>task.kind==='task'&&task.state==='done'&&
  before.items.find(i=>i.id===task.id)?.state!=='done').map(task=>task.id));
 const reopened=new Set(commands.filter(c=>c.type==='set_task_state'&&c.state==='open').map(c=>reference(c.id,ids,'item')));
 const beforeReadiness=derivePreparation(before,now,{usePurchaseState:false});
 const manualRoute=commands.some(c=>c.manual_route===true);
 const changedChoice=commands.some(c=>['choose_working','accept_decision','clear_working'].includes(c.type));
 const needCovered=(projection,needId)=>hasResult(projection.needs.find(n=>n.id===needId));
 const usableAt=(service,p)=>live(service)&&service.state==='confirmed'&&
  (rememberedTicketFit(s,p,service)===1&&matchTime(p,service,null)!=='mismatch'||rememberedTicketFit(s,p,service)!==0&&matchTime(p,service,null)==='match');

 function retainTaskFiles(task,service){
  const files=by('booking_documents','service_id',service.id);
  for(const attachment of by('task_documents','task_id',task.id)){
   if(!files.some(file=>file.document_id===attachment.document_id))
    add('booking_documents','ticket-file-',{booking_id:service.booking_id,service_id:service.id,document_id:attachment.document_id});
  }
 }

 function adoptTicket(task,need,p){
  for(const binding of by('need_services','need_id',need.id)){
   const service=row('services',binding.service_id);
   if(!service||service.state!=='confirmed'||service.purchased_for_task_id||
    service.kind!==purchaseKinds[need.kind]||matchPlace(s,p,service,binding)==='mismatch'||matchTime(p,service,null)==='mismatch'||
    rememberedTicketFit(s,p,service)===0)continue;
   service.purchased_for_task_id=task.id;
   mark('services',service);
   recordTicketFit({sources:s,audit,mark,trip},p,service,true);
   retainTaskFiles(task,service);
  }
 }

 function ticketResult(task,need,p,previous,dates=null,existingBooking=null){
  const event=row('items',p.item_id),kind=purchaseKinds[need.kind];
  const category={admission:'activity',stay:'lodging',transport:'other'}[kind];
  const booking=existingBooking|| (previous?row('bookings',previous.booking_id):null)||add('bookings','ticket-booking-',{category,provider_name:'',reference:null,note:'',source_urls:'[]'});
  const service=add('services','ticket-service-',{
   booking_id:booking.id,kind,state:'confirmed',title:event.title,validity:dates?'date_range':'unknown',starts_at:p.starts_at,ends_at:p.ends_at,
   start_timezone:p.start_timezone,end_timezone:p.end_timezone,date_start:dates?.start??p.date_start,date_end:dates?.end??p.date_end,capacity_units:need.required_units??1,unit_type:need.unit_type,
   hold_expires_at:null,arrival_lead_minutes:null,exit_allowance_minutes:null,terms_json:'{"schema_version":1}',source_url:null,
   replaces_service_id:previous?.id??null,origin:'manual',purchased_for_task_id:task.id,route_disposition:null
  });
  if(dates){
   for(const place of by('placement_places','placement_id',p.id).filter(l=>l.role==='lodging'&&l.selection==='chosen'))
    add('service_places','stay-place-',{service_id:service.id,place_id:place.place_id,role:'lodging',label_snapshot:place.label_snapshot});
  }else recordTicketFit({sources:s,audit,mark,trip},p,service,true);
  add('need_services','ticket-binding-',{need_id:need.id,service_id:service.id,allocated_units:need.required_units??1,
   use_mode:'exclusive',context_note:'',place_match_override:'none',place_match_context_hash:null});
  retainTaskFiles(task,service);
  if(previous){previous.state='superseded';mark('services',previous);}
  return service;
 }

 function oldTicketTask(service){
  const current=by('service_tasks','service_id',service.id).find(l=>l.action==='review'&&open(row('items',l.task_id)));
  if(current){service.route_disposition='follow_up';mark('services',service);return;}
  const title=('Разобраться с билетом: '+service.title).slice(0,300);
  const task=createItem(nextId('items','ticket-follow-up-'),null,{kind:'task',title});
  add('service_tasks','ticket-follow-up-link-',{service_id:service.id,task_id:task.id,action:'review'});
  service.route_disposition='follow_up';mark('services',service);
 }

 // A supplier cancellation is explicit. Calendar changes only reconcile the task.
 const stayLinks=s.service_tasks.filter(l=>live(l)&&l.stay_followup_json);
 const parseFollow=l=>JSON.parse(l.stay_followup_json);
 for(const c of commands.filter(c=>c.type==='set_task_state')){
  const links=stayLinks.filter(l=>l.task_id===reference(c.id,ids,'item'));
  if(!links.length){if(c.stay_outcome)invalid('STAY_TASK_REQUIRED','Нужна задача по отмене брони.');continue;}
  if(c.state==='done'&&!['cancelled','impossible'].includes(c.stay_outcome))invalid('STAY_OUTCOME_REQUIRED','Укажите результат отмены у поставщика.');
  if(c.stay_outcome&&!['cancelled','impossible'].includes(c.stay_outcome))invalid('INVALID_STAY_OUTCOME','Укажите результат отмены.');
  if(c.stay_outcome&&c.state!=='done')invalid('INVALID_STAY_OUTCOME','Результат указывают при завершении задачи.');
  for(const link of links){
   const entry=parseFollow(link),service=row('services',link.service_id);
   if(c.state==='in_progress'&&!entry.sent)entry.sent=entry.nights;
   if(c.stay_outcome==='cancelled'&&service){
    service.cancelled_nights_json=JSON.stringify([...new Set([...JSON.parse(service.cancelled_nights_json||'[]'),...(entry.sent||entry.nights)])].sort());
    mark('services',service);
   }
   if(c.stay_outcome){entry.outcome=c.stay_outcome;entry.resolved=entry.sent||entry.nights;}
   link.stay_followup_json=JSON.stringify(entry);mark('service_tasks',link);
  }
 }

 for(const c of commands.filter(c=>c.type==='close_reschedule_request'&&c.outcome==='exchange_unavailable')){
  const request=row('reschedule_requests',reference(c.id,ids,'request'));
  const affected=subjects(request);
  if(!affected.length)invalid('TICKET_EXCHANGE_UNAVAILABLE','Для этого запроса обмен билета не указан.');
  close(request);
  for(const {service_id} of affected){
   const service=row('services',service_id);
   if(!service)continue;
   if(c.old_ticket_action)oldTicketTask(service);
   else{service.route_disposition='unused';mark('services',service);}
  }
 }

 for(const request of s.reschedule_requests.filter(r=>live(r)&&r.state==='open'&&r.ticket_subjects_json)){
  const affected=subjects(request);
  const p=row('placements',request.placement_id),task=row('items',request.task_id);
  if(!activePlacement(s,p)){close(request);continue;}
  const sufficient=affected.every(part=>part.service_id?usableAt(row('services',part.service_id),p)||
   s.services.some(v=>live(v)&&v.replaces_service_id===part.service_id&&usableAt(v,p)):false);
  if(sufficient){close(request);continue;}
  if(completed.has(task?.id)){
   for(const part of affected){
    const previous=row('services',part.service_id);
    if(previous&&usableAt(previous,p))continue;
    for(const id of part.need_ids){
     const need=row('needs',id);
     if(!need||need.lifecycle!=='active')continue;
     ticketResult(task,need,p,previous);
    }
   }
   close(request);
  }
 }

 for(const need of activeNeeding()){
  const task=row('items',need.purchase_task_id);
  if(completed.has(task?.id))adoptTicket(task,need,activeNeedTargets(s,need)[0]);
 }
 let projected=derivePreparation(s,now,{usePurchaseState:false});
 for(const need of activeNeeding()){
  const task=row('items',need.purchase_task_id);
  const p=activeNeedTargets(s,need)[0];
  const covered=needCovered(projected,need.id);
  if(completed.has(task?.id)&&!covered){
   if(need.kind==='accommodation'){
    const target=projected.needs.find(n=>n.id===need.id)?.targets.find(v=>v.placement_id===p.id);
    const missing=target?.units.filter(u=>u.status!=='satisfied'&&u.status!=='waived'&&!u.candidates.some(c=>c.pending)).map(u=>u.night)||plannedNights(p);
    let booking=null;
    for(const range of nightRanges(missing)){
     const service=ticketResult(task,need,p,null,range,booking);booking=row('bookings',service.booking_id);
    }
   }else ticketResult(task,need,p);
   continue;
  }
  if(covered&&task?.id.startsWith('ticket-purchase-')&&!reopened.has(task.id))complete(task);
 }
 projected=derivePreparation(s,now,{usePurchaseState:false});
 for(const need of activeNeeding()){
  if(needCovered(projected,need.id))continue;
  const task=row('items',need.purchase_task_id),oldNeed=before.needs.find(n=>n.id===need.id);
  if(open(task))continue;
  if(need.kind==='accommodation'){
   const missing=projected.needs.find(n=>n.id===need.id)?.targets.flatMap(t=>t.units.filter(u=>!['satisfied','waived'].includes(u.status)));
   if(missing?.length&&missing.every(u=>u.candidates.some(c=>by('service_tasks','service_id',c.service_id).some(l=>
    l.stay_followup_json&&row('items',l.task_id)?.state==='in_progress'&&JSON.parse(l.stay_followup_json).sent?.includes(u.night)))))continue;
  }
  const placementIds=new Set(activeNeedTargets(s,need).map(p=>p.id));
  if(s.reschedule_requests.some(r=>live(r)&&r.state==='open'&&placementIds.has(r.placement_id)&&subjects(r).some(part=>part.need_ids.includes(need.id))))continue;
  // Legacy requirements keep their existing purchase entry point until a purchase or choice affects them.
  const switchedIn=activeNeedTargets(s,need).some(p=>!activePlacement(before,before.placements.find(q=>q.id===p.id))&&Boolean(s.items.find(i=>i.id===p.item_id)?.route_owner_decision_id));
  const pendingBefore=s.reschedule_requests.some(r=>live(r)&&r.ticket_subjects_json&&subjects(r).some(part=>part.need_ids.includes(need.id)));
  const newlyActive=!oldNeed||!activeNeedTargets(before,oldNeed).length||oldNeed.lifecycle!=='active';
  // Existing explicit producing tasks keep their own completion semantics and entry point.
  if(!task&&by('need_tasks','need_id',need.id).some(l=>l.relation==='produce'&&open(row('items',l.task_id))))continue;
  if(!task&&!newlyActive&&!pendingBefore&&!switchedIn&&!(oldNeed&&needCovered(beforeReadiness,need.id)))continue;
  if(task?.state==='done'&&!by('need_services','need_id',need.id).length&&!pendingBefore)continue;
  const base=need.kind==='accommodation'?'Забронировать жильё':'Купить билеты';
  const ticketLabel=need.kind!=='accommodation'&&/^билеты?(?=\s|$)/iu.test(need.label);
  const title=(ticketLabel?'Купить '+need.label.replace(/^Б/,'б'):base+': '+need.label).slice(0,300);
  const replacement=createItem(nextId('items','ticket-purchase-'),null,{kind:'task',title,task_activation:'linked_needs'});
  add('need_tasks','ticket-purchase-link-',{need_id:need.id,task_id:replacement.id,relation:'produce'});
  need.purchase_task_id=replacement.id;mark('needs',need);
 }

 projected=derivePreparation(s,now,{usePurchaseState:false});
 const lodgingServices=s.services.filter(v=>live(v)&&v.kind==='stay');
 for(const [bookingId,services] of Map.groupBy(lodgingServices,v=>v.booking_id)){
  const serviceIds=new Set(services.map(v=>v.id));
  const links=stayLinks.filter(l=>serviceIds.has(l.service_id));
  let task=links.map(l=>row('items',l.task_id)).find(open);
  const remaining=[];
  for(const service of services){
   const actual=projected.services.find(v=>v.id===service.id);
   const old=beforeReadiness.services.find(v=>v.id===service.id);
   const ignored=new Set(links.filter(l=>l.service_id===service.id&&parseFollow(l).outcome==='impossible').flatMap(l=>parseFollow(l).resolved));
   const oldUse=new Set(old?.used_nights||[]);
   const prior=links.find(l=>l.task_id===task?.id&&l.service_id===service.id);
   const oldPlan=prior?parseFollow(prior):null;
   const unused=actual?.effective_state==='confirmed'?actual.unused_nights.filter(day=>!ignored.has(day)):[];
   // Unassigned historical bookings do not spontaneously acquire cancellation tasks.
   if(!oldPlan&&!unused.some(day=>oldUse.has(day)))continue;
   const outstanding=oldPlan?.sent?oldPlan.sent:unused;
   if(!outstanding.length&& !prior)continue;
   if(!task&&outstanding.length)task=createItem(nextId('items','stay-cancel-'),null,{kind:'task',title:'Отменить бронь'});
   if(!task)continue;
   const data=JSON.stringify({...oldPlan,nights:unused});
   if(prior){if(prior.stay_followup_json!==data){prior.stay_followup_json=data;mark('service_tasks',prior);}}
   else add('service_tasks','stay-cancel-link-',{service_id:service.id,task_id:task.id,action:'cancel',stay_followup_json:data});
   remaining.push(...outstanding);
  }
  if(!task)continue;
  if(!remaining.length){complete(task);continue;}
  const whole=services.every(v=>bookedNights(v).every(day=>remaining.includes(day))&&!projected.services.find(d=>d.id===v.id)?.used_nights.length);
  const title=whole?'Отменить бронь':(remaining.length===1?'Убрать из брони ночь ':'Убрать из брони ночи ')+nightRanges(remaining).map(nightLabel).join(', ');
  if(task.title!==title){task.title=title.slice(0,300);mark('items',task);}
 }
 for(const service of s.services.filter(v=>live(v)&&v.kind!=='stay')){
  if(!['confirmed','held'].includes(service.state)){
   if(service.route_disposition){
    service.route_disposition=null;mark('services',service);
    for(const link of by('service_tasks','service_id',service.id))if(link.task_id.startsWith('ticket-follow-up-'))complete(row('items',link.task_id));
   }
   continue;
  }
  const current=projected.services.find(v=>v.id===service.id);
  if(inUse(current)&&service.route_disposition){
   service.route_disposition=null;mark('services',service);
   for(const link of by('service_tasks','service_id',service.id).filter(l=>l.action==='review')){
    if(link.task_id.startsWith('ticket-follow-up-'))complete(row('items',link.task_id));
   }
  }else if(!inUse(current)&&!service.route_disposition){
   const inExchange=s.reschedule_requests.some(r=>live(r)&&r.state==='open'&&subjects(r).some(part=>part.service_id===service.id));
   const detachedByChoice=commands.some(c=>['archive_item','archive_placement','set_participation','set_route_state'].includes(c.type));
   if(!inExchange&&(service.purchased_for_task_id||manualRoute||changedChoice||detachedByChoice)&&inUse(beforeReadiness.services.find(v=>v.id===service.id)))oldTicketTask(service);
  }
  if(service.route_disposition==='follow_up'&&by('service_tasks','service_id',service.id).some(l=>completed.has(l.task_id))){
   service.route_disposition='unused';mark('services',service);
  }
 }
}
