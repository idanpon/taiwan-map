import {followUpHints,roomCountLabel} from './route-ticket-summary.js';
import {ticketUseSummary} from './route-ticket-review.js';
import {routeLocations} from './route-transport.js';
import {compactWhen} from './route-time.js';
export {routeChangeFields,routeChangeValue} from './planning-change-fields.js';
import {escapeHtml as esc} from './client-runtime.js';
import {labelFor,serviceStateLabels,routeOptions,routeOptionName} from './planning-presentation.js';
import {choiceContents,itineraryOrder} from './route-planning-model.js';
import {nightRanges,nightLabel,plannedNights,stayDayLabel} from './planning-stay-nights.js';
import {actionButton,routeIcon as icon,iconBadge,pill,pills,itemAppearance,sharedOptionLabel,routeIssueList} from './route-ui.js';

const textLabels={title:'Название',description:'Описание',note:'Заметка участников'};
export function isTextEdit(commands){
 const [command]=commands;
 if(commands.length!==1||command.type!=='edit_item')return false;
 const keys=Object.keys(command.data||{});
 return keys.length>0&&keys.every(key=>Object.hasOwn(textLabels,key));
}

// Only compare values from the new server preview, never from the stale form.
export function compareItemText(changes){
 if(changes.length!==1)return '';
 const [{entity,fields,before,after}]=changes;
 if(entity!=='items'||!before||!after||!fields.every(key=>Object.hasOwn(textLabels,key)))return '';
 return fields.map(key=>`<section class="route-change route-text-review"><h3>${textLabels[key]}</h3><dl>`+
  `<dt>Сейчас в плане</dt><dd>${esc(before[key]||'Не заполнено')}</dd>`+
  `<dt>Ваш вариант</dt><dd>${esc(after[key]||'Удалить текст')}</dd></dl></section>`).join('');
}

const rangesText=days=>nightRanges(days).map(nightLabel).join(', ');
export function bookingImpactText(booking,s){
 const title=labelFor(s,'service',booking.service_id);
 return booking.lost_nights.length?title+' · Бронь на '+rangesText(booking.lost_nights)+' больше не нужна':title;
}

export {acknowledgementGroups} from './planning-acknowledgements.js';

function timeShiftTimes(before,after){
 return `<div class="route-shift-times"><div><small>Сейчас</small><span>${esc(before)}</span></div>${icon('transport')}<div><small>После переноса</small><span>${esc(after)}</span></div></div>`;
}

const variantList=new Intl.ListFormat('ru');
const shiftSection=(title,cards)=>cards.length?`<section class="route-section"><h3>${title}</h3><div class="route-shift-list">${cards.join('')}</div></section>`:'';
const routedStay=p=>p.participation!=='excluded'&&p.archived_at==null;

function stayDateShifts(changes,sources,items){
 const stays=new Map(),placementIds=new Set();
 for(const c of changes){
  const item=items.get(c.after.item_id);
  if(item?.kind!=='stay')continue;
  const before=routedStay(c.before)?nightRanges(plannedNights(c.before)):[];
  const after=routedStay(c.after)?nightRanges(plannedNights(c.after)):[];
  const beforeKey=JSON.stringify(before),afterKey=JSON.stringify(after);
  if(beforeKey===afterKey)continue;
  placementIds.add(c.id);
  if(!stays.has(item.id))stays.set(item.id,{item,placement:c.after,transitions:new Map()});
  const {transitions}=stays.get(item.id);
  const key=beforeKey+'>'+afterKey;
  if(!transitions.has(key))transitions.set(key,{before,after,sample:c,scopeIds:new Set()});
  transitions.get(key).scopeIds.add(c.after.scope_id);
 }
 if(!stays.size)return {html:'',placementIds};
 const scopes=new Map(sources.scopes.map(scope=>[scope.id,scope.option_id]));
 const ordered=[...stays.values()].map(stay=>{
  const groups=[...stay.transitions.values()];
  const firstStart=side=>groups.map(group=>group[side][0]?.start).filter(Boolean).sort()[0];
  return {...stay,checkIn:firstStart('after')||firstStart('before')};
 }).sort((a,b)=>a.checkIn.localeCompare(b.checkIn)||a.item.title.localeCompare(b.item.title,'ru')||a.item.id.localeCompare(b.item.id));
 const cards=ordered.map(({item,placement,transitions})=>{
  const numbers=new Map(routeOptions(sources,item.route_owner_decision_id).map((option,index)=>[option.id,index+1]));
  const groups=[...transitions.values()].map(group=>({
   ...group,variants:[...group.scopeIds].map(id=>numbers.get(scopes.get(id))).filter(Boolean).sort((a,b)=>a-b)
  })).sort((a,b)=>(a.variants[0]||0)-(b.variants[0]||0));
  const rows=groups.map(({before,after,sample,variants})=>{
   const years=new Set([...before,...after].flatMap(({start,end})=>[start.slice(0,4),end.slice(0,4)]));
   const year=years.size>1;
   const label=(ranges,row,empty)=>ranges.length?ranges.map(({start,end})=>compactWhen({date_start:start,date_end:end},{year})).join(', '):routedStay(row)?compactWhen(row,{year}):empty;
   const variant=variants.length?`<p class="route-caption">${variants.length===1?'Вариант':'Варианты'} ${esc(variantList.format(variants.map(String)))}</p>`:'';
   return `<div class="route-stay-shift">${variant}${timeShiftTimes(label(before,sample.before,'Жильё отсутствует'),label(after,sample.after,'Жильё убрано из варианта'))}</div>`;
  }).join('');
  return `<article class="route-shift"><header>${iconBadge(itemAppearance(sources,item,placement))}<h4>${esc(item.title)}</h4></header>${rows}</article>`;
 });
 return {html:shiftSection('Изменение дат проживания',cards),placementIds};
}

