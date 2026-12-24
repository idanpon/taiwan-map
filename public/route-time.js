import {civil,zoneName} from './trip-timezones.js';
import {when} from './planning-presentation.js';
const dayLabel=(day,year=false)=>new Intl.DateTimeFormat('ru',{day:'numeric',month:'short',...(year?{year:'numeric'}:{}),timeZone:'UTC'}).format(new Date(day+'T12:00:00Z'));
export function shortZone(zone,at){
 try { const name=zoneName(zone);
  const offset=new Intl.DateTimeFormat('en',{timeZone:zone,timeZoneName:'shortOffset'}).formatToParts(new Date(at||Date.now())).find(p=>p.type==='timeZoneName').value.replace('GMT','UTC');
  return name+' · '+offset;
 }catch{return zone||'Asia/Taipei';}
}
export const constraintLabels={fixed_start:'Закреплено начало',fixed_interval:'Закреплён интервал',window:'Допустимое время',date_range:'Допустимые даты',min_duration:'Минимальная длительность',max_duration:'Максимальная длительность'};
export function constraintText(v){
 if(v.minutes!=null)return v.minutes+' мин';
 if(v.date_start)return compactWhen(v,{year:true})+' · '+zoneName(v.timezone);
 return compactWhen({starts_at:v.at||v.start,ends_at:v.end,start_timezone:v.timezone||v.start_timezone,end_timezone:v.end_timezone},{year:true});
}
export function deadlineWhen(row,projection=row,{showDate=true}={}){
 const zone=row?.timezone;
 if(!showDate&&projection?.at&&zone)return civil(projection.at,zone).time+' · '+shortZone(zone,projection.at);
 if(!showDate&&projection?.local_date)return 'Без времени';
 if(projection?.at)return compactWhen({starts_at:projection.at,start_timezone:zone},{year:true});
 if(projection?.local_date)return [dayLabel(projection.local_date,true),zone&&shortZone(zone,projection.local_date+'T12:00:00Z')].filter(Boolean).join(' · ');
 return projection?.reason==='NO_ACTIVE_RULES'?'Нет привязки в рабочем варианте':'Дата пока не определена';
}
export function compactWhen(row,{year=false,transport=false}={}){
 if(!row)return 'Без даты';
 const prefix=row.precision==='approximate'?'Около ':'';
 try{
  if(transport&&Boolean(row.starts_at)!==Boolean(row.ends_at)){
   const endpoint=(at,date,zone)=>{
    if(!at)return (date?dayLabel(date,year)+' · ':'')+'время уточняется';
    const local=civil(Date.parse(at),zone);
    return dayLabel(local.day,year)+' · '+prefix.toLowerCase()+local.time+' · '+shortZone(zone,at);
   };
   const zone=row.start_timezone||'Asia/Taipei';
   return endpoint(row.starts_at,row.date_start,zone)+' → '+endpoint(row.ends_at,row.date_end,row.end_timezone||zone);
  }
  if(row.starts_at){
   const z=row.start_timezone||row.event_timezone||'Asia/Taipei',endZone=row.end_timezone||z,a=civil(Date.parse(row.starts_at),z),b=row.ends_at?civil(Date.parse(row.ends_at),endZone):null;
   if(!b||a.day===b.day&&z===endZone)return prefix+dayLabel(a.day,year)+' · '+a.time+(b?'–'+b.time:'')+' · '+shortZone(z,row.starts_at);
   return prefix+dayLabel(a.day,year)+' · '+a.time+' · '+shortZone(z,row.starts_at)+' → '+dayLabel(b.day,year)+' · '+b.time+' · '+shortZone(endZone,row.ends_at);
  }
  if(transport&&!row.date_start&&row.date_end)return 'Прибытие · '+dayLabel(row.date_end,year);
  if(row.date_start)return prefix+dayLabel(row.date_start,year)+(row.date_end&&row.date_end!==row.date_start?' — '+dayLabel(row.date_end,year):'')+(row.part_of_day?' · '+({morning:'Утро',afternoon:'День',evening:'Вечер',night:'Ночь'})[row.part_of_day]:'');
 }catch{/* Preserve the full formatter for incomplete data. */}
 return when(row);
}
