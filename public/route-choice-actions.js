import {activeRows,byId,ref} from './route-planning-model.js';
import {routeOptions,routeDecisionTitle,routeOptionName} from './planning-presentation.js';
import {plannedNights,dayPhase,stayDays,stayDayLabel,stayDateFields,nightRanges,nightLabel} from './planning-stay-nights.js';
import {civilDayStart} from './trip-timezones.js';
import {compactWhen} from './route-time.js';
import {choiceWindows,routePlacementWindow} from './planning-choice-windows.js';

export const routeInterval=(p,kind)=>routePlacementWindow(p,'Asia/Taipei',kind);
const intersects=(a,b)=>a&&b&&a.start<b.end&&b.start<a.end;
const contains=(a,b)=>a&&b&&a.start<=b.start&&a.end>=b.end;
const hull=(a,b)=>a&&b?{start:Math.min(a.start,b.start),end:Math.max(a.end,b.end)}:a||b;
const includesMorning=(range,at)=>range&&range.start<=at&&at<range.end;
const displayed=p=>p.participation==='included';
const routeItemVisible=item=>item&&item.archived_at==null&&item.state!=='cancelled';
const sameFields=['date_start','date_end','starts_at','ends_at','start_timezone','end_timezone','precision','part_of_day','stay_nights_json'];
export function sameRoutePlaces(s,a,b){
 const places=p=>activeRows(s,'placement_places').filter(l=>l.placement_id===p.id)
  .map(l=>JSON.stringify([l.role,l.selection,l.place_id,l.label_snapshot])).sort().join(',');
 return places(a)===places(b);
}
export function sharedStayDay(s,choice,placement,date,phase){
 return choice.options.every(o=>{
  const candidate=choice.members.find(p=>p.item_id===placement.item_id&&p.scope_id===o.scope);
  return candidate&&sameRoutePlaces(s,placement,candidate)&&dayPhase(new Set(plannedNights(candidate)),date)===phase;
 });
}
export function matchingRoutePlacements(s,a,b){
 const sameDuration=a.starts_at&&a.ends_at&&b.starts_at&&b.ends_at||
  (a.intended_duration_minutes??null)===(b.intended_duration_minutes??null);
 return sameDuration&&sameFields.every(key=>(a[key]??null)===(b[key]??null))&&sameRoutePlaces(s,a,b);
}
export function choiceRanges(s){
 const placements=activeRows(s,'placements').filter(p=>displayed(p)&&routeItemVisible(byId(s,'items',p.item_id)));
 const windows=choiceWindows(s);
 return activeRows(s,'decisions').filter(d=>d.resolution!=='accepted'&&routeItemVisible(byId(s,'items',d.id))).map(decision=>{
  const options=routeOptions(s,decision.id).map(o=>({...o,scope:activeRows(s,'scopes').find(scope=>scope.option_id===o.id)?.id}));
  const members=placements.filter(p=>options.some(o=>o.scope===p.scope_id));
  const byItem=Map.groupBy(members,p=>p.item_id);
  const sharedIds=new Set([...byItem].filter(([,rows])=>options.length>1&&rows.length===options.length&&
   options.every(o=>rows.some(p=>p.scope_id===o.scope))&&rows.every(p=>matchingRoutePlacements(s,p,rows[0]))).map(([id])=>id));
  const range=windows.find(w=>w.id===decision.id)||null;
  return {decision,options,members,sharedIds,range};
 });
}
function ordinaryScopes(s,scopeId){
 const scopes=new Set([scopeId]);
 const decisions=activeRows(s,'decisions').filter(d=>routeItemVisible(byId(s,'items',d.id)));
 const liveScopes=activeRows(s,'scopes');
 for(const parent of scopes){
  for(const decision of decisions.filter(d=>d.scope_id===parent)){
   const options=routeOptions(s,decision.id);
   const option=decision.resolution==='accepted'?decision.accepted_option_id:options.length===1?options[0].id:null;
   const scope=option&&liveScopes.find(scope=>scope.option_id===option);
   if(scope)scopes.add(scope.id);
  }
 }
 return scopes;
}
export function ordinaryRoutePlacements(s,scopeId,windows=choiceRanges(s)){
 const scopes=ordinaryScopes(s,scopeId);
 const placements=activeRows(s,'placements').filter(p=>scopes.has(p.scope_id)&&displayed(p)&&routeItemVisible(byId(s,'items',p.item_id)));
 for(const c of windows.filter(c=>scopes.has(c.decision.scope_id)&&c.options.length>1)){
  const option=c.options.find(o=>o.id===c.decision.working_option_id)||c.options[0];
  placements.push(...c.members.filter(p=>p.scope_id===option.scope&&c.sharedIds.has(p.item_id)&&!contains(c.range,routeInterval(p,byId(s,'items',p.item_id)?.kind))));
 }
 return placements;
}
export function routeChoiceContext(model,p,data,mode='move'){
 const s=model.sources,item=byId(s,'items',p.item_id),range=routeInterval(data,item?.kind);
 const windows=choiceRanges(s);
 const owner=windows.find(c=>c.options.length>1&&(c.decision.id===item?.route_owner_decision_id||c.options.some(o=>o.scope===p.scope_id)));
 const fallback=activeRows(s,'scopes').find(sc=>!sc.parent_scope_id)?.id;
 const parent=mode==='restore'?fallback:owner?.decision.scope_id||fallback;
 const lanes=ordinaryScopes(s,parent);
 const outsiders=ordinaryRoutePlacements(s,parent,windows).filter(q=>q.item_id!==p.item_id);
 const overlaps=p=>p.starts_at&&item?.kind!=='stay'&&byId(s,'items',p.item_id)?.kind!=='stay'&&intersects(range,routeInterval(p));
 const hit=windows.filter(c=>lanes.has(c.decision.scope_id)&&intersects(c.range,range));
 const target=mode==='copy'?owner:hit[0]||(mode==='move'?owner:null);
 const grown=target&&hull(target.range,range);
 const blocking=hit.length>1?hit:target?windows.filter(c=>c!==target&&lanes.has(c.decision.scope_id)&&intersects(c.range,grown)): [];
 const outside=outsiders.filter(overlaps);
 const replacing=target&&(owner!==target||mode==='restore')?outside.filter(q=>!contains(target.range,routeInterval(q))):[];
 const describe=q=>({id:q.id,title:byId(s,'items',q.item_id)?.title||'Пункт маршрута',range:compactWhen(q)});
 const entered=at=>includesMorning(grown,at)&&!includesMorning(target.range,at);
 const stayRows=(q,choice=null)=>{
  const rows=[],nights=[];
  const flush=()=>{
   for(const days of nightRanges(nights))rows.push({...describe(q),range:nightLabel(days)});
   nights.length=0;
  };
  for(const {date,stayPhase} of stayDays(q)){
   const morning=civilDayStart(date,q.start_timezone||model.trip.timezone);
   if(!entered(morning)||choice&&(includesMorning(choice.range,morning)||!sharedStayDay(s,choice,q,date,stayPhase)))continue;
   if(stayPhase==='Выезд'){
    flush();
    rows.push({...describe(q),range:'Выезд '+stayDayLabel(date),checkout:true});
   }else nights.push(date);
  }
  flush();
  return rows;
 };
 const expanding=target&&!blocking.length&&!contains(target.range,grown);
 const newShared=expanding?outsiders.flatMap(q=>{
  if(replacing.includes(q))return [];
  if(byId(s,'items',q.item_id)?.kind==='stay')return stayRows(q);
  return !contains(target.range,routeInterval(q))&&contains(grown,routeInterval(q))?[describe(q)]:[];
 }):[];
 // A night can already be common outside its own choice even when the full stays differ.
 if(expanding){
  const ordinaryIds=new Set(outsiders.map(q=>q.id));
  for(const choice of windows){
   if(choice===target||choice.options.length<2||!lanes.has(choice.decision.scope_id))continue;
   const selected=choice.options.find(o=>o.id===choice.decision.working_option_id)||choice.options[0];
   for(const q of choice.members){
    if(q.scope_id!==selected.scope||ordinaryIds.has(q.id)||q.item_id===p.item_id||byId(s,'items',q.item_id)?.kind!=='stay')continue;
    newShared.push(...stayRows(q,choice));
   }
  }
 }
 const options=target?.options.map((option,index)=>{
  const existing=target.members.find(q=>q.item_id===p.item_id&&q.scope_id===option.scope&&q.id!==p.id);
  const conflict=[...ordinaryRoutePlacements(s,option.scope,windows).filter(q=>q.id!==p.id),...outside.filter(q=>!replacing.includes(q))]
   .filter(overlaps).sort((a,b)=>a.starts_at.localeCompare(b.starts_at))[0];
  const current=mode==='copy'&&option.scope===p.scope_id;
  return {id:option.id,number:index+1,working:target.decision.working_option_id===option.id,
   existing:current?'исходный':existing?'уже добавлен':null,conflict:conflict&&describe(conflict)};
 })||[];
 return {range,owner,target,options,replacing,outside:outside.map(describe),newShared,
  blocking:blocking.map(c=>({title:routeDecisionTitle,when:compactWhen({starts_at:new Date(c.range.start).toISOString(),ends_at:new Date(c.range.end).toISOString(),
   date_start:new Date(c.range.start).toISOString().slice(0,10),start_timezone:data.start_timezone||'Asia/Taipei',end_timezone:data.start_timezone||'Asia/Taipei',precision:'exact'})})),
  canDetach:owner&&range&&!intersects(range,owner.range)&&!outside.length&&!hit.length};
}

