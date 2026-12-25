import {dateLabel} from './planning-model.js';
import {transportInfo} from './route-transport.js';
import {plannedNights,stayDays} from './planning-stay-nights.js';
import {civilDayStart} from './trip-timezones.js';
import {reachablePreparationItems} from './planning-preparation-graph.js';
import {live,activePlacement,nights,appliesToPlacement} from './planning-readiness.js';
import {comparisonSources,scopePath,scopeActive,excludedPlacementGroups} from './planning-scopes.js';
import {derivePlanning} from './planning-projection.js';
import {civil,localInstants} from './trip-timezones.js';
import {routeDecisionTitle,routeOptions,routeOptionName,issueRefs} from './planning-presentation.js';
import {sharedStayDay,choiceRanges,routeInterval} from './route-choice-actions.js';

export const ref=(command,entity)=>({command,entity});
export const byId=(s,collection,id)=>s[collection]?.find(r=>r.id===id);
export const activeRows=(s,collection)=>s[collection].filter(live);

export function placementScheduleIssues(schedule,id){
 return schedule.issues.filter(issue=>(issue.blocking||['PIN_MISMATCH','SCHEDULE_OVERLAP','STAY_NIGHT_OVERLAP','WINDOW_VIOLATION','DURATION_VIOLATION','TIME_CONSTRAINT_UNKNOWN','LONG_TRANSFER_REVIEW','TRANSITION_OVERRIDE_STALE','TIME_LINK_VIOLATION','TRANSITION_BUFFER_SHORT','TRANSITION_CONDITION_SHORT'].includes(issue.code))&&issueRefs(issue).some(r=>r.id===id));
}
export function placementPreparation(s,placementId){
 const needIds=new Set(activeRows(s,'need_targets').filter(t=>t.placement_id===placementId).map(t=>t.need_id));
 const needs=activeRows(s,'needs').filter(n=>needIds.has(n.id));
 const taskIds=new Set(activeRows(s,'need_tasks').filter(t=>needIds.has(t.need_id)&&(!t.purchase_placement_id||t.purchase_placement_id===placementId)).map(t=>t.task_id));
 const bindings=activeRows(s,'need_services').filter(t=>needIds.has(t.need_id));
 const p=byId(s,'placements',placementId);
 return {
  needs,
  tasks:activeRows(s,'items').filter(t=>taskIds.has(t.id)),
  services:activeRows(s,'services').filter(v=>bindings.some(l=>l.service_id===v.id&&appliesToPlacement(s,l.need_id,p,v)))
 };
}

export function bookingServices(s,bookingId){
 return activeRows(s,'services').filter(service=>service.booking_id===bookingId);
}