// Only split_service allocates numbered children. A regular ticket exchange has one successor.
function splitReview(preview,sources,created){
 const labels=new Map(),unassigned=[];
 if(!created.some(c=>c.after.replaces_service_id))return {labels,notice:''};
 for(const result of Object.values(preview.resolved_ids||{})){
  if(!result.service_0||!result.service_1)continue;
  const ids=new Set();
  for(let i=0;result['service_'+i];i++){
   const id=result['service_'+i];
   ids.add(id);
   labels.set(id,'Часть '+(i+1));
  }
  const original=created.find(c=>c.id===result.service_0)?.after.replaces_service_id;
  if(!original)continue;
  for(const {collection,before,after} of preview.changes){
   if(before?.service_id!==original||before.archived_at!=null||after&&after.archived_at==null)continue;
   if(collection==='booking_documents'){
    const kept=sources.booking_documents.some(l=>l.archived_at==null&&l.document_id===before.document_id&&
     (ids.has(l.service_id)||!l.service_id&&l.booking_id===before.booking_id));
    if(!kept)unassigned.push({title:labelFor(sources,'document',before.document_id),note:'Вложение'});
   }
   if(collection==='need_services'&&!sources.need_services.some(l=>l.archived_at==null&&ids.has(l.service_id)&&l.need_id===before.need_id))
    unassigned.push({title:labelFor(sources,'need',before.need_id),note:'Требование'});
  }
 }
 return {labels,notice:routeIssueList('Не перейдут ни в одну часть',unassigned)};
}

// Use the same placement IDs to remove dates already shown in the summary.
function newRouteItems(changes,s){
 return changes.filter(c=>c.collection==='items'&&!c.before&&['stay','visit','transport'].includes(c.after?.kind)).map(({after:item})=>{
  const p=s.placements.find(row=>row.item_id===item.id&&!row.archived_at);
  if(!p)return '';
  const appearance=itemAppearance(s,item,p);
  const where=routeLocations(s,p,item);
  return `<section class="route-change-summary"><header>${iconBadge(appearance)}<div><span class="route-caption">${esc(appearance.label)}</span><h3>${esc(item.title)}</h3></div></header>
   <p class="route-detail-time">${icon('clock')}${esc(compactWhen(p,{year:true,transport:item.kind==='transport'}))}</p>
   ${where?`<p>${esc(where)}</p>`:''}</section>`;
 }).join('');
}

