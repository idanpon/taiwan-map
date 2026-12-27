import {constraintLabels,constraintText,compactWhen} from './route-time.js';
import {transportInfo} from './route-transport.js';
import {civil,zoneName} from './trip-timezones.js';
import {deadlineLabels} from './planning-deadline-view.js';
import {labelFor,parseJson} from './planning-presentation.js';
import {nightLabel,nightRanges} from './planning-stay-nights.js';

// Shared by the route editor and the confirmation card in ChatGPT.
export const fieldNames={
 parent_scope_id:'Родительский участок',stay_nights_json:'Ночи проживания',waived_reason:'Причина отказа',
 place_match_override:'Место проверено вручную',location_hint:'Подсказка о месте',source_item_id:'Условие',
 fits:'Для этого времени',desired_json:'Новое время',ticket_subjects_json:'К обмену',
 anchor_placement_id:'Пункт для расчёта срока',anchor:'Отсчёт',rule_timezone:'Пояс расчёта',aggregate:'Выбор срока',
 offset_minutes:'Сдвиг в минутах',offset_days:'Сдвиг в днях',enabled:'Включено',
 usage:'Использование',allowed_uses:'Количество использований',amount_minor:'Сумма в минимальных единицах валюты',currency:'Валюта',
 check_in_earliest:'Заселение с',check_in_latest:'Заселение до',check_out_latest:'Выезд до',ticket_incomplete:'Нужно уточнить билет',
 allowed_service_kinds:'Подходящие услуги',require_confirmed:'Нужно подтверждение',require_selected_location:'Нужно выбрать место',ticket_count:'Число билетов',
 values_json:'Условие',transport_json:'Переезд',location_state:'Место',event_timezone:'Часовой пояс',fixed_external:'Фиксированная дата',sort_order:'Порядок',
 route_owner_decision_id:'Выбор маршрута',completion_placement_id:'Пункт при завершении',
 stay_followup_json:'Ночи и результат',cancelled_nights_json:'Отменённые ночи',route_disposition:'Билет вне маршрута',purchase_task_id:'Задача покупки',purchased_for_task_id:'Задача покупки',previous_item_id:'Предыдущий шаг',next_item_id:'Зависимая задача',selected_option_id:'Выбранный вариант',title:'Название',description:'Описание',note:'Заметка',state:'Состояние',label:'Название',kind:'Тип',priority:'Приоритет',assignee_id:'Ответственный',date_start:'Дата начала',date_end:'Дата окончания',starts_at:'Начало',ends_at:'Окончание',start_timezone:'Пояс начала',end_timezone:'Пояс окончания',precision:'Точность',part_of_day:'Часть дня',intended_duration_minutes:'Длительность, мин',order_key:'Порядок',commitment:'Утверждение времени',participation:'Участие',item_id:'Запись',placement_id:'Пункт',need_id:'Потребность',task_id:'Задача',service_id:'Услуга',booking_id:'Бронь',document_id:'Документ',option_id:'Вариант',decision_id:'Решение',working_option_id:'Рабочий вариант',accepted_option_id:'Принятый вариант',resolution:'Решение',provider_name:'Поставщик',reference:'Номер брони',category:'Категория',source_urls:'Источники',source_url:'Источник',validity:'Условия времени',capacity_units:'Количество',required_units:'Требуется единиц',allocated_units:'Используется единиц',unit_type:'Единицы',terms_json:'Условия',criteria_json:'Условия готовности',scope_id:'Участок',activation_scope_id:'Область подготовки',task_activation:'Применимость задачи',owner_scope_id:'Общий участок',owner_decision_id:'Владелец вариантов',archived_at:'Архивировано',completed_at:'Выполнено',at:'Момент',local_date:'Дата',timezone:'Часовой пояс',mode:'Способ',origin:'Источник срока',selection:'Выбор',role:'Роль места',place_id:'Место',label_snapshot:'Название места',expected_version:'Версия',relation:'Связь',required_task_id:'Блокирующая задача',required_option_id:'Необходимый вариант',other_option_id:'Другой вариант',reason:'Причина',external_url:'Ссылка',replaces_document_id:'Предыдущая версия',replaces_service_id:'Предыдущая услуга',asset_id:'Загруженный файл',hold_expires_at:'Временная бронь до',arrival_lead_minutes:'Прибыть заранее, мин',exit_allowance_minutes:'После окончания, мин',use_mode:'Использование',context_note:'Пояснение',lifecycle:'Актуальность',minimum_minutes:'Минимальный интервал',minutes:'Минуты',route_checked:'Маршрут проверен',from_placement_id:'От пункта',to_placement_id:'До пункта',action:'Действие',cancellation_policy:'Отмена',change_policy:'Изменения',notes:'Условия',min_duration_minutes:'Минимальная длительность',max_duration_minutes:'Максимальная длительность'};