export function ticketRequirements(model,{mode='trip',day,search='',state='active',placementId}={}){
 if(mode==='scheduled_day'||!['','active','open','done'].includes(state))return [];
 const s=model.sources,query=search.trim().toLocaleLowerCase('ru');
 const ticketNeeds=model.derived.needs.filter(derived=>{
  const need=byId(s,'needs',derived.id);
  return need&&['admission','transport','accommodation'].includes(need.kind)&&need.lifecycle==='active';
 });
 const targetCounts=new Map();
 for(const derived of ticketNeeds)for(const target of derived.targets){
  targetCounts.set(target.placement_id,(targetCounts.get(target.placement_id)||0)+1);
 }
 return ticketNeeds.flatMap(derived=>{
  const need=byId(s,'needs',derived.id);
  return derived.targets.flatMap(target=>{
   if(placementId&&target.placement_id!==placementId)return [];
   const placement=byId(s,'placements',target.placement_id),item=byId(s,'items',placement?.item_id);
   if(!item||['done','cancelled'].includes(item.state))return [];
   if(mode==='linked_day'&&!placementDays(placement,item).includes(day))return [];
   if(query&&![item.title,need.label].some(text=>text.toLowerCase().includes(query)))return [];
   if(state==='done'?target.status!=='satisfied':state&&target.status==='satisfied')return [];
   const context=[item.title];
   if(targetCounts.get(placement.id)>1&&need.label!==item.title)context.push(need.label);
   if(derived.targets.length>1&&placement.date_start)context.push(dateLabel(placement.date_start));
   return [{need,placement,item,status:target.status,context:context.join(' · ')}];
  });
 });
}
// Select the entity whose optimistic version belongs to a command. Decision and
// item IDs can coincide, so resolving by ID alone is not sufficient.
export function commandVersionTarget(c,s){
 const special={ensure_preparation:['needs','need_id'],add_option:['decisions','decision_id'],add_variant_placement:['items','item_id']};
 const [collection,key]=special[c.type]||[];
 if(collection)return typeof c[key]==='string'?{collection,id:c[key]}:null;
 if(typeof c.id!=='string'||!c.expected_version)return null;
 const decision=['choose_working','accept_decision','reopen_decision','clear_working'].includes(c.type);
 if(decision)return {collection:'decisions',id:c.id};
 const matches=Object.entries(s).filter(([key,rows])=>key!=='decisions'&&Array.isArray(rows)&&rows.some(r=>r.id===c.id));
 // Caller-supplied IDs can coincide across collections. Never rebase an
 // ambiguous target; the server keeps the original optimistic check intact.
 return matches.length===1?{collection:matches[0][0],id:c.id}:null;
}
export function viewedModel(model,choices={}){
 const valid=Object.entries(choices).filter(([id,option])=>model.sources.decisions.some(d=>live(d)&&d.id===id&&d.resolution!=='accepted')&&model.sources.options.some(o=>live(o)&&o.id===option&&o.item_id===id));
 if(!valid.length)return model;
 const sources=comparisonSources(model.sources,valid.map(([decision_id,option_id])=>({decision_id,option_id})));
 return {...model,workingSources:model.workingSources||model.sources,sources,derived:derivePlanning(sources,model.evaluated_at)};
}
// A flight can land on an earlier local date. Only calendar bounds are
// sorted, never the endpoints or their UTC instants.
function dateBounds(p,item){
 const start=p.date_start||p.date_end,end=p.date_end||start;
 return item.kind==='transport'&&end<start?[end,start]:[start,end];
}
export function placementDays(p,item){
 const [start,end]=dateBounds(p,item);
 if(!start)return [];
 if(item.kind==='stay')return plannedNights(p);
 const days=nights(start,end);
 if(!days.length&&start!==end)return item.kind==='transport'?[start,end]:[];
 return [...days,end];
}
export function occursOnDay(placement,item,day){
 const [start,end]=dateBounds(placement,item);
 return item.kind==='stay'?plannedNights(placement).includes(day):Boolean(start&&day>=start&&day<=end);
}
const searchable=value=>String(value??'').trim().toLocaleLowerCase('ru');
function searchRecord(s,item,search,placement){
 if(!search)return true;
 const names=placement?(s.placement_places||[]).filter(l=>live(l)&&l.placement_id===placement.id&&l.selection==='chosen'):
  (s.legacy_places||[]).filter(l=>l.item_id===item.id);
 const text=[item.title,item.description,item.note];
 for(const l of names)text.push(byId(s,'places',l.place_id)?.name||l.label_snapshot||l.place_name);
 if(item.kind==='transport'){
  const {label,number,departure,arrival,stops}=transportInfo(item);
  text.push(label,number,departure,arrival,...stops,...names.map(l=>l.label_snapshot));
 }
 return searchable(text.join(' ')).includes(search);
}
function matchesPlacement(s,p,{kind='',state='',search=''},item=byId(s,'items',p.item_id)){
 return live(item)&&(!kind||item.kind===kind)&&matchesState(item,state)&&searchRecord(s,item,searchable(search),p);
}
function matchesState(item,state){
 return !state||(state==='active'?!['done','cancelled'].includes(item.state):item.state===state);
}
function deadlineDay(s,d){
 return d.local_date||(d.at?civil(d.at,byId(s,'deadlines',d.id)?.timezone||'Asia/Taipei').day:null);
}
export function preparationRows(model,{mode='trip',day,search='',state='active'}={}){
 const s=model.sources,query=searchable(search);
 // A released night no longer has a placement on that day. Its start date
 // remains on the service task, independently of any deadline.
 const cancellations=new Set();
 if(mode==='linked_day')for(const link of s.service_tasks){
  if(!live(link)||!link.stay_followup_json)continue;
  const follow=JSON.parse(link.stay_followup_json);
  if((follow.resolved??follow.sent??follow.nights).includes(day))cancellations.add(link.task_id);
 }
 const legacy=s.items.filter(i=>live(i)&&i.kind==='decision'&&!s.decisions.some(d=>d.id===i.id)).map(i=>({...i,derived:{applicable:true,blocked_by:[]}}));
 return [...model.derived.tasks.map(d=>({...byId(s,'items',d.id),derived:d})),...legacy].filter(t=>searchRecord(s,t,query)&&matchesState(t,state)).filter(t=>{
  if(mode==='trip')return true;
  if(mode==='scheduled_day')return model.derived.deadlines.some(d=>d.task_id===t.id&&deadlineDay(s,d)===day)||t.kind==='decision'&&t.date_start===day;
  if(cancellations.has(t.id))return true;
  const related=reachablePreparationItems(s,t.id),needIds=s.need_tasks.filter(l=>live(l)&&related.has(l.task_id)).map(l=>l.need_id);
  return s.placements.some(p=>activePlacement(s,p)&&placementDays(p,byId(s,'items',p.item_id)).includes(day)&&(related.has(p.item_id)||s.need_targets.some(l=>live(l)&&needIds.includes(l.need_id)&&l.placement_id===p.id)));
 });
}

