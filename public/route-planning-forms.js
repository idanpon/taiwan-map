import {routeIcon as icon} from './route-ui.js';
import {escapeHtml as esc} from './client-runtime.js';
import {localInput,slotInput,instantInput,ref} from './route-planning-model.js';
import {zoneOptions} from './planning-time-ui.js';
import {validClock,zoneName} from './trip-timezones.js';
import {transportModes} from './planning-travel.js';
import {parseJson,serviceStateLabels} from './planning-presentation.js';
import {dateInput,dateValue,setDateValue} from './date-picker.js';
export function input(name,label,value='',type='text',extra=''){
 if(type==='date'||type==='datetime-local'){
  const [day,time]=String(value??'').split('T');
  return `<div data-route-date-field>${dateInput(name,day,label)}${type==='datetime-local'?
   `<label>Часы и минуты<input class="ui-field ui-field--soft" name="${name}_time" type="text" inputmode="numeric" placeholder="ЧЧ:ММ" pattern="(?:[01][0-9]|2[0-3]):[0-5][0-9]" value="${esc(time??'')}"></label>`:''}</div>`;
 }
 return `<label>${esc(label)}<input class="ui-field ui-field--soft" name="${name}" type="${type}" value="${esc(value??'')}" ${extra}></label>`;
}
export const area=(name,label,value='')=>`<label>${esc(label)}<textarea class="ui-field ui-field--soft" name="${name}">${esc(value??'')}</textarea></label>`;
export const select=(name,label,options,value='')=>`<label>${esc(label)}<select class="ui-field ui-field--soft" name="${name}">${Object.entries(options).map(([id,text])=>`<option value="${esc(id)}" ${id===String(value)?'selected':''}>${esc(text)}</option>`).join('')}</select></label>`;
// The new-item form starts with all its zone controls hidden. Build each list only once, when shown.
export function zoneField(name,label,zone){
 if(!Intl.supportedValuesOf)return input(name,label,zone,'text','required');
 return `<label>${esc(label)}<select class="ui-field ui-field--soft" name="${name}" data-route-zone><option value="${esc(zone)}" selected>${esc(zoneName(zone))}</option></select></label>`;
}
export function populateRouteZones(form){
 for(const select of form.querySelectorAll('select[data-route-zone]')){
  if(select.closest('[hidden]'))continue;
  const zone=select.value;
  select.innerHTML=zoneOptions([{zone}],esc,zone,{placeholder:false});
  select.removeAttribute('data-route-zone');
 }
}
export const check=(name,label,value=false)=>`<label class="inline-check"><input type="checkbox" name="${name}" ${value?'checked':''}>${esc(label)}</label>`;
export function formPreview({controls='',messages=''}){
 if(!controls&&!messages)return '';
 const options=controls?`<div class="route-form-preview-controls">${controls}</div>`:'';
 const warnings=messages?`<div class="route-form-preview-messages">${messages}</div>`:'';
 return `<div class="route-form-preview">${options}${warnings}</div>`;
}
export const form=(html,label='Проверить изменения',{cancel=false}={})=>`<form class="planning-form route-form">${html}<p class="ui-error" data-route-form-error role="alert"></p><div class="route-actions"><button class="ui-button ui-button--primary route-button" type="submit">${icon('check')}<span>${esc(label)}</span></button><button class="ui-button ui-button--quiet route-button" type="button" data-route-action="back">${cancel?'<span>Отмена</span>':icon('back')+'<span>Назад</span>'}</button></div></form>`;
export function values(form){
 const result=Object.fromEntries(new FormData(form));
 for(const field of form.querySelectorAll('[data-route-date-field] [data-date-input]')){
  if(field.disabled)continue;
  const time=form.elements.namedItem(field.name+'_time'),day=dateValue(field);
  if(result.precision&&time&&['starts_at','ends_at'].includes(field.name)){
   result[field.name==='starts_at'?'date_start':'date_end']=day||'';
  }
  if(form.elements.transport_mode&&form.elements.kind&&field.value.trim()&&!day)result[field.name+'_invalid']=true;
  result[field.name]=time?day&&!time.disabled&&time.value?day+'T'+time.value:'':day||'';
  if(time)delete result[time.name];
 }
 return result;
}
export function setRouteField(form,name,value){
 const field=form.elements.namedItem(name);
 if(!field.matches('[data-date-input]')){field.value=value;return;}
 const [day,time]=String(value??'').split('T');
 setDateValue(field,day);
 const clock=form.elements.namedItem(name+'_time');
 if(clock)clock.value=time??'';
}
export const kinds={visit:'Посещение',stay:'Проживание',transport:'Переезд',task:'Подготовка'};
export const needKinds={admission:'Билет / вход',accommodation:'Проживание',transport:'Транспорт',task_result:'Результат задачи',decision_result:'Принятое решение'};
export const units={unspecified:'Уточнить',person:'Человек',room:'Номер',group:'Группа'};
export function constraintFields(p){
 const zone=p.start_timezone||'Asia/Taipei',endZone=p.end_timezone||zone;
 return select('constraint_kind','Ограничение',{fixed_start:'Начало',fixed_interval:'Весь интервал',window:'Временное окно',date_range:'Даты',min_duration:'Минимальная длительность',max_duration:'Максимальная длительность'},p.starts_at?'fixed_start':'date_range')+
  input('date_start','Дата начала',p.date_start,'date')+input('date_end','Дата окончания',p.date_end||p.date_start,'date')+
  input('starts_at','Начало',localInput(p.starts_at,zone),'datetime-local')+zoneField('start_timezone','Часовой пояс',zone)+
  input('ends_at','Окончание',localInput(p.ends_at,endZone),'datetime-local')+zoneField('end_timezone','Пояс окончания',endZone)+
  input('minutes','Длительность, мин',60,'number','required min="1" max="1000000"')+input('source_url','Источник','','url');
}
export function constraintValues(v){
 const kind=v.constraint_kind,timezone=v.start_timezone;
 if(['min_duration','max_duration'].includes(kind))return {minutes:Number(v.minutes)};
 if(kind==='date_range'){
  if(!v.date_start||!v.date_end||v.date_end<v.date_start)throw Error('Укажите даты начала и окончания в хронологическом порядке.');
  return {date_start:v.date_start,date_end:v.date_end,timezone};
 }
 const start=instantInput(v.starts_at,timezone);
 if(!start)throw Error('Укажите дату и время начала.');
 if(kind==='fixed_start')return {at:start,timezone};
 const end=instantInput(v.ends_at,v.end_timezone);
 if(!end||end<=start)throw Error('Укажите окончание позже начала с учётом часовых поясов.');
 return {start,end,start_timezone:timezone,end_timezone:v.end_timezone};
}
export function slotFields(p={}){return select('precision','Точность времени',{unscheduled:'Пока без даты',day:'Даты',part_of_day:'Часть дня',approximate:'Примерное время',exact:'Точное время'},p.precision||'unscheduled')+`<div class="form-columns">${input('starts_at','Дата начала',localInput(p.starts_at,p.start_timezone)||p.date_start,'datetime-local')}${input('ends_at','Дата окончания',localInput(p.ends_at,p.end_timezone)||p.date_end,'datetime-local')}</div><div class="form-columns">${zoneField('start_timezone','Пояс начала',p.start_timezone||'Asia/Taipei')}${zoneField('end_timezone','Пояс окончания',p.end_timezone||p.start_timezone||'Asia/Taipei')}</div>`+select('part_of_day','Часть дня',{morning:'Утро',afternoon:'День',evening:'Вечер',night:'Ночь'},p.part_of_day||'morning')+'<p class="route-caption" data-slot-time-help>Точное время вводится в указанном часовом поясе.</p><p class="route-caption" data-slot-stay-help hidden>Даты проживания задаются до дня выезда, не включая его.</p>';}
const titleField=i=>input('title','Название',i.title,'text','required maxlength="300"');
const notes=i=>area('description','Описание',i.description)+area('note','Заметка участников',i.note);
const priority=i=>select('priority','Приоритет',{low:'Низкий',normal:'Обычный',high:'Высокий',critical:'Срочный'},i.priority||'normal');
const assignee=(i,users)=>select('assignee_id','Ответственный',{'':'Не назначен',...Object.fromEntries(users.map(u=>[u.id,u.name||u.display_name]))},i.assignee_id||'');
const transportMode=t=>select('transport_mode','Вид транспорта',transportModes,t.mode||'other');
const transportDetails=t=>input('service_number','Номер рейса или маршрута',t.service_number,'text','maxlength="100"')+
 input('departure_details','Терминал или платформа отправления',t.departure_details,'text','maxlength="300"')+
 input('arrival_details','Терминал или платформа прибытия',t.arrival_details,'text','maxlength="300"')+
 area('stops','Остановки, каждая с новой строки',(t.stops||[]).join('\n'));
