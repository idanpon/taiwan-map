import {rememberedTicketFit,recordTicketFit} from './planning-ticket-reviews.js';
import { invalid, closed, validId, reference, checkVersion, textField, zoneValid } from './planning-domain-common.js';
import { validDate, dayInZone } from './planning-model.js';
import { instant } from './planning-preparation.js';
import { live, activePlacement, placementPurchase, matchTime, derivePreparation } from './planning-readiness.js';
import { transition, transitionContext, boundServices, canonical } from './planning-transitions.js';
import { deriveSchedule, placementConstraints, scheduleIssue, coveredByOtherTickets } from './planning-schedule.js';
import { groupShift } from './planning-group-shift.js';
import { compatibleScopes, scopePath } from './planning-scopes.js';

export const scheduleFields={
  set_time_constraint:['id','placement_id','expected_version','data'],remove_time_constraint:['id','expected_version','reason'],
  set_time_link:['id','from_placement_id','to_placement_id','expected_version','data'],remove_time_link:['id','expected_version'],
  set_transition_override:['id','from_placement_id','to_placement_id','expected_version','data'],remove_transition_override:['id','expected_version'],
  apply_group_shift:['id','expected_version','data'],request_reschedule:['id','expected_version','data','reason','task_id','ticket_choices','purchase_choices','source_placement_id','manual_route'],
  close_reschedule_request:['id','expected_version','reason','outcome','old_ticket_action'],
};
const slotFields=['starts_at','ends_at','date_start','date_end','start_timezone','end_timezone','precision','part_of_day','intended_duration_minutes'];
export function validateScheduleCommand(c){
  const creating=c.type.startsWith('set_')&&c.expected_version===0;
  if(!Number.isSafeInteger(c.expected_version)||c.expected_version<(creating?0:1))invalid('EXPECTED_VERSION_REQUIRED','Укажите ожидаемую версию.',400);
  if(creating&&c.id!==undefined&&!validId(c.id))invalid('INVALID_ID','Некорректный ID.');
  if(c.type==='set_time_constraint')closed(c.data,['kind','values','reason','source_url']);
  if(c.type==='set_time_link')closed(c.data,['minimum_minutes']);
  if(c.type==='set_transition_override')closed(c.data,['mode','minutes','route_checked','service_id','note']);
  if(c.type==='request_reschedule'){
    closed(c.data,slotFields);
    if(c.source_placement_id!==undefined&&!validId(c.source_placement_id))invalid('INVALID_ID','Некорректный исходный пункт.');
    if(c.manual_route!==undefined&&typeof c.manual_route!=='boolean')invalid('INVALID_RESCHEDULE','Некорректный тип переноса.');
    for(const [field,idField] of [['ticket_choices','service_id'],['purchase_choices','task_id']]){
      const choices=c[field];if(choices===undefined)continue;
      if(!Array.isArray(choices)||!choices.length||choices.length>100)invalid('INVALID_TICKET_REVIEW','Укажите, подходят ли вложения.');
      for(const choice of choices){
        closed(choice,[idField,'version','fits']);
        if(!validId(choice[idField])||!Number.isSafeInteger(choice.version)||choice.version<1||typeof choice.fits!=='boolean')invalid('INVALID_TICKET_REVIEW','Некорректный выбор для билета или покупки.');
      }
    }
    for(const key of ['starts_at','ends_at'])if(c.data[key]!==undefined&&c.data[key]!==null&&!instant(c.data[key]))invalid('INVALID_INSTANT','Нужен корректный момент UTC.');
  }
  if(c.type==='close_reschedule_request'){
    if(c.outcome!==undefined&&c.outcome!=='exchange_unavailable')invalid('INVALID_EXCHANGE_OUTCOME','Выберите результат изменения билета.');
    if(c.outcome!==undefined&&typeof c.old_ticket_action!=='boolean'||c.outcome===undefined&&c.old_ticket_action!==undefined)
      invalid('INVALID_EXCHANGE_OUTCOME','Укажите, требуется ли ещё действие со старым билетом.');
  }
  if(c.type==='apply_group_shift'){
    closed(c.data,['starts_at','direction','duration_minutes']);
    if(!instant(c.data.starts_at)||!['forward','backward'].includes(c.data.direction)||c.data.duration_minutes!==undefined&&(!Number.isSafeInteger(c.data.duration_minutes)||c.data.duration_minutes<=0||c.data.duration_minutes>1000000))invalid('INVALID_GROUP_SHIFT','Нужно явное направление, UTC начало и положительная длительность.');
  }
}
export function scheduleAllocations(c){
  if(c.type.startsWith('set_')&&Object.hasOwn(scheduleFields,c.type)&&c.expected_version===0)return ['link'];
  if(c.type==='request_reschedule')return ['request','item'];
  return [];
}
function validateConstraint(c){
  const v=JSON.parse(c.values_json),fields={fixed_start:['at','timezone'],fixed_interval:['start','end','start_timezone','end_timezone'],window:['start','end','start_timezone','end_timezone'],date_range:['date_start','date_end','timezone'],min_duration:['minutes'],max_duration:['minutes']};
  if(!Object.hasOwn(fields,c.kind))invalid('INVALID_CONSTRAINT','Неизвестное ограничение.');closed(v,fields[c.kind]);
  textField(c.reason,'Причина ограничения',2000);
  if(c.kind==='fixed_start'&&!instant(v.at))invalid('INVALID_CONSTRAINT','Укажите момент UTC.');
  if(['fixed_interval','window'].includes(c.kind)&&(!instant(v.start)||!instant(v.end)||Date.parse(v.start)>=Date.parse(v.end)))invalid('INVALID_CONSTRAINT','Нужен положительный интервал UTC.');
  if(c.kind==='date_range'&&(!validDate(v.date_start)||!validDate(v.date_end)||v.date_start>v.date_end||!zoneValid(v.timezone)))invalid('INVALID_CONSTRAINT','Нужны корректные даты и пояс.');
  if(['min_duration','max_duration'].includes(c.kind)&&(!Number.isSafeInteger(v.minutes)||v.minutes<=0||v.minutes>1000000))invalid('INVALID_CONSTRAINT','Нужна положительная длительность.');
  for(const key of ['timezone','start_timezone','end_timezone'])if(v[key]!==undefined&&!zoneValid(v[key]))invalid('INVALID_TIMEZONE','Некорректный пояс ограничения.');
  if(c.source_url!==null){try{if(!['https:','http:'].includes(new URL(c.source_url).protocol))throw Error();}catch{invalid('INVALID_URL','Нужна ссылка HTTP или HTTPS.');}}
}
const collectionFor={set_time_constraint:'constraints',remove_time_constraint:'constraints',set_time_link:'time_links',remove_time_link:'time_links',set_transition_override:'transition_overrides',remove_transition_override:'transition_overrides'};
function hasTicketAttachment(s,service){
  return s.booking_documents.some(l=>live(l)&&l.booking_id===service.booking_id&&(!l.service_id||l.service_id===service.id));
}
export function ticketsForTimeReview(s,p,now){
  return boundServices(s,p,now).filter(service=>service.kind!=='stay'&&(service.validity!=='unknown'||service.purchased_for_task_id||hasTicketAttachment(s,service)));
}
export function purchasesForTimeReview(s,p){
  const needs=new Set(s.need_targets.filter(l=>live(l)&&l.placement_id===p.id).map(l=>l.need_id));
  const taskIds=new Set(s.needs.filter(n=>live(n)&&n.lifecycle==='active'&&needs.has(n.id)).map(n=>placementPurchase(s,n,p.id)).filter(Boolean));
  for(const r of s.reschedule_requests.filter(r=>live(r)&&r.placement_id===p.id&&r.state==='open'))taskIds.add(r.task_id);
  const attachments=new Set((s.task_documents||[]).filter(live).map(l=>l.task_id));
  const bookedTasks=new Set((s.services||[]).filter(live).map(v=>v.purchased_for_task_id));
  return s.items.filter(t=>live(t)&&taskIds.has(t.id)&&attachments.has(t.id)&&!bookedTasks.has(t.id));
}
export const optionalTicket=ticket=>['unused','follow_up'].includes(ticket.route_disposition);
function validateTimeChoices(expected,choices,idField){
  const selected=choices||[],ids=new Set(selected.map(choice=>choice[idField]));
  if(expected.length!==selected.length||ids.size!==expected.length||expected.some(row=>!selected.some(choice=>choice[idField]===row.id&&choice.version===row.version)))invalid('TICKET_REVIEW_CHANGED','Билеты или вложения изменились. Откройте перенос снова.',409);
}
export function changesTicketTime(p,slot){
  const next={...p,...slot};
  if(p.starts_at&&p.ends_at&&next.starts_at&&next.ends_at)
    return Date.parse(p.starts_at)!==Date.parse(next.starts_at)||Date.parse(p.ends_at)!==Date.parse(next.ends_at);
  return slotFields.some(k=>Object.hasOwn(slot,k)&&(
    ['starts_at','ends_at'].includes(k)&&p[k]&&slot[k]?Date.parse(p[k])!==Date.parse(slot[k]):(p[k]??null)!==(slot[k]??null)));
}
export function scheduleContext(ctx){
  const {sources:s,before,ids,audit,mark,trip,root,actorId,now,createItem,validatePlacement}=ctx;
  const groups=[],requests=new Set(),reviewed=new Set(),planEdits=new Set();
  const resolved=ids;
  function pRef(value){const id=reference(value,ids,'placement'),p=s.placements.find(p=>p.id===id);if(!live(p)||!s.items.some(i=>i.id===p.item_id&&live(i)))invalid('TARGET_UNAVAILABLE','Пункт недоступен.',404);return p;}
  function version(collection,row,c){checkVersion(before[collection].find(v=>v.id===row?.id)||row,c);}
  function add(collection,id,values){if(!validId(id)||s[collection].some(r=>r.id===id))invalid('ID_CONFLICT','ID уже занят.',409);const row={id,trip_id:trip.id,...values,...audit};s[collection].push(row);mark(collection,row);return row;}
  function touch(p){mark('placements',p);mark('items',s.items.find(i=>i.id===p.item_id));}
  function writable(p){const item=s.items.find(i=>i.id===p.item_id);if(['done','cancelled'].includes(item.state))invalid('ADVANCED_CHANGE_REQUIRED','Исторический пункт нельзя переместить этой командой.');}
  function updateSlot(p,data){
    writable(p);Object.assign(p,data);
    for(const [at,date,tz] of [['starts_at','date_start','start_timezone'],['ends_at','date_end','end_timezone']])if(p[at]&&zoneValid(p[tz])&&!Object.hasOwn(data,date))p[date]=dayInZone(p[at],p[tz]);
    validatePlacement(p,s.items.find(i=>i.id===p.item_id));touch(p);planEdits.add(p.id);
  }
  function apply(c){
    if(['apply_group_shift','request_reschedule'].includes(c.type)){
      const p=pRef(c.id);version('placements',p,c);writable(p);
      if(c.type==='apply_group_shift'){
        if(groups.length)invalid('ONE_GROUP_PER_PACKAGE','В пакете допускается один групповой перенос.');
        const group=groupShift(s,p.id,c.data,now);groups.push(group);
        for(const change of group.changes)updateSlot(pRef(change.placement_id),change.after);
      }
      if(c.type==='request_reschedule'){
        textField(c.reason??'','Причина запроса',2000);
        const source=before.placements.find(row=>row.id===(c.source_placement_id??p.id));
        if(c.source_placement_id&&(!live(source)||source.item_id!==p.item_id))
          invalid('TICKET_REVIEW_CHANGED','Пункт для проверки билета изменился.',409);
        const original={...(source??p)},data={...c.data};
        if(data.starts_at&&!Object.hasOwn(data,'ends_at')&&p.starts_at&&p.ends_at)data.ends_at=new Date(Date.parse(data.starts_at)+Date.parse(p.ends_at)-Date.parse(p.starts_at)).toISOString();
        updateSlot(p,data);
        let services=[...new Map([...boundServices(before,original,now),...boundServices(s,p,now)].map(v=>[v.id,v])).values()];
        const explicitReview=c.ticket_choices||c.purchase_choices;
        if(explicitReview){
          const originalTickets=ticketsForTimeReview(before,original,now).filter(ticket=>
            !optionalTicket(ticket)||c.ticket_choices?.some(choice=>choice.service_id===ticket.id));
          validateTimeChoices(originalTickets,c.ticket_choices,'service_id');
          validateTimeChoices(purchasesForTimeReview(before,original),c.purchase_choices,'task_id');
          reviewed.add(p.id);
          for(const ticket of originalTickets){
            const current=s.services.find(v=>v.id===ticket.id);
            const answer=c.ticket_choices.find(entry=>entry.service_id===ticket.id);
            if(rememberedTicketFit(before,original,ticket)===null&&matchTime(original,ticket,null)==='match')
              recordTicketFit(ctx,original,ticket,true);
            if(answer.fits&&matchTime(p,current,null)==='mismatch')
              invalid('TICKET_TERMS_CONFLICT','Время расходится с условиями билета. Сначала уточните условия билета.');
            recordTicketFit(ctx,p,current,answer.fits);
          }
          const exchange=new Set((c.ticket_choices||[]).filter(entry=>!entry.fits).map(entry=>entry.service_id));
          // Keep the fit answer, but never reopen a resolved exchange for a ticket
          // already set aside. Returning to a usable old ticket can also free a new one.
          const resolvedOutside=service=>service.route_disposition&&before.reschedule_requests.some(r=>
            live(r)&&r.placement_id===original.id&&r.state==='closed'&&r.ticket_subjects_json&&
            JSON.parse(r.ticket_subjects_json).some(part=>part.service_id===service.id));
          let coverage;
          services=services.filter(service=>{
            if(!exchange.has(service.id)||resolvedOutside(service))return false;
            coverage??=derivePreparation(s,now,{usePurchaseState:false});
            return !coveredByOtherTickets(coverage,p.id,service.id);
          });
          const needs=s.needs.filter(n=>live(n)&&s.need_targets.some(l=>live(l)&&l.need_id===n.id&&l.placement_id===p.id));
          const subjects=services.map(service=>({service_id:service.id,need_ids:needs.filter(n=>
            s.need_services.some(l=>live(l)&&l.need_id===n.id&&l.service_id===service.id)).map(n=>n.id)}));
          for(const choice of (c.purchase_choices||[]).filter(entry=>!entry.fits)){
            subjects.push({purchase_task_id:choice.task_id,need_ids:needs.filter(n=>placementPurchase(s,n,p.id)===choice.task_id).map(n=>n.id)});
          }
          if(!subjects.length)return;
          c={...c,ticket_subjects_json:JSON.stringify(subjects)};
          if(!activePlacement(s,p)){requests.add(p.id);return;}
        }
        requests.add(p.id);
        const previous=s.reschedule_requests.find(r=>live(r)&&r.placement_id===p.id&&r.state==='open');
        let task;
        if(c.task_id){const id=reference(c.task_id,ids,'item');task=s.items.find(t=>live(t)&&t.id===id&&t.kind==='task'&&['open','in_progress'].includes(t.state));if(!task)invalid('TASK_NOT_OPEN','Нужна открытая задача.');}
        if(!task&&previous)task=s.items.find(t=>live(t)&&t.id===previous.task_id&&['open','in_progress'].includes(t.state));
        if(!task){const related=[...new Set(s.service_tasks.filter(l=>live(l)&&services.some(v=>v.id===l.service_id)&&(!explicitReview||l.action==='exchange')&&['exchange','review'].includes(l.action)).map(l=>l.task_id))].map(id=>s.items.find(t=>t.id===id)).filter(t=>live(t)&&['open','in_progress'].includes(t.state));if(related.length>1)invalid('AMBIGUOUS_PREPARATION','Укажите задачу для пересмотра.');task=related[0];}
        if(!task){
          const item=s.items.find(i=>i.id===p.item_id);
          const action=explicitReview?(item.kind==='stay'?'Изменить бронь: ':'Изменить билет: '):'Проверить перенос: ';
          task=createItem(ids[c.key].item,null,{kind:'task',title:action+item.title});
        }
        resolved[c.key].item=task.id;
        const values={placement_id:p.id,task_id:task.id,desired_json:JSON.stringify(Object.fromEntries(slotFields.map(k=>[k,p[k]]))),sources_json:JSON.stringify(placementSourceSnapshot(before,original,now)),reason:c.reason??previous?.reason??'',state:'open',ticket_subjects_json:c.ticket_subjects_json??null};
        const request=previous||add('reschedule_requests',ids[c.key].request,values);if(previous){Object.assign(request,values);mark('reschedule_requests',request);}resolved[c.key].request=request.id;
        for(const [i,service] of services.entries()){
          if(!s.service_tasks.some(l=>live(l)&&l.service_id===service.id&&l.task_id===task.id&&['exchange','review'].includes(l.action))){const action=JSON.parse(service.terms_json).change_policy==='forbidden'?'review':'exchange';add('service_tasks',request.id+'_v'+(previous?previous.version+1:1)+'_'+i,{service_id:service.id,task_id:task.id,action});}
        }
        mark('items',task);
      }
      return;
    }
    if(c.type==='close_reschedule_request'){
      const id=reference(c.id,ids,'request'),r=s.reschedule_requests.find(r=>r.id===id);version('reschedule_requests',r,c);
      if(c.outcome&&r.state!=='open')invalid('TICKET_EXCHANGE_UNAVAILABLE','Для этого запроса обмен уже закрыт.',409);
      textField(c.reason??'','Причина закрытия',2000);r.state='closed';r.reason=c.reason??r.reason;mark('reschedule_requests',r);return;
    }
    const collection=collectionFor[c.type],removing=c.type.startsWith('remove_');let row;
    if(c.expected_version===0){row=add(collection,ids[c.key].link,{});}
    else{row=s[collection].find(r=>r.id===reference(c.id,ids,'link'));version(collection,row,c);}
    if(removing){if(c.type==='remove_time_constraint')textField(c.reason??'','Причина снятия ограничения',2000);row.archived_at=now;row.archived_by=actorId;mark(collection,row);return;}
    if(c.type==='set_time_constraint'){
      const p=pRef(c.placement_id);if(row.placement_id&&row.placement_id!==p.id)invalid('LINK_OWNER_CHANGED','Нельзя переназначить ограничение.');
      Object.assign(row,{placement_id:p.id,kind:c.data.kind===undefined?row.kind:c.data.kind,values_json:c.data.values===undefined?row.values_json:JSON.stringify(c.data.values),reason:c.data.reason??row.reason??'',source_url:c.data.source_url===undefined?row.source_url??null:c.data.source_url,origin:row.origin||'manual'});validateConstraint(row);
    }else{
      const from=pRef(c.from_placement_id),to=pRef(c.to_placement_id);if(from.id===to.id||!compatibleScopes(s,from.scope_id,to.scope_id))invalid('INVALID_TIME_LINK','Нужны разные пункты совместимых областей.');
      if(row.from_placement_id&&(row.from_placement_id!==from.id||row.to_placement_id!==to.id))invalid('LINK_OWNER_CHANGED','Пара существующей связи не меняется.');
      Object.assign(row,{from_placement_id:from.id,to_placement_id:to.id});
      if(c.type==='set_time_link'){
        const shared=scopePath(s,from.scope_id).filter(a=>scopePath(s,to.scope_id).some(b=>b.id===a.id)).at(-1);
        Object.assign(row,{scope_id:shared.id,relation:'finish_before_start',minimum_minutes:c.data.minimum_minutes===undefined?row.minimum_minutes:c.data.minimum_minutes});
        if(!Number.isSafeInteger(row.minimum_minutes)||row.minimum_minutes<0||row.minimum_minutes>1000000)invalid('INVALID_MINIMUM','Некорректный минимальный интервал.');
      }else{
        const mode=c.data.mode===undefined?row.mode:c.data.mode;if(!['accepted','manual','disabled'].includes(mode))invalid('INVALID_BUFFER_MODE','Неизвестный режим запаса.');
        const serviceId=c.data.service_id===undefined?row.service_id??null:c.data.service_id===null?null:reference(c.data.service_id,ids,'service');
        const service=serviceId?s.services.find(v=>live(v)&&v.id===serviceId):null;if(serviceId&&!service)invalid('TARGET_UNAVAILABLE','Услуга недоступна.',404);
        const suggestion=transition({...s,transition_overrides:[]},from,to,now).suggested_minutes;
        let minutes=mode==='disabled'?0:mode==='accepted'?suggestion:c.data.minutes===undefined?row.minutes:c.data.minutes;
        if(minutes===null||!Number.isSafeInteger(minutes)||minutes<0||minutes>1000000||mode!=='manual'&&c.data.minutes!==undefined)invalid('INVALID_BUFFER_MINUTES','Для дальнего перехода нужен ручной запас; автоматическое значение не подменяется.');
        const checked=c.data.route_checked===undefined?Boolean(row.route_checked):c.data.route_checked,note=c.data.note===undefined?row.note??'':c.data.note;
        if(typeof checked!=='boolean')invalid('INVALID_ROUTE_CHECK','Нужен явный признак проверки.');textField(note,'Пояснение перехода',2000);
        Object.assign(row,{context_hash:transitionContext(s,from,to,serviceId),mode,minutes,route_checked:Number(checked),service_id:serviceId,source_service_version:service?.version??null,note});
      }
    }
    mark(collection,row);
  }
  function finish(commands){
    const seen=new Set();for(const l of s.time_links.filter(live)){const key=l.from_placement_id+':'+l.to_placement_id;if(seen.has(key))invalid('DUPLICATE_LINK','Связь уже существует.');seen.add(key);}
    const done=new Set(),visiting=new Set();const visit=id=>{if(visiting.has(id))invalid('TIME_LINK_CYCLE','Временное предшествование образует цикл.');if(done.has(id))return;visiting.add(id);for(const l of s.time_links.filter(l=>live(l)&&l.from_placement_id===id))visit(l.to_placement_id);visiting.delete(id);done.add(id);};for(const p of s.placements)visit(p.id);
    const unique=new Set();for(const o of s.transition_overrides.filter(live)){const key=canonical([o.from_placement_id,o.to_placement_id,o.context_hash]);if(unique.has(key))invalid('DUPLICATE_LINK','Для контекста уже задан запас.');unique.add(key);}
    for(const c of commands.filter(c=>c.type==='upsert_placement'))planEdits.add(reference(c.id,ids,'placement'));
    for(const c of commands.filter(c=>c.type==='restore_item')){const id=reference(c.id,ids,'item');for(const p of s.placements.filter(p=>p.item_id===id))planEdits.add(p.id);}
    return {groups,requests,reviewed,planEdits};
  }
  return {apply,finish};
}
function placementSourceSnapshot(s,p,now){return placementConstraints(s,p,now);}