// One target per task. The source of truth is the working route, even while
// the user browses a different option. Personal reminders are never included.
export function calendarDeadlines(model,{search='',prepState='active'}={}){
 const targets=new Map(model.derived.deadlines.filter(d=>d.task_id&&d.complete!==false).map(d=>[d.task_id,d]));
 const days=new Map();
 if(!targets.size)return days;
 for(const task of preparationRows(model,{search,state:prepState})){
  if(task.kind!=='task'||!task.derived.applicable||!['open','in_progress'].includes(task.state))continue;
  const target=targets.get(task.id),day=target&&deadlineDay(model.sources,target);
  if(!day)continue;
  if(!days.has(day))days.set(day,[]);
  days.get(day).push(task);
 }
 const instant=task=>{
  const at=targets.get(task.id).at;
  return at?Date.parse(at):Number.MAX_SAFE_INTEGER;
 };
 for(const tasks of days.values())tasks.sort((a,b)=>instant(a)-instant(b));
 return days;
}

export function calendarFacts(model,day,filters={}){
 const s=model.sources;
 const stays=new Set();
 let count=0;
 for(const p of s.placements){
  if(!live(p)||p.participation!=='included'||!scopeActive(s,p.scope_id))continue;
  const item=byId(s,'items',p.item_id);
  if(!live(item)||!occursOnDay(p,item,day)||!matchesPlacement(s,p,filters,item))continue;
  if(item.kind==='stay')stays.add(p.id);
  else if(item.kind==='visit'||item.kind==='transport')count++;
 }
 return {count,housing:model.derived.housing_coverage.some(c=>c.night===day&&stays.has(c.placement_id))};
}
const placementDate=p=>p.date_start||p.date_end;
const includedPlacement=p=>live(p)&&p.participation==='included';
export function routeDateSource(s,placement,{fromCommon=false}={}){
 const option=byId(s,'options',byId(s,'scopes',placement.scope_id)?.option_id);
 const decision=option&&byId(s,'decisions',option.item_id);
 if(!decision)return {placement,sourceVariant:null,sourceWorking:false};
 const options=routeOptions(s,decision.id);
 const working=options.find(o=>o.id===decision.working_option_id);
 const preferred=fromCommon&&decision.resolution!=='accepted'&&includedPlacement(placement)?(working||options[0]):option;
 const scope=preferred&&preferred.id!==option.id&&s.scopes.find(sc=>live(sc)&&sc.option_id===preferred.id);
 const source=scope&&s.placements.find(p=>p.item_id===placement.item_id&&p.scope_id===scope.id&&includedPlacement(p));
 const selected=source?preferred:option;
 return {placement:source||placement,sourceVariant:options.findIndex(o=>o.id===selected.id)+1||null,sourceWorking:selected.id===working?.id};
}
export function isExcludedPlacement(model,p){
 return p.participation==='excluded'||excludedRoutePlacements(model.sources,model.working).some(row=>row.id===p.id);
}
export function excludedRoutePlacements(s,working){
 const lastWorking=new Set(working?.restore_placement_ids);
 return excludedPlacementGroups(s).map(rows=>rows.find(p=>lastWorking.has(p.id))||
  rows.reduce((a,b)=>a.updated_at>=b.updated_at?a:b));
}
const timelineOrder=(a,b)=>a.date.localeCompare(b.date)||a.phase-b.phase||
 (a.startsAt||'').localeCompare(b.startsAt||'')||
 Number(a.type==='placement')-Number(b.type==='placement')||
 (a.row.order_key||0)-(b.row.order_key||0)||a.row.id.localeCompare(b.row.id);

