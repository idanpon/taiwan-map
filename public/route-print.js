import {escapeHtml as esc} from './client-runtime.js';
import {activePlacement} from './planning-readiness.js';
import {stayDays} from './planning-stay-nights.js';
import {groupRouteEntries,byId,activeRows} from './route-planning-model.js';
import {compactWhen} from './route-time.js';
import {routeLocations} from './route-transport.js';
import {dateLabel} from './planning-model.js';
import {itineraryPdf} from './route-pdf.js';

// Only this projection can reach the share sheet or print view.
export function itinerary(model){
 const s=model.workingSources||model.sources;
 const entries=activeRows(s,'placements').flatMap(p=>{
  const item=byId(s,'items',p.item_id);
  if(!activePlacement(s,p)||!['stay','transport','visit'].includes(item.kind))return [];
  const row={row:p,type:'placement',item,where:routeLocations(s,p,item)};
  if(item.kind==='stay'&&p.date_start)return stayDays(p).map(day=>({...row,...day,phase:day.stayPhase==='Выезд'?-2:-1}));
  return [{...row,date:p.date_start||p.date_end||'9999',startsAt:p.starts_at,phase:p.starts_at?1:0}];
 });
 const days=groupRouteEntries(entries).map(([day,rows])=>({
  date:day==='9999'?'Без даты':dateLabel(day),
  rows:rows.map(({row,item,where,stayPhase})=>({
   title:item.kind==='transport'?'Переезд · '+item.title:item.title,
   when:stayPhase||compactWhen(row,{transport:item.kind==='transport'}),
   where
  }))
 }));
 const notice=model.working?.gaps?.length?'Есть участки без рабочего варианта. Они не включены в маршрут.':'';
 return {title:'Рабочий маршрут',notice,days};
}

export function printItinerary(model){
 const {title,notice,days}=itinerary(model);
 return '<h1>'+title+'</h1>'+(notice?'<p>'+notice+'</p>':'')+
  (days.length?days.map(day=>`<section><h2>${esc(day.date)}</h2>${day.rows.map(({title,when,where})=>
   `<article><strong>${esc(title)}</strong><span>${esc(when)}</span>${where?`<div>${esc(where)}</div>`:''}</article>`
  ).join('')}</section>`).join(''):'<p>В рабочем маршруте пока нет пунктов.</p>');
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

function download(file){
 const link=document.createElement('a');
 const url=URL.createObjectURL(file);
 link.href=url;
 link.download=file.name;
 document.body.append(link);
 try{link.click();}
 finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
}

export async function exportRoute(model,toast){
 const route=itinerary(model);
 if(!route.days.length)return toast(route.notice||'В рабочем маршруте пока нет пунктов.');
 let file;
 try{
  // iOS requires the share call to stay within the activation of the menu item.
  file=itineraryPdf(route);
 }catch{
  return toast('Не удалось создать PDF. Можно сохранить маршрут через печать.','warning',{label:'Печать',run:()=>printRoute(model)});
 }
 const payload={files:[file]};
 try{
  if(navigator.share&&navigator.canShare?.(payload))return await navigator.share(payload);
 }catch(error){
  if(error.name==='AbortError')return;
  return toast('Не удалось поделиться файлом.','warning',{label:'Скачать PDF',run:()=>download(file)});
 }
 download(file);
}
