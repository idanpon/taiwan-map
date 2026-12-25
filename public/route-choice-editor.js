import {escapeHtml as esc} from './client-runtime.js';
import {compactWhen} from './route-time.js';
import {btn} from './route-planning-view.js';
import {byId,activeRows,choiceContents,itineraryOrder,instantInput,localInput,slotInput,routeDateSource,isExcludedPlacement} from './route-planning-model.js';
import {routeOptionName,routeOptions} from './planning-presentation.js';
import {itemAppearance,routeIssueList} from './route-ui.js';
import {input,form,values,check,formPreview} from './route-planning-forms.js';
import {variantTargetList} from './route-variant-targets.js';
import {addRouteOptionCommands,routeInterval,routeChoiceContext,moveRouteCommands,newChoiceCommands} from './route-choice-actions.js';
import {ticketTimeReviewFields,ticketTimeCommands,initTicketTimeReview} from './route-ticket-timing.js';
import {openStayEditor} from './route-stay-editor.js';
import {civil,validClock} from './trip-timezones.js';

const optionLimit=10;
const hasTimes=p=>Boolean(p?.starts_at&&p.ends_at);
const routeItem=(s,p)=>byId(s,'items',p.item_id);
const isEditable=item=>item&&!['done','cancelled'].includes(item.state);
const contains=(a,b)=>a&&b&&a.start<=b.start&&a.end>=b.end;
const intersects=(a,b)=>a&&b&&a.start<b.end&&b.start<a.end;
const warningRows=rows=>rows.map(r=>r.checkout?{title:r.range+' · '+r.title}:{title:r.title,when:r.range});
function timeProblem({day,start,duration}){
 if(!day)return 'Укажите дату';
 if(!validClock(start))return 'Укажите время в формате ЧЧ:ММ';
 if(!Number.isInteger(Number(duration))||duration<1||duration>1440)return 'Укажите длительность от 1 до 1440 минут';
}