function decisionPosition(s,decision,members,range){
 const gap=s.decision_gaps.find(g=>live(g)&&g.decision_id===decision.id);
 const gapDate=gap?.date_start||gap?.date_end;
 if(range){
  const zone=members.find(p=>p.start_timezone)?.start_timezone||'Asia/Taipei';
  const startsAt=new Date(range.start).toISOString();return {date:civil(startsAt,zone).day,startsAt,phase:1};
 }
 if(gapDate)return {date:gapDate,phase:2};
 const date=members.map(placementDate).filter(Boolean).sort()[0]||'9999';
 const startsAt=members.filter(p=>placementDate(p)===date).map(p=>p.starts_at).filter(Boolean).sort()[0];
 return {date,startsAt,phase:startsAt?1:2};
}

function routeEntries(timeline,scopeId){
 const {s,filters,membersByScope,ranges}=timeline;
 const {kind,state,search}=filters,query=searchable(search);
 const entries=s.placements.filter(p=>includedPlacement(p)&&p.scope_id===scopeId&&matchesPlacement(s,p,filters))
  .flatMap(p=>{
   const item=byId(s,'items',p.item_id);
   if(item.kind==='stay'&&p.date_start){
    return stayDays(p).map(day=>({type:'placement',row:p,...day,phase:day.stayPhase==='Выезд'?-2:-1}));
   }
   if(item.kind==='transport'&&placementDate(p)){
    return placementDays(p,item).map(date=>{
     const startsAt=(date===p.date_start&&p.starts_at)||(date===p.date_end&&p.ends_at)||null;
     return {type:'placement',row:p,date,startsAt,phase:startsAt?1:0};
    });
   }
   return [{type:'placement',row:p,date:placementDate(p)||'9999',startsAt:p.starts_at,phase:p.starts_at?1:0}];
  });
 for(const d of activeRows(s,'decisions').filter(d=>d.scope_id===scopeId)){
  const item=byId(s,'items',d.id);
  if(!live(item))continue;
  const options=routeOptions(s,d.id);
  const optionScopes=s.scopes.filter(sc=>live(sc)&&options.some(o=>o.id===sc.option_id));
  const option=options.find(o=>o.id===d.working_option_id)||options[0];
  const visibleScope=optionScopes.find(sc=>sc.option_id===option?.id);
  const members=optionScopes.flatMap(sc=>membersByScope.get(sc.id)||[]);
  const chosenScope=optionScopes.find(sc=>sc.option_id===d.accepted_option_id);
  if(d.resolution==='accepted'||options.length===1){
   const actual=d.resolution==='accepted'?chosenScope:visibleScope;
   if(actual)entries.push(...routeEntries(timeline,actual.id));
   continue;
  }
  const decisionMatches=(!kind||kind==='decision')&&matchesState(item,state)&&
   ([routeDecisionTitle,item.note,...options.map((_,index)=>routeOptionName(index+1))].some(text=>searchable(text).includes(query)));
  const branch=item.state!=='cancelled'&&visibleScope?routeEntries(timeline,visibleScope.id):[];
  const choice=ranges.find(c=>c.decision.id===d.id);
  if(choice&&item.state!=='cancelled'&&visibleScope){
   const fits=p=>{
    const interval=routeInterval(p,byId(s,'items',p.item_id)?.kind);
    return interval&&choice.range&&choice.range.start<=interval.start&&interval.end<=choice.range.end;
   };
   for(let index=branch.length-1;index>=0;index--){
    const entry=branch[index];
    if(entry.stayPhase){
     if(!sharedStayDay(s,choice,entry.row,entry.date,entry.stayPhase))continue;
     const morning=civilDayStart(entry.date,entry.row.start_timezone||'Asia/Taipei');
     if(choice.range&&morning>=choice.range.start&&morning<choice.range.end)entry.shared=true;
     else{entry.choiceEdge=d.id;entries.push(...branch.splice(index,1));}
     continue;
    }
    if(entry.type!=='placement'||!choice.sharedIds.has(entry.row.item_id))continue;
    if(fits(entry.row))entry.shared=true;
    else entries.push(...branch.splice(index,1));
   }
   for(let index=entries.length-1;index>=0;index--){
    const entry=entries[index];
    if(entry.type!=='placement'||entry.row.scope_id!==scopeId)continue;
    if(entry.stayPhase){
     const morning=civilDayStart(entry.date,entry.row.start_timezone||'Asia/Taipei');
     if(!choice.range||morning<choice.range.start||morning>=choice.range.end)continue;
    }else if(!fits(entry.row))continue;
    entry.shared=true;
    branch.push(...entries.splice(index,1));
   }
  }
  // A match in a spare tab keeps the switcher visible, without selecting that tab.
  let matchingOptions=[];
  if(!decisionMatches&&!branch.length){
   if(item.state==='cancelled')continue;
   const hits=optionScopes.filter(sc=>(membersByScope.get(sc.id)||[]).some(p=>matchesPlacement(s,p,filters)));
   if(!hits.length)continue;
   matchingOptions=options.flatMap((o,i)=>o!==option&&hits.some(sc=>sc.option_id===o.id)?[i+1]:[]);
  }
  const differing=choice?members.filter(p=>!choice.sharedIds.has(p.item_id)):members;
  entries.push({type:'decision',row:d,options,option,branch,matchingOptions,...decisionPosition(s,d,differing.length?differing:members,choice?.range)});
 }
 for(let index=entries.length-1;index>=0;index--){
  const entry=entries[index];
  if(!entry.choiceEdge)continue;
  const morning=civilDayStart(entry.date,entry.row.start_timezone||'Asia/Taipei');
  const neighbour=ranges.find(c=>c.decision.id!==entry.choiceEdge&&c.range&&morning>=c.range.start&&morning<c.range.end);
  const parent=neighbour&&entries.find(e=>e.type==='decision'&&e.row.id===neighbour.decision.id);
  if(parent){entry.shared=true;parent.branch.push(...entries.splice(index,1));}
 }
 return entries;
}

