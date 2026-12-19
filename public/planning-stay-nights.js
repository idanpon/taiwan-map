import {validDate} from './planning-model.js';
import {invalid} from './planning-domain-common.js';

const dayMs=86400000;
export const nextDay=(day,offset=1)=>new Date(Date.parse(day)+offset*dayMs).toISOString().slice(0,10);
export function nights(start,end){
  if(!start||!end||start>=end)return [];
  const length=(Date.parse(end)-Date.parse(start))/dayMs;
  if(!Number.isInteger(length)||length>3660)return [];
  return Array.from({length},(_,index)=>nextDay(start,index));
}
export const plannedNights=p=>p?.stay_nights_json?JSON.parse(p.stay_nights_json):nights(p?.date_start,p?.date_end);
export function bookedNights(service){
  const cancelled=new Set(JSON.parse(service.cancelled_nights_json||'[]'));
  return nights(service.date_start,service.date_end).filter(day=>!cancelled.has(day));
}
export function nightRanges(days){
  const result=[];
  for(const day of [...new Set(days)].sort()){
    const last=result.at(-1);
    if(last?.end===day)last.end=nextDay(day);
    else result.push({start:day,end:nextDay(day)});
  }
  return result;
}
export function stayDateFields(days){
  const sorted=[...new Set(days)].sort();
  if(!sorted.length)return null;
  return {precision:'day',date_start:sorted[0],date_end:nextDay(sorted.at(-1)),starts_at:null,ends_at:null,
    intended_duration_minutes:null,part_of_day:null,stay_nights:sorted};
}
export function setStayDates(p,fields){
  if(!Object.hasOwn(fields,'stay_nights'))return;
  const days=fields.stay_nights;
  if(!Array.isArray(days)||!days.length||days.length>3660||days.some(day=>!validDate(day)))
    invalid('INVALID_STAY_NIGHTS','Проверьте выбранные ночи проживания.');
  const sorted=[...new Set(days)].sort();
  if(sorted[0]!==p.date_start||nextDay(sorted.at(-1))!==p.date_end||!nights(p.date_start,p.date_end).length)
    invalid('INVALID_STAY_NIGHTS','Границы проживания должны совпадать с выбранными ночами.');
  p.stay_nights_json=sorted.length===nights(p.date_start,p.date_end).length?null:JSON.stringify(sorted);
}
export function dayPhase(days,day){
  const previous=days.has(nextDay(day,-1)),following=days.has(day);
  if(previous&&following)return 'Проживание';
  if(following)return 'Заселение';
  return previous?'Выезд':null;
}
export function stayDays(p){
  const dates=new Set(plannedNights(p));
  const visible=[...new Set([...dates,...[...dates].map(day=>nextDay(day))])].sort();
  return visible.map(date=>({date,stayPhase:dayPhase(dates,date)}));
}
const dayFormat=new Intl.DateTimeFormat('ru',{day:'numeric',month:'long',timeZone:'UTC'});
export const stayDayLabel=day=>dayFormat.format(new Date(day));
export function nightLabel({start,end}){
  const first=start.slice(0,7)===end.slice(0,7)?Number(start.slice(-2)):stayDayLabel(start);
  return first+'–'+stayDayLabel(end);
}
