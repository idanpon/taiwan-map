import {emptyTags} from './place-tags.js';

// Compare only the fields this person edited. Keep the saved version as the
// baseline so identical edits (including a retry after a lost reply) converge.
export function reviewPlaceState(previous,current,{statusId,note,patch},statuses){
 const conflicts=[];
 function review(label,before,now,draft,format=value=>value){
  if(before===draft)return now;
  if(now!==before&&now!==draft)conflicts.push([label,format(now)||'Пусто']);
  return draft;
 }
 const statusName=id=>statuses.find(s=>s.id===id)?.label||'Без статуса';
 const status=review('Статус',previous.status_id||null,current.status_id||null,statusId,statusName);
 const text=review('Заметка',previous.note||'',current.note||'',note);
 const before=previous.tags||emptyTags(),now=current.tags||emptyTags();
 const date=value=>value?.split('-').reverse().join('.');
 // Binary switches cannot have three distinct values.
 for(const [key,label] of [['startDate','Дата начала'],['endDate','Дата окончания'],['scheduleText','Расписание']]){
  if(key in (patch.limitedDates||{}))review(label,before.limitedDates[key],now.limitedDates[key],patch.limitedDates[key],key==='scheduleText'?undefined:date);
 }
 if('url' in (patch.reservation||{}))review('Ссылка на бронирование',before.reservation.url,now.reservation.url,patch.reservation.url);
 return {statusId:status,note:text,conflicts};
}