// Only fold a one-to-one match. A second room, another night or a blocker needs its own explanation.
function stayImpact(preview,model,task,groups){
 const s=model.sources,links=s.service_tasks.filter(l=>!l.archived_at&&l.task_id===task.id&&l.stay_followup_json);
 if(links.length!==1)return;
 const [{service_id,stay_followup_json}]=links;
 const nights=JSON.parse(stay_followup_json).nights;
 const impact=preview.route_impact?.bookings?.find(b=>b.service_id===service_id);
 if(!nights?.length||!impact?.lost_nights?.length||impact.lost_nights.length!==nights.length||nights.some(n=>!impact.lost_nights.includes(n)))return;
 const group=groups.find(g=>g.keys.some(k=>preview.issues.some(i=>i.key===k&&i.code==='ROUTE_BOOKING_IMPACT'&&i.values?.service_id===service_id)));
 if(!group)return;
 const issues=group.keys.map(k=>preview.issues.find(i=>i.key===k));
 if(issues.some(i=>!i||i.blocking||!(i.code==='ROUTE_BOOKING_IMPACT'&&i.values?.service_id===service_id||
  i.code==='PIN_MISMATCH'&&i.values?.constraint?.source_id===service_id&&i.values.constraint.stay)))return;
 const placement=issues.find(i=>i.code==='PIN_MISMATCH')?.values.constraint.placement_id;
 const hotel=placement||s.placements.find(p=>p.item_id===impact.after_item_ids[0]&&!p.archived_at&&preview.derived?.placements?.some(d=>d.id===p.id&&d.applicability==='active'))?.id;
 if(!hotel)return;
 const hints=followUpHints(model,task.id).map(h=>[h.context,h.when,h.label,h.message].filter(Boolean).join(' · '));
 const action=(type,id)=>actionButton('open',type+':'+id,esc(labelFor(s,type,id)),'quiet',type==='service'?'ticket':'bed-double');
 const plan=placement?rangesText(plannedNights(s.placements.find(p=>p.id===placement))):'';
 const html=`<section class="route-change-summary"><h3>Задача «${esc(task.title)}»</h3>
  <p>${plan?'По плану '+esc(plan)+'. ':''}Бронь у поставщика сохранится. В «Подготовке» появится задача.</p>
  ${hints.map(text=>`<p class="route-caption">${esc(text)}</p>`).join('')}
  <div class="route-actions">${action('placement',hotel)}${action('service',service_id)}</div></section>`;
 return {group,service_id,html};
}

