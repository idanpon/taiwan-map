import {escapeHtml as esc} from './client-runtime.js';
import {compactWhen} from './route-time.js';
import {installPlanningDrag} from './planning-drag.js';
import {byId} from './route-planning-model.js';
import {routeDropGhost,routeDropMarker} from './route-drop-target.js';
import {planRouteDrop,routeDropClock} from './route-drop-plan.js';
import {itemAppearance,routeIcon as icon} from './route-ui.js';
import {planningScrollBounds} from './planning-scroll.js';

const elements=(node,selector)=>[...node.querySelectorAll(selector)];
const element=html=>{const t=document.createElement('template');t.innerHTML=html;return t.content.firstElementChild;};
const lanes='.route-list-day,.route-option-date';
const cardSelector=':scope>.route-card,:scope>.route-decision';
const insertionDelay=150;

export function createRoutePlanningDrag({canvas,getModel,getDay,getZone,editable,enabled,mobile,calendarOpen,openCalendar,closeCalendar,moveMonth,pickDay,commit,toast,editStay,cancelZone,onStart,onEnd}){
 const records=new Map(),decorated=new Map(),calendarTargets=new Map();
 let registeredLane=null;
 let source=null,sourceContext=null,active=null,released=null,hover=null,hoverTimer=0,nav='',navTimer=0;
 let calendarOpenedForDrag=false,lastPoint=null,pickedAt=null,outsidePoint=null;
 const sources=()=>getModel().sources;
 const selectedName=()=>byId(sources(),'items',source.item_id)?.title||'Пункт маршрута';
 const appearance=()=>itemAppearance(sources(),byId(sources(),'items',source.item_id),source);
 const cardFor=id=>canvas.querySelector(`[data-placement="${CSS.escape(id)}"]`);
 const currentDay=()=>getDay()||source?.date_start;
 const isCancelTarget=hit=>Boolean(cancelZone?.contains(hit));

 function sync(){
  for(const card of elements(canvas,'.route-agenda [data-placement]')){
   const p=byId(sources(),'placements',card.dataset.placement),i=byId(sources(),'items',p?.item_id);
   if(!editable()||p?.participation!=='included'||['done','cancelled'].includes(i?.state))continue;
   const open=card.querySelector('.route-card-open');
   card.dataset.dragItem=p.id;open.dataset.item=p.id;
   if(i.kind==='stay'){
    open.title='Даты проживания меняются в карточке';
    card.dataset.dragBlocked='';
   }
  }
  if(source){
   source=byId(sources(),'placements',source.id);
   if(!source)clear();
  }
 }
 function laneContext(lane){
  const enclosing=lane.closest('.route-decision');
  const decisionId=enclosing?.dataset.decisionId||null;
  const decision=byId(sources(),'decisions',decisionId);
  const optionId=enclosing?.querySelector(':scope>header [role="tab"][aria-selected="true"]')?.dataset.id.split(':').at(-1)||
   decision?.working_option_id||sources().options.find(o=>o.item_id===decisionId&&o.archived_at==null)?.id;
  const day=lane.dataset.routeBranchDate||lane.dataset.routeDate||lane.closest('[data-route-date]')?.dataset.routeDate||currentDay();
  return {day,decisionId,optionId};
 }
 function paint(record,visible){
  const {node,marker,empty,context}=record;
  node.toggleAttribute('data-active-drop',visible);
  if(empty)node.querySelector('p')?.setAttribute('aria-hidden',String(visible));
  marker.hidden=!visible;
  if(!visible)return;
  const {fit}=record;
  const label=empty&&context.optionId?'В этот вариант · '+compactWhen({date_start:context.day}):'Перенести на этот день';
  marker.innerHTML=(empty?'<strong>'+esc(label)+'</strong>':'')+routeDropMarker({
   layout:empty?'day':'line',title:selectedName(),status:fit.status,
   label:fit.status==='blocked'?fit.reason:'',value:fit.status==='blocked'?'Перенос недоступен':fit.status==='short'?'Доступно '+fit.available+' мин':routeDropClock(fit.preview)
  });
 }
 function runSource(id){
  source=byId(sources(),'placements',id);
  const card=cardFor(id),lane=card?.closest(lanes);
  sourceContext=lane?{...laneContext(lane),shared:Boolean(card.querySelector('.route-shared-option'))}:null;
  return source;
 }
 function targetFit(context){return planRouteDrop(getModel(),source,{...context,sourceContext},getZone());}
 function addTarget(lane,context,{prev,next,empty}={}){
  const query={...context,prev,next};let calculated;
  const node=empty||element('<div class="route-drop-gap"></div>');
  const marker=element('<div class="route-drop-place" hidden></div>');
  const record={node,marker,empty,context,get fit(){return calculated??=targetFit(query);}};
  if(!empty){if(prev)node.dataset.dropPrevious='';if(next)node.dataset.dropNext='';lane.insertBefore(node,next||null);}
  else node.classList.add('route-drop-empty');
  node.append(marker);
  records.set(node,record);
 }
 function combineCard(card,context){
  if(card.dataset.kind==='stay'||context.decisionId||!card.dataset.placement||card.dataset.placement===source.id||sourceContext?.decisionId||decorated.has(card))return;
  const query={...context,combineId:card.dataset.placement};let calculated;
  const cue=element('<span class="route-drop-combine-cue"></span>');
  decorated.set(card,{node:card,cue,get fit(){return calculated??=targetFit(query);}});
  card.classList.add('route-drop-combine-target');
  const frame=card.querySelector('.route-visit-frame')||card;
  frame.append(cue);
 }
 function register(lane){
  registeredLane=lane;
  const context=laneContext(lane);
  if(context.day==='9999')return;
  const cards=elements(lane,cardSelector),neighbors=cards.filter(c=>c.dataset.placement!==source.id&&c.dataset.kind!=='stay');
  if(!neighbors.length){
   let empty=lane.matches('.route-option-viewport')?lane:lane.querySelector(':scope>.route-empty');
   if(!empty){
    if(cards.some(c=>c.dataset.placement===source.id))return;
    empty=element('<div class="route-empty" data-synthetic-drop><p>'+(cards.length?'Можно добавить пункт':'На этот день планов нет')+'</p></div>');
    lane.append(empty);
   }
   addTarget(lane,context,{empty});
  }else{
   lane.classList.add('route-drop-lane');
   for(let i=0;i<=neighbors.length;i++)addTarget(lane,context,{prev:neighbors[i-1],next:neighbors[i]});
   for(const card of neighbors)combineCard(card,context);
  }
 }
 function laneAt(hit){
  const lane=hit?.closest(lanes+',.route-option-viewport');
  if(!lane||!canvas.contains(lane))return null;
  if(lane.matches('.route-option-viewport')&&lane.querySelector(':scope>.route-option-date'))return lane.closest(lanes);
  return lane;
 }
 function prepareLane(hit,x,y){
  if(laneAt(hit)===registeredLane)return hit;
  clearHover();
  clean();
  // Folding the previous insertion point can change which row is under the finger.
  hit=document.elementFromPoint(x,y);
  const lane=laneAt(hit);
  if(!lane)return hit;
  register(lane);
  return document.elementFromPoint(x,y);
 }
 function clean(){
  for(const [node,{empty,marker}] of records){
   if(empty){node.removeAttribute('data-active-drop');node.classList.remove('route-drop-empty');node.querySelector('p')?.removeAttribute('aria-hidden');marker.remove();if(node.hasAttribute('data-synthetic-drop'))node.remove();}
   else node.remove();
  }
  records.clear();
  for(const [card,{cue}] of decorated){
   card.removeAttribute('data-armed');card.classList.remove('route-drop-combine-target');cue.remove();
  }
  decorated.clear();
  registeredLane?.classList.remove('route-drop-lane');
  registeredLane=null;
 }
 function clearHover(){
  clearTimeout(hoverTimer);hoverTimer=0;hover=null;
  if(active?.cue)active.node.removeAttribute('data-armed');else if(active)paint(active,false);
  active=null;
 }
 function showInsertionAfterPause(record){
  clearTimeout(hoverTimer);
  hoverTimer=setTimeout(()=>{active=record;paint(record,true);},insertionDelay);
 }
 function stopNavigation(){clearTimeout(navTimer);navTimer=0;nav='';outsidePoint=null;}
 function clear(){
  stopNavigation();clearHover();calendarTargets.clear();clean();
  if(cancelZone){cancelZone.hidden=true;cancelZone.removeAttribute('data-drop-active');}
  if(calendarOpenedForDrag)closeCalendar();
  calendarOpenedForDrag=false;lastPoint=null;pickedAt=null;
  source=null;sourceContext=null;
 }
 const hitTarget=(hit,x,y)=>{
  const ownGap=hit?.closest('.route-drop-gap,.route-drop-empty');
  if(ownGap&&records.has(ownGap))return records.get(ownGap);
  if(active&&!active.cue&&!active.empty){
   const b=active.node.getBoundingClientRect();
   if(x>=b.left&&x<=b.right&&y>=b.top-6&&y<=b.bottom+6)return active;
  }
  const card=hit?.closest('.route-card,.route-decision');
  if(!card)return null;
  const b=card.getBoundingClientRect();
  const near=y<=b.top+6?card.previousElementSibling:y>=b.bottom-6?card.nextElementSibling:null;
  return records.get(near)||decorated.get(card)||null;
 };
 function hoverCalendar(key,callback,repeats=false){
  if(nav===key)return;
  stopNavigation();nav=key;
  const update=()=>{
   if(nav!==key)return;
   if(!repeats){callback();gesture.refreshTarget();return;}
   callback();gesture.refreshTarget();
   if(nav===key)navTimer=setTimeout(update,650);
  };
  navTimer=setTimeout(update,450);
 }
 function hoverOutsideCalendar(x,y){
  if(outsidePoint&&Math.hypot(x-outsidePoint.x,y-outsidePoint.y)<=8)return;
  stopNavigation();
  hoverCalendar('close',()=>{
   clearHover();
   calendarOpenedForDrag=false;
   pickedAt={...lastPoint,target:null};
   closeCalendar();
  });
  outsidePoint={x,y};
 }
 function calendarDrop(date){
  if(!calendarTargets.has(date)){
   const fit=targetFit({day:date,calendar:true});
   // Keep the reason so a blocked drop is explained only on release.
   calendarTargets.set(date,fit.noChange?null:{fit,calendar:true});
  }
  return calendarTargets.get(date);
 }
 function scrollEdges({hit,area,y}){
  if(pickedAt||isCancelTarget(hit)||hit?.closest('.route-sidebar,.route-agenda-controls,.topbar'))return null;
  if(!mobile())return planningScrollBounds(area,window);
  const sidebar=canvas.querySelector('.route-sidebar');
  if(sidebar.hasAttribute('data-drag-calendar'))return null;
  const start=Math.max(sidebar.getBoundingClientRect().bottom,canvas.querySelector('.route-agenda-controls').getBoundingClientRect().bottom);
  const end=window.innerHeight;
  if(y<start||y>end)return null;
  const edge=Math.min(44,(end-start)/3);
  return {top:start+edge,bottom:end-edge};
 }
 function scrollAnchor(original,area){
  const top=area?.getBoundingClientRect().top??canvas.querySelector('.route-sidebar').getBoundingClientRect().bottom;
  const bottom=area?.getBoundingClientRect().bottom??window.innerHeight;
  const visible=node=>{
   const box=node.getBoundingClientRect();
   return box.bottom>top&&box.top<bottom;
  };
  if(visible(original))return original;
  return elements(canvas,'.route-agenda :is(.route-date,.route-card,.route-decision>header)').find(visible);
 }
 const gesture=installPlanningDrag({surface:canvas,document,window,enabled,dropOutsideCalendar:true,
  scrollEdges,scrollAnchor,
  onBlocked(id,card){toast('Даты проживания меняются в карточке','neutral',{label:'Изменить даты',run:()=>editStay(id,card)});},
  makePreview(id){
   onStart?.();
   clear();released=null;runSource(id);
   if(cancelZone)cancelZone.hidden=false;
   return element(routeDropGhost({title:selectedName(),appearance:appearance()}));
  },
  onTarget(_day,_preview,{hit,x,y,scrolling}){
   if(!source)return;
   lastPoint={x,y};
   const cancelling=isCancelTarget(hit);
   cancelZone?.toggleAttribute('data-drop-active',cancelling);
   if(cancelling){stopNavigation();clearHover();pickedAt=null;released=null;return;}
   if(pickedAt){
    if(Math.hypot(x-pickedAt.x,y-pickedAt.y)<6){released=pickedAt.target;return;}
    pickedAt=null;
   }
   const calendarShowing=mobile()&&calendarOpen();
   const opener=mobile()&&hit?.closest('.route-mobile-tools [data-route-action=calendar]');
   if(opener&&(!calendarShowing||nav==='open')){
    clearHover();released=null;
    if(!calendarShowing){
     hoverCalendar('open',()=>{calendarOpenedForDrag=true;openCalendar();});
    }
    return;
   }
   const button=hit?.closest('.route-month [data-route-action]');
   if(button&&canvas.contains(button)){
    clearHover();
    if(button.dataset.routeAction==='month'){
     const direction=Number(button.dataset.id);released=null;
     hoverCalendar('month:'+direction,()=>moveMonth(direction,{gesture:true}),true);
    }else{
     const date=button.dataset.id;
     const destination=calendarDrop(date);
     hoverCalendar('day:'+date,()=>{
      if(mobile())pickedAt={...lastPoint,target:destination};
      pickDay(date,{gesture:true});
     });
     released=destination;
    }
    return;
   }
   if(calendarShowing&&!hit?.closest('.route-calendar-frame'))hoverOutsideCalendar(x,y);
   else stopNavigation();
   let record=hitTarget(prepareLane(hit,x,y),x,y);
   const expandedGap=active&&!active.cue&&!active.empty;
   if(record!==(hover||active)||scrolling&&expandedGap){
    clearHover();
    if(expandedGap)record=hitTarget(document.elementFromPoint(x,y),x,y);
    if(record?.cue){
     hover=record;
     hoverTimer=setTimeout(()=>{
      active=record;
      const blocked=record.fit.status==='blocked';
      record.node.dataset.armed=blocked?'blocked':'true';
      record.cue.innerHTML=icon(blocked?'lock':'decision')+(blocked?'Перенос недоступен':'Создать выбор');
      released=record;
     },450);
    }else if(record&&!record.fit.noChange){
     if(record.empty){active=record;paint(record,true);}
     else hover=record;
    }
   }
   if(hover&&!hover.cue&&!active&&(scrolling||!hoverTimer))showInsertionAfterPause(hover);
   released=active||(hover?.cue?null:hover);
  },
  onDragEnd(){
   if(released)released={...released,placement:source};
   clear();
   if(onEnd)queueMicrotask(onEnd); // Read the scroll position after the gesture restores its anchor.
  },
  onDrop(){
   const target=released;released=null;
   if(!target)return;
   if(target.fit.status==='blocked'){toast(target.fit.reason);return;}
   if(target.calendar&&mobile())closeCalendar();
   return commit(target.placement,target.fit);
  },
  onError:e=>toast(e.message)
 });
 return {sync,cancelPending(){if(!gesture.claimed)gesture.cancel();},beforeRender:gesture.cancel,reset(){gesture.cancel();clear();released=null;},get moving(){return gesture.claimed;}};
}
