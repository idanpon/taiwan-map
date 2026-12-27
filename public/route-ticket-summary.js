import {live,activePlacement,purchaseContext,derivePreparation} from './planning-readiness.js';
import {byId} from './route-planning-model.js';
import {labelFor,routeOptions} from './planning-presentation.js';
import {compactWhen} from './route-time.js';
import {nightLabel,nightRanges,bookedNights} from './planning-stay-nights.js';
import {escapeHtml as esc} from './client-runtime.js';
import {routeIcon} from './route-ui.js';

export const historicalService=v=>['superseded','cancelled','expired','used'].includes(v.state);
export function firstServiceDay(v){
 if(v?.kind==='stay'&&v.date_end)return bookedNights(v)[0];
 return v?.date_start||v?.starts_at?.slice(0,10)||v?.date_end;
}
export const byServiceDate=(a,b)=>(firstServiceDay(a)||'9999-99-99').localeCompare(firstServiceDay(b)||'9999-99-99');
export const serviceTimeLabel=v=>v.validity==='unknown'?'По плану · ':'По билету · ';
export function serviceDates(model,v){
 if(v.kind!=='stay'||v.state!=='confirmed'||!v.date_end)
  return firstServiceDay(v)?(v.kind==='stay'?'':serviceTimeLabel(v))+compactWhen(v):'';
 const booked=bookedNights(v);
 const needs=new Set(model.sources.need_services.filter(l=>live(l)&&l.service_id===v.id).map(l=>l.need_id));
 const missing=[];
 for(const n of model.derived.needs)if(needs.has(n.id)&&n.applicability==='active'){
  for(const t of n.targets)for(const unit of t.units||[]){
   if(unit.night&&!booked.includes(unit.night)&&['missing','mismatch'].includes(unit.status))missing.push(unit.night);
  }
 }
 const ranges=days=>nightRanges(days).map(nightLabel).join(', ');
 return [booked.length?'Забронировано '+ranges(booked):'Забронированных ночей нет',
  missing.length?'Нужна бронь '+ranges(missing):''].filter(Boolean).join(' · ');
}

export function serviceTitleOnly(s,service){
 return service.kind!=='stay'&&s.need_services.some(link=>live(link)&&link.service_id===service.id&&
  s.need_targets.some(target=>live(target)&&target.need_id===link.need_id));
}

// The same exchange task can be reached from multiple requirements.
// Only the subjects still in this request are covered by the decision.
export function exchangeSubjects(s,requests){
 return requests.flatMap(r=>JSON.parse(r.ticket_subjects_json||'[]')).map(part=>{
  const label=part.service_id?labelFor(s,'service',part.service_id):byId(s,'items',part.purchase_task_id)?.title;
  return {needIds:part.need_ids,label:label||part.need_ids.map(id=>byId(s,'needs',id)?.label).filter(Boolean).join(', ')||'Билет'};
 });
}
export function exchangeSummary(subjects){
 if(!subjects.length)return '';
 const heading=subjects.length>1?'Один результат для всех позиций':'К обмену';
 return `<div class="route-issue route-issue--list"><strong class="route-issue-title">${routeIcon('ticket')}<span>${heading}</span></strong>`+
  `<ul class="route-issue-list">${subjects.map(({label})=>`<li>${esc(label)}</li>`).join('')}</ul></div>`;
}

