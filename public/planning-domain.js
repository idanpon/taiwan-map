import { validDate, dayInZone } from './planning-model.js';

export const foundationCapabilities = Object.freeze({
  placements: true, stable_links: true, changesets: true,
  requirements: false, bookings: false, route_options: false, documents: false,
  time_constraints: false, group_shift: false, approved_slots: false,
});
export class PlanningDomainError extends Error {
  constructor(code, message, status = 422) { super(message); this.code = code; this.status = status; }
}
const invalid = (code, message, status) => { throw new PlanningDomainError(code, message, status); };
const object = value => value && typeof value === 'object' && !Array.isArray(value);
function closed(value, keys) {
  if (!object(value) || Object.keys(value).some(k => !keys.includes(k)))
    invalid('INVALID_COMMAND', 'Неизвестное поле или неверная структура команды.', 400);
}
const identityFields = ['title', 'description', 'note', 'priority', 'assignee_id'];
const placementFields = ['date_start', 'date_end', 'starts_at', 'ends_at', 'start_timezone', 'end_timezone', 'precision', 'part_of_day', 'intended_duration_minutes', 'order_key'];
const commandFields = {
  create_item: ['id', 'data'], edit_item: ['id', 'expected_version', 'data'],
  upsert_placement: ['id', 'expected_version', 'data'],
  link_place: ['id', 'placement_id', 'expected_version', 'data'],
  unlink_place: ['id', 'expected_version'],
};
export function normalizeCommands(input) {
  if (!Array.isArray(input) || !input.length || input.length > 100)
    invalid('INVALID_COMMANDS', 'Пакет должен содержать от 1 до 100 команд.', 400);
  const keys = new Set();
  for (const command of input) {
    if (!object(command) || !Object.hasOwn(commandFields, command.type))
      invalid('UNSUPPORTED_COMMAND', 'Эта операция пока не поддерживается новой моделью.', 422);
    closed(command, ['key', 'type', ...commandFields[command.type]]);
    if (typeof command.key !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(command.key) || ['__proto__','constructor','prototype'].includes(command.key) || keys.has(command.key))
      invalid('INVALID_COMMAND_KEY', 'Нужны уникальные ключи команд.', 400);
    keys.add(command.key);
    if (command.type === 'create_item') closed(command.data, ['kind', ...identityFields]);
    if (command.type === 'edit_item') closed(command.data, identityFields);
    if (command.type === 'upsert_placement') closed(command.data, placementFields);
    if (command.type === 'link_place') closed(command.data, ['place_id', 'role', 'selection', 'label_snapshot', 'sort_order']);
    if (command.type !== 'create_item' && command.type !== 'link_place' && (!Number.isSafeInteger(command.expected_version) || command.expected_version < 1))
      invalid('EXPECTED_VERSION_REQUIRED', 'Укажите ожидаемую версию.', 400);
    if (command.type === 'link_place' && (!Number.isSafeInteger(command.expected_version) || command.expected_version < 0))
      invalid('EXPECTED_VERSION_REQUIRED', 'Для новой связи укажите версию 0.', 400);
  }
  return structuredClone(input);
}
export function validId(id) { return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id); }
function reference(value, ids, entity) {
  if (object(value)) {
    closed(value, ['command', 'entity']);
    if (value.entity !== entity || !Object.hasOwn(ids,value.command) || !ids[value.command]?.[entity])
      invalid('INVALID_REFERENCE', 'Ссылка на команду не найдена или имеет другой тип.');
    return ids[value.command][entity];
  }
  if (!validId(value)) invalid('INVALID_REFERENCE', 'Укажите ID записи или типизированную ссылку.');
  return value;
}
function checkVersion(row, command) {
  if (!row || row.archived_at != null) invalid('TARGET_UNAVAILABLE', 'Связанная запись недоступна.', 404);
  if (row.version !== command.expected_version) invalid('VERSION_CONFLICT', 'Запись изменена. Обновите предварительный просмотр.', 409);
}
function textField(value, name, max, required = false) {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim()))
    invalid('INVALID_TEXT', 'Проверьте поле «' + name + '».');
}
function validateIdentity(item, sources) {
  textField(item.title, 'Название', 300, true);
  textField(item.description, 'Описание', 10000); textField(item.note, 'Заметка', 5000);
  if (!['low', 'normal', 'high', 'critical'].includes(item.priority)) invalid('INVALID_PRIORITY', 'Неизвестный приоритет.');
  if (item.assignee_id !== null && !sources.users.some(u => u.id === item.assignee_id && !u.disabled))
    invalid('INVALID_ASSIGNEE', 'Ответственный недоступен.');
}
const zoneValid = value => {
  try { return typeof value === 'string' && Boolean(new Intl.DateTimeFormat('en', { timeZone: value }).format()); } catch { return false; }
};
function validatePlacement(p, item) {
  if (!['unscheduled', 'day', 'part_of_day', 'approximate', 'exact'].includes(p.precision)) invalid('INVALID_PRECISION', 'Укажите точность времени.');
  for (const key of ['date_start', 'date_end']) if (p[key] !== null && !validDate(p[key])) invalid('INVALID_DATE', 'Некорректная дата.');
  for (const key of ['starts_at', 'ends_at']) if (p[key] !== null) {
    if (typeof p[key] !== 'string' || !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{3})?Z$/.test(p[key]) || !validDate(p[key].slice(0,10)) || !Number.isFinite(Date.parse(p[key])))
      invalid('INVALID_INSTANT', 'Укажите корректный момент в UTC.');
  }
  if (!Number.isSafeInteger(p.order_key) || Math.abs(p.order_key) > 1000000) invalid('INVALID_ORDER', 'Некорректный порядок.');
  if (p.intended_duration_minutes !== null && (!Number.isSafeInteger(p.intended_duration_minutes) || p.intended_duration_minutes <= 0))
    invalid('INVALID_DURATION', 'Длительность должна быть положительным целым числом минут.');
  for (const key of ['start_timezone', 'end_timezone']) if (p[key] !== null && !zoneValid(p[key])) invalid('INVALID_TIMEZONE', 'Некорректный часовой пояс.');
  if (p.precision === 'unscheduled' && [p.date_start,p.date_end,p.starts_at,p.ends_at,p.part_of_day].some(v => v !== null))
    invalid('UNSCHEDULED_WITH_TIME', 'У нераспределённого пункта нет дат и времени.');
  if (['day','part_of_day'].includes(p.precision) && (!(p.date_start || p.date_end) || p.starts_at || p.ends_at))
    invalid('DAY_WITH_INSTANT', 'Для этого режима нужны только календарные даты.');
  if ((p.precision === 'part_of_day') !== (p.part_of_day !== null) || (p.part_of_day !== null && !['morning','afternoon','evening','night'].includes(p.part_of_day)))
    invalid('INVALID_PART_OF_DAY', 'Проверьте часть дня.');
  if (p.precision === 'exact' && (!p.starts_at || !p.ends_at || Date.parse(p.starts_at) >= Date.parse(p.ends_at)))
    invalid('INVALID_INTERVAL', 'Для точного интервала нужны начало и окончание.');
  if (p.precision === 'approximate' && ![p.starts_at,p.ends_at,p.date_start,p.date_end].some(Boolean))
    invalid('EMPTY_APPROXIMATE', 'Укажите известные границы приблизительного времени.');
  for (const [at,date,tz] of [['starts_at','date_start','start_timezone'],['ends_at','date_end','end_timezone']]) {
    if (p[at] && (!p[tz] || p[date] !== dayInZone(p[at],p[tz]))) invalid('LOCAL_DATE_MISMATCH', 'Местная дата не соответствует моменту и часовому поясу.');
  }
  if (p.starts_at && p.ends_at) {
    if (Date.parse(p.starts_at) >= Date.parse(p.ends_at)) invalid('INVALID_INTERVAL', 'Окончание должно быть позже начала.');
    if (p.intended_duration_minutes !== null && Date.parse(p.ends_at)-Date.parse(p.starts_at) !== p.intended_duration_minutes*60000)
      invalid('DURATION_MISMATCH', 'Длительность не совпадает с интервалом.');
  }
  if (item.kind !== 'transport' && p.date_start && p.date_end && p.date_start > p.date_end) invalid('INVALID_DATE_RANGE', 'Нарушен порядок дат.');
  if (item.kind === 'stay' && p.precision !== 'unscheduled' && (!p.date_start || !p.date_end || p.date_start >= p.date_end))
    invalid('INVALID_STAY_RANGE', 'Для жилья нужны даты заселения и выезда.');
}
function assertEditablePlacement(original, item, sources) {
  if (!original) return;
  if (item.state === 'done' || item.state === 'cancelled' || item.fixed_external || item.route_owner_decision_id || original.commitment === 'approved' ||
      sources.constraints.some(c => c.placement_id === original.id && c.archived_at == null) ||
      sources.need_targets.some(t => t.placement_id === original.id && t.archived_at == null))
    invalid('ADVANCED_CHANGE_REQUIRED', 'У пункта есть факт выполнения, подтверждение или ограничение. Этот перенос будет доступен на следующем этапе.');
}