export function groupRouteEntries(entries){
 const groups=new Map();
 for(const entry of [...entries].sort(timelineOrder)){
  if(!groups.has(entry.date))groups.set(entry.date,[]);
  groups.get(entry.date).push(entry);
 }
 return [...groups];
}

function entryOccursOnDay(s,entry,day){
 if(entry.date===day)return true;
 if(entry.type==='placement'){
  const item=byId(s,'items',entry.row.item_id);
  return item.kind!=='transport'&&!entry.stayPhase&&occursOnDay(entry.row,item,day);
 }
 return entry.branch.some(child=>entryOccursOnDay(s,child,day));
}

function scopeEntries(s,scopeId,filters,ranges=choiceRanges(s)){
 const membersByScope=new Map();
 for(const placement of s.placements){
  if(!includedPlacement(placement)||!live(byId(s,'items',placement.item_id)))continue;
  const path=scopePath(s,placement.scope_id);
  if(!path.every(live))continue;
  for(const scope of path){
   if(!scope.option_id)continue;
   if(!membersByScope.has(scope.id))membersByScope.set(scope.id,[]);
   membersByScope.get(scope.id).push(placement);
  }
 }
 return routeEntries({s,filters,membersByScope,ranges},scopeId);
}

// The feed also projects ordinary events into the choice without copying
// them into its scopes. Read that projection once, even for ten new tabs.
export function choiceContents(s,id){
 const ranges=choiceRanges(s),choice=ranges.find(c=>c.decision.id===id);
 if(!choice?.range)return {sharedIds:choice?.sharedIds,common:[],external:[]};
 const entries=scopeEntries(s,choice.decision.scope_id,{state:'',kind:'',search:''},ranges);
 const branch=entries.find(e=>e.type==='decision'&&e.row.id===id)?.branch||[];
 const common=branch.filter(e=>e.shared&&e.type==='placement');
 const members=new Set(choice.members.map(p=>p.id));
 // A stay can share just one morning. Its other nights belong to the
 // selected tab. Never import the working tab's stay into a spare tab.
 return {sharedIds:choice.sharedIds,common,external:common.filter(e=>!members.has(e.row.id))};
}

