import {live,matchPlace} from './planning-readiness.js';
import {plannedNights,nights,nextDay,nightRanges,nightLabel,stayDayLabel,stayDateFields,setStayDates,bookedNights} from './planning-stay-nights.js';
import {choiceRanges,draftRouteOption,moveRouteCommands,routeInterval,sameRoutePlaces} from './route-choice-actions.js';
import {choiceWindows,validateChoiceWindows,validateManualRoutePlacements} from './planning-choice-windows.js';
import {byId,ref} from './route-planning-model.js';
import {civil,civilDayStart} from './trip-timezones.js';
import {compactWhen} from './route-time.js';
import {input,form,values,formPreview,check} from './route-planning-forms.js';
import {variantTargetList} from './route-variant-targets.js';
import {itemAppearance,routeIssueList} from './route-ui.js';

const unique=days=>[...new Set(days)].sort();
const overlap=(a,b)=>a&&b&&a.start<b.end&&b.start<a.end;
const includes=(a,b)=>a&&b&&a.start<=b.start&&a.end>=b.end;
const label=days=>nightRanges(days).map(nightLabel).join(', ');
const rangeRows=(days,title,note)=>nightRanges(days).map(range=>({when:nightLabel(range),title,note}));
const covered=(days,subset)=>subset.length&&subset.every(day=>days.includes(day));
const same=(a,b)=>a.length===b.length&&a.every((value,index)=>value===b[index]);
const containsNight=(range,day)=>range.start<=day&&day<range.end;

// The gap between a stay and its new dates can cross a choice even when no new night is inside it.
function choiceProblem(s,windows,zone){
 const rows=windows.toSorted((a,b)=>a.start-b.start).map(({id,start,end})=>{
  const a=civil(start,zone),b=civil(end,zone);
  const when=a.day===b.day?stayDayLabel(a.day)+' · '+a.time+'–'+b.time:
   a.time==='00:00'&&b.time==='00:00'?nightLabel({start:a.day,end:b.day}):
   stayDayLabel(a.day)+' '+a.time+' — '+stayDayLabel(b.day)+' '+b.time;
  return {title:byId(s,'items',id).title,when};
 });
 return {title:rows.length===2?'Эти даты затрагивают два выбора':'Эти даты затрагивают несколько выборов',rows};
}

function linkedStayChanges(s,owner,p,{segment,start,end,commonDay}){
 let anchor=commonDay;
 if(anchor===segment.end)anchor=nextDay(anchor,-1);
 if(!containsNight(segment,anchor))anchor=start===segment.start?nextDay(segment.end,-1):segment.start;
 const stays=new Map(owner.members.filter(row=>row.item_id===p.item_id).map(row=>[row.scope_id,row]));
 return owner.options.map((option,index)=>{
  const row=stays.get(option.scope),before=plannedNights(row);
  const linked=before.includes(anchor)&&sameRoutePlaces(s,p,row)&&nightRanges(before).find(range=>containsNight(range,anchor));
  if(!linked)return {option,row,before,after:before,index};
  const first=start===segment.start?linked.start:start;
  const last=end===segment.end?linked.end:end;
  const edited=nights(first,last);
  const after=unique([...before.filter(day=>!containsNight(linked,day)),...edited]);
  return {option,row,before,after,index,invalid:first<last&&!edited.length||after.length>3660};
 });
}

function linkedStayProblem(s,changes,zone){
 const changed=new Map(changes.filter(entry=>!same(entry.before,entry.after)).map(entry=>[entry.row.id,entry]));
 if(!changed.size)return null;
 const placements=s.placements.map(row=>{
  const edit=changed.get(row.id);
  if(!edit)return row;
  if(!edit.after.length)return {...row,participation:'excluded'};
  const fields=stayDateFields(edit.after),next={...row,...fields};
  setStayDates(next,fields);
  return next;
 });
 const projected={...s,placements},ids=new Set(changed.keys());
 try{
  validateChoiceWindows(s,projected,zone);
  validateManualRoutePlacements(s,projected,ids,ids);
 }catch(error){
  if(error.code==='ROUTE_CHOICE_OVERLAP'){
   const windows=choiceWindows(projected,zone).filter(w=>error.refs.some(r=>r.id===w.id));
   return choiceProblem(s,windows,zone);
  }
  if(error.code!=='STAY_NIGHT_OVERLAP')throw error;
  const [edited,other]=error.refs;
  const {before,after,index}=changed.get(edited.id);
  const conflict=byId(s,'placements',other.id),occupied=plannedNights(conflict);
  const days=after.filter(day=>!before.includes(day)&&occupied.includes(day));
  return {title:'Ночи уже заняты в варианте',rows:rangeRows(days,byId(s,'items',conflict.item_id).title,'Вариант '+(index+1))};
 }
 return null;
}

