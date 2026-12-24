import {closed,validId,checkVersion,invalid,PlanningDomainError,textField} from './planning-domain-common.js';
import {preparationEdges,taskConditions,conditionContext,requiredTaskOutcome} from './planning-preparation-graph.js';
const live=r=>r&&r.archived_at==null;
const collections=['preparation_links','task_prerequisites','decision_prerequisites'];
export const recoveryFields={
 change_preparation_link:['id','collection','expected_version','relation'],
 complete_preparation_task:['id','expected_version','actions','reason'],
 resolve_legacy_decision:['id','expected_version','mode','option_id','alternatives'],
};
export function validateRecoveryCommand(c){
 if(!validId(c.id)||!Number.isSafeInteger(c.expected_version)||c.expected_version<1)invalid('INVALID_COMMAND','Нужны ID и версия записи.',400);
 if(c.type==='change_preparation_link'&&(!collections.includes(c.collection)||!['order','required'].includes(c.relation)))invalid('INVALID_RELATION','Выберите тип связи.');
 if(c.type==='complete_preparation_task'){
  if(!Array.isArray(c.actions)||c.actions.length>100)invalid('INVALID_CONDITIONS','Проверьте список условий.');
  textField(c.reason??'','Пояснение',2000);
  for(const a of c.actions){closed(a,['collection','id','expected_version','source_version','action']);if(!collections.includes(a.collection)||!validId(a.id)||!['keep_open_once','complete_source','soften_link'].includes(a.action)||![a.expected_version,a.source_version].every(v=>Number.isSafeInteger(v)&&v>0))invalid('INVALID_CONDITIONS','Проверьте действие для каждого условия.');}
 }
 if(c.type==='resolve_legacy_decision'){
  if(!['resolve','reopen'].includes(c.mode)||c.mode==='resolve'&&!validId(c.option_id)||c.alternatives!==undefined&&(!c.alternatives||Array.isArray(c.alternatives)||typeof c.alternatives!=='object'||Object.entries(c.alternatives).some(([id,v])=>!validId(id)||!['keep','hide'].includes(v))))invalid('INVALID_DECISION','Проверьте вариант и связанные места.');
 }
}
export function recoveryAllocations(c){
 if(c.type==='change_preparation_link')return ['link'];
 if(c.type==='complete_preparation_task')return ['completion',...c.actions.flatMap((_,n)=>['exception_'+n,'link_'+n])];
 return [];
}
export function recoveryContext({sources:s,before,ids,audit,mark,now,actorId,trip,legacyPreviews=[]}){
 const pending=[],completed=new Set(),sourcesClosed=new Set();
 function version(collection,id,v){const row=before[collection]?.find(r=>r.id===id);checkVersion(row,{expected_version:v});return s[collection].find(r=>r.id===id);}
 function convert(e,relation,id){
  if(relation==='required'){
   const from=s.items.find(i=>i.id===e.from),to=s.items.find(i=>i.id===e.to);
   if(!live(from)||!live(to)||!['task','decision'].includes(from.kind)||to.kind!=='task')invalid('INVALID_REQUIRED_RELATION','Обязательное условие задачи — другая задача или решение. Для пункта маршрута используется потребность.');
  }
  let row=s[e.collection].find(r=>r.id===e.id);
  // Archive any migrated order duplicate before exposing the canonical required edge.
  for(const duplicate of s.preparation_links.filter(l=>live(l)&&l.id!==row.id&&l.previous_item_id===e.from&&l.next_item_id===e.to)){duplicate.archived_at=now;duplicate.archived_by=actorId;mark('preparation_links',duplicate);}
  if(e.collection==='preparation_links'){row.relation=relation;mark('preparation_links',row);}
  else {row.archived_at=now;row.archived_by=actorId;mark(e.collection,row);row={id,trip_id:trip.id,previous_item_id:e.from,next_item_id:e.to,relation,required_option_id:e.option??null,origin:e.collection+':'+e.id,...audit};s.preparation_links.push(row);mark('preparation_links',row);}
 }
 function done(task,key){if(!live(task)||task.kind!=='task'||!['open','in_progress'].includes(task.state))invalid('TASK_NOT_OPEN','Завершить можно открытую задачу.');task.state='done';task.completed_at=now;task.task_completion_key=key;mark('items',task);}
 function apply(c){
  if(c.type==='change_preparation_link'){
   version(c.collection,c.id,c.expected_version);const e=preparationEdges(s).find(e=>e.collection===c.collection&&e.id===c.id);if(!e)invalid('RELATION_CHANGED','Связь изменилась. Обновите карточку.',409);convert(e,c.relation,ids[c.key].link);
  }else if(c.type==='complete_preparation_task'){
   const task=version('items',c.id,c.expected_version),conditions=taskConditions(s,c.id).filter(e=>!e.satisfied),keys=new Set();
   if(c.actions.length!==conditions.length)invalid('CONDITIONS_CHANGED','Состав условий изменился. Нажмите «Обновить условия».',409);
   for(const [n,a] of c.actions.entries()){
    const key=a.collection+':'+a.id,e=conditions.find(e=>e.collection===a.collection&&e.id===a.id);
    if(!e||keys.has(key))invalid('CONDITIONS_CHANGED','Нужно одно действие для каждого открытого условия.',409);keys.add(key);
    version(a.collection,a.id,a.expected_version);const original=before.items.find(i=>i.id===e.from),source=s.items.find(i=>i.id===e.from);if(!original||original.version!==a.source_version)invalid('VERSION_CONFLICT','Задача-условие изменилась.',409);
    if(a.action==='complete_source'){
     if(requiredTaskOutcome(s,source.id))invalid('TASK_OUTCOME_REQUIRED','Откройте связанную задачу и укажите результат.');
     if(!sourcesClosed.has(source.id)){done(source,null);sourcesClosed.add(source.id);}
    }
    else if(a.action==='soften_link')convert(e,'order',ids[c.key]['link_'+n]);
    else pending.push({id:ids[c.key]['exception_'+n],task_id:c.id,completion_key:ids[c.key].completion,edge_collection:e.collection,edge_id:e.id,source_item_id:e.from,reason:c.reason||'',e});
   }
   done(task,ids[c.key].completion);completed.add(task.id);
  }else{
   const item=version('items',c.id,c.expected_version),p=legacyPreviews.find(p=>p.item_id===c.id);
   if(item.kind!=='decision'||s.decisions.some(d=>d.id===item.id)||!p)invalid('LEGACY_PREVIEW_REQUIRED','Для решения нужен актуальный серверный предпросмотр.');
   item.state=c.mode==='reopen'?'open':'done';item.selected_option_id=c.mode==='reopen'?null:c.option_id;item.completed_at=c.mode==='reopen'?null:now;mark('items',item);
  }
 }
 function finish(){
  for(const item of s.items){const old=before.items.find(i=>i.id===item.id);if(old&&(item.state!==old.state||item.selected_option_id!==old.selected_option_id||item.archived_at!==old.archived_at)){item.preparation_state_version=(old.preparation_state_version??1)+1;if(item.kind==='task'&&!completed.has(item.id))item.task_completion_key=null;mark('items',item);}}
  for(const p of pending){const {e,...data}=p,row={...data,trip_id:trip.id,context_json:conditionContext(s,e),...audit};s.task_completion_exceptions.push(row);mark('task_completion_exceptions',row);}
  const required=preparationEdges(s).filter(e=>e.kind==='required'),visiting=new Set(),visited=new Set();
  const pairs=new Set();for(const e of preparationEdges(s,{dedupe:false}).filter(e=>e.kind==='required')){const pair=e.from+':'+e.to;if(pairs.has(pair))invalid('DUPLICATE_LINK','Для этой пары уже есть обязательная связь. Измените существующую.');pairs.add(pair);}
  function visit(id){if(visiting.has(id))invalid('TASK_DEPENDENCY_CYCLE','Обязательные задачи образуют цикл.');if(visited.has(id))return;visiting.add(id);for(const e of required.filter(e=>e.to===id))visit(e.from);visiting.delete(id);visited.add(id);}
  for(const e of required)visit(e.to);
  for(const id of new Set([...completed,...sourcesClosed])){
   const blocked=taskConditions(s,id).filter(e=>!e.satisfied&&!e.exception);
   if(blocked.length){const err=new PlanningDomainError('TASK_PREREQUISITE_BLOCKED','У задачи «'+s.items.find(i=>i.id===id).title+'» остались обязательные условия. Разберите их отдельно; пакет не применён.');err.refs=blocked.map(e=>({type:'item',id:e.from}));throw err;}
  }
 }
 return {apply,finish};
}
