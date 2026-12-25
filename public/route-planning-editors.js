import {preparationOptions,activationLabels,taskEditorFeatures} from './route-preparation-options.js';
import {zoneOptions} from './planning-time-ui.js';
import {validClock,civil} from './trip-timezones.js';
import {serviceTitleOnly,exchangeSubjects,exchangeSummary} from './route-ticket-summary.js';
import {reviewTicketTime} from './route-ticket-timing.js';
import {compactWhen} from './route-time.js';
import {itemAppearance,actionButton} from './route-ui.js';
import {groupInput,groupDuration,groupRestriction} from './route-group-shift.js';
import {prepareVariantPurchase,preparePurchase,purchaseKind,purchaseTitle,purchasesForTask,assignedPurchase,returnableTicket} from './route-purchase.js';
import {createAttachmentEditor} from './route-attachments.js';
import {escapeHtml as esc} from './client-runtime.js';
import {byId,activeRows,ref,slotInput,instantInput,localInput} from './route-planning-model.js';
import {compatibleScopes} from './planning-scopes.js';
import {live} from './planning-readiness.js';
import {labelFor,parseJson,serviceStateLabels} from './planning-presentation.js';
import {deadlineLabels} from './planning-deadline-view.js';
import {input,area,select,check,form,values,zoneField,newItemFields,needKinds,units,metadataFields,editedMetadata,slotFields,constraintFields,constraintValues,createItemCommands,serviceFields,serviceInput,serviceCorrection} from './route-planning-forms.js';