export function draftRouteOption(s,decision,choice,exceptItemId=null){
 const options=routeOptions(s,decision.id);
 const commands=[{key:'newoption',type:'add_option',decision_id:decision.id,expected_version:decision.version,
  data:{label:routeOptionName(options.length+1),description:'',sort_order:Math.max(-1,...options.map(o=>o.sort_order))+1}}];
 const inherited=[];
 for(const [item_id,rows] of Map.groupBy(choice?.members||[],p=>p.item_id)){
  if(item_id===exceptItemId)continue;
  const source=rows[0],item=byId(s,'items',item_id);
  let subset;
  if(!choice.sharedIds.has(item_id)){
   if(item.kind!=='stay'||choice.options.some(o=>!rows.some(p=>p.scope_id===o.scope))||rows.some(p=>!sameRoutePlaces(s,source,p)))continue;
   const covered=rows.map(p=>new Set(plannedNights(p)));
   subset=plannedNights(source).filter(day=>covered.every(days=>days.has(day)));
   if(!subset.length)continue;
  }
  const key='inherit'+commands.length;
  commands.push({key,type:'add_variant_placement',item_id,source_placement_id:source.id,
   option_id:ref('newoption','option'),expected_version:item.version});
  const dates=subset?{...stayDateFields(subset),start_timezone:source.start_timezone,end_timezone:source.end_timezone}:null;
  if(dates)commands.push({key:'dates'+key,type:'upsert_placement',id:ref(key,'placement'),expected_version:1,data:dates,manual_route:true});
  inherited.push({source,dates});
 }
 return {commands,inherited};
}

