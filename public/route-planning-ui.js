import {preparationOptions,activationLabels,syncPreparationLink} from './route-preparation-options.js';
import {deadlineChange} from './route-deadline-preview.js';
import {dateLabel} from './planning-model.js';
import {activePlacement} from './planning-readiness.js';
import {newRequestId,fileHash} from './browser-crypto.js';
import {installRouteVisitSwipe} from './route-visit-swipe.js';
import {installRouteMoreMenu} from './route-more-menu.js';
import {isTextEdit,compareItemText,routeChangeFields,routeChangeValue,changeSummary,newOptionPreview,routeCompositionSummary,acknowledgementGroups,bookingImpactText} from './route-change-summary.js';
import {groupPreview} from './route-group-shift.js';
import {mountPdfPreview} from './route-pdf-preview.js';
import {routeIcon as icon,entityHeading,iconBadge,disclosure,pill,visitResults,visitResultActions} from './route-ui.js';
import {attachmentPreview} from './route-attachments.js';
import {createPreparationEditors} from './route-preparation-editors.js';
import {preparationPreview,preparationImpact,preparationStates} from './route-preparation-view.js';
import {escapeHtml as esc} from './client-runtime.js';
import {createDiscardDialog,installDialogBackdrop} from './dialogs.js';
import {installRouteCalendarNavigation,installRouteOptionNavigation} from './planning-navigation.js';
import {installSheetSwipe} from './sheet-swipe.js';
import {fitSheetTitle} from './sheet-title.js';
import {installSidebarWidthResize} from './sidebar-resize.js';
import {installRouteCalendarResize,installRouteCalendarTooltip} from './route-planning-calendar.js';
import {calendar as routeCalendar,routeDayLabel,routeHtml,preparationCount,preparationHtml,deadlineTaskList,excludedList,btn,section,issuesHtml} from './route-planning-view.js';
import {byId,activeRows,viewedModel,commandVersionTarget,excludedRoutePlacements,routeDateSource} from './route-planning-model.js';
import {detail,registry} from './route-planning-details.js';
import {createRouteChoiceEditor} from './route-choice-editor.js';
import {taskConditions} from './planning-preparation-graph.js';
import {createRouteEditors} from './route-planning-editors.js';
import {fieldNames,valueNames,bookingChangeText} from './planning-change-fields.js';
import {returnableTicket} from './route-purchase.js';
import {routeOptions,routeOptionName,presentChanges,serviceStateLabels,sourceLabels,labelFor,previewBackground,collectionLabels} from './planning-presentation.js';
import {reminderCard} from './planning-reminders-ui.js';
import {createTimeReview} from './planning-time-ui.js';
import {derivePlanning} from './planning-projection.js';
import {setupSplitForm} from './route-service-split.js';
import {form,values,populateRouteZones} from './route-planning-forms.js';
import {createRoutePlanningDrag} from './route-planning-drag.js';
import {routeMoveInterval} from './route-drop-plan.js';
import {moveRouteCommands} from './route-choice-actions.js';
import {exportRoute} from './route-print.js';
import {ticketTimeReviewFields,ticketTimeCommands,initTicketTimeReview} from './route-ticket-timing.js';
import {compactWhen} from './route-time.js';
import {networkFailure} from './api-client.js';

// A lost response is not a failed write. Check the original draft, never resend it.
export async function submitRouteChange(api,draft,acknowledgements){
 const path='/api/planning/changesets/'+draft.id;
 const body={version:draft.version,fingerprint:draft.preview.fingerprint,idempotency_key:draft.idempotency_key,acknowledgements};
 try{
  const result=await api(path+'/apply',{method:'POST',body:JSON.stringify(body)});
  if(result?.operation_id)return result;
 }catch(error){
  if(error.status&&error.status<500)throw error;
 }
 try{
  const status=await api(path);
  if(status.result?.operation_id)return status.result;
 }catch(error){
  if(error.status===401||error.status===403)throw error;
 }
 return null;
}

// An installed app can save the already loaded file without navigating to a blob URL.
function enableAttachmentSave(link,blob,name,signal){
 if(!(navigator.standalone||matchMedia('(display-mode: standalone)').matches)||!navigator.share)return;
 let files;
 try{
  files=[new File([blob],name,{type:blob.type})];
  if(!navigator.canShare?.({files}))return;
 }catch{return;}
 const save=document.createElement('button');
 save.type='button';
 save.className=link.className;
 save.innerHTML=icon('download')+'<span>Сохранить</span>';
 save.onclick=async()=>{
  if(save.disabled)return;
  save.disabled=true;
  try{await navigator.share({files});}
  catch(error){
   if(signal.aborted||error.name==='AbortError')return;
   save.replaceWith(link);
   link.focus({preventScroll:true});
   const info=document.createElement('p');
   info.setAttribute('role','status');
   info.textContent='Системное меню недоступно. Файл можно скачать.';
   link.parentElement.after(info);
  }finally{save.disabled=false;}
 };
 link.replaceWith(save);
}

