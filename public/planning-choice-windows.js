import {live,activePlacement} from './planning-readiness.js';
import {compatibleScopes, routeError, scopePath} from './planning-scopes.js';
import {civilDayStart} from './trip-timezones.js';
import {plannedNights,nextDay} from './planning-stay-nights.js';

const dayMs = 86400000;
const minuteMs = 60000;
const overlaps = (a,b) => a.start<b.end && b.start<a.end;
const byId = rows => new Map(rows.map(row=>[row.id,row]));
const decisionRef = window => ({type:'decision',id:window.id});

export function routePlacementWindow(placement,zone='Asia/Taipei',kind='visit'){
  if(!placement)return null;
  const startAt=Date.parse(placement.starts_at),endAt=Date.parse(placement.ends_at);
  if(Number.isFinite(startAt)&&Number.isFinite(endAt))return startAt<endAt?{start:startAt,end:endAt}:null;
  if(Number.isFinite(startAt)&&placement.intended_duration_minutes>0)
    return {start:startAt,end:startAt+placement.intended_duration_minutes*minuteMs};
  const first=placement.date_start||placement.date_end,last=placement.date_end||first;
  const lastDay=Date.parse(last);
  if(!Number.isFinite(Date.parse(first))||!Number.isFinite(lastDay))return null;
  const boundary=kind==='stay'?last:new Date(lastDay+dayMs).toISOString().slice(0,10);
  const start=Number.isFinite(startAt)?startAt:civilDayStart(first,placement.start_timezone||zone);
  const end=Number.isFinite(endAt)?endAt:civilDayStart(boundary,placement.end_timezone||placement.start_timezone||zone);
  return start<end?{start,end}:null;
}

function placementIdentity(placement,places){
  const {date_start,date_end,starts_at,ends_at,start_timezone,end_timezone,precision,part_of_day,intended_duration_minutes}=placement;
  const duration=starts_at&&ends_at?null:intended_duration_minutes;
  return JSON.stringify([date_start,date_end,starts_at,ends_at,start_timezone,end_timezone,precision,part_of_day,duration,placement.stay_nights_json,places]);
}

// Shared nights at either end do not extend the choice.
function differingStayNights(placements,scopes,placesByPlacement){
  const byNight=new Map();
  for(const p of placements){
    for(const night of plannedNights(p)){
      if(!byNight.has(night))byNight.set(night,new Map());
      byNight.get(night).set(p.scope_id,JSON.stringify((placesByPlacement.get(p.id)||[]).toSorted()));
    }
  }
  return [...byNight].filter(([,present])=>scopes.some(id=>!present.has(id))||new Set(present.values()).size>1).map(([night])=>night).sort();
}

function choiceMembership(s){
  const items=byId(s.items),placementsByScope=new Map(),placesByPlacement=new Map(),optionsByDecision=new Map();
  for(const option of s.options.filter(live)){
    const options=optionsByDecision.get(option.item_id)||[];
    options.push(option.id);optionsByDecision.set(option.item_id,options);
  }
  for(const link of s.placement_places.filter(live)){
    const places=placesByPlacement.get(link.placement_id)||[];
    places.push(JSON.stringify([link.role,link.selection,link.place_id,link.label_snapshot]));placesByPlacement.set(link.placement_id,places);
  }
  for(const placement of s.placements){
    if(!live(placement)||placement.participation!=='included'||!live(items.get(placement.item_id))||items.get(placement.item_id).state==='cancelled')continue;
    const members=placementsByScope.get(placement.scope_id)||[];
    members.push(placement);placementsByScope.set(placement.scope_id,members);
  }
  function differingPlacements(optionIds){
    const ownerScopes=s.scopes.filter(scope=>live(scope)&&optionIds.includes(scope.option_id));
    const byItem=new Map();
    for(const scope of ownerScopes){
      for(const p of placementsByScope.get(scope.id)||[]){
        const sameItem=byItem.get(p.item_id)||[];
        sameItem.push(p);byItem.set(p.item_id,sameItem);
      }
    }
    return [...byItem.values()].flatMap(placements=>{
      if(optionIds.length>1&&placements.length===optionIds.length){
        const versions=new Set(placements.map(p=>placementIdentity(p,(placesByPlacement.get(p.id)||[]).sort())));
        if(versions.size===1)return [];
      }
      return placements;
    });
  }
  return {items,optionsByDecision,differingPlacements,placesByPlacement};
}

export function choiceHasOwnPlacements(s,decisionId,scopeId){
  const {optionsByDecision,differingPlacements}=choiceMembership(s);
  return differingPlacements(optionsByDecision.get(decisionId)||[]).some(p=>p.scope_id===scopeId);
}

export function choiceWindows(s,zone='Asia/Taipei'){
  const {items,optionsByDecision,differingPlacements,placesByPlacement}=choiceMembership(s);
  return s.decisions.flatMap(d=>{
    const item=items.get(d.id),optionIds=optionsByDecision.get(d.id)||[];
    if(!live(d)||!live(item)||item.state==='cancelled'||d.resolution==='accepted'||optionIds.length<2||
      !scopePath(s,d.scope_id).every(live))return [];
    const differing=differingPlacements(optionIds), intervals=[];
    const stays=Map.groupBy(differing.filter(p=>items.get(p.item_id).kind==='stay'),p=>p.item_id);
    const scopes=s.scopes.filter(sc=>live(sc)&&optionIds.includes(sc.option_id)).map(sc=>sc.id);
    for(const placements of stays.values()){
      const dates=differingStayNights(placements,scopes,placesByPlacement);
      if(dates.length){
        const tz=placements[0].start_timezone||zone;
        intervals.push({start:civilDayStart(dates[0],tz),end:civilDayStart(nextDay(dates.at(-1)),tz)});
      }
    }
    for(const p of differing.filter(p=>items.get(p.item_id).kind!=='stay')){
      const interval=routePlacementWindow(p,zone,items.get(p.item_id).kind);
      if(interval)intervals.push(interval);
    }
    if(!intervals.length)return [];
    return [{id:d.id,scopeId:d.scope_id,optionIds,start:Math.min(...intervals.map(w=>w.start)),end:Math.max(...intervals.map(w=>w.end))}];
  });
}