export const valueNames={single:'Однократно',reusable:'Многократно',order:'Связь по порядку',required:'Обязательная задача',file:'Файл',link:'Внешняя ссылка',open:'Открыто',in_progress:'В работе',done:'Выполнено',cancelled:'Отменено',confirmed:'Подтверждено',held:'Временная бронь',pending:'Ожидает подтверждения',used:'Использовано',superseded:'Заменено',tentative:'Предварительно',approved:'Утверждено',included:'Включено',excluded:'Исключено',exact:'Точное',approximate:'Примерное',day:'Дата',unscheduled:'Без даты',exact_start:'Фиксировано начало',exact_interval:'Фиксирован интервал',date_range:'Диапазон дат',open_window:'Допустимое окно',unknown:'Неизвестно',active:'Требуется',retired:'Больше не требуется',waived:'Отказались',visit:'Посещение',task:'Подготовка',stay:'Проживание',transport:'Транспорт',decision:'Решение',accepted:'Принято',normal:'Обычный',person:'Человек',room:'Номер',group:'Группа',unspecified:'Не указаны',admission:'Вход',accommodation:'Проживание',exclusive:'Одно использование',shared:'Многоразовое',chosen:'Выбрано',candidate:'Кандидат',allowed:'Разрешено',forbidden:'Запрещено'};

export function bookingChangeText(key,v){
   if(key==='cancelled_nights_json'&&v)return nightRanges(JSON.parse(v)).map(nightLabel).join(', ')||'—';
   if(key==='stay_followup_json'&&v){
    const data=JSON.parse(v),result=({cancelled:'Отмена подтверждена',impossible:'Отменить не удалось'})[data.outcome];
    return [nightRanges(data.resolved??data.sent??data.nights).map(nightLabel).join(', '),result].filter(Boolean).join(' · ')||'—';
   }
   if(key==='route_disposition')return ({follow_up:'Нужно разобраться с билетом',unused:'Оставлен без использования'})[v]||'—';
}

function conditionFields(raw){
 return Object.entries(parseJson(raw)||{}).filter(([k,v])=>k!=='schema_version'&&k!=='route_context'&&v!=null);
}

function conditions(raw,labels){
 return conditionFields(raw).map(([k,v])=>{
  if(k==='ticket_slot')return [labels[v.placement_id],labels[v.need_id],'Место '+v.position].filter(Boolean).join(' · ');
  const describe=value=>{
   if(typeof value==='boolean')return value?'Да':'Нет';
   if(k==='notes'||k==='currency')return value;
   return Object.hasOwn(valueNames,value)?valueNames[value]:value;
  };
  return (fieldNames[k]||k)+' · '+(Array.isArray(v)?v.map(describe).join(', '):describe(v));
 }).join(', ')||'—';
}

// Presentation only. Preserve the full command, conflict comparison and receipt.
const internalFields=new Set(['completion_snapshot_json','coordinate_snapshot_json','commitment',
 'route_context','service_context','sources_json','source_service_version',
 'completion_key','edge_collection','edge_id','context_json']);
// The formatted instant already includes its local date and zone. Never lose a day-only edge.
function repeatedTimeFields(c){
 const repeated=new Set();
 if(!['placements','services'].includes(c.entity))return repeated;
 for(const edge of ['start','end']){
  const instant=edge+'s_at',zone=edge+'_timezone',date='date_'+edge;
  if(!c.fields.includes(instant))continue;
  const rows=[c.before,c.after].filter(Boolean);
  if(!rows.every(row=>row[instant]&&row[zone]))continue;
  try{
   if(rows.every(row=>civil(Date.parse(row[instant]),row[zone]).day===row[date])){
    repeated.add(date);
    repeated.add(zone);
   }
  }catch{/* Leave the original fields visible for incomplete imported values. */}
 }
 return repeated;
}