// Recompute just this choice using the same placements the editor will save.
function changedSharedRows(s,choice,updates,draft,common){
 const {decision,range:before}=choice;
 const copies=[...updates.values()].flat();
 let {options,scopes}=s;
 if(draft){
  const optionId=Symbol();
  options=[...options,{id:optionId,item_id:decision.id}];
  scopes=[...scopes,{id:draft.scope,parent_scope_id:decision.scope_id,option_id:optionId}];
  copies.push(...draft.inherited.map(copy=>({...copy,scope:draft.scope})));
 }
 const placements=choice.members.filter(p=>!updates.has(p.item_id));
 const places=Map.groupBy(s.placement_places.filter(live),link=>link.placement_id);
 const placement_places=placements.flatMap(p=>places.get(p.id)||[]);
 for(const {source,scope,dates} of copies){
  const id=Symbol();
  const row={...source,...dates,id,scope_id:scope,participation:'included'};
  if(dates)setStayDates(row,dates);
  placements.push(row);
  for(const link of places.get(source.id)||[])placement_places.push({...link,placement_id:id});
 }
 const [after]=choiceWindows({...s,decisions:[decision],options,scopes,placements,placement_places});
 const inWindow=(window,at)=>window&&window.start<=at&&at<window.end;
 const changes=(from,to)=>!to||includes(from,to)?[]:common.flatMap(q=>{
  const item=byId(s,'items',q.item_id);
  if(item.kind==='stay'){
   const days=plannedNights(q).filter(day=>{
    const morning=civilDayStart(day,q.start_timezone||'Asia/Taipei');
    return inWindow(to,morning)&&!inWindow(from,morning);
   });
   return rangeRows(days,item.title);
  }
  const interval=routeInterval(q,item.kind);
  return includes(to,interval)&&!includes(from,interval)?[{title:item.title,when:compactWhen(q)}]:[];
 });
 return {entering:changes(before,after),leaving:changes(after,before)};
}