export function itineraryOrder(a,b){
 return (a.starts_at||a.date_start||'9999').localeCompare(b.starts_at||b.date_start||'9999')||
  (a.order_key||0)-(b.order_key||0)||a.id.localeCompare(b.id);
}

export function routeDayGroups(model,scopeId,{focusDay,kind='',state='active',search=''}){
 const s=model.sources;
 const entries=scopeEntries(s,scopeId,{kind,state,search});
 const groups=new Map(groupRouteEntries(entries));
 const focused=entries.filter(entry=>entry.date===focusDay||entry.type==='placement'&&entryOccursOnDay(s,entry,focusDay));
 const inBranch=entries.some(entry=>entry.type==='decision'&&entry.branch.some(child=>entryOccursOnDay(s,child,focusDay)));
 if(focused.length||!inBranch)groups.set(focusDay,focused.sort(timelineOrder));
 return [...groups].sort(([a],[b])=>a.localeCompare(b));
}
export function localInput(at,zone){if(!at)return '';const c=civil(at,zone||'Asia/Taipei');return c.day+'T'+c.time;}
export function instantInput(value,zone){
 if(!value)return null;const [day,time]=value.split('T'),values=localInstants(day,time,zone);
 if(values.length!==1)throw Error(values.length?'Это время встречается дважды в выбранном поясе. Уточните пояс или время.':'Такого местного времени нет в выбранном поясе.');
 return new Date(values[0]).toISOString();
}
export function slotInput(v){
 const precision=v.precision||'exact',start_timezone=v.start_timezone||'Asia/Taipei',end_timezone=v.end_timezone||start_timezone;
 const exact=['exact','approximate'].includes(precision),starts_at=exact?instantInput(v.starts_at,start_timezone):null,ends_at=exact?instantInput(v.ends_at,end_timezone):null;
 return {precision,start_timezone,end_timezone,starts_at,ends_at,date_start:precision==='unscheduled'?null:starts_at?civil(starts_at,start_timezone).day:v.date_start||null,date_end:precision==='unscheduled'?null:ends_at?civil(ends_at,end_timezone).day:v.date_end||v.date_start||null,part_of_day:precision==='part_of_day'?v.part_of_day||'morning':null,intended_duration_minutes:starts_at&&ends_at?(Date.parse(ends_at)-Date.parse(starts_at))/60000:null};
}