// V1 keeps group calculations for previews and the API. See docs/BACKLOG.md.
const groupShiftInEditor=false;
export function durationSlot(p,minutes){
 if(!p.starts_at)throw Error('Сначала задайте начало пункта.');
 if(!Number.isSafeInteger(minutes)||minutes<1)throw Error('Укажите длительность в минутах.');
 const start_timezone=p.start_timezone||'Asia/Taipei',end_timezone=p.end_timezone||start_timezone;
 const ends_at=new Date(Date.parse(p.starts_at)+minutes*60000).toISOString();
 return {precision:'exact',starts_at:p.starts_at,ends_at,start_timezone,end_timezone,part_of_day:null,
  date_start:civil(p.starts_at,start_timezone).day,date_end:civil(ends_at,end_timezone).day,intended_duration_minutes:minutes};
}
function timeEdited(p,v){
 if(v.operation==='duration')return !p.ends_at||Number(v.duration)!==groupDuration(p);
 if(v.operation!=='single'||p.precision!==v.precision)return true;
 if(v.precision==='unscheduled')return false;
 if(v.start_timezone!==(p.start_timezone||'Asia/Taipei')||v.end_timezone!==(p.end_timezone||p.start_timezone||'Asia/Taipei'))return true;
 if(['day','part_of_day','approximate'].includes(v.precision)&&(v.date_start!==(p.date_start||'')||v.date_end!==(p.date_end||'')))return true;
 if(v.precision==='part_of_day')return v.part_of_day!==p.part_of_day;
 return ['exact','approximate'].includes(v.precision)&&(v.starts_at!==localInput(p.starts_at,p.start_timezone)||v.ends_at!==localInput(p.ends_at,p.end_timezone));
}
export function createRouteEditors(ctx){
 const {showForm,stage,getModel,getUsers,upload,getReturn}=ctx;
 const model=()=>getModel(),sources=()=>model().sources;
 const editAttachment=createAttachmentEditor(ctx);
 const row=(key,id)=>byId(sources(),key,id);
 const command=(type,collection,id,extra={})=>({key:'change',type,id,expected_version:row(collection,id).version,...extra});
 const options=(collection,filter=live)=>Object.fromEntries(sources()[collection].filter(filter).map(r=>[r.id,labelFor(sources(),collection,r.id)]));
 const choose=(name,label,collection,filter,value='')=>select(name,label,{'':'Выберите…',...options(collection,filter)},value);
 function edit(title,html,build,after=null,hasChanges){showForm(title,form(html),async f=>{const commands=await build(values(f),f);await stage(commands,title,after);},{hasChanges});}
 function editExisting(title,html,build,after){
  let initial;
  edit(title,html,v=>build(v,initial),after,f=>{
   const current=values(f);
   initial??=current;
   return JSON.stringify(initial)!==JSON.stringify(current);
  });
 }
 const removeRules=rules=>rules.map((r,i)=>({key:'removeRule'+i,type:'remove_deadline_rule',id:r.id,expected_version:r.version}));
 const one=(type,collection,id,extra)=>[command(type,collection,id,extra)];
 function bookingFields(b={}){return select('category','Категория',{activity:'Посещение',lodging:'Жильё',air:'Самолёт',rail:'Поезд',other:'Другое'},b.category||'activity')+input('provider_name','Поставщик',b.provider_name)+input('reference','Номер брони',b.reference)+area('note','Заметка участников',b.note)+area('source_urls','Ссылки, по одной в строке',parseJson(b.source_urls,[]).join('\n'));}
 const bookingInput=v=>({category:v.category,provider_name:v.provider_name,reference:v.reference||null,note:v.note,source_urls:v.source_urls.split('\n').map(v=>v.trim()).filter(Boolean)});
 function editNeed(id,placementId=null){
  const n=id?row('needs',id):{},p=placementId?row('placements',placementId):null,i=p?row('items',p.item_id):null;
  const kind=n.kind||({stay:'accommodation',transport:'transport'}[i?.kind]||'admission');
  const ticket=['admission','transport'].includes(kind),criteria=parseJson(n.criteria_json,{schema_version:1});
  const legacyPeople=n.unit_type==='person';
  const quantityUnits={unspecified:units.unspecified,room:units.room,group:units.group};
  const initialUnit=legacyPeople?'unspecified':n.unit_type||(kind==='accommodation'?'room':'unspecified');
  let quantityFields='';
  if(!id||ticket)quantityFields+=input('ticket_count','Сколько билетов',criteria.ticket_count??'','number','min="1" max="1000000"');
  if(!id||!ticket)quantityFields+=input('required_units','Количество',legacyPeople?'':n.required_units??'','number','min="1" max="1000000"')+
   select('unit_type','Единицы',quantityUnits,initialUnit);
  const open=id?editExisting:edit;
  open(id?'Потребность':'Новая потребность',(!id?select('kind','Что требуется',needKinds,kind):'')+input('label','Название',n.label||'','text','required')+quantityFields+
   (p&&!purchaseKind(kind)?check('prepare','Создать отдельную задачу'):''),v=>{
   const nextKind=v.kind||kind,forTicket=['admission','transport'].includes(nextKind);
   const newCriteria={...criteria};
   if(forTicket&&v.ticket_count)newCriteria.ticket_count=Number(v.ticket_count);
   else delete newCriteria.ticket_count;
   const data={label:v.label,criteria:newCriteria};
   if(!forTicket&&(!legacyPeople||v.required_units||v.unit_type!=='unspecified')){
    data.required_units=v.required_units?Number(v.required_units):null;
    data.unit_type=v.unit_type||'unspecified';
   }
   if(id)return one('edit_need','needs',id,{data});
   const sharedPurchase=purchaseKind(nextKind);
   const c=[{key:'need',type:'create_need',scope_id:sharedPurchase?i?.activation_scope_id:p?.scope_id,data:{...data,kind:nextKind}}];
   const targets=sharedPurchase?activeRows(sources(),'placements').filter(target=>target.item_id===p.item_id).map(target=>target.id):[placementId];
   c.push(...targets.map((id,index)=>({key:'target'+index,type:'set_need_target',expected_version:0,need_id:ref('need','need'),placement_id:id,data:{}})));
   if(purchaseKind(nextKind)||v.prepare)c.push({key:'prepare',type:'ensure_preparation',need_id:ref('need','need'),expected_version:1,
    data:{title:purchaseKind(nextKind)?purchaseTitle({kind:nextKind})+' · '+v.label:'Подготовить: '+v.label},purchase:purchaseKind(nextKind),as_result:nextKind==='task_result'});
   return c;
  },id?(getReturn?.()||'need:'+id):'placement:'+placementId);
 }
 function createResult(taskId=null){
  const needs=taskId?sources().need_tasks.filter(l=>live(l)&&l.task_id===taskId).map(l=>row('needs',l.need_id)).filter(n=>live(n)&&['admission','accommodation','transport'].includes(n.kind)):[];
  edit('Билет / бронь получены',choose('booking_id','Существующая бронь (или создайте ниже)','bookings')+`<details open><summary>Новая бронь</summary>${bookingFields()}</details>`+serviceFields()+sectionNeeds(needs)+check('copy_places','Места услуги совпадают с выбранными местами этих пунктов')+(taskId?check('complete','Отметить задачу выполненной после сохранения результата'):''),v=>{
   const c=[],booking=v.booking_id||ref('booking','booking');if(!v.booking_id)c.push({key:'booking',type:'record_booking',data:bookingInput(v)});
   c.push({key:'service',type:'add_service',booking_id:booking,data:serviceInput(v)});
   const selected=needs.filter(n=>v['need_'+n.id]);
   for(const [index,n] of selected.entries())c.push({key:'need'+index,type:'set_need_service',expected_version:0,need_id:n.id,service_id:ref('service','service'),data:{allocated_units:n.required_units,use_mode:'exclusive'}});
   if(v.copy_places){const targets=sources().need_targets.filter(t=>live(t)&&selected.some(n=>n.id===t.need_id)).map(t=>t.placement_id),places=sources().placement_places.filter(l=>live(l)&&targets.includes(l.placement_id)&&l.selection==='chosen'),seen=new Set();for(const l of places){const k=l.role+':'+l.place_id+':'+l.label_snapshot;if(seen.has(k))continue;seen.add(k);c.push({key:'place'+seen.size,type:'set_service_place',expected_version:0,service_id:ref('service','service'),data:{place_id:l.place_id,role:l.role,label_snapshot:l.label_snapshot}});}}
   if(v.complete)c.push({key:'complete',type:'set_task_state',id:taskId,expected_version:row('items',taskId).version,state:'done'});
   return c;
  },taskId?'item:'+taskId:null);
 }
 const sectionNeeds=needs=>needs.length?'<fieldset><legend>Какие потребности обеспечивает</legend>'+needs.map(n=>check('need_'+n.id,n.label)).join('')+'</fieldset>':'';
 async function handle(action,id='',draftTime=null){
  if(action==='new')return edit('Новая запись',newItemFields(getUsers(),options('places'),model().trip?.timezone||'Asia/Taipei'),createItemCommands);
  if(action==='edit-item'){
   let base=row('items',id),requiresReview=false;
   const after=getReturn?.()||'item:'+id;
   const title=base.kind==='transport'?'Изменить переезд':'Название и заметка';
   const f=showForm(title,form(metadataFields(base,getUsers(),{assignee:base.kind==='task'}),'Сохранить',{cancel:true}),async f=>{
    const data=editedMetadata(base,values(f));
    if(!Object.keys(data).length)throw Error('Изменений нет.');
    const refreshForm=fresh=>{
     const next=byId(fresh.sources,'items',id);
     if(!next)return;
     const transport=next.kind==='transport'?parseJson(next.transport_json):null;
     if(transport&&!data.transport){
      f.elements.transport_mode.value=transport.mode;
      for(const field of ['service_number','departure_details','arrival_details'])f.elements[field].value=transport[field]||'';
      f.elements.stops.value=transport.stops?.join('\n')||'';
     }
     for(const el of f.elements){
      if(el.name&&Object.hasOwn(next,el.name)&&!Object.hasOwn(data,el.name))el.value=next[el.name]??'';
     }
     // Closing the comparison must not turn a retry into a silent overwrite.
     if(next.version!==base.version)requiresReview=true;
     base=next;
    };
    await stage(one('edit_item','items',id,{data,expected_version:base.version}),title,after,{refreshForm,requiresReview,direct:data.transport||requiresReview?false:'simple'});
   },{hasChanges:f=>Object.keys(editedMetadata(base,values(f))).length>0});
   f?.addEventListener('change',event=>{
    if(!['priority','assignee_id'].includes(event.target.name))return;
    const keys=Object.keys(editedMetadata(base,values(f)));
    if(keys.length===1&&keys[0]===event.target.name)f.requestSubmit();
   });
   return f;
  }
  if(action==='edit-slot'||action==='edit-advanced-slot'){
   const p=row('placements',id),snapshot=model(),item=row('items',p.item_id);
   const initial=draftTime||p;
   const fixed=snapshot.derived.schedule.constraints.some(c=>c.placement_id===id&&['fixed_start','fixed_interval','date_range'].includes(c.kind));
   const hasPurchase=activeRows(snapshot.sources,'need_targets').some(l=>l.placement_id===id&&purchaseKind(row('needs',l.need_id)?.kind));
   const after=getReturn?.()||'placement:'+id;
   const restriction=groupShiftInEditor?groupRestriction(snapshot.sources,p,ctx.getViewedOption):'';
   const directions=groupShiftInEditor&&!restriction?{forward:'Сдвинуть группу вперёд',backward:'Сдвинуть группу назад'}:{};
   showForm('Время и перенос',form(`<input type="hidden" name="kind" value="${esc(item.kind)}"><p class="muted" data-slot-intro>${restriction||(hasPurchase?'Время изменится в маршруте и в покупке билета. Перед сохранением покажем, что именно меняется.':'Сначала покажем изменения и ограничения.')}</p>`+
    select('operation','Что изменить',{'duration':'Только длительность',single:'Перенести один пункт',...directions,...(hasPurchase?{}:{request:'Запросить перенос с проверкой брони'})},fixed&&!draftTime?(p.starts_at?'duration':hasPurchase?'single':'request'):'single')+
    `<div data-group-help hidden><p>${esc(compactWhen(p))}</p><p class="route-caption" data-group-direction></p></div>`+
    slotFields(initial)+input('duration','Длительность, мин',groupDuration(initial),'number','required min="1" step="1"')),async f=>{
    const v=values(f);
    if(['forward','backward'].includes(v.operation)){
     if(!groupShiftInEditor||restriction)throw Error(restriction||'Выберите доступное действие.');
     const data=groupInput(p,v);
     await stage(one('apply_group_shift','placements',id,{data}),'Групповой перенос',after);
     return;
    }
    const data=v.operation==='duration'?durationSlot(p,Number(v.duration)):slotInput(v);
    if(reviewTicketTime({showForm,stage},snapshot,p,data,after,{manualRoute:true}))return;
    await stage(one(v.operation==='request'?'request_reschedule':'upsert_placement','placements',id,{data,manual_route:true}),'Время и перенос',after);
   },{appearance:{...itemAppearance(snapshot.sources,item,p),label:item.title},hasChanges:f=>timeEdited(p,values(f))});
   return true;
  }
  if(action==='exclude-placement'||action==='include-placement')return stage(one('set_participation','placements',id,{participation:action==='include-placement'?'included':'excluded'}),action==='include-placement'?'Вернуть пункт в маршрут':'Исключить пункт; сохранить брони');
  if(action==='task-state'){
   const reopen=['done','cancelled'].includes(row('items',id).state);
   return stage(one('set_task_state','items',id,{state:reopen?'open':'cancelled'}),
    reopen?'Вернуть в работу':'Отменить задачу','item:'+id,{direct:'simple'});
  }
  if(action==='new-need'||action==='edit-need')return editNeed(action==='edit-need'?id:null,action==='new-need'?id:null);
  if(action==='prepare-need'){
   const n=row('needs',id),result=n.kind==='task_result';
   return edit('Подготовка потребности',input('title','Название задачи','Подготовить: '+n.label)+
    choose('task_id','Или связать существующую задачу','items',t=>live(t)&&t.kind==='task')+
    (taskEditorFeatures.specialLinks?check('as_result','Выполнение задачи само является результатом потребности',result):''),
    v=>[{key:'prepare',type:'ensure_preparation',need_id:id,expected_version:n.version,data:{title:v.title},
     ...(v.task_id?{task_id:v.task_id}:{}),as_result:taskEditorFeatures.specialLinks?Boolean(v.as_result):result}],'need:'+id);
  }
  if(action==='need-lifecycle')return edit('Актуальность потребности',select('lifecycle','Состояние',{active:'Требуется',retired:'Больше не требуется',waived:'Осознанно отказались'},row('needs',id).lifecycle),v=>one('set_need_lifecycle','needs',id,{lifecycle:v.lifecycle}),'need:'+id);
  if(action==='bind-service')return edit('Связать билет / бронь',choose('service_id','Услуга','services')+input('allocated_units','Использовать единиц','','number','min="1"')+select('use_mode','Использование',{exclusive:'Одно использование',shared:'Многоразовое'},'exclusive')+check('verify_place','Проверено: текстовые места совпадают с пунктом (если нет точек)'),v=>[{key:'bind',type:'set_need_service',expected_version:0,need_id:id,service_id:v.service_id,data:{allocated_units:v.allocated_units?Number(v.allocated_units):null,use_mode:v.use_mode,verify_place:Boolean(v.verify_place)}}],'need:'+id);
  if(action==='exchange-unavailable'){
   const request=row('reschedule_requests',id),subjects=exchangeSubjects(sources(),[request]);
   const several=subjects.length>1;
   return edit('Обмен невозможен',
    exchangeSummary(subjects)+(several?
     '<p>Понадобится новая покупка для каждой позиции.</p>':
     '<p>Понадобится купить новый билет. Если со старым билетом ещё нужно разобраться, добавьте отдельную задачу.</p>')+
    check('old_ticket_action',several?'Добавить задачи по старым билетам':'Добавить задачу по старому билету'),v=>
    one('close_reschedule_request','reschedule_requests',id,{outcome:'exchange_unavailable',old_ticket_action:Boolean(v.old_ticket_action)}),
    'placement:'+request.placement_id);
  }
  if(action==='ticket-return'||action==='ticket-unused'){
   const ticket=returnableTicket(model(),id);
   if(!ticket)throw Error('Билет или задача изменились. Откройте задачу заново.');
   const refund=action==='ticket-return';
   const commands=refund?one('set_service_state','services',ticket.id,{state:'cancelled'}):one('set_task_state','items',id,{state:'done'});
   return stage(commands,refund?'Возврат подтверждён':'Оставить без использования','item:'+id,
    {ticketReview:{taskId:id,serviceId:ticket.id}});
  }
  if(action==='complete-variant-purchase'){
   const owner=prepareVariantPurchase(model(),id);
   return stage([...owner.commands,{key:'complete',type:'set_task_state',id:owner.task_id,expected_version:owner.version,state:'done'}],
    'Завершить покупку','variant-purchase:'+id);
  }
  if(action==='complete-purchase'){
   const [needId,taskId]=id.split(':');
   const s=sources();
   const owner=taskId?{commands:purchasesForTask(s,taskId).filter(n=>!n.purchase_task_id&&!assignedPurchase(s,taskId,n.id))
    .flatMap((n,index)=>preparePurchase(s,n.id,taskId,'purchase'+index).commands),task_id:taskId,version:row('items',taskId).version}:preparePurchase(s,needId);
   return stage([...owner.commands,{key:'complete',type:'set_task_state',id:owner.task_id,expected_version:owner.version,state:'done'}],
    'Завершить задачу',getReturn?.()||(taskId?'item:'+taskId:'purchase:'+needId));
  }
  if(action==='record-result-advanced')return createResult(id);
  if(action==='new-booking')return edit('Новая бронь',bookingFields(),v=>[{key:'booking',type:'record_booking',data:bookingInput(v)}]);
  if(action==='edit-booking')return editExisting('Бронь',bookingFields(row('bookings',id)),v=>one('edit_booking','bookings',id,{data:bookingInput(v)}),'booking:'+id);
  if(action==='new-service')return edit('Новая услуга',serviceFields(),v=>[{key:'service',type:'add_service',booking_id:id,data:serviceInput(v)}],'booking:'+id);
  if(action==='edit-service'){
   const old=row('services',id),after=getReturn?.()||'service:'+id;
   if(serviceTitleOnly(sources(),old))return editExisting('Изменить название',
    input('title','Название',old.title,'text','required maxlength="300"')+
    '<p class="route-detail-time" tabindex="0" title="Дата и время меняются в пункте маршрута">'+esc(compactWhen(old,{year:true}))+' · Время меняется в пункте маршрута</p>',
    v=>one('correct_service','services',id,{data:{title:v.title}}),after);
   return editExisting(old.kind==='stay'?'Изменить бронь':'Изменить билет',serviceFields(old),(v,initial)=>{
    const data=serviceCorrection(v,old,initial);
    if(!Object.keys(data).length)throw Error('Изменений нет.');
    const commands=one('correct_service','services',id,{data});
    const links=activeRows(sources(),'need_services').filter(link=>link.service_id===id);
    const link=links.length===1?links[0]:null,need=link?row('needs',link.need_id):null;
    if(link?.use_mode==='exclusive'&&['admission','transport'].includes(need?.kind)&&Object.hasOwn(data,'capacity_units')&&data.capacity_units!==old.capacity_units){
     const allocated_units=data.capacity_units!=null&&need.required_units!=null?Math.min(data.capacity_units,need.required_units):null;
     commands.push({key:'coverage',type:'set_need_service',id:link.id,expected_version:link.version,need_id:link.need_id,service_id:id,data:{allocated_units}});
    }
    return commands;
   },after);
  }
  if(action==='service-state'||action==='correct-service-state'){
   const {state}=row('services',id);
   const current='<p class="route-caption">Сейчас · '+esc(serviceStateLabels[state])+'</p>';
   if(action==='correct-service-state'){
    const options=Object.fromEntries(['confirmed','pending','cancelled'].filter(k=>k!==state).map(k=>[k,serviceStateLabels[k]]));
    return edit('Исправить ошибку',current+select('state','Верный статус',{'':'Выберите…',...options}),
     v=>one('correct_service','services',id,{data:{state:v.state}}),'service:'+id,f=>Boolean(f.elements.state.value));
   }
   const pending=['pending','held'].includes(state);
   const results=(pending?actionButton('service-confirm',id,'Бронь подтверждена','soft','check'):'')+
    (pending||state==='confirmed'?actionButton('service-cancel',id,'Отмена подтверждена','soft','skipped'):'');
   return ctx.showActions('Изменить статус',current+
    (results?'<p>Укажите результат у поставщика. Приложение само не отменяет бронь.</p><div class="route-item-settings-grid">'+results+'</div>':'')+
    '<div class="route-actions">'+actionButton('correct-service-state',id,'Исправить ошибку','quiet','pencil')+'</div>');
  }
  if(action==='service-confirm'||action==='service-cancel')
   return stage(one('set_service_state','services',id,{state:action==='service-confirm'?'confirmed':'cancelled'}),
    'Изменить статус','service:'+id);
  if(action==='replace-service'){
   const old=row('services',id),links=activeRows(sources(),'need_services').filter(l=>l.service_id===id);
   return edit('Услуга обменена','<p>Сначала добавьте новую подтверждённую услугу в бронь. Здесь фиксируется уже выполненный обмен у поставщика. Старые документы и история сохраняются.</p>'+choose('replacement_id','Новая услуга','services',v=>live(v)&&v.id!==id&&v.kind===old.kind&&['confirmed','used'].includes(v.state))+links.map(l=>check('rebind_'+l.id,'Перенести назначение: '+labelFor(sources(),'need',l.need_id))).join(''),v=>{
    const commands=one('replace_service','services',id,{replacement_id:v.replacement_id});
    for(const l of links.filter(l=>v['rebind_'+l.id])){commands.push({key:'release'+commands.length,type:'remove_need_service',id:l.id,expected_version:l.version},{key:'bind'+commands.length,type:'set_need_service',expected_version:0,need_id:l.need_id,service_id:v.replacement_id,data:{allocated_units:l.allocated_units,use_mode:l.use_mode,context_note:l.context_note}});}return commands;
   },'service:'+id);
  }
  if(action==='link-place'||action==='service-place'){
   const placement=action==='link-place',s=sources();
   const kind=placement?row('items',row('placements',id).item_id).kind:row('services',id).kind;
   const roles=kind==='transport'?{departure:'Отправление',arrival:'Прибытие'}:kind==='stay'?{lodging:'Жильё'}:{visit:'Посещение'};
   const linked=placement?activeRows(s,'placement_places').filter(l=>l.placement_id===id&&l.selection==='chosen'):
    activeRows(s,'service_places').filter(l=>l.service_id===id);
   const occupied=new Set(linked.map(l=>l.role).filter(r=>['lodging','departure','arrival'].includes(r)));
   // A route placement allows candidates. A booking has a single place per endpoint.
   const available=Object.keys(roles).filter(r=>!occupied.has(r));
   const restricted=!placement&&occupied.size>0;
   const hint=restricted?'<p class="route-caption">В брони уже есть место · '+[...occupied].map(r=>roles[r]).join(', ')+'</p>':'';
   if(restricted)for(const r of occupied)delete roles[r];
   const role=available[0]||Object.keys(roles)[0]||'reference';
   return edit('Связать место',hint+choose('place_id','Место на карте','places')+input('label_snapshot','Или название, если точки пока нет','','text','maxlength="300"')+
    select('role','Роль',{...roles,reference:'Справочно'},role)+
    (placement?select('selection','Выбор',{chosen:'Выбрано',candidate:'Кандидат'},occupied.has(role)?'candidate':'chosen'):''),v=>{
     const label=v.label_snapshot.trim()||row('places',v.place_id)?.name;
     if(!label)throw Error('Выберите место на карте или введите название.');
     if(v.selection==='chosen'&&occupied.has(v.role))throw Error('Для этой роли уже выбрано место. Добавьте кандидата или уберите прежнюю связь.');
     return [{key:'place',type:placement?'link_place':'set_service_place',expected_version:0,...(placement?{placement_id:id}:{service_id:id}),
      data:{place_id:v.place_id||null,role:v.role,label_snapshot:label,...(placement?{selection:v.selection}:{})}}];
    },(placement?'placement:':'service:')+id);
  }
  if(action==='unlink-place')return stage(one('unlink_place','placement_places',id),'Убрать связь с местом');
  if(action==='unlink-domain'){const [collection,linkId]=id.split(':'),types={need_tasks:'need_task',need_targets:'need_target',need_services:'need_service',task_prerequisites:'prerequisite',need_task_results:'task_result',service_tasks:'service_task',need_decision_results:'decision_result',decision_prerequisites:'decision_prerequisite'};if(types[collection])return stage(one('remove_'+types[collection],collection,linkId),'Убрать связь; сохранить записи');}
  if((action==='task-scope'&&taskEditorFeatures.manualScope)||action==='need-scope'){
   const task=action==='task-scope',r=row(task?'items':'needs',id);
   const scopes={'':'Выберите…',...preparationOptions(sources()).scopes};
   return edit('Область подготовки',select('scope_id','Область',scopes,task?r.activation_scope_id:r.scope_id)+
    (task?select('activation','Когда задача применима',activationLabels,r.task_activation):''),v=>{
     if(!v.scope_id)throw Error('Выберите область подготовки.');
     return [...one(task?'set_task_scope':'set_need_scope',task?'items':'needs',id,{scope_id:v.scope_id}),
      ...(task?[{key:'activation',type:'set_task_activation',id,expected_version:r.version,activation:v.activation}]:[])];
    },(task?'item:':'need:')+id);
  }
  if(action==='time-constraint')return edit('Закрепить время',constraintFields(row('placements',id)),v=>[
   {key:'constraint',type:'set_time_constraint',placement_id:id,expected_version:0,
    data:{kind:v.constraint_kind,values:constraintValues(v),source_url:v.source_url||null}}
  ],'placement:'+id);
  if(action==='remove-time-constraint')return stage(one('remove_time_constraint','constraints',id),'Убрать закрепление','placement:'+row('constraints',id).placement_id);
  if(action==='remove-time-link')return stage(one('remove_time_link','time_links',id),'Убрать временную связь');
  if(action==='reset-transition')return stage(one('remove_transition_override','transition_overrides',id),'Вернуть запас по прямой дистанции');
  if(action==='time-link'){
   const s=sources(),from=row('placements',id);
   const targets=activeRows(s,'placements').filter(p=>p.id!==id&&compatibleScopes(s,from.scope_id,p.scope_id));
   const labels=Object.fromEntries(targets.map(p=>{
    const variant=row('scopes',p.scope_id)?.option_id;
    return [p.id,[labelFor(s,'placements',p.id),variant&&labelFor(s,'option',variant),compactWhen(p,{year:true})].filter(Boolean).join(' · ')];
   }));
   return edit('Временная связь',select('to_placement_id','Какой пункт должен идти после этого',{'':'Выберите…',...labels})+
    input('minimum_minutes','Минимум между окончанием и началом, мин',0,'number','required min="0"'),v=>{
     if(!v.to_placement_id)throw Error('Выберите следующий пункт.');
     return [{key:'link',type:'set_time_link',from_placement_id:id,to_placement_id:v.to_placement_id,expected_version:0,data:{minimum_minutes:Number(v.minimum_minutes)}}];
    },'placement:'+id);
  }
  if(action==='task-links'||action==='need-links'){
   const task=action==='task-links',simple=task&&!taskEditorFeatures.specialLinks;
   const required=task?choose('required_task_id',simple?'Зависит от задачи':'Требуемая задача','items',t=>live(t)&&t.kind==='task'&&t.id!==id):'';
   const results=task&&!simple?options('needs',n=>live(n)&&n.kind==='task_result'):{};
   let fields=required;
   if(!simple){
    const relations=task?{prerequisite:'Зависит от задачи',decision_prerequisite:'Зависит от решения',task_result:'Результат для потребности'}:
     {target:'Ещё один пункт',decision_result:'Результат решения'};
    fields=select('relation','Вид связи',relations)+(task?
     required+select('need_id','Потребность',{'':Object.keys(results).length?'Выберите…':'Нет подходящих потребностей',...results}):
     choose('placement_id','Пункт','placements'))+
     select('decision_id','Выбор в маршруте',{'':'Выберите…',...preparationOptions(sources()).decisions})+
     select('required_option_id','Конкретный вариант (необязательно)',{'':'Любой вариант'});
   }
   return edit(task?'Зависимости подготовки':'Связи потребности',fields,v=>{
     const relation=simple?'prerequisite':v.relation;
     const link={key:'link',type:relation==='target'?'set_need_target':'set_'+relation,expected_version:0,
      ...(task?{task_id:id}:{need_id:id})};
     if(relation==='prerequisite'){
      if(!v.required_task_id)throw Error('Выберите задачу, от которой зависит эта.');
      return [{...link,required_task_id:v.required_task_id,data:{}}];
     }
     if(relation==='task_result'){
      if(!v.need_id)throw Error(Object.keys(results).length?'Выберите потребность.':'В плане нет потребностей, которые закрываются выполнением задачи.');
      return [{...link,need_id:v.need_id,data:{}}];
     }
     if(relation==='target'){
      if(!v.placement_id)throw Error('Выберите пункт маршрута.');
      return [{...link,placement_id:v.placement_id,data:{}}];
     }
     if(!v.decision_id)throw Error('Укажите, от какого выбора зависит подготовка.');
     if(v.required_option_id&&row('options',v.required_option_id)?.item_id!==v.decision_id)throw Error('Выберите вариант из этого выбора.');
     return [{...link,decision_id:v.decision_id,required_option_id:v.required_option_id||null}];
    },(task?'item:':'need:')+id);
  }
  if(action==='service-links')return edit('Работа с бронью',choose('task_id','Задача','items',t=>live(t)&&t.kind==='task')+select('action','Что сделать',{review:'Проверить',exchange:'Обменять',cancel:'Отменить'},'review'),v=>[{key:'link',type:'set_service_task',expected_version:0,task_id:v.task_id,service_id:id,data:{action:v.action}}],'service:'+id);
  if(action==='new-deadline'||action==='edit-deadline'){
   const old=action==='edit-deadline'?row('deadlines',id):{};
   const [owner,value]=old.id?[old.task_id?'task_id':'service_id',old.task_id||old.service_id]:id.split(':');
   const task=owner==='task_id',zone=old.timezone||'Asia/Taipei';
   const rules=task?activeRows(sources(),'deadline_rules').filter(r=>r.task_id===value):[],rule=rules[0];
   const [day,time]=localInput(old.at,zone).split('T');
   const type=task?select('mode','Как задать срок',{manual:'Вручную',relative:'Относительно пункта'},old.mode||'manual'):
    old.id?'':select('kind','Тип срока',Object.fromEntries(Object.entries(deadlineLabels).filter(([k])=>k!=='target')),'cancel_by');
   const date=input('local_date','Дата',day||old.local_date,'date')+
    input('deadline_time','Время (необязательно)',time,'text','inputmode="numeric" placeholder="ЧЧ:ММ"');
   const relative=task?select('anchor_placement_id','Пункт маршрута',{'':'Выберите…',
    ...Object.fromEntries(activeRows(sources(),'placements').map(p=>[p.id,labelFor(sources(),'placement',p.id)+' · '+compactWhen(p)]))},rule?.anchor_placement_id||'')+
    select('anchor','От чего считать',{start:'Начало',end:'Окончание'},rule?.anchor||'start')+
    select('offset_unit','Единица смещения',{days:'Календарные дни',minutes:'Минуты'},rule?.offset_minutes!=null?'minutes':'days')+
    input('offset_value','Смещение (минус — заранее)',rule?.offset_minutes??rule?.offset_days??-7,'number','step="1"')+
    (rule?'<p class="muted" data-deadline-help>Остальные привязки сохранятся. Используется самый ранний срок. Убрать привязку можно в задаче.</p>':''):'';
   const timezone=`<label>Часовой пояс<select name="timezone" class="ui-field ui-field--soft" required>${zoneOptions([{zone}],esc,zone)}</select></label>`;
   return edit(old.id?'Изменить срок':'Добавить срок',type+date+relative+timezone+area('note','Примечание',old.note)+input('source_url','Ссылка на источник',old.source_url,'url'),v=>{
    const mode=task?v.mode:null,manual=mode!=='relative';
    if(manual&&!v.local_date)throw Error('Укажите дату срока в формате ДД.ММ.ГГГГ.');
    const clock=v.deadline_time?.trim().replace(/^(\d{2})(\d{2})$/,'$1:$2');
    if(manual&&clock&&!validClock(clock))throw Error('Укажите время в формате ЧЧ:ММ или оставьте поле пустым.');
    const unchanged=old.at&&v.local_date===day&&clock===time&&zone===v.timezone;
    const at=manual&&clock?(unchanged?old.at:instantInput(v.local_date+'T'+clock,v.timezone)):null;
    const c=[{key:'deadline',type:'set_deadline',...(old.id?{id:old.id}:{}),expected_version:old.version||0,
     data:{task_id:task?value:null,service_id:task?null:value,kind:old.kind||(task?'target':v.kind),mode,at,
      local_date:manual&&!at?v.local_date:null,timezone:v.timezone,origin:old.origin||(task?'manual':'provider'),note:v.note,source_url:v.source_url||null}}];
    if(mode==='relative'){
     if(!v.anchor_placement_id)throw Error('Выберите пункт маршрута для расчёта срока.');
     if(!v.offset_value||!Number.isSafeInteger(Number(v.offset_value)))throw Error('Укажите смещение целым числом.');
     const matching=rules.filter(r=>r.anchor_placement_id===v.anchor_placement_id);
     if(matching.length>1)throw Error('У этого пункта несколько правил срока. Сначала уточните их в карточке задачи.');
     const r=matching[0];
     c.push({key:'rule',type:'set_deadline_rule',...(r?{id:r.id}:{}),expected_version:r?.version||0,task_id:value,anchor_placement_id:v.anchor_placement_id,
      data:{anchor:v.anchor,offset_days:v.offset_unit==='days'?Number(v.offset_value):null,offset_minutes:v.offset_unit==='minutes'?Number(v.offset_value):null,rule_timezone:v.timezone,enabled:1}});
    }else c.push(...removeRules(rules));
    return c;
   },task?'item:'+value:'service:'+value);
  }
  if(action==='remove-deadline-rule')return stage(one('remove_deadline_rule','deadline_rules',id),'Убрать относительный срок');
  if(action==='remove-deadline'){
   const deadline=row('deadlines',id);
   const rules=deadline.task_id?activeRows(sources(),'deadline_rules').filter(r=>r.task_id===deadline.task_id):[];
   return stage([...removeRules(rules),...one('remove_deadline','deadlines',id)],'Убрать срок',deadline.task_id?'item:'+deadline.task_id:'service:'+deadline.service_id);
  }
  if(action==='transition'){
   const [from,to]=id.split(':'),t=model().derived.schedule.transitions.find(t=>t.from_placement_id===from&&t.to_placement_id===to),old=t?.override_id?row('transition_overrides',t.override_id):null;
   return edit('Запас на переход','<p>По прямой дистанции нельзя определить длительность дороги. Проверьте маршрут. Обязательное время регистрации и условия билетов сохраняются.</p>'+select('mode','Запас',{accepted:'Принять предложенный запас',manual:'Задать вручную',disabled:'Не учитывать запас на дорогу'},t?.mode==='auto'?'accepted':t?.mode||'accepted')+input('minutes','Минуты',t?.movement_minutes??15,'number','min="0"')+check('route_checked','Я проверил маршрут',!t?.approximate),v=>[{key:'transition',type:'set_transition_override',...(old?{id:old.id}:{}),expected_version:old?.version||0,from_placement_id:from,to_placement_id:to,data:{mode:v.mode,...(v.mode==='manual'?{minutes:Number(v.minutes)}:{}),route_checked:Boolean(v.route_checked)}}],'placement:'+from);
  }
  if(action==='working'){
   const [decision,option]=id.split(':');
   return stage(one('choose_working','decisions',decision,{option_id:option}),'Изменить рабочий вариант','route-decision:'+decision);
  }
  if(action==='accept')return stage(one('accept_decision','decisions',id),'Утвердить рабочий вариант','route-decision:'+id);
  if(action==='reopen')return stage(one('reopen_decision','decisions',id),'Пересмотреть решение','route-decision:'+id);
  if(['new-document','replace-attachment','rename-attachment','remove-attachment'].includes(action))return editAttachment(action,id);
  if(action==='split-service')return split(id);
  return false;
 }
 function split(id){
  const v=row('services',id),mode=v.kind==='stay'?'nights':v.kind==='transport'&&v.validity==='exact_interval'?'segments':'capacity',links=activeRows(sources(),'booking_documents').filter(l=>l.service_id===id),needs=activeRows(sources(),'need_services').filter(l=>l.service_id===id);
  edit('Разделить услугу','<p>Две части сохраняют исходные ночи или общее количество. Отметьте документы и потребности каждой части явно. Исходная услуга останется в истории.</p>'+select('mode','Разделить',{...(v.kind==='stay'?{nights:'По ночам'}:{}),...(v.capacity_units?{capacity:'По количеству'}:{}),...(v.kind==='transport'&&v.validity==='exact_interval'?{segments:'По участкам переезда'}:{})},mode)+input('split_date','Дата разделения ночей','','date')+input('first_units','Количество в первой части',1,'number','min="1"')+input('connection_arrival','Прибытие в точку пересадки','','datetime-local')+input('connection_departure','Отправление из точки пересадки','','datetime-local')+zoneField('connection_timezone','Пояс пересадки',v.start_timezone||'Asia/Taipei')+choose('connection_place','Точка пересадки','places')+([0,1].map(i=>`<fieldset><legend>Часть ${i+1}</legend>${links.map(l=>check('doc'+i+'_'+l.document_id,labelFor(sources(),'document',l.document_id))).join('')}${needs.map(l=>check('need'+i+'_'+l.need_id,labelFor(sources(),'need',l.need_id))+input('units'+i+'_'+l.need_id,'Использовать единиц',l.allocated_units??'','number','min="1"')).join('')}</fieldset>`).join('')),data=>{
   const mode=data.mode,ends=activeRows(sources(),'service_places').filter(l=>l.service_id===id),endpoint=role=>ends.find(l=>l.role===role)?.place_id;
   if(mode==='segments'&&(!endpoint('departure')||!endpoint('arrival')))throw Error('Сначала свяжите с услугой точки отправления и прибытия.');
   const parts=[0,1].map(i=>({... (mode==='nights'?{date_start:i?data.split_date:v.date_start,date_end:i?v.date_end:data.split_date}:mode==='capacity'?{capacity_units:i?v.capacity_units-Number(data.first_units):Number(data.first_units)}:{starts_at:i?instantInput(data.connection_departure,data.connection_timezone):v.starts_at,ends_at:i?v.ends_at:instantInput(data.connection_arrival,data.connection_timezone),start_timezone:i?data.connection_timezone:v.start_timezone,end_timezone:i?v.end_timezone:data.connection_timezone,places:[{role:'departure',place_id:i?data.connection_place:endpoint('departure')},{role:'arrival',place_id:i?endpoint('arrival'):data.connection_place}]}),document_ids:links.filter(l=>data['doc'+i+'_'+l.document_id]).map(l=>l.document_id),allocations:needs.filter(l=>data['need'+i+'_'+l.need_id]).map(l=>({need_id:l.need_id,allocated_units:data['units'+i+'_'+l.need_id]?Number(data['units'+i+'_'+l.need_id]):null,use_mode:l.use_mode,context_note:l.context_note}))}));
   return one('split_service','services',id,{mode,parts});
  },'booking:'+v.booking_id);
 }
 return {handle};
}