// Plan nights in each option; the commands only change itinerary placements.
export function stayPlan(model,p,{start,end,segment,mode='move',selected,all=false,commonEnd=false,detach=false,replace=false,add=false,viewed,fromCommon=false,commonDay}){
 const s=model.sources,item=byId(s,'items',p.item_id),zone=p.start_timezone||model.trip.timezone||'Asia/Taipei';
 const slice=nights(start,end),original=plannedNights(p),old=segment?nights(segment.start,segment.end):original;
 if(!start||!end)return {invalid:!start?'Укажите дату заселения':'Укажите дату выезда'};
 if(!slice.length)return {invalid:start>=end?'Выезд должен быть позже заселения':'Проверьте диапазон дат проживания'};
 if(mode==='copy'&&!covered(original,slice))return {invalid:'Выберите ночи, которые уже есть в исходном варианте'};
 const nowRange=ds=>({start:civilDayStart(ds[0],zone),end:civilDayStart(nightRanges(ds).at(-1).end,zone)});
 const single=day=>nowRange([day]);
 const placements=s.placements.filter(q=>live(q)&&q.participation==='included'&&live(byId(s,'items',q.item_id))&&byId(s,'items',q.item_id).state!=='cancelled');
 const root=s.scopes.find(sc=>live(sc)&&!sc.parent_scope_id);
 const choices=choiceRanges(s).filter(c=>c.options.length>1);
 const owner=choices.find(c=>c.decision.id===item.route_owner_decision_id);
 const affected=slice.filter(day=>!old.includes(day)),removed=old.filter(day=>!slice.includes(day));
 const targets=choices.filter(c=>slice.some(day=>overlap(single(day),c.range)));
 const target=owner||targets[0];
 const visibleId=typeof viewed==='function'?viewed(target?.decision.id):viewed;
 const opened=target?.options.find(o=>o.scope===p.scope_id)||target?.options.find(o=>o.id===visibleId)||target?.options.find(o=>o.id===target.decision.working_option_id)||target?.options[0];
 const rootStay=placements.filter(q=>q.scope_id===root.id&&byId(s,'items',q.item_id).kind==='stay'&&q.item_id!==item.id);
 const stayConflict=(q,ds)=>plannedNights(q).filter(day=>ds.includes(day));
 const commonAcross=Boolean(target&&old.length&&(owner?target.options.every(o=>target.members.some(q=>q.item_id===item.id&&q.scope_id===o.scope&&covered(plannedNights(q),old))):old.some(day=>overlap(single(day),target.range))));
 const linkedEdit=Boolean(fromCommon&&owner&&opened&&segment&&mode==='move');
 const extension=Boolean(!linkedEdit&&owner&&mode==='move'&&old.some(day=>slice.includes(day))&&affected.some(day=>!overlap(single(day),owner.range)));
 const external=extension?affected.filter(day=>!overlap(single(day),owner.range)):[];
 const takeCommon=extension&&commonEnd;
 const canDetach=Boolean(!linkedEdit&&owner&&mode==='move'&&(!old.length||affected.length>0)&&slice.every(day=>!overlap(single(day),owner.range))&&!targets.length&&!rootStay.some(q=>stayConflict(q,slice).length));
 const originalConflict=Boolean(owner?.members.some(q=>q.item_id!==item.id&&byId(s,'items',q.item_id)?.kind==='stay'&&stayConflict(q,old).length));
 const messages=[],controls=[],blocking=[];
 const warn=(heading,rows,description='',hard=false)=>{if(rows.length){messages.push(routeIssueList(heading,rows,{blocking:hard,description}));if(hard)blocking.push(heading);}};
 const conflictRows=(qs,ds)=>qs.flatMap(q=>rangeRows(stayConflict(q,ds),byId(s,'items',q.item_id).title));
 const next=unique([...original.filter(day=>!old.includes(day)),...slice]);
 const otherRoot=rootStay.filter(q=>stayConflict(q,slice).some(day=>!old.includes(day)||mode!=='move'||p.participation!=='included'));
 // A common hotel is evaluated in each affected option even when it remains in the main timeline.
 const ownConflict=owner&&!linkedEdit?otherRoot.filter(q=>stayConflict(q,affected).length):[];
 const replacement=Boolean(owner&&mode==='move'&&!takeCommon&&!(commonAcross&&all)&&ownConflict.length&&!detach);
 const showTargets=Boolean(!linkedEdit&&target&&(mode!=='move'||!owner&&!commonAcross||commonAcross&&!all)&&!(canDetach&&detach));
 const multiple=targets.length>1;
 const inWindow=target?slice.filter(day=>overlap(single(day),target.range)):slice;
 const options=(target?.options||[]).map((o,index)=>{
  const existing=target.members.find(q=>q.item_id===item.id&&q.scope_id===o.scope);
  const targetDays=!owner&&target?inWindow:slice;
  const conflict=!linkedEdit&&target.members.filter(q=>q.scope_id===o.scope&&q.item_id!==item.id&&byId(s,'items',q.item_id).kind==='stay').find(q=>stayConflict(q,targetDays).length);
  return {id:o.id,scope:o.scope,number:index+1,working:o.id===target.decision.working_option_id,
   existing:mode==='copy'&&existing&&covered(plannedNights(existing),slice)?'уже добавлено':null,
   conflict:conflict?{title:byId(s,'items',conflict.item_id).title,range:label(stayConflict(conflict,targetDays))}:null};
 });
 const available=options.filter(o=>!o.conflict&&!o.existing);
 const defaults=commonAcross&&!all&&mode==='move'?available.filter(o=>o.id===opened?.id):replacement?[]:available;
 const marked=selected===undefined?new Set(defaults.map(o=>o.id)):new Set(available.filter(o=>selected.has(o.id)).map(o=>o.id));
 const allMode=commonAcross&&all&&mode==='move'&&!linkedEdit;
 const ids=showTargets?marked:allMode?new Set(options.map(o=>o.id)):new Set(opened?[opened.id]:[]);
 const makeNew=showTargets&&mode!=='copy'&&options.length<10&&!multiple;
 if(add&&makeNew)ids.add('new');
 const allChecked=options.length>0&&options.every(o=>ids.has(o.id));
 const passive=Boolean(!owner&&mode==='move'&&allChecked&&!add&&(!multiple||!commonAcross||all));
 let blockedChoices=[];
 if(!linkedEdit&&multiple&&!passive&&!takeCommon&&!allMode)blockedChoices=targets;
 else if(!linkedEdit&&owner&&mode==='move'&&!detach&&!takeCommon&&!allMode&&owner.range){
  const proposed=nowRange(next),newRange={start:Math.min(owner.range.start,proposed.start),end:Math.max(owner.range.end,proposed.end)};
  const neighbours=choices.filter(c=>c!==owner&&overlap(c.range,newRange));
  if(neighbours.length)blockedChoices=[owner,...neighbours];
 }
 if(!linkedEdit&&commonAcross&&mode==='move')controls.push(check('all','Перенести во всех вариантах',all));
 if(extension)controls.push(check('common_end','Продлить в общей ленте',commonEnd));
 if(canDetach)controls.push(check('detach','Вынести из выбора',detach));
 if(blockedChoices.length){
  const problem=choiceProblem(s,blockedChoices.map(c=>c.range),zone);
  warn(problem.title,problem.rows,'Выберите другие даты, чтобы границы выборов не пересекались.',true);
  return {controls:controls.join(''),messages:messages.join(''),blocking,commands:[],commonAcross,canDetach,originalConflict,marked,available:available.map(o=>o.id),optionKey:target?.decision.id||'',replaceKey:null,opened};
 }
 const foreign=targets.filter(c=>c!==target);
 for(const c of foreign){
  if(linkedEdit||!all&&!commonEnd&&(owner||mode!=='move'))continue;
  for(const q of c.members.filter(q=>q.item_id!==item.id&&byId(s,'items',q.item_id).kind==='stay')){
   warn('На эти ночи уже есть жильё',conflictRows([q],slice),'Занятые ночи входят в другой выбор',true);
  }
 }
 if(showTargets&&!multiple)controls.push(variantTargetList(options,new Set([...marked,...(add?['new']:[])]),'Выберите варианты для указанных ночей',{restore:mode==='restore',create:mode==='copy'?null:{reason:options.length>=10?'Достигнут предел в 10 вариантов':null,option:add&&makeNew?{id:'new',number:options.length+1,draft:true}:null}}));
 if(showTargets&&!ids.size&&!passive)blocking.push('Выберите хотя бы один доступный вариант');
 const targetedConflict=linkedEdit?[]:options.filter(o=>o.conflict&&(ids.has(o.id)||takeCommon&&target.members.some(q=>q.scope_id===o.scope&&q.item_id!==item.id&&byId(s,'items',q.item_id).kind==='stay'&&stayConflict(q,external).length)));
 warn('Ночи уже заняты в варианте',targetedConflict.map(o=>({title:o.conflict.title,when:o.conflict.range,note:'Вариант '+o.number})),'',true);
 const replaceKey=replacement?JSON.stringify([ownConflict.map(q=>[q.id,stayConflict(q,slice)]),[...ids]]):null;
 if(replacement){
  for(const o of options.filter(o=>!ids.has(o.id))){
   const displaced=target.members.filter(q=>q.scope_id===o.scope&&byId(s,'items',q.item_id).kind==='stay');
   const ds=ownConflict.flatMap(q=>stayConflict(q,affected));
   warn('На эти ночи уже есть жильё',conflictRows(displaced,ds),'Вариант '+o.number,true);
  }
  const which=options.filter(o=>ids.has(o.id)).map(o=>o.number).join(', ');
  controls.push(check('replace','Заменить жильё в '+(which.includes(',')?'вариантах ':'варианте ')+which,replace));
  warn(replace?'Замена жилья':'На эти ночи уже есть жильё',ownConflict.flatMap(q=>{
   const ds=stayConflict(q,slice);return [...rangeRows(ds,item.title,(ids.size===1?'Вариант ':'Варианты ')+which),...rangeRows(ds,byId(s,'items',q.item_id).title,'В остальных вариантах')];
  }),'Даты брони у поставщика сохранятся',!replace);
 }else if(!linkedEdit)warn('На эти ночи уже есть жильё',conflictRows(otherRoot,slice),'Измените даты проживания',true);
 if(!blocking.length&&(takeCommon||canDetach&&detach||passive))warn('В общей ленте',rangeRows(takeCommon?external:canDetach&&detach?slice:slice.filter(day=>!targets.some(c=>overlap(single(day),c.range))),item.title));
 if(owner&&mode==='copy'&&target.range&&options.every(o=>o.existing||ids.has(o.id))){
  const other=target.members.filter(q=>q.item_id!==p.item_id&&!target.sharedIds.has(q.item_id));
  const hull=other.flatMap(q=>{const i=byId(s,'items',q.item_id);const ds=plannedNights(q);
   if(i.kind==='stay'&&ds.length)return [nowRange(ds)];
   return q.starts_at&&q.ends_at?[{start:Date.parse(q.starts_at),end:Date.parse(q.ends_at)}]:[];});
  const edge=ds=>!hull.length||single(ds).end<=Math.min(...hull.map(r=>r.start))||single(ds).start>=Math.max(...hull.map(r=>r.end));
  warn('Вернутся в общую ленту',rangeRows(slice.filter(edge),item.title));
 }
 const internal=takeCommon?affected.filter(day=>!external.includes(day)):affected;
 if(!blocking.length&&owner&&!linkedEdit&&internal.length&&!detach)warn(allMode?'Во всех вариантах':'Новые ночи в варианте '+(options.find(o=>o.id===opened?.id)?.number||1),rangeRows(internal,item.title));
 const commands=[];
 const updatedStays=new Map(),addedNights=new Set();
 const optionScopes=new Map(options.map(o=>[o.id,o.scope]));
 const commonSource=p.scope_id===target?.decision.scope_id?p:null;
 let draft;
 const recordAdded=(days,before)=>{
  const existing=new Set(before);
  for(const day of days)if(!existing.has(day))addedNights.add(day);
 };
 const update=(id,v,ds,existing)=>{
  const data={...stayDateFields(ds),start_timezone:existing?.start_timezone||zone,end_timezone:existing?.end_timezone||zone};
  commands.push({key:'dates'+commands.length,type:'upsert_placement',id,expected_version:v,data,manual_route:true});
  return data;
 };
 const assign=(q,allocations)=>{
  const event=byId(s,'items',q.item_id);
  const occupied=s.placements.filter(r=>live(r)&&r.item_id===q.item_id);
  const activeOptions=[...allocations].filter(([,ds])=>ds.length);
  const forecast=[];
  updatedStays.set(q.item_id,forecast);
  if(!activeOptions.length){
   for(const r of occupied.filter(r=>r.participation==='included'))commands.push({key:'exclude'+commands.length,type:'set_participation',id:r.id,expected_version:r.version,participation:'excluded',manual_route:true});
   return;
  }
  let movedTo;
  if(event.route_owner_decision_id!==target.decision.id){
   movedTo=activeOptions[0][0];
   for(const r of occupied.filter(r=>r.id!==q.id))commands.push({key:'archive'+commands.length,type:'archive_placement',id:r.id,expected_version:r.version,manual_route:true});
   commands.push({key:'owner'+commands.length,type:'reassign_route_owner',id:event.id,decision_id:target.decision.id,expected_version:event.version,manual_route:true,mappings:[{placement_id:q.id,option_id:movedTo==='new'?ref('newoption','option'):movedTo}]});
  }
  for(const [id,ds] of allocations){
   const scope=optionScopes.get(id);
   const existing=movedTo?(id===movedTo?q:null):occupied.find(r=>byId(s,'scopes',r.scope_id)?.option_id===id);
   let dates;
   if(existing){
    if((!ds.length)===(existing.participation==='included'))commands.push({key:'participation'+commands.length,type:'set_participation',id:existing.id,expected_version:existing.version,participation:ds.length?'included':'excluded',manual_route:true});
    if(ds.length&&!same(plannedNights(existing),ds))dates=update(existing.id,existing.version,ds,linkedEdit?existing:null);
   }else if(ds.length){
    const key='copy'+commands.length;
    commands.push({key,type:'add_variant_placement',item_id:event.id,expected_version:event.version,option_id:id==='new'?ref('newoption','option'):id,source_placement_id:q.id});
    if(q.participation==='excluded')commands.push({key:'restore'+commands.length,type:'set_participation',id:ref(key,'placement'),expected_version:1,participation:'included',manual_route:true});
    dates=update(ref(key,'placement'),1,ds);
   }
   if(ds.length){
    forecast.push({source:existing||q,scope,dates});
    if(q===p){
     const before=existing?.scope_id===scope?existing:commonSource;
     recordAdded(ds,before?.participation==='included'?plannedNights(before):[]);
    }
   }
  }
 };
 if(!blocking.length){
  if(linkedEdit){
   const changes=linkedStayChanges(s,owner,p,{segment,start,end,commonDay});
   if(changes.some(entry=>entry.invalid))return {invalid:'Проверьте диапазон дат проживания'};
   const problem=linkedStayProblem(s,changes,model.trip.timezone);
   if(problem)warn(problem.title,problem.rows,'Измените даты проживания',true);
   else if(changes.some(({before,after})=>!same(before,after))){
    const allocation=new Map(),removedRows=[],addedRows=[],remainingRows=[];
    for(const {option,before,after,index} of changes){
     allocation.set(option.id,after);
     const variant='Вариант '+(index+1);
     removedRows.push(...rangeRows(before.filter(day=>!after.includes(day)),item.title,after.length?variant:variant+' · проживание исчезнет'));
     addedRows.push(...rangeRows(after.filter(day=>!before.includes(day)),item.title,variant));
     remainingRows.push(...rangeRows(after.filter(day=>before.includes(day)),item.title,variant));
    }
    warn('Ночи будут убраны',removedRows);
    warn('Ночи будут добавлены',addedRows);
    warn('Ночи останутся',remainingRows);
    assign(p,allocation);
   }
  }else if(canDetach&&detach||!target||passive){
   if(mode==='restore'||canDetach&&detach)commands.push(...moveRouteCommands(model,p,stayDateFields(next),{detach:Boolean(owner),restore:mode==='restore'}));
   else update(p.id,p.version,next);
   recordAdded(next,p.participation==='included'?original:[]);
  }else{
   if(add&&makeNew){
    draft={...draftRouteOption(s,target.decision,target,item.id),scope:Symbol()};
    optionScopes.set('new',draft.scope);
    commands.push(...draft.commands);
   }
   const allocation=new Map();
   for(const id of [...options.map(o=>o.id),...(add&&makeNew?['new']:[])]){
    const existing=target.members.find(q=>q.item_id===item.id&&q.scope_id===options.find(o=>o.id===id)?.scope);
    let ds=existing?plannedNights(existing):[];
    if(!owner)ds=next.filter(day=>!overlap(single(day),target.range));
    if(ids.has(id))ds=unique([...(mode==='copy'?ds:ds.filter(day=>!old.includes(day))),...(!owner?inWindow:slice)]);
    else if(takeCommon)ds=unique([...ds,...external]);
    allocation.set(id,ds);
   }
   assign(p,allocation);
   if(replacement&&replace)for(const q of ownConflict){
    const ds=plannedNights(q);assign(q,new Map([...allocation.keys()].map(id=>[id,ids.has(id)?ds.filter(day=>!slice.includes(day)):ds])));
   }
  }
 }
 if(updatedStays.size&&commands.length){
  const common=placements.filter(q=>q.scope_id===target.decision.scope_id&&!updatedStays.has(q.item_id));
  const {entering,leaving}=changedSharedRows(s,target,updatedStays,draft,common);
  warn('Войдут во все варианты',entering);
  if(linkedEdit)warn('Вернутся в общую ленту',leaving);
 }
 if(addedNights.size||removed.length){
  const needIds=new Set(s.need_targets.filter(l=>live(l)&&s.placements.some(q=>q.id===l.placement_id&&q.item_id===item.id)).map(l=>l.need_id));
  const links=s.need_services.filter(l=>live(l)&&needIds.has(l.need_id));
  const pending=new Set();
  const booked=new Set(links.flatMap(link=>{
   const v=byId(s,'services',link.service_id);
   if(!live(v)||v.kind!=='stay'||!['confirmed','pending','held'].includes(v.state))return [];
   const place=matchPlace(s,p,v,link);
   if(place==='mismatch')return [];
   const ds=bookedNights(v);
   if(v.state!=='confirmed'||place==='unknown'&&!v.purchased_for_task_id){for(const day of ds)pending.add(day);return [];}
   for(const follow of s.service_tasks.filter(l=>live(l)&&l.service_id===v.id&&l.stay_followup_json&&byId(s,'items',l.task_id)?.state==='in_progress'))
    for(const day of JSON.parse(follow.stay_followup_json).sent||[])pending.add(day);
   return ds;
  }));
  const relevant=[...addedNights];
  warn('Бронь есть на эти ночи',rangeRows(relevant.filter(day=>booked.has(day)&&!pending.has(day)),item.title));
  warn('Нужна проверка',rangeRows(relevant.filter(day=>pending.has(day)),item.title),'Сверьте эти ночи с поставщиком');
  warn('Нужна бронь на новые ночи',rangeRows(relevant.filter(day=>!booked.has(day)&&!pending.has(day)),item.title));
  warn('Бронь на эти ночи больше не нужна',rangeRows(removed.filter(day=>booked.has(day)),item.title),'Бронь пока действует. Для рабочего маршрута появится задача на отмену этих ночей.');
 }
 return {controls:controls.join(''),messages:messages.join(''),blocking,commands,commonAcross,canDetach,originalConflict,marked,available:available.map(o=>o.id),optionKey:target?.decision.id||'',replaceKey,opened,linkedEdit};
}

