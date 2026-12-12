import { transaction, all, one, run } from './sqlite.mjs';
import { TRIP, Problem } from './auth.mjs';
import { refreshItemReminders, reminderAnchor } from './reminders.mjs';
import { normalizeCommands, evaluateFoundation, foundationCapabilities, PlanningDomainError, validId } from '../public/planning-domain.js';
import { authorizePlanning, requireModel3, readSources, sourceTables, insertRow, updateRow, fingerprint, problem } from './planning-domain-store.mjs';

const TTL = 15 * 60 * 1000;
function domain(fn) {
  try { return fn(); } catch (e) {
    if (!(e instanceof PlanningDomainError)) throw e;
    const error = new Problem(e.status, e.message); error.details={code:e.code}; throw error;
  }
}
function closed(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(k=>!keys.includes(k)))
    problem(400,'INVALID_REQUEST','Неизвестное поле или неверная структура запроса.');
}
function commandBody(body) {
  if(body.version!==3)problem(400,'UNSUPPORTED_SCHEMA','Требуется версия команд 3.');
  return domain(()=>normalizeCommands(body.commands));
}
function allocate(commands, previous={}) {
  const ids=structuredClone(previous);
  for(const c of commands){
    ids[c.key] ??= {};
    if(c.type==='create_item'){
      if(c.id!==undefined&&!validId(c.id))problem(400,'INVALID_ID','Некорректный ID новой записи.');
      if(c.id && ids[c.key].item && c.id!==ids[c.key].item)problem(409,'STABLE_ID_CHANGED','ID уже выделен этому ключу команды.');
      ids[c.key].item ??= c.id||crypto.randomUUID();
      if(c.data.kind!=='task')ids[c.key].placement ??= crypto.randomUUID();
    }
    if(c.type==='link_place'&&c.expected_version===0){
      if(c.id!==undefined&&!validId(c.id))problem(400,'INVALID_ID','Некорректный ID новой связи.');
      if(c.id&&ids[c.key].link&&c.id!==ids[c.key].link)problem(409,'STABLE_ID_CHANGED','ID связи уже выделен.');
      ids[c.key].link ??= c.id||crypto.randomUUID();
    }
  }
  return ids;
}
function draft(db,user,id){
  const row=one(db,'SELECT * FROM planning_changesets WHERE id=? AND trip_id=? AND author_id=?',id,TRIP,user.id);
  if(!row)problem(404,'CHANGESET_UNAVAILABLE','Черновик недоступен.');
  return row;
}
function draftResponse(row){
  return {id:row.id,version:row.version,status:row.status,commands:JSON.parse(row.commands_json),stable_ids:JSON.parse(row.stable_ids_json),
    preview:row.preview_json?JSON.parse(row.preview_json):null,expires_at:row.expires_at};
}
function mutable(row,version){
  if(row.version!==version)problem(409,'CHANGESET_VERSION_CONFLICT','Черновик изменился.');
  if(['applied','cancelled'].includes(row.status))problem(409,'CHANGESET_CLOSED','Пакет уже закрыт.');
}
function evaluate(db,user,commands,ids,now,expectedHash=null){
  const snapshot=readSources(db);
  const reminders=all(db,'SELECT r.* FROM planning_reminders r JOIN planning_items i ON i.id=r.item_id WHERE i.trip_id=? ORDER BY r.id',TRIP);
  const hash=fingerprint({snapshot,reminders,commands,ids,policy_version:1});
  if(expectedHash!==null&&hash!==expectedHash)problem(409,'PREVIEW_STALE','Данные поездки изменились. Пересмотрите последствия.');
  const result=domain(()=>evaluateFoundation(snapshot,commands,ids,{actorId:user.id,now}));
  const moved=new Set(result.changes.filter(c=>c.collection==='items'&&c.before&&JSON.stringify(reminderAnchor(c.before))!==JSON.stringify(reminderAnchor(c.after))).map(c=>c.id));
  const affected=reminders.filter(r=>moved.has(r.item_id)&&r.enabled&&r.sent_generation!==r.generation);
  const reminderImpact={mine:affected.filter(r=>r.user_id===user.id).map(r=>({id:r.id,item_id:r.item_id,version:r.version,action:'recalculate_date'})),others_count:affected.filter(r=>r.user_id!==user.id).length};
  return {snapshot,result,reminderImpact,hash};
}
export function readModel3(db,user,now=Date.now()){
  return transaction(db,()=>{
    authorizePlanning(db,user);requireModel3(db);
    const snapshot=readSources(db), s=snapshot.sources;
    return {schema_version:3,revision:snapshot.trip.planning_revision,timezone_revision:snapshot.trip.timezone_revision,
      policy_version:1,evaluated_at:now,next_evaluation_at:null,capabilities:foundationCapabilities,...snapshot,
      working:{scope_ids:s.scopes.filter(x=>!x.parent_scope_id&&x.archived_at==null).map(x=>x.id),
        placement_ids:s.placements.filter(x=>x.archived_at==null&&x.participation==='included'&&s.scopes.some(scope=>scope.id===x.scope_id&&!scope.parent_scope_id&&scope.archived_at==null)).map(x=>x.id)},
      derived:{completeness:{readiness:'unsupported',schedule:'unsupported',route_options:'unsupported'},issues:[]}};
  });
}
export function evaluatePlanning(db,user,body,now=Date.now()){
  closed(body,['version','commands']);
  return transaction(db,()=>{
    authorizePlanning(db,user);requireModel3(db);
    const commands=commandBody(body),ids=allocate(commands),e=evaluate(db,user,commands,ids,now);
    return {schema_version:3,context:'preview',revision:e.snapshot.trip.planning_revision,stable_ids:ids,changes:e.result.changes,issues:e.result.issues,reminder_impact:e.reminderImpact,capabilities:foundationCapabilities};
  });
}
export function createChangeset(db,user,body,now=Date.now()){
  closed(body,['version','commands']);
  return transaction(db,()=>{
    authorizePlanning(db,user,true);requireModel3(db);
    const commands=commandBody(body), ids=allocate(commands), id=crypto.randomUUID();
    run(db,"INSERT INTO planning_changesets(id,trip_id,author_id,status,commands_json,stable_ids_json,created_at,updated_at) VALUES(?,?,?,'draft',?,?,?,?)",id,TRIP,user.id,JSON.stringify(commands),JSON.stringify(ids),now,now);
    return draftResponse(draft(db,user,id));
  });
}
export function getChangeset(db,user,id){
  return transaction(db,()=>{authorizePlanning(db,user);requireModel3(db);return draftResponse(draft(db,user,id));});
}
export function updateChangeset(db,user,id,body,now=Date.now()){
  closed(body,['version','expected_version','commands']);
  return transaction(db,()=>{
    authorizePlanning(db,user,true);requireModel3(db);
    const row=draft(db,user,id);mutable(row,body.expected_version);
    const commands=commandBody(body), ids=allocate(commands,JSON.parse(row.stable_ids_json));
    run(db,"UPDATE planning_changesets SET version=version+1,status='draft',commands_json=?,stable_ids_json=?,preview_json=NULL,base_revision=NULL,fingerprint=NULL,expires_at=NULL,updated_at=? WHERE id=?",JSON.stringify(commands),JSON.stringify(ids),now,id);
    return draftResponse(draft(db,user,id));
  });
}
export function previewChangeset(db,user,id,body,now=Date.now()){
  closed(body,['version']);
  return transaction(db,()=>{
    authorizePlanning(db,user,true);requireModel3(db);
    const row=draft(db,user,id);mutable(row,body.version);
    const e=evaluate(db,user,JSON.parse(row.commands_json),JSON.parse(row.stable_ids_json),now);
    const preview={context:'working',revision:e.snapshot.trip.planning_revision,fingerprint:e.hash,changes:e.result.changes,issues:e.result.issues,reminder_impact:e.reminderImpact,capabilities:foundationCapabilities,allowed_acknowledgements:[]};
    run(db,"UPDATE planning_changesets SET version=version+1,status='ready',preview_json=?,base_revision=?,fingerprint=?,expires_at=?,updated_at=? WHERE id=?",JSON.stringify(preview),preview.revision,e.hash,now+TTL,now,id);
    return draftResponse(draft(db,user,id));
  });
}
function receipt(db,user,key,hash){
  if(typeof key!=='string'||key.length<1||key.length>128)problem(400,'IDEMPOTENCY_KEY_REQUIRED','Укажите ключ повторного применения.');
  const previous=one(db,'SELECT request_hash,result_json FROM planning_operations WHERE trip_id=? AND actor_id=? AND idempotency_key=?',TRIP,user.id,key);
  if(previous&&previous.request_hash!==hash)problem(409,'IDEMPOTENCY_CONFLICT','Этот ключ использован для другого запроса.');
  return previous ? JSON.parse(previous.result_json) : null;
}
function persist(db,user,e,{key,hash,changesetId=null,now}){
  // Targets before their FK children; no DELETE/INSERT rewrite or disabled FKs.
  const rank={items:0,placements:1,placement_places:2};
  const changes=[...e.result.changes].sort((a,b)=>rank[a.collection]-rank[b.collection]);
  for(const change of changes){
    const table=sourceTables[change.collection];
    if(change.before)updateRow(db,table,change.after);else insertRow(db,table,change.after);
  }
  for(const change of changes.filter(c=>c.collection==='items'&&c.before))refreshItemReminders(db,change.before,change.after,now);
  const operationId=crypto.randomUUID(),result={schema_version:3,operation_id:operationId,revision:one(db,'SELECT planning_revision FROM trips WHERE id=?',TRIP).planning_revision,
    changed:changes.map(c=>({type:c.collection,id:c.id,version:c.after.version}))};
  insertRow(db,'planning_operations',{id:operationId,trip_id:TRIP,actor_id:user.id,idempotency_key:key,request_hash:hash,changeset_id:changesetId,result_json:JSON.stringify(result),applied_at:now});
  const eventId=crypto.randomUUID();
  insertRow(db,'planning_events',{id:eventId,trip_id:TRIP,item_id:null,actor_id:user.id,action:'model3_apply',payload:JSON.stringify({changes,issues:e.result.issues}),created_at:now,operation_id:operationId});
  for(const id of new Set(changes.filter(c=>c.collection==='items').map(c=>c.id)))
    run(db,'INSERT INTO planning_event_refs(event_id,item_id) VALUES(?,?)',eventId,id);
  for(const id of new Set(changes.filter(c=>c.collection==='placements').map(c=>c.id)))
    run(db,'INSERT INTO planning_event_refs(event_id,placement_id) VALUES(?,?)',eventId,id);
  return result;
}
export function applyChangeset(db,user,id,body,now=null){
  closed(body,['version','fingerprint','idempotency_key','acknowledgements']);
  if(body.acknowledgements!==undefined&&(!Array.isArray(body.acknowledgements)||body.acknowledgements.length))problem(400,'UNSUPPORTED_ACKNOWLEDGEMENT','Этот этап не допускает обход ограничений.');
  return transaction(db,()=>{
    // The lock may have waited: expiry is checked against the time after acquisition.
    now ??= Date.now();
    authorizePlanning(db,user,true);requireModel3(db);
    const row=draft(db,user,id),hash=fingerprint({id,body});
    const previous=receipt(db,user,body.idempotency_key,hash);if(previous)return previous;
    mutable(row,body.version);
    if(row.status!=='ready'||row.fingerprint!==body.fingerprint||row.expires_at<=now)
      problem(409,'PREVIEW_STALE','Предпросмотр устарел. Обновите его; черновик сохранён.');
    const e=evaluate(db,user,JSON.parse(row.commands_json),JSON.parse(row.stable_ids_json),now,row.fingerprint);
    const result=persist(db,user,e,{key:body.idempotency_key,hash,changesetId:id,now});
    run(db,"UPDATE planning_changesets SET version=version+1,status='applied',applied_result_json=?,updated_at=? WHERE id=?",JSON.stringify(result),now,id);
    return result;
  });
}
// The only no-preview domain write: metadata, with the same authorization/audit/receipt.
export function applyMetadataCommands(db,user,body,now=Date.now()){
  closed(body,['version','commands','idempotency_key']);
  return transaction(db,()=>{
    authorizePlanning(db,user,true);requireModel3(db);
    const commands=commandBody(body);
    if(commands.some(c=>c.type!=='edit_item'))problem(409,'PREVIEW_REQUIRED','Для этого изменения нужен предварительный просмотр.');
    const hash=fingerprint(body),previous=receipt(db,user,body.idempotency_key,hash);if(previous)return previous;
    return persist(db,user,evaluate(db,user,commands,{},now),{key:body.idempotency_key,hash,now});
  });
}
