import {escapeHtml as esc} from './client-runtime.js';
import {iconBadge, routeIcon} from './route-ui.js';

// Times share the target day's axis. The caller supplies the occupied boundaries.
export function fitRouteDrop({preferred, duration, after, before, minimum=1, attach=null}){
 const available=before-after;
 if(available<minimum)return {status:'blocked', available};
 if(duration>available)return {status:'short', available, start:after, end:before};
 const latest=before-duration;
 const start=attach==='after'?after:attach==='before'?latest:Math.max(after,Math.min(preferred,latest));
 return {status:'fits', available, start, end:start+duration};
}

export function routeDropLimits({start,end}, intervals){
 let after=0;
 let before=24*60;
 const overlapping=[];
 for(const interval of intervals){
  if(interval.end<=start)after=Math.max(after,interval.end);
  else if(interval.start>=end)before=Math.min(before,interval.start);
  else overlapping.push(interval);
 }
 return {after,before,overlapping};
}

export function routeDropTimeOffset(slot,preview,lane,viewport){
 if(slot.right<=preview.left||slot.left>=preview.right||slot.bottom<=preview.top||slot.top>=preview.bottom)return {dx:0,dy:0};
 const gap=8;
 const left=preview.left-gap-slot.width;
 const right=preview.right+gap;
 const roomLeft=left>=lane.left+gap;
 const roomRight=right+slot.width<=lane.right-gap;
 if(roomLeft||roomRight){
  const x=roomLeft&&(!roomRight||slot.left-left<=right-slot.left)?left:right;
  return {dx:x-slot.left,dy:0};
 }
 const above=preview.top-gap-slot.height;
 const below=preview.bottom+gap;
 const y=above>=viewport.top&&(below+slot.height>viewport.bottom||slot.top-above<=below-slot.top)?above:below;
 return {dx:0,dy:y-slot.top};
}

export function routeDropHandle(id, title){
 return `<button type="button" class="ui-button ui-button--quiet ui-button--icon route-button route-drop-handle"
  data-item="${esc(id)}" data-id="${esc(id)}" data-route-action="pick-drop" aria-label="${esc('Перенести «'+title+'»')}">${routeIcon('grip-vertical')}</button>`;
}

export function routeDropGhost({title,appearance}){
 return `<span class="route-drop-ghost">${iconBadge(appearance)}<span>${esc(title)}</span></span>`;
}

export function routeDropMarker({layout, label, title, appearance, status, value}){
 const preview=layout==='card'&&status==='fits';
 const markerLayout=preview?'card':layout==='day'?'day':'line';
 const time=`<span class="route-drop-time">${status==='blocked'?routeIcon('lock'):''}<strong>${esc(value)}</strong></span>`;
 return `<span class="route-drop-marker" data-layout="${markerLayout}" data-status="${esc(status)}">
  <span class="route-drop-summary">
   ${preview?iconBadge(appearance)+`<strong class="route-drop-title">${esc(title)}</strong>`:''}
   <span class="route-drop-time-slot">${time}</span>
   ${markerLayout==='line'?'<span class="route-drop-line" aria-hidden="true"></span>':''}
  </span>
  ${label?`<span class="route-caption">${esc(label)}</span>`:''}
 </span>`;
}