export function createRouteChoiceEditor({getModel,show,showForm,stage,getViewedOption,getReturn,getDay}){
 function optionsView(id){
  const s=getModel().sources,decision=byId(s,'decisions',id),options=routeOptions(s,id);
  if(!decision||decision.resolution==='accepted')return;
  const {sharedIds:shared,common}=choiceContents(s,id);
  const entries=options.map((option,i)=>{
   const scope=activeRows(s,'scopes').find(sc=>sc.option_id===option.id);
   const rows=activeRows(s,'placements').filter(p=>p.scope_id===scope?.id&&p.participation==='included'&&!shared?.has(p.item_id));
   const working=option.id===decision.working_option_id;
   const description=working?'Рабочий вариант':rows.length?rows.sort(itineraryOrder).map(p=>routeItem(s,p)?.title).filter(Boolean).join(', '):
    common.length?'Только общие пункты':'Пока пусто';
   return `<div class="route-composition-row"><div><strong>${routeOptionName(i+1)}</strong><small>${esc(description)}</small></div>
    ${working||options.length<2?'':btn('remove-route-option',option.id,'Убрать','quiet','close')}</div>`;
  }).join('');
  show('Состав вариантов',`<div class="route-composition-list">${entries}</div><div class="route-target-create">
   ${options.length<optionLimit?btn('add-route-option',id,'Добавить вариант','quiet','plus'):'<button class="ui-button ui-button--quiet route-button" disabled>Добавить вариант</button><p class="route-caption">В одном выборе может быть не больше 10 вариантов.</p>'}</div>`);
 }
 function selectedTime(p,v){
  const zone=p.start_timezone||'Asia/Taipei',endZone=p.end_timezone||zone,duration=Number(v.duration);
  const starts_at=instantInput(v.day+'T'+v.start,zone),ends_at=new Date(Date.parse(starts_at)+duration*60000).toISOString();
  return {...slotInput({precision:p.precision==='approximate'?'approximate':'exact',starts_at:v.day+'T'+v.start,
   start_timezone:zone,end_timezone:endZone}),ends_at,date_end:civil(ends_at,endZone).day,intended_duration_minutes:duration};
 }
 function openTime(p,mode,{sourceVariant,sourceWorking}){
  const model=getModel(),s=model.sources,item=routeItem(s,p),from=localInput(p.starts_at,p.start_timezone).split('T');
  const duration=hasTimes(p)?Math.round((Date.parse(p.ends_at)-Date.parse(p.starts_at))/60000):p.intended_duration_minutes||60;
  const name=mode==='copy'?'Добавить в другие варианты':mode==='restore'?'Вернуть в маршрут':'Изменить время';
  const returnTo=getReturn?.();
  let review=null,reviewTime='',lastPreview='';

  const original=routeChoiceContext(model,p,p,mode);
  const common=original.owner?.sharedIds.has(p.item_id)||!original.owner&&original.target&&contains(original.target.range,original.range)&&!original.options.some(o=>o.conflict);
  const originalChoiceId=(original.owner||original.target)?.decision.id;
  const plainMove=mode==='move'&&!originalChoiceId&&!original.outside.length;
  const timeChanged=fields=>fields.day!==from[0]||fields.start!==from[1]||Number(fields.duration)!==duration;
  let currentContext,chosen=new Set(),selectionKey='',selectionInitialized=false,added=false,detach=false,detachSet=false,create=false,all=Boolean(common);
  const dateSource=sourceVariant?`<p class="route-caption">Дата и время из ${sourceWorking?'рабочего ':''}варианта ${sourceVariant}</p>`:'';
  const excluded=mode==='move'&&isExcludedPlacement(model,p)?'<p class="route-caption">После изменения времени пункт останется вне маршрута.</p>':'';
  const renderFields=`${excluded}${dateSource}<div class="form-columns">${input('day','Дата',from[0]||p.date_start,'date')}${input('start','Начало',from[1]||'09:00','text','inputmode="numeric" placeholder="ЧЧ:ММ" required')}</div>
   ${input('duration','Длительность, мин',duration,'number','min="1" max="1440" required')}
   ${item.kind==='transport'?'<p class="route-caption" data-transport-time hidden></p>':''}
   <div class="route-time-preview"><p class="route-caption" data-time-pending role="status" hidden>Укажите дату, время и длительность</p>
    <div class="route-time-results">${common&&mode==='move'?check('all_variants','Перенести во всех вариантах',true):''}<div data-route-choice-fit></div><div data-route-choice-tickets></div></div>
   </div>
   ${mode==='move'?'<div class="route-actions">'+btn('edit-advanced-slot',p.id,'Другие настройки времени','quiet','clock')+'</div>':''}`;
  const f=showForm(name,form(renderFields,mode==='restore'?'Вернуть в маршрут':'Сохранить',{cancel:true}),async fields=>{
   sync();
   if(!currentContext?.data||currentContext.blocking.length)throw Error('Укажите допустимую дату и время.');
   const {data,owner,target,options,replacing,outside,canDetach,showTargets,keepCommon,splitCommon}=currentContext;
   const assigned=options.filter(o=>chosen.has(o.id)&&!o.conflict&&!o.existing).map(o=>o.id);
   const ownerOpen=Boolean(owner);
   const rawOwner=item.route_owner_decision_id;
   const withNew=added&&options.length<optionLimit;
   const differentChoice=Boolean(owner&&target&&owner!==target);
   const inRoot=(!ownerOpen||mode==='restore')&&mode!=='copy';
   if((mode==='copy'||showTargets)&&!assigned.length&&!withNew)throw Error('Выберите хотя бы один доступный вариант.');
   const createWith=create&&inRoot&&!target?outside.map(r=>r.id):[];
   if(inRoot&&outside.length&&!target&&!createWith.length)throw Error('Выберите другое время или создайте выбор.');
   if(ownerOpen&&mode==='move'&&!differentChoice&&!detach&&outside.length)throw Error('Подберите время без пересечения с общим пунктом.');
   const sharedOptionIds=splitCommon?target.options.map(o=>o.id):[];
   const destinationIds=keepCommon?[]:assigned;
   const currentOption=byId(s,'scopes',p.scope_id)?.option_id;
   if(ownerOpen&&mode==='move'&&!detach&&!differentChoice&&
    (all?options.some(o=>o.conflict):options.find(o=>o.id===currentOption)?.conflict))throw Error('Укажите свободное время.');

   let commands=moveRouteCommands(model,p,data,{decisionId:target?.decision.id,optionIds:destinationIds,
    detach:(canDetach&&detach)||(mode==='restore'&&Boolean(rawOwner)&&!target),createWith,
    addOption:withNew,replace:replacing,sharedOptionIds,restore:mode==='restore',copy:mode==='copy',all:all&&ownerOpen&&mode==='move'&&!differentChoice});
   if(review)commands=commands.flatMap(c=>c.type==='upsert_placement'?
    ticketTimeCommands(s,p,data,review.tickets,values(fields),review.purchases,{placementId:c.id,expectedVersion:c.expected_version,manualRoute:true,key:c.key}):[c]);
   const after=mode==='restore'?null:returnTo||'placement:'+p.id;
   const destination=canDetach&&detach?'в общую ленту':
    differentChoice?'в другой выбор':createWith.length||showTargets&&mode!=='copy'?'в выбор маршрута':'';
   const notice=destination?{message:item.title+' · перенесено '+destination,day:data.date_start}:null;
   await stage(commands,name,after,{direct:!createWith.length,notice});
  },mode==='restore'?{appearance:{...itemAppearance(s,item,p),label:item.title}}:plainMove?{hasChanges:f=>timeChanged(values(f))}:{});
  function sync(){
   const fields=values(f),problem=timeProblem(fields);
   let data;
   if(!problem){
    try{data=selectedTime(p,fields);}catch{data=null;}
   }
   const submit=f.querySelector('[type=submit]'),fit=f.querySelector('[data-route-choice-fit]');
   const pending=f.querySelector('[data-time-pending]');
   pending.hidden=Boolean(data);
   const schedule=f.querySelector('[data-transport-time]');
   if(schedule){
    schedule.hidden=!data;
    schedule.textContent=data?compactWhen(data):'';
   }
   if(!data){
    pending.textContent=problem||'Проверьте местное время';
    currentContext=null;submit.disabled=true;return;
   }
   const context=routeChoiceContext(model,p,data,mode),{owner,target,options,replacing,outside,newShared,blocking,canDetach,range}=context;
   const id=target?.decision.id;
   const scopeToggle=f.elements.all_variants;
   const sameCommonChoice=Boolean(scopeToggle&&id&&id===originalChoiceId&&!replacing.length);
   if(scopeToggle)scopeToggle.closest('label').hidden=!sameCommonChoice;
   all=sameCommonChoice&&scopeToggle.checked;
   const splitCommon=sameCommonChoice&&!owner&&!all;
   const showTargets=Boolean(target&&(!owner||owner!==target||mode!=='move')&&!all);
   const keyForTargets=showTargets?JSON.stringify([id,splitCommon,replacing.map(q=>q.id)]):'';
   if(keyForTargets!==selectionKey){
    chosen.clear();added=false;selectionInitialized=false;selectionKey=keyForTargets;
   }
   const valid=options.filter(o=>!o.existing&&!o.conflict);
   chosen=new Set(valid.filter(o=>chosen.has(o.id)).map(o=>o.id));
   if(showTargets&&!blocking.length&&!selectionInitialized&&valid.length){
    if(splitCommon){
     const opened=options.find(o=>o.id===getViewedOption(id))||options.find(o=>o.working)||options[0];
     if(valid.includes(opened))chosen.add(opened.id);
    }else if(!replacing.length)chosen=new Set(valid.map(o=>o.id));
    selectionInitialized=true;
   }
   const showDetach=Boolean(canDetach&&mode==='move'&&context.range&&original.range&&
    (context.range.start!==original.range.start||context.range.end!==original.range.end));
   if(showDetach&&!detachSet){
    detach=Boolean(original.owner?.members.some(other=>other.item_id!==p.item_id&&
     intersects(original.range,routeInterval(other,routeItem(s,other)?.kind)))||original.outside.length);
    detachSet=true;
   }else if(!showDetach){detach=false;detachSet=false;}
   const createChoice=!target&&(!owner||mode==='restore')&&outside.length>0;
   if(!createChoice)create=false;
   const replaceText=replacing.map(q=>'«'+routeItem(s,q).title+'»').join(', ');
   const rows=options.map(o=>({...o,hint:!o.conflict&&replaceText?(chosen.has(o.id)?'Будет заменён пункт '+replaceText:'Останется '+replaceText):undefined}));
   const insideEntries=(Boolean(owner&&owner===target)||common&&all)&&mode==='move'&&!detach&&options.filter(o=>o.conflict&&(all||byId(s,'scopes',p.scope_id)?.option_id===o.id))||[];
   const newConflict=outside.some(o=>!replacing.some(q=>q.id===o.id))||
    options.some(o=>o.conflict&&target?.sharedIds.has(byId(s,'placements',o.conflict.id)?.item_id));
   if(newConflict)added=false;
   const makeNew=showTargets&&mode!=='copy'?{
    reason:options.length>=optionLimit?'Достигнут предел в 10 вариантов':newConflict?'В это время уже стоит общий пункт':null,
    option:added?{id:'new',number:options.length+1,draft:true}:null
   }:null;
   const selected=new Set([...chosen,...(added?['new']:[])]);
   const canKeepCommon=showTargets&&mode!=='copy'&&!owner&&!splitCommon&&!replacing.length&&
    valid.length===options.length&&contains(target.range,range);
   const keepCommon=canKeepCommon&&!added&&chosen.size===options.length;
   // Only collapse identical blockers. Distinct conflicts and an available new option need the full picker.
   const first=options[0]?.conflict;
   const commonBlock=showTargets&&newConflict&&first&&options.every(o=>!o.existing&&o.conflict?.id===first.id);
   const hint=!selected.size&&valid.length?'Выберите хотя бы один вариант.':
    !valid.length?(makeNew&&!makeNew.reason?'Можно добавить новый вариант.':'Нет доступных вариантов.'):
    canKeepCommon?'Если выбраны все, пункт останется общим.':valid.length===1?'Доступен один вариант.':'Можно выбрать несколько.';
   const controls=blocking.length||commonBlock?'':
    (showTargets?variantTargetList(rows,selected,hint,
     {restore:mode==='restore',create:makeNew}):'')+
    (showDetach?check('detach','Вынести из выбора',detach):'')+
    (createChoice?check('create_choice','Создать выбор',create):'');
   const messages=blocking.length?routeIssueList('Это время попадает сразу в две карточки выбора',blocking,{blocking:true}):
    commonBlock?routeIssueList('Все варианты заняты',warningRows([first]),{blocking:true,description:'Выберите другое время.'}):
    (insideEntries.length?routeIssueList('В это время уже запланировано',warningRows([...new Map(insideEntries.map(o=>[o.conflict.id,o.conflict])).values()]),{blocking:true}):'')+
    (detach?'':routeIssueList(newShared.length===1?'Войдёт во все варианты':'Войдут во все варианты',warningRows(newShared)))+
    (replacing.length?routeIssueList('В отмеченных вариантах заменятся пункты',warningRows(outside.filter(o=>replacing.some(q=>q.id===o.id)))):'')+
    (showTargets&&options.some(o=>o.conflict)&&!replacing.length&&mode!=='copy'?'<p class="route-issue">В это время есть пересечения с пунктами выбора.</p>':'')+
    (createChoice?routeIssueList('В это время уже запланировано',warningRows(outside),{
     description:create?'Эти пункты останутся в рабочем варианте. «'+item.title+'» попадёт во второй вариант.':'Выберите другое время или создайте выбор.'
    }):'');
   const preview=formPreview({controls,messages});
   if(preview!==lastPreview){
    const focused=document.activeElement?.matches('[data-route-choice-fit] input')?document.activeElement:null;
    fit.innerHTML=preview;
    lastPreview=preview;
    if(focused)[...fit.querySelectorAll('input')].find(e=>e.name===focused.name&&e.value===focused.value)?.focus({preventScroll:true});
   }
   currentContext={...context,data,showTargets,keepCommon,splitCommon};
   submit.disabled=Boolean(plainMove&&!timeChanged(fields)||blocking.length||insideEntries.length||createChoice&&!create||(mode==='copy'||showTargets)&&!selected.size);

   const key=data.starts_at+'/'+data.ends_at;
   if(key!==reviewTime){
    reviewTime=key;
    review=ticketTimeReviewFields(model,p,data);
    const region=f.querySelector('[data-route-choice-tickets]');
    region.innerHTML=review?.html||'';
    for(const el of region.querySelectorAll('select[name^="purchase_"]'))el.required=true;
   }
  }
  f.addEventListener('input',e=>{if(!e.target.closest('[data-route-choice-fit]'))sync();});
  f.addEventListener('change',e=>{
   const field=e.target;
   if(field.name==='target_option'){
    if(field.value==='new')added=field.checked;
    else if(field.checked)chosen.add(field.value);
    else chosen.delete(field.value);
   }else if(field.name==='detach'){detach=field.checked;detachSet=true;}
   else if(field.name==='create_choice')create=field.checked;
   sync();
  });
  f.addEventListener('click',e=>{
   const button=e.target.closest('[data-route-action=stage-target-option]');
   if(!button)return;
   e.stopPropagation();added=true;sync();f.querySelector('[name=target_option][value=new]')?.focus();
  });
  initTicketTimeReview(f);
  sync();
 }
 function handle(action,id,routeContext={}){
  const model=getModel(),s=model.sources,p=byId(s,'placements',id);
  if(action==='route-composition'){optionsView(id);return true;}
  if(action==='add-route-option'){
   if(routeOptions(s,id).length>=optionLimit)throw Error('В одном выборе может быть не больше 10 вариантов.');
   return stage(addRouteOptionCommands(s,id),'Добавить вариант','route-decision:'+id);
  }
  if(action==='remove-route-option'){
   const option=byId(s,'options',id),decision=byId(s,'decisions',option.item_id);
   if(decision.working_option_id===id)throw Error('Сначала выберите другой рабочий вариант.');
   return stage([{key:'option',type:'archive_option',id,expected_version:option.version}],
    'Убрать '+routeOptionName(routeOptions(s,decision.id).findIndex(o=>o.id===id)+1).toLowerCase(),'route-decision:'+decision.id);
  }
  if(action==='working'){
   const [decision,option_id]=id.split(':'),d=byId(s,'decisions',decision);
   const scope=activeRows(s,'scopes').find(sc=>sc.option_id===option_id);
   const {sharedIds:shared,common}=choiceContents(s,decision);
   const empty=!activeRows(s,'placements').some(q=>q.scope_id===scope?.id&&q.participation==='included'&&!shared?.has(q.item_id));
   return stage([{key:'working',type:'choose_working',id:decision,option_id,expected_version:d.version,manual_route:true,...(empty?{allow_empty:true}:{})}],
    !empty?'Сделать рабочим':common.length?'Оставить только общие пункты':'Оставить время свободным','route-decision:'+decision);
  }
  if(!p||!isEditable(routeItem(s,p)))return false;
  const openPlacement=()=>routeDateSource(s,p,routeContext);
  if(routeItem(s,p).kind==='stay'&&['copy-route-placement','include-placement','edit-slot'].includes(action)){
   const {placement,sourceVariant,sourceWorking}=openPlacement();
   const stayContext={...routeContext,sourceVariant,sourceWorking};
   openStayEditor({getModel,showForm,stage,getViewedOption,getDay,stayContext},placement,action==='copy-route-placement'?'copy':action==='include-placement'?'restore':'move');return true;
  }
  if(action==='new-route-choice')return stage(newChoiceCommands(model,p),'Создать выбор');
  if(action==='remove-route-placement'){
   const {sourceVariant}=routeDateSource(s,p);
   return stage([{key:'exclude',type:'set_participation',id:p.id,expected_version:p.version,participation:'excluded',manual_route:true}],
    sourceVariant?'Убрать из варианта '+sourceVariant:'Убрать из варианта');
  }
  if(action==='copy-route-placement'||action==='include-placement'||action==='edit-slot'&&hasTimes(p)){
   const {placement,sourceVariant,sourceWorking}=openPlacement();
   openTime(placement,action==='copy-route-placement'?'copy':action==='include-placement'?'restore':'move',{sourceVariant,sourceWorking});return true;
  }
  return false;
 }
 function timeDraft(id,form){
  const v=values(form);
  if(timeProblem(v))return null;
  try{return selectedTime(byId(getModel().sources,'placements',id),v);}
  catch{return null;}
 }
 return {handle,timeDraft};
}