function transportData(v,previous={}){
 return {mode:v.transport_mode||'other',arrival_timezone:previous.arrival_timezone||v.end_timezone||'Asia/Taipei',
  service_number:v.service_number?.trim()||'',departure_details:v.departure_details?.trim()||'',
  arrival_details:v.arrival_details?.trim()||'',stops:(v.stops||'').split('\n').map(s=>s.trim()).filter(Boolean)};
}
export function metadataFields(i={},users=[],{assignee:assigned=true}={}){
 const t=i.kind==='transport'?parseJson(i.transport_json,{}):null;
 return titleField(i)+(t?transportMode(t)+'<details><summary>Детали переезда</summary>'+transportDetails(t)+'</details>':'')+
  notes(i)+priority(i)+(assigned?assignee(i,users):'');
}
export const metadata=v=>({title:v.title,description:v.description,note:v.note,priority:v.priority,assignee_id:v.assignee_id||null});
// A stale form must not silently restore fields changed by another editor.
export function editedMetadata(base,v){
 const changed=Object.fromEntries(Object.entries(metadata(v)).filter(([key,value])=>
  Object.hasOwn(v,key)&&(value??'')!==(base[key]??'')));
 if(base.kind==='transport'&&v.transport_mode){
  const old=parseJson(base.transport_json,{}),next=transportData(v,old);
  const fields=Object.entries(next).filter(([k,value])=>Object.hasOwn(v,k==='mode'?'transport_mode':k)&&JSON.stringify(value)!==JSON.stringify(old[k]));
  if(fields.length)changed.transport=Object.fromEntries(fields);
 }
 return changed;
}
export function newItemFields(users,places,zone){
 const point=(key,label)=>select(key+'_id',label,{'':'Без точки на карте',...places})+
  input(key+'_label',key==='departure'?'Или место отправления':'Или место прибытия','','text','maxlength="300"');
 return select('kind','Тип',kinds,'visit')+titleField({})+
  select('place_id','Место',{'':'Пока без места',...places})+
  transportMode({})+point('departure','Откуда')+point('arrival','Куда')+
  slotFields({start_timezone:zone})+
  '<div class="form-columns">'+input('local_date','Срок','','date')+
  input('deadline_time','Время (необязательно)','','text','inputmode="numeric" placeholder="ЧЧ:ММ"')+'</div>'+
  zoneField('timezone','Часовой пояс',zone)+
  assignee({},users)+priority({})+
  '<details><summary>Дополнительно</summary>'+transportDetails({})+notes({})+'</details>';
}
export function createItemCommands(v){
 if(v.local_date_invalid||v.starts_at_invalid||v.ends_at_invalid)throw Error('Проверьте дату. Используйте формат ДД.ММ.ГГГГ.');
 const task=v.kind==='task',transport=v.kind==='transport';
 const data={kind:v.kind,...metadata(v),priority:task?v.priority||'normal':'normal',assignee_id:task?v.assignee_id||null:null};
 if(transport)data.transport=transportData(v);
 const commands=[{key:'new',type:'create_item',data}];
 if(task){
  const clock=v.deadline_time?.trim().replace(/^(\d{2})(\d{2})$/,'$1:$2');
  if(clock&&(!v.local_date||!validClock(clock)))throw Error('Укажите дату срока и время в формате ЧЧ:ММ.');
  if(v.local_date)commands.push({key:'deadline',type:'set_deadline',expected_version:0,
   data:{task_id:ref('new','item'),kind:'target',mode:'manual',origin:'manual',timezone:v.timezone,
    at:clock?instantInput(v.local_date+'T'+clock,v.timezone):null,local_date:clock?null:v.local_date}});
  return commands;
 }
 const stay=v.kind==='stay';
 if(stay&&(v.date_start||v.date_end)&&!(v.date_start&&v.date_end&&v.date_end>v.date_start))
  throw Error('Укажите заселение и более позднюю дату выезда или оставьте обе даты пустыми.');
 const slot=slotInput(stay?{...v,precision:v.date_start?'day':'unscheduled'}:v);
 const placement=ref('new','placement');
 commands.push({key:'slot',type:'upsert_placement',id:placement,expected_version:1,data:slot});
 for(const role of transport?['departure','arrival']:[stay?'lodging':'visit']){
  const name=transport?role:'place',place_id=v[name+'_id']||null,label=v[name+'_label']?.trim();
  if(place_id||label)commands.push({key:role,type:'link_place',expected_version:0,placement_id:placement,
   data:{role,selection:'chosen',place_id,...(place_id?{}:{label_snapshot:label})}});
 }
 return commands;
}
export function serviceFields(v={}){
 const t=parseJson(v.terms_json,{schema_version:1});
 const types={admission:'Вход / посещение',stay:'Проживание',transport:'Транспорт'};
 const kind=v.id?`<input type="hidden" name="kind" value="${esc(v.kind)}"><p class="route-caption">${esc(types[v.kind])}</p>`:select('kind','Тип услуги',types,v.kind||'admission');
 return kind+input('title','Название услуги',v.title,'text','required maxlength="300"')+(v.id?`<input type="hidden" name="state" value="${esc(v.state)}">`:select('state','Состояние',Object.fromEntries(['confirmed','pending','cancelled'].map(k=>[k,serviceStateLabels[k]])),v.state||'confirmed'))+select('validity','Условия времени',{unknown:'Нужно уточнить',exact_start:'Фиксировано начало',exact_interval:'Фиксирован весь интервал',date_range:'Диапазон дат',open_window:'Можно выбрать время в интервале'},v.validity||'unknown')+`<div class="form-columns">${input('starts_at','Начало, местное время',localInput(v.starts_at,v.start_timezone),'datetime-local')}${input('ends_at','Окончание, местное время',localInput(v.ends_at,v.end_timezone),'datetime-local')}${input('date_start','С даты / заселение',v.date_start,'date')}${input('date_end','До даты / выезд',v.date_end,'date')}${zoneField('start_timezone','Пояс начала',v.start_timezone||'Asia/Taipei')}${zoneField('end_timezone','Пояс окончания',v.end_timezone||v.start_timezone||'Asia/Taipei')}${input('capacity_units','Количество',v.capacity_units??'','number','min="1" step="1"')}${select('unit_type','Единицы',units,v.unit_type||'unspecified')}</div>`+(v.state==='held'?input('hold_expires','Срок брони у поставщика',localInput(v.hold_expires_at,v.start_timezone),'datetime-local'):'')+`<details><summary>Условия посещения и обмена</summary><div class="form-columns">${input('arrival_lead_minutes','Прибыть заранее, мин',v.arrival_lead_minutes??0,'number','min="0" step="1"')}${input('exit_allowance_minutes','После окончания, мин',v.exit_allowance_minutes??0,'number','min="0" step="1"')}${input('min_duration_minutes','Минимальная длительность, мин',t.min_duration_minutes??'','number','min="1"')}${input('max_duration_minutes','Максимальная длительность, мин',t.max_duration_minutes??'','number','min="1"')}</div>${select('cancellation_policy','Отмена',{unknown:'Неизвестно',allowed:'Разрешена',forbidden:'Запрещена'},t.cancellation_policy||'unknown')}${select('change_policy','Изменения',{unknown:'Неизвестно',allowed:'Разрешены',forbidden:'Запрещены'},t.change_policy||'unknown')+area('terms_notes','Подробности условий',t.notes||'')}</details>`+input('source_url','Ссылка на условия',v.source_url||'','url');}
