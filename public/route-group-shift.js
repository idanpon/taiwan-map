import {escapeHtml as esc} from './client-runtime.js';
import {instantInput,localInput} from './route-planning-model.js';
import {activePlacement} from './planning-readiness.js';
import {exact} from './planning-schedule.js';
import {choiceWindows} from './planning-choice-windows.js';
import {compactWhen} from './route-time.js';
import {actionButton,routeIssueList} from './route-ui.js';
import {labelFor} from './planning-presentation.js';

// A shared event may live in the main scope but be opened inside a spare tab.
export function groupRestriction(s,p,getViewedOption){
 if(!exact(p))return 'Для группового переноса укажите точное начало и окончание.';
 const spare=new Set(s.decisions.filter(d=>{
  const viewed=getViewedOption?.(d.id);
  return viewed&&viewed!==d.working_option_id&&d.resolution!=='accepted';
 }).map(d=>d.id));
 const inSpare=spare.size&&choiceWindows(s).some(w=>spare.has(w.id)&&
  Date.parse(p.starts_at)<w.end&&Date.parse(p.ends_at)>w.start);
 if(inSpare||!activePlacement(s,p))return 'Группу можно сдвинуть только в рабочем варианте. Вернитесь к этой вкладке и нажмите «Сделать рабочим».';
 return '';
}

// Only the anchor can change length, and only on a forward move.
export function groupDuration(p){
 return p.starts_at&&p.ends_at?(Date.parse(p.ends_at)-Date.parse(p.starts_at))/60000:p.intended_duration_minutes||60;
}
export function groupInput(p,v){
 const direction=v.operation,forward=direction==='forward';
 if(!v.starts_at)throw Error('Укажите дату и время начала.');
 const starts_at=instantInput(v.starts_at,p.start_timezone);
 const delta=Date.parse(starts_at)-Date.parse(p.starts_at);
 if(forward?delta<0:delta>0)throw Error(forward?
  'Для более раннего начала выберите сдвиг назад.':'Для более позднего начала выберите сдвиг вперёд.');
 const duration=forward?Number(v.duration):groupDuration(p);
 if(forward&&(!Number.isSafeInteger(duration)||duration<1))
  throw Error('Укажите длительность в целых минутах больше нуля.');
 if(forward&&duration>1000000)throw Error('Длительность не может превышать 1 000 000 минут.');
 if(!delta&&duration===groupDuration(p))throw Error(forward?'Измените начало или длительность.':'Укажите более раннее начало.');
 return {starts_at,direction,...(forward?{duration_minutes:duration}:{})};
}

// A group has at most one boundary. Merge only the diagnostics for that pair.
// The server still validates every issue and requires the original acknowledgements.
export function groupPreview(preview,s){
 const {issues}=preview,group=preview.groups?.[0],edge=group?.boundary;
 const unchanged={html:'',issues};
 if(!edge)return unchanged;
 const stop=s.placements.find(p=>p.id===edge.placement_id);
 const anchor=s.placements.find(p=>p.id===group.placement_id);
 if(!stop||!anchor)return unchanged;
 const boundary=group.issues.find(i=>['GROUP_FIXED_BOUNDARY','GROUP_SCOPE_BOUNDARY'].includes(i.code));
 const name=labelFor(s,'placement',stop.id);
 if(!boundary){
  if(!edge.fits)return unchanged;
  return {issues,html:`<p class="route-caption">Без изменений · ${esc(name)} · ${esc(compactWhen(stop))}</p>`};
 }
 const pair=new Set(boundary.refs.map(r=>r.id));
 const remaining=issues.filter(i=>{
  if(i.acknowledgement_required||preview.allowed_acknowledgements.includes(i.key))return true;
  if(i.key===boundary.key)return false;
  return !(['SCHEDULE_OVERLAP','TRANSITION_BUFFER_SHORT'].includes(i.code)&&i.refs.length===2&&
   i.refs.every(r=>r.type==='placement'&&pair.has(r.id)));
 });
 const needed=Math.ceil(boundary.values.shortfall_minutes);
 const gap=edge.transition?.required_minutes;
 const reason=boundary.code==='GROUP_SCOPE_BOUNDARY'?'Групповой перенос останавливается на границе варианта.':
  edge.constraints?.some(c=>c.type==='service')?'Время ограничено билетом или бронью.':'Пункт останется на месте.';
 const message=routeIssueList('Не хватает '+needed+' мин',[{title:name,when:compactWhen(stop),note:reason}],
  {blocking:true,description:gap>0?'Запас на переход — '+gap+' мин.':''});
 let suggestion='';
 if(group.nearest_start){
  const at=localInput(group.nearest_start,anchor.start_timezone);
  const sameDay=at.slice(0,10)===localInput(anchor.starts_at,anchor.start_timezone).slice(0,10);
  const time=sameDay?'в '+at.slice(11):compactWhen({starts_at:group.nearest_start,start_timezone:anchor.start_timezone});
  suggestion=actionButton('group-suggestion',anchor.id,esc('Проверить начало '+time),'soft','clock');
 }
 return {issues:remaining,html:'<section class="route-section">'+message+suggestion+'</section>'};
}
