import {byServiceDate,firstServiceDay,serviceDates,historicalService,attachmentCountLabel,serviceReview,followUpHints} from './route-ticket-summary.js';
import {choiceHasOwnPlacements} from './planning-choice-windows.js';
import {sidebarHeightDivider,sidebarWidthDivider} from './sidebar-resize.js';
import {calendarDots} from './planning-calendar-indicators.js';
import {purchaseKind,purchaseTask,purchaseTitle,variantPurchaseLink,showPurchaseReceipt} from './route-purchase.js';
import {compactWhen,deadlineWhen} from './route-time.js';
import {deadlineLabels} from './planning-deadline-view.js';
import {preparationItemRow} from './route-preparation-view.js';
import {escapeHtml as esc} from './client-runtime.js';
import {routeIcon as icon,routeRangeText,pill,pills,statePill,readinessPill,itemAppearance,iconBadge,actionButton,sharedOptionLabel,visitResultActions,visitResults} from './route-ui.js';
import {dateLabel,monthDays} from './planning-model.js';
import {live} from './planning-readiness.js';
import {decisionActive} from './planning-scopes.js';
import {byId,viewedModel,preparationRows,calendarDeadlines,calendarFacts,placementDisplayRange,placementPreparation,placementScheduleIssues,bookingServices,ticketRequirements,routeDayGroups,groupRouteEntries,routeDateSource} from './route-planning-model.js';
import {softRow} from './soft-row.js';
import {transportCaption} from './route-transport.js';
import {readinessLabels,serviceStateLabels,labelFor,issueText,issueRefs,blockingFirst,routeDecisionTitle,routeOptionName} from './planning-presentation.js';
export const btn=actionButton;
export const link=(type,id,label)=>btn('open',type+':'+id,esc(label));
export function excludedList(s,rows,allowed){
 if(!rows.length)return '<p class="route-caption">Исключённых пунктов нет.</p>';
 const start=p=>p.starts_at||p.date_start||'';
 const entries=rows.toSorted((a,b)=>start(a).localeCompare(start(b))).map(p=>{
  const item=byId(s,'items',p.item_id),appearance=itemAppearance(s,item,p);
  const action=allowed?`<button type="button" class="ui-button ui-soft-row-action" title="Вернуть в маршрут" data-route-action="include-placement" data-id="${esc(p.id)}" aria-label="Вернуть в маршрут · ${esc(item.title)}">${icon('undo')}</button>`:'';
  return softRow({title:item.title,icon:appearance.icon,iconTone:appearance.tone,tone:appearance.color,
   meta:compactWhen(p,{transport:item.kind==='transport'}),attributes:`data-route-action="open" data-id="placement:${esc(p.id)}"`,action});
 });
 return '<div class="ui-soft-list">'+entries.join('')+'</div>';
}
export const section=(title,html)=>`<section class="route-section"><h3>${esc(title)}</h3>${html}</section>`;
export function issuesHtml(issues,s,current=null){
 const symbols={placement:'visit',item:'clipboard-check',service:'ticket',booking:'ticket',decision:'decision',option:'decision',need:'clipboard-check'};
 return blockingFirst(issues).map(issue=>{
  const refs=issueRefs(issue,s);
  const need=refs.find(r=>r.type==='need'),target=refs.find(r=>r.type==='placement');
  const kind=need&&target&&byId(s,'needs',need.id)?.kind;
  const lodging=kind==='accommodation';
  const duplicate=lodging&&labelFor(s,'need',need.id)===labelFor(s,'placement',target.id);
  const message=issueText(issue,kind);
  const links=refs.filter(r=>!current||r.type!==current.type||r.id!==current.id).map(r=>{
   const deadline=r.type==='deadline'&&byId(s,'deadlines',r.id);
   const title=duplicate&&r===need?'Подготовка':deadlineLabels[deadline?.kind]||labelFor(s,r.type,r.id);
   const stay=r.type==='placement'&&byId(s,'items',byId(s,'placements',r.id)?.item_id)?.kind==='stay';
   return btn('open',r.type+':'+r.id,esc(title),'quiet',stay?'bed-double':symbols[r.type]||'link');
  }).join('');
  return `<div class="route-issue" ${issue.blocking?'data-blocking="true"':''}><p class="route-issue-title">${icon(issue.blocking?'alert':'info')}<span>${esc(message)}</span></p>${links?`<div class="route-actions">${links}</div>`:''}</div>`;
 }).join('');
}
export function placementStatus(model,p){
 const scheduleIssues=placementScheduleIssues(model.derived.schedule,p.id);
 const status=scheduleIssues.length?'needs_review':model.derived.placements.find(d=>d.id===p.id)?.readiness||'needs_review';
 const constraints=model.derived.schedule.constraints.filter(c=>c.placement_id===p.id);
 return {scheduleIssues,status,pinned:constraints.some(c=>['fixed_start','fixed_interval','date_range'].includes(c.kind))};
}
// Shared by the counter and the drill-down. One need and its result are one check.
export function preparationChecks(model,p,{needs,tasks}=placementPreparation(model.sources,p.id)){
 const s=model.sources;
 const checks=[];
 const represented=new Set();
 for(const n of needs.filter(n=>n.lifecycle==='active')){
  const coverage=model.derived.needs.find(d=>d.id===n.id);
  const target=coverage?.targets.find(t=>t.placement_id===p.id);
  if(!target||target.status==='waived')continue;
  const purchase=purchaseKind(n.kind);
  const request=purchase&&s.reschedule_requests.find(r=>live(r)&&r.state==='open'&&r.placement_id===p.id&&
   (r.ticket_subjects_json==null||JSON.parse(r.ticket_subjects_json).some(part=>part.need_ids.includes(n.id)))&&
   s.items.some(t=>live(t)&&t.id===r.task_id&&['open','in_progress'].includes(t.state)));
  const task=request?byId(s,'items',request.task_id):purchase&&!showPurchaseReceipt(n,coverage)?purchaseTask(s,n):null;
  if(purchase){
   for(const link of s.need_tasks.filter(l=>live(l)&&l.need_id===n.id&&l.relation==='produce'))represented.add(link.task_id);
  }
  if(task)represented.add(task.id);
  const result=n.kind==='task_result'?s.need_task_results.filter(r=>live(r)&&r.need_id===n.id):[];
  for(const r of result)represented.add(r.task_id);
  const variant=!request&&variantPurchaseLink(model,n,p.id);
  const item=task?.id||(result.length===1?result[0].task_id:null);
  checks.push({need:n,purchase,task:variant?null:task,variant,exchange:variant?null:request,
   target:variant||(item?'item:'+item:(purchase?'purchase:':'need:')+n.id),
   ready:target.status==='satisfied',review:['mismatch','unknown'].includes(target.status)});
 }
 if(!tasks.length)return checks;
 const active=new Set(checks.map(c=>c.need.id));
 for(const t of tasks){
  if(represented.has(t.id)||t.state==='cancelled')continue;
  if(s.need_tasks.some(l=>live(l)&&l.task_id===t.id&&active.has(l.need_id)&&(!l.purchase_placement_id||l.purchase_placement_id===p.id))){
   checks.push({target:'item:'+t.id,ready:t.state==='done'});
  }
 }
 return checks;
}
function readinessRow(model,p,{status,scheduleIssues}){
 const checks=preparationChecks(model,p);
 if(scheduleIssues.length)checks.push({target:'placement-preparation:'+p.id,ready:false,review:true});
 if(!checks.length)return '<div class="route-readiness">'+readinessPill('not_required')+'</div>';
 const done=checks.filter(c=>c.ready).length;
 const state=done===checks.length?'ready':checks.some(c=>c.review)||status==='needs_review'?'needs_review':'needs_preparation';
 const target=checks.length===1?checks[0].target:'placement-preparation:'+p.id;
 const label=`${readinessLabels[state]}, ${done} из ${checks.length} · ${labelFor(model.sources,'placement',p.id)}`;
 return `<button type="button" class="route-readiness ui-button-feedback" data-route-action="open" data-id="${esc(target)}" aria-label="${esc(label)}">${readinessPill(state)}<span class="route-readiness-link">${done} из ${checks.length}</span></button>`;
}
const stayTransferPath='M12 5v14M7.333 14.333 12 19l4.667-4.667';
const stayTransferArrow=`<svg class="route-icon route-stay-transfer-arrow" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="route-stay-transfer-outline" d="${stayTransferPath}"/><path d="${stayTransferPath}"/></svg>`;
export function placementCard(model,p,{compact=false,shared=false,stayPhase='',day='',allowed=false,afterCheckout=false,fromCommon=false}={}){
 const s=model.sources,i=byId(s,'items',p.item_id),readiness=placementStatus(model,p);
 const places=s.placement_places.filter(l=>live(l)&&l.placement_id===p.id);
 const appearance=itemAppearance(s,i,p);
 const visit=i.kind==='visit'&&!compact;
 const result=visit&&['done','cancelled'].includes(i.state)?visitResults[i.state]:null;
 const time=`<span class="route-time">${stayPhase?esc(stayPhase):icon('clock')+'<span>'+routeRangeText(compactWhen(p,{transport:i.kind==='transport'}))+'</span>'}</span>`;
 const timing=result?`<span class="route-visit-meta">${time}<span class="route-visit-mark" data-result="${i.state}">${icon(result.icon)}${result.label}</span></span>`:time;
 const actions=visit&&allowed?`<div class="route-visit-actions" inert role="group" aria-label="Отметить посещение">${visitResultActions(p.id,i.state,{iconOnly:true})}</div>`:'';
 const [start,end]=placementDisplayRange(p,i);
 const period=start?` data-route-start="${esc(start)}" data-route-end="${esc(end)}"`:'';
 const context=stayPhase?` data-stay-day="${esc(day)}"`:'';
 const caption=i.kind==='transport'?transportCaption(s,i,places):i.kind==='stay'?'':places.map(l=>byId(s,'places',l.place_id)?.name||l.label_snapshot||'Место уточняется').join(' / ');
 const face=`<button type="button" class="route-card-open" data-route-action="open" data-id="placement:${esc(p.id)}"${context}>${iconBadge(appearance)}<span class="route-card-copy">${timing}<strong class="route-card-name">${esc(i.title)}</strong>${shared?sharedOptionLabel():''}${caption?`<span class="route-caption">${esc(caption)}</span>`:''}${!compact&&i.kind==='visit'&&i.note?`<span class="route-note">${esc(i.note)}</span>`:''}</span></button>${readinessRow(model,p,readiness)}`;
 const content=actions?`<div class="route-visit-clip"><div class="route-visit-track"><div class="route-visit-frame">${face}</div>${actions}</div></div>`:
  afterCheckout?`<div class="route-stay-transfer-body">${face}</div>${stayTransferArrow}`:face;
 return `<article class="route-card${actions?' route-visit-row':''}" data-kind="${esc(i.kind)}" data-placement="${esc(p.id)}"${fromCommon?' data-route-common':''}${context}${period}>${content}</article>`;
}
export function taskCard(t,model,{showDate=true}={}){
 const s=model.sources,deadline=model.derived.deadlines.find(d=>d.task_id===t.id),assignee=s.users.find(u=>u.id===t.assignee_id);
 const metaHtml=statePill(t.state,t.kind)+(t.derived.blocked_by?.length?pill('Есть условия','warning','lock'):'')+(t.derived.completion_exceptions?.length?pill('Исключение','warning','info'):'')+(['high','critical'].includes(t.priority)?pill(t.priority==='critical'?'Срочно':'Высокий приоритет',t.priority==='critical'?'danger':'neutral','alert'):'')+(deadline?`<span>${esc(deadlineWhen(byId(s,'deadlines',deadline.id),deadline,{showDate}))}</span>`:'')+(assignee?`<span>${esc(assignee.display_name)}</span>`:'');
 const hints=['open','in_progress'].includes(t.state)?followUpHints(model,t.id):[];
 const review=t.id.startsWith('ticket-follow-up-')&&s.service_tasks.find(l=>live(l)&&l.task_id===t.id&&l.action==='review');
 const service=review&&byId(s,'services',review.service_id);
 const info=(service?`<span>${esc(compactWhen(service))}</span>`:'')+hints.map(h=>`<span>${esc([h.context,h.when,h.label].filter(Boolean).join(' · '))}</span>`).join('');
 return preparationItemRow(s,t.id,{metaHtml:metaHtml+info});
}
export function ticketRequirementRow(requirement){
 const {need,status,context}=requirement;
 const state=status==='satisfied'?'Готово':need.kind==='accommodation'?'Нужна бронь':'Нужны билеты';
 return softRow({title:purchaseTitle(need)+' · '+context,metaHtml:pill(state,status==='satisfied'?'success':'warning'),icon:icon('ticket'),iconTone:status==='satisfied'?'success':'warning',
  attributes:`data-route-action="open" data-id="purchase:${esc(need.id)}"`});
}
function preparationEntries(model,filters={}){
 const tasks=preparationRows(model,filters),active=tasks.filter(t=>t.derived.applicable),inactive=tasks.filter(t=>!t.derived.applicable);
 const requirements=ticketRequirements(model,filters).filter(r=>!purchaseTask(model.sources,r.need));
 return {active,inactive,requirements,count:active.length+requirements.length};
}
export const preparationCount=(model,filters)=>preparationEntries(model,filters).count;
export function preparationHtml(model,filters){
 const {active,inactive,requirements,count}=preparationEntries(model,filters);
 const rows=requirements.map(r=>ticketRequirementRow(r)).join('')+active.map(t=>taskCard(t,model)).join('');
 const field=(key,label,value,options)=>`<label class="route-filter"><span>${label}</span><select class="ui-field" data-route-prep-filter="${key}" aria-label="${label} подготовки">${Object.entries(options).map(([id,title])=>`<option value="${id}" ${id===value?'selected':''}>${title}</option>`).join('')}</select></label>`;
 const controls=`<div class="route-prep-filters">
  ${field('prepMode','Область',filters.mode??'trip',{trip:'Вся поездка',linked_day:'Для выбранного дня',scheduled_day:'Со сроком в этот день'})}
  ${field('prepState','Состояние',filters.state??'active',{'':'Все',active:'Открытые',done:'Выполненные',cancelled:'Отменённые'})}
 </div>`;
 const list=`<div class="ui-list ui-soft-list route-task-list">${rows||'<p class="muted">Нет записей с выбранными условиями.</p>'}</div>${inactive.length?`<details class="preparation-section preparation-next"><summary>Вне рабочего маршрута · ${inactive.length}</summary><div class="ui-list ui-soft-list">${inactive.map(t=>taskCard(t,model)).join('')}</div></details>`:''}`;
 if(filters.modal)return `<p class="route-caption">Записей: ${count}${filters.search?.trim()?' · Поиск «'+esc(filters.search.trim())+'»':''}</p>${controls}${list}`;
 return `<div class="list-heading route-prep-heading"><h2>Подготовка <span>· ${count}</span></h2>${controls}</div>
 <div class="place-list route-prep-scroll" role="region" aria-label="Задачи подготовки" tabindex="0">${list}</div>`;
}