const plural=new Intl.PluralRules('ru');
export function roomCountLabel(n){
 const forms={one:'номер',few:'номера',many:'номеров'};
 return n+'\u00a0'+forms[plural.select(n)];
}
export function attachmentBindings(s,bookingId,serviceId){
 const documents=new Set(s.documents.filter(live).map(d=>d.id));
 return s.booking_documents.filter(l=>live(l)&&l.booking_id===bookingId&&
  (!l.service_id||l.service_id===serviceId)&&documents.has(l.document_id));
}
// A file may also belong to a prior service. Keep the existing task action
// when links overlap, but describe the most relevant use in this purchase.
export function purchaseFiles(s,taskId,services){
 const files=new Map();
 const task=taskId&&byId(s,'items',taskId);
 if(task)for(const link of s.task_documents||[]){
  if(live(link)&&link.task_id===taskId)
   files.set(link.document_id,{link,owner:{taskId},source:task.state==='done'||services.length?'Из задачи':'',rank:1});
 }
 for(const service of services){
  const stay=service.kind==='stay';
  const previous=service.state==='superseded'?(stay?'Прежняя бронь':'Прежний билет'):
   ['cancelled','expired'].includes(service.state)?(stay?'Бронь не действует':'Билет не действует'):
   service.route_disposition==='unused'?'Вне маршрута':'';
  for(const link of attachmentBindings(s,service.booking_id,service.id)){
   const current=files.get(link.document_id);
   const source=!link.service_id?'Общее для заказа':previous;
   const rank=link.service_id&&previous?2:0;
   // An explicit service binding is more informative than a task link.
   if(current&&current.rank!==1&&current.rank<=rank)continue;
   const owner=current?.owner.taskId?current.owner:{bookingId:service.booking_id,serviceId:service.id};
   files.set(link.document_id,{link,owner,source,rank});
  }
 }
 return [...files.values()].sort((a,b)=>a.rank-b.rank||a.link.created_at-b.link.created_at||a.link.id.localeCompare(b.link.id));
}
export function attachmentCountLabel(s,bookingId,serviceId,{shared=false}={}){
 const count=new Set(attachmentBindings(s,bookingId,serviceId).map(l=>l.document_id)).size;
 if(!count)return shared?'Общих вложений нет':'Вложений нет';
 const forms=shared?{one:'общее вложение',few:'общих вложения',many:'общих вложений'}:
  {one:'вложение',few:'вложения',many:'вложений'};
 return count+' '+forms[plural.select(count)];
}
export function serviceReview(model,service){
 const s=model.sources;
 if(!['confirmed','pending','held'].includes(service.state))return '';
 if(s.reschedule_requests.some(r=>live(r)&&r.state==='open'&&r.ticket_subjects_json==null&&s.service_tasks.some(l=>live(l)&&l.task_id===r.task_id&&l.service_id===service.id)))return 'Проверьте билет для нового времени';
 if(service.kind==='stay'){
  const pending=s.service_tasks.filter(l=>live(l)&&l.service_id===service.id&&l.stay_followup_json&&byId(s,'items',l.task_id)?.state==='in_progress')
   .flatMap(l=>JSON.parse(l.stay_followup_json).sent||[]);
  if(pending.length)return 'Проверьте отмену ночей '+nightRanges(pending).map(nightLabel).join(', ');
 }
 const uncertain=[];
 for(const need of model.derived.needs)for(const target of need.targets)for(const unit of target.units){
  if(unit.candidates.some(c=>c.service_id===service.id&&[c.time,c.place,c.state,c.quantity].includes('unknown')&&![c.time,c.place,c.state,c.kind].includes('mismatch')))uncertain.push(unit.night);
 }
 if(uncertain.some(Boolean))return 'Проверьте ночи '+nightRanges(uncertain.filter(Boolean)).map(nightLabel).join(', ');
 if(uncertain.length)return 'Проверьте условия билета';
 return ['pending','held'].includes(service.state)?'Проверьте подтверждение у поставщика':'';
}