function containedIntersection(a,b,oldA,oldB){
  return oldA&&oldB&&overlaps(oldA,oldB)&&
    Math.max(a.start,b.start)>=Math.max(oldA.start,oldB.start)&&
    Math.min(a.end,b.end)<=Math.min(oldA.end,oldB.end);
}

export function validateChoiceWindows(before,s,zone){
  const windows=choiceWindows(s,zone),previous=byId(choiceWindows(before,zone));
  for(const [index,a] of windows.entries()){
    for(const b of windows.slice(index+1)){
      // Existing nested routes remain available through the model3 API.
      if(a.scopeId!==b.scopeId||!overlaps(a,b)||containedIntersection(a,b,previous.get(a.id),previous.get(b.id)))continue;
      routeError('ROUTE_CHOICE_OVERLAP','Границы этого выбора пересекают соседнюю карточку выбора.',[decisionRef(a),decisionRef(b)]);
    }
  }
  if(windows.length<2)return;
  const items=byId(s.items),originals=byId(before.placements);
  for(const p of s.placements){
    if(!p.starts_at)continue;
    const old=originals.get(p.id);
    if(old?.participation==='included'&&old.scope_id===p.scope_id&&old.starts_at===p.starts_at&&
      old.ends_at===p.ends_at&&old.intended_duration_minutes===p.intended_duration_minutes)continue;
    const item=items.get(p.item_id);
    if(!scheduledPlacement(s,p,item))continue;
    const interval=routePlacementWindow(p,zone,item.kind);
    if(!interval)continue;
    const hits=windows.filter(window=>compatibleScopes(s,p.scope_id,window.scopeId)&&overlaps(interval,window));
    if(hits.length<2)continue;
    const oldInterval=old?.participation==='included'&&routePlacementWindow(old,zone,item.kind);
    if(old?.scope_id===p.scope_id&&hits.every(window=>containedIntersection(interval,window,oldInterval,previous.get(window.id))))continue;
    routeError('ROUTE_MULTIPLE_CHOICES','Это время попадает сразу в две карточки выбора.',hits.map(decisionRef));
  }
}

function scheduledPlacement(s,p,item){
  if(!live(p)||p.participation!=='included'||!live(item)||item.state==='cancelled')return false;
  const path=scopePath(s,p.scope_id);
  return path.length>0&&path.every(scope=>{
    if(!live(scope))return false;
    if(!scope.option_id)return true;
    const option=s.options.find(o=>o.id===scope.option_id);
    const decision=s.decisions.find(d=>d.id===option?.item_id);
    return live(option)&&live(decision)&&(decision.resolution!=='accepted'||decision.accepted_option_id===option.id);
  });
}

export function validateManualRoutePlacements(before,s,ids,manual=new Set()){
  if(!ids.size)return;
  const exact=(s)=>{
    const items=byId(s.items);
    return s.placements.flatMap(p=>{
      const item=items.get(p.item_id);
      if(!p.starts_at||!p.ends_at&&!p.intended_duration_minutes||!scheduledPlacement(s,p,item)||item.kind==='stay')return [];
      const interval=routePlacementWindow(p);
      return interval?[{...interval,id:p.id,itemId:p.item_id,scopeId:p.scope_id}]:[];
    });
  };
  const inspect=(p,q)=>manual.has(p.id)||!activePlacement(s,s.placements.find(x=>x.id===p.id))||!activePlacement(s,s.placements.find(x=>x.id===q.id));
  const previous=byId(exact(before)),current=exact(s);
  const stays=s.placements.filter(p=>s.items.some(i=>i.id===p.item_id&&i.kind==='stay'&&scheduledPlacement(s,p,i)));
  for(const p of stays.filter(p=>ids.has(p.id)))for(const q of stays){
    if(q.item_id===p.item_id||!compatibleScopes(s,p.scope_id,q.scope_id)||!inspect(p,q))continue;
    const other=new Set(plannedNights(q)),dates=plannedNights(p).filter(day=>other.has(day));
    if(!dates.length)continue;
    const prevP=before.placements.find(r=>r.id===p.id),prevQ=before.placements.find(r=>r.id===q.id);
    if(prevP&&prevQ&&prevP.participation==='included'&&prevQ.participation==='included'&&compatibleScopes(before,prevP.scope_id,prevQ.scope_id)&&dates.every(day=>plannedNights(prevP).includes(day)&&plannedNights(prevQ).includes(day)))continue;
    routeError('STAY_NIGHT_OVERLAP','На эти ночи уже запланировано другое жильё.',[{type:'placement',id:p.id},{type:'placement',id:q.id}],{nights:dates});
  }
  for(const p of current.filter(p=>ids.has(p.id))){
    for(const q of current){
      if(!inspect(p,q)||p.itemId===q.itemId||!compatibleScopes(s,p.scopeId,q.scopeId)||!overlaps(p,q))continue;
      const oldP=previous.get(p.id),oldQ=previous.get(q.id);
      if(oldP?.scopeId===p.scopeId&&oldQ?.scopeId===q.scopeId&&containedIntersection(p,q,oldP,oldQ))continue;
      routeError('ROUTE_TIME_CONFLICT','Выбранное время занято другим пунктом маршрута.',[{type:'placement',id:p.id},{type:'placement',id:q.id}]);
    }
  }
}