const monthLabel=new Intl.DateTimeFormat('ru',{month:'long',year:'numeric',timeZone:'UTC'});
const shortDate=new Intl.DateTimeFormat('ru',{day:'numeric',month:'short',timeZone:'UTC'});
const noon=day=>new Date(day+'T12:00:00Z');
export const routeDayLabel=day=>shortDate.format(noon(day));
function navButton(action,id,symbol,label,attributes=''){
 return `<button type="button" class="ui-button ui-button--quiet route-button route-nav-button" data-route-action="${action}" data-id="${esc(id)}" aria-label="${esc(label)}" ${attributes}>${icon(symbol)}</button>`;
}
export function deadlineTaskList(model,day,filters){
 const tasks=calendarDeadlines(model,filters).get(day)||[];
 return '<div class="ui-list ui-soft-list route-task-list">'+tasks.map(t=>taskCard(t,model,{showDate:false})).join('')+'</div>';
}
function deadlineButton(day,tasks){
 if(!tasks?.length)return '';
 return `<button type="button" class="ui-button ui-button--compact route-deadline-caption" data-route-action="day-deadlines" data-id="${day}" aria-label="Задач со сроком ${esc(dateLabel(day))} — ${tasks.length}">Сроки · ${tasks.length}</button>`;
}

export function calendar(model,{focusDay,today,calendarMonth,kind,state,search,prepState},due=calendarDeadlines(model,{search,prepState})){
 const first=calendarMonth+'-01',grid=monthDays(first);
 const {start_date,end_date}=model.trip;
 const header=`<div class="route-month-heading">${navButton('month','-1','left','Предыдущий месяц')}<h2 aria-live="polite" tabindex="-1">${esc(monthLabel.format(noon(first)))}</h2>${navButton('month','1','right','Следующий месяц')}</div>`;
 const weeks=Math.ceil((grid.findLastIndex(day=>day.startsWith(calendarMonth))+1)/7);
 const days=grid.slice(0,weeks*7).map(day=>{
  const {count,housing}=calendarFacts(model,day,{kind,state,search});
  const total=due.get(day)?.length;
  const corner=total?`<span aria-hidden="true" class="route-deadline-corner" data-route-action="day-deadlines" data-id="${day}"></span>`:'';
  const inTrip=start_date&&end_date&&day>=start_date&&day<=end_date;
  return `<button type="button" class="route-month-day ui-button-feedback" data-route-action="day" data-id="${day}" data-drop-day="${day}" ${count?`data-route-day-count="${count}"`:''} ${housing?'data-night':''} ${total?`data-deadline-count="${total}"`:''} aria-pressed="${day===focusDay}" ${day===today?'aria-current="date"':''} aria-label="${esc(dateLabel(day))}${count?', посещений и переездов — '+count:''}${day===today?', сегодня':''}${housing?', подтверждённое проживание':''}${total?', задач со сроком в этот день — '+total:''}" ${day.slice(0,7)!==calendarMonth?'data-outside="true"':''} ${inTrip?'data-trip="true"':''}><span class="planning-day-number">${Number(day.slice(-2))}</span>${calendarDots(count)}${corner}</button>`;
 }).join('');
 return `<section id="route-calendar" class="route-month ui-panel" aria-label="Календарь поездки" data-weeks="${weeks}">${header}<div class="route-month-grid">${['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(d=>`<span class="route-caption">${d}</span>`).join('')}${days}</div><div class="route-month-actions">${btn('day',today,'Сегодня','quiet')}${model.trip.start_date&&model.trip.start_date!==today?btn('day',model.trip.start_date,'К началу поездки','quiet'):''}</div></section>`;
}
const routeKinds={'':'Все типы',visit:'Посещения',stay:'Проживание',transport:'Переезды',decision:'Решения'};
const routeStates={'':'Все',active:'Запланировано',done:'Состоялось',cancelled:'Пропущено'};
function emptyAction(kind,state,search){
 if(!search.trim())return btn('clear-filters','','Сбросить фильтры','quiet');
 return kind||state?btn('clear-search-and-filters','','Сбросить поиск и фильтры','quiet'):
  btn('clear-search','','Очистить поиск','quiet');
}
function filtersHtml({kind,state,search,filtersOpen,comparing}){
 const count=Number(Boolean(kind))+Number(Boolean(state));
 const fields=(field,label,options,value)=>`<label>${label}<select class="ui-field" data-route-filter="${field}">${Object.entries(options).map(([key,name])=>`<option value="${key}" ${key===value?'selected':''}>${name}</option>`).join('')}</select></label>`;
 const clearSearch=search?`<button type="button" class="ui-button ui-button--quiet ui-button--icon route-search-clear" data-route-action="clear-search" aria-label="Очистить поиск" title="Очистить поиск">${icon('close')}</button>`:'';
 return `<div class="route-search-controls"><div class="planner-search ui-field-group"><label for="route-search">${icon('search')}</label><input id="route-search" type="search" data-route-filter="search" placeholder="Найти в плане" aria-label="Поиск по плану" value="${esc(search)}">${clearSearch}</div>
 <div class="route-search-actions"><button type="button" class="ui-button ui-button--soft route-button" data-route-action="filters" aria-controls="route-filter-panel" aria-expanded="${filtersOpen}">${icon('sliders')}<span>Фильтры${count?' · '+count:''}</span></button><details class="route-more"><summary class="ui-button ui-button--quiet ui-button--icon route-button" aria-label="Ещё" title="Ещё">${icon('ellipsis')}</summary><div popover="manual">${btn('registry','','Билеты и брони','quiet')}${btn('excluded','','Исключённые пункты','quiet')}${btn('export-route','','Рабочий маршрут в PDF','quiet','file')}${comparing?btn('reset-view','','Вернуться к рабочему маршруту','quiet'):''}</div></details></div></div>
 <div id="route-filter-panel" class="route-filter-panel" ${filtersOpen?'':'hidden'}>${fields('kind','Тип маршрута',routeKinds,kind)}${fields('state','Состояние',routeStates,state)}${count?btn('clear-filters','','Сбросить фильтры','quiet'):''}</div>
 ${count?`<div class="route-active-filters">${kind?btn('clear-kind','',esc(routeKinds[kind])+icon('close'),'quiet'):''}${state?btn('clear-state','',esc(routeStates[state])+icon('close'),'quiet'):''}</div>`:''}`;
}

