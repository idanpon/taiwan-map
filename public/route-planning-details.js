import {restoredExchange} from './planning-ticket-lifecycle.js';
import {splitOptions} from './route-service-split.js';
import {serviceTimeLabel,historicalService,byServiceDate,serviceDates,serviceTitleOnly,exchangeSubjects,exchangeSummary,attachmentBindings,purchaseFiles,attachmentCountLabel,serviceReview,alternativeFitLabels,followUpHints} from './route-ticket-summary.js';
import {nightRanges,nightLabel,plannedNights} from './planning-stay-nights.js';
import {compactWhen,deadlineWhen,constraintLabels,constraintText} from './route-time.js';
import {byEndpoint,endpointName,placeText,transportInfo} from './route-transport.js';
import {taskEditorFeatures} from './route-preparation-options.js';
import {preparationRelations,preparationStates} from './route-preparation-view.js';
import {routeIcon as icon,routeIssueList,pill,pills,statePill,readinessPill,itemAppearance,placeAppearance,disclosure} from './route-ui.js';
import {softRow} from './soft-row.js';
import {escapeHtml as esc} from './client-runtime.js';
import {byId,activeRows,placementPreparation,bookingServices,ticketRequirements,isExcludedPlacement} from './route-planning-model.js';
import {purchaseKind,purchaseTask,variantPurchase,showPurchaseReceipt,purchaseTitle,purchasesForTask,assignedPurchase,returnableTicket} from './route-purchase.js';
import {activePlacement,live,matchTime} from './planning-readiness.js';
import {labelFor,when,readinessLabels,serviceStateLabels,parseJson,issueRefs,routeOptions} from './planning-presentation.js';
import {deadlineTarget,deadlineLabels,taskReminderTarget} from './planning-deadline-view.js';
import {btn,link,section,issuesHtml,placementCard,placementStatus,preparationChecks,bookingCard} from './route-planning-view.js';
const minutes=value=>value==null?'нужно уточнить':value+' мин';
const lines=rows=>rows.join('')||'<p class="muted">Пока нет.</p>';
function transportFacts(item){
 const {mode,label,number,departure,arrival,stops}=transportInfo(item);
 const facts=[['Транспорт',[mode==='other'?'':label,number].filter(Boolean).join(' · ')],
  ['Отправление',departure],['Прибытие',arrival],['Остановки',stops.join(' → ')]].filter(([,v])=>v);
 return facts.length?'<dl class="route-facts">'+facts.map(([key,value])=>`<dt>${key}</dt><dd>${esc(value)}</dd>`).join('')+'</dl>':'';
}
function detailBody(model,type,id,allowed){
 const s=model.sources,row=byId(s,({item:'items',placement:'placements','placement-preparation':'placements','variant-purchase':'need_targets',purchase:'needs',need:'needs',booking:'bookings',service:'services',decision:'decisions',option:'options',deadline:'deadlines',document:'documents'})[type],id);
 if(!row)return {title:'Запись недоступна',html:'<p>Обновите план или вернитесь назад.</p>'};
 const edit=(action,label='Изменить')=>allowed?btn(action,id,label):'',title=labelFor(s,type,id);
 const relatedIssues=model.derived.issues.filter(i=>issueRefs(i).some(r=>r.id===id));
 const outsideRoute=type==='service'&&relatedIssues.some(i=>i.code==='SERVICE_NOT_USED_BY_PLAN');
 const visibleIssues=outsideRoute?relatedIssues.filter(i=>i.code!=='SERVICE_NOT_USED_BY_PLAN'):relatedIssues;
 const related=issuesHtml(visibleIssues,s,type==='service'?{type,id}:null);
 const note=i=>i.note?section('Заметка участников',`<p class="planning-note">${esc(i.note)}</p>`):'';
 const description=i=>(i.description?`<p class="planning-description">${esc(i.description)}</p>`:'')+note(i);
 const entityRow=(to,id,meta='',action='')=>{
  const collections={item:'items',placement:'placements',service:'services',need:'needs',document:'documents',decision:'decisions',booking:'bookings',deadline:'deadlines',option:'options',place:'places'},r=byId(s,collections[to],id);
  const item=to==='placement'?byId(s,'items',r?.item_id):to==='item'?r:null;
  const appearance=to==='place'?placeAppearance(r):item?itemAppearance(s,item,to==='placement'?r:null):{icon:icon({service:'ticket',booking:'ticket',document:r?.kind==='link'?'link':'file',need:'clipboard-check',decision:'decision',option:'decision',deadline:'clock'}[to]||'link'),tone:['decision','option'].includes(to)?'decision':'accent'};
  const needStatus=to==='need'?model.derived.needs.find(n=>n.id===id)?.status:null;
  const status=to==='service'?serviceStateLabels[r?.state]:to==='item'&&r?.kind==='task'?({open:'Открыта',in_progress:'В работе',done:'Выполнена',cancelled:'Отменена'})[r.state]:needStatus?readinessLabels[needStatus]:null;
  const statusMarkup=to==='item'?statePill(r?.state,r?.kind):to==='need'?readinessPill(needStatus):pill(status,r?.state==='confirmed'?'success':r?.state==='cancelled'?'danger':'neutral',r?.state==='confirmed'?'complete':'ticket');
  return softRow({title:to==='deadline'?deadlineLabels[r.kind]:labelFor(s,to,id),meta:status?'':meta,metaHtml:status?statusMarkup+(meta&&meta!==status?'<span>'+esc(meta)+'</span>':''):'',icon:appearance.icon,tone:appearance.color,iconTone:appearance.tone,attributes:`data-route-action="open" data-id="${esc(to+':'+id)}"`,action});
 };
 const rowAction=(action,id,label,symbol='close')=>`<button type="button" class="ui-button ui-soft-row-action" data-route-action="${action}" data-id="${esc(id)}" aria-label="${esc(label)}" title="${esc(label)}">${icon(symbol)}</button>`;
 const linked=(collection,condition,field,to)=>{
  const rows=activeRows(s,collection).filter(condition);
  return rows.length?`<div class="ui-soft-list">${rows.map(l=>entityRow(to,l[field],'',allowed?rowAction('unlink-domain',collection+':'+l.id,'Убрать связь: '+labelFor(s,to,l[field])):'')).join('')}</div>`:'<p class="route-caption">Пока нет.</p>';
 };
 const taskReminder=(task,deadline,purchases,scheduled)=>{
  const d=model.derived.tasks.find(t=>t.id===task.id);
  const placements=scheduled??activeRows(s,'placements').filter(p=>d?.ticket_placement_ids?.includes(p.id));
  const routeDay=placements.map(p=>p.date_start).filter(Boolean).sort()[0];
  return {...taskReminderTarget(task,deadline),_applicable:Boolean(d?.applicable),_hasRouteTime:placements.length>0,
   _purchase:Boolean((purchases??purchasesForTask(s,task.id)).length),_routeDay:routeDay};
 };
 const deadlines=(field,value)=>{
  const rows=activeRows(s,'deadlines').filter(d=>d[field]===value);
  return section('Сроки',rows.length?`<div class="ui-soft-list">${rows.map(d=>entityRow('deadline',d.id,deadlineWhen(d,model.derived.deadlines.find(x=>x.id===d.id)))).join('')}</div>`:'<p class="route-caption">Дополнительные сроки не заданы.</p>')+(allowed&&field==='service_id'?btn('new-deadline',field+':'+value,'Добавить срок'):'');
 };
 const attachmentList=(files,editable=true)=>{
  if(!files.length)return '';
  const html=files.map(({link,owner:context,source})=>{
   const id=link.document_id;
   const meta=label=>source?source+' · '+label:label;
   const doc=byId(s,'documents',id),asset=byId(s,'document_assets',doc.asset_id);
   const key=context?(context.taskId?'task:'+context.taskId+':'+id:context.bookingId+':'+(context.serviceId||'')+':'+id):'';
   const manage=editable&&allowed&&context;
   const action=manage?`<details class="route-attachment-menu"><summary class="ui-button ui-soft-row-action" aria-label="Действия с вложением: ${esc(doc.title)}">${icon('chevron')}</summary><div class="route-attachment-options">${btn('replace-attachment',key,'Заменить','quiet','swap')+btn('rename-attachment',key,'Переименовать','quiet','pencil')+btn('remove-attachment',key,'Убрать','quiet','close')}</div></details>`:'';
   if(doc.kind==='file'){
    const format=({'application/pdf':'PDF','image/png':'PNG','image/jpeg':'JPEG'})[asset?.detected_mime]||'файл';
    return softRow({title:doc.title,meta:meta('Просмотреть '+format),icon:icon('file'),iconTone:'accent',attributes:`data-route-action="view-file" data-id="${esc(id)}"`,action});
   }
   let url;
   try{url=new URL(doc.external_url);}catch{}
   return url&&['http:','https:'].includes(url.protocol)&&!url.username&&!url.password
    ?softRow({title:doc.title,meta:meta('Открыть ссылку'),icon:icon('external'),iconTone:'accent',href:url.href,action})
    :entityRow('document',id,'Ссылка недоступна');
  }).join('');
  return `<div class="ui-soft-list route-attachment-list">${html}</div>`;
 };
 const documents=(bookingId,serviceId=null)=>{
  const owner={bookingId,serviceId};
  const rows=[...new Map(attachmentBindings(s,bookingId,serviceId).map(link=>[link.document_id,{link,owner}])).values()];
  const shared=!serviceId&&bookingServices(s,bookingId).length>1;
  if(!rows.length&&!allowed)return '';
  const add=allowed?btn('new-document',bookingId+':'+(serviceId||''),'Добавить вложение','soft','paperclip'):'';
  return section(shared?'Общие вложения':'Вложения',(attachmentList(rows)||'<p class="route-caption">Вложений пока нет.</p>')+(add?`<div class="route-actions route-attachment-actions">${add}</div>`:''));
 };
 const purchaseFacts=needs=>needs.map(need=>{
  const criteria=parseJson(need.criteria_json),count=criteria.ticket_count;
  const facts=[count?['Билетов',count]:null,
   need.required_units&&need.unit_type==='room'?['Номеров',need.required_units]:null].filter(Boolean);
  return facts.length?`<dl class="route-purchase-facts">${facts.map(([label,value])=>`<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>`:'';
 }).join('');
 const purchaseAttachments=(taskId,needs,services=[],variant='')=>{
  const list=attachmentList(purchaseFiles(s,taskId,services));
  const legacy=needs.find(need=>!need.purchase_task_id&&!assignedPurchase(s,taskId,need.id));
  const owner=variant?'variant-purchase:'+variant:taskId?'task:'+taskId+(legacy?'::'+legacy.id:''):'purchase:'+needs[0]?.id;
  const action=allowed?`<button type="button" class="ui-button ui-button--soft ui-button--block route-button route-purchase-upload" data-route-action="new-document" data-id="${esc(owner)}">${icon(list?'plus':'paperclip')}<span>${list?'Добавить ещё файл':'Добавить файл'}</span></button>`:'';
  return section('Вложения',list+action||'<p class="route-caption">Вложений пока нет.</p>');
 };
 const purchaseSchedule=placements=>placements.map(p=>
  `<div class="route-purchase-schedule"><div class="route-purchase-date"><p class="route-detail-time">${icon('clock')}${esc(compactWhen(p,{year:true,transport:byId(s,'items',p.item_id)?.kind==='transport'}))}</p><p class="route-caption">Время из маршрута</p></div>${allowed?btn('edit-slot',p.id,'Изменить время маршрута','quiet','clock'):''}</div>`).join('');
 const supplierDates=services=>{
  const records=services.filter(v=>v.kind==='stay'&&['confirmed','pending','held'].includes(v.state)&&v.date_start&&v.date_end);
  if(!records.length)return '';
  return section('Бронь у поставщика',`<div class="ui-soft-list">${records.map(v=>
   entityRow('service',v.id,serviceDates(model,v))).join('')}</div>`);
 };
 const lodgingCoverage=(placementId,needs)=>{
  const groups=new Map();
  const ids=new Set(needs.filter(n=>n.kind==='accommodation').map(n=>n.id));
  for(const n of model.derived.needs.filter(n=>ids.has(n.id))){
   const selected=n.targets.find(t=>t.placement_id===placementId);
   for(const u of selected?.units||[]){
    if(!u.night)continue;
    const label=({satisfied:'Бронь есть',unknown:'Нужна проверка',partial:'Нужна проверка',waived:'Бронь не требуется'})[u.status]||'Нужна бронь';
    if(!groups.has(label))groups.set(label,new Set());
    groups.get(label).add(u.night);
   }
  }
  if(!groups.size)return '';
  return section('Бронь по ночам',[...groups].map(([label,days])=>`<p class="route-caption">${esc(label)} · ${esc(nightRanges([...days]).map(nightLabel).join(', '))}</p>`).join(''));
 };
 const preparationSection=(placement,prep,{ticketNeeds}={})=>{
  const summary=!ticketNeeds,{needs}=prep;
  const checks=preparationChecks(model,placement,prep);
  const rows=checks.map(({need,task,purchase,variant,ready,review,target,exchange})=>{
   if(!purchase){
    if(!summary)return '';
    return target.startsWith('item:')?entityRow('item',target.slice(5)):entityRow('need',need.id);
   }
   if(!summary&&(!ticketNeeds.has(need.id)||(ready&&!need.purchase_task_id&&!variant)))return '';
   const title=task?.title||(ready?need.label:purchaseTitle(need));
   const state=ready?pill('Готово','success'):review?readinessPill('needs_review'):pill(need.kind==='accommodation'?'Нужна бронь':'Нужны билеты','warning');
   const subjects=exchange?exchangeSubjects(s,[exchange]).filter(part=>part.needIds.includes(need.id)):[];
   const context=subjects.map(part=>part.needIds.length>1?need.label:part.label).join(' · ');
   return softRow({title,icon:icon(need.kind==='accommodation'?'bed-double':'ticket'),iconTone:ready?'success':'warning',
    metaHtml:state+(context?`<span class="route-exchange-target">${esc(context)}</span>`:''),attributes:`data-route-action="open" data-id="${esc(target)}"`});
  }).join('');
  const other=summary?'':needs.filter(n=>!purchaseKind(n.kind)).map(n=>entityRow('need',n.id)).join('');
  const list=rows||other?`<div class="ui-soft-list">${rows+other}</div>`:'';
  const controls=allowed&&!summary?'<div class="route-item-settings-grid">'+
   needs.filter(n=>purchaseKind(n.kind)).map(n=>btn('open','need:'+n.id,esc('Требование · '+n.label),'soft','clipboard-check')).join('')+
   btn('new-need',placement.id,'Добавить требование','soft')+'</div>':'';
  return list||controls?section('Подготовка',list+controls):'';
 };
 const matchingServices=targets=>{
  const matching=new Set(targets.flatMap(t=>t.units.flatMap(u=>u.candidates.filter(c=>!c.incomplete&&!c.pending&&
   [c.kind,c.place,c.time,c.state,c.quantity].every(v=>v==='match')).map(c=>c.service_id))));
  return activeRows(s,'services').filter(v=>matching.has(v.id));
 };
 const purchaseRecords=(need,services,{taskId,showFiles=true}={})=>{
  const records=services.map(v=>entityRow('service',v.id,serviceDates(model,v))).join('');
  const files=showFiles?purchaseFiles(s,taskId,services):[];
  return (records?section(need.kind==='accommodation'?'Бронь':'Билеты',`<div class="ui-soft-list">${records}</div>`):'')+
   (files.length?section('Вложения',attachmentList(files,false)):'');
 };
 if(type==='variant-purchase'){
  const current=variantPurchase(model,id);
  if(!current)return {title:'Вариант изменился',html:'<p>Откройте пункт маршрута заново.</p>'};
  const {p,need,coverage,task}=current;
  const option=byId(s,'options',byId(s,'scopes',p.scope_id).option_id);
  const number=routeOptions(s,option.item_id).findIndex(o=>o.id===option.id)+1;
  const ready=['waived','satisfied'].includes(coverage.status);
  const services=matchingServices([coverage]);
  const owner=task&&(ready||task.state!=='done')?task.id:null;
  return {title:byId(s,'items',p.item_id).title,html:
   `<p class="route-caption">Вариант ${number} · ${ready?'Всё готово':purchaseTitle(need)}</p>`+
   purchaseFacts([need])+purchaseSchedule([p])+purchaseRecords(need,services,{taskId:ready?owner:null,showFiles:ready})+
   (!ready?purchaseAttachments(owner,[need],[],id)+(allowed?btn('complete-variant-purchase',id,'Отметить выполненной','primary','check'):''):'')};
 }
 if(type==='purchase'){
  const task=purchaseTask(s,row);
  const coverage=model.derived.needs.find(n=>n.id===id);
  if(task&&!showPurchaseReceipt(row,coverage))return detail(model,'item',task.id,allowed);
  const targetIds=new Set(activeRows(s,'need_targets').filter(l=>l.need_id===id).map(l=>l.placement_id));
  const placements=s.placements.filter(p=>activePlacement(s,p)&&targetIds.has(p.id));
  if(coverage?.status==='satisfied'){
   const linkedTask=task?section('Связанная задача',`<div class="ui-soft-list">${entityRow('item',task.id)}</div>`):'';
   return {title:row.label,html:readinessPill('ready')+purchaseFacts([row])+purchaseSchedule(placements)+
    purchaseRecords(row,matchingServices(coverage.targets))+linkedTask};
  }
  const serviceIds=new Set(activeRows(s,'need_services').filter(l=>l.need_id===id).map(l=>l.service_id));
  const pastServices=activeRows(s,'services').filter(v=>serviceIds.has(v.id));
  return {title:purchaseTitle(row)+' · '+row.label,html:pills([pill('Открыта','warning')])+purchaseFacts([row])+purchaseSchedule(placements)+
   purchaseAttachments(null,[row],pastServices)+(allowed?btn('complete-purchase',id,'Отметить выполненной','primary','check'):'')};
 }
 if(type==='placement-preparation'){
  const {scheduleIssues}=placementStatus(model,row),prep=placementPreparation(s,id),needs=prep.needs.filter(n=>n.lifecycle==='active');
  return {title:labelFor(s,'placement',id),html:
   purchaseSchedule([row])+(scheduleIssues.length?section('Проверка времени',issuesHtml(scheduleIssues,s)):'')+
   lodgingCoverage(id,needs)+preparationSection(row,prep)+
   (allowed&&needs.length?disclosure('Настроить требования',`<div class="ui-soft-list">${needs.map(n=>entityRow('need',n.id)).join('')}</div>`):'')};
 }
 if(type==='placement'){
  const item=byId(s,'items',row.item_id),prep=placementPreparation(s,id),{needs,services}=prep,constraints=model.derived.schedule.constraints.filter(c=>c.placement_id===id),limits=model.derived.schedule.duration_limits.find(l=>l.placement_id===id),transitions=model.derived.schedule.transitions.filter(t=>t.from_placement_id===id||t.to_placement_id===id),timeLinks=activeRows(s,'time_links').filter(l=>l.from_placement_id===id||l.to_placement_id===id);
  const reminder=model.working?.placement_ids?.includes(id)?{...item,start_timezone:row.start_timezone}:null,status=placementStatus(model,row).status;
  const ticketNeeds=new Set(ticketRequirements(model,{placementId:id,state:''}).map(r=>r.need.id));
  const informational=relatedIssues.filter(i=>!i.blocking&&['TRANSITION_ESTIMATE','DISTANCE_UNKNOWN_DEFAULT','DISTANCE_INCOMPLETE'].includes(i.code)),visibleRelated=issuesHtml(relatedIssues.filter(i=>!informational.includes(i)&&!(i.code.startsWith('NEED_')&&issueRefs(i).some(ref=>ref.type==='need'&&ticketNeeds.has(ref.id)))),s);
  const timeDetails=issuesHtml(informational,s)+(timeLinks.length?section('Связи времени',timeLinks.map(l=>`<div class="route-constraint"><p>${link('placement',l.from_placement_id,labelFor(s,'placement',l.from_placement_id))} ${icon('transport')} ${link('placement',l.to_placement_id,labelFor(s,'placement',l.to_placement_id))}</p><p class="route-caption">Минимум ${l.minimum_minutes} мин${allowed?btn('remove-time-link',l.id,'Убрать связь'):''}</p></div>`).join('')):'')+(limits?section('Возможная длительность',`<dl class="route-facts"><dt>Без сдвига соседей</dt><dd>${minutes(limits.without_shift.max_minutes)}</dd><dt>Со сдвигом</dt><dd>${minutes(limits.with_shift.max_minutes)}</dd></dl>${limits.without_shift.approximate||limits.with_shift.approximate?'<p class="route-caption">Учтён примерный запас по прямой дистанции. Проверьте маршрут.</p>':''}`):'')+(transitions.length?section('Между пунктами',transitions.map(t=>`<div class="route-constraint"><div class="ui-soft-list">${entityRow('placement',t.from_placement_id,'Откуда')}${entityRow('placement',t.to_placement_id,'Куда')}</div><p class="route-caption">${t.required_minutes===null?'Больше 100 км — уточните время переезда':`Запас ${t.required_minutes} мин${t.approximate?' · примерный':''}`}${t.distance_m===null?' · расстояние неизвестно':''}</p><div class="route-actions">${allowed?btn('transition',t.from_placement_id+':'+t.to_placement_id,'Уточнить запас')+(t.override_id?btn('reset-transition',t.override_id,'Вернуть расчёт'):''):''}</div></div>`).join('')):'');
  const constraintDetails=(constraints.length?section('Условия времени',constraints.map(c=>{
   const manual=c.type==='constraint'&&byId(s,'constraints',c.source_id);
   return `<div class="route-constraint">${pill(constraintLabels[c.kind]||'Условие','accent','pin')}${manual?`<p class="route-caption">${esc(constraintText(parseJson(manual.values_json)))}</p>`:''}${c.reason?`<p class="route-caption">${esc(c.reason)}</p>`:''}${c.type==='service'?`<div class="ui-soft-list">${link('placement-preparation',id,'Посмотреть покупку билета')}</div>`:allowed?btn('remove-time-constraint',c.source_id,'Убрать закрепление'):''}</div>`;
  }).join('')):'');
  const places=activeRows(s,'placement_places').filter(l=>l.placement_id===id);
  const transport=item.kind==='transport';
  if(transport)places.sort(byEndpoint);
  const placeRow=l=>{
   const role=transport?endpointName(l.role):'';
   const meta=l.selection==='chosen'?role||'Выбрано':[role,'Кандидат'].filter(Boolean).join(' · ');
   const action=allowed?rowAction('unlink-place',l.id,'Убрать связь с местом'):'';
   if(l.place_id){
    const custom=transport&&l.label_snapshot!==byId(s,'places',l.place_id)?.name?l.label_snapshot:'';
    return entityRow('place',l.place_id,[meta,custom].filter(Boolean).join(' · '),action);
   }
   return softRow({title:placeText(s,l)||'Место уточняется',meta,icon:icon('visit'),action,staticRow:true});
  };
  const choice=byId(s,'decisions',item.route_owner_decision_id),openChoice=choice&&choice.resolution!=='accepted'&&routeOptions(s,choice.id).length>1;
  const excluded=isExcludedPlacement(model,row);
  const setting=(action,label)=>btn(action,id,label,'soft');
  const placementActions=excluded?setting('include-placement','Вернуть в маршрут'):
   openChoice?setting('copy-route-placement','Добавить в другие варианты')+setting('remove-route-placement','Убрать из варианта'):
   setting('new-route-choice','Создать выбор')+setting('exclude-placement','Скрыть из маршрута');
  const grid=html=>allowed?'<div class="route-item-settings-grid">'+html+'</div>':'';
  const timing=grid(setting('time-constraint','Добавить условие времени')+setting('time-link','Связать время пунктов'));
  const settings=allowed&&!['done','cancelled'].includes(item.state)?disclosure('Настройки пункта',grid(placementActions)):'';
  const exclusion=excluded?`<p class="route-caption">Пункт исключён из маршрута.${settings?' Чтобы вернуть его, откройте «Настройки пункта».':''}</p>`:'';
  return {title:item.title,reminder,html:exclusion+(ticketNeeds.size&&status!=='needs_review'?'':readinessPill(status))+`<p class="route-detail-time">${icon('clock')}${esc(item.kind==='stay'?'По плану · '+(nightRanges(plannedNights(row)).map(nightLabel).join(', ')||'Даты не указаны'):compactWhen(row,{year:true,transport}))}</p>`+(transport?transportFacts(item):'')+description(item)+(item.kind==='stay'?'<p class="route-caption">Даты проживания меняются в карточке</p>':'')+`<div class="route-actions">${allowed?btn('edit-slot',id,item.kind==='stay'?'Изменить даты':'Изменить время','soft'):''}${allowed&&!openChoice&&!excluded&&item.kind==='visit'?btn('route-state',id,'Отметить посещение','soft'):''}${allowed?btn('edit-item',item.id,'Изменить запись'):''}</div>`+
   (item.kind==='stay'?supplierDates(services)+lodgingCoverage(id,needs):'')+preparationSection(row,prep,{ticketNeeds})+preparationRelations(model,item.id,allowed)+
   (places.length?section('Места',`<div class="ui-soft-list">${places.map(placeRow).join('')}</div>`):'')+(allowed?btn('link-place',id,'Связать место'):'')+
   visibleRelated+
   (constraints.length||timeDetails||timing?disclosure('Время и дорога',constraintDetails+timeDetails+timing):'')+settings+(reminder?'<section data-route-reminder></section>':'')};
 }
 if(type==='item'){
  if(row.kind==='decision'){if(byId(s,'decisions',id))return detail(model,'decision',id,allowed);return {title,html:pills([statePill(row.state,'decision')])+description(row)+section('Варианты',lines(s.options.filter(o=>o.item_id===id&&live(o)).map(o=>`<div class="route-constraint"><strong>${esc(o.label)}</strong>${row.selected_option_id===o.id?pill('Выбрано','decision','check'):''}${o.description?'<p class="route-caption">'+esc(o.description)+'</p>':''}</div>`)))+`<div class="route-actions">${model.capabilities?.preparation_recovery?edit('legacy-decision',row.state==='done'?'Пересмотреть решение':'Выбрать вариант'):''}${edit('edit-item','Название и заметка')}</div>`+preparationRelations(model,id,allowed)};}
  if(row.kind!=='task'){const placements=activeRows(s,'placements').filter(p=>p.item_id===id);return {title,html:description(row)+lines(placements.map(p=>link('placement',p.id,compactWhen(p,{year:true,transport:row.kind==='transport'}))))+edit('edit-item')};}
  const d=model.derived.tasks.find(t=>t.id===id);
  const badges=[statePill(row.state),d?.blocked_by?.length?pill('Есть обязательные задачи','warning','lock'):'',d?.completion_exceptions?.length?pill('С разовым исключением','warning','info'):'',!d?.applicable?pill('Вне рабочего маршрута','neutral','archive'):''];
  const taskNeeds=new Set([...activeRows(s,'need_tasks').filter(l=>l.task_id===id).map(l=>l.need_id),
   ...activeRows(s,'needs').filter(n=>n.purchase_task_id===id).map(n=>n.id)]);
  const taskServiceIds=new Set([...activeRows(s,'need_services').filter(l=>taskNeeds.has(l.need_id)),...activeRows(s,'service_tasks').filter(l=>l.task_id===id)].map(l=>l.service_id));
  const scoped=activeRows(s,'need_tasks').some(l=>l.need_id&&l.purchase_placement_id&&taskNeeds.has(l.need_id));
  const taskServices=activeRows(s,'services').filter(service=>taskServiceIds.has(service.id)&&
   (!scoped||!service.purchased_for_task_id||service.purchased_for_task_id===id||s.service_tasks.some(l=>live(l)&&l.task_id===id&&l.service_id===service.id)));
  const purchases=purchasesForTask(s,id);
  const exchangeRequests=activeRows(s,'reschedule_requests').filter(r=>r.task_id===id&&r.state==='open');
  const isExchange=exchangeRequests.length>0;
  const ticketReview=id.startsWith('ticket-follow-up-')&&taskServices.length>0;
  const followUp=ticketReview&&taskServices.some(v=>v.route_disposition==='follow_up');
  const cancellation=activeRows(s,'service_tasks').filter(l=>l.task_id===id&&l.stay_followup_json);
  const canChangeState=allowed&&!ticketReview&&!cancellation.length&&!(row.state==='done'&&restoredExchange(s,id));
  const stateInMain=canChangeState&&['done','cancelled'].includes(row.state);
  const taskOpen=allowed&&['open','in_progress'].includes(row.state);
  const cancelDetails=cancellation.length?section('Бронь и ночи',cancellation.map(l=>{
   const data=JSON.parse(l.stay_followup_json);
   return entityRow('service',l.service_id,nightRanges(data.sent||data.nights).map(nightLabel).join(', '));
  }).join('')):'';
  const outcomes=(label,actions)=>`<div class="route-actions">
   <div class="ui-button-group ui-button-group--actions" role="group" aria-label="${label}">${actions}</div>
  </div>`;
  const warnings=(followUp||cancellation.length)&&['open','in_progress'].includes(row.state)?
   followUpHints(model,id).map(h=>routeIssueList([h.context,h.label].filter(Boolean).join(' · '),[{when:h.when,title:h.message}])).join(''):'';
  const cancelOutcomes=cancellation.length&&taskOpen?outcomes('Результат отмены брони',
   btn('stay-result',id+':cancelled','Отмена подтверждена','primary')+
   btn('stay-result',id+':impossible','Отменить не удалось','soft')):'';
  const ticketOutcomes=followUp&&taskOpen&&model.capabilities?.preparation_recovery&&returnableTicket(model,id)?
   outcomes('Что сделали с билетом',btn('ticket-return',id,'Возврат подтверждён','primary')+
    btn('ticket-unused',id,'Оставить без использования','soft')):'';
  const straightforward=(purchases.length||isExchange||followUp)&&!d?.blocked_by?.length;
  const completion=cancellation.length||ticketOutcomes?'':taskOpen&&model.capabilities?.preparation_recovery?
   btn(straightforward?'complete-purchase':'complete-preparation',straightforward?'task:'+id:id,
    d?.blocked_by?.length?'Завершить…':exchangeRequests.some(r=>r.ticket_subjects_json)?'Отметить обмен выполненным':followUp?'Оставить без использования':'Отметить выполненной',d?.blocked_by?.length?'soft':'primary','check'):
   stateInMain?btn('task-state',id,'Вернуть в работу','soft','undo'):'';
  const scheduledIds=new Set(d?.ticket_placement_ids||[]);
  const scheduled=s.placements.filter(p=>live(p)&&scheduledIds.has(p.id));
  const scheduleRows=purchaseSchedule(scheduled);
  const deadline=activeRows(s,'deadlines').find(d=>d.task_id===id);
  return {title,reminder:taskReminder(row,deadline,purchases,scheduled),html:pills(badges)+description(row)+
   purchaseFacts(purchases)+scheduleRows+exchangeSummary(exchangeSubjects(s,exchangeRequests))+cancelDetails+(ticketReview?section('Билет',`<div class="ui-soft-list">${taskServices.map(service=>entityRow('service',service.id,serviceDates(model,service))).join('')}</div>`):'')+(purchases.length||isExchange||taskServices.length?purchaseAttachments(id,purchases,taskServices):'')+warnings+cancelOutcomes+ticketOutcomes+
   `<div class="route-actions route-task-actions">${completion}${allowed&&!d?.blocked_by?.length?exchangeRequests.filter(r=>r.ticket_subjects_json).map(r=>btn('exchange-unavailable',r.id,'Обмен невозможен','quiet')).join(''):''}${edit('edit-item','Изменить задачу')}</div>`+preparationRelations(model,id,allowed)+(!purchases.length&&s.need_tasks.some(l=>live(l)&&l.task_id===id)?section('Для чего нужна',linked('need_tasks',l=>l.task_id===id,'need_id','need')):'')+(s.need_task_results.some(l=>live(l)&&l.task_id===id)?section('Результат для потребностей',linked('need_task_results',l=>l.task_id===id,'need_id','need')):'')+(activeRows(s,'deadline_rules').some(r=>r.task_id===id)?section('Относительные сроки',lines(activeRows(s,'deadline_rules').filter(r=>r.task_id===id).map(r=>`<p>${link('placement',r.anchor_placement_id,labelFor(s,'placement',r.anchor_placement_id))} · ${r.offset_days??r.offset_minutes} ${r.offset_days==null?'мин':'дн'} от ${r.anchor==='start'?'начала':'окончания'}${allowed?btn('remove-deadline-rule',r.id,'Убрать привязку'):''}</p>`))):'')+(deadline?deadlines('task_id',id):'')+(allowed?`<details class="preparation-section preparation-next"><summary>Настройки задачи</summary><div class="route-actions">${purchases.map(need=>btn('edit-need',need.id,purchases.length===1?'Изменить требования':'Требования · '+need.label,'quiet','pencil')).join('')}${canChangeState&&!stateInMain?btn('task-state',id,'Отменить задачу','quiet','skipped'):''}${edit('task-links','Настроить связи')}${taskEditorFeatures.manualScope?edit('task-scope','Область подготовки'):''}${deadline?'':btn('new-deadline','task_id:'+id,'Добавить срок')}</div></details>`:'')+'<section data-route-reminder></section>'+related};
 }
 if(type==='need'){
  const d=model.derived.needs.find(n=>n.id===id),ticket=['admission','transport'].includes(row.kind);
  const quantity=row.required_units&&!ticket&&row.unit_type!=='person'
   ?pill(row.required_units+' '+({room:'ном.',group:'гр.'}[row.unit_type]||'ед.')):'';
  const placeholders=purchaseKind(row.kind)?btn('open','purchase:'+id,'Открыть покупку','soft','ticket'):'';
  return {title,html:pills([readinessPill(d?.status),quantity])+placeholders+`<div class="route-actions">${!ticket?edit('prepare-need','Подготовить'):''}${edit('bind-service','Связать билет / бронь')}${edit('edit-need','Изменить')}</div>`+disclosure('Настройки потребности',`<div class="route-actions">${ticket&&row.lifecycle==='active'?edit('prepare-need','Отдельная задача'):''}${edit('need-links','Другие связи')}${edit('need-scope','Область потребности')}${edit('need-lifecycle','Актуальность потребности')}</div>`)+section('Пункты маршрута',linked('need_targets',l=>l.need_id===id,'placement_id','placement'))+(activeRows(s,'need_tasks').some(l=>l.need_id===id)?section('Связанные задачи',linked('need_tasks',l=>l.need_id===id,'task_id','item')):'')+(activeRows(s,'need_task_results').some(l=>l.need_id===id)?section('Результат выполнения',linked('need_task_results',l=>l.need_id===id,'task_id','item')):'')+section('Билеты и брони',linked('need_services',l=>l.need_id===id,'service_id','service'))+(activeRows(s,'need_decision_results').some(l=>l.need_id===id)?section('Результат решения',linked('need_decision_results',l=>l.need_id===id,'decision_id','decision')):'')+related};
 }
 if(type==='booking'){
  const services=bookingServices(s,id);
  const rows=list=>list.map(v=>{
   const date=serviceDates(model,v);
   return entityRow('service',v.id,[date,attachmentCountLabel(s,id,v.id)].filter(Boolean).join(' · '));
  }).join('');
  const items=rows(services.filter(v=>!historicalService(v)).sort(byServiceDate));
  const history=services.filter(historicalService);
  return {title,html:`<p>${esc(row.reference||'Номер не указан')}</p>`+description(row)+
   `<div class="route-actions">${edit('edit-booking')}${edit('new-service','Добавить в бронь')}</div>`+
   section('Состав брони',items?`<div class="ui-soft-list">${items}</div>`:history.length?'<p class="route-caption">Действующих позиций нет.</p>':'<p class="route-caption">В брони пока нет позиций.</p>')+
   (history.length?disclosure('История','<div class="ui-soft-list">'+rows(history)+'</div>',{count:history.length}):'')+
   documents(id)+related};
 }
 if(type==='service'){
  const d=model.derived.services.find(v=>v.id===id),t=parseJson(row.terms_json),booking=byId(s,'bookings',row.booking_id),places=activeRows(s,'service_places').filter(l=>l.service_id===id);
  const rooms=row.kind==='stay'&&row.unit_type==='room'?row.capacity_units:null;
  const conditions=`<dl class="route-facts">${rooms?' <dt>Номеров</dt><dd>'+rooms+'</dd>':''}<dt>Прибыть заранее</dt><dd>${row.arrival_lead_minutes||0} мин</dd><dt>После окончания</dt><dd>${row.exit_allowance_minutes||0} мин</dd><dt>Отмена</dt><dd>${esc(({allowed:'Разрешена',forbidden:'Запрещена'})[t.cancellation_policy]||'Нужно уточнить')}</dd><dt>Изменения</dt><dd>${esc(({allowed:'Разрешены',forbidden:'Запрещены'})[t.change_policy]||'Нужно уточнить')}</dd></dl>${t.notes?`<p>${esc(t.notes)}</p>`:''}${row.source_url?`<a class="ui-button ui-button--quiet route-button" href="${esc(row.source_url)}" target="_blank" rel="noopener noreferrer">${icon('external')}Условия поставщика</a>`:''}`;
  const needIds=new Set(activeRows(s,'need_services').filter(l=>l.service_id===id).map(l=>l.need_id));
  const placementIds=[...new Set(activeRows(s,'need_targets').filter(l=>needIds.has(l.need_id)&&live(byId(s,'placements',l.placement_id))).map(l=>l.placement_id))];
  const parts=bookingServices(s,row.booking_id);
  const differentTime=row.kind!=='stay'&&placementIds.some(id=>matchTime(byId(s,'placements',id),row,null)==='mismatch');
  const timeHelp=row.kind==='stay'?'Ночи по брони':row.validity==='unknown'?'Время пункта при покупке':differentTime?'Время сохранённого билета. Время посещения меняется в пункте маршрута':'Время билета';
  const date=row.kind==='stay'&&row.state==='confirmed'?serviceDates(model,row):
   (row.kind!=='stay'&&(row.starts_at||row.date_start)?serviceTimeLabel(row):'')+compactWhen(row,{year:true});
  const state=d?.effective_state||row.state;
  const summary=[t.ticket_incomplete?'Билет неполный':'',booking?.provider_name,booking?.reference&&'№ '+booking.reference,rooms&&rooms+' ном.'].filter(Boolean).join(' · ');
  const bookingActions=allowed&&booking?`<div class="route-actions">${btn('edit-booking',booking.id,'Изменить поставщика и номер')}${btn('new-service',booking.id,'Добавить билет в эту бронь')}</div>`:'';
  const serviceActions=allowed?`<div class="route-actions">${edit('edit-service',serviceTitleOnly(s,row)?'Изменить название':'Изменить условия')}${edit('service-state','Изменить статус')}</div>`:'';
  const servicePlaces=places.length||allowed?section('Места',`<div class="ui-soft-list">${places.map(l=>l.place_id?entityRow('place',l.place_id,({visit:'Посещение',lodging:'Жильё',departure:'Отправление',arrival:'Прибытие',reference:'Справочно'})[l.role]):`<p>${esc(l.label_snapshot)}</p>`).join('')}</div>`+edit('service-place','Добавить место')):'';
  const split=allowed&&splitOptions(s,row);
  const linkActions=allowed?`<div class="route-actions">${edit('service-links','Настроить связи')}${
   split.mode?btn('split-service',id,'Разделить услугу','quiet'):''
  }${!['cancelled','superseded'].includes(row.state)?edit('replace-service','Билет обменён'):''}</div>`:'';
  const review=serviceReview(model,row);
  const overview=(review?readinessPill('needs_review'):'')+
   (['cancelled','expired','superseded'].includes(state)?pill('Не действует','neutral'):'')+
   (outsideRoute?pill(row.route_disposition==='unused'?'Оставлен без использования':'Вне маршрута','neutral','archive'):'')+
   `<p class="route-detail-time" title="${esc(timeHelp)}">${icon('clock')}${esc(date)}</p>`+
   (review?`<p class="route-caption">${esc(review)}</p>`:'')+
   (summary?`<p class="route-caption">${esc(summary)}</p>`:'')+
   `<p class="route-caption">${esc(attachmentCountLabel(s,row.booking_id,id))}</p>`;
  const serviceDocuments=attachmentBindings(s,row.booking_id,id);
  const route=placementIds.length?section('Пункты маршрута',`<div class="ui-soft-list route-service-placements">${placementIds.map(id=>{
   const time=placementIds.length>1?compactWhen(byId(s,'placements',id)):'';
   return entityRow('placement',id,[time,...alternativeFitLabels(model,row,id)].filter(Boolean).join(' · '));
  }).join('')}</div>`):'';
  const settings=disclosure(allowed?'Настройки билета':'Условия и сроки',conditions+serviceActions+deadlines('service_id',id)+servicePlaces+
    (booking?.note?description(booking):'')+bookingActions+linkActions+
    (row.replaces_service_id?section('Предыдущий билет',entityRow('service',row.replaces_service_id)):''));
  return {title,html:`<div class="route-service-detail">
   <div class="route-service-overview">${overview}</div>
   ${d?.needs_action&&!outsideRoute?'<p class="route-issue">Часть брони не используется или требует проверки. Изменение маршрута не отменяет её у поставщика.</p>':''}
   ${serviceDocuments.length?documents(row.booking_id,id):allowed?`<div class="route-actions route-attachment-actions">${btn('new-document',row.booking_id+':'+id,'Добавить вложение','soft','paperclip')}</div>`:''}${route}${related}
   ${parts.length>1?link('booking',booking.id,'Другие билеты этой брони'):''}
   ${settings}
  </div>`};
 }
 if(type==='decision'){
  const options=routeOptions(s,id),archived=routeOptions(s,id,{archived:true}),i=byId(s,'items',id),accepted=row.resolution==='accepted';
  const working=row.working_option_id?labelFor(s,'option',row.working_option_id):'Рабочий вариант не выбран';
  const rows=options.map(o=>entityRow('option',o.id,o.id===row.working_option_id?'Рабочий вариант':'Альтернатива'));
  return {title,html:note(i)+pills([
   row.working_option_id?pill(working+' · рабочий','decision','check'):pill(working,'neutral'),
   accepted?pill('Утверждён','success','complete'):''
  ])+section('Варианты',`<div class="ui-soft-list">${lines(rows)}</div>`)+
   (archived.length?disclosure('Архив вариантов',lines(archived.map(o=>entityRow('option',o.id)))):'')+related};
 }
 if(type==='option'){
  const decision=byId(s,'decisions',row.item_id);
  const isWorking=decision?.working_option_id===id,accepted=decision?.resolution==='accepted';
  const status=isWorking?pills([pill('Рабочий вариант','decision','check'),accepted?pill('Утверждён','success','complete'):'']):'';
  const legacyDescription=!decision&&row.description?`<p>${esc(row.description)}</p>`:'';
  const conditions=activeRows(s,'option_constraints').filter(l=>l.option_id===id);
  // Preparation choices predate route decisions and only have an item.
  const parent=decision?'decision':'item';
  return {title,html:status+legacyDescription+link(parent,row.item_id,labelFor(s,parent,row.item_id))+
   (conditions.length?section('Условия выбора',conditions.map(l=>`<p>${l.relation==='requires_option'?'Требуется':'Несовместим с'} ${link('option',l.other_option_id,labelFor(s,'option',l.other_option_id))}</p>`).join('')):'')+related};
 }
 if(type==='deadline'){
  const target=deadlineTarget(s,id,model.derived.deadlines),task=row.task_id&&byId(s,'items',row.task_id);
  const shared=task&&taskReminder(task,row);
  return {title:target.title,reminder:shared?._target_id?shared:target,html:`<p>${esc(deadlineWhen(row,model.derived.deadlines.find(d=>d.id===id)))}</p>${row.note?`<p>${esc(row.note)}</p>`:''}${link(row.task_id?'item':'service',row.task_id||row.service_id,labelFor(s,row.task_id?'item':'service',row.task_id||row.service_id))}${edit('edit-deadline')}${edit('remove-deadline','Убрать срок')}<section data-route-reminder></section>`};}
 if(type==='document'){
  const href=/^https?:\/\//i.test(row.external_url)?row.external_url:undefined;
  const html=row.kind==='file'?btn('view-file',id,'Просмотреть','soft','file')+btn('download',id,'Скачать','quiet','download')
   :href?softRow({title:row.title,meta:'Открыть ссылку',icon:icon('external'),href}):'<p>Ссылка недоступна.</p>';
  return {title,html};
 }
 return {title,html:related};
}
export function registry(model){
 const s=model.sources,bookings=activeRows(s,'bookings');
 const unused=new Set(model.derived.issues.filter(issue=>issue.code==='SERVICE_NOT_USED_BY_PLAN').map(issue=>issue.refs.service_id));
 const released=new Map(model.derived.services.filter(v=>v.effective_state==='confirmed'&&v.unused_nights.length).map(v=>[v.id,v.unused_nights]));
 const outside=activeRows(s,'services').filter(v=>!historicalService(v)&&(unused.has(v.id)||released.has(v.id))).sort(byServiceDate);
 const first=new Map();
 const inRoute=bookings.filter(b=>{
  const services=bookingServices(s,b.id).filter(v=>!historicalService(v)&&!unused.has(v.id));
  first.set(b,services.sort(byServiceDate)[0]);
  return services.length||!outside.some(v=>v.booking_id===b.id);
 }).sort((a,b)=>byServiceDate(first.get(a),first.get(b)));
 const other=outside.map(service=>{
  const kept=service.route_disposition==='unused',nights=released.get(service.id);
  const date=nights?nightRanges(nights).map(nightLabel).join(', '):serviceDates(model,service);
  const meta=[date,kept?'Оставлен без использования':'',...alternativeFitLabels(model,service),
   attachmentCountLabel(s,service.booking_id,service.id)].filter(Boolean).join(' · ');
  return softRow({
   title:labelFor(s,'service',service.id),meta,
   icon:icon(service.kind==='stay'?'bed-double':'ticket'),iconTone:service.kind==='stay'?'lodging':'accent',
   attributes:`data-route-action="open" data-id="service:${esc(service.id)}"`
  });
 }).join('');
 return (inRoute.map(b=>bookingCard(model,b)).join('')+(other?section('Билеты вне маршрута',`<div class="ui-soft-list">${other}</div>`):''))||
  '<p class="muted">Билетов и броней пока нет.</p>';
}

export function detail(model,type,id,allowed,{preview=false}={}){
 const card=detailBody(model,type,id,allowed),s=model.sources;
 const item=type==='item'?byId(s,'items',id):type==='placement'?byId(s,'items',byId(s,'placements',id)?.item_id):type==='decision'?byId(s,'items',id):null;
 const legacyOption=type==='option'&&!byId(s,'decisions',byId(s,'options',id)?.item_id);
 const names={'variant-purchase':['ticket','Подготовка','accent'],purchase:['ticket','Покупка','accent'],'placement-preparation':['ticket','Подготовка пункта','neutral'],need:['clipboard-check','Подготовка','neutral'],booking:['ticket','Бронь','accent'],service:['ticket','Билет / бронь','accent'],document:['file','Вложения','accent'],option:['decision',legacyOption?'Вариант решения':'Вариант участка','decision'],deadline:['clock','Срок','neutral']},[symbol,label,tone]=names[type]||['clipboard-check','Подготовка','neutral'];
 card.appearance=item?itemAppearance(s,item,type==='placement'?byId(s,'placements',id):null):{icon:icon(symbol),label,tone};
 const slot='<section data-route-reminder></section>';
 card.html=card.html.replaceAll(slot,!preview&&card.reminder?disclosure('Мои напоминания',slot):'');
 return card;
}
