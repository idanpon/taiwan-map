import {live,activePlacement} from './planning-readiness.js';
import {byId,viewedModel} from './route-planning-model.js';
import {routeOptions} from './planning-presentation.js';
import {nightLabel,nightRanges} from './planning-stay-nights.js';
const plural=new Intl.PluralRules('ru');
export function attachmentCountLabel(s,bookingId,serviceId){
 const documents=new Set(s.documents.filter(live).map(d=>d.id));
 const count=new Set(s.booking_documents.filter(l=>live(l)&&l.booking_id===bookingId&&(!serviceId||!l.service_id||l.service_id===serviceId)&&documents.has(l.document_id)).map(l=>l.document_id)).size;
 return count?count+' '+({one:'вложение',few:'вложения',many:'вложений',other:'вложений'}[plural.select(count)]):'Вложений нет';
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

// Option coverage uses the same projection as its preparation footer.
const compared=new WeakMap();
export function alternativeFitLabels(model,service,placementId){
 const s=model.sources,result=new Set();
 if(service.state!=='confirmed'||service.route_disposition==='unused')return [];
 const needs=new Set(s.need_services.filter(l=>live(l)&&l.service_id===service.id).map(l=>l.need_id));
 let cache=compared.get(model);if(!cache){cache=new Map();compared.set(model,cache);}
 for(const link of s.need_targets.filter(l=>live(l)&&needs.has(l.need_id))){
  const p=byId(s,'placements',link.placement_id);
  if(!live(p)||p.participation!=='included'||placementId&&p.id!==placementId||activePlacement(s,p))continue;
  const option=byId(s,'options',byId(s,'scopes',p.scope_id)?.option_id),d=byId(s,'decisions',option?.item_id);
  if(!live(option)||!live(d)||d.resolution==='accepted'||routeOptions(s,d.id).length<2)continue;
  if(!cache.has(option.id))cache.set(option.id,viewedModel(model,{[d.id]:option.id}).derived.needs);
  const target=cache.get(option.id).find(n=>n.id===link.need_id)?.targets.find(t=>t.placement_id===p.id);
  const fits=target?.units.some(u=>u.candidates.some(c=>c.service_id===service.id&&!c.incomplete&&!c.pending&&[c.kind,c.time,c.place,c.state,c.quantity].every(x=>x==='match')));
  if(fits)result.add('Подходит для варианта '+(routeOptions(s,d.id).findIndex(o=>o.id===option.id)+1));
 }
 return [...result];
}
