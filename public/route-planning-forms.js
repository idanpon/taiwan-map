import {routeIcon as icon} from './route-ui.js';
import {escapeHtml as esc} from './client-runtime.js';
import {localInput,slotInput,instantInput,ref} from './route-planning-model.js';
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
  const time=form.elements.namedItem(field.name+'_time'),day=dateValue(field);
  result[field.name]=time?day&&time.value?day+'T'+time.value:'':day||'';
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
export function slotFields(p={}){return select('precision','Точность времени',{unscheduled:'Пока без даты',day:'Даты',part_of_day:'Часть дня',approximate:'Примерное время',exact:'Точное время'},p.precision||'unscheduled')+`<div class="form-columns">${input('date_start','Начало / заселение',p.date_start,'date')}${input('date_end','Окончание / выезд',p.date_end,'date')}</div><div class="form-columns">${input('starts_at','Начало, местное время',localInput(p.starts_at,p.start_timezone),'datetime-local')}${input('ends_at','Окончание, местное время',localInput(p.ends_at,p.end_timezone),'datetime-local')}</div><div class="form-columns">${input('start_timezone','Пояс начала',p.start_timezone||'Asia/Taipei')}${input('end_timezone','Пояс окончания',p.end_timezone||p.start_timezone||'Asia/Taipei')}</div>`+select('part_of_day','Часть дня',{morning:'Утро',afternoon:'День',evening:'Вечер',night:'Ночь'},p.part_of_day||'morning')+'<p class="route-caption" data-slot-time-help>Точное время вводится в указанном часовом поясе.</p><p class="route-caption" data-slot-stay-help hidden>Даты проживания задаются до дня выезда, не включая его.</p>';}
export function metadataFields(i={},users=[],{assignee=true}={}){return input('title','Название',i.title,'text','required maxlength="160"')+area('description','Описание',i.description)+area('note','Заметка участников',i.note)+select('priority','Приоритет',{low:'Низкий',normal:'Обычный',high:'Высокий',critical:'Срочный'},i.priority||'normal')+(assignee?select('assignee_id','Ответственный',{'':'Не назначен',...Object.fromEntries(users.map(u=>[u.id,u.name||u.display_name]))},i.assignee_id||''):'');}
export const metadata=v=>({title:v.title,description:v.description,note:v.note,priority:v.priority,assignee_id:v.assignee_id||null});
// A stale form must not silently restore fields changed by another editor.
export function editedMetadata(base,values){
 return Object.fromEntries(Object.entries(metadata(values)).filter(([key,value])=>
  Object.hasOwn(values,key)&&(value??'')!==(base[key]??'')));
}
export function createItemCommands(v){
 const commands=[{key:'new',type:'create_item',data:{kind:v.kind,...metadata(v)}}];
 if(v.kind!=='task')commands.push({key:'slot',type:'upsert_placement',id:ref('new','placement'),expected_version:1,data:slotInput(v)});
 return commands;
}
export function serviceFields(v={}){const t=parseJson(v.terms_json,{schema_version:1});return select('kind','Тип услуги',{admission:'Вход / посещение',stay:'Проживание',transport:'Транспорт'},v.kind||'admission')+input('title','Название услуги',v.title,'text','required')+select('state','Состояние',{confirmed:'Подтверждено',pending:'Нужна проверка',cancelled:'Не действует',...(v.state&&!['confirmed','pending','cancelled'].includes(v.state)?{[v.state]:serviceStateLabels[v.state]}:{})},v.state||'confirmed')+select('validity','Условия времени',{unknown:'Нужно уточнить',exact_start:'Фиксировано начало',exact_interval:'Фиксирован весь интервал',date_range:'Диапазон дат',open_window:'Можно выбрать время в интервале'},v.validity||'unknown')+`<div class="form-columns">${input('starts_at','Начало, местное время',localInput(v.starts_at,v.start_timezone),'datetime-local')}${input('ends_at','Окончание, местное время',localInput(v.ends_at,v.end_timezone),'datetime-local')}${input('date_start','С даты / заселение',v.date_start,'date')}${input('date_end','До даты / выезд',v.date_end,'date')}${input('start_timezone','Пояс начала',v.start_timezone||'Asia/Taipei')}${input('end_timezone','Пояс окончания',v.end_timezone||v.start_timezone||'Asia/Taipei')}${input('capacity_units','Количество',v.capacity_units??'','number','min="1" step="1"')}${select('unit_type','Единицы',units,v.unit_type||'unspecified')}</div>`+(v.state==='held'?input('hold_expires','Срок брони у поставщика',localInput(v.hold_expires_at,v.start_timezone),'datetime-local'):'')+`<details><summary>Условия посещения и обмена</summary><div class="form-columns">${input('arrival_lead_minutes','Прибыть заранее, мин',v.arrival_lead_minutes??0,'number','min="0" step="1"')}${input('exit_allowance_minutes','После окончания, мин',v.exit_allowance_minutes??0,'number','min="0" step="1"')}${input('min_duration_minutes','Минимальная длительность, мин',t.min_duration_minutes??'','number','min="1"')}${input('max_duration_minutes','Максимальная длительность, мин',t.max_duration_minutes??'','number','min="1"')}</div>${select('cancellation_policy','Отмена',{unknown:'Неизвестно',allowed:'Разрешена',forbidden:'Запрещена'},t.cancellation_policy||'unknown')}${select('change_policy','Изменения',{unknown:'Неизвестно',allowed:'Разрешены',forbidden:'Запрещены'},t.change_policy||'unknown')+area('terms_notes','Подробности условий',t.notes||'')}</details>`+input('source_url','Ссылка на условия',v.source_url||'','url');}
export function serviceInput(v,old={}){
 const validity=v.kind==='transport'&&['exact_start','exact_interval'].includes(v.validity)?(v.ends_at?'exact_interval':'exact_start'):v.validity;
 const start_timezone=v.start_timezone,end_timezone=v.end_timezone||v.start_timezone,starts_at=['exact_start','exact_interval','open_window'].includes(validity)?instantInput(v.starts_at,start_timezone):null,ends_at=['exact_interval','open_window'].includes(validity)?instantInput(v.ends_at,end_timezone):null,terms={...parseJson(old.terms_json,{schema_version:1})};
 for(const k of ['min_duration_minutes','max_duration_minutes']){if(v[k])terms[k]=Number(v[k]);else delete terms[k];}
 terms.notes=v.terms_notes||'';
 for(const k of ['cancellation_policy','change_policy']){if(v[k])terms[k]=v[k];else delete terms[k];}
 return {kind:v.kind,state:v.state,title:v.title,validity,start_timezone,end_timezone,starts_at,ends_at,date_start:starts_at?v.starts_at.slice(0,10):validity==='date_range'?v.date_start||null:null,date_end:ends_at?v.ends_at.slice(0,10):validity==='date_range'?v.date_end||null:null,capacity_units:v.capacity_units?Number(v.capacity_units):null,unit_type:v.unit_type,hold_expires_at:v.state==='held'&&v.hold_expires?Date.parse(instantInput(v.hold_expires,start_timezone)):null,arrival_lead_minutes:Number(v.arrival_lead_minutes||0),exit_allowance_minutes:Number(v.exit_allowance_minutes||0),terms,source_url:v.source_url||null};
}
