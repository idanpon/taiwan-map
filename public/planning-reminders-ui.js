import { isTravel } from './planning-travel.js';
import {pushIcon} from './notifications.js';
import {pointText,zoneBadge} from './planning-time-ui.js';
import {reminderPlan,pointInZone,zoneName,localPoint,tripLocalInstants,validClock,minute} from './trip-timezones.js';
import {dateLabel,validDate} from './planning-model.js';
import {dateInput,dateValue} from './date-picker.js';

const presets={0:'В указанное время',15:'За 15 минут',60:'За 1 час',1440:'За 24 часа'};
const isPreset=value=>Object.hasOwn(presets,value);
const active=item=>['open','in_progress'].includes(item.state);
function offsetLabel(minutes){
 if(isPreset(minutes))return presets[minutes];
 const [days,hours,rest]=[Math.floor(minutes/1440),Math.floor(minutes%1440/60),minutes%60];
 return 'За '+[days?days+' дн.':'',hours?hours+' ч':'',rest?rest+' мин':''].filter(Boolean).join(' ');
}
export function localReminder(item,point,offset){
 const zone=item.start_timezone||item.event_timezone;
 if(!point||point.at==null||!zone||point.zone===zone||item.kind==='task'||item.deadline_id||!item.starts_at)return '';
 const local=pointInZone(point.at,zone,zoneName(zone));
 return (local.day===point.day?'':dateLabel(local.day)+' · ')+local.time+' · '+zoneName(zone)+(offset?', '+offsetLabel(offset).toLowerCase()+' до начала':', в начале');
}
export function reminderCard({mount,item,plan,notifications,api,esc,review,setDirty,setBusy,toast,openSettings}){
 const path='/api/planning/'+(item.deadline_id?'deadlines':'items')+'/'+encodeURIComponent(item.id)+'/reminder';
 const taskPlan=reminderPlan(plan,item._reminder_timezone);
 const day=item.date_start||item.date_end,exact=item.starts_at?Date.parse(item.starts_at):null;
 let rule=null,loading=true,error='',notice,request=0;
 const dated=Boolean((day||exact!==null)&&(isTravel(item.kind)||!(item.ends_at&&!item.starts_at)));
 const purchase=Boolean(item._purchase);
 const eligible=(dated||purchase)&&active(item)&&item._applicable!==false;
 const section=mount,inRoute=section.hasAttribute('data-route-reminder');
 function deviceInfo(){
  const s=notifications.status();
  const panel=section.querySelector('[data-reminder-devices]');if(!panel)return;
  const canSchedule=eligible||rule?.enabled;
  const warning=canSchedule&&(s.paused||s.noDevices);
  const detail=canSchedule&&s.paused?'Уведомления приостановлены на всех ваших устройствах.':
   s.detail+(s.others?' · Других подключённых устройств: '+s.others+'.':'');
  const hint=warning&&(!rule?.enabled||section.querySelector('form'))?' Напоминание можно сохранить.':'';
  panel.innerHTML=`<p class="${warning?'planning-warning':'muted'}">${esc(detail+hint)}</p>
   <button type="button" class="ui-button ui-button--quiet ui-button--compact" data-reminder-settings>Уведомления и устройства</button>`;
  panel.querySelector('[data-reminder-settings]').onclick=openSettings;
 }
 function heading(){return inRoute?'':`<h3>${pushIcon} Напомнить мне</h3>`}
 function render(){
  if(loading){section.innerHTML=heading()+'<p class="muted">Загружаем напоминание…</p>';return}
  if(error){section.innerHTML=heading()+`<p class="muted">${esc(error)}</p>`;return}
  const s=rule?.scheduled;
  const description=!rule?.enabled?'Напоминание выключено':rule.personal_day?dateLabel(rule.personal_day)+' · '+rule.local_time:
   rule.mode==='offset'?offsetLabel(rule.offset_minutes):'В '+(rule.adjusted&&s?s.time+' · время уточнено':rule.local_time);
  const scheduled=rule?.enabled&&s;
  const local=scheduled&&rule.mode==='offset'?localReminder(item,s,rule.offset_minutes):'';
  const summary=scheduled&&(rule.personal_day||inRoute&&(rule.mode==='day'||local))?`<strong>${esc(pointText(s))}</strong>`:
   `<strong>${esc(description)}</strong>${scheduled?(inRoute?'<br>'+esc(pointText(s)):`<br>${esc(dateLabel(s.day))} · ${esc(s.time)} ${zoneBadge(s,esc)}`):''}`;
  const unavailable=item.deadline_id&&!active(item)?'Этот срок сейчас не действует. Напоминание не отправляется.':!active(item)?'Эта запись закрыта. Напоминание не отправляется.':
   item._applicable===false?'Запись вне рабочего маршрута. Напоминание не отправляется.':
   item._hasRouteTime&&!day&&exact===null?'Время в карточке относится к маршруту. У самой задачи нет даты для напоминания.':
   'Чтобы включить напоминание, у записи должна быть дата или дата и время.';
  let note='';
  if(scheduled&&item._reminder_timezone&&!rule.personal_day&&!rule.review&&!rule.adjusted&&rule.mode==='day'&&rule.local_time!==s.time)
   note='Сохранено прежнее время отправки. Проверьте его в часовом поясе срока.';
  if(rule?.enabled&&rule.review){
   note=rule.review==='date_changed'?(rule.personal_day?'Время напоминания прошло. Выберите другую дату.':'Дата записи изменилась. Задайте время напоминания заново.'):
    'Выбранное местное время '+(rule.review==='gap'?'пропускается':'встречается дважды')+(s?'. Прежний момент отправки сохранён.':'. Задайте время напоминания заново.');
  }
  section.innerHTML=`${heading()}
   ${eligible||rule?.enabled?`<p>${summary}</p>`:''}
   ${local?`<p class="muted">${esc(local)}</p>`:''}
   ${item._target_id&&eligible?'<p class="muted">У задачи и её срока одно напоминание.</p>':''}
   ${!eligible?`<p class="muted">${unavailable}</p>`:''}
   ${note?`<p class="planning-warning"><strong>Уточните время.</strong> ${esc(note)}</p>`:''}
   ${rule?.enabled&&s&&s.at<=Date.now()?`<p class="muted">${rule.sent?'Напоминание передано push-сервису.':'Время напоминания уже прошло.'}</p>`:''}
   <div class="notification-actions">${eligible?`<button type="button" class="ui-button ui-button--quiet ui-button--compact" data-reminder-edit>${rule?.enabled?(rule.review?'Уточнить время':'Изменить напоминание'):'Настроить напоминание'}</button>`:'<button type="button" class="ui-button ui-button--quiet ui-button--compact" disabled>Настроить напоминание</button>'}
   ${rule?.enabled?'<button type="button" class="ui-button ui-button--quiet ui-button--compact" data-reminder-disable>Выключить</button>':''}</div><p class="ui-error" data-reminder-error role="alert"></p><div data-reminder-devices></div>`;
  section.querySelector('[data-reminder-edit]')?.addEventListener('click',edit);
  section.querySelector('[data-reminder-disable]')?.addEventListener('click',async e=>{
   e.target.disabled=true;setBusy(true);
   try{await send({enabled:false});returnToSummary();notice=toast('Напоминание выключено.')}
   catch(e){section.querySelector('[data-reminder-error]').textContent=e.message}
   finally{setBusy(false);if(e.target)e.target.disabled=false}
  });
  deviceInfo();
 }
 async function send(input){
  const result=await api(path,{method:'PUT',body:JSON.stringify({version:rule?.version??null,item_version:item.version,timezone_revision:plan.revision,...input})});
  rule=result.reminder;
 }
 function returnToSummary(){
  setDirty(false);render();
  // Save can keep the form inert until the end of the current event.
  requestAnimationFrame(()=>section.querySelector('[data-reminder-edit]')?.focus({preventScroll:true}));
 }
 function edit(){
  notice?.dismiss();
  const savedOffset=rule?.offset_minutes??0,custom=!isPreset(savedOffset);
  const unit=!custom?1:savedOffset%1440===0?1440:savedOffset%60===0?60:1;
  const personal=Boolean(rule?.personal_day);
  const chooseDay=purchase&&dated?`<label>Когда напомнить<select name="anchor" class="ui-field ui-field--soft">
   <option value="task">По сроку задачи</option><option value="personal" ${personal?'selected':''}>Выбрать дату</option></select></label>`:'';
  const dateFields=purchase?`<div data-personal-fields>
   <div class="form-columns">${dateInput('personal_day',rule?.personal_day||'','Дата напоминания')}
    <label>Время<input class="ui-field ui-field--soft" type="time" name="personal_time" value="${esc(rule?.personal_day&&rule.local_time||'09:00')}" required></label>
   </div><p class="muted">Перенос в маршруте не изменит эту дату.</p>
  </div>`:'';
  const taskFields=dated?`<div data-task-fields>${exact===null?
   `<label>Время отправки<input class="ui-field ui-field--soft" type="time" name="local_time" value="${esc(rule?.personal_day?'09:00':rule?.adjusted&&rule.scheduled?.day===day?rule.scheduled.time:rule?.local_time||'09:00')}" required></label><p class="muted">По местному времени ${item._reminder_timezone?'срока':item.date_end&&item.date_start&&item.date_end!==item.date_start?'первого дня периода':'этого дня'}.</p>`:
   `<label>${purchase?'Интервал до срока':'Когда напомнить'}<select class="ui-field ui-field--soft" name="preset">${Object.entries(presets).map(([v,label])=>`<option value="${v}" ${Number(v)===savedOffset?'selected':''}>${label}</option>`).join('')}<option value="custom" ${custom?'selected':''}>Свой интервал</option></select></label>
    <div class="time-field-grid" data-offset-custom hidden><label>За сколько<input class="ui-field ui-field--soft" name="amount" type="number" min="1" max="43200" value="${custom?savedOffset/unit:15}"></label><label>Единица<select class="ui-field ui-field--soft" name="unit"><option value="1" ${unit===1?'selected':''}>минут</option><option value="60" ${unit===60?'selected':''}>часов</option><option value="1440" ${unit===1440?'selected':''}>дней</option></select></label></div>`}</div>`:'';
  section.innerHTML=`${heading()}<form class="planning-form reminder-form">${chooseDay}${dateFields}${taskFields}
   <p class="reminder-calculated muted" data-calculated aria-live="polite"></p><div data-reminder-devices></div>
   <p class="ui-error" data-reminder-error role="alert"></p>
   <div class="${inRoute?'ui-button-group ui-button-group--actions':'notification-actions'}"><button class="ui-button ui-button--primary" type="submit">${inRoute?'Сохранить':'Сохранить напоминание'}</button><button class="ui-button ui-button--quiet ui-button--compact" type="button" data-reminder-back>Отмена</button></div></form>`;
  const form=section.querySelector('form'),fields=form.elements,button=form.querySelector('[type=submit]');
  if(purchase){
   fields.personal_day.required=true;
   fields.personal_day.dataset.calendarStart=item._routeDay||day||'';
  }
  const usesPersonalDay=()=>purchase&&(!dated||fields.anchor.value==='personal');
  function selectAnchor(){
   for(const [selector,visible] of [['[data-personal-fields]',usesPersonalDay()],['[data-task-fields]',!usesPersonalDay()]]){
    const group=form.querySelector(selector);
    if(!group)continue;
    group.hidden=!visible;
    for(const field of group.querySelectorAll('input,select,button'))field.disabled=!visible;
   }
  }
  function input(){
   if(usesPersonalDay())return {enabled:true,personal_day:dateValue(fields.personal_day),local_time:fields.personal_time.value};
   return exact===null?{enabled:true,local_time:fields.local_time.value}:{enabled:true,offset_minutes:fields.preset.value==='custom'?Number(fields.amount.value)*Number(fields.unit.value):Number(fields.preset.value)}}
  function update(){
   const value=input(),activePlan=usesPersonalDay()?plan:taskPlan,output=form.querySelector('[data-calculated]');
   if(!usesPersonalDay()&&exact!==null){
    const visible=fields.preset.value==='custom',custom=form.querySelector('[data-offset-custom]');
    custom.hidden=!visible;fields.amount.required=visible;fields.amount.disabled=!visible;
    fields.amount.max=String(43200/Number(fields.unit.value));
    const valid=(!visible||Number.isSafeInteger(Number(fields.amount.value)))&&Number.isSafeInteger(value.offset_minutes)&&value.offset_minutes>=0&&value.offset_minutes<=43200&&(!visible||value.offset_minutes>0);
    const point=valid?localPoint(exact-value.offset_minutes*minute,activePlan):null;
    output.textContent=point?['Отправка: '+pointText(point),localReminder(item,point,value.offset_minutes)].filter(Boolean).join('\n')+(point.at<=Date.now()?' · время уже прошло.':''):'Укажите целое число от 1 до '+fields.amount.max+'.';
    button.disabled=!point||point.at<=Date.now();
    return;
   }
   const date=usesPersonalDay()?value.personal_day:day;
   if(!validDate(date)){
    output.textContent=date===null?'Проверьте дату. Используйте формат ДД.ММ.ГГГГ.':'';
    button.disabled=true;
    return;
   }
   const choices=validClock(value.local_time)?tripLocalInstants(date,value.local_time,activePlan):[];
   const point=choices.length===1?localPoint(choices[0],activePlan):null;
   output.textContent=point?['Отправка: '+pointText(point),localReminder(item,point,value.offset_minutes)].filter(Boolean).join('\n')+(point.at<=Date.now()?' · время уже прошло.':''):
    validClock(value.local_time)?'При сохранении уточним, какой момент выбрать в связи с переходом пояса.':'Укажите время.';
   button.disabled=!validClock(value.local_time)||Boolean(point&&point.at<=Date.now());
  }
  selectAnchor();
  form.oninput=e=>{if(e.target===fields.anchor)selectAnchor();setDirty(true);update()};
  form.querySelector('[data-reminder-back]').onclick=returnToSummary;
  form.onsubmit=async e=>{
   e.preventDefault();if(button.disabled)return;const value=input();
   const out=section.querySelector('[data-reminder-error]');out.textContent='';
   setBusy(true);button.disabled=true;
   function done(){returnToSummary();notice=toast(rule?.enabled?'Напоминание сохранено.':'Напоминание выключено.')}
   try{await send(value);done()}
   catch(e){
    if(e.details?.code==='reminder_time_check'){
     const {check,fingerprint,title}=e.details;
     review.show({mine:[{id:item.id,check,title}],plan:value.personal_day?plan:taskPlan,save:async(choices,back)=>{
      await send({...value,fingerprint,choice:choices[item.id]});back();done();
     }});
    }else out.textContent=e.message;
   }finally{setBusy(false);update()}
  };
  deviceInfo();update();form.querySelector('input:enabled,select:enabled')?.focus({preventScroll:true});
 }
 async function refresh(){
  if(section.querySelector('form'))return;
  const id=++request;
  loading=true;error='';render();
  try{const response=await api(path);if(id===request)rule=response.reminder}
  catch(e){if(id===request)error=e.message}
  finally{if(id===request){loading=false;render()}}
 }
 void refresh();
 return {updateDevices:deviceInfo,path,refresh,dismissNotice:()=>notice?.dismiss()};
}