export function openStayEditor({getModel,showForm,stage,getViewedOption,getDay,stayContext},p,mode){
 const model=getModel(),item=byId(model.sources,'items',p.item_id);
 const day=stayContext?.day||getDay?.()||p.date_start;
 const ranges=nightRanges(plannedNights(p));
 const segment=ranges.find(r=>r.start<=day&&day<r.end)||ranges.find(r=>r.end===day)||ranges[0];
 const title={move:'Изменить даты',copy:'Добавить в другие варианты',restore:'Вернуть в маршрут'}[mode];
 let selected,previousTarget,all,commonEnd=false,detach=false,manualDetach=false,replace=false,add=false,current,lastReplace,lastPreview='';
 const options=()=>({start:values(f).date_start,end:values(f).date_end,segment,mode,selected,all,commonEnd,detach,replace,add,viewed:getViewedOption,fromCommon:stayContext?.fromCommon,commonDay:stayContext?.day});
 const source=stayContext?.sourceVariant?`Даты из ${stayContext.sourceWorking?'рабочего ':''}варианта ${stayContext.sourceVariant}`:stayContext?.fromCommon?'Даты из общей ленты':'';
 const context=source?`<p class="route-caption">${source}</p>`:'';
 const f=showForm(title,form(context+input('date_start','Заселение',segment?.start,'date')+input('date_end','Выезд',segment?.end,'date')+'<div data-stay-preview></div>','Применить',{cancel:true}),async()=>{
  sync();if(!current.commands?.length||current.blocking.length)throw Error(current.invalid||'Проверьте даты и варианты');
  await stage(current.commands,title,'placement:'+p.id,{direct:true});
 },mode==='restore'?{appearance:{...itemAppearance(model.sources,item,p),label:item.title}}:{});
 function sync(){
  let plan=stayPlan(model,p,options());
  if(!plan.invalid&&!plan.linkedEdit){
   if(all===undefined){all=plan.commonAcross;plan=stayPlan(model,p,options());}
   if(previousTarget!==plan.optionKey){selected=undefined;previousTarget=plan.optionKey;plan=stayPlan(model,p,options());}
   if(!manualDetach)detach=plan.canDetach&&plan.originalConflict;
   if(lastReplace!==plan.replaceKey){replace=false;lastReplace=plan.replaceKey;}
   plan=stayPlan(model,p,options());
   if(selected!==undefined||plan.available.length)selected=new Set(plan.marked);
  }
  current=plan;
  // Blurring a typed date fires change between pointerdown and click on the next control.
  const preview=plan.invalid?routeIssueList('Проверьте даты',[{title:plan.invalid}],{blocking:true}):formPreview(plan);
  if(preview!==lastPreview){
   f.querySelector('[data-stay-preview]').innerHTML=preview;
   lastPreview=preview;
  }
  f.querySelector('[type=submit]').disabled=Boolean(plan.invalid||plan.blocking?.length||!plan.commands?.length);
 }
 f.addEventListener('input',e=>{if(!e.target.closest('[data-stay-preview]'))sync();});
 f.addEventListener('change',e=>{
  const el=e.target;
  if(el.name==='target_option'){
   if(el.value==='new')add=el.checked;
   else{selected=new Set(current.marked);if(el.checked)selected.add(el.value);else selected.delete(el.value);}
  }else if(el.name==='all'){all=el.checked;selected=undefined;}
  else if(el.name==='common_end')commonEnd=el.checked;
  else if(el.name==='detach'){detach=el.checked;manualDetach=true;}
  else if(el.name==='replace')replace=el.checked;
  sync();
 });
 f.addEventListener('click',e=>{if(e.target.closest('[data-route-action=stage-target-option]')){e.stopPropagation();add=true;sync();}});
 sync();
}
