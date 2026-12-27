import {derivePlanning} from '../../public/planning-projection.js';
import {routeHtml} from '../../public/route-planning-view.js';
import {actionButton, entityHeading, routeIcon} from '../../public/route-ui.js';
import {input, values} from '../../public/route-planning-forms.js';
import {compactWhen} from '../../public/route-time.js';
import {escapeHtml as esc} from '../../public/client-runtime.js';
import {installDialogBackdrop} from '../../public/dialogs.js';
import {createNotice} from '../../public/notice.js';
import {installRouteOptionNavigation} from '../../public/planning-navigation.js';

const collections = [
  'preparation_links', 'task_completion_exceptions', 'documents', 'booking_documents',
  'task_documents', 'items', 'scopes', 'placements', 'placement_places', 'constraints',
  'bookings', 'services', 'service_places', 'needs', 'need_targets', 'need_services',
  'deadlines', 'deadline_rules', 'need_tasks', 'need_task_results', 'service_tasks',
  'task_prerequisites', 'need_exemptions', 'time_links', 'transition_overrides',
  'reschedule_requests', 'decisions', 'options', 'option_constraints', 'decision_gaps',
  'need_decision_results', 'decision_prerequisites', 'places', 'users', 'legacy_places',
  'legacy_dependencies', 'timezone_changes', 'document_assets'
];

export const day4 = '2035-01-04';
export const day5 = '2035-01-05';
export const zone = 'Asia/Taipei';
export const minute = 60_000;
export const startOf = (day, minutes=0) => Date.parse(day+'T00:00:00+08:00') + minutes*minute;
export const clock = minutes => new Date(minutes*minute).toISOString().slice(11,16);
export const toMinutes = time => {
  const parts = /^([01][0-9]|2[0-3]):([0-5][0-9])$/.exec(time);
  return parts ? Number(parts[1])*60+Number(parts[2]) : NaN;
};
export const stamp = (item, day, clockTime, duration, scope='trip') => ({
  item, day, start:toMinutes(clockTime), duration, scope
});

export function toPlacement(slot){
  const {item, day, start, duration, scope} = slot;
  const first = new Date(startOf(day,start));
  const last = new Date(startOf(day,start+duration));
  const dateEnd = new Date(last.getTime()+8*60*minute).toISOString().slice(0,10);
  return {
    id:scope+'-'+item, item_id:item, scope_id:scope, participation:'included',
    commitment:'tentative', precision:'exact', starts_at:first.toISOString(),
    ends_at:last.toISOString(), date_start:day, date_end:dateEnd,
    start_timezone:zone, end_timezone:zone, intended_duration_minutes:duration
  };
}

export const timeLabel = slot => compactWhen(toPlacement(slot));
export const rangeLabel = ({start,end}) => clock(start)+'–'+clock(end);

export function snapshot({events, slots, choices=[], prepare=()=>{}}){
  const sources = Object.fromEntries(collections.map(key => [key,[]]));
  sources.scopes.push({id:'trip',parent_scope_id:null});
  for (const [id, event] of Object.entries(events)) {
    const kind = event.kind || 'visit';
    sources.items.push({id,title:event.title,kind,state:'open',note:event.note,
      ...(kind==='transport'?{transport_json:JSON.stringify({mode:'train'})}:{})});
    if (kind==='visit')sources.places.push({
      id, name:event.place, category_id:event.category, lat:25.04, lon:121.53
    });
  }
  for (const choice of choices) {
    sources.items.push({id:choice.id,kind:'decision',title:'Варианты маршрута',state:'open'});
    sources.decisions.push({id:choice.id,scope_id:'trip',working_option_id:choice.working,resolution:'open'});
    choice.options.forEach((id,sort_order) => {
      sources.options.push({id,item_id:choice.id,sort_order});
      sources.scopes.push({id,parent_scope_id:'trip',option_id:id});
    });
  }
  for (const slot of slots) {
    const p=toPlacement(slot);
    sources.placements.push(p);
    if (sources.places.some(place=>place.id===slot.item)) sources.placement_places.push({
      id:p.id+'-place',placement_id:p.id,place_id:slot.item,role:'visit',selection:'chosen'
    });
  }
  prepare(sources);
  const evaluated_at=startOf(day4)-minute;
  return {sources,derived:derivePlanning(sources,evaluated_at),evaluated_at,
    trip:{timezone:zone,start_date:day4,end_date:day5}};
}

