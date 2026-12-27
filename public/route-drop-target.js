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
   ${time}
   ${markerLayout==='line'?'<span class="route-drop-line" aria-hidden="true"></span>':''}
  </span>
  ${label?`<span class="route-caption">${esc(label)}</span>`:''}
 </span>`;
}