export function changeSummary(preview,sources,beforeModel,groups=[]){
 const createdServices=preview.changes.filter(c=>c.collection==='services'&&!c.before&&c.after);
 const {labels,notice}=splitReview(preview,sources,createdServices);
 const services=createdServices.map(c=>{
  const service=c.after,needs=sources.need_services.filter(l=>l.archived_at==null&&l.service_id===service.id).map(l=>labelFor(sources,'need',l.need_id));
  const documents=sources.booking_documents.filter(l=>l.archived_at==null&&(l.service_id===service.id||!l.service_id&&l.booking_id===service.booking_id)).map(l=>sources.documents.find(d=>d.id===l.document_id)).filter(Boolean);
  const part=labels.get(service.id);
  const title=part?part+' · '+service.title:service.title;
  const quantity=service.capacity_units==null?'':service.unit_type==='room'?' · '+roomCountLabel(service.capacity_units):
   part?' · Количество — '+service.capacity_units:'';
  return `<section class="route-change-summary"><header>${iconBadge({icon:icon(service.kind==='stay'?'bed-double':'ticket'),tone:service.kind==='stay'?'lodging':'accent'})}<div><h3>${esc(title)}</h3>${pills([pill(serviceStateLabels[service.state]||service.state,service.state==='confirmed'?'success':'neutral',service.state==='confirmed'?'complete':'ticket')])}</div></header><p class="route-detail-time">${icon('clock')}${esc(compactWhen(service,{year:true})+quantity)}</p>${needs.length?`<p class="route-caption">Для: ${needs.map(esc).join(' · ')}</p>`:'<p class="route-caption">В реестре, без привязки к пункту</p>'}<div class="route-preview-documents">${documents.map(d=>`<p>${icon(d.kind==='file'?'file':'link')}<span>${esc(d.title)}<small>${d.kind==='file'?'Файл':'Ссылка'} · Доступ участникам поездки</small></span></p>`).join('')||'<p class="route-caption">Документ можно добавить позже.</p>'}</div></section>`;
 }).join('');
 const items=new Map(sources.items.map(item=>[item.id,item]));
 const placements=preview.changes.filter(c=>c.collection==='placements'&&c.before&&c.after);
 const stays=stayDateShifts(placements,sources,items);
 const moves=placements.filter(c=>!stays.placementIds.has(c.id)&&['starts_at','ends_at','date_start','date_end','precision'].some(k=>c.before[k]!==c.after[k]));
 if(preview.groups?.length)moves.sort((a,b)=>a.after.starts_at.localeCompare(b.after.starts_at));
 const shifts=shiftSection('Изменение времени',moves.map(c=>{
  const item=items.get(c.after.item_id);
  const format={transport:item?.kind==='transport'};
  return `<article class="route-shift"><header>${iconBadge(itemAppearance(sources,item,c.after))}<h4>${esc(item?.title||'Пункт маршрута')}</h4></header>${timeShiftTimes(compactWhen(c.before,format),compactWhen(c.after,format))}</article>`;
 }));
 const exchangeTasks=preview.changes.filter(c=>c.collection==='reschedule_requests'&&c.after?.state==='open').map(c=>{
  const task=sources.items.find(i=>i.id===c.after.task_id);
  return task?{title:task.title,description:c.before?'Задача обновится':'Появится задача',tone:'warning'}:null;
 }).filter(Boolean);
 const closedReviews=new Set(preview.changes.filter(c=>c.collection==='items'&&c.id.startsWith('ticket-follow-up-')&&
  c.after?.state==='done'&&c.before?.state!=='done').map(c=>c.id));
 const outcomes=preview.changes.filter(c=>c.collection==='services'&&c.before?.route_disposition==='follow_up'&&
  sources.service_tasks.some(l=>l.archived_at==null&&l.service_id===c.id&&closedReviews.has(l.task_id))&&
  (c.after?.state==='cancelled'||c.after?.route_disposition==='unused')).map(({after})=>({
   title:after.title,description:after.state==='cancelled'?'Билет перестанет действовать во всех вариантах. Задача закроется.':
    'Билет останется действующим. Задача закроется.'
 }));
 const resolved=preview.changes.filter(c=>c.collection==='service_tasks'&&c.before?.stay_followup_json&&c.after?.stay_followup_json)
  .map(c=>({...JSON.parse(c.after.stay_followup_json),link:c.after})).filter(result=>result.outcome);
 for(const {link,resolved:nights,outcome} of resolved){
  const summary=outcome==='cancelled'?'Отмена подтверждена':'Отменить не удалось. Бронь остаётся действующей';
  outcomes.push({title:labelFor(sources,'service',link.service_id),description:rangesText(nights)+' · '+summary,symbol:'bed-double'});
 }
 if(beforeModel){
  const cancelled=preview.changes.filter(c=>c.collection==='services'&&c.after?.state==='cancelled'&&c.before?.route_disposition==='follow_up');
  const ids=new Set(resolved.filter(r=>r.outcome==='cancelled').map(r=>r.link.task_id));
  for(const link of sources.service_tasks)if(closedReviews.has(link.task_id)&&cancelled.some(c=>c.id===link.service_id))ids.add(link.task_id);
  for(const id of ids)for(const h of followUpHints(beforeModel,id))outcomes.push({
   title:[h.context,h.label].filter(Boolean).join(' · '),description:[h.when,h.message].filter(Boolean).join(' · '),tone:'warning'});
 }
 const choiceChanges=preview.changes.filter(c=>c.collection==='decisions');
 const afterModel={sources,evaluated_at:beforeModel?.evaluated_at};
 const explainedTickets=new Set();
 const newTaskDescription=id=>{
  const followUp=sources.services.filter(service=>service.state==='confirmed'&&service.route_disposition==='follow_up'&&
   sources.service_tasks.some(l=>l.archived_at==null&&l.task_id===id&&l.service_id===service.id));
  if(choiceChanges.length)for(const service of followUp)if(service.kind!=='stay')explainedTickets.add(service.id);
  const ticket=followUp.find(service=>service.kind!=='stay');
  const added=ticket&&createdServices.some(c=>c.id===ticket.id);
  const when=ticket&&!added&&(ticket.starts_at||ticket.date_start)?compactWhen(ticket):'';
  const result=added?'Билет вне рабочего маршрута. Появится задача':
   ticket?'Прежний билет останется действующим. Появится задача':'Появится задача';
  const explanation=[result,...followUpHints(afterModel,id).map(h=>[h.context,h.when,h.label].filter(Boolean).join(' · '))].join('. ');
  return [when,explanation].filter(Boolean).join(' · ');
 };
 const ticketTasks=preview.changes.filter(c=>c.collection==='items'&&!c.before&&['open','in_progress'].includes(c.after?.state))
  .filter(c=>sources.needs.some(n=>n.purchase_task_id===c.id)||sources.services.some(service=>service.route_disposition==='follow_up'&&
   sources.service_tasks.some(link=>link.archived_at==null&&link.service_id===service.id&&link.task_id===c.id)))
  .map(c=>({title:c.after.title,description:newTaskDescription(c.id),tone:'warning'}));
 const combined=new Map();
 const stayTasks=preview.changes.filter(c=>c.collection==='items'&&!c.before&&c.after?.state==='open'&&
  sources.service_tasks.some(l=>l.archived_at==null&&l.task_id===c.id&&l.stay_followup_json))
  .flatMap(c=>{
   const impact=choiceChanges.length&&groups.length&&stayImpact(preview,afterModel,c.after,groups);
   if(!impact)return [{title:c.after.title,description:newTaskDescription(c.id),tone:'warning',symbol:'bed-double'}];
   combined.set(impact.group,impact.html);
   explainedTickets.add(impact.service_id);
   return [];
  });
 const bookings=(preview.route_impact?.bookings||[]).filter(b=>!explainedTickets.has(b.service_id));
 const unusedTickets=choiceChanges.length?bookings.filter(b=>b.needs_action&&
  !sources.services.some(service=>service.id===b.service_id&&service.kind==='stay')).map(b=>({
  title:labelFor(sources,'service',b.service_id),description:'Билет останется в реестре',symbol:'archive'
 })):[];
 return {combined,html:newRouteItems(preview.changes,sources)+notice+services+shifts+stays.html+ticketUseSummary([...outcomes,...exchangeTasks,...ticketTasks,...stayTasks,...unusedTickets]),stayDatePlacements:stays.placementIds,explainedTickets,bookings};
}

