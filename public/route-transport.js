import {transportModes} from './planning-travel.js';
import {parseJson} from './planning-presentation.js';

export function transportInfo(item){
 const t=parseJson(item.transport||item.transport_json)||{};
 const mode=Object.hasOwn(transportModes,t.mode)?t.mode:'other';
 const stops=Array.isArray(t.stops)?t.stops.filter(s=>typeof s==='string'&&s.trim()):[];
 return {mode,label:transportModes[mode],number:t.service_number,departure:t.departure_details,arrival:t.arrival_details,stops};
}

const order={departure:0,arrival:1};
export const byEndpoint=(a,b)=>(order[a.role]??2)-(order[b.role]??2);
export const endpointName=role=>role==='departure'?'Отправление':role==='arrival'?'Прибытие':'';
export const placeText=(s,l)=>l.label_snapshot||s.places?.find(p=>p.id===l.place_id)?.name||l.place_name;

export function transportCaption(s,item,places){
 const {number}=transportInfo(item);
 const chosen=places.filter(l=>l.selection==='chosen');
 const point=role=>chosen.filter(l=>l.role===role).map(l=>placeText(s,l)).filter(Boolean).join(' / ');
 const from=point('departure'),to=point('arrival');
 const route=from&&to?from+' → '+to:from?'Отправление · '+from:to?'Прибытие · '+to:'';
 const others=chosen.filter(l=>!endpointName(l.role)).map(l=>placeText(s,l));
 return [number,route,...others].filter(part=>part&&!item.title.includes(part)).join(' · ');
}

export function routeLocations(s,p,item){
 const places=s.placement_places.filter(l=>l.archived_at==null&&l.placement_id===p.id&&l.selection==='chosen');
 if(item.kind==='transport')return transportCaption(s,item,places);
 return [...new Set(places.map(l=>placeText(s,l)).filter(name=>name&&name!==item.title))].join(' · ');
}
