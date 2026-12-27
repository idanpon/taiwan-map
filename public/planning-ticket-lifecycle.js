import {plannedNights,bookedNights,nightLabel,nightRanges} from './planning-stay-nights.js';
import {invalid,reference} from './planning-domain-common.js';
import {assignedUnits,activeNeedTargets,placementPurchase,purchaseContext,activePlacement,derivePreparation,live,matchTime,matchPlace,serviceState} from './planning-readiness.js';
import {recordTicketFit,rememberedTicketFit} from './planning-ticket-reviews.js';

const purchaseKinds={admission:'admission',transport:'transport',accommodation:'stay'};
const open=task=>live(task)&&['open','in_progress'].includes(task.state);
const subjects=request=>JSON.parse(request.ticket_subjects_json||'[]');
const hasResult=projection=>projection?.status==='satisfied';
const inUse=projection=>Boolean(projection?.placement_ids.length);

function ticketUsableAt(s,service,p){
 if(!live(service)||service.state!=='confirmed')return false;
 const answer=rememberedTicketFit(s,p,service),time=matchTime(p,service,null);
 return answer===1?time!=='mismatch':answer!==0&&time==='match';
}

export function restoredExchange(s,id){
 const requests=s.reschedule_requests.filter(r=>live(r)&&r.task_id===id);
 if(!requests.length||s.services.some(v=>live(v)&&v.purchased_for_task_id===id))return false;
 return requests.every(r=>{
  const p=s.placements.find(v=>v.id===r.placement_id),parts=subjects(r);
  return r.state==='closed'&&live(p)&&parts.length>0&&parts.every(part=>part.service_id&&
   ticketUsableAt(s,s.services.find(v=>v.id===part.service_id),p));
 });
}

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
 for(const id of reopened)if(before.items.some(t=>t.id===id&&t.state==='done')&&restoredExchange(before,id))
  invalid('EXCHANGE_ALREADY_RESOLVED','Билет снова подходит. Если время изменится, проверьте его при переносе.');
 const purchased=new Set();
 const beforeReadiness=derivePreparation(before,now,{usePurchaseState:false});
 const manualRoute=commands.some(c=>c.manual_route===true);
 const changedChoice=commands.some(c=>['choose_working','accept_decision','clear_working'].includes(c.type));
 const needCovered=(projection,needId)=>hasResult(projection.needs.find(n=>n.id===needId));
 const exchangeable=service=>live(service)&&['confirmed','held'].includes(serviceState(service,now));
 const usableAt=(service,p)=>ticketUsableAt(s,service,p);

 function retainTaskFiles(task,service){
  const files=by('booking_documents','service_id',service.id);
  for(const attachment of by('task_documents','task_id',task.id)){
   if(!files.some(file=>file.document_id===attachment.document_id))
    add('booking_documents','ticket-file-',{booking_id:service.booking_id,service_id:service.id,document_id:attachment.document_id});
  }
 }

 function adoptTicket(task,need,p){
  const bindings=by('need_services','need_id',need.id);
  // A top-up has its own receipt. Keep the existing portion and its files independent, also on reopen.
  const prior=beforeReadiness.needs.find(n=>n.id===need.id)?.targets.find(t=>t.placement_id===p.id);
  if(prior?.status==='partial'||bindings.some(b=>row('services',b.service_id)?.purchased_for_task_id===task.id))return;
  for(const binding of bindings){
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

 function ticketResult(task,need,p,{previous,dates,existingBooking,quantity}={}){
  // A split ticket covers its assigned share, not the entire requirement again.
  const link=previous&&by('need_services','service_id',previous.id).find(l=>l.need_id===need.id);
  const units=quantity??(previous?assignedUnits(need,previous,link):need.required_units)??1;
  const event=row('items',p.item_id),kind=purchaseKinds[need.kind];
  const category={admission:'activity',stay:'lodging',transport:'other'}[kind];
  const booking=existingBooking|| (previous?row('bookings',previous.booking_id):null)||add('bookings','ticket-booking-',{category,provider_name:'',reference:null,note:'',source_urls:'[]'});
  const service=add('services','ticket-service-',{
   booking_id:booking.id,kind,state:'confirmed',title:event.title,validity:dates?'date_range':'unknown',starts_at:p.starts_at,ends_at:p.ends_at,
   start_timezone:p.start_timezone,end_timezone:p.end_timezone,date_start:dates?.start??p.date_start,date_end:dates?.end??p.date_end,capacity_units:units,unit_type:need.unit_type,
   hold_expires_at:null,arrival_lead_minutes:null,exit_allowance_minutes:null,terms_json:'{"schema_version":1}',source_url:null,
   replaces_service_id:previous?.id??null,origin:'manual',purchased_for_task_id:task.id,route_disposition:null
  });
  if(dates){
   for(const place of by('placement_places','placement_id',p.id).filter(l=>l.role==='lodging'&&l.selection==='chosen'))
    add('service_places','stay-place-',{service_id:service.id,place_id:place.place_id,role:'lodging',label_snapshot:place.label_snapshot});
  }else recordTicketFit({sources:s,audit,mark,trip},p,service,true);
  add('need_services','ticket-binding-',{need_id:need.id,service_id:service.id,allocated_units:units,
   use_mode:'exclusive',context_note:'',place_match_override:'none',place_match_context_hash:null});
  retainTaskFiles(task,service);
  if(!previous)purchased.add(service.id);
  if(previous){previous.state='superseded';mark('services',previous);}
  return service;
 }

 const closeFollowUp=service=>{
  for(const link of by('service_tasks','service_id',service.id)){
   if(link.action==='review'&&link.task_id.startsWith('ticket-follow-up-'))complete(row('items',link.task_id));
  }
 };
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
 for(const c of commands.filter(c=>c.type==='set_task_state'||c.type==='complete_preparation_task')){
  const taskId=reference(c.id,ids,'item');
  if(c.type==='set_task_state'&&taskId.startsWith('ticket-follow-up-')&&
     by('service_tasks','task_id',taskId).some(l=>l.action==='review')&&c.state!=='done')
   invalid('TICKET_OUTCOME_REQUIRED','Укажите результат возврата билета.');
  const links=stayLinks.filter(l=>l.task_id===taskId);
  if(!links.length){if(c.stay_outcome)invalid('STAY_TASK_REQUIRED','Нужна задача по отмене брони.');continue;}
  if(c.state!=='done'||!['cancelled','impossible'].includes(c.stay_outcome))invalid('STAY_OUTCOME_REQUIRED','Укажите результат отмены у поставщика.');
  if(!open(before.items.find(t=>t.id===links[0].task_id)))invalid('STAY_TASK_CLOSED','Задача по брони уже закрыта.',409);
  for(const link of links){
   const entry=parseFollow(link),service=row('services',link.service_id);
   // Older versions saved the exact nights already sent to the hotel.
   entry.resolved=entry.sent||entry.nights;
   entry.outcome=c.stay_outcome;
   if(c.stay_outcome==='cancelled'&&service){
    service.cancelled_nights_json=JSON.stringify([...new Set([...JSON.parse(service.cancelled_nights_json||'[]'),...entry.resolved])].sort());
    mark('services',service);
   }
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
   else{closeFollowUp(service);service.route_disposition='unused';mark('services',service);}
  }
 }

 for(const request of s.reschedule_requests.filter(r=>live(r)&&r.state==='open'&&r.ticket_subjects_json)){
  const original=subjects(request);
  const p=row('placements',request.placement_id),task=row('items',request.task_id);
  // An actual cancellation only takes this service out of a shared exchange.
  const affected=original.filter(part=>!part.service_id||exchangeable(row('services',part.service_id)));
  if(!activePlacement(s,p)){close(request);continue;}
  const sufficient=affected.every(part=>part.service_id?usableAt(row('services',part.service_id),p)||
   s.services.some(v=>live(v)&&v.replaces_service_id===part.service_id&&usableAt(v,p)):false);
  if(sufficient){close(request);continue;}
  if(affected.length!==original.length){
   request.ticket_subjects_json=JSON.stringify(affected);
   mark('reschedule_requests',request);
   if(task)mark('items',task);
  }
  if(completed.has(task?.id)){
   for(const part of affected){
    const previous=row('services',part.service_id);
    if(previous&&usableAt(previous,p))continue;
    for(const id of part.need_ids){
     const need=row('needs',id);
     if(!need||need.lifecycle!=='active')continue;
     ticketResult(task,need,p,{previous});
    }
   }
   close(request);
  }
 }

 // A draft for an alternative must not complete the working purchase. Keep the
 // working pointer in sync for existing clients and for the general task list.
 // Keep an existing working purchase with its original departure if a choice changes.
 for(const need of s.needs.filter(n=>live(n)&&n.purchase_task_id)){
  const link=by('need_tasks','need_id',need.id).find(l=>l.task_id===need.purchase_task_id&&l.relation==='produce');
  if(!link||link.purchase_placement_id)continue;
  const targets=by('need_targets','need_id',need.id);
  const old=before.needs.find(n=>n.id===need.id);
  const prev=old?activeNeedTargets(before,old):[];
  const p=prev.length===1?prev[0]:null;
  if(p&&targets.length>1&&targets.some(l=>l.placement_id===p.id)&&
     (completed.has(link.task_id)||by('task_documents','task_id',link.task_id).length||by('services','purchased_for_task_id',link.task_id).length)){
   link.purchase_placement_id=p.id;mark('need_tasks',link);
  }
  if(!p&&targets.length===1&&!activeNeedTargets(s,need).length&&completed.has(link.task_id)){
   link.purchase_placement_id=targets[0].placement_id;mark('need_tasks',link);
  }
 }
 const scoped=s.need_tasks.filter(l=>live(l)&&l.purchase_placement_id&&l.relation==='produce');
 for(const need of activeNeeding()){
  if(!scoped.some(l=>l.need_id===need.id))continue;
  const [p]=activeNeedTargets(s,need);
  const selected=placementPurchase(s,need,p.id);
  if(need.purchase_task_id!==selected){need.purchase_task_id=selected;mark('needs',need);}
 }
 function issuePurchase(task,need,p,target){
  const remaining=unit=>Math.max(1,(need.required_units??1)-(unit?.covered_units??0));
  if(need.kind!=='accommodation'){
   ticketResult(task,need,p,{quantity:remaining(target.units[0])});
   return;
  }
  const missing=target.units.filter(u=>!['satisfied','waived'].includes(u.status)&&!u.candidates.some(c=>c.pending));
  const parts=[];
  for(const [quantity,units] of Map.groupBy(missing,remaining)){
   for(const dates of nightRanges(units.map(u=>u.night)))parts.push({dates,quantity});
  }
  let existingBooking;
  for(const part of parts.sort((a,b)=>a.dates.start.localeCompare(b.dates.start))){
   const service=ticketResult(task,need,p,{...part,existingBooking});
   existingBooking=row('bookings',service.booking_id);
  }
 }
 for(const link of scoped.filter(l=>completed.has(l.task_id))){
  const p=row('placements',link.purchase_placement_id),need=row('needs',link.need_id);
  const view=purchaseContext(s,p);
  if(!view||need?.lifecycle!=='active'||!activeNeedTargets(view,need).some(q=>q.id===p.id))
   invalid('PURCHASE_TARGET_CHANGED','Пункт или вариант изменился. Откройте покупку заново.',409);
  if(view===s)continue;
  const target=derivePreparation(view,now,{usePurchaseState:false}).needs.find(n=>n.id===need.id).targets.find(t=>t.placement_id===p.id);
  if(!target||['satisfied','waived'].includes(target.status))
   invalid('PURCHASE_ALREADY_COVERED','Эта покупка больше не нужна. Обновите карточку.',409);
  issuePurchase(row('items',link.task_id),need,p,target);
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
   const target=projected.needs.find(n=>n.id===need.id)?.targets.find(t=>t.placement_id===p.id);
   if(target)issuePurchase(task,need,p,target);
   continue;
  }
  if(covered){
   // An explicit reopen keeps the ticket. An unrelated save must not undo the user's choice.
   const previous=before.needs.find(n=>n.id===need.id)?.purchase_task_id;
   const becameCovered=previous!==task?.id||!needCovered(beforeReadiness,need.id);
   if(becameCovered&&open(task)&&!reopened.has(task.id)&&
      (task.id.startsWith('ticket-purchase-')||scoped.some(l=>l.task_id===task.id)))complete(task);
   // A generated replacement is no longer needed when the original ticket works again.
   if(previous?.startsWith('ticket-purchase-')&&previous!==task?.id&&!by('task_documents','task_id',previous).length&&
      !reopened.has(previous))complete(row('items',previous));
  }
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
  if(!task&&by('need_tasks','need_id',need.id).some(l=>l.relation==='produce'&&!l.purchase_placement_id&&open(row('items',l.task_id))))continue;
  if(!task&&!newlyActive&&!pendingBefore&&!switchedIn&&!(oldNeed&&needCovered(beforeReadiness,need.id)))continue;
  if(task?.state==='done'&&!by('need_services','need_id',need.id).length&&!pendingBefore)continue;
  const base=need.kind==='accommodation'?'Забронировать жильё':'Купить билеты';
  const ticketLabel=need.kind!=='accommodation'&&/^билеты?(?=\s|$)/iu.test(need.label);
  const title=(ticketLabel?'Купить '+need.label.replace(/^Б/,'б'):base+': '+need.label).slice(0,300);
  const replacement=createItem(nextId('items','ticket-purchase-'),null,{kind:'task',title,task_activation:'linked_needs'});
  const scopedNeed=scoped.some(l=>l.need_id===need.id);
  add('need_tasks','ticket-purchase-link-',{need_id:need.id,task_id:replacement.id,relation:'produce',
   ...(scopedNeed?{purchase_placement_id:activeNeedTargets(s,need)[0].id}:{})});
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
   if(!oldPlan&&!purchased.has(service.id)&&!unused.some(day=>oldUse.has(day)))continue;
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
 const openExchangeTickets=source=>new Set(source.reschedule_requests.filter(r=>live(r)&&r.state==='open')
  .flatMap(subjects).map(part=>part.service_id).filter(Boolean));
 const exchanging=openExchangeTickets(s),previouslyExchanging=openExchangeTickets(before);
 const detachedByChoice=commands.some(c=>['archive_item','archive_placement','set_participation','set_route_state'].includes(c.type));
 for(const service of s.services.filter(v=>live(v)&&v.kind!=='stay')){
  const current=projected.services.find(v=>v.id===service.id);
  const inExchange=exchanging.has(service.id);
  // A supplier result, an actual use or an active exchange supersedes the generated follow-up.
  if(!exchangeable(service)||inUse(current)||inExchange){
   if(service.route_disposition&&(!inExchange||service.route_disposition==='follow_up')){
    service.route_disposition=null;mark('services',service);
    closeFollowUp(service);
   }
   continue;
  }
  if(!service.route_disposition){
   const lostUse=(service.purchased_for_task_id||manualRoute||changedChoice||detachedByChoice)&&inUse(beforeReadiness.services.find(v=>v.id===service.id));
   if(lostUse||purchased.has(service.id)||previouslyExchanging.has(service.id))oldTicketTask(service);
  }
  if(service.route_disposition==='follow_up'&&by('service_tasks','service_id',service.id).some(l=>completed.has(l.task_id))){
   service.route_disposition='unused';mark('services',service);
  }
 }
}
