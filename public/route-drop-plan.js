import {byId,occursOnDay} from './route-planning-model.js';
import {compactWhen} from './route-time.js';
import {fitRouteDrop} from './route-drop-target.js';
import {civil,civilDayStart,localInstants,minute,zoneAt} from './trip-timezones.js';
import {transition} from './planning-transitions.js';
import {placementConstraints} from './planning-schedule.js';
import {choiceWindows} from './planning-choice-windows.js';
import {ordinaryRoutePlacements} from './route-choice-actions.js';

export function shiftRouteDate(day,amount){
 const date=new Date(day+'T12:00:00Z');
 date.setUTCDate(date.getUTCDate()+amount);
 return date.toISOString().slice(0,10);
}
const included=(s,p)=>p.archived_at==null&&p.participation==='included'&&byId(s,'items',p.item_id)?.state!=='cancelled';
const instant=value=>value?Date.parse(value):NaN;
const span=p=>{
 const start=instant(p.starts_at),end=instant(p.ends_at);
 const duration=p.intended_duration_minutes||((end-start)/minute);
 return !Number.isFinite(start)||!(duration>0)?null:{start,end:Number.isFinite(end)?end:start+duration*minute,duration};
};
const title=(s,p)=>byId(s,'items',p.item_id)?.title||'Пункт маршрута';
const parentScope=(s,p)=>byId(s,'scopes',p.scope_id);
const ownerOf=(s,p)=>byId(s,'options',parentScope(s,p)?.option_id)?.item_id||null;
export function dropDecision(s,p){
 const owner=byId(s,'decisions',ownerOf(s,p));
 return owner&&owner.resolution!=='accepted'&&s.options.filter(o=>o.item_id===owner.id&&o.archived_at==null).length>1?owner.id:null;
}

