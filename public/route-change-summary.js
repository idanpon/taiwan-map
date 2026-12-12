import {compactWhen} from './route-time.js';
import {escapeHtml as esc} from './client-runtime.js';
import {when,labelFor,serviceStateLabels} from './planning-presentation.js';
import {routeIcon as icon,iconBadge,pill,pills,itemAppearance} from './route-ui.js';

// Human summary of the actual preview. The complete field diff stays available.
export function changeSummary(preview,sources){
 const createdServices=preview.changes.filter(c=>c.collection==='services'&&!c.before&&c.after);
 const services=createdServices.map(c=>{
  const service=c.after,needs=sources.need_services.filter(l=>l.archived_at==null&&l.service_id===service.id).map(l=>labelFor(sources,'need',l.need_id));
  const documents=sources.booking_documents.filter(l=>l.archived_at==null&&(l.service_id===service.id||!l.service_id&&l.booking_id===service.booking_id)).map(l=>sources.documents.find(d=>d.id===l.document_id)).filter(Boolean);
  return `<section class="route-change-summary"><header>${iconBadge({icon:icon(service.kind==='stay'?'bed-double':'ticket'),tone:service.kind==='stay'?'lodging':'accent'})}<div><h3>${esc(service.title)}</h3>${pills([pill(serviceStateLabels[service.state]||service.state,service.state==='confirmed'?'success':'neutral',service.state==='confirmed'?'complete':'ticket')])}</div></header><p class="route-detail-time">${icon('clock')}${esc(when(service))}</p>${needs.length?`<p class="route-caption">Для: ${needs.map(esc).join(' · ')}</p>`:'<p class="route-caption">В реестре, без привязки к пункту</p>'}<div class="route-preview-documents">${documents.map(d=>`<p>${icon(d.kind==='file'?'file':'link')}<span>${esc(d.title)}<small>${d.kind==='file'?'Файл':'Ссылка'} · Доступ участникам поездки</small></span></p>`).join('')||'<p class="route-caption">Документ можно добавить позже.</p>'}</div></section>`;
 }).join('');
 const moves=preview.changes.filter(c=>c.collection==='placements'&&c.before&&c.after&&['starts_at','ends_at','date_start','date_end','precision'].some(k=>c.before[k]!==c.after[k]));
 const shifts=moves.length?`<section class="route-section"><h3>Изменение времени</h3><div class="route-shift-list">${moves.map(c=>{const item=sources.items.find(i=>i.id===c.after.item_id);return `<article class="route-shift"><header>${iconBadge(itemAppearance(sources,item,c.after))}<h4>${esc(item?.title||'Пункт маршрута')}</h4></header><div class="route-shift-times"><div><small>Сейчас</small><span>${esc(compactWhen(c.before))}</span></div>${icon('transport')}<div><small>После переноса</small><span>${esc(compactWhen(c.after))}</span></div></div></article>`;}).join('')}</div></section>`:'';
 return services+shifts;
}