function routeDecisionCard(s,{row,options,option,branch,matchingOptions},{focusDay,filtered,allowed,renderEntries,branchDeadlines}){
 const original=byId(s,'decisions',row.id);
 const headingId='route-decision-title-'+row.id,panelId='route-option-panel-'+row.id;
 const tabId=optionId=>'route-option-tab-'+optionId;
 const index=options.indexOf(option),previous=options[index-1],next=options[index+1];
 const isWorking=Boolean(option&&option.id===original.working_option_id),accepted=original.resolution==='accepted';
 const workingIndex=options.findIndex(o=>o.id===original.working_option_id);
 const canAct=allowed&&option&&byId(s,'items',row.id)?.state!=='cancelled';
 const arrow=(direction,target,symbol,label)=>navButton('view-option',row.id+':'+(target?.id||''),symbol,label,
  `data-option-direction="${direction}" ${target?'':'disabled'}`);
 const workingLabel=workingIndex<0?'Рабочий вариант не выбран':'Рабочий вариант · '+(workingIndex+1);
 const emptyCandidate=canAct&&!isWorking&&!accepted&&!filtered&&!branch.length;
 const optionScope=emptyCandidate&&s.scopes.find(sc=>live(sc)&&sc.option_id===option.id);
 const freeTime=optionScope&&!choiceHasOwnPlacements(s,row.id,optionScope.id);
 const matches=matchingOptions.length===1?'Есть совпадения в варианте '+matchingOptions[0]+'.':
  matchingOptions.length?'Совпадения в вариантах '+matchingOptions.join(', ')+'.':'Нет пунктов по этому фильтру.';
 const emptyText=filtered?matches:freeTime?'В этом варианте время останется свободным.':'В этом варианте пока нет пунктов.';
 const action=canAct?(isWorking?(accepted||!decisionActive(s,original)?'':btn('accept',row.id,'Утвердить','primary','')):
  accepted?btn('reopen',row.id,'Пересмотреть','quiet',''):btn('working',row.id+':'+option.id,'Сделать рабочим','soft','')):'';
 const composition=canAct?`<button type="button" class="ui-button ui-button--quiet ui-button--icon route-button" aria-label="Состав вариантов" title="Состав вариантов" data-route-action="route-composition" data-id="${esc(row.id)}">${icon('sliders')}</button>`:'';
 const tabs=options.length>1?`<div class="route-option-tabs" role="tablist" aria-labelledby="${esc(headingId)}">${options.map((candidate,i)=>
  `<button type="button" class="ui-button ui-button--quiet route-button route-nav-button" role="tab" id="${esc(tabId(candidate.id))}" aria-controls="${esc(panelId)}" aria-selected="${i===index}" tabindex="${i===index?0:-1}" data-route-action="view-option" data-id="${esc(row.id+':'+candidate.id)}" aria-label="${routeOptionName(i+1)}${i===workingIndex?(accepted?', рабочий, утверждён':', рабочий'):''}" ${i===workingIndex?'data-working':''}><span class="planning-day-number">${i+1}</span></button>`
 ).join('')}</div>`:'';
 const days=groupRouteEntries(branch).map(([day,entries])=>
  `<section class="route-option-date" data-route-branch-date="${day}" ${day===focusDay?'data-selected="true"':''}><h5 class="route-date" tabindex="-1">${day==='9999'?'Без даты':esc(dateLabel(day))}${branchDeadlines(day)}</h5>${renderEntries(entries,true)}</section>`
 ).join('');
 const navigation=tabs?`<div class="route-option-navigation">${arrow('previous',previous,'left','Предыдущий вариант')}${tabs}${arrow('next',next,'right','Следующий вариант')}</div>`:'';
 const swipe=options.length>1?` data-route-swipe="${esc(row.id)}" data-prev="${esc(previous?.id||'')}" data-next="${esc(next?.id||'')}"`:'';
 const panel=option?`<div class="route-option-viewport" id="${esc(panelId)}" ${tabs?`role="tabpanel" aria-labelledby="${esc(tabId(option.id))}"`:''}>
  ${days||`<p class="route-caption">${emptyText}</p>`}
 </div>`:'<p class="route-decision-empty route-caption">Вариантов пока нет</p>';
 return `<section class="route-decision" data-decision-id="${esc(row.id)}" aria-labelledby="${esc(headingId)}"${swipe}><header>
  <div class="route-decision-heading">${iconBadge({icon:icon('decision'),tone:'decision'})}<div>
   <h4 id="${esc(headingId)}" tabindex="-1">${routeDecisionTitle}</h4>
   <div class="route-decision-state"><span>${workingLabel}</span>${accepted?`<span data-approved>${icon('complete')}Утверждён</span>`:''}</div>
  </div></div>
  ${navigation||action||composition?`<div class="route-option-toolbar">${navigation}${canAct?`<div class="route-option-action">${action}${composition}</div>`:''}</div>`:''}
 </header>${panel}</section>`;
}