export function scheduleOutcome(before,s,state,now){
  const previous=deriveSchedule(before,now),schedule=deriveSchedule(s,now),issues=[...schedule.issues,...state.groups.flatMap(g=>g.issues)],allowed=[];
  const identity=i=>canonical([i.code,i.refs.map(r=>r.id).sort(),i.sources.map(x=>[x.type,x.id,x.rule]).sort()]);
  const magnitude=i=>i.values.nights?.length??i.values.shortfall_minutes??i.values.overlap_minutes??i.values.difference??1;
  for(const issue of schedule.issues){
    const affected=issue.refs.some(r=>state.planEdits.has(r.id)||activePlacement(s,s.placements.find(p=>p.id===r.id))&&!activePlacement(before,before.placements.find(p=>p.id===r.id)));
    const old=previous.issues.find(x=>identity(x)===identity(issue)&&x.hard===issue.hard);
    const newOrWorse=!old||magnitude(issue)>magnitude(old)||['PIN_MISMATCH','WINDOW_VIOLATION','DURATION_VIOLATION'].includes(issue.code)&&canonical(old.values)!==canonical(issue.values);
    if(issue.hard&&affected&&(newOrWorse||issue.values.nights?.some(n=>!old?.values.nights?.includes(n))))issue.blocking=true;
    if(issue.code==='PIN_MISMATCH'&&issue.values.constraint?.stay&&issue.sources.every(source=>source.type==='service')){
      issue.blocking=false;
      if(affected&&newOrWorse){issue.acknowledgement_required=true;allowed.push(issue.key);}
    }
    if(['PIN_MISMATCH','WINDOW_VIOLATION','DURATION_VIOLATION'].includes(issue.code)&&issue.refs.every(r=>state.requests.has(r.id))&&issue.sources.every(source=>source.type==='service')&&affected){issue.blocking=false;issue.acknowledgement_required=true;allowed.push(issue.key);}
  }
  // Releasing an actual binding leaves the still-active supplier fact visible and requires precise acknowledgement.
  for(const p of before.placements.filter(p=>activePlacement(before,p))){
    const old=boundServices(before,p,now),next=s.placements.find(x=>x.id===p.id),current=next&&activePlacement(s,next)?boundServices(s,next,now):[];
    const released=old.filter(v=>!current.some(x=>x.id===v.id)&&s.services.some(x=>x.id===v.id&&['confirmed','held'].includes(x.state)));
    if(!released.length)continue;
    const issue=scheduleIssue('BOOKING_BINDING_RELEASED',[p],{service_ids:released.map(v=>v.id)},released.map(v=>({type:'service',id:v.id,version:v.version})));issue.acknowledgement_required=true;issues.push(issue);allowed.push(issue.key);
  }
  for(const p of before.placements.filter(p=>state.planEdits.has(p.id)&&!state.reviewed.has(p.id))){
    const next=s.placements.find(x=>x.id===p.id);
    if(!next||!changesTicketTime(p,next))continue;
    if(before.items.some(item=>item.id===p.item_id&&item.kind==='stay'))continue;
    const attached=ticketsForTimeReview(before,p,now).filter(ticket=>!optionalTicket(ticket)&&(ticket.purchased_for_task_id||hasTicketAttachment(before,ticket))&&
      rememberedTicketFit(s,next,s.services.find(v=>v.id===ticket.id)??ticket)===null);
    const purchases=purchasesForTimeReview(before,p);
    if(!attached.length&&!purchases.length)continue;
    const sources=[...attached.map(ticket=>({type:'service',id:ticket.id,version:ticket.version})),...purchases.map(task=>({type:'item',id:task.id,version:task.version}))];
    const issue=scheduleIssue('TICKET_REVIEW_REQUIRED',[p],{},sources,'error',true);
    issue.blocking=true;issues.push(issue);
  }
  const groupIds=new Set(state.groups.flatMap(g=>g.changes.map(c=>c.placement_id)));
  for(const issue of schedule.issues)if(issue.refs.some(r=>groupIds.has(r.id))&&(['SCHEDULE_OVERLAP','TRANSITION_BUFFER_SHORT','TRANSITION_CONDITION_SHORT','LONG_TRANSFER_REVIEW','TIME_LINK_VIOLATION','TIME_LINK_INCOMPLETE','TIME_INCOMPLETE'].includes(issue.code)||issue.hard)){
    if(issue.code==='LONG_TRANSFER_REVIEW'&&issue.values.resolved)continue;
    issue.blocking=true;
  }
  return {schedule,issues,groups:state.groups,can_apply:!issues.some(i=>i.blocking),allowed_acknowledgements:[...new Set(allowed)].sort()};
}