function itinerarySection(title,rows,items,{empty='Время останется свободным.',contents,finished=false}={}){
 const included=new Set(rows.map(p=>p.item_id));
 const visible=[...rows];
 for(const {row,date,stayPhase} of contents?.external||[]){
  if(included.has(row.item_id))continue;
  if(stayPhase)visible.push({...row,starts_at:null,date_start:date,stayPhase});
  else{
   visible.push(row);
   included.add(row.item_id); // One ride may appear on both travel dates.
  }
 }
 const list=visible.filter(p=>items.has(p.item_id)).sort(itineraryOrder).map(p=>{
  const item=items.get(p.item_id);
  const shared=!finished&&contents&&(contents.sharedIds?.has(p.item_id)||contents.external.some(e=>e.row.id===p.id));
  const when=p.stayPhase?p.stayPhase+' '+stayDayLabel(p.date_start):compactWhen(p,{transport:item.kind==='transport'});
  return `<li><strong>${esc(item.title)}</strong><small>${esc(when)}</small>${shared?sharedOptionLabel():''}</li>`;
 }).join('');
 return `<section class="route-section"><h3>${esc(title)}</h3>${list?'<ul class="route-preview-route-list">'+list+'</ul>':'<p>'+esc(empty)+'</p>'}</section>`;
}

// Show the resulting branches, including any inherited events, instead of the
// decision, scope, gap and option records created to represent them.
export function newOptionPreview(changes,s){
 const added=changes.filter(c=>c.entity==='options'&&!c.before);
 if(!added.length)return {html:'',changes};
 const newIds=new Set(added.map(o=>o.id));
 const choice=s.decisions.find(d=>d.id===added[0].after.item_id);
 if(!choice||added.some(o=>o.after.item_id!==choice.id))return {html:'',changes};
 const items=new Map(s.items.filter(i=>i.archived_at==null).map(i=>[i.id,i]));
 const contents=choiceContents(s,choice.id);
 const html=routeOptions(s,choice.id).map(({id},index)=>{
  if(!newIds.has(id))return '';
  const scope=s.scopes.find(sc=>sc.option_id===id);
  const rows=s.placements.filter(p=>p.scope_id===scope.id&&p.archived_at==null&&p.participation==='included');
  return itinerarySection(routeOptionName(index+1)+(choice.working_option_id===id?' · рабочий':''),rows,items,{empty:'Пока нет пунктов.',contents});
 }).join('');
 const removed=changes.filter(c=>c.entity==='placements'&&c.before?.participation==='included'&&c.after?.archived_at!=null);
 const previous=removed.length?itinerarySection('Что уберём из прежних вариантов',removed.map(c=>c.before),items):'';
 const remaining=changes.flatMap(c=>{
  if(!c.before&&(['decisions','decision_gaps','options','scopes','placements'].includes(c.entity)||
   c.entity==='items'&&c.after.kind==='decision'))return [];
  const skip=c.entity==='items'?['route_owner_decision_id']:
   c.entity==='placements'?['scope_id','intended_duration_minutes',...(removed.includes(c)?['archived_at']:[])]:[];
  const fields=c.fields.filter(k=>!skip.includes(k));
  return fields.length?[{...c,fields}]:[];
 });
 return {html:html+previous,changes:remaining};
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
 const rows=scope?included.filter(p=>p.scope_id===scope.id):[];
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
 const hidden=excluded.filter(id=>items.has(id)).map(id=>`<li>${esc(items.get(id).title)}</li>`).join('');
 // A finished choice no longer has a window. Its ordinary shared events
 // are still in the feed, in the same positions as before acceptance.
 const contents=choiceContents(finishes?before:after,id);
 return itinerarySection(title,rows,items,{contents,finished:finishes})+
  (hidden?`<section class="route-section"><h3>В исключённых пунктах</h3><ul class="route-preview-route-list">${hidden}</ul></section>`:'');
}