function dayInterval(p,start,end,zone){
 // A neighbouring trip may use different local dates for the same instant.
 const planned=span(p);
 if(planned)return planned.end>start&&planned.start<end?{start:planned.start,end:planned.end,rows:[p]}:null;
 if(p.date_start&&p.date_start<=civil(end-1,zone).day&&(p.date_end||p.date_start)>=civil(start,zone).day){
  // A start without an arrival is safe as a leading edge only.
  const fixed=instant(p.starts_at);
  return {start:Number.isFinite(fixed)?Math.max(start,fixed):start,end,rows:[p],uncertain:true};
 }
 return null;
}
function minuteBoundary(s,from,to,now){
 const relation=transition(s,from,to,now);
 return relation.approximate?relation.mandatory_minutes:relation.required_minutes??relation.mandatory_minutes;
}
function routeTimeSlot(p,zone,endZone,start,end){
 const date_start=civil(start,zone).day,date_end=civil(end,endZone).day;
 return {date_start,date_end,starts_at:new Date(start).toISOString(),ends_at:p.ends_at?new Date(end).toISOString():null,
  start_timezone:zone,end_timezone:endZone,precision:p.precision==='approximate'?'approximate':'exact',part_of_day:null,
  intended_duration_minutes:(end-start)/minute};
}
export function planRouteDrop(model,p,target,zonePlan){
 const s=model.sources,day=target.day,original=span(p);
 const blocked=(reason,extra={})=>({status:'blocked',reason,...extra});
 if(!day||day==='9999')return blocked('Выберите день для переноса');
 if(!original)return blocked('Уточните время и длительность пункта');
 const clock=civil(original.start,p.start_timezone||'Asia/Taipei').time;
 const transport=byId(s,'items',p.item_id)?.kind==='transport';
 const zone=zonePlan?.changes?.length&&!(transport&&p.start_timezone)
  ?zoneAt(Date.parse(day+'T12:00:00Z'),zonePlan).zone:p.start_timezone||'Asia/Taipei';
 const endZone=transport&&p.end_timezone||zone;
 const start=civilDayStart(day,zone),dayEnd=civilDayStart(shiftRouteDate(day,1),zone);
 // The window is measured in departure-zone days, not in airport dates.
 const lastDay=transport?civil(original.end,zone).day:p.date_end;
 const crossing=lastDay&&p.date_start?Math.max(0,(Date.parse(lastDay)-Date.parse(p.date_start))/86400000):0;
 const horizon=crossing?civilDayStart(shiftRouteDate(day,1+crossing),zone):dayEnd;
 const preferred=localInstants(day,clock,zone);
 if(preferred.length!==1&&day!==p.date_start)return blocked('Уточните местное время в редакторе');
 const preferredStart=day===p.date_start&&zone===p.start_timezone?original.start:preferred[0];
 if(!Number.isFinite(preferredStart))return blocked('Уточните местное время в редакторе');
 const owner=dropDecision(s,p),former=target.sourceContext?target.sourceContext.decisionId:owner,decisionId=target.decisionId||null;
 const sourceOption=target.sourceContext?target.sourceContext.optionId:parentScope(s,p)?.option_id;
 const syntheticCommon=former&&target.sourceContext?.shared&&!ownerOf(s,p);
 const decision=byId(s,'decisions',decisionId);
 const rootScope=decision?.scope_id||byId(s,'decisions',former)?.scope_id||s.scopes.find(sc=>!sc.parent_scope_id&&sc.archived_at==null)?.id;
 const scope=decisionId?s.scopes.find(sc=>sc.archived_at==null&&sc.option_id===target.optionId)?.id:rootScope;
 if(!scope)return blocked('Этот вариант пока недоступен');
 if(decisionId&&s.placements.some(q=>q.id!==p.id&&q.scope_id===scope&&q.item_id===p.item_id&&included(s,q)))
  return blocked('Этот пункт уже есть в выбранном варианте');
 const sameStart=decisionId===former&&(target.optionId||null)===(sourceOption||null);
 const rows=s.placements.filter(candidate=>included(s,candidate)&&candidate.id!==p.id);
 if(target.calendar&&rows.some(r=>{
  const item=byId(s,'items',r.item_id);
  return item&&item.kind!=='stay'&&(occursOnDay(r,item,day)||dayInterval(r,start,dayEnd,zone));
 }))
  return blocked('Выберите место в ленте');
 const outsideRows=owner&&!decisionId?rows.filter(r=>r.item_id!==p.item_id||ownerOf(s,r)!==owner):rows;
 const forDay=row=>row&&byId(s,'items',row.item_id)?.kind!=='stay'?dayInterval(row,start,horizon,zone):null;
 const asOrdinary=id=>ordinaryRoutePlacements({...s,placements:outsideRows},id);
 const timed=rows=>rows.map(forDay).filter(i=>i&&(!i.uncertain||i.rows[0].starts_at));
 const branch=timed(asOrdinary(scope));
 const envelopes=new Map(choiceWindows({...s,placements:outsideRows},zone).filter(w=>w.scopeId===rootScope&&w.start<horizon&&w.end>start).map(w=>{
  const members=outsideRows.filter(row=>ownerOf(s,row)===w.id&&forDay(row)&&
   (instant(row.starts_at)===w.start||instant(row.ends_at)===w.end));
  return [w.id,{...w,rows:members,decisionId:w.id}];
 }));
 if(target.calendar&&envelopes.size)return blocked('Выберите место в ленте');
 const anchor=entry=>entry?.dataset?.placement?forDay(byId(s,'placements',entry.dataset.placement)):envelopes.get(entry?.dataset?.decisionId);
 const prev=anchor(target.prev),next=anchor(target.next);
 const own=decisionId?envelopes.get(decisionId):null;
 const combine=target.combineId&&byId(s,'placements',target.combineId);
 const sameItem=combine?.item_id===p.item_id;
 const paired=combine&&forDay(combine);
 if(prev?.uncertain&&!prev.rows[0].ends_at||next?.uncertain&&!next.rows[0].starts_at)return blocked('Уточните время соседнего пункта');
 if(combine&&(!paired||sameItem||former||decisionId||!asOrdinary(scope).some(p=>p.id===combine.id)||combine.precision==='day'||paired.uncertain))return blocked('Выберите другой пункт для создания выбора');
 const occupancy=[...branch,...(decisionId?timed(asOrdinary(rootScope)):[]),
  ...[...envelopes].filter(([id])=>id!==decisionId).map(([,interval])=>interval).filter(Boolean)];
 let after=Math.max(start,prev?.end??start),before=Math.min(horizon,next?.start??horizon);
 let rightLimit=next,leftLimit=prev;
 if(paired)after=paired.start;
 const lower=paired?.start??own?.start??after,upper=paired?.end??own?.end??before;
 for(const occupied of occupancy){
  if(occupied.rows.some(row=>row.id===combine?.id))continue;
  if(occupied.end<=lower){
   const boundary=occupied.end+Math.max(0,...occupied.rows.map(row=>minuteBoundary(s,row,p,model.evaluated_at)))*minute;
   if(boundary>after){after=boundary;leftLimit=occupied;}
  }else if(occupied.start>=upper){
   const boundary=occupied.start-Math.max(0,...occupied.rows.map(row=>minuteBoundary(s,p,row,model.evaluated_at)))*minute;
   if(boundary<before){before=boundary;rightLimit=occupied;}
  }else if(occupied.start<before&&occupied.end>after){
   const desired=paired?.start??preferredStart;
   if(!paired&&occupied.end<=desired){after=Math.max(after,occupied.end);leftLimit=occupied;}
   else if(occupied.start>=desired){before=Math.min(before,occupied.start);rightLimit=occupied;}
   else if(!paired&&prev&&occupied.start>=after){before=occupied.start;rightLimit=occupied;}
   else if(!paired&&next&&occupied.end<=before){after=occupied.end;leftLimit=occupied;}
   else return blocked(occupied.decisionId?'Это время занимает другой выбор':'Это время уже занято');
  }
 }
 if(prev?.rows.length)after=Math.max(after,prev.end+Math.max(...prev.rows.map(row=>minuteBoundary(s,row,p,model.evaluated_at)))*minute);
 if(next?.rows.length)before=Math.min(before,next.start-Math.max(...next.rows.map(row=>minuteBoundary(s,p,row,model.evaluated_at)))*minute);
 const pin=placementConstraints(s,p,model.evaluated_at);
 const minimum=Math.max(1,...pin.filter(c=>c.kind==='min_duration').map(c=>c.min_duration||1));
 const maximum=Math.min(original.duration,...pin.filter(c=>c.kind==='max_duration').map(c=>c.max_duration||original.duration));
 for(const c of pin.filter(c=>c.kind==='window'&&c.type==='constraint')){
  if(c.start_min!==null)after=Math.max(after,c.start_min);
  if(c.end_max!==null)before=Math.min(before,c.end_max);
 }
 const fit=fitRouteDrop({preferred:preferredStart/minute,duration:original.duration,after:after/minute,
  before:Math.min(before,maximum<original.duration?after+maximum*minute:before)/minute,minimum,attach:paired?'after':former&&!decisionId&&(prev?.decisionId===former||next?.decisionId===former)?(prev?.decisionId===former?'after':'before'):null});
 if(fit.status==='blocked'||fit.start*minute>=dayEnd)return blocked('Здесь нет подходящего промежутка');
 const slot=(duration=original.duration)=>{
  const a=fit.status==='short'&&preferredStart/ minute>fit.start&&!paired?fit.end-duration:fit.start;
  const data=routeTimeSlot(p,zone,endZone,a*minute,(a+duration)*minute);
  // An estimated duration is not a confirmed arrival date.
  if(transport&&!p.ends_at)data.date_end=p.date_end?shiftRouteDate(p.date_end,(Date.parse(data.date_start)-Date.parse(p.date_start))/86400000):null;
  return data;
 };
 const preview=slot(Math.min(original.duration,Math.floor(fit.available)));
 if(target.calendar&&(fit.status!=='fits'||instant(preview.starts_at)!==preferredStart))return blocked('Выберите место в ленте');
 if(preview.date_start!==day)return blocked('Выберите место для начала в этот день');
 const noChange=sameStart&&!combine&&p.date_start===day&&instant(preview.starts_at)===original.start&&fit.status==='fits';
 const limit=rightLimit||leftLimit,at=rightLimit?.start||leftLimit?.end;
 const limitTitle=limit?.decisionId?'Выбор маршрута':limit?.rows[0]?title(s,limit.rows[0]):'';
 return {...fit,available:Math.floor(fit.available),slot,preview,noChange,duration:original.duration,minimum,
  reason:limitTitle&&at?('В '+civil(at,zone).time+(rightLimit?' начинается ':' заканчивается ')+'«'+limitTitle+'»'):'',
  sourceDecision:former,
  options:combine?{createWith:[combine.id]}:decisionId?{decisionId,optionIds:[target.optionId],
   ...(syntheticCommon&&former===decisionId?{sharedOptionIds:s.options.filter(o=>o.item_id===decisionId&&o.archived_at==null&&o.id!==target.optionId).map(o=>o.id)}:{})
  }:owner?{detach:true}:{}};
}

export function routeMoveInterval(from,to){
 const simple=p=>p.start_timezone===from.start_timezone&&(!p.end_timezone||p.start_timezone===p.end_timezone)&&
  (!p.date_end||p.date_start===p.date_end);
 if(!simple(from)||!simple(to))return [from,to].map(p=>compactWhen(p)).join(' → ');
 const before=routeDropClock(from),after=routeDropClock(to);
 if(from.date_start===to.date_start)return before===after?'':before+' → '+after;
 const dates=[from,to].map(p=>compactWhen({date_start:p.date_start}));
 return before===after?dates.join(' → ')+' · '+after:dates[0]+' '+before+' → '+dates[1]+' '+after;
}

export function routeDropClock(slot){
 if(!slot?.starts_at)return '';
 const start=civil(slot.starts_at,slot.start_timezone).time;
 return slot.ends_at?start+'–'+civil(slot.ends_at,slot.end_timezone).time:start;
}
