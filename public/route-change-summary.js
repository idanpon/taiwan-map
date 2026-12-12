import {ticketUseSummary} from './route-ticket-review.js';
import {compactWhen} from './route-time.js';
import {escapeHtml as esc} from './client-runtime.js';
import {when,labelFor,serviceStateLabels} from './planning-presentation.js';
import {routeIcon as icon,iconBadge,pill,pills,itemAppearance} from './route-ui.js';

function timeShiftTimes(before,after){
 return `<div class="route-shift-times"><div><small>Сейчас</small><span>${esc(compactWhen(before))}</span></div>${icon('transport')}<div><small>После переноса</small><span>${esc(compactWhen(after))}</span></div></div>`;
}

// Human summary of the actual preview. The complete field diff stays available.
export function changeSummary(preview,sources){
 const createdServices=preview.changes.filter(c=>c.collection==='services'&&!c.before&&c.after);
 const services=createdServices.map(c=>{
  const service=c.after,needs=sources.need_services.filter(l=>l.archived_at==null&&l.service_id===service.id).map(l=>labelFor(sources,'need',l.need_id));
  const documents=sources.booking_documents.filter(l=>l.archived_at==null&&(l.service_id===service.id||!l.service_id&&l.booking_id===service.booking_id)).map(l=>sources.documents.find(d=>d.id===l.document_id)).filter(Boolean);
  return `<section class="route-change-summary"><header>${iconBadge({icon:icon(service.kind==='stay'?'bed-double':'ticket'),tone:service.kind==='stay'?'lodging':'accent'})}<div><h3>${esc(service.title)}</h3>${pills([pill(serviceStateLabels[service.state]||service.state,service.state==='confirmed'?'success':'neutral',service.state==='confirmed'?'complete':'ticket')])}</div></header><p class="route-detail-time">${icon('clock')}${esc(when(service))}</p>${needs.length?`<p class="route-caption">Для: ${needs.map(esc).join(' · ')}</p>`:'<p class="route-caption">В реестре, без привязки к пункту</p>'}<div class="route-preview-documents">${documents.map(d=>`<p>${icon(d.kind==='file'?'file':'link')}<span>${esc(d.title)}<small>${d.kind==='file'?'Файл':'Ссылка'} · Доступ участникам поездки</small></span></p>`).join('')||'<p class="route-caption">Документ можно добавить позже.</p>'}</div></section>`;
 }).join('');
 const moves=preview.changes.filter(c=>c.collection==='placements'&&c.before&&c.after&&['starts_at','ends_at','date_start','date_end','precision'].some(k=>c.before[k]!==c.after[k]));
 const shifts=moves.length?`<section class="route-section"><h3>Изменение времени</h3><div class="route-shift-list">${moves.map(c=>{const item=sources.items.find(i=>i.id===c.after.item_id);return `<article class="route-shift"><header>${iconBadge(itemAppearance(sources,item,c.after))}<h4>${esc(item?.title||'Пункт маршрута')}</h4></header>${timeShiftTimes(c.before,c.after)}</article>`;}).join('')}</div></section>`:'';
 const exchangeTasks=preview.changes.filter(c=>c.collection==='reschedule_requests'&&c.after?.state==='open').map(c=>{
  const task=sources.items.find(i=>i.id===c.after.task_id);
  return task?{title:task.title,description:c.before?'Задача обновится':'Появится задача',tone:'warning'}:null;
 }).filter(Boolean);
 const choiceChanges=preview.changes.filter(c=>c.collection==='decisions');
 const ticketTasks=preview.changes.filter(c=>c.collection==='items'&&!c.before&&['open','in_progress'].includes(c.after?.state))
  .filter(c=>sources.needs.some(n=>n.purchase_task_id===c.id)||sources.services.some(service=>service.route_disposition==='follow_up'&&
   sources.service_tasks.some(link=>link.archived_at==null&&link.service_id===service.id&&link.task_id===c.id)))
  .map(c=>({title:c.after.title,description:'Появится задача',tone:'warning'}));
 const unusedTickets=choiceChanges.length?(preview.route_impact?.bookings||[]).filter(b=>b.needs_action).map(b=>({
  title:labelFor(sources,'service',b.service_id),description:'Билет останется в реестре',symbol:'archive'
 })):[];
 return services+shifts+ticketUseSummary([...exchangeTasks,...ticketTasks,...unusedTickets]);
}

export function routeCompositionSummary(command,before,after){
 const option=before.options.find(o=>o.id===command.id);
 const id=command.type==='archive_option'?option?.item_id:command.id;
 const choice=after.decisions.find(d=>d.id===id);
 if(!choice)return '';
 const live=row=>row&&row.archived_at==null;
 const options=after.options.filter(o=>live(o)&&o.item_id===id);
 const scope=after.scopes.find(s=>live(s)&&s.option_id===choice.working_option_id);
 const included=after.placements.filter(p=>live(p)&&p.participation==='included');
 const items=new Map(after.items.filter(live).map(i=>[i.id,i]));
 const rows=scope?included.filter(p=>p.scope_id===scope.id).sort((a,b)=>(a.starts_at||a.date_start||'').localeCompare(b.starts_at||b.date_start||'')):[];
 const retained=new Set(rows.map(p=>p.item_id));
 if(command.type==='archive_option'&&options.length>1){
  const remainingScopes=new Set(after.scopes.filter(s=>live(s)&&options.some(o=>o.id===s.option_id)).map(s=>s.id));
  for(const p of included.filter(p=>remainingScopes.has(p.scope_id)))retained.add(p.item_id);
 }
 const finishes=choice.resolution==='accepted'||options.length===1;
 const oldScopes=new Set(before.scopes.filter(s=>before.options.some(o=>live(o)&&o.item_id===id&&o.id===s.option_id)).map(s=>s.id));
 const excluded=finishes||command.type==='archive_option'?
  [...new Set(included.filter(p=>oldScopes.has(p.scope_id)&&!retained.has(p.item_id)).map(p=>p.item_id))]:[];
 const title=finishes?'В общей ленте':'В рабочем варианте';
 const list=rows.filter(p=>items.has(p.item_id)).map(p=>`<li><strong>${esc(items.get(p.item_id).title)}</strong><small>${esc(compactWhen(p))}</small></li>`).join('');
 const hidden=excluded.filter(id=>items.has(id)).map(id=>`<li>${esc(items.get(id).title)}</li>`).join('');
 return `<section class="route-section"><h3>${title}</h3>${list?'<ul class="route-preview-route-list">'+list+'</ul>':'<p>Время останется свободным.</p>'}</section>`+
  (hidden?`<section class="route-section"><h3>В исключённых пунктах</h3><ul class="route-preview-route-list">${hidden}</ul></section>`:'');
}