export function routeChangeFields(c,s,labels){
 const repeated=repeatedTimeFields(c);
 const fields=c.fields.filter(k=>{
  if(repeated.has(k)||internalFields.has(k))return false;
  if(['terms_json','criteria_json'].includes(k)&&JSON.stringify(conditionFields(c.before?.[k]))===JSON.stringify(conditionFields(c.after?.[k])))return false;
  if(c.action!=='create')return true;
  const v=c.after[k];
  if(v==null||v===''||v==='[]'||k==='sort_order'||k==='order_key')return false;
  if((k==='title'||k==='label')&&c.name===v)return false;
  if(k==='item_id'&&c.entity==='placements'&&(s?labelFor(s,'item',v):labels?.[v])===c.name)return false;
  if(k==='label_snapshot'&&c.after.place_id&&(labels?.[c.after.place_id]===v||s?.places?.some(p=>p.id===c.after.place_id&&p.name===v)))return false;
  if(k==='place_match_override'&&v==='none')return false;
  if(k==='fixed_external'&&!v||k==='origin'&&v==='manual')return false;
  if(k==='event_timezone'&&!c.after.starts_at&&!c.after.ends_at)return false;
  if(c.entity==='items'&&k==='activation_scope_id'&&c.after.kind!=='task')return false;
  if(c.entity==='placements'&&['start_timezone','end_timezone'].includes(k)&&c.after.precision==='unscheduled')return false;
  return true;
 });
 return {...c,fields};
}
const changeTerms={
 role:{lodging:'Жильё',arrival:'Прибытие',departure:'Отправление',reference:'Справочно',visit:'Посещение'},
 location_state:{chosen:'Выбрано',candidates:'Есть кандидаты',unspecified:'Не указано'},
 action:{review:'Проверить билет или бронь',cancel:'Отмена',exchange:'Обмен'},
 relation:{produce:'Обеспечивает выполнение требования',finish_before_start:'Следующий пункт начинается после окончания первого'},
 priority:{high:'Высокий',low:'Низкий',critical:'Срочный'},
 kind:{...constraintLabels,...deadlineLabels},
 mode:{manual:'Вручную',relative:'Относительно события'},
 anchor:{start:'Начало',end:'Окончание'},aggregate:{min:'Самый ранний срок'},
 place_match_override:{none:'Нет',verified:'Да'},
 state:{closed:'Закрыто'},
 part_of_day:{morning:'Утро',afternoon:'День',evening:'Вечер',night:'Ночь'}
};
export function routeChangeValue(key,v,labels={}){
 if(v==null||v==='')return;
 if(key==='fits')return v?'Подходит':'Не подходит';
 if(['enabled','route_checked'].includes(key))return v?'Да':'Нет';
 if(key==='stay_nights_json')return nightRanges(JSON.parse(v)).map(nightLabel).join(', ')||'—';
 if(key==='desired_json'){
  const slot=JSON.parse(v),time=compactWhen(slot,{year:true,transport:true});
  return slot.intended_duration_minutes==null?time:time+' · '+slot.intended_duration_minutes+' мин';
 }
 if(key==='ticket_subjects_json')return JSON.parse(v).map(part=>{
  const name=labels[part.service_id]||labels[part.purchase_task_id]||'Билет';
  const needs=(part.need_ids||[]).map(id=>labels[id]||'Требование').filter(label=>label!==name);
  return [name,...needs].join(' · ');
 }).join(', ')||'—';
 if(key==='terms_json'||key==='criteria_json')return conditions(v,labels);
 if(['start_timezone','end_timezone','event_timezone','timezone','rule_timezone'].includes(key))return zoneName(v);
 if(key==='values_json')return constraintText(JSON.parse(v));
 if(key==='transport_json'){
  const t=transportInfo({transport_json:v});
  return [t.label,t.number,t.departure,t.arrival,...t.stops].filter(Boolean).join(' · ');
 }
 if(key==='fixed_external')return v?'Да':'Нет';
 if(key==='source_urls'&&typeof v==='string'&&v.startsWith('['))return JSON.parse(v).join(', ')||'—';
 const names=changeTerms[key];
 if(names&&Object.hasOwn(names,v))return names[v];
}
