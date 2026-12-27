import {live,rolesFor,matchingCandidate} from './planning-readiness.js';
import {escapeHtml as esc} from './client-runtime.js';
import {routeIcon as icon} from './route-ui.js';
import {softRow} from './soft-row.js';

export function attachmentBindings(s,bookingId,serviceId){
 const documents=new Set(s.documents.filter(live).map(d=>d.id));
 return s.booking_documents.filter(l=>live(l)&&l.booking_id===bookingId&&
  (!l.service_id||l.service_id===serviceId)&&documents.has(l.document_id));
}
// A file may also belong to a prior service. Keep the existing task action
// when links overlap, but describe the most relevant use in this purchase.
export function purchaseFiles(s,taskId,services){
 const files=new Map();
 const task=taskId&&s.items.find(t=>t.id===taskId);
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
export function matchingServices(s,targets){
 const ids=new Set(targets.flatMap(t=>t.units.flatMap(u=>u.candidates.filter(matchingCandidate).map(c=>c.service_id))));
 return s.services.filter(v=>live(v)&&ids.has(v.id));
}

const formats={'application/pdf':'PDF','image/png':'PNG','image/jpeg':'JPEG'};
function externalUrl(doc){
 try{
  const url=new URL(doc.external_url);
  if(['http:','https:'].includes(url.protocol)&&!url.username&&!url.password)return url.href;
 }catch{}
}

export function documentRow(doc,asset,source,action=''){
 const meta=label=>source?source+' · '+label:label;
 if(doc.kind==='file'){
  const format=formats[asset?.detected_mime]||'файл';
  return softRow({title:doc.title,meta:meta('Просмотреть '+format),icon:icon('file'),iconTone:'accent',
   attributes:`data-route-action="view-file" data-id="${esc(doc.id)}"`,action});
 }
 const href=doc.kind==='link'&&externalUrl(doc);
 return href?softRow({title:doc.title,meta:meta('Открыть ссылку'),icon:icon('external'),iconTone:'accent',href,action}):'';
}

// Coverage is calculated from active need targets and service bindings for this
// exact occurrence. Never traverse the purchase task or infer from a URL/title.
export function placementDocuments(model,placementId,placeId=null){
 const s=model.sources;
 if(!model.working?.placement_ids?.includes(placementId)||!s.booking_documents?.length)return '';
 const targets=model.derived.needs.filter(n=>n.applicability==='active').flatMap(n=>n.targets)
  .filter(t=>t.placement_id===placementId&&t.status==='satisfied');
 const services=matchingServices(s,targets).filter(v=>{
  if(v.state!=='confirmed'||v.route_disposition||!s.bookings.some(b=>live(b)&&b.id===v.booking_id))return false;
  if(placeId===null)return true;
  return rolesFor(v.kind).some(role=>
   s.placement_places.some(l=>live(l)&&l.placement_id===placementId&&l.selection==='chosen'&&l.role===role&&l.place_id===placeId)&&
   s.service_places.some(l=>live(l)&&l.service_id===v.id&&l.role===role&&l.place_id===placeId));
 });
 const rows=purchaseFiles(s,null,services).map(({link,source})=>{
  const doc=s.documents.find(d=>d.id===link.document_id);
  const asset=doc.kind==='file'&&s.document_assets.find(a=>a.id===doc.asset_id);
  if(doc.kind==='file'&&(asset?.availability!=='ready'||!formats[asset.detected_mime]))return '';
  return documentRow(doc,asset,source);
 }).join('');
 return rows?`<div class="ui-soft-list route-attachment-list" role="group" aria-label="Билеты и брони">${rows}</div>`:'';
}
