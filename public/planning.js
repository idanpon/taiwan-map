import {newRequestId} from './browser-crypto.js';
import { isTravel } from './planning-travel.js';
import { travelItemEditor } from './planning-travel-editor.js';
import {readClientConfiguration,sessionStores,trackTouchInput,escapeHtml as esc} from './client-runtime.js';
import {createApiClient} from './api-client.js';
import {createAccountUI} from './accounts.js';
import {createAuthStartup,createLoadingScreenUI} from './auth-startup.js';
import {createThemeUI} from './theme.js';
import {createHelpUI} from './help.js';
import {installDialogBackdrop} from './dialogs.js';
import {installSheetSwipe} from './sheet-swipe.js';
import {createNotice} from './notice.js';
import {createPlaceRatings} from './place-ratings.js';
import {renderPlanningPilot,travelDetails,pilotIcon as kindIcon} from './planning-pilot-view.js';
import {dateSnapshot,moveDateDraft,planItemMove} from './planning-pilot-model.js';
import {installPlanningDrag} from './planning-drag.js';
import {renderPlanningCanvas,installPlanningLayout} from './planning-viewport.js';
import {installPlanningZoneDisclosure} from './planning-zone-disclosure.js';
import {installPlanningNavigation} from './planning-navigation.js';
import {kindLabels,stateLabels,priorityLabels,addDays,dayInZone,itemDates,urgency,dateLabel} from './planning-model.js';
import {initialZone,emptyZonePlan,localPoint,offsetLabel,zoneAt} from './trip-timezones.js';
import {createTimeReview,editTripTime,itemDateEditor,timezoneExplanation,zoneBadge,pointText} from './planning-time-ui.js';
import {reminderCard} from './planning-reminders-ui.js';
import {installDatePicker,setDateValue} from './date-picker.js';
import {createRoutePlanningUI} from './route-planning-ui.js';
const $=id=>document.getElementById(id);
trackTouchInput(document);
const config=window.TAIWAN_CONFIG||{};
let zone=emptyZonePlan;
const closeDatePicker=installDatePicker(document,{today:()=>dayInZone(new Date(),zone)});
const tripDateFormat=new Intl.DateTimeFormat('ru',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const departureDateFormat=new Intl.DateTimeFormat('ru',{day:'numeric',month:'short',timeZone:'UTC'});
function tripDateSummary({departure_date,start_date,end_date}){
 const date=value=>new Date(value+'T12:00:00Z');
 const departure=departure_date&&'Вылет '+(departure_date.slice(0,4)===start_date?.slice(0,4)?departureDateFormat.format(date(departure_date)):dateLabel(departure_date));
 const range=start_date&&end_date?tripDateFormat.formatRange(date(start_date),date(end_date)):dateLabel(start_date||end_date);
 return [departure,range].filter(Boolean);
}
let data,plan,view='month',focusDay=dayInZone(new Date(),zone),kind='',state='active',search='',busy=false,dirty=false,editingId=null,currentPreview=null,previewSequence=0,accountUI,startup,reminderUI,routeUI;
const filterDisplays=[...document.querySelectorAll('.planner-filters select,.planner-filters input')].map(control=>{
 const wrapper=document.createElement('span'),value=document.createElement('span');wrapper.className='planner-filter-control';value.className='planner-filter-value';value.setAttribute('aria-hidden','true');control.before(wrapper);wrapper.append(control,value);
 const update=()=>{value.textContent=control.tagName==='SELECT'?control.selectedOptions[0]?.textContent||'':control.value||control.placeholder;value.classList.toggle('is-placeholder',control.tagName==='INPUT'&&!control.value)};
 control.addEventListener('input',update);control.addEventListener('change',update);update();return update;
});
function syncFilterDisplays(){for(const update of filterDisplays)update()}
const dialog=$('planning-dialog'),previewDialog=$('planning-preview');
const dialogBody=dialog.querySelector('.ui-overlay-body'),previewBody=previewDialog.querySelector('.ui-overlay-body');
const dialogContent=$('planning-dialog-content'),dialogError=$('planning-dialog-error'),dialogTitle=$('planning-dialog-title');
const setBusy=value=>{busy=value},setDirty=value=>{dirty=value};
const timeReview=createTimeReview({scroller:dialogBody,content:dialogContent,title:dialogTitle,error:dialogError,esc,setBusy,setDirty});
let drag,pendingId=null,lastMove=null,loadSequence=0,activeItemId=null,listLimit=180;
const viewScroll={month:0,list:0};
const layout=installPlanningLayout({canvas:$('planning-canvas'),topbar:document.querySelector('.topbar'),topButton:$('planning-top'),window});
installPlanningZoneDisclosure({container:$('planning-zone-disclosure'),button:$('planning-zone-label'),popup:$('planning-zone-help'),document,window});
const notice=createNotice($('toast'));
const placeRatings=createPlaceRatings({api,notice});
const toast=(message,tone='neutral',action)=>notice.show(message,{tone,action});
const periodMoveMessage='Период переносится целиком. Измените даты в карточке записи.';
const {storage,legacyStorage}=sessionStores(window);
const {apiBase,configurationError,authMode}=readClientConfiguration(config);
const transport=createApiClient({apiBase,authMode,storage,legacyStorage,onUnauthorized:()=>{if(!startup?.running)showLogin()}});
async function api(path,options){if(configurationError)throw new Error(configurationError);return transport(path,options)}
const allowed=()=>data&&['admin','editor'].includes(data.user.role);
createThemeUI({document,window,onChange:()=>{}});
function canLeave(){return !busy&&(!dirty||window.confirm('Изменения не сохранены. Закрыть без сохранения?'))}
installDialogBackdrop(dialog,{canClose:canLeave});installDialogBackdrop(previewDialog,{canClose:()=>!busy});
for(const [card,canClose] of [[dialog,canLeave],[previewDialog,()=>!busy]]){
 const swipe=installSheetSwipe({card,document,enabled:()=>card.open&&card.classList.contains('ui-sheet')&&!busy,close:()=>{if(canClose())card.close()}});
 card.addEventListener('close',swipe.cancel);
}
dialog.addEventListener('cancel',e=>{if(!canLeave())e.preventDefault()});previewDialog.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
dialog.addEventListener('close',()=>{
 dirty=false;editingId=null;reminderUI=null;const previous=activeItemId;activeItemId=null;if(previous)document.querySelector(`[data-record="${CSS.escape(previous)}"] [data-item]`)?.focus({preventScroll:true});
 if(plan&&new URLSearchParams(location.hash.slice(1)).has('item'))history.replaceState(null,'',location.pathname+location.search);
});
document.addEventListener('click',event=>{
 const filters=$('planning-filter-block');if(filters.open&&!filters.contains(event.target))filters.open=false;
 const badge=event.target.closest('[data-zone-toggle]'),help=badge&&$(badge.dataset.zoneToggle);
 if(!help)return;help.hidden=!help.hidden;
 for(const other of document.querySelectorAll('[data-zone-toggle]'))if(other.dataset.zoneToggle===help.id)other.setAttribute('aria-expanded',String(!help.hidden));
});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&$('planning-filter-block').open&&!dialog.open){$('planning-filter-block').open=false;$('planning-filter-block').querySelector('summary').focus()}});
$('planning-close').onclick=()=>{if(canLeave())dialog.close()};$('planning-preview-close').onclick=()=>{if(!busy)previewDialog.close()};
function showDialog(title,html,{system=false,wide=false}={}){
 dialog.classList.toggle('ui-dialog',system);
 dialog.classList.toggle('ui-sheet',!system);
 dialog.classList.toggle('planning-form-sheet',wide);
 dialogTitle.textContent=title;dialogContent.innerHTML=html;dialogError.textContent='';dirty=false;
 if(!dialog.open)dialog.showModal();
 dialogBody.scrollTop=0;dialogTitle.focus({preventScroll:true});
}
$('login-back').onclick=()=>{location.href='./'};
function showLogin(){routeUI?.reset();drag?.cancel();lastMove=null;++loadSequence;notice.clear();closeDatePicker();data=null;plan=null;dirty=false;busy=false;for(const id of ['planning-canvas','planning-dialog-content','planning-preview-content'])$(id).replaceChildren();accountUI?.update();dialog.close();previewDialog.close();$('accounts-dialog').close();$('help-dialog').close();$('application').hidden=true;$('login').hidden=false;$('auth-loading').hidden=true;$('auth-content').hidden=false;$('login-back').hidden=false;document.body.classList.remove('app-active');accountUI?.showLogin()}
function filtered(ignoreState=false){return (plan?.items||[]).filter(i=>(!kind||i.kind===kind)&&(ignoreState||!state||(state==='active'?!['done','cancelled'].includes(i.state):i.state===state))&&(!search||[i.title,i.description,i.note,i.transport?.service_number,...(i.transport?.stops||[]),...i.places.map(p=>p.place_name)].join(' ').toLowerCase().includes(search)))}
function itemMoments(i){return [i.starts_at,i.ends_at].filter(Boolean).map(at=>localPoint(at,zone))}
function itemWhen(i){
 const points=itemMoments(i);
 if(points.length)return points.map(pointText).join(' — ');
 const [start,end]=itemDates(i,zone);
 return start?dateLabel(start)+(end!==start?' — '+dateLabel(end):''):'Без даты';
}
function whenWithBadges(i,control){
 const points=itemMoments(i);
 return points.length?points.map(p=>`<span class="planning-time-point">${esc(dateLabel(p.day))} · ${esc(p.time)} ${zoneBadge(p,esc,control)}</span>`).join(' — '):esc(itemWhen(i));
}
function recordDateHtml(item){
 if(isTravel(item.kind))return travelDetails(item)+(allowed()?`<button type="button" class="ui-button ui-button--quiet ui-button--compact planning-date-action" data-edit="${esc(item.id)}">${kindIcon('calendar')} Даты и время ${kindIcon('pencil')}</button>`:'');
 const points=itemMoments(item),label=points.length?points.map(point=>dateLabel(point.day)+' · '+point.time).join(' — '):itemWhen(item);
 const value=allowed()?`<button type="button" class="ui-button ui-button--quiet ui-button--compact planning-date-action" data-move-date="${esc(item.id)}" aria-label="Изменить дату: ${esc(label)}">${kindIcon('calendar')}<span>${esc(label)}</span>${kindIcon('pencil')}</button>`:`<span class="planning-date-action">${kindIcon('calendar')}<span>${esc(label)}</span></span>`;
 const badges=[...new Map(points.map(point=>[point.badge,point])).values()].map(point=>zoneBadge(point,esc,'planning-item-zone-help')).join('');
 return `<div class="planning-record-date">${value}${badges}</div>`;
}
const statesForKind=kind=>kind==='visit'?{open:'Запланировано',in_progress:'В пути / идёт',done:'Состоялось',cancelled:'Пропустили'}:kind==='decision'?{open:'Открыто',in_progress:'В работе',done:'Принято',cancelled:'Отменено'}:stateLabels;
function stateLabel(i){return statesForKind(i.kind)[i.state]}
function render({keepAgenda=false}={}){
 syncFilterDisplays();if(!plan)return;const items=filtered(),today=dayInZone(new Date(),zone);
 const canvas=$('planning-canvas'),previous=canvas.querySelector('[data-planning-scroller]');
 const previousView=previous?.dataset.planningScroller;
 const openingList=view==='list'&&previousView!==view;
 const pageTop=openingList?0:window.scrollY;
 const agenda=keepAgenda?canvas.querySelector('.planning-agenda'):null;
 const agendaTop=agenda?agenda.getBoundingClientRect().top+pageTop:0;
 if(previous)viewScroll[previousView]=previous.scrollTop;
 if(canvas.dataset.day!==focusDay)viewScroll.month=0;
 const compactHeader=routeUI?.active&&$('planning-trip-edit-summary');
 const tripLabel=$('planning-trip');
 tripLabel.hidden=Boolean(compactHeader)&&allowed();
 if(compactHeader){
  const parts=tripDateSummary(plan.trip),summary=parts.join(' · ');
  const dates=parts.map(part=>'<span>'+esc(part)+'</span>').join(' · ');
  tripLabel.innerHTML=dates;
  compactHeader.innerHTML=dates||'Даты поездки';
  $('planning-trip-edit').setAttribute('aria-label',summary?'Даты поездки и часовые пояса. '+summary:'Даты поездки и часовые пояса');
 }else{
  tripLabel.textContent='Вылет '+dateLabel(plan.trip.departure_date)+' · '+dateLabel(plan.trip.start_date)+' — '+dateLabel(plan.trip.end_date);
  $('planning-trip-edit').setAttribute('aria-label','Даты поездки и часовые пояса');
 }
 $('planning-new').hidden=!allowed();$('planning-trip-edit').hidden=!allowed();
 $('planning-zone-label').textContent=localPoint(Date.now(),zone).badge;
 $('planning-zone-help').innerHTML=`<p>${timezoneExplanation}</p><ul><li>Москва · Europe/Moscow · UTC+3</li>${zone.changes.map(change=>`<li>С ${esc(pointText(localPoint(change.at,zone)))} · ${esc(change.zone)}</li>`).join('')}</ul>`;
 $('planning-period').textContent=view==='month'?new Intl.DateTimeFormat('ru',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(focusDay+'T12:00:00Z')):'';
 $('planning-navigation').hidden=view==='list';$('planning-list-actions').hidden=view!=='list';
 const completed=filtered(true).filter(item=>item.state==='done').length;
 $('planning-completed-control').hidden=!completed&&state==='active';$('planning-completed-label').textContent='Выполненные · '+completed;$('planning-completed').checked=state===''||state==='done';
 $('planning-canvas').dataset.view=view;canvas.dataset.day=focusDay;
 document.body.classList.toggle('planning-model-3',Boolean(routeUI?.active));
 if(routeUI?.active){
  $('planning-navigation').hidden=true;$('planning-list-actions').hidden=true;
  canvas.dataset.view='unified';
  routeUI.render({today});return;
 }
 renderPlanningCanvas(canvas,renderPlanningPilot({view,items,plan,zone,focusDay,today,allowed:allowed(),pendingId,listLimit,hasFilters:Boolean(kind||search||state!=='active'||plan.items.length&&!items.length)}));
 $('planning-prev').hidden=$('planning-next').hidden=view==='list';
 const agendaShift=agenda?agenda.getBoundingClientRect().top+window.scrollY-agendaTop:0;
 layout.refresh({scrollTop:openingList?0:viewScroll[view],pageTop:pageTop+agendaShift});
 // Start the selection animation after layout and scroll have been updated.
 if(previousView!==view){
  for(const button of $('planning-views').querySelectorAll('[data-view]'))button.setAttribute('aria-pressed',String(button.dataset.view===view));
 }
}
function placesHtml(item){
 const places=item.places.filter(place=>place.place_id||place.deleted);
 if(!places.length)return '';
 const unique=new Map(places.map(place=>[(place.place_id||place.place_name),place]));
 return '<section class="planning-relations"><h3>Связанные места</h3>'+[...unique.values()].map(place=>
  place.place_id?`<a class="planning-related-item" href="./#place=${encodeURIComponent(place.place_id)}">${esc(place.place_name)} ↗${place.hidden?'<span>Место скрыто</span>':''}</a>`:
  `<p>${esc(place.place_name)} <span class="muted">· Место удалено</span></p>`
 ).join('')+'</section>';
}
function relationRows(items){return '<ul class="planning-relation-list ui-list">'+items.map(i=>`<li><button class="planning-relation-row ui-button-feedback" data-item="${esc(i.id)}"><span class="planning-relation-name">${kindIcon(i.kind)}<span>${esc(i.title)}</span></span><span class="ui-status planning-state" data-state="${esc(i.state)}">${esc(stateLabel(i))}</span></button></li>`).join('')+'</ul>'}
function relationsHtml(item){const incoming=plan.items.filter(i=>i.dependencies.includes(item.id)),deps=item.dependencies.map(id=>plan.items.find(i=>i.id===id)).filter(Boolean);return (deps.length?'<section class="planning-relations"><h3>Зависит от</h3>'+relationRows(deps)+'</section>':'')+(incoming.length?'<section class="planning-relations"><h3>Следующие шаги</h3>'+relationRows(incoming)+'</section>':'')}
function actionsHtml(item){
 if(!allowed())return '';
 const id=esc(item.id),primary=item.kind==='decision'&&item.state==='done'?`<button class="ui-button ui-button--primary" data-reopen="${id}">Пересмотреть решение</button>`:item.kind!=='decision'&&item.state!=='cancelled'?`<button class="ui-button ${item.state==='done'?'ui-button--soft':'ui-button--success'}" data-complete="${id}">${kindIcon(item.state==='done'?'undo':'check')}${item.state==='done'?'Вернуть в план':'Готово'}</button>`:'';
 return `<div class="planning-record-actions">${primary}<div class="planning-record-secondary"><button class="ui-button ui-button--quiet ui-button--compact" data-edit="${id}">Изменить</button><button class="ui-button ui-button--quiet ui-button--compact ui-button--danger" data-delete="${id}">Удалить</button></div></div>`;
}
function openItem(id){
 if(routeUI?.active){routeUI.open('item',id);return;}
 if(!plan||!canLeave())return;const i=plan.items.find(i=>i.id===id);if(!i){toast('Запись удалена или недоступна.');return}editingId=null;activeItemId=id;
 const u=urgency(i,{zone}),deadlineToday=!isTravel(i.kind)&&i.kind!=='visit'&&u.kind==='current'&&itemDates(i,zone)[1]===dayInZone(new Date(),zone);
 showDialog(i.title,`<div class="planning-dialog-meta muted"><span class="planning-kind-label" data-kind="${i.kind}">${kindIcon(i.kind)}${esc(kindLabels[i.kind])}</span><span aria-hidden="true">·</span><span class="ui-status" data-state="${esc(i.state)}">${esc(stateLabel(i))}</span></div>${recordDateHtml(i)}<p class="muted" id="planning-item-zone-help" hidden>${timezoneExplanation}</p>${!isTravel(i.kind)&&u.label&&u.kind!=='quiet'?`<span class="planning-indicator ${u.kind} ${deadlineToday?'is-deadline':''}">${esc(deadlineToday?'Срок сегодня':u.label)}</span>`:''}${i.fixed_external?'<p class="planning-warning">Фиксированная внешняя дата / время. Перенос поездки не сдвигает её.</p>':''}${i.description?`<div class="planning-description">${esc(i.description)}</div>`:''}${i.note?`<h3>Заметка участников</h3><div class="planning-note">${esc(i.note)}</div>`:''}${placesHtml(i)}${relationsHtml(i)}${i.source_urls.length?`<details><summary>${isTravel(i.kind)?'Ссылки и подтверждения':'Источники'}</summary>${i.source_urls.map(url=>`<p><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)} ↗</a></p>`).join('')}</details>`:''}${i.kind==='decision'?`<h3>${i.state==='done'?'Принятое решение':'Варианты'}</h3><div class="planning-options">${i.options.map(o=>`<button type="button" class="ui-button" data-option="${esc(o.id)}" data-decision="${esc(i.id)}" ${!allowed()||!['open','in_progress'].includes(i.state)?'disabled':''}>${i.selected_option_id===o.id?'✓ ':''}${esc(o.label)}${o.description?`<span class="muted planning-description"> — ${esc(o.description)}</span>`:''}</button>`).join('')||'<p class="muted">Варианты ещё не заданы.</p>'}</div>`:''}${actionsHtml(i)}<section id="planning-reminder" class="planning-reminder"></section><details class="planning-history" id="planning-history"><summary>История изменений</summary><div>Загрузка…</div></details>`);
 history.replaceState(null,'','#item='+encodeURIComponent(id));
 reminderUI=reminderCard({mount:$('planning-reminder'),item:i,plan:zone,notifications:accountUI.notifications,api,esc,review:timeReview,setDirty,setBusy,toast,openSettings:()=>{if(!busy)void accountUI.openNotifications()}});
 $('planning-history').addEventListener('toggle',async e=>{if(!e.target.open)return;try{const result=await api('/api/planning/items/'+id+'/events');const labels={create:'Создано',update:'Изменено',resolve:'Принято решение',reopen:'Решение открыто повторно',dependency_deleted:'Связанная запись удалена'};if($('planning-history'))$('planning-history').querySelector('div').innerHTML=result.events.map(x=>`<p>${esc(new Date(x.created_at).toLocaleString('ru',{timeZone:zoneAt(x.created_at,zone).zone}))} · ${esc(x.actor)}<br>${esc(labels[x.action]||x.action)}</p>`).join('')||'История пуста.'}catch(error){toast(error.message)}},{once:true});
}
function selectOptions(values,current){return Object.entries(values).map(([id,label])=>`<option value="${id}" ${id===current?'selected':''}>${esc(label)}</option>`).join('')}
function editItem(id=null,day=dayInZone(new Date(),zone)){
 if(routeUI?.active){routeUI.edit();return;}
 if(!allowed()||!canLeave())return;const old=id?plan.items.find(i=>i.id===id):null;if(id&&!old)return;
 const i=old||{kind:'task',title:'',description:'',note:'',state:'open',priority:'normal',date_start:day,date_end:null,starts_at:null,ends_at:null,event_timezone:initialZone.zone,sort_order:0,fixed_external:false,source_urls:[],options:[],places:[],dependencies:[]};editingId=id;
 let options=i.options.map(o=>({...o})),links=i.places.filter(link=>!link.role).map(l=>({...l}));
 const dates=itemDateEditor(i,zone,esc,{showFixed:false}),travel=travelItemEditor(i,plan,esc);
 showDialog(id?'Изменить запись':'Новая запись',`<form id="planning-form" class="planning-form"><div class="form-columns"><label>Тип<select class="ui-field ui-field--soft" name="kind" ${isTravel(i.kind)?'disabled':''}>${selectOptions(kindLabels,i.kind)}</select></label><label>Приоритет<select class="ui-field ui-field--soft" name="priority">${selectOptions(priorityLabels,i.priority)}</select></label></div><label><span data-title-label>Название</span><input class="ui-field ui-field--soft" name="title" required maxlength="160" value="${esc(i.title)}"></label><label>Описание<textarea class="ui-field ui-field--soft" name="description" maxlength="10000">${esc(i.description)}</textarea></label><label>Заметка участников<textarea class="ui-field ui-field--soft" name="note" maxlength="5000">${esc(i.note)}</textarea></label><div class="form-columns"><label>Состояние<select class="ui-field ui-field--soft" name="state">${selectOptions(statesForKind(i.kind),i.state)}</select></label><label>Ответственный<select class="ui-field ui-field--soft" name="assignee_id"><option value="">Не назначен</option>${plan.users.map(u=>`<option value="${esc(u.id)}" ${i.assignee_id===u.id?'selected':''}>${esc(u.name)}</option>`).join('')}</select></label></div>${dates.html}${travel.html}<label class="inline-check"><input name="fixed_external" type="checkbox" ${i.fixed_external?'checked':''}> Фиксированная внешняя дата / время</label><label>Порядок внутри дня<input class="ui-field ui-field--soft" name="sort_order" type="number" min="-1000000" max="1000000" value="${i.sort_order}"></label><label><span data-source-label>Источники — по одному URL на строку</span><textarea class="ui-field ui-field--soft" name="source_urls" placeholder="https://…">${esc(i.source_urls.join('\n'))}</textarea></label><section id="planning-options-editor"><h3>Варианты решения</h3><div id="planning-option-rows"></div><button class="ui-button ui-button--quiet ui-button--compact" type="button" id="planning-option-add">＋ Вариант</button></section><details><summary>Связанные места</summary><div id="planning-place-rows"></div><label>Добавить место<select class="ui-field" id="planning-place-select"><option value="">Выберите место</option>${plan.places.map(p=>`<option value="${esc(p.id)}">${esc(p.name)} · ${esc(p.city)}${p.hidden?' · скрыто':''}</option>`).join('')}</select></label><button class="ui-button ui-button--quiet ui-button--compact" type="button" id="planning-place-add">＋ Связать</button></details><div data-standard-relations>${old?relationsHtml(old):''}<p class="muted">Сложные зависимости настраиваем через чат. Смена дат не пересчитывает остальные сроки.</p></div><div class="planning-form-actions"><button type="submit" class="ui-button ui-button--primary">Сохранить</button><button id="planning-form-cancel" type="button" class="ui-button ui-button--quiet">Отмена</button></div></form>`,{wide:true});
 const form=$('planning-form');dates.mount(form);travel.mount(form,i.kind);
 function syncKind(){
  const next=form.elements.kind.value,active=isTravel(next),standard=form.querySelector('[data-standard-dates]');
  standard.hidden=standard.disabled=active;
  form.querySelector('[data-standard-relations]').hidden=active;
  form.elements.title.required=!active;
  form.querySelector('[data-title-label]').textContent=active?'Название (необязательно)':'Название';
  form.querySelector('[data-source-label]').textContent=(active?'Ссылки на бронь или билеты':'Источники')+' — по одному URL на строку';
  travel.sync(next);
 }
 syncKind();
 function redrawRelations(){
  $('planning-options-editor').hidden=form.elements.kind.value!=='decision';
  $('planning-option-rows').innerHTML=options.map((o,n)=>`<div class="place-link-row"><label>Вариант ${n+1}<input class="ui-field ui-field--soft" data-option-label="${n}" value="${esc(o.label)}" maxlength="160" required></label><label>Пояснение<textarea class="ui-field ui-field--soft" data-option-description="${n}" maxlength="5000">${esc(o.description)}</textarea></label><button type="button" class="ui-button ui-button--quiet ui-button--compact ui-button--danger" data-option-remove="${n}">Убрать вариант</button></div>`).join('');
  for(const input of $('planning-option-rows').querySelectorAll('input,textarea'))input.disabled=form.elements.kind.value!=='decision';
  $('planning-place-rows').innerHTML=links.map((l,n)=>`<div class="place-link-row"><strong>${esc(l.place_name)}</strong>${!l.place_id?' <span class="muted">Место удалено</span>':''}<div class="linked-options">${form.elements.kind.value==='decision'?`<select class="ui-field ui-field--soft" data-link-option="${n}" aria-label="Вариант для места"><option value="">Общая связь</option>${options.map(o=>`<option value="${esc(o.id)}" ${l.option_id===o.id?'selected':''}>${esc(o.label)}</option>`).join('')}</select><label><input type="checkbox" data-link-affects="${n}" ${l.affects_visit?'checked':''}> Определяет посещение (под вопросом)</label><select class="ui-field ui-field--soft" data-link-action="${n}" aria-label="Если вариант не выбран"><option value="keep" ${l.unselected_action==='keep'?'selected':''}>Оставить альтернативу</option><option value="hide" ${l.unselected_action==='hide'?'selected':''}>Скрыть альтернативу</option></select>`:''}<button type="button" class="ui-button ui-button--quiet ui-button--compact ui-button--danger" data-link-remove="${n}">Убрать связь</button></div></div>`).join('');
 }
 redrawRelations();
 if(old?.kind==='decision'&&old.state==='done'){
  for(const control of [form.elements.kind,form.elements.state,...$('planning-options-editor').querySelectorAll('input,textarea,button'),...$('planning-place-rows').querySelectorAll('input,select,button'),$('planning-place-select'),$('planning-place-add')])control.disabled=true;
  form.insertAdjacentHTML('afterbegin','<p class="muted">Варианты меняются через «Пересмотреть решение». Описание и заметку можно сохранить здесь.</p>');
 }
 form.addEventListener('input',e=>{dirty=true;const t=e.target;if(t.hasAttribute('data-option-label'))options[Number(t.dataset.optionLabel)].label=t.value;if(t.hasAttribute('data-option-description'))options[Number(t.dataset.optionDescription)].description=t.value;if(t.hasAttribute('data-link-option'))links[Number(t.dataset.linkOption)].option_id=t.value||null;if(t.hasAttribute('data-link-affects'))links[Number(t.dataset.linkAffects)].affects_visit=t.checked;if(t.hasAttribute('data-link-action'))links[Number(t.dataset.linkAction)].unselected_action=t.value});
 form.elements.kind.onchange=()=>{dirty=true;form.elements.state.innerHTML=selectOptions(statesForKind(form.elements.kind.value),form.elements.state.value);syncKind();redrawRelations()};
 $('planning-option-add').onclick=()=>{options.push({id:newRequestId(),label:'',description:''});dirty=true;redrawRelations()};
 $('planning-place-add').onclick=()=>{const p=plan.places.find(p=>p.id===$('planning-place-select').value);if(!p)return;links.push({place_id:p.id,place_name:p.name,option_id:null,affects_visit:false,unselected_action:'keep'});dirty=true;redrawRelations()};
 form.addEventListener('click',e=>{const o=e.target.closest('[data-option-remove]'),l=e.target.closest('[data-link-remove]');if(o){const removed=options.splice(Number(o.dataset.optionRemove),1)[0];links=links.map(l=>l.option_id===removed.id?{...l,option_id:null,affects_visit:false}:l);dirty=true;redrawRelations()}if(l){links.splice(Number(l.dataset.linkRemove),1);dirty=true;redrawRelations()}});
 $('planning-form-cancel').onclick=()=>{if(canLeave()){dirty=false;if(old)openItem(old.id);else dialog.close()}};
 form.onsubmit=async e=>{
  e.preventDefault();if(busy)return;const values=new FormData(form),nextKind=values.get('kind')||i.kind;
  let payload;
  try{
   const active=isTravel(nextKind),travelFields=active?travel.values():null;
   const roleLinks=travelFields?.places||[];
   const related=nextKind==='decision'?links:links.filter(link=>!roleLinks.some(role=>role.place_id&&role.place_id===link.place_id)).map(l=>({...l,option_id:null,affects_visit:false}));
   const title=values.get('title');
   payload={
    kind:nextKind,...(!active||title.trim()?{title}:id?{title:null}:{}),
    description:values.get('description'),note:values.get('note'),
    state:values.get('state')||i.state,priority:values.get('priority'),assignee_id:values.get('assignee_id')||null,
    ...(active?travelFields:dates.values(form)),sort_order:Number(values.get('sort_order')),
    fixed_external:form.elements.fixed_external.checked,
    source_urls:String(values.get('source_urls')).split('\n').map(s=>s.trim()).filter(Boolean),
    options:nextKind==='decision'?options:[],places:[...related,...roleLinks],dependencies:travelFields?.dependencies||i.dependencies,
    ...(id?{version:i.version}:{})
   };
  }catch(error){$('planning-dialog-error').textContent=error.message;return}
  busy=true;form.querySelectorAll('button').forEach(b=>b.disabled=true);
  try{
   const {item}=await saveItem(id,payload);dirty=false;editingId=null;
   const visited=item.state==='done'&&i.state!=='done'?await markVisitPlaces(item):null;
   await load();busy=false;openItem(item.id);showVisitRatings(visited);
  }catch(error){$('planning-dialog-error').textContent=error.message;if(error.status===409)toast('Черновик сохранён в открытой форме. Скопируйте важный текст перед обновлением.')}finally{busy=false;form.querySelectorAll('button').forEach(b=>b.disabled=false)}
 };
}
async function saveItem(id,payload){const path='/api/planning/items'+(id?'/'+id:'');try{return await api(path,{method:id?'PUT':'POST',body:JSON.stringify(payload)})}catch(error){if(error.details?.code==='dependencies_open'&&window.confirm(error.message+'\n\n'+error.details.dependencies.map(i=>i.title).join('\n')))return api(path,{method:id?'PUT':'POST',body:JSON.stringify({...payload,ack_dependencies:true})});throw error}}
function applySavedItem(item){plan.items=plan.items.map(old=>old.id===item.id?item:old)}
async function markVisitPlaces(item){
 if(item.kind!=='visit')return null;
 const ids=new Set(item.places.map(link=>link.place_id).filter(Boolean));
 if(!ids.size||!window.confirm('Посещение отмечено. Обновить статус связанных мест на «Уже посетили»?'))return null;
 const places=[];
 try{
  const fresh=await api('/api/data');
  if(!fresh.statuses.some(status=>status.id==='visited'))
   return {places,warning:'Статус посещения недоступен. Пункт маршрута сохранён.'};
  for(const id of ids){
   const place=fresh.places.find(place=>place.id===id);
   if(!place||place.status_id==='visited')continue;
   await api('/api/places/'+encodeURIComponent(id)+'/state',{method:'PUT',
    body:JSON.stringify({version:place.version,status_id:'visited',note:place.note})});
   places.push(place);
  }
  return {places};
 }catch(error){
  if(error.status===409)await load().catch(()=>{});
  return {places,warning:error.message};
 }
}
function showVisitRatings(result){
 if(!result)return;
 const {places,warning}=result;
 if(!placeRatings.offer(places,{warning})&&warning)toast(warning,'warning');
}
async function completeItem(id,{quick=false}={}){
 if(!allowed()||busy)return;const item=plan.items.find(item=>item.id===id);if(!item||item.kind==='decision'||item.state==='cancelled')return;
 busy=true;pendingId=id;++loadSequence;render();
 try{
  const next=item.state==='done'?'open':'done',result=await saveItem(id,{version:item.version,state:next});applySavedItem(result.item);render();
  toast(next==='done'?'«'+item.title+'» — готово':'«'+item.title+'» возвращено в план',next==='done'?'success':'neutral');
  const visited=next==='done'?await markVisitPlaces(result.item):null;
  busy=false;if(!quick)openItem(id);
  showVisitRatings(visited);
 }catch(error){toast(error.message);if(error.status===409)await load().catch(()=>{})}
 finally{busy=false;pendingId=null;render()}
}
async function persistMove(item,patch,{close=false}={}){
 busy=true;pendingId=item.id;++loadSequence;render();const previousFocus=focusDay;
 try{
  const result=await saveItem(item.id,{...patch,version:item.version,timezone_revision:zone.revision});
  lastMove={id:item.id,title:item.title,before:dateSnapshot(item),version:result.item.version,previousFocus};applySavedItem(result.item);
  const [day]=itemDates(result.item,zone);if(day)focusDay=day;
  if(close){dirty=false;dialog.close()}
  showMoveNotice('«'+item.title+'» → '+(day?dateLabel(day):'без даты'));
 }finally{busy=false;pendingId=null;render()}
}
function editMove(id,target=null,anchor=null,reason=''){
 if(!allowed()||!canLeave())return;const item=plan.items.find(item=>item.id===id);if(!item)return;
 activeItemId=id;const dates=itemDateEditor(item,zone,esc);
 showDialog('Изменить дату',`<form id="planning-move-form" class="planning-form"><h3>${esc(item.title)}</h3><p class="muted">Сейчас: ${whenWithBadges(item,'planning-form-zone-help')}</p>${reason?`<p class="planning-warning">${esc(reason)}</p>`:''}${dates.html}<p class="muted">Заметки, связи и состояние сохранятся. Период переносится целиком.</p><div class="planning-form-actions"><button type="submit" class="ui-button ui-button--primary">Перенести</button><button type="button" class="ui-button ui-button--quiet" data-move-back>Назад</button></div></form>`);
 const form=$('planning-move-form');dates.mount(form);
 if(target){
  const draft=moveDateDraft(item,target,zone,anchor);
  form.elements.date_mode.value=draft.end?'period':'day';
  setDateValue(form.elements.date_start,draft.start);
  setDateValue(form.elements.date_end,draft.end);
  form.elements.date_start.dispatchEvent(new Event('input',{bubbles:true}));
 }
 form.addEventListener('input',()=>{dirty=true});form.querySelector('[data-move-back]').onclick=()=>{if(canLeave()){dirty=false;openItem(id)}};
 form.onsubmit=async event=>{event.preventDefault();if(busy)return;let patch;try{patch={...dates.values(form),fixed_external:form.elements.fixed_external.checked}}catch(error){dialogError.textContent=error.message;return}
  form.querySelectorAll('button').forEach(button=>button.disabled=true);
  try{await persistMove(item,patch,{close:true})}catch(error){dialogError.textContent=error.message}finally{form.querySelectorAll('button').forEach(button=>button.disabled=false)}
 };
}
function showDateWarning(id,message){
 notice.show(message,{tone:'warning',action:allowed()&&plan.items.some(item=>item.id===id)?{label:'Изменить даты',run:()=>{
  if(!allowed()||!canLeave())return;
  const item=plan.items.find(item=>item.id===id);if(!item){notice.clear();return}
  notice.clear();
  if(isTravel(item.kind)){
   activeItemId=id;editItem(id);
   const field=dialogContent.querySelector('[name="departure_date"]');
   field?.scrollIntoView({block:'center'});field?.focus({preventScroll:true});
  }else editMove(id);
 }}:undefined});
}
function blockedMove(id){
 const item=plan.items.find(item=>item.id===id);if(!item)return;
 const message=item.kind==='stay'?'Даты проживания меняются в карточке. Проверьте заселение и выезд.':
  item.kind==='transport'?'Даты транспорта меняются в карточке. Проверьте отправление и прибытие.':periodMoveMessage;
 showDateWarning(id,message);
}
async function moveItem(id,target,anchor){
 if(!allowed()||busy)return;const item=plan.items.find(item=>item.id===id);if(!item)return;
 const [start,end]=itemDates(item,zone);if(isTravel(item.kind)||(start&&start!==end)){blockedMove(id);return}
 const move=planItemMove(item,target,zone,anchor);if(move.unchanged)return;
 if(move.review){editMove(id,target,anchor,move.review);return}
 try{await persistMove(item,move.patch)}catch(error){if(error.status===409)await load().catch(()=>{});showDateWarning(id,error.message)}
}
function showMoveNotice(message,tone='neutral'){notice.show(message,{tone,action:{label:'Отменить',run:undoMove}})}
async function undoMove(){
 if(!lastMove||!allowed()||busy)return;
 const undo=lastMove;busy=true;pendingId=undo.id;++loadSequence;render();notice.setActionBusy(true);
 try{const result=await saveItem(undo.id,{...undo.before,version:undo.version,timezone_revision:zone.revision});applySavedItem(result.item);focusDay=undo.previousFocus;lastMove=null;toast('Перенос отменён.')}
 catch(error){
  if(error.status===409){lastMove=null;await load().catch(()=>{});showDateWarning(undo.id,'Запись уже изменена. Отмена не применена, чтобы сохранить новую правку.')}
  else if(lastMove===undo)showMoveNotice(error.message,'warning');
 }
 finally{busy=false;pendingId=null;notice.setActionBusy(false);render()}
}
async function deleteItem(id){
 const i=plan.items.find(i=>i.id===id);if(!allowed()||busy||!i)return;
 const dependants=plan.items.filter(item=>item.dependencies.includes(id));
 const related=isTravel(i.kind)&&dependants.length?' Будут сняты зависимости у записей: '+dependants.map(item=>item.title).join(', ')+'.':'';
 if(!window.confirm('Удалить запись «'+i.title+'»? Связанные места останутся.'+related))return;
 busy=true;try{await api('/api/planning/items/'+id,{method:'DELETE',body:JSON.stringify({version:i.version})});dirty=false;dialog.close();history.replaceState(null,'',location.pathname);await load();toast('Запись удалена.')}catch(error){toast(error.message)}finally{busy=false}}