// One snapshot and one command path for every structural writer in this screen.
export function createRoutePlanningUI({canvas,layout,api,getUsers,getZone,notifications,openSettings,onRefresh,toast,onState}){
 let model=null,allowed=false,display={},choices={},busy=false,dirty=false,current=null,stack=[],draft=null,epoch=0,reminder=null,refreshTimer=null;
 const fileNames=new Map(),compact=window.matchMedia('(max-width:1000px)');
 const widthOwner=canvas.closest('.planner')||canvas;
 const closeMoreMenu=installRouteMoreMenu(canvas);
 let divider,saveNotice;
 let stopSidebarResize;
 let stopCalendar;
 let calendarRowAdjustment=0;
 let visibleDayFrame=0,pickedTop;
 let preparationDay;
 function mobilePreparation(){
  return preparationHtml(model,{modal:true,mode:display.prepMode,day:preparationDay,search:display.search,state:display.prepState,allowed});
 }
 const makeDialog=(id,title)=>{const d=document.createElement('dialog');d.id=id;d.className='ui-panel ui-overlay ui-sheet route-sheet';d.setAttribute('aria-labelledby',id+'-title');d.innerHTML=`<header class="ui-overlay-heading"><div class="route-dialog-toolbar"><button type="button" class="ui-button ui-button--quiet route-button" data-route-back>${icon('back')}<span>Назад</span></button><button type="button" class="ui-button ui-button--quiet route-button" data-route-close aria-label="Закрыть">${icon('close')}</button></div><div class="route-dialog-identity">${entityHeading(title,{icon:icon('clipboard-check'),label:'Маршрут и подготовка'},{id:id+'-title'})}</div></header><div class="ui-overlay-body"><div data-route-content></div><p class="ui-error" data-route-error role="alert"></p></div>`;document.body.append(d);return d;};
 const dialog=makeDialog('route-planning-dialog','Маршрут и подготовка'),preview=makeDialog('route-planning-preview','Предпросмотр изменений'),content=dialog.querySelector('[data-route-content]'),error=dialog.querySelector('[data-route-error]'),body=dialog.querySelector('.ui-overlay-body'),previewContent=preview.querySelector('[data-route-content]'),previewError=preview.querySelector('[data-route-error]');
 const headingState=new WeakMap();
 const setHeading=(d,title,appearance={icon:icon('clipboard-check'),label:'Маршрут и подготовка',tone:'neutral'})=>{
  d.querySelector('h2').textContent=title;d.querySelector('.route-kicker').textContent=appearance.label||'';
  d.querySelector('.route-dialog-identity .route-type-icon').outerHTML=iconBadge(appearance);headingState.set(d,appearance);
 };
 const setBusy=v=>{busy=v;content.inert=v;onState?.({busy,dirty:dirty||stack.some(s=>s.dirty)});},setDirty=v=>{dirty=v;onState?.({busy,dirty:dirty||stack.some(s=>s.dirty)});};
 let discardAction=null;
 const discard=createDiscardDialog('route-discard');
 discard.querySelector('[data-discard]').onclick=()=>{
  const next=discardAction;discard.close();
  if(current?.type==='completion')preparationEditors.discard(current.id);
  if(next==='close')for(const f of stack)if(f.current?.type==='completion')preparationEditors.discard(f.current.id);
  setDirty(false);
  if(next==='back')back();else dialog.close();
 };
 const canClose=(navigation='close')=>{
  if(busy)return false;
  if(!(dirty||(navigation==='close'&&stack.some(s=>s.dirty))))return true;
  discardAction=navigation;
  if(!discard.open){
   // A tap on an unfocusable part of the sheet leaves WebKit on the dialog itself.
   if(document.activeElement===dialog)dialog.querySelector('h2').focus({preventScroll:true});
   discard.showModal();
  }
  return false;
 };
 const inspector=makeDialog('route-planning-inspector','Связанная запись'),inspectorContent=inspector.querySelector('[data-route-content]');
 inspector.querySelector('[data-route-back]').innerHTML=icon('back')+'<span>К предпросмотру</span>';
 const filePreview=makeDialog('route-planning-file','Просмотр вложения');
 const fileContent=filePreview.querySelector('[data-route-content]');
 let fileUrl='',fileAbort;
 filePreview.classList.add('route-file-preview');
 filePreview.querySelector('[data-route-back]').hidden=true;
 function releaseFile(){
  fileAbort?.abort();fileAbort=undefined;fileContent.replaceChildren();
  if(fileUrl){const previous=fileUrl;fileUrl='';setTimeout(()=>URL.revokeObjectURL(previous),1000);}
 }
 // The close event can arrive after a new preview has already opened.
 filePreview.addEventListener('close',()=>{if(!filePreview.open)releaseFile();});

 async function viewFile(id,trigger){
  releaseFile();
  fileAbort=new AbortController();
  const {signal}=fileAbort,captured=epoch;
  const active=()=>!signal.aborted&&captured===epoch&&filePreview.open;
  const row=byId(model.sources,'documents',id);
  setHeading(filePreview,row?.title||'Вложение',{icon:icon('file'),label:'Просмотр вложения',tone:'accent'});
  fileContent.innerHTML='<p role="status">Загружаем вложение…</p>';
  if(!filePreview.open){
   // WebKit can leave the underlying dialog itself focused after a tap.
   // Native dialog close then restores that focus instead of the attachment.
   trigger?.focus({preventScroll:true});
   filePreview.showModal();
  }
  filePreview.querySelector('.ui-overlay-body').scrollTop=0;
  fitSheetTitle(filePreview);
  filePreview.querySelector('h2').focus({preventScroll:true});
  try{
   const path='/api/documents/'+id;
   const metadata=await api(path,{signal});
   if(!active())return;
   const doc=metadata.documents[0],mime=doc.asset?.detected_mime;
   if(!['application/pdf','image/png','image/jpeg'].includes(mime)){
    fileContent.innerHTML='<p class="ui-error" role="alert">Этот формат нельзя просмотреть в приложении.</p>';
    return;
   }
   const blob=await api(path+'/content',{responseType:'blob',signal});
   if(!active())return;
   const data=blob.slice(0,blob.size,mime);
   fileUrl=URL.createObjectURL(data);
   const name=doc.asset.original_name||doc.title;
   const media=mime==='application/pdf'
    ?'<div data-pdf-preview><p role="status">Готовим страницы PDF…</p></div>'
    :`<img src="${esc(fileUrl)}" alt="${esc(doc.title)}">`;
   fileContent.innerHTML=`<div class="route-actions"><a class="ui-button ui-button--quiet route-button" download="${esc(name)}" href="${esc(fileUrl)}">${icon('download')}<span>Скачать</span></a><a class="ui-button ui-button--quiet route-button" target="_blank" rel="noopener noreferrer" href="${esc(fileUrl)}">${icon('external')}<span>Открыть отдельно</span></a></div>${media}`;
   enableAttachmentSave(fileContent.querySelector('a[download]'),data,name,signal);
   if(mime==='application/pdf'){
    const mount=fileContent.querySelector('[data-pdf-preview]');
    await mountPdfPreview(mount,blob,signal).catch(()=>{mount.textContent='PDF можно открыть отдельно или скачать.';});
   }
  }catch(error){
   if(!active())return;
   const retry=!error.status||error.status>=500||[408,429].includes(error.status);
   const message=retry?(networkFailure(error.message)?'Не удалось загрузить файл. Проверьте соединение.':'Не удалось загрузить файл. Попробуйте ещё раз.')
    :error.status===410?'Файл отсутствует или повреждён.':'Вложение недоступно.';
   fileContent.innerHTML=`<p class="ui-error" role="alert">${esc(message)}</p>`;
   if(retry){
    const button=document.createElement('button');
    button.type='button';button.className='ui-button ui-button--primary route-button';button.textContent='Повторить';
    button.onclick=()=>{if(active())viewFile(id);};
    fileContent.append(button);
   }
  }
 }
 function inspect(type,id){
  const sources=structuredClone(model.sources);
  for(const c of draft?.preview?.changes||[]){const rows=sources[c.collection],index=rows.findIndex(r=>r.id===c.id);if(index<0)rows.push(c.after);else rows[index]=c.after;}
  if(type==='constraint'){const c=byId(sources,'constraints',id);if(c){type='placement';id=c.placement_id;}}
  const card=detail({...model,sources,derived:derivePlanning(sources,model.evaluated_at)},type,id,false,{preview:true});
  setHeading(inspector,card.title,card.appearance);inspectorContent.innerHTML=card.html;if(!inspector.open)inspector.showModal();fitSheetTitle(inspector);inspector.querySelector('.ui-overlay-body').scrollTop=0;
 }
 for(const d of [dialog,preview,inspector,filePreview]){
  const allowedToClose=()=>d===dialog?canClose():d!==preview||!busy;
  const close=()=>{if(allowedToClose())d.close();};
  d.querySelector('[data-route-close]').onclick=close;
  d.querySelector('[data-route-back]').onclick=d===dialog?back:close;
  installDialogBackdrop(d,{canClose:allowedToClose});
  d.addEventListener('cancel',e=>{if(!allowedToClose())e.preventDefault();});
  const swipe=installSheetSwipe({card:d,document,enabled:()=>d.open&&!busy,close});
  d.addEventListener('close',swipe.cancel);
 }
 preview.addEventListener('close',()=>{
  if(dialog.open&&!preview.open&&[document.body,dialog].includes(document.activeElement))
   dialog.querySelector('h2').focus({preventScroll:true});
 });
 dialog.addEventListener('close',()=>{stack=[];current=null;setDirty(false);content.replaceChildren();reminder=null;if(model)history.replaceState(null,'',location.pathname+location.search);});
 const review=createTimeReview({scroller:body,content,title:dialog.querySelector('h2'),error,esc,setBusy,setDirty});
 function show(title,html,{push=true,key=null,appearance}={}){
  if(busy)return;
  reminder?.dismissNotice();
  if(push){
   saveNotice?.dismiss();
   saveNotice=null;
  }
  if(push&&dialog.open){
   const fragment=document.createDocumentFragment();
   // Detaching the list resets scrollTop and focus. Save both before moving it.
   stack.push({fragment,title:dialog.querySelector('h2').textContent,appearance:headingState.get(dialog),current,dirty,
    scroll:body.scrollTop,focus:document.activeElement,reminder,hash:location.hash,state:history.state});
   while(content.firstChild)fragment.append(content.firstChild);
  }
  current=key;reminder=null;content.innerHTML=html;error.textContent='';setHeading(dialog,title,appearance);dialog.querySelector('[data-route-back]').hidden=!stack.length;setDirty(false);if(!dialog.open)dialog.showModal();fitSheetTitle(dialog);body.scrollTop=0;dialog.querySelector('h2').focus({preventScroll:true});
 }
 function back(){
  if(!canClose('back'))return;
  reminder?.dismissNotice();
  const old=stack.pop(),previousReminder=reminder;
  if(!old){dialog.close();return;}
  content.replaceChildren(old.fragment);setHeading(dialog,old.title,old.appearance);
  current=old.current;reminder=old.reminder;
  if(reminder&&reminder.path===previousReminder?.path)void reminder.refresh();
  setDirty(old.dirty);dialog.querySelector('[data-route-back]').hidden=!stack.length;error.textContent='';
  history.replaceState(old.state,'',location.pathname+location.search+old.hash);
  fitSheetTitle(dialog);
  body.scrollTop=old.scroll;
  (content.contains(old.focus)?old.focus:dialog.querySelector('h2')).focus({preventScroll:true});
 }
 function showForm(title,html,submit,options={}){
  if(!allowed)return;if(!options.appearance&&dialog.open)options={...options,appearance:headingState.get(dialog)};show(title,html,options);if(options.key?.type==='completion')history.replaceState(null,'','#item='+encodeURIComponent(options.key.id));const f=content.querySelector('form');
  const button=f.querySelector('[type=submit]'),changed=()=>!options.hasChanges||options.hasChanges(f);
  const canSubmit=()=>options.canSubmit?options.canSubmit(f):changed();
  let initialFields;
  const markEdit=()=>{
   if(options.hasChanges||options.canSubmit)button.disabled=!canSubmit();
   setDirty(initialFields?initialFields.some(([field,value])=>field.value!==value):changed());
  };
  f.onsubmit=async e=>{
   e.preventDefault();
   if(busy||!canSubmit())return;
   button.disabled=true;
   f.querySelector('[data-route-form-error]').textContent='';
   try{await submit(f);}
   catch(e){
    const alert=f.querySelector('[data-route-form-error]');
    alert.textContent=networkFailure(e.message)?'Не удалось связаться с сервером. Введённые данные остались в форме.':e.message;
    alert.scrollIntoView({block:'nearest'});
   }
   finally{button.disabled=!canSubmit();}
  };
  const showFields=(names,visible,disableHidden=false)=>{for(const name of names){
   const field=f.elements[name]?.closest?.('[data-route-date-field], label');
   if(!field)continue;
   field.hidden=!visible;
   if(disableHidden||field.hasAttribute('data-route-date-field'))for(const control of field.querySelectorAll('input, select'))control.disabled=!visible;
  }};
  const creation=f.elements.kind&&f.elements.transport_mode;
  let previousKind,previousPrecision;
  const sync=()=>{
   if(creation){
    const kind=f.elements.kind.value,stay=kind==='stay',travel=kind==='transport',task=kind==='task';
    if(kind!==previousKind){
     if(stay){previousPrecision=f.elements.precision.value;f.elements.precision.value='day';}
     if(previousKind==='stay')f.elements.precision.value=previousPrecision;
     previousKind=kind;
    }
    showFields(['place_id'],kind==='visit'||stay,true);
    showFields(['transport_mode','departure_id','arrival_id','service_number','departure_details','arrival_details','stops'],travel,true);
    for(const role of ['departure','arrival'])showFields([role+'_label'],travel&&!f.elements[role+'_id'].value,true);
    showFields(['assignee_id','priority','local_date','deadline_time','timezone'],task,true);
   }
   const v=values(f),hasSlot=Boolean(f.elements.precision),route=v.kind!=='task',duration=v.operation==='duration';
   const group=['forward','backward'].includes(v.operation);
   if(f.elements.relation&&f.elements.required_option_id){
    f.querySelector('[data-route-form-error]').textContent='';
    syncPreparationLink(f,model.sources,showFields);
   }
   if(f.elements.constraint_kind){
    const interval=['fixed_interval','window'].includes(v.constraint_kind),range=v.constraint_kind==='date_range';
    const start=interval||v.constraint_kind==='fixed_start';
    showFields(['date_start','date_end'],range,true);
    showFields(['starts_at'],start,true);
    showFields(['start_timezone'],start||range,true);
    showFields(['ends_at','end_timezone'],interval,true);
    showFields(['minutes'],!range&&!start,true);
    f.querySelector('[data-route-form-error]').textContent='';
   }
   if(f.elements.operation){
    f.querySelector('[data-route-form-error]').textContent='';
    f.querySelector('[data-slot-intro]').hidden=group;
    f.querySelector('[data-group-help]').hidden=!group;
    f.querySelector('[data-group-direction]').textContent=v.operation==='forward'
      ?'Если времени не хватит, следующие свободные пункты начнутся позже.'
      :'Если времени не хватит, предыдущие свободные пункты начнутся раньше. Длительность сохранится.';
   }
   if(f.querySelector('[data-slot-stay-help]'))f.querySelector('[data-slot-stay-help]').hidden=v.kind!=='stay';
   if(hasSlot&&f.querySelector('[data-slot-time-help]')){
    const clock=['exact','approximate'].includes(v.precision);
    const labels=group?['','','Дата начала','']:v.kind==='transport'?['Дата отправления','Дата прибытия','Отправление, местное время','Прибытие, местное время']:
     v.kind==='stay'?['Заселение','Выезд','Заселение, местное время','Выезд, местное время']:
     ['Дата начала','Дата окончания','Начало, местное время','Окончание, местное время'];
    ['starts_at','ends_at'].forEach((name,i)=>{
     const index=i+(clock||group?2:0);
     const label=f.elements[name]?.labels?.[0];
     if(label&&label.textContent!==labels[index])label.textContent=labels[index];
    });
   }
   if(f.querySelector('[data-slot-time-help]'))f.querySelector('[data-slot-time-help]').hidden=group||duration||!['exact','approximate'].includes(v.precision);
   if(hasSlot){
    const single=route&&!duration&&!group,clock=single&&['exact','approximate'].includes(v.precision);
    showFields(['precision'],single&&!(creation&&v.kind==='stay'));
    const dated=single&&v.precision!=='unscheduled';
    showFields(['starts_at'],dated||group);
    showFields(['ends_at'],dated);
    showFields(['starts_at_time'],clock||group,true);
    showFields(['ends_at_time'],clock,true);
    const help=f.querySelector('[data-slot-time-help]');
    if(help)help.textContent=v.precision==='approximate'?'Если известно только число, оставьте время пустым.':'Время вводится в указанном часовом поясе.';
    showFields(['start_timezone','end_timezone'],single&&v.precision!=='unscheduled'&&!(creation&&v.kind==='stay'));
    showFields(['part_of_day'],single&&v.precision==='part_of_day',true);
   }
   if(f.elements.ticket_count&&f.elements.kind){
    const ticket=['admission','transport'].includes(v.kind);
    showFields(['ticket_count'],ticket,true);
    showFields(['required_units','unit_type'],!ticket,true);
   }
   if(f.elements.operation)showFields(['duration'],duration||v.operation==='forward',true);
   if(f.elements.anchor_placement_id){
    const relative=v.mode==='relative';
    showFields(['anchor_placement_id','anchor','offset_unit','offset_value'],relative,true);
    showFields(['local_date','deadline_time'],!relative,true);
    const help=f.querySelector('[data-deadline-help]');if(help)help.hidden=!relative;
   }
   if(f.querySelector('[data-service-split]')){
    showFields(['split_date'],v.mode==='nights',true);
    showFields(['first_units'],v.mode==='capacity',true);
    showFields(['connection_arrival','connection_departure','connection_timezone','connection_place'],v.mode==='segments',true);
   }
   if(f.elements.validity){
    const select=f.elements.validity;
    for(const option of select.options){
     const valid=v.kind==='stay'?['unknown','date_range'].includes(option.value):
      v.kind!=='transport'||['unknown','exact_start','exact_interval'].includes(option.value);
     option.disabled=option.hidden=!valid;
    }
    if(select.selectedOptions[0]?.disabled)select.value='unknown';
    const mode=select.value;
    showFields(['starts_at'],['exact_start','exact_interval','open_window'].includes(mode));
    showFields(['ends_at'],['exact_interval','open_window'].includes(mode)||(v.kind==='transport'&&mode==='exact_start'));
    showFields(['date_start','date_end'],mode==='date_range');
    showFields(['hold_expires'],v.state==='held');
   }
   populateRouteZones(f);
  };
  f.addEventListener('change',sync);
  f.addEventListener('input',markEdit);
  f.addEventListener('change',markEdit);
  sync();
  setupSplitForm(f);
  // FormData would miss text and times temporarily hidden by a change of type or precision.
  if(creation)initialFields=Array.from(f.elements).filter(field=>field.name).map(field=>[field,field.value]);
  if(options.hasChanges||options.canSubmit)markEdit();
  return f;
 }
 function open(type,id,{push=true,routeContext}={}){
  if(!model||busy)return;
  if(push&&current?.type===type&&current?.id===id)return;
  if(type==='task')type='item';if(type==='place'){location.href='./#place='+encodeURIComponent(id);return;}
  if(!push&&current?.type===type&&current.id===id)routeContext??=current.routeContext;
  const isPlacement=['placement','placement-preparation'].includes(type);
  const placement=isPlacement&&byId(model.sources,'placements',id);
  const source=placement&&routeContext?.fromCommon?routeDateSource(model.sources,placement,routeContext):null;
  if(source)id=source.placement.id;
  const visible=isPlacement&&!source?.sourceWorking?viewedModel(model,choices):model,card=detail(visible,type,id,allowed);
  show(card.title,card.html,{push,key:{type,id,routeContext},appearance:card.appearance});
  history.replaceState(routeContext?{routeRow:{type,id,...routeContext}}:null,'','#'+type+'='+encodeURIComponent(id));
  if(card.reminder)reminder=reminderCard({mount:content.querySelector('[data-route-reminder]'),item:card.reminder,plan:getZone(),notifications:notifications(),api,esc,review,setDirty,setBusy,toast,openSettings});
 }
 function syncOptionTabFade(strip){
  strip.toggleAttribute('data-scroll-before',strip.scrollLeft>1);
  strip.toggleAttribute('data-scroll-after',strip.scrollLeft+strip.clientWidth<strip.scrollWidth-1);
 }
 // The strip also changes width when the sidebar is dragged or the action label changes.
 const optionStrips=new ResizeObserver(entries=>{
  for(const {target:strip} of entries){
   const tab=strip.querySelector('[aria-selected=true]');
   if(tab&&strip.clientWidth&&strip.scrollWidth>strip.clientWidth){
    const bounds=strip.getBoundingClientRect(),selected=tab.getBoundingClientRect();
    if(selected.left<bounds.left)strip.scrollLeft+=selected.left-bounds.left;
    else if(selected.right>bounds.right)strip.scrollLeft+=selected.right-bounds.right;
   }
   syncOptionTabFade(strip);
  }
 });
 function setVisibleDay(day){
  display.visibleDay=day;
  highlightDay(day);
  const button=canvas.querySelector('[data-route-action=calendar]');
  if(!button)return;
  const label=routeDayLabel(day);
  button.querySelector('span').textContent=label;
  button.setAttribute('aria-label','Календарь, день в ленте '+label);
  if(compact.matches&&display.prepMode!=='trip'){
   const caption=canvas.querySelector('.route-mobile-tools [data-route-action=preparation]>span');
   const count=preparationCount(model,{mode:display.prepMode,day,search:display.search,state:display.prepState});
   caption.textContent='Подготовка · '+count;
  }
 }
 function syncMobileTools(){
  if(!model||!compact.matches||display.calendarOpen)return;
  const sidebar=canvas.querySelector('.route-sidebar'),controls=canvas.querySelector('.route-agenda-controls');
  if(!sidebar||!controls)return;
  const sidebarBottom=sidebar.getBoundingClientRect().bottom;
  sidebar.toggleAttribute('data-search-scrolled',controls.getBoundingClientRect().bottom<=sidebarBottom+1);
  // At the end of the trip the picked day cannot always reach the top.
  // Ignore the jump itself and scrolling inside the calendar or a sheet.
  if(pickedTop!==undefined){
   if(dialog.open||preview.open||Math.abs(window.scrollY-pickedTop)<1)return;
   pickedTop=undefined;
  }
  const cutoff=sidebarBottom+16;
  let day;
  for(const heading of canvas.querySelectorAll('.route-agenda .route-date')){
   const date=heading.parentElement.dataset.routeBranchDate||heading.parentElement.dataset.routeDate;
   if(!date||date==='9999')continue;
   day??=date;
   if(heading.getBoundingClientRect().top>cutoff)break;
   day=date;
  }
  if(day&&display.visibleDay!==day)setVisibleDay(day);
 }
 function queueVisibleDay(){
  if(visibleDayFrame||!model||!compact.matches||display.calendarOpen)return;
  visibleDayFrame=window.requestAnimationFrame(()=>{visibleDayFrame=0;syncMobileTools();});
 }
 window.addEventListener('scroll',queueVisibleDay,{passive:true});
 window.addEventListener('resize',()=>{
  for(const sheet of [dialog,inspector,filePreview])if(sheet.open)fitSheetTitle(sheet);
  if(pickedTop!==undefined)pickedTop=window.scrollY;
  queueVisibleDay();
 });
 function syncScrollerFocus(scroller){
  if(!scroller)return;
  if(compact.matches)scroller.removeAttribute('tabindex');
  else scroller.tabIndex=0;
 }
 compact.addEventListener('change',()=>{
  pickedTop=undefined;
  syncScrollerFocus(canvas.querySelector('[data-planning-scroller]'));
  if(compact.matches)queueVisibleDay();
  else if(display.focusDay)setVisibleDay(display.focusDay);
 });
 function refreshDay(today){
  if(today===display.today||dialog.open||preview.open||manualMove.moving)return;
  if(canvas.querySelector('.route-more[open],[data-visit-swiping],[data-visit-open]'))return;
  render({today});
 }
 // Keep the live input attached while typing. Recreating it loses native
 // selection, undo, composition and horizontal scrolling on narrow screens.
 function refreshSearchResults(html){
  const next=document.createElement('template');
  next.innerHTML=html;
  for(const selector of ['.route-sidebar','.route-agenda','#route-filter-panel']){
   canvas.querySelector(selector).replaceWith(next.content.querySelector(selector));
  }
  const clear=canvas.querySelector('.route-search-clear'),replacement=next.content.querySelector('.route-search-clear');
  if(!replacement)clear?.remove();
  else if(!clear)canvas.querySelector('#route-search').after(replacement);
 }
 function render(options={},{typing=false}={}){
  if(!model)return;
  const scroller=canvas.querySelector('[data-planning-scroller]'),preparation=canvas.querySelector('.route-prep-scroll');
  // On mobile WebKit can scroll back to the focused date during a redraw.
  const pageTop=scroller&&compact.matches?window.scrollY:undefined;
  const top=scroller?.scrollTop||0,sideTop=preparation?.scrollTop||0,active=document.activeElement;
  const focus=canvas.contains(active)?active.dataset:null;
  const selection=focus?.routeFilter==='search'?[active.selectionStart,active.selectionEnd]:null;
  const today=options.today||display.today||new Date().toISOString().slice(0,10);
  const start=model.trip.start_date,end=model.trip.end_date;
  const focusDay=options.focusDay||display.focusDay||(start&&(today<start||end&&today>end)?start:today);
  display={kind:'',state:'',prepMode:'trip',prepState:'active',search:'',calendarOpen:false,filtersOpen:false,...display,...options,today,focusDay,
   visibleDay:options.focusDay||display.visibleDay||focusDay};
  display.calendarMonth=options.calendarMonth||(options.focusDay?focusDay.slice(0,7):display.calendarMonth)||focusDay.slice(0,7);
  stopSidebarResize?.();
  stopCalendar?.();
  divider?.remove();
  closeMoreMenu();
  visitSwipe.close();
  manualMove.beforeRender();
  const stripOffsets=new Map([...canvas.querySelectorAll('.route-option-tabs')].map(strip=>[strip.getAttribute('aria-labelledby'),strip.scrollLeft]));
  optionStrips.disconnect();
  const html=routeHtml(model,{...display,choices,allowed});
  if(typing){
   refreshSearchResults(html);
   // WebKit can leave the end of the query behind the clear button.
   if(selection&&selection[0]===active.value.length)active.scrollLeft=active.scrollWidth;
  }else canvas.innerHTML=html;
  canvas.classList.add('route-canvas');
  divider=canvas.querySelector('#route-sidebar-divider');
  const panel=divider.parentElement;
  if(widthOwner!==canvas)widthOwner.append(divider);
  stopSidebarResize=installSidebarWidthResize({panel,divider,widthOwner});
  const heightDivider=panel.querySelector('#route-calendar-divider');
  bindCalendar(panel);
  manualMove.sync();
  const newScroller=canvas.querySelector('[data-planning-scroller]');
  syncScrollerFocus(newScroller);
  newScroller.scrollTop=top;
  canvas.querySelector('.route-prep-scroll').scrollTop=sideTop;
  for(const strip of canvas.querySelectorAll('.route-option-tabs')){
   const offset=stripOffsets.get(strip.getAttribute('aria-labelledby'));
   if(offset)strip.scrollLeft=offset;
   optionStrips.observe(strip);
  }
  let control;
  if(focus?.routeFilter)control=canvas.querySelector(`[data-route-filter="${CSS.escape(focus.routeFilter)}"]`);
  else if(focus?.routePrepFilter)control=canvas.querySelector(`[data-route-prep-filter="${focus.routePrepFilter}"]`);
  else if(focus?.routeAction)control=[...canvas.querySelectorAll('[data-route-action]')].find(button=>
   button.dataset.routeAction===focus.routeAction&&button.dataset.id===focus.id);
  else if(active?.matches('.route-date')){
   const date=active.closest('[data-route-date]').dataset.routeDate;
   control=canvas.querySelector(`[data-route-date="${CSS.escape(date)}"] .route-date`);
  }
  if(!control&&(active?.matches('.route-month-heading h2')||options.calendarMonth&&focus?.routeAction==='day'))control=canvas.querySelector('.route-month-heading h2');
  if(active?.id===divider.id)control=divider;
  if(active?.id===heightDivider.id)control=heightDivider;
  if(control&&control!==active){
   control.focus({preventScroll:true});
   if(selection)control.setSelectionRange(...selection);
  }
  layout?.refresh({pageTop});
  if(pickedTop!==undefined)pickedTop=window.scrollY;
  queueVisibleDay();
 }
 function bindCalendar(panel){
  const calendar=panel.querySelector('#route-calendar'),divider=panel.querySelector('#route-calendar-divider');
  const stopResize=installRouteCalendarResize({panel,calendar,divider,compact,rowAdjustment:calendarRowAdjustment,
   onResize:value=>{calendarRowAdjustment=value;},onClose:()=>setMobileCalendar(false)});
  const stopTooltip=installRouteCalendarTooltip(calendar);
  stopCalendar=()=>{stopResize();stopTooltip();};
 }
 function redrawMoveCalendar(){
  const node=canvas.querySelector('#route-calendar');
  if(!node)return;
  const panel=node.closest('.route-sidebar');
  stopCalendar?.();
  node.outerHTML=routeCalendar(model,display);
  bindCalendar(panel);
 }
 function highlightDay(day){
  for(const section of canvas.querySelectorAll('.route-agenda :is([data-route-date],[data-route-branch-date])')){
   if((section.dataset.routeDate||section.dataset.routeBranchDate)===day)section.dataset.selected='true';
   else section.removeAttribute('data-selected');
  }
 }
 function selectDay(day){
  display.focusDay=day;
  display.calendarMonth=day.slice(0,7);
  setVisibleDay(day);
 }
 function setMobileCalendar(open){
  if(display.calendarOpen===open)return;
  const panel=canvas.querySelector('.route-sidebar');
  if(!panel)return;
  if(open){
   syncMobileTools();
   selectDay(display.visibleDay);
  }
  display.calendarOpen=open;
  panel.dataset.calendarOpen=String(open);
  const trigger=panel.querySelector('[data-route-action=calendar]');
  trigger.setAttribute('aria-expanded',String(open));
  if(open)redrawMoveCalendar();
  else{
   stopCalendar?.();
   stopCalendar=undefined;
   if(panel.querySelector('.route-calendar-frame').contains(document.activeElement))trigger.focus({preventScroll:true});
   queueVisibleDay();
  }
 }
 function moveCalendarDay(day){
  if(display.focusDay===day&&!compact.matches)return;
  selectDay(day);
  const date=CSS.escape(day),agenda=canvas.querySelector('.route-agenda');
  if(!agenda.querySelector(`[data-route-date="${date}"],[data-route-branch-date="${date}"]`)){
   const template=document.createElement('template');
   template.innerHTML=routeHtml(model,{...display,choices,allowed});
   const entry=template.content.querySelector(`[data-route-date="${date}"]`);
   if(entry)agenda.insertBefore(entry,[...agenda.children].find(s=>s.dataset.routeDate>day)||null);
  }
  if(compact.matches)setMobileCalendar(false);
  else redrawMoveCalendar();
  manualMove.sync();
  scrollToDay();
 }
 function scrollToAgenda(target){
  if(compact.matches){
   const topbar=document.querySelector('.topbar')?.getBoundingClientRect().height||0;
   const sidebarHeight=canvas.querySelector('.route-sidebar').getBoundingClientRect().height;
   window.scrollBy({top:target.getBoundingClientRect().top-topbar-sidebarHeight-12,behavior:'instant'});
  }else{
   const area=canvas.querySelector('[data-planning-scroller]'),header=area.querySelector('.route-agenda-controls');
   area.scrollTop+=target.getBoundingClientRect().top-area.getBoundingClientRect().top-header.offsetHeight-12;
  }
 }
 function revealMove(placement){
  const card=placement&&canvas.querySelector(`[data-placement="${CSS.escape(placement)}"]`);
  if(!card)return scrollToDay();
  const area=canvas.querySelector('[data-planning-scroller]');
  const header=canvas.querySelector(compact.matches?'.route-sidebar':'.route-agenda-controls');
  const top=header.getBoundingClientRect().bottom+12;
  const toastTop=document.querySelector('.ui-notice:not([hidden])')?.getBoundingClientRect().top??window.innerHeight;
  const bottom=Math.min(toastTop,compact.matches?window.innerHeight:area.getBoundingClientRect().bottom)-12;
  const box=card.getBoundingClientRect();
  const delta=box.top<top||box.height>bottom-top?box.top-top:Math.max(0,box.bottom-bottom);
  if(delta)(compact.matches?document.scrollingElement:area).scrollTop+=delta;
 }
 function scrollToDay({focus=false}={}){
  const day=display.focusDay;
  const selected=CSS.escape(day);
  const target=canvas.querySelector(`[data-route-date="${selected}"]`)||
   canvas.querySelector(`[data-route-branch-date="${selected}"]`)||
   [...canvas.querySelectorAll('.route-option-date [data-route-start]')].find(card=>
    day>=card.dataset.routeStart&&(card.dataset.kind==='stay'?day<card.dataset.routeEnd:day<=card.dataset.routeEnd));
  if(!target)return;
  scrollToAgenda(target);
  layout?.hideTopButton();
  if(focus)target.querySelector('.route-date,.route-card-open')?.focus({preventScroll:true});
 }
 const decisionCard=id=>canvas.querySelector(`[data-decision-id="${CSS.escape(id)}"]`);
 function browseOption(decision,option,trigger){
  if(!option)return;
  const previous=decisionCard(decision),top=previous?.getBoundingClientRect().top;
  const selected=card=>card?.querySelector(':scope>header .route-option-tabs [aria-selected=true]');
  if(selected(previous)?.dataset.id===decision+':'+option)return;
  const keyboard=trigger?.matches(':focus-visible');
  const direction=keyboard?trigger.dataset.optionDirection:null, fromTab=keyboard&&trigger.matches('[role=tab]');
  if(byId(model.sources,'decisions',decision)?.working_option_id===option)delete choices[decision];
  else choices[decision]=option;
  render();
  const card=decisionCard(decision);
  if(!card||top===undefined)return;
  const scroller=compact.matches?document.scrollingElement:canvas.querySelector('[data-planning-scroller]');
  scroller.scrollTop+=card.getBoundingClientRect().top-top;
  if(direction){
   const control=card.querySelector(`:scope>header [data-option-direction="${direction}"]:not(:disabled)`)||
    card.querySelector(':scope>header [data-option-direction]:not(:disabled)')||selected(card);
   control?.focus({preventScroll:true});
  }
  if(fromTab)selected(card)?.focus({preventScroll:true});
 }
 function pickDay(focusDay,{gesture=manualMove.moving}={}){
  if(!focusDay)return;
  pickedTop=undefined;
  if(gesture)return moveCalendarDay(focusDay);
  render({focusDay,calendarOpen:compact.matches?false:display.calendarOpen});
  scrollToDay({focus:compact.matches});
  if(compact.matches)pickedTop=window.scrollY;
 }
 function moveMonth(direction,{gesture=manualMove.moving}={}){
  const next=new Date(display.calendarMonth+'-01T12:00:00Z');
  next.setUTCMonth(next.getUTCMonth()+direction);
  const calendarMonth=next.toISOString().slice(0,7);
  if(gesture){display={...display,calendarMonth};redrawMoveCalendar();}
  else render({calendarMonth});
 }
 function update(next,write){
  model=next;allowed=write;
  for(const [id,opt] of Object.entries(choices))if(!model.sources.options.some(o=>o.id===opt&&o.archived_at==null)||model.sources.decisions.find(d=>d.id===id)?.working_option_id===opt)delete choices[id];
  clearTimeout(refreshTimer);if(next.next_evaluation_at){const captured=epoch;refreshTimer=setTimeout(async()=>{if(captured!==epoch||!model)return;try{const fresh=await api('/api/planning?model=3');if(captured!==epoch)return;update(fresh,allowed);render();if(current&&current.type!=='completion'&&!dirty&&!busy&&!preview.open)open(current.type,current.id,{push:false});}catch(e){toast(e.message);}},Math.min(2147483647,Math.max(500,next.next_evaluation_at-Date.now()+50)));}
 }
 const post=(path,value)=>api(path,{method:'POST',body:JSON.stringify(value)});
 async function stage(commands,title,after=null,{direct=false,notice=null,ticketReview=null,refreshForm=null,requiresReview=false,attachment=null}={}){
  if(!allowed||busy)return;const captured=epoch;setBusy(true);
  try{
   const d=await post('/api/planning/changesets',{version:3,commands});
   if(captured!==epoch)return;
   draft={...d,title,after,notice,ticketReview,refreshForm,attachment,idempotency_key:newRequestId(),
    textReview:requiresReview&&isTextEdit(commands)};
   try{await prepare({direct});}
   catch(e){
    // A concurrent edit can predate the first preview. There is no refresh button yet.
    if(e.details?.code!=='VERSION_CONFLICT'||draft?.id!==d.id||draft.preview)throw e;
    setBusy(false);
    await refreshPreview({initial:true});
   }
  }finally{setBusy(false);}
 }
 function simpleChange(p){
  const [change]=p.changes;
  if(p.changes.length!==1||change.collection!=='items'||!change.before||!change.after||
     p.route_impact?.bookings?.length||p.reminder_impact?.mine?.length||p.reminder_impact?.others_count||
     p.decision_effects?.length||preparationImpact(p,model.sources))return false;
  const background=previewBackground(p);
  return !p.issues.some(issue=>!background(issue));
 }
 function taskNotice(change){
  const {before,after,id}=change;
  const message={done:'Задача выполнена',cancelled:'Задача отменена',open:'Задача снова в работе'}[after.state];
  return {message:message+' · '+after.title,action:{label:'Отменить',run:async()=>{
   if(!allowed||busy||dirty||stack.some(s=>s.dirty))return;
   const task=byId(model.sources,'items',id);
   if(task?.version!==before.version+1||task.state!==after.state)return toast('Задача уже изменилась. Проверьте её состояние.');
   try{
    const undo=before.state==='done'?{type:'complete_preparation_task',actions:[]}:{type:'set_task_state',state:before.state};
    await stage([{key:'undo',...undo,id,expected_version:task.version}],
     'Отменить изменение задачи','item:'+id,{direct:'simple',notice:{message:'Изменение отменено.'}});
   }catch(e){toast(e.message,'warning');}
  }}};
 }
 async function prepare({direct=false}={}){
  const d=await post('/api/planning/changesets/'+draft.id+'/preview',{version:draft.version});draft={...draft,...d};
  if(direct&&draft.preview.can_apply&&!draft.preview.allowed_acknowledgements.length&&
     (direct!=='simple'||simpleChange(draft.preview))){
   if(direct==='simple'&&!draft.notice&&['set_task_state','complete_preparation_task'].includes(draft.commands[0].type))
    draft.notice=taskNotice(draft.preview.changes[0]);
   setBusy(false);
   await apply({direct:true});
  }else drawPreview();
 }
 function changeRows(changes,s){
  const labels=sourceLabels(s);
  let choices;
  const format=(v,key,row={})=>{
   const booking=bookingChangeText(key,v);
   if(booking!==undefined)return booking;
   if(v==null||v==='')return '—';
   if(['note','title','description','label','label_snapshot','reference','provider_name','reason'].includes(key))return String(v);
   if(key==='assignee_id'){
    const user=getUsers().find(u=>u.id===v);
    return user?.name||user?.display_name||'Участник поездки';
   }
   if(['date_start','date_end'].includes(key))return dateLabel(v);
   const term=routeChangeValue(key,v,labels);
   if(term!==undefined)return term;
   if(key==='task_activation'&&activationLabels[v])return activationLabels[v];
   if(['activation_scope_id','scope_id','decision_id'].includes(key)){
    choices??=preparationOptions(s);
    return choices.scopes[v]||choices.decisions[v]||labels[v]||'—';
   }
   if(key==='state'&&row.booking_id&&serviceStateLabels[v])return serviceStateLabels[v];
   if(key==='state'&&row.kind==='task'&&preparationStates[v])return preparationStates[v];
   if(key==='state'&&row.kind==='visit'&&Object.hasOwn(visitResults,v))return visitResults[v].label;
   if(['completed_at','archived_at'].includes(key)&&typeof v==='number')return new Date(v).toLocaleString('ru');
   if(key==='asset_id')return fileNames.get(v)||'Загруженный файл';
   if(['starts_at','ends_at','at'].includes(key)&&typeof v==='string')return compactWhen({starts_at:v,start_timezone:row[key==='ends_at'?'end_timezone':'start_timezone']||row.timezone||row.event_timezone},{year:true});
   if(typeof v==='boolean')return v?'Да':'Нет';
   if(key.endsWith('_json')){try{return format(JSON.parse(v),'');}catch{return String(v);}}
   if(Array.isArray(v))return v.map(x=>format(x,'')).join(', ')||'—';
   if(typeof v==='object')return Object.entries(v).filter(([k])=>k!=='schema_version').map(([k,v])=>(fieldNames[k]||k)+': '+format(v,k)).join('; ');
   return labels[v]||valueNames[v]||String(v);
  };
  return changes.map(c=>['deadlines','deadline_rules'].includes(c.entity)?deadlineChange(c,s):`<section class="route-change"><h3>${esc(c.name)}${c.name===collectionLabels[c.entity]?'':' <small>'+esc(collectionLabels[c.entity]||'Связь')+'</small>'}</h3><dl>${c.fields.map(k=>`<dt>${esc(fieldNames[k]||k.replaceAll('_',' '))}</dt><dd>${c.before?esc(format(c.before[k],k,c.before))+' → ':''}${esc(format(c.after?.[k],k,c.after))}</dd>`).join('')}</dl></section>`).join('')||'<p>Изменений нет.</p>';
 }
 function drawPreview(extra=''){
  const p=draft.preview,s=structuredClone(model.sources);for(const c of p.changes){const rows=s[c.collection],i=rows.findIndex(r=>r.id===c.id);if(i<0)rows.push(c.after);else rows[i]=c.after;}
  const decisionPreview=draft.commands.length===1&&['choose_working','accept_decision','reopen_decision','archive_option'].includes(draft.commands[0].type);
  const creatingOptions=draft.commands.some(c=>c.type==='add_option');
  const grouped=Boolean(p.groups?.length),group=groupPreview(p,s);
  const transition=p.groups?.[0]?.boundary?.transition;
  const transferHint=transition?.approximate&&transition.required_minutes!=null
   ?'<p class="route-caption">Запас на переход рассчитан приблизительно. Проверьте маршрут.</p>':'';
  const structured=decisionPreview||creatingOptions||grouped;
  previewContent.classList.toggle('route-decision-preview',structured);
  const applyLabel=draft.commands.length===1&&draft.commands[0].type==='accept_decision'?'Утвердить вариант':'Применить изменения';
  const preparationOnly=draft.commands.every(c=>['complete_preparation_task','change_preparation_link','resolve_legacy_decision','set_task_state'].includes(c.type)),background=previewBackground(p);
  const purchased=p.changes.filter(c=>c.collection==='services'&&!c.before&&c.after?.purchased_for_task_id).map(c=>c.after);
  const preparationLinks=draft.commands.every(c=>['complete_preparation_task','change_preparation_link'].includes(c.type))&&
   !p.route_impact?.bookings?.length&&!purchased.length;
  const reserves=activeRows(s,'need_tasks').filter(l=>l.purchase_placement_id&&purchased.some(v=>v.purchased_for_task_id===l.task_id)&&
   !activePlacement(s,byId(s,'placements',l.purchase_placement_id)));
  const groups=acknowledgementGroups(p,s);
  const {html:summaryHtml,stayDatePlacements,explainedTickets,bookings,combined}=changeSummary(p,s,model,decisionPreview?groups:[]);
  const folded=new Set([...combined.keys()].flatMap(g=>g.keys));
  const issues=group.issues.filter(i=>!folded.has(i.key)).filter(i=>i.code!=='SERVICE_NOT_USED_BY_PLAN'||!explainedTickets.has(i.refs.service_id)||
   i.blocking||p.allowed_acknowledgements.includes(i.key));
  const visibleIssues=issues.filter(i=>{
   if(i.blocking||p.allowed_acknowledgements.includes(i.key))return true;
   // The new task already explains this spare purchase. Keep the working train's warning in the route section.
   if(i.code==='SERVICE_NOT_USED_BY_PLAN'&&purchased.some(v=>v.id===i.refs.service_id&&reserves.some(l=>l.task_id===v.purchased_for_task_id)))return false;
   if(i.code==='NEED_MISSING'&&reserves.some(l=>l.need_id===i.refs.need_id&&l.purchase_placement_id!==i.refs.placement_id))return false;
   return !background(i);
  });
  const otherIssues=issues.filter(i=>!visibleIssues.includes(i));
  const blockers=visibleIssues.filter(i=>i.blocking),warnings=visibleIssues.filter(i=>!i.blocking);
  const conflict=blockers.length?section('Что мешает применить изменения',issuesHtml(blockers,s)):
   !p.can_apply&&!group.html?pill('Сначала устраните конфликт','danger','lock'):'';
  const fileSummary=attachmentPreview(draft.attachment,p,model.sources,s);
  const {html:preparationSummary,completedTasks}=preparationPreview(draft.commands,model.sources);
  const presented=presentChanges(p.changes.filter(c=>c.collection!=='task_completion_exceptions'&&!(preparationOnly&&['preparation_links','task_prerequisites','decision_prerequisites'].includes(c.collection))),s)
   .map(c=>routeChangeFields(c,s))
   .map(c=>c.entity==='items'&&c.after?.state==='done'&&completedTasks.has(c.id)?
    {...c,fields:c.fields.filter(key=>!['state','completed_at'].includes(key))}:c)
   .map(c=>c.entity==='placements'&&stayDatePlacements.has(c.id)?{...c,fields:c.fields.filter(key=>!['date_start','date_end','stay_nights_json','participation'].includes(key))}:c)
   .filter(c=>c.fields.length);
  const {html:addedOptions,changes}=creatingOptions?newOptionPreview(presented,s):{html:'',changes:grouped?
   presented.filter(c=>c.entity!=='placements'||c.fields.some(k=>!['date_start','date_end','starts_at','ends_at','intended_duration_minutes'].includes(k))):presented};
  const taskStateOnly=draft.commands.length===1&&(draft.commands[0].type==='set_task_state'||
   draft.commands[0].type==='complete_preparation_task'&&!draft.commands[0].actions.length)&&
   changes.length===1&&changes[0].entity==='items'&&changes[0].after?.kind==='task';
  // The actual completion time is recorded on apply, not when this preview was opened.
  if(taskStateOnly)changes[0].fields=changes[0].fields.filter(key=>key!=='completed_at');
  const comparison=draft.textReview&&compareItemText(changes);
  const summary=(decisionPreview?routeCompositionSummary(draft.commands[0],model.sources,s):addedOptions)+summaryHtml,fieldDiff=comparison||changeRows(changes,s);
  const changeList=structured?`<div class="route-preview-changes">${fieldDiff}</div>`:fieldDiff;
  let detailedChanges=changeList;
  if(stayDatePlacements.size||addedOptions||grouped||preparationLinks)detailedChanges=changes.length?disclosure('Другие изменения',changeList,{count:changes.length}):'';
  else if(fileSummary)detailedChanges=changes.length?disclosure('Подробности изменений',changeList):'';
  else if(summary||decisionPreview||preparationOnly&&!taskStateOnly)detailedChanges=disclosure('Все изменения',changeList,{count:changes.length});
  const reminderMessage=taskStateOnly?
   (changes[0].after.state==='open'?'Связанные личные напоминания снова станут активны, если их срок ещё не прошёл.':'Связанные личные напоминания приостановятся.') :
   'Будут пересчитаны связанные личные напоминания. Отправленные повторно не отправляются.';
  const simpleEdit=(taskStateOnly||draft.commands.length===1&&draft.commands[0].type==='edit_item'&&
   changes.length===1&&changes[0].entity==='items')&&!summary&&!visibleIssues.length&&!p.allowed_acknowledgements.length&&
   !p.route_impact?.bookings?.length;
  const acknowledgements=groups.map((group,i)=>{
   const {details,label}=group;
   const list=combined.get(group)||(details.length?`<ul>${details.map(text=>`<li>${esc(text)}</li>`).join('')}</ul>`:'');
   return `${list}<label class="route-ack"><input type="checkbox" data-route-ack="${i}"><span>${esc(label)}</span></label>`;
  }).join('');
  const acknowledgementGroup=acknowledgements&&(decisionPreview||p.allowed_acknowledgements.length>1)?`<fieldset class="route-preview-acknowledgements"><legend>${groups.length===1?'Подтверждение':'Подтверждения'}</legend>${acknowledgements}</fieldset>`:acknowledgements;
  setHeading(preview,draft.title,comparison?
   {icon:icon('alert'),label:'Запись изменилась',tone:'warning'}:
   {icon:icon(p.can_apply?'check':'alert'),label:'Предпросмотр изменений',tone:p.can_apply?'accent':'warning'});preview.querySelector('[data-route-back]').hidden=true;
  previewContent.innerHTML=`${extra}${conflict}${group.html}${grouped?transferHint:simpleEdit||preparationLinks||fileSummary?'':'<p>Проверьте результат перед сохранением. Брони у поставщиков не меняются автоматически.</p>'}${fileSummary}${preparationSummary}${preparationOnly?preparationImpact(p,s):''}${(p.decision_effects||[]).map(d=>`<section class="preparation-section"><h3>Связанные места</h3>${d.effects.map(e=>`<p><strong>${esc(e.name)}</strong> · ${e.before.hidden!==e.after.hidden?(e.after.hidden?'Будет скрыто':'Вернётся на карту'):'Видимость сохранена'}${e.before.status_id!==e.after.status_id?' · Статус: '+esc(({want:'Хотим посетить',maybe:'Под вопросом',visited:'Посетили'})[e.after.status_id]||'Без статуса'):''}</p>`).join('')}${d.warnings.map(w=>`<p class="route-issue">${esc(w)}</p>`).join('')}</section>`).join('')}${summary}${detailedChanges}${warnings.length?section('Проверки и ограничения',issuesHtml(warnings,s)):''}${!simpleEdit&&!preparationLinks&&!fileSummary&&otherIssues.length?disclosure('Другие предупреждения маршрута',issuesHtml(otherIssues,s),{count:otherIssues.length}):''}${bookings.length?section('Реальные брони сохраняются',bookings.map(b=>`<p>${esc(bookingImpactText(b,s))}</p>`).join('')):''}${p.reminder_impact?.mine?.length||p.reminder_impact?.others_count?'<p>'+reminderMessage+'</p>':''}${acknowledgementGroup}<div class="route-actions"><button type="button" class="ui-button ui-button--primary route-button" data-route-apply>${icon('check')}<span>${applyLabel}</span></button>${btn('refresh-preview','','Обновить предпросмотр')}</div>`;
  previewError.textContent='';if(!preview.open)preview.showModal();preview.querySelector('.ui-overlay-body').scrollTop=0;preview.querySelector('h2').focus({preventScroll:true});
  const b=previewContent.querySelector('[data-route-apply]'),checks=[...previewContent.querySelectorAll('[data-route-ack]')];
  const sync=()=>{b.disabled=!p.can_apply||checks.some(x=>!x.checked);};
  sync();checks.forEach(x=>x.onchange=sync);
  b.onclick=()=>{if(draft?.preview===p)apply({acknowledgements:checks.filter(x=>x.checked).flatMap(x=>groups[x.dataset.routeAck].keys)});};
 }
 function previewFailed(message){
  previewError.textContent=networkFailure(message)
   ?'Не удалось проверить сохранение. Проверьте соединение и обновите предпросмотр.':message;
  for(const control of previewContent.querySelectorAll('[data-route-apply],[data-route-ack]'))control.disabled=true;
  previewError.scrollIntoView({block:'nearest'});
 }
 function selectAddedOption(){
  const added=draft.commands.find(c=>c.type==='add_option'&&draft.after==='route-decision:'+c.decision_id);
  if(!added)return false;
  choices[added.decision_id]=draft.preview.resolved_ids[added.key].option;
  return true;
 }
 // A confirmed change must never return to an editable copy on a failed read.
 async function refreshSaved(message,afterRefresh){
  const captured=epoch;
  try{await onRefresh();}
  catch{
   if(epoch!==captured)return;
   if(dialog.open)dialog.close();
   setHeading(preview,message,{icon:icon('check'),label:'План поездки',tone:'accent'});
   preview.querySelector('[data-route-back]').hidden=true;
   previewContent.classList.remove('route-decision-preview');
   previewContent.innerHTML='<p>Не удалось загрузить обновлённый план. Повторять действие не нужно.</p>'+
    '<button type="button" class="ui-button ui-button--primary route-button">Обновить план</button>';
   previewError.textContent='';
   if(!preview.open)preview.showModal();
   preview.querySelector('.ui-overlay-body').scrollTop=0;
   preview.querySelector('h2').focus({preventScroll:true});
   const retry=previewContent.querySelector('button');
   retry.onclick=async()=>{
    if(busy||epoch!==captured)return;
    setBusy(true);retry.disabled=true;
    try{
     await onRefresh();
     if(epoch!==captured)return;
     preview.close();
     toast('План обновлён.');
    }catch{
     previewError.textContent='План по-прежнему недоступен. Проверьте соединение и попробуйте ещё раз.';
     retry.disabled=false;
     retry.focus();
    }finally{setBusy(false);}
   };
   return;
  }
  if(epoch!==captured)return;
  preview.close();setBusy(false);
  afterRefresh();
 }
 function protectPendingForm(){
  const form=content.querySelector('form.route-form');
  if(!dialog.open||!form)return;
  const guard=document.createElement('div');
  guard.innerHTML='<p class="route-issue">Ответ сервера не получен. Проверьте, сохранились ли изменения.</p>'+
   btn('refresh-preview','','Проверить сохранение','primary');
  form.replaceWith(guard);
  body.scrollTop=0;
  preview.addEventListener('close',()=>{
   if(guard.isConnected&&dialog.open)guard.querySelector('button').focus({preventScroll:true});
  },{once:true});
  draft.unlockForm=()=>guard.replaceWith(form);
 }
 async function apply({direct=false,acknowledgements=[]}={}){
  if(busy||!draft?.preview?.can_apply||acknowledgements.length!==draft.preview.allowed_acknowledgements.length)return;
  setBusy(true);
  for(const control of previewContent.querySelectorAll('[data-route-apply],[data-route-ack]'))control.disabled=true;
  const pending=draft;
  try{
   let receipt;
   try{receipt=await submitRouteChange(api,pending,acknowledgements);}
   catch(e){
    if(draft!==pending)return;
    if(['PREVIEW_STALE','VERSION_CONFLICT'].includes(e.details?.code)&&isTextEdit(pending.commands)){
     setBusy(false);
     await refreshPreview({staleText:true});
     return;
    }
    if(direct&&!preview.open)drawPreview();
    previewFailed(e.status===409?e.message+' Обновите предпросмотр.':e.message);
    return;
   }
   if(draft!==pending)return;
   if(!receipt){
    if(!preview.open)drawPreview();
    protectPendingForm();
    previewFailed('Не удалось проверить сохранение. Проверьте соединение и обновите предпросмотр.');
    return;
   }
   await finishSaved(receipt);
  }finally{setBusy(false);}
 }
 async function finishSaved(receipt){
  const after=draft.after,resumeIndex=stack.findLastIndex(s=>s.current?.type==='completion'),resume=resumeIndex>=0?stack[resumeIndex].current:null,parents=resume?stack.slice(0,resumeIndex):[];
  const {id:changeId,notice}=draft;
  const source=stack.findLast(entry=>entry.current?.type+':'+entry.current?.id===after)?.current;
  preparationEditors.applied(draft.commands);stack=[];setDirty(false);
  const added=selectAddedOption();
  if(notice?.day)display={...display,focusDay:notice.day,visibleDay:notice.day,calendarMonth:notice.day.slice(0,7)};
  draft=null;
  await refreshSaved('Изменения сохранены',()=>{
   if(notice?.undo&&receipt.undo_move_until)showMoveNotice(changeId,notice);
   else if(notice)saveNotice=toast(notice.message,'neutral',notice.action);
   else if(!resume)saveNotice=toast('Изменения сохранены.');
   if(notice?.day)revealMove(notice.placement);
   if(resume){stack=parents;preparationEditors.handle('complete-preparation',resume.id,{resume:true});}
   else if(after){
    const [type,id]=after.split(':');
    if(type==='route-decision'){
     if(dialog.open)dialog.close();
     const header=decisionCard(id)?.querySelector(':scope>header');
     const tab=header?.querySelector('[role=tab][aria-selected=true]');
     const focusTarget=(added?tab:header?.querySelector('.route-option-action .route-button'))||tab||header?.querySelector('h4');
     focusTarget?.focus({preventScroll:true});
    }else open(type,id,{push:false,routeContext:source?.routeContext});
   }else if(dialog.open)dialog.close();
  });
 }
 function showMoveNotice(id,notice,tone='neutral'){
  const shown=toast(notice.message,tone,{label:'Отменить',run:async()=>{
   if(!allowed||busy||dirty||!shown.active)return;
   setBusy(true);shown.setWaiting(true);
   try{
    await post('/api/planning/changesets/'+id+'/undo-move',{});
    const day=notice.undo.day;
    if(day)Object.assign(display,{focusDay:day,visibleDay:day,calendarMonth:day.slice(0,7)});
    await refreshSaved('Перенос отменён',()=>{
     toast('Перенос отменён.');
     if(day)revealMove(notice.placement);
    });
   }catch(e){
    if(e.status===409)await onRefresh().catch(()=>{});
    if(!e.status||e.status>=500)showMoveNotice(id,{...notice,message:e.message},'warning');
    else toast(e.message,'warning');
   }finally{
    shown.setWaiting(false);
    setBusy(false);
   }
  }});
 }
 async function recheckCommands(commands){
  const next=await api('/api/planning/changesets/'+draft.id,{method:'PUT',body:JSON.stringify({version:3,expected_version:draft.version,commands})});
  draft={...draft,...next};
  // This is a new preview, even if the original edit qualified for quick save.
  await prepare();
 }
 async function refreshPreview({initial=false,staleText=false}={}){
  if(busy||!draft)return;setBusy(true);
  try{
   if(!initial&&!staleText&&!preview.open)drawPreview();
   const status=initial?draft:await api('/api/planning/changesets/'+draft.id);
   if(status.result){await finishSaved(status.result);return;}
   draft.unlockForm?.();delete draft.unlockForm;
   const fresh=await api('/api/planning?model=3'),old=model,changed=[];draft={...draft,...status};const commands=structuredClone(draft.commands);
   for(const c of commands){const target=commandVersionTarget(c,old.sources);if(!target||!c.expected_version)continue;const previous=byId(old.sources,target.collection,target.id),current=byId(fresh.sources,target.collection,target.id);if(current&&current.version!==c.expected_version){if(!changed.some(r=>r.collection===target.collection&&r.id===target.id))changed.push({...target,before:previous||{},after:current});c.expected_version=current.version;}}
   update(fresh,allowed);render();
   draft.refreshForm?.(fresh);
   if(isTextEdit(commands)&&(changed.length||staleText)){
    const [command]=commands,item=byId(fresh.sources,'items',command.id);
    if(item&&item.archived_at==null&&Object.entries(command.data).every(([key,v])=>(item[key]??'')===(v??''))){
     draft=null;preview.close();setDirty(false);setBusy(false);
     if(stack.some(entry=>entry.dirty))back();else dialog.close();
     toast('Этот текст уже сохранён в плане.');
     return;
    }
    draft.textReview=true;
    if(changed.length)await recheckCommands(commands);else await prepare();
    return;
   }
   const stay=commands.find(c=>c.stay_outcome);
   const stayNights=s=>activeRows(s,'service_tasks').filter(l=>l.task_id===stay.id&&l.stay_followup_json)
    .map(l=>l.service_id+':'+l.stay_followup_json).sort().join('|');
   const review=draft.ticketReview||(stay&&{taskId:stay.id});
   if(stay?stayNights(old.sources)!==stayNights(fresh.sources)||!['open','in_progress'].includes(byId(fresh.sources,'items',stay.id)?.state):
    review&&returnableTicket(fresh,review.taskId)?.id!==review.serviceId){
    // Never reapply an answer to different nights or to a ticket now used by the route.
    setBusy(false);draft=null;preview.close();
    const task=byId(fresh.sources,'items',review.taskId);
    if(!dirty&&dialog.open&&current?.type==='item'&&current.id===review.taskId){
     if(!stack.some(entry=>entry.dirty))stack=[];
     if(task&&task.archived_at==null)open('item',task.id,{push:false});
     else dialog.close();
    }
    toast(stay?'Задача или ночи изменились. Ваш ответ не применён.':'Задача или билет изменились. Ваш ответ не применён.','warning');
    return;
   }
   const completion=commands.find(c=>c.type==='complete_preparation_task');if(completion){setBusy(false);preview.close();preparationEditors.handle('complete-preparation',completion.id,{resume:true});return;}
   if(changed.length&&commands.some(c=>c.type==='replace_document'||c.type==='edit_document'||c.expected_document_version!==undefined)){
    if(initial)throw Error('Связи вложения изменились. Снова выберите действие из строки вложения.');
    previewFailed('Связи вложения изменились. Закройте предпросмотр и снова выберите действие из строки вложения.');
    return;
   }
   if(changed.length){setBusy(false);showConflict(changed,commands);return;}
   await prepare();
  }catch(e){
   if(!draft)return;
   if(initial||!preview.open&&!draft.preview)throw e;
   if(!preview.open)drawPreview();
   previewFailed(e.message);
  }finally{setBusy(false);}
 }
 function showConflict(changed,commands){
  const changes=presentChanges(changed,model.sources).map(c=>({...c,fields:c.fields.filter(k=>Object.hasOwn(fieldNames,k))})).filter(c=>c.fields.length);
  previewError.textContent='';
  previewContent.classList.remove('route-decision-preview');
  preview.querySelector('[data-route-back]').hidden=true;
  setHeading(preview,draft.title,{icon:icon('alert'),label:draft.preview?'Предпросмотр устарел':'Запись изменилась',tone:'warning'});
  previewContent.innerHTML='<p class="route-issue">Пока вы редактировали запись, в плане появились изменения.</p>'+
   (changes.length?changeRows(changes,model.sources):changed.map(c=>`<p>${esc(labelFor(model.sources,c.collection,c.id))}</p>`).join(''))+
   btn('rebase-preview','','Проверить мой вариант заново','primary');
  if(!preview.open)preview.showModal();
  preview.querySelector('.ui-overlay-body').scrollTop=0;
  preview.querySelector('h2').focus({preventScroll:true});
  previewContent.querySelector('[data-route-action=rebase-preview]').onclick=async()=>{if(busy)return;setBusy(true);try{await recheckCommands(commands);}catch(e){previewFailed(e.message);}finally{setBusy(false);}};
 }
 async function upload(file){
  if(file.size>20*1024*1024||!['application/pdf','image/png','image/jpeg'].includes(file.type))throw Error('Нужен PDF, PNG или JPEG размером до 20 МБ.');
  const captured=epoch;setBusy(true);try{const bytes=await file.arrayBuffer(),sha256=await fileHash(bytes),u=await post('/api/documents/uploads',{original_name:file.name,byte_size:file.size,sha256,mime:file.type});await api('/api/documents/uploads/'+u.id+'/content',{method:'POST',body:file,headers:{'Content-Type':file.type}});const result=await post('/api/documents/uploads/'+u.id+'/finalize',{});if(captured!==epoch)throw Error('Сессия изменилась.');fileNames.set(result.asset.id,file.name);return result.asset.id;}finally{setBusy(false);}
 }
 async function download(id){const metadata=await api('/api/documents/'+id),d=metadata.documents[0],captured=epoch,blob=await api('/api/documents/'+id+'/content',{responseType:'blob'});if(captured!==epoch)return;const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=d.asset?.original_name||d.title;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 const choiceEditor=createRouteChoiceEditor({show,showForm,stage,getModel:()=>model,
  getDay:()=>display.focusDay,getViewedOption:id=>choices[id],getReturn:()=>current?current.type+':'+current.id:null});
 const preparationEditors=createPreparationEditors({showForm,stage,getModel:()=>model});
 const editors=createRouteEditors({showForm,showActions:(title,html)=>show(title,html,{appearance:headingState.get(dialog)}),stage,getModel:()=>model,getUsers,upload,getViewedOption:id=>choices[id],
  getReturn:()=>['placement','placement-preparation','variant-purchase','purchase','item'].includes(current?.type)?current.type+':'+current.id:null});
 async function commitManualMove(p,fit){
  const snapshot=model,s=snapshot.sources,title=byId(s,'items',p.item_id).title;
  const noticeFor=slot=>{
   const oldDecision=fit.sourceDecision,newDecision=fit.options.decisionId||null;
   const number=newDecision&&routeOptions(s,newDecision).findIndex(o=>o.id===fit.options.optionIds[0])+1;
   const target=fit.options.createWith?.length?'Новый выбор':number?
    (oldDecision&&oldDecision!==newDecision?'Другой выбор · ':'')+routeOptionName(number):oldDecision?'Общий маршрут':'';
   const when=routeMoveInterval(p,slot);
   return {day:slot.date_start,placement:p.id,message:[when,target,!when&&!target?'Перенос сохранён':'',title].filter(Boolean).join(' · '),
    undo:{day:p.date_start}};
  };
  const save=async(slot,review,answers={})=>{
   let commands=moveRouteCommands(snapshot,p,slot,fit.options);
   if(review)commands=commands.flatMap(c=>c.type==='upsert_placement'?ticketTimeCommands(s,p,slot,review.tickets,answers,
    review.purchases,{placementId:c.id,expectedVersion:c.expected_version,manualRoute:true,key:c.key}):[c]);
   await stage(commands,fit.options.createWith?.length?'Создать выбор':'Перенести пункт',null,
    {direct:!fit.options.createWith?.length&&slot.date_start===slot.date_end,notice:noticeFor(slot)});
  };
  const short=fit.status==='short',review=short?null:ticketTimeReviewFields(snapshot,p,fit.preview);
  if(!short&&!review)return save(fit.preview,null);
  const duration=short?`<div class="route-short-window"><label for="route-move-duration">Длительность, мин</label>
   <input id="route-move-duration" class="ui-field" name="route_move_duration" type="number" min="${fit.minimum}" max="${fit.available}" step="1" value="${fit.duration}" required>
   <button type="button" class="ui-button ui-button--quiet route-button" data-route-use-duration>Подставить ${fit.available} мин</button>
   ${fit.reason?`<p class="route-caption">${esc(fit.reason)}</p>`:''}</div>`:'';
  const summary=`<p class="route-caption" data-manual-move-time ${short||review?.tickets.length?'hidden':''}>${esc(compactWhen(fit.preview,{year:true}))}</p>`;
  const f=showForm(short?'Сократить длительность':'Билеты при переносе',
   form(duration+summary+`<div data-manual-ticket-review>${review?.html||''}</div>`,fit.options.createWith?.length?'Создать выбор':'Перенести',{cancel:true}),
   async f=>{
    const slot=short?fit.slot(f.elements.route_move_duration.valueAsNumber):fit.preview;
    await save(slot,ticketTimeReviewFields(snapshot,p,slot),values(f));
   });
  initTicketTimeReview(f);
  if(short){
   const input=f.elements.route_move_duration,reviewBox=f.querySelector('[data-manual-ticket-review]');
   const update=()=>{
    const valid=input.validity.valid,slot=valid?fit.slot(input.valueAsNumber):null;
    f.querySelector('[type=submit]').disabled=!valid;
    const timing=slot&&ticketTimeReviewFields(snapshot,p,slot);
    const time=f.querySelector('[data-manual-move-time]');
    time.hidden=!slot||Boolean(timing?.tickets.length);
    time.textContent=slot?compactWhen(slot,{year:true}):'';
    reviewBox.innerHTML=timing?.html||'';
    for(const field of reviewBox.querySelectorAll('select[name^="purchase_"]'))field.required=true;
   };
   f.querySelector('[data-route-use-duration]').onclick=()=>{input.value=String(fit.available);input.dispatchEvent(new Event('input',{bubbles:true}));input.focus();};
   input.addEventListener('input',update);update();
  }
 }
 const manualMove=createRoutePlanningDrag({canvas,getModel:()=>model,getDay:()=>display.focusDay,getZone,editable:()=>allowed,
  enabled:()=>Boolean(model)&&allowed&&!busy&&!document.querySelector('dialog[open]'),
  cancelZone:document.getElementById('planning-drop-cancel'),onStart:()=>visitSwipe.close(),onEnd:layout?.resetScrollTracking,
  mobile:()=>compact.matches,calendarOpen:()=>display.calendarOpen,
  openCalendar:()=>setMobileCalendar(true),closeCalendar:()=>setMobileCalendar(false),
  pickDay,moveMonth,commit:commitManualMove,toast,editStay:(id,card)=>action('edit-slot',id,card)});
 function setFiltersOpen(open){
  display.filtersOpen=open;
  canvas.querySelector('#route-filter-panel').hidden=!open;
  canvas.querySelector('[data-route-action="filters"]').setAttribute('aria-expanded',String(open));
  queueVisibleDay();
 }
 async function action(name,id,trigger){
  if(busy||!model)return;
  const routeCard=trigger?.closest('.route-card[data-placement]');
  const routeContext=routeCard&&{day:routeCard.dataset.stayDay,fromCommon:routeCard.hasAttribute('data-route-common')};
  if(trigger&&(name==='preparation'||name==='route-composition'||content.contains(trigger))){
   trigger.focus({preventScroll:true});
  }
  if(name==='open'){
   const [type,value]=id.split(':');
   if(preview.open||inspector.open){
    if(!inspector.open)trigger?.focus({preventScroll:true});
    inspect(type,value);
   }
   else{
    if(trigger&&canvas.contains(trigger)&&!dialog.open)trigger.focus({preventScroll:true});
    open(type,value,{routeContext:routeContext||undefined});
   }
   return;
  }
  if(name==='back')return back();
  if(name==='day-deadlines'){
   let opener=trigger;
   if(trigger.closest('.route-month-day')){
    pickDay(id);
    if(manualMove.moving)return;
    opener=canvas.querySelector(`.route-date [data-route-action="day-deadlines"][data-id="${CSS.escape(id)}"]`);
   }
   // WebKit can keep focus on the day heading after tapping its button.
   opener?.focus({preventScroll:true});
   return show(dateLabel(id),deadlineTaskList(model,id,display),{appearance:{icon:icon('clock'),label:'Сроки задач'}});
  }
  if(name==='day')return pickDay(id);
  if(name==='month')return moveMonth(Number(id));
  if(name==='calendar')return setMobileCalendar(!display.calendarOpen);
  if(name==='filters')return setFiltersOpen(!display.filtersOpen);
  if(name==='clear-search'){
   render({search:''});
   canvas.querySelector('#route-search').focus({preventScroll:true});
   return;
  }
  if(name==='clear-kind'||name==='clear-state'||name==='clear-filters'||name==='clear-search-and-filters'){
   if(name==='clear-search-and-filters')render({kind:'',state:'',search:''});
   else if(name==='clear-filters')render({kind:'',state:''});
   else render(name==='clear-kind'?{kind:''}:{state:''});
   const target=canvas.querySelector('.route-active-filters button')||canvas.querySelector('[data-route-action="filters"]');
   target?.focus({preventScroll:true});
   return;
  }
  if(name==='view-option'){
   const [decision,option]=id.split(':');
   return browseOption(decision,option,trigger);
  }
  if(name==='reset-view'){choices={};render();canvas.querySelector('.route-more summary')?.focus({preventScroll:true});return;}
  if(name==='preparation'){
   syncMobileTools();
   preparationDay=compact.matches?display.visibleDay:display.focusDay;
   return show('Подготовка',mobilePreparation());
  }
  if(name==='excluded'){
   const rows=excludedRoutePlacements(model.sources,model.working);
   return show('Исключённые пункты',excludedList(model.sources,rows,allowed));
  }
  if(name==='export-route'){closeMoreMenu();return exportRoute(model,toast);}
  if(name==='registry')return show('Билеты и брони',(allowed?btn('new-booking','','＋ Бронь'):'')+registry(model));
  if(name==='download')return download(id);
  if(name==='view-file')return viewFile(id,trigger);
  if(name==='refresh-preview')return refreshPreview();
  if(name==='group-suggestion'&&allowed){const group=draft?.preview.groups.find(g=>g.placement_id===id);if(!group?.nearest_start)return;const commands=structuredClone(draft.commands),c=commands.find(c=>c.type==='apply_group_shift'&&c.id===id);if(c){c.data.starts_at=group.nearest_start;return stage(commands,'Групповой перенос',draft.after);}}
  if(!allowed)return;
  if(name==='refresh-completion'){update(await api('/api/planning?model=3'),allowed);render();preparationEditors.handle('complete-preparation',id,{resume:true});return;}
  if(name==='stay-result'){
   const [itemId,result]=id.split(':'),item=model.sources.items.find(i=>i.id===itemId);
   if(!item||!['cancelled','impossible'].includes(result))return;
   return stage([{key:'outcome',type:'set_task_state',id:itemId,expected_version:item.version,state:'done',stay_outcome:result}],'Обновить бронь','item:'+itemId);
  }
  if(name==='route-state'||name==='visit-result'){
   const [placementId,state]=id.split(':'),p=byId(model.sources,'placements',placementId),item=byId(model.sources,'items',p?.item_id);
   if(item?.kind!=='visit'||item.archived_at!=null||p.archived_at!=null||p.participation!=='included')return;
   if(name==='route-state'){
    const currentLabel=(visitResults[item.state]||visitResults.open).label;
    return show('Отметка посещения',`<p class="route-caption">${esc(item.title)} · ${currentLabel}</p><div class="route-actions">${visitResultActions(placementId,item.state)}</div>`);
   }
   if(!Object.hasOwn(visitResults,state)||item.state===state)return;
   visitSwipe.close();
   const label=visitResults[state].label,after=dialog.open?'placement:'+placementId:null;
   return stage([{key:'result',type:'set_route_state',id:item.id,expected_version:item.version,state}],label,after,{direct:true,notice:{message:item.title+' · '+label}});
  }
  const choiceAction=choiceEditor.handle(name,id,routeContext||(current?.id===id?current.routeContext:undefined));
  if(choiceAction!==false)return choiceAction;
  if(name==='complete-preparation'&&taskConditions(model.sources,id).every(e=>e.satisfied)){
   const task=byId(model.sources,'items',id);
   return stage([{key:'complete',type:'complete_preparation_task',id,expected_version:task.version,actions:[]}],
    'Завершить задачу','item:'+id,{direct:'simple'});
  }
  if(preparationEditors.handle(name,id))return;
  const draftTime=name==='edit-advanced-slot'&&trigger?.form&&dirty?choiceEditor.timeDraft(id,trigger.form):null;
  return editors.handle(name,id,draftTime);
 }
 const click=e=>{const b=e.target.closest('[data-route-action]');if(!b)return;e.preventDefault();void Promise.resolve(action(b.dataset.routeAction,b.dataset.id||'',b)).catch(e=>{if(dialog.open)error.textContent=e.message;else toast(e.message);});};
 for(const el of [canvas,content,previewContent,inspectorContent,error])el.addEventListener('click',click);
 const change=e=>{
  if(e.target.matches('[data-route-prep-filter]')){
   const key=e.target.dataset.routePrepFilter;
   render({[key]:e.target.value});
   if(dialog.open&&!current&&!content.querySelector('form')){
    content.innerHTML=mobilePreparation();
    content.querySelector(`[data-route-prep-filter="${key}"]`)?.focus({preventScroll:true});
   }
  }else if(e.target.matches('select[data-route-filter]'))render({[e.target.dataset.routeFilter]:e.target.value});
 };
 canvas.addEventListener('change',change);content.addEventListener('change',change);
 const search=e=>{if(e.target.matches('input[data-route-filter="search"]')&&!e.isComposing&&e.target.value!==display.search)render({search:e.target.value},{typing:true});};
 canvas.addEventListener('pointerdown',e=>{
  if(e.button===0&&document.activeElement?.id==='route-search'&&e.target.closest('.route-search-clear'))e.preventDefault();
 });
 canvas.addEventListener('scroll',e=>{if(e.target.matches?.('.route-option-tabs'))syncOptionTabFade(e.target);},true);
 canvas.addEventListener('input',search);
 canvas.addEventListener('compositionend',search);
 canvas.addEventListener('keydown',e=>{
  const tab=e.target.closest('.route-option-tabs [role=tab]');
  if(tab&&!busy&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
   const tabs=[...tab.parentElement.children],index=tabs.indexOf(tab),last=tabs.length-1;
   const next={ArrowLeft:(index+last)%tabs.length,ArrowRight:(index+1)%tabs.length,Home:0,End:last}[e.key];
   e.preventDefault();
   const [decision,option]=tabs[next].dataset.id.split(':');
   browseOption(decision,option,tab);
   return;
  }
  if(e.key==='Escape'&&!e.defaultPrevented&&display.filtersOpen&&e.target.closest('.route-agenda-controls')){
   e.preventDefault();setFiltersOpen(false);canvas.querySelector('[data-route-action="filters"]').focus({preventScroll:true});
  }
 });
 const visitSwipe=installRouteVisitSwipe({canvas,document,onClaim:manualMove.cancelPending,
  enabled:()=>Boolean(allowed&&model&&!manualMove.moving&&!busy&&!document.querySelector('dialog[open]'))});
 const optionSwipe=installRouteOptionNavigation({canvas,
  enabled:()=>Boolean(model)&&!manualMove.moving&&!busy&&!document.querySelector('dialog[open]'),
  navigateOption:browseOption});
 const dateSwipe=installRouteCalendarNavigation({canvas,
  enabled:()=>Boolean(model)&&!manualMove.moving&&!busy&&!document.querySelector('dialog[open]'),
  navigateMonth:moveMonth});
 return {update,render,refreshDay,open,edit:()=>editors.handle('new',''),canLeave:canClose,get active(){return Boolean(model)},get blocked(){return busy||dirty||dialog.open||preview.open||inspector.open||filePreview.open},refreshDevices:()=>reminder?.updateDevices(),openHash(){
  const params=new URLSearchParams(location.hash.slice(1)),row=history.state?.routeRow;
  for(const type of ['item','placement','placement-preparation','variant-purchase','purchase','need','booking','service','decision','option','document','deadline'])if(params.has(type)){
   const id=params.get(type),routeContext=row?.type===type&&row.id===id?{day:row.day,fromCommon:row.fromCommon}:undefined;
   open(type,id,{routeContext});
   break;
  }
 },reset(){epoch++;pickedTop=undefined;optionStrips.disconnect();closeMoreMenu();stopSidebarResize?.();stopSidebarResize=null;stopCalendar?.();stopCalendar=null;calendarRowAdjustment=0;divider?.remove();divider=null;widthOwner.style.removeProperty('--sidebar-width-factor');visitSwipe.close();optionSwipe.cancel();dateSwipe.cancel();manualMove.reset();clearTimeout(refreshTimer);model=null;display={};choices={};draft=null;preparationEditors.reset();fileNames.clear();stack=[];setDirty(false);setBusy(false);discard.close();filePreview.close();preview.close();inspector.close();dialog.close();canvas.classList.remove('route-canvas');}};
}