export function addRouteOptionCommands(s,decisionId,exceptItemId=null){
 const decision=byId(s,'decisions',decisionId);
 const choice=choiceRanges(s).find(row=>row.decision.id===decisionId);
 return draftRouteOption(s,decision,choice,exceptItemId).commands;
}

export function newChoiceCommands(model,p){
 return moveRouteCommands(model,p,null,{create:true});
}
export function moveRouteCommands(model,p,data,{optionIds=[],decisionId=null,detach=false,createWith=[],create=false,addOption=false,replace=[],restore=false,copy=false,all=false,sharedOptionIds=[]}={}){
 const s=model.sources,item=byId(s,'items',p.item_id),owner=item.route_owner_decision_id;
 const root=activeRows(s,'scopes').find(scope=>!scope.parent_scope_id);
 const commands=[];
 const slot=(id,expected_version)=>{if(data)commands.push({key:'time'+commands.filter(c=>c.type==='upsert_placement').length,type:'upsert_placement',id,expected_version,data,manual_route:true});};
 const optionOf=q=>byId(s,'scopes',q.scope_id)?.option_id;
 const reactivate=q=>{
  if(q.participation==='excluded')commands.push({key:'include'+commands.length,type:'set_participation',id:q.id,
   expected_version:q.version,participation:'included',manual_route:true});
 };
 const reassign=(q,d,opts)=>{
  const event=byId(s,'items',q.item_id);
  for(const other of activeRows(s,'placements').filter(other=>other.item_id===q.item_id&&other.id!==q.id)){
   commands.push({key:'archive'+commands.length,type:'archive_placement',id:other.id,expected_version:other.version,manual_route:true});
  }
  commands.push({key:'owner'+commands.length,type:'reassign_route_owner',id:event.id,expected_version:event.version,decision_id:d,manual_route:true,
   ...(!d?{scope_id:root.id}:{}),mappings:[{placement_id:q.id,option_id:opts[0]||null}]});
 };
 const addCopies=(source,ids,change=true)=>{
  for(const option_id of ids){
   const key='copy'+commands.length;
   commands.push({key,type:'add_variant_placement',item_id:source.item_id,option_id,
    source_placement_id:source.id,expected_version:byId(s,'items',source.item_id).version});
   if(change)slot(ref(key,'placement'),1);
  }
 };
 if(create||createWith.length){
  if(restore)reactivate(p);
  commands.push({key:'decision',type:'create_decision',data:{title:routeDecisionTitle},manual_route:true});
  for(const [index,key] of ['one','two'].entries())commands.push({key,type:'add_option',decision_id:ref('decision','decision'),expected_version:1,data:{label:routeOptionName(index+1),description:'',sort_order:index}});
  for(const id of createWith)reassign(byId(s,'placements',id),ref('decision','decision'),[ref('one','option')]);
  reassign(p,ref('decision','decision'),[ref(create?'one':'two','option')]);
  commands.push({key:'working',type:'choose_working',id:ref('decision','decision'),option_id:ref('one','option'),expected_version:1,manual_route:true});
  slot(p.id,p.version);
  return commands;
 }
 if(detach||restore&&!optionIds.length&&!addOption){
  if(restore)reactivate(p);
  if(owner||p.scope_id!==root.id)reassign(p,null,[]);
  slot(p.id,p.version);
  return commands;
 }
 if(addOption){
  commands.push(...addRouteOptionCommands(s,decisionId,p.item_id));
  optionIds=[...optionIds,ref('newoption','option')];
 }
 if(copy){
  const existing=activeRows(s,'placements').filter(q=>q.item_id===p.item_id&&q.participation==='excluded');
  const pending=optionIds.filter(id=>{
   const q=existing.find(q=>optionOf(q)===id);
   if(!q)return true;
   reactivate(q);slot(q.id,q.version);
   return false;
  });
  addCopies(p,pending);
  return commands;
 }
 if(optionIds.length&&owner!==decisionId){
  if(restore)reactivate(p);
  reassign(p,decisionId,optionIds);
  slot(p.id,p.version);
  addCopies(p,optionIds.slice(1));
  addCopies(p,sharedOptionIds.filter(id=>!optionIds.includes(id)),false);
 }else if(restore&&optionIds.length){
  const existing=activeRows(s,'placements').filter(q=>q.item_id===p.item_id);
  const pending=optionIds.filter(id=>{
   const q=existing.find(q=>optionOf(q)===id);
   if(!q)return true;
   if(q.id!==p.id&&q.participation==='included')throw Error('Этот пункт уже есть в выбранном варианте.');
   reactivate(q);slot(q.id,q.version);
   return false;
  });
  if(pending.length&&!optionIds.includes(optionOf(p))){
   const next=pending.shift();
   commands.push({key:'owner',type:'reassign_route_owner',id:item.id,expected_version:item.version,decision_id:decisionId,
    manual_route:true,mappings:existing.map(q=>({placement_id:q.id,option_id:q.id===p.id?next:optionOf(q)}))});
   reactivate(p);slot(p.id,p.version);
  }
  addCopies(p,pending);
 }else if(optionIds.length&&optionOf(p)!==optionIds[0]){
  const existing=activeRows(s,'placements').filter(q=>q.item_id===p.item_id);
  const destination=existing.find(q=>optionOf(q)===optionIds[0]);
  if(destination){
   if(destination.participation==='included')throw Error('Этот пункт уже есть в выбранном варианте.');
   commands.push({key:'exclude',type:'set_participation',id:p.id,expected_version:p.version,participation:'excluded',manual_route:true});
   reactivate(destination);slot(destination.id,destination.version);
  }else{
   commands.push({key:'owner',type:'reassign_route_owner',id:item.id,expected_version:item.version,decision_id:decisionId,manual_route:true,
    mappings:existing.map(q=>({placement_id:q.id,option_id:q.id===p.id?optionIds[0]:optionOf(q)}))});
   slot(p.id,p.version);
  }
 }else if(all){
  const scopes=new Set(activeRows(s,'scopes').map(scope=>scope.id));
  for(const q of activeRows(s,'placements').filter(q=>q.item_id===p.item_id&&scopes.has(q.scope_id)&&displayed(q)))slot(q.id,q.version);
 }else {
  if(restore)reactivate(p);
  slot(p.id,p.version);
 }
 if(replace.length){
  const alternatives=routeOptions(s,decisionId).map(o=>o.id).filter(id=>!optionIds.includes(id));
  for(const q of replace){
   if(!alternatives.length){
    commands.push({key:'exclude'+commands.length,type:'set_participation',id:q.id,expected_version:q.version,participation:'excluded',manual_route:true});
   }else{
    reassign(q,decisionId,alternatives);
    addCopies(q,alternatives.slice(1),false);
   }
  }
 }
 return commands;
}