export function routeHtml(model,{focusDay,visibleDay=focusDay,today,calendarMonth=focusDay.slice(0,7),kind='',state='',search='',choices={},prepMode='trip',prepState='active',allowed=false,calendarOpen=false,filtersOpen=false}){
 const viewed=viewedModel(model,choices),s=viewed.sources,root=s.scopes.find(sc=>!sc.parent_scope_id&&live(sc));
 const filters={kind,state,search},due=calendarDeadlines(model,{search,prepState});
 const hasFilters=Boolean(kind||search.trim()||state);
 const renderEntries=(entries,compact=false)=>{
  const stays=entries.filter(entry=>entry.stayPhase&&byId(s,'items',entry.row.item_id)?.state!=='cancelled');
  const [checkout,checkin]=stays;
  const transfer=stays.length===2&&checkout.stayPhase==='Выезд'&&checkin.stayPhase==='Заселение'&&checkout.row.item_id!==checkin.row.item_id;
  return entries.map((entry,index)=>{
   if(entry.type!=='placement')return routeDecisionCard(model.sources,entry,{focusDay:visibleDay,filtered:hasFilters,allowed,renderEntries,branchDeadlines});
   const afterCheckout=transfer&&entry===checkin&&entries[index-1]===checkout;
   const fromCommon=!compact||Boolean(entry.choiceEdge);
   const source=fromCommon?routeDateSource(model.sources,entry.row,{fromCommon}):null;
   return placementCard(source?.sourceWorking?model:viewed,source?.placement||entry.row,
    {compact,shared:entry.shared,stayPhase:entry.stayPhase,day:entry.date,allowed,afterCheckout,fromCommon});
  }).join('');
 };
 const prep={mode:prepMode,day:focusDay,search,state:prepState,allowed};
 const taskCount=preparationCount(model,{...prep,day:visibleDay});
 const groups=root?routeDayGroups(viewed,root.id,{focusDay,...filters}):[];
 const hasResults=groups.some(([,entries])=>entries.length);
 const noMatches=hasResults?'На эту дату нет совпадений.':
  search.trim()&&prepMode==='trip'&&taskCount?'Совпадения есть только в «Подготовке».':'В маршруте нет совпадений.';
 const headings=new Set(groups.map(([date])=>date));
 const branchDeadlines=day=>{
  if(headings.has(day))return '';
  headings.add(day);
  return deadlineButton(day,due.get(day));
 };
 const days=groups.map(([date,entries])=>{
  const filtered=!entries.length&&hasFilters;
  const selected=date===visibleDay;
  return `<section class="route-list-day" data-route-date="${date}" ${selected?'data-selected="true"':''}><h3 class="route-date" tabindex="-1">${date==='9999'?'Без даты':esc(dateLabel(date))}${date===today?pill('Сегодня','accent'):''}${deadlineButton(date,due.get(date))}</h3>${renderEntries(entries)||
   `<div class="route-empty"><p>${filtered?noMatches:'На этот день планов нет'}</p>${filtered?emptyAction(kind,state,search):''}</div>`}</section>`;
 }).join('');
 const toolbar=`<div class="route-agenda-controls">${filtersHtml({kind,state,search,filtersOpen,comparing:Object.keys(choices).length>0})}</div>`;
 const visibleLabel=esc(routeDayLabel(visibleDay));
 return `<div class="route-workspace workspace"><aside id="route-sidebar" class="sidebar route-sidebar" aria-label="Календарь и подготовка" data-calendar-open="${calendarOpen}"><div class="route-mobile-tools"><button type="button" class="ui-button ui-button--soft route-button" data-route-action="calendar" aria-label="Календарь, день в ленте ${visibleLabel}" aria-expanded="${calendarOpen}" aria-controls="route-calendar">${icon('calendar')}<span>${visibleLabel}</span>${icon('chevron')}</button>
 ${btn('preparation','','Подготовка · '+taskCount,'soft')}</div><div class="route-calendar-frame">${calendar(model,{focusDay,today,calendarMonth,...filters},due)}
 <div class="route-calendar-boundary">${sidebarHeightDivider({id:'route-calendar-divider',panelId:'route-calendar',label:'Высота календаря'})}</div></div>${preparationHtml(model,prep)}
 ${sidebarWidthDivider({id:'route-sidebar-divider',panelId:'route-sidebar',label:'Ширина панели календаря и подготовки'})}</aside>
 <section class="route-main-scroll" tabindex="0" aria-label="Лента маршрута" data-planning-scroller="unified"><div class="route-main">${toolbar}
 <div class="route-agenda">${days}</div>${allowed?btn('new','','＋ Добавить пункт или задачу','soft'):''}</div></section></div>`;

}
export function bookingCard(model,b){
 const services=bookingServices(model.sources,b.id).filter(v=>!historicalService(v));
 const single=services.length===1?services[0]:null;
 const target=single?'service:'+single.id:'booking:'+b.id;
 const label=single?labelFor(model.sources,'service',single.id):b.provider_name||b.reference||'Бронь',kind=b.category==='lodging'?'stay':['rail','air'].includes(b.category)?'transport':'visit';
 const appearance={icon:icon(kind==='stay'?'bed-double':b.category==='air'?'plane':b.category==='rail'?'train':'ticket'),tone:kind==='stay'?'lodging':'accent'};
 const first=services.filter(firstServiceDay).sort(byServiceDate)[0];
 const date=single?serviceDates(model,single):first?(first.validity==='unknown'?'Первая дата по плану · ':'Первая дата · ')+compactWhen(first):'';
 const meta=[date,single?b.provider_name:'',b.reference,services.length>1?'Позиций в заказе: '+services.length:''].filter(Boolean).join(' · ');
 const review=services.map(v=>serviceReview(model,v)).filter(Boolean);
 const badges=review.length?[readinessPill('needs_review')]:[];
 const caption=[meta,review[0],attachmentCountLabel(model.sources,b.id,single?.id,{shared:services.length>1})].filter(Boolean).join(' · ');
 return `<article class="route-card" data-kind="${kind}"><button class="route-card-open" type="button" data-route-action="open" data-id="${esc(target)}">${iconBadge(appearance)}<span class="route-card-copy"><strong class="route-card-name">${esc(label)}</strong>${caption?`<span class="route-caption">${esc(caption)}</span>`:''}${pills(badges)}</span></button></article>`;
}