// Pure final-graph evaluation shared by preview and apply. No persistence/clock/AI.
export function evaluateFoundation(snapshot, input, ids, { actorId, now }) {
  const commands = normalizeCommands(input), sources = structuredClone(snapshot.sources);
  const root = sources.scopes.find(s => !s.parent_scope_id && s.archived_at == null);
  if (!root) invalid('ROOT_SCOPE_MISSING', 'Корневая область поездки не найдена.');
  const before = snapshot.sources, dirty = new Map(), touched = new Set(), seen = new Set();
  const audit = { version: 1, created_at: now, updated_at: now, created_by: actorId, updated_by: actorId, archived_at: null, archived_by: null };
  function mark(kind, row) {
    const key = kind + ':' + row.id;
    dirty.set(key, { collection: kind, row });
  }
  function uniqueTarget(kind, id) {
    const key=kind+':'+id;
    if (seen.has(key)) invalid('DUPLICATE_TARGET', 'Объедините изменения одной записи в одну команду.');
    seen.add(key);
  }
  // Allocate all new items first, allowing typed references independent of command order.
  for (const c of commands.filter(c => c.type === 'create_item')) {
    if (sources.items.length >= 1000) invalid('ITEM_LIMIT', 'Достигнут лимит 1000 записей.');
    const id = ids[c.key]?.item;
    if (!validId(id) || sources.items.some(i => i.id === id)) invalid('ID_CONFLICT', 'ID новой записи уже занят.',409);
    if (!['task','visit','stay','transport'].includes(c.data.kind)) invalid('UNSUPPORTED_KIND', 'Создание решений будет доступно вместе с вариантами.');
    const item = { id, trip_id: snapshot.trip.id, kind: c.data.kind, title: '', description: '', note: '', priority: 'normal', assignee_id: null,
      state: 'open', completed_at: null, date_start: null, date_end: null, starts_at: null, ends_at: null,
      event_timezone: snapshot.trip.timezone, sort_order: 0, fixed_external: 0, source_urls: '[]', selected_option_id: null,
      transport_json: c.data.kind === 'transport' ? JSON.stringify({mode:'other',arrival_timezone:snapshot.trip.timezone,service_number:'',departure_details:'',arrival_details:'',stops:[]}) : null,
      activation_scope_id: root.id, route_owner_decision_id: null, decision_mode: null,
      task_activation: c.data.kind === 'task' ? 'independent' : null, completion_placement_id: null, completion_snapshot_json: null, ...audit, ...c.data };
    validateIdentity(item,sources); sources.items.push(item); mark('items',item); touched.add(id);
    if (item.kind !== 'task') {
      const p = { id: ids[c.key].placement, trip_id:snapshot.trip.id, item_id:id, scope_id:root.id,
        participation:'included',commitment:'tentative',precision:'unscheduled',date_start:null,date_end:null,starts_at:null,ends_at:null,
        start_timezone:null,end_timezone:null,part_of_day:null,intended_duration_minutes:null,order_key:0,location_state:'unspecified',...audit };
      sources.placements.push(p);mark('placements',p);
    }
  }
  for (const c of commands.filter(c => c.type !== 'create_item')) {
    if (c.type === 'edit_item') {
      const id=reference(c.id,ids,'item'), item=sources.items.find(i=>i.id===id);
      checkVersion(before.items.find(i=>i.id===id),c); uniqueTarget('items',id);
      Object.assign(item,c.data);validateIdentity(item,sources);mark('items',item);touched.add(id);
    } else if (c.type === 'upsert_placement') {
      const id=reference(c.id,ids,'placement'), p=sources.placements.find(v=>v.id===id), original=before.placements.find(v=>v.id===id);
      if (original) checkVersion(original,c);
      else if (!p || c.expected_version !== 1) invalid('TARGET_UNAVAILABLE','Размещение недоступно.',404);
      uniqueTarget('placements',id);
      const item=sources.items.find(i=>i.id===p.item_id);
      assertEditablePlacement(original,item,before);
      Object.assign(p,c.data);
      // Derive dates only when an instant/timezone changes and caller omitted the date.
      for (const [at,date,tz] of [['starts_at','date_start','start_timezone'],['ends_at','date_end','end_timezone']])
        if (p[at] && zoneValid(p[tz]) && !Object.hasOwn(c.data,date) && (Object.hasOwn(c.data,at)||Object.hasOwn(c.data,tz))) p[date]=dayInZone(p[at],p[tz]);
      validatePlacement(p,item);mark('placements',p);touched.add(item.id);
    } else {
      const id = c.type === 'link_place' && c.expected_version === 0 ? ids[c.key]?.link : reference(c.id,ids,'link');
      let link=sources.placement_places.find(l=>l.id===id);
      if (c.type === 'link_place' && c.expected_version===0) {
        if (!validId(id)||link) invalid('ID_CONFLICT','ID связи уже занят.',409);
        const pid=reference(c.placement_id,ids,'placement');
        link={id,trip_id:snapshot.trip.id,placement_id:pid,place_id:null,role:'visit',selection:'chosen',label_snapshot:'',coordinate_snapshot_json:null,sort_order:0,...audit};
        sources.placement_places.push(link);
      } else checkVersion(before.placement_places.find(l=>l.id===id),c);
      uniqueTarget('placement_places',id);
      const p=sources.placements.find(p=>p.id===link.placement_id && p.archived_at==null), item=p&&sources.items.find(i=>i.id===p.item_id);
      if (!p||!item||item.archived_at!=null) invalid('TARGET_UNAVAILABLE','Пункт связи недоступен.',404);
      assertEditablePlacement(before.placements.find(v=>v.id===p.id),item,before);
      if (c.type === 'unlink_place') {link.archived_at=now;link.archived_by=actorId;}
      else {
        if (c.expected_version>0 && reference(c.placement_id,ids,'placement')!==link.placement_id) invalid('LINK_OWNER_CHANGED','Нельзя переназначить существующую связь другому пункту.');
        Object.assign(link,c.data);
        const place=link.place_id===null?null:sources.places.find(p=>p.id===link.place_id);
        if (link.place_id!==null&&!place) invalid('PLACE_UNAVAILABLE','Место недоступно.',404);
        if (place&&!Object.hasOwn(c.data,'label_snapshot'))link.label_snapshot=place.name;
        textField(link.label_snapshot,'Место',300,true);
        if (!['visit','lodging','departure','arrival','reference'].includes(link.role)||!['chosen','candidate'].includes(link.selection)||
            !Number.isSafeInteger(link.sort_order)||Math.abs(link.sort_order)>1000000)invalid('INVALID_PLACE_LINK','Проверьте роль, выбор и порядок места.');
        if ((link.role==='lodging'&&item.kind!=='stay')||(['departure','arrival'].includes(link.role)&&item.kind!=='transport')||(link.role==='visit'&&item.kind!=='visit'))
          invalid('INVALID_PLACE_ROLE','Роль места не соответствует пункту.');
      }
      mark('placement_places',link);mark('placements',p);touched.add(item.id);
    }
  }
  for (const id of touched) {
    const item=sources.items.find(i=>i.id===id), p=sources.placements.find(p=>p.item_id===id&&p.archived_at==null);
    if (p) {
      const links=sources.placement_places.filter(l=>l.placement_id===p.id&&l.archived_at==null);
      for (const role of ['lodging','departure','arrival'])
        if (links.filter(l=>l.role===role&&l.selection==='chosen').length>1)invalid('DUPLICATE_CHOSEN_ROLE','Для этой роли можно выбрать только одно место.');
      if (dirty.has('placements:'+p.id)) {
        const locations=links.filter(l=>l.role!=='reference');
        p.location_state=locations.some(l=>l.selection==='chosen')?'chosen':locations.length?'candidates':'unspecified';
        validatePlacement(p,item);
        if(item.kind==='stay'&&p.precision!=='unscheduled'&&p.location_state==='chosen'&&!p.start_timezone)
          invalid('STAY_TIMEZONE_REQUIRED','Для выбранного жилья с датами нужен часовой пояс.');
        Object.assign(item,{date_start:p.date_start,date_end:p.date_end,starts_at:p.starts_at,ends_at:p.ends_at,event_timezone:p.start_timezone||snapshot.trip.timezone,sort_order:p.order_key});
      }
    }
    mark('items',item);
  }
  const changes=[];
  for (const {collection,row} of dirty.values()) {
    const old=before[collection].find(v=>v.id===row.id)||null;
    row.version=old?old.version+1:1;row.updated_at=now;row.updated_by=actorId;
    changes.push({collection,id:row.id,before:old,after:row});
  }
  return { sources, changes, issues: changes.some(c=>c.collection==='placements')?[{code:'SCHEDULE_NOT_VERIFIED',severity:'info',message:'Предварительное размещение. Проверка слотов, дороги и готовности будет доступна на следующих этапах.'}]:[] };
}
