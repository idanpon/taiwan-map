import {civil} from './trip-timezones.js';
import {when} from './planning-presentation.js';
const dayLabel=(day,year=false)=>new Intl.DateTimeFormat('ru',{day:'numeric',month:'short',...(year?{year:'numeric'}:{}),timeZone:'UTC'}).format(new Date(day+'T12:00:00Z'));
export function shortZone(zone,at){
 try { const name={'Asia/Taipei':'Тайбэй','Europe/Moscow':'Москва'}[zone]||zone;
  const offset=new Intl.DateTimeFormat('en',{timeZone:zone,timeZoneName:'shortOffset'}).formatToParts(new Date(at||Date.now())).find(p=>p.type==='timeZoneName').value.replace('GMT','UTC');
  return name+' · '+offset;
 }catch{return zone||'Asia/Taipei';}
}
export function compactWhen(row,{year=false}={}){
 if(!row)return 'Без даты';
 const prefix=row.precision==='approximate'?'Около ':'';
 try{
  if(row.starts_at){
   const z=row.start_timezone||row.event_timezone||'Asia/Taipei',endZone=row.end_timezone||z,a=civil(Date.parse(row.starts_at),z),b=row.ends_at?civil(Date.parse(row.ends_at),endZone):null;
   if(!b||a.day===b.day&&z===endZone)return prefix+dayLabel(a.day,year)+' · '+a.time+(b?'–'+b.time:'')+' · '+shortZone(z,row.starts_at);
   return prefix+dayLabel(a.day,year)+' · '+a.time+' · '+shortZone(z,row.starts_at)+' → '+dayLabel(b.day,year)+' · '+b.time+' · '+shortZone(endZone,row.ends_at);
  }
  if(row.date_start)return prefix+dayLabel(row.date_start,year)+(row.date_end&&row.date_end!==row.date_start?' — '+dayLabel(row.date_end,year):'')+(row.part_of_day?' · '+({morning:'Утро',afternoon:'День',evening:'Вечер',night:'Ночь'})[row.part_of_day]:'');
 }catch{/* Preserve the full formatter for incomplete data. */}
 return when(row);
}