// The full form has visual defaults (0 minutes, unknown policies). Keep the original data for untouched fields.
export function serviceCorrection(v,old,initial){
 const before=serviceInput(initial,old),after=serviceInput(v,old);
 const patch=Object.fromEntries(Object.entries(after).filter(([k,value])=>k!=='terms'&&before[k]!==value));
 const terms=parseJson(old.terms_json,{schema_version:1});
 for(const key of new Set([...Object.keys(before.terms),...Object.keys(after.terms)])){
  if(JSON.stringify(before.terms[key])===JSON.stringify(after.terms[key]))continue;
  if(Object.hasOwn(after.terms,key))terms[key]=after.terms[key];
  else delete terms[key];
  patch.terms=terms;
 }
 // A new interval can require a zone that had only been suggested in the empty form.
 if(after.validity!=='unknown'&&(after.validity!==before.validity||'starts_at' in patch||'ends_at' in patch)){
  if(!old.start_timezone)patch.start_timezone=after.start_timezone;
  if(!old.end_timezone&&after.ends_at)patch.end_timezone=after.end_timezone;
 }
 return patch;
}
export function serviceInput(v,old={}){
 const validity=v.kind==='transport'&&['exact_start','exact_interval'].includes(v.validity)?(v.ends_at?'exact_interval':'exact_start'):v.validity;
 const start_timezone=v.start_timezone,end_timezone=v.end_timezone||v.start_timezone,starts_at=['exact_start','exact_interval','open_window'].includes(validity)?instantInput(v.starts_at,start_timezone):null,ends_at=['exact_interval','open_window'].includes(validity)?instantInput(v.ends_at,end_timezone):null,terms={...parseJson(old.terms_json,{schema_version:1})};
 for(const k of ['min_duration_minutes','max_duration_minutes']){if(v[k])terms[k]=Number(v[k]);else delete terms[k];}
 terms.notes=v.terms_notes||'';
 for(const k of ['cancellation_policy','change_policy']){if(v[k])terms[k]=v[k];else delete terms[k];}
 return {kind:v.kind,state:v.state,title:v.title,validity,start_timezone,end_timezone,starts_at,ends_at,date_start:starts_at?v.starts_at.slice(0,10):validity==='date_range'?v.date_start||null:null,date_end:ends_at?v.ends_at.slice(0,10):validity==='date_range'?v.date_end||null:null,capacity_units:v.capacity_units?Number(v.capacity_units):null,unit_type:v.unit_type,hold_expires_at:v.state==='held'&&v.hold_expires?Date.parse(instantInput(v.hold_expires,start_timezone)):null,arrival_lead_minutes:Number(v.arrival_lead_minutes||0),exit_allowance_minutes:Number(v.exit_allowance_minutes||0),terms,source_url:v.source_url||null};
}