// One lightweight projection per alternative, shared by the register and tasks.
const compared=new WeakMap();
const list=new Intl.ListFormat('ru');
const matches=c=>!c.incomplete&&!c.pending&&[c.kind,c.time,c.place,c.state,c.quantity].every(x=>x==='match');
function alternativeUses(model,service,{placementId,nights,removed}={}){
 const s=model.sources,result=[];
 if(service.state!=='confirmed'||service.route_disposition==='unused')return result;
 const needs=new Set(s.need_services.filter(l=>live(l)&&l.service_id===service.id).map(l=>l.need_id));
 let cache=compared.get(model);if(!cache){cache=new Map();compared.set(model,cache);}
 for(const link of s.need_targets.filter(l=>live(l)&&needs.has(l.need_id))){
  const p=byId(s,'placements',link.placement_id);
  if(!live(p)||p.participation!=='included'||placementId&&p.id!==placementId||activePlacement(s,p))continue;
  const option=byId(s,'options',byId(s,'scopes',p.scope_id)?.option_id),d=byId(s,'decisions',option?.item_id);
  if(!live(option)||!live(d)||d.resolution==='accepted')continue;
  const options=routeOptions(s,d.id),number=options.findIndex(o=>o.id===option.id)+1;
  if(!number||options.length<2)continue;
  if(!cache.has(option.id)){
   const view=purchaseContext(s,p);
   if(!view)continue;
   cache.set(option.id,derivePreparation(view,model.evaluated_at,{usePurchaseState:false}).needs);
  }
  const target=cache.get(option.id).find(n=>n.id===link.need_id)?.targets.find(t=>t.placement_id===p.id);
  for(const u of target?.units||[]){
   if(nights&&!nights.includes(u.night))continue;
   const candidate=u.candidates.find(c=>c.service_id===service.id);
   if(!candidate)continue;
   const fit=matches(candidate);
   if(!fit&&[candidate.kind,candidate.time,candidate.place,candidate.state,candidate.quantity].includes('mismatch'))continue;
   const other=u.candidates.filter(c=>matches(c)&&!removed?.has(c.service_id)).reduce((sum,c)=>sum+c.units,0);
   result.push({decision:d.id,number,night:u.night,fit,covered:other>=(u.required_units??1)});
  }
 }
 return result;
}
function fitLabel(uses){
 const numbers=[...new Set(uses.map(u=>u.number))].sort((a,b)=>a-b).map(String);
 return 'Подходит для '+(numbers.length===1?'варианта ':'вариантов ')+list.format(numbers);
}
export function alternativeFitLabels(model,service,placementId){
 const uses=alternativeUses(model,service,{placementId}).filter(u=>u.fit);
 return [...Map.groupBy(uses,u=>u.decision).values()].map(fitLabel);
}

export function followUpHints(model,taskId){
 const s=model.sources,links=s.service_tasks.filter(l=>live(l)&&l.task_id===taskId&&(l.stay_followup_json||l.action==='review'));
 const removed=new Set(links.map(l=>l.service_id)),hints=[];
 for(const link of links){
  const service=byId(s,'services',link.service_id);
  if(!live(service)||!link.stay_followup_json&&service.route_disposition!=='follow_up')continue;
  const data=JSON.parse(link.stay_followup_json||'null');
  const uses=alternativeUses(model,service,{nights:data?.sent||data?.nights,removed});
  const groups=Map.groupBy(uses,u=>JSON.stringify([u.decision,u.fit,u.covered,u.night]));
  const rows=new Map();
  for(const group of groups.values()){
   const {decision,fit,covered,night}=group[0];
   const numbers=list.format([...new Set(group.map(u=>u.number))].sort((a,b)=>a-b).map(String));
   const label=fit?fitLabel(group):'Проверьте '+(group.length===1?'вариант ':'варианты ')+numbers;
   const message=!fit?'Проверьте условия перед отменой.':covered?'Есть подходящая замена.':
    night?'После отмены понадобится бронь на эти даты.':'После возврата понадобится другой билет.';
   const key=JSON.stringify([decision,label,message]);
   if(!rows.has(key))rows.set(key,{decision,label,message,days:[]});
   if(night)rows.get(key).days.push(night);
  }
  const multiple=new Set(uses.map(u=>u.decision)).size>1;
  for(const {decision,label,message,days} of rows.values()){
   const dates=nightRanges(days).map(nightLabel).join(', ');
   const context=multiple?byId(s,'items',decision)?.title:'';
   hints.push({label,when:dates,context,message});
  }
 }
 return hints;
}
