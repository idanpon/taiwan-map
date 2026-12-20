import {escapeHtml as esc} from './client-runtime.js';
import {deadlineLabels} from './planning-deadline-view.js';
import {labelFor} from './planning-presentation.js';
import {zoneName} from './trip-timezones.js';
import {compactWhen,deadlineWhen} from './route-time.js';

function ruleText(s,row){
 const p=s.placements.find(p=>p.id===row.anchor_placement_id);
 const anchor=row.anchor==='start'?'начала':'окончания';
 const amount=row.offset_minutes??row.offset_days,unit=row.offset_minutes==null?'дн.':'мин';
 const offset=amount===0?(row.anchor==='start'?'В начале':'В конце'):
  (amount<0?'За ':'Через ')+Math.abs(amount)+' '+unit+(amount<0?' до ':' после ')+anchor;
 const anchorZone=row.anchor==='start'?p?.start_timezone:p?.end_timezone||p?.start_timezone;
 const ruleZone=row.offset_days!=null&&row.rule_timezone!==anchorZone?'Пояс расчёта · '+zoneName(row.rule_timezone):'';
 return [offset,labelFor(s,'placement',row.anchor_placement_id),compactWhen(p),ruleZone,!row.enabled?'Правило выключено':''].filter(Boolean).join(' · ');
}

export function deadlineChange(change,s){
 const {before,after,entity}=change,rule=entity==='deadline_rules',row=after||before;
 const owner=row.task_id?labelFor(s,'item',row.task_id):labelFor(s,'service',row.service_id);
 const title=rule?'Привязка срока':deadlineLabels[row.kind];
 const describe=d=>rule?ruleText(s,d):deadlineWhen(d);
 const removed=!after||after.archived_at!=null;
 const lines=[];
 const line=(name,value)=>lines.push(`<dt>${esc(name)}</dt><dd>${esc(value)}</dd>`);
 if(before)line('Сейчас',describe(before));
 line('После изменения',removed?(rule?'Привязка будет убрана':'Срок будет убран'):describe(after));
 if(!rule&&!removed){
  if(after.mode==='relative')line('Расчёт','По самой ранней из действующих привязок');
  else if(before?.mode==='relative')line('Расчёт','Вручную');
  for(const [key,name] of [['note','Примечание'],['source_url','Ссылка на источник'],['origin','Источник срока']]){
   const display=value=>key==='origin'?(value==='provider'?'Поставщик':'Вручную'):value||'—';
   if((before||after[key])&&before?.[key]!==after[key]&&(key!=='origin'||before))line(name,(before?display(before[key])+' → ':'')+display(after[key]));
  }
 }
 return `<section class="route-change"><h3>${esc(title)} <small>${esc(owner)}</small></h3><dl>${lines.join('')}</dl></section>`;
}
