import {dateInput,dateValue,parseDateInput} from '../public/date-picker.js';
import {input,select} from '../public/route-planning-forms.js';
import {actionButton,entityHeading,routeIcon,routeIssueList} from '../public/route-ui.js';
import {compactWhen} from '../public/route-time.js';
import {escapeHtml as esc} from '../public/client-runtime.js';
import {createNotice} from '../public/notice.js';
import {variantTargetList} from '../public/route-variant-targets.js';

const day='2035-01-04';
const museum='Национальный дворцовый музей';
const scenarios={move:'Из общей ленты',copy:'Из варианта 2',shift:'После сдвига времени'};
const instant=(date,time)=>Date.parse(date+'T'+time+':00Z');
const schedule=[
 [day,'1','12:40','13:20','Поезд в Тайчжун'],
 [day,'1','13:20','14:10','Заселение в отель у центрального вокзала Тайчжуна'],
 [day,'3','15:00','16:00','Прогулка по набережной'],
 [day,'','16:00','17:00','Чайная церемония'],
 ['2035-01-05','3','13:00','14:00','Экскурсия по старому городу'],
 ['2035-01-05','','15:00','15:45','Обед в Тайчжуне'],
 ['2035-01-05','','16:00','16:30','Прогулка у вокзала']
].map(([date,option,start,end,title])=>({
 date,option,start:instant(date,start),end:instant(date,end),range:start+'–'+end,title
})).sort((a,b)=>a.start-b.start);
const choiceSchedule=schedule.filter(event=>event.option);
const initialChoiceBounds={
 start:Math.min(...choiceSchedule.map(event=>event.start)),
 end:Math.max(...choiceSchedule.map(event=>event.end))
};
const intersects=(a,b)=>a.start<b.end&&b.start<a.end;
const contains=(a,b)=>a.start<=b.start&&b.end<=a.end;
const extend=(bounds,slot)=>({start:Math.min(bounds.start,slot.start),end:Math.max(bounds.end,slot.end)});
const visitSlot=(date,time,duration)=>{
 const start=instant(date,time);
 return {start,end:start+duration*60_000};
};
const minutes=time=>Number(time.slice(0,2))*60+Number(time.slice(3));
const clock=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
const validTime=time=>typeof time==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time);
const validDuration=n=>Number.isInteger(n)&&n>0&&n<=1440;
const action=(name,title)=>actionButton(name,'',title,'soft',name==='preview-copy'?'plus':'clock');