async function previewDecision(id,optionId=null,mode='resolve',alternatives={}){
 if(!allowed()||busy)return;const sequence=++previewSequence;$('planning-confirm').disabled=true;$('planning-preview-error').textContent='';
 try{const p=await api('/api/planning/items/'+id+'/preview',{method:'POST',body:JSON.stringify({mode,option_id:optionId,alternatives})});if(sequence!==previewSequence)return;currentPreview=p;const item=plan.items.find(i=>i.id===id);
 $('planning-preview-content').innerHTML=`<p>${esc(item.title)}${mode==='resolve'?' → '+esc(item.options.find(o=>o.id===optionId)?.label||''):' · открыть повторно'}</p>${p.next_steps?.length?`<section><h3>Следующие шаги</h3>${p.next_steps.map(i=>`<p><button type="button" class="ui-button ui-button--quiet ui-button--compact" data-related-preview="${esc(i.id)}">${esc(i.title)}</button> · ${esc(stateLabel(i))}</p>`).join('')}</section>`:''}${p.warnings.map(w=>`<p class="planning-warning">${esc(w)}</p>`).join('')}${p.effects.map(e=>{const statusName=id=>data.statuses.find(s=>s.id===id)?.label||'Без статуса';const own=item.places.filter(l=>l.place_id===e.id&&l.affects_visit),losing=mode==='resolve'&&own.length&&!own.some(l=>l.option_id===optionId);return `<section class="planning-preview-place"><strong>${esc(e.name)}</strong><p>Статус: ${esc(statusName(e.before.status_id))}${e.before.status_id!==e.after.status_id?' → '+esc(statusName(e.after.status_id)):' · без изменений'}<br>Видимость: ${e.after.hidden?'скрыто':'на карте'}${e.before.hidden===e.after.hidden?' · без изменений':''}</p>${losing?`<label>Альтернатива<select class="ui-field ui-field--soft" data-alternative="${esc(e.id)}"><option value="keep" ${(alternatives[e.id]||own[0].unselected_action)==='keep'?'selected':''}>Оставить</option><option value="hide" ${(alternatives[e.id]||own[0].unselected_action)==='hide'?'selected':''}>Скрыть</option></select></label>`:''}${(p.related.find(r=>r.place_id===e.id)?.items||[]).filter(r=>r.id!==id).map(r=>`<p class="muted">${esc(kindLabels[r.kind])}: <button type="button" class="ui-button ui-button--quiet ui-button--compact" data-related-preview="${esc(r.id)}">${esc(r.title)}</button> · ${esc(stateLabel(r))}</p>`).join('')}</section>`}).join('')||'<p>Изменений мест нет.</p>'}`;
 $('planning-confirm').disabled=false;$('planning-confirm').textContent=mode==='resolve'?'Подтвердить выбор':'Открыть решение повторно';if(!previewDialog.open){previewDialog.showModal();previewBody.scrollTop=0}$('planning-preview-title').focus({preventScroll:true});
 for(const select of $('planning-preview-content').querySelectorAll('[data-alternative]'))select.onchange=()=>previewDecision(id,optionId,mode,{...currentPreview.alternatives,[select.dataset.alternative]:select.value});
 }catch(error){if(previewDialog.open)$('planning-preview-error').textContent=error.message;else toast(error.message)}
}
$('planning-confirm').onclick=async()=>{if(!currentPreview||busy)return;busy=true;$('planning-confirm').disabled=true;const p=currentPreview;try{await api('/api/planning/items/'+p.item_id+'/resolve',{method:'POST',body:JSON.stringify(p)});previewDialog.close();dirty=false;await load();busy=false;openItem(p.item_id);toast('Решение сохранено.')}catch(error){$('planning-preview-error').textContent=error.message;if(error.status===409){busy=false;await previewDecision(p.item_id,p.option_id,p.mode,p.alternatives)}}finally{busy=false;$('planning-confirm').disabled=false}};
function editTrip(){if(!allowed()||!canLeave())return;editTripTime({trip:plan.trip,plan:zone,esc,showDialog,dialog,setBusy,setDirty,error:dialogError,api,load,review:timeReview,toast})}
async function load({signal}={}){
 const sequence=++loadSequence;const [mapData,calendar]=await Promise.all([api('/api/data',{signal}),api('/api/planning?model=2',{signal})]);
 const route=calendar.model_version===3?await api('/api/planning?model=3',{signal}):null;
 if(route&&!['changesets','requirements','bookings','route_options','documents','group_shift','route_completion','deadline_reminders'].every(k=>route.capabilities[k]))throw Error('Новая модель плана требует совместимой версии API. Обновите страницу после обновления сервера.');
 if(sequence!==loadSequence||drag?.active)return;const first=!plan;data=mapData;plan=calendar;zone=calendar.timezone_plan||emptyZonePlan;
 if(first)focusDay=dayInZone(new Date(),zone);
 if(route)routeUI.update(route,allowed());else if(routeUI?.active)routeUI.reset();
 accountUI?.update();accountUI?.hideLogin();
 $('application').hidden=false;$('login').hidden=true;document.body.classList.add('app-active');render();
 void accountUI?.notifications.refresh();
}
drag=installPlanningDrag({surface:$('planning-canvas'),document,window,enabled:()=>!routeUI?.active&&Boolean(allowed())&&!busy&&!document.querySelector('dialog[open]'),onDrop:moveItem,onDragEnd:layout.resetScrollTracking,onBlocked:blockedMove,onError:error=>toast(error.message,'warning')});
$('planning-canvas').onclick=event=>{
 if(routeUI?.active)return;
 const quick=event.target.closest('[data-quick-complete]');if(quick){void completeItem(quick.dataset.quickComplete,{quick:true});return}
 const item=event.target.closest('[data-item]'),record=event.target.closest('[data-record]');if(item||record){openItem(item?.dataset.item||record.dataset.record);return}
 const day=event.target.closest('button[data-day]'),calendarDay=event.target.closest('[data-calendar-day]'),add=event.target.closest('[data-new-day]');
 if(day||calendarDay){
  focusDay=(day||calendarDay).dataset[day?'day':'calendarDay'];view='month';render();
  if(calendarDay){
   $('planning-navigation').scrollIntoView({block:'start',behavior:'instant'});
   if(event.detail===0)$('planning-canvas').querySelector('[data-day][aria-pressed=true]')?.focus({preventScroll:true});
  }
 }
 else if(add)editItem(null,add.dataset.newDay);
 else if(event.target.closest('[data-more-days]')){listLimit+=180;render()}
 else if(event.target.closest('[data-clear-filters]'))resetFilters();
};
$('planning-dialog-content').addEventListener('click',e=>{const item=e.target.closest('[data-item]'),edit=e.target.closest('[data-edit]'),complete=e.target.closest('[data-complete]'),move=e.target.closest('[data-move-date]'),remove=e.target.closest('[data-delete]'),option=e.target.closest('[data-option]'),reopen=e.target.closest('[data-reopen]');if(item)openItem(item.dataset.item);if(edit)editItem(edit.dataset.edit);if(complete)void completeItem(complete.dataset.complete);if(move)editMove(move.dataset.moveDate);if(remove)void deleteItem(remove.dataset.delete);if(option)void previewDecision(option.dataset.decision,option.dataset.option);if(reopen)void previewDecision(reopen.dataset.reopen,null,'reopen')});
$('planning-preview-content').addEventListener('click',e=>{const b=e.target.closest('[data-related-preview]');if(b&&!busy){previewDialog.close();openItem(b.dataset.relatedPreview)}});
$('planning-new').onclick=e=>{e.currentTarget.focus({preventScroll:true});editItem()};
$('planning-trip-edit').onclick=e=>{e.currentTarget.focus({preventScroll:true});editTrip()};
$('planning-views').onclick=event=>{
 const button=event.target.closest('[data-view]');if(!button||button.dataset.view===view)return;
 drag.cancel();view=button.dataset.view;render();
};
function navigate(direction){if(view!=='month')return;drag.cancel();const date=new Date(focusDay.slice(0,7)+'-01T12:00:00Z');date.setUTCMonth(date.getUTCMonth()+direction);focusDay=date.toISOString().slice(0,10);render()}
const compactPlanning=window.matchMedia('(max-width:720px)');
const canNavigatePlan=()=>Boolean(plan)&&view==='month'&&!busy&&!document.querySelector('dialog[open]')&&!$('application').hidden;
installPlanningNavigation({
 canvas:$('planning-canvas'),document,navigate,
 enabled:()=>!routeUI?.active&&canNavigatePlan()&&!drag.active,
 dayEnabled:()=>!routeUI?.active&&compactPlanning.matches&&canNavigatePlan()&&!drag.claimed,
 navigateDay(direction){
  drag.cancel();
  focusDay=addDays(focusDay,direction);
  render({keepAgenda:true});
 }
});
$('planning-prev').onclick=()=>navigate(-1);$('planning-next').onclick=()=>navigate(1);
$('planning-today').onclick=()=>{focusDay=dayInZone(new Date(),zone);render()};
$('planning-list-today').onclick=event=>{
 focusDay=dayInZone(new Date(),zone);render();layout.scrollListToToday(event.detail===0);
};
$('planning-top').onclick=event=>{
 layout.scrollListToStart();
 if(event.detail===0){
  const target=routeUI?.active?$('planning-canvas').querySelector('.route-agenda .route-date'):$('planning-views').querySelector('[data-view="list"]');
  target?.focus({preventScroll:true});
 }
};
$('planning-completed').onchange=()=>{state=$('planning-completed').checked?'':'active';$('planning-state').value=state;render()};
$('planning-kind').onchange=e=>{kind=e.target.value;render()};$('planning-state').onchange=e=>{state=e.target.value;render()};$('planning-search').oninput=e=>{search=e.target.value.toLowerCase().trim();render()};
function resetFilters(){kind='';state='active';search='';$('planning-kind').value='';$('planning-state').value='active';$('planning-search').value='';render()}
$('planning-reset').onclick=resetFilters;
$('planning-refresh').onclick=async()=>{if(!canLeave())return;try{await load();toast('План обновлён.')}catch(error){toast(error.message)}};
$('planning-export').onclick=async()=>{try{const content=await api('/api/export'),url=URL.createObjectURL(new Blob([JSON.stringify(content,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='taiwan-map-and-plan.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}catch(error){toast(error.message)}};
$('logout').onclick=async()=>{if(!canLeave())return;try{await api('/api/logout',{method:'POST'});await accountUI.notifications.signOut();showLogin()}catch(error){toast(error.message)}};
$('login-form').onsubmit=async e=>{e.preventDefault();const button=e.currentTarget.querySelector('[type=submit]');if(button.disabled)return;button.disabled=true;try{await api('/api/login',{method:'POST',body:JSON.stringify({username:$('username').value,password:$('password').value})});accountUI.resetLoginPassword();await load();openHash()}catch(error){$('login-error').textContent=error.message}finally{button.disabled=false}};
const help=createHelpUI({$,getData:()=>data,esc,planning:true,testStand:config.testStand===true});$('help-open').onclick=()=>help.open();
accountUI=createAccountUI({api,$,esc,testStand:config.testStand===true,load:async()=>{await load();openHash()},toast,showLogin,getData:()=>data,canOpen:canLeave,onNotificationsChange:()=>{reminderUI?.updateDevices();routeUI?.refreshDevices()}});
accountUI.notifications.calendar($('planning-push-invite'));
routeUI=createRoutePlanningUI({canvas:$('planning-canvas'),layout,api,getUsers:()=>plan?.users||[],getZone:()=>zone,notifications:()=>accountUI.notifications,openSettings:()=>accountUI.openNotifications(),onRefresh:()=>load(),toast,onState:state=>{busy=state.busy;dirty=state.dirty}});
function openHash(){if(routeUI?.active){routeUI.openHash();return;}const id=new URLSearchParams(location.hash.slice(1)).get('item');if(id&&plan)openItem(id)}
window.addEventListener('hashchange',openHash);window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}});
document.addEventListener('visibilitychange',async()=>{if(document.hidden||!plan||dirty||busy||routeUI?.blocked||drag.active||dialog.open||previewDialog.open)return;try{await load()}catch(error){toast(error.message)}});
setInterval(()=>{
 if(!plan||document.hidden||busy||dirty||drag.active||dialog.open)return;
 if(!routeUI?.active){render();return;}
 const now=new Date();
 const badge=localPoint(now.getTime(),zone).badge,label=$('planning-zone-label');
 if(label.textContent!==badge)label.textContent=badge;
 routeUI.refreshDay(dayInZone(now,zone));
},60000);
const loadingScreen=createLoadingScreenUI({$,message:'Загружаем план поездки…'});
startup=createAuthStartup({initialize:signal=>accountUI.init(signal),load:async signal=>{await load({signal});openHash()},onLoading:()=>loadingScreen.show(),onLogin:showLogin,onError:message=>loadingScreen.error(message)});
$('auth-retry').onclick=()=>startup.run();void startup.run();