export function agenda(model, focusDay, viewed={}){
  const template=document.createElement('template');
  template.innerHTML=routeHtml(model,{focusDay,today:day4,choices:viewed,allowed:true});
  return template.content.querySelector('.route-agenda');
}

export function sheetContent(title, body, {id, symbol='clock', kicker='План поездки', close=false}){
  const heading=entityHeading(title,{icon:routeIcon(symbol),tone:'accent',label:kicker},{id:id+'-title'});
  return `<header class="ui-overlay-heading">
    <div class="route-dialog-identity">${heading}</div>
    ${close?`<button type="button" class="ui-button ui-button--quiet ui-button--icon ui-overlay-close route-button" data-route-action="dismiss" aria-label="Закрыть">${routeIcon('close')}</button>`:''}
  </header><div class="ui-overlay-body">${body}</div>`;
}

export function dialogFor(host, id){
  const element=document.createElement('dialog');
  element.className='ui-panel ui-overlay ui-sheet route-sheet route-review-dialog';
  element.setAttribute('aria-labelledby',id+'-title');
  host.append(element);
  installDialogBackdrop(element);
  const visibility=new IntersectionObserver(([entry])=>{
    const {top,height}=entry.intersectionRect;
    if(height<200)return;
    host.style.setProperty('--route-review-visible-top',Math.max(0,top)+'px');
    host.style.setProperty('--route-review-visible-height',height+'px');
  },{threshold:Array.from({length:41},(_,i)=>i/40)});
  visibility.observe(host);
  return {
    element,
    show(title,body,options={}){
      element.innerHTML=sheetContent(title,body,{id,close:true,...options});
      if(!element.open)element.showModal();
      element.querySelector('h2').focus();
    },
    close:()=>element.close()
  };
}

export function noticeFor(host){
  const element=document.createElement('div');
  element.className='ui-notice';
  element.hidden=true;
  element.setAttribute('popover','manual');
  element.innerHTML='<span class="ui-notice-message" role="status" aria-atomic="true"></span>'+
    '<button type="button" class="ui-notice-action ui-button ui-button--quiet ui-button--compact" hidden></button>';
  host.append(element);
  return createNotice(element);
}

export function setupInputs(host, onViewOption=()=>{}){
  installRouteOptionNavigation({canvas:host,enabled:()=>!document.body.classList.contains('planning-dragging'),navigateOption:onViewOption});
}

export function moveFields(slot){
  return `<div class="route-review-time-fields">
    ${input('date','Дата',slot.day,'date')}
    ${input('start','Начало',clock(slot.start),'text','inputmode="numeric" placeholder="ЧЧ:ММ" maxlength="5" required pattern="(?:[01][0-9]|2[0-3]):[0-5][0-9]"')}
  </div>`;
}

export function readMove(form, origin){
  const {date,start}=values(form);
  const minutes=toMinutes(start?.length===4&&!start.includes(':')?start.replace(/^(..)/,'$1:'):start);
  return date&&Number.isFinite(minutes)?{...origin,day:date,start:minutes}:null;
}

export const quietAction = (action, title, symbol='') => actionButton(action,'',esc(title),'quiet',symbol);

// The inline surface has no navigation or form submissions. Apply changes to
// its fixture after the native validation, for both click and Enter.
export function bindLocalForm(host, apply){
  host.addEventListener('click',event=>{
    const button=event.target.closest('button[type=submit]');
    if(!button?.form||button.disabled)return;
    event.preventDefault();
    if(button.form.reportValidity())apply(button.form);
  });
  host.addEventListener('keydown',event=>{
    if(event.key!=='Enter'||event.isComposing||!event.target.matches('input:not([type=radio])'))return;
    const submit=event.target.form?.querySelector('button[type=submit]');
    if(!submit)return;
    event.preventDefault();
    submit.click();
  });
  host.addEventListener('submit',event=>{
    event.preventDefault();
    apply(event.target);
  });
}