export function mountTargetsPreview(root,{initial={},remember=()=>{}}={}){
 root.classList.add('route-target-preview');
 root.innerHTML=`<div class="route-preview-scenario">${select('scenario','Сценарий',scenarios)}</div>
  <section class="ui-panel route-sheet" aria-label="Карточка посещения"><header class="ui-overlay-heading"><div class="route-dialog-identity"></div></header><div class="ui-overlay-body" data-preview-body></div></section>
  <div class="ui-notice" popover="manual" hidden><span class="ui-notice-message" role="status" aria-atomic="true"></span><button type="button" class="ui-notice-action ui-button ui-button--quiet ui-button--compact" hidden></button></div>`;
 const body=root.querySelector('[data-preview-body]'),scenario=root.querySelector('[name=scenario]');
 const notice=createNotice(root.querySelector('.ui-notice'));
 let mode,date,time,duration,selected,added,defaultSelection,bounds;

 function snapshot(){
  return {mode,date,time,duration,selected:[...selected],added:[...added],bounds,editing:mode==='copy'&&Boolean(body.querySelector('form'))};
 }
 function start(which,saved={}){
  notice.clear();
  mode=Object.hasOwn(scenarios,which)?which:'move';scenario.value=mode;
  date=typeof saved.date==='string'&&parseDateInput(saved.date)===saved.date&&saved.date?saved.date:day;
  time=validTime(saved.time)?saved.time:mode==='shift'?'11:15':'13:00';
  duration=validDuration(saved.duration)?saved.duration:45;
  selected=new Set((Array.isArray(saved.selected)?saved.selected:[]).filter(id=>['1','2','3'].includes(id)));
  added=new Set((Array.isArray(saved.added)?saved.added:[]).filter(id=>['1','3'].includes(id)));
  bounds=Number.isFinite(saved.bounds?.start)&&Number.isFinite(saved.bounds?.end)?
   extend(initialChoiceBounds,saved.bounds):initialChoiceBounds;
  defaultSelection=!Array.isArray(saved.selected);
  root.querySelector('.route-dialog-identity').innerHTML=entityHeading(museum,{icon:routeIcon('landmark'),tone:'accent',label:mode==='copy'?'Посещение · Вариант 2':'Посещение'});
  if(mode==='shift'){
   if(date!==day||time!=='11:15'||duration!==45){editor();return;}
   body.innerHTML=`<p class="route-detail-time">${routeIcon('clock')} 4 января · 11:15–12:00</p>${action('preview-edit','Изменить время')}`;
   notice.show('Музей перенесён с 11:40 на 11:15',{tone:'warning',action:{label:'Изменить время',run:editSavedTime}});
  }else if(mode==='copy'&&saved.editing!==true)sourceCard();else editor();
 }
 function editSavedTime(){notice.clear();editor();body.querySelector('[name=start]').focus();}
 function sourceCard(message=''){
  body.innerHTML=`<p class="route-detail-time">${routeIcon('clock')}4 января · 13:00–13:45</p>${message?'<p class="route-caption" role="status">'+esc(message)+'</p>':''}${action('preview-copy','Добавить в другие варианты')}`;
 }
 function editor(){
  body.innerHTML=`<form class="planning-form route-form">
   ${dateInput('date',date,'Дата')}
   <div class="form-columns">${input('start','Начало',time,'text','required inputmode="numeric" placeholder="ЧЧ:ММ" maxlength="5"')}${input('duration','Длительность, мин',duration,'number','required min="1" max="1440"')}</div>
   <div data-preview-warning role="status"></div><div data-preview-targets></div>
   <div class="route-actions"><button class="ui-button ui-button--primary route-button" type="submit">${routeIcon('check')}${mode==='copy'?'Добавить':'Сохранить'}</button></div>
  </form>`;
  update();
 }
 function update(focusedOption){
  const f=body.querySelector('form');if(!f)return;
  const dateValueEntered=dateValue(f.elements.date),start=f.elements.start.value.trim(),length=Number(f.elements.duration.value);
  const valid=Boolean(dateValueEntered&&validTime(start)&&validDuration(length));
  const warning=f.querySelector('[data-preview-warning]'),targets=f.querySelector('[data-preview-targets]'),submit=f.querySelector('[type=submit]');
  if(valid){date=dateValueEntered;time=start;duration=length;}
  const slot=visitSlot(date,time,duration);
  const showTargets=mode==='copy'||intersects(bounds,slot);
  const overlaps=schedule.filter(event=>intersects(event,slot));
  const common=overlaps.find(event=>!event.option);
  const options=['1','2','3'].map(id=>{
   const conflict=overlaps.find(event=>event.option===id);
   const existing=mode==='copy'?(id==='2'?'исходный':added.has(id)?'уже добавлено':''):'';
   return {id,number:id,existing,conflict};
  });
  if(common&&showTargets)for(const option of options)option.conflict=overlaps.find(event=>!event.option||event.option===option.id);
  const choiceConflict=options.some(o=>o.conflict&&!o.existing);
  if(common)warning.innerHTML=`<p class="route-issue"><strong>В общем маршруте уже есть событие</strong><br>${esc(common.range+' · '+common.title)}</p>`;
  else warning.innerHTML=choiceConflict?'<p class="route-issue">'+(mode==='copy'?'В некоторых вариантах это время занято.':'Время занято. Посещение перейдёт в отмеченные варианты.')+'</p>':'';
  targets.hidden=!showTargets;
  if(showTargets){
   const available=options.filter(option=>!option.conflict&&!option.existing);
   if(mode==='copy'&&valid&&available.length){
    const nextBounds=extend(bounds,slot);
    const incoming=schedule.filter(event=>!event.option&&intersects(nextBounds,event)&&!intersects(bounds,event));
    warning.insertAdjacentHTML('beforeend',routeIssueList('Войдут в выбор во всех вариантах',incoming.map(event=>({
     when:compactWhen({date_start:event.date})+' · '+event.range,title:event.title
    }))));
   }
   selected=new Set([...selected].filter(id=>available.some(option=>option.id===id)));
   if(valid&&defaultSelection&&available.length){
    selected=new Set(available.map(option=>option.id));
    defaultSelection=false;
   }
   let hint='Можно выбрать несколько.';
   if(!valid)hint='Допишите дату, время и длительность для проверки вариантов.';
   else if(mode!=='copy'&&contains(bounds,slot)&&available.length===options.length)
    hint='Если отмечены все варианты, посещение останется общим.';
   targets.innerHTML=variantTargetList(options,selected,hint);
   targets.querySelector('fieldset').disabled=!valid;
   if(focusedOption)[...targets.querySelectorAll('[name=target_option]')].find(option=>option.value===focusedOption)?.focus({preventScroll:true});
  }else{
   selected.clear();
   defaultSelection=true;
   targets.replaceChildren();
  }
  warning.hidden=!valid||!warning.textContent;
  submit.disabled=!valid||Boolean(common)||(showTargets&&!selected.size);
 }
 root.addEventListener('input',event=>{
  if(!event.target.closest('form')||event.target.name==='target_option')return;
  update();remember(snapshot());
 });
 root.addEventListener('change',event=>{
  if(event.target===scenario){start(scenario.value);remember(snapshot());return;}
  if(event.target.name==='target_option'){
   if(event.target.checked)selected.add(event.target.value);else selected.delete(event.target.value);
   defaultSelection=false;
   update(event.target.value);
  }else if(event.target.closest('form'))update();
  remember(snapshot());
 });
 root.addEventListener('click',event=>{
  const submit=event.target.closest('button[type=submit]');
  if(submit){
   event.preventDefault();
   if(submit.form.reportValidity())save(submit.form);
   return;
  }
  const button=event.target.closest('[data-route-action]');
  if(button?.dataset.routeAction==='preview-edit')editSavedTime();
  if(button?.dataset.routeAction==='preview-copy'){
   date=day;time='13:00';duration=45;selected.clear();defaultSelection=true;editor();remember(snapshot());
  }
 });
 function save(f){
  if(f.querySelector('[type=submit]').disabled)return;
  const slot=visitSlot(date,time,duration);
  const endDate=new Date(slot.end).toISOString().slice(0,10);
  const range=time+'–'+(endDate===date?'':endDate.split('-').reverse().join('.')+' ')+clock((minutes(time)+duration)%1440);
  const destinations=[...selected].sort().join(', ');
  const addedText=selected.size===1?'Добавлено в вариант ':'Добавлено в варианты ';
  const shared=mode!=='copy'&&selected.size===3&&contains(bounds,slot);
  const message=shared?'Во всех вариантах':destinations?addedText+destinations:'В общем маршруте';
  if(mode==='copy'){
   for(const id of selected)added.add(id);
   bounds=extend(bounds,slot);
   sourceCard(message+' · '+date.split('-').reverse().join('.')+' · '+range);remember(snapshot());return;
  }
  body.innerHTML=`<p class="route-caption" role="status">${esc(message)}</p><p class="route-detail-time">${routeIcon('clock')}${esc(date.split('-').reverse().join('.')+' · '+range)}</p>
   ${action('preview-edit','Изменить время')}`;
  remember(snapshot());
 }
 root.addEventListener('submit',event=>{event.preventDefault();save(event.target);});
 start(initial.mode,initial);
 return {restore:state=>{
  if(state&&JSON.stringify(snapshot())!==JSON.stringify(state))start(state.mode,state);
 }};
}
