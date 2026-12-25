import {escapeHtml as esc} from './client-runtime.js';
import {activePlacement} from './planning-readiness.js';
import {stayDays} from './planning-stay-nights.js';
import {groupRouteEntries,byId,activeRows} from './route-planning-model.js';
import {compactWhen} from './route-time.js';
import {routeLocations} from './route-transport.js';
import {dateLabel} from './planning-model.js';

// Print from the working plan, never clone the screen or copy a card's private fields.
export function printItinerary(model){
 const s=model.workingSources||model.sources;
 const entries=activeRows(s,'placements').flatMap(p=>{
  const item=byId(s,'items',p.item_id);
  if(!activePlacement(s,p)||!['stay','transport','visit'].includes(item.kind))return [];
  const row={row:p,type:'placement',item,where:routeLocations(s,p,item)};
  if(item.kind==='stay'&&p.date_start)return stayDays(p).map(day=>({...row,...day,phase:day.stayPhase==='Выезд'?-2:-1}));
  return [{...row,date:p.date_start||p.date_end||'9999',startsAt:p.starts_at,phase:p.starts_at?1:0}];
 });
 const groups=groupRouteEntries(entries);
 return '<h1>Рабочий маршрут</h1>'+
  (model.working?.gaps?.length?'<p>Есть участки без рабочего варианта. Они не включены в маршрут.</p>':'')+
  (groups.length?groups.map(([day,rows])=>`<section><h2>${day==='9999'?'Без даты':esc(dateLabel(day))}</h2>${rows.map(({row,item,where,stayPhase})=>{
   const when=stayPhase||compactWhen(row,{transport:item.kind==='transport'});
   const title=item.kind==='transport'?'Переезд · '+item.title:item.title;
   return `<article><strong>${esc(title)}</strong><span>${esc(when)}</span>${where?`<div>${esc(where)}</div>`:''}</article>`;
  }).join('')}</section>`).join(''):'<p>В рабочем маршруте пока нет пунктов.</p>');
}

export function printRoute(model){
 document.getElementById('route-print')?.remove();
 const paper=document.createElement('main');
 paper.id='route-print';
 paper.innerHTML=printItinerary(model);
 document.body.append(paper);
 const cleanup=()=>paper.remove();
 window.addEventListener('afterprint',cleanup,{once:true});
 try{window.print();}catch(error){cleanup();window.removeEventListener('afterprint',cleanup);throw error;}
}
