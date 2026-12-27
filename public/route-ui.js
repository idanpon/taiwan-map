import {readinessLabels} from './planning-presentation.js';
import {transportInfo} from './route-transport.js';
import {escapeHtml as esc} from './client-runtime.js';
import {pilotIcon} from './planning-pilot-view.js';
import {categoryDefinitions,categoryIcon} from './categories.js';

// Lucide outline paths, shared by the application and the live component gallery.
// License: vendor/lucide-LICENSE.txt. Names describe a role, never a particular task.
const paths={
 sliders:'<path d="M21 4H9M5 4H3M21 12h-2M15 12H3M21 20h-6M11 20H3M9 2v4M19 10v4M15 18v4"/>',
 skipped:'<circle cx="12" cy="12" r="9"/><path d="m6 18 12-12"/>',
 circle:'<circle cx="12" cy="12" r="9"/>',
 complete:'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
 lock:'<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V6a4 4 0 0 1 8 0v4"/>',
 link:'<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
 alert:'<path d="m10.3 3.8-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3.2l-8-14a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>',
 file:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
 download:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M12 3v12m-5-5 5 5 5-5"/>',
 upload:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M12 16V3m-5 5 5-5 5 5"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',
 close:'<path d="m6 6 12 12M6 18 18 6"/>',
 left:'<path d="m15 18-6-6 6-6"/>',
 right:'<path d="m9 18 6-6-6-6"/>',
 back:'<path d="M19 12H5m7-7-7 7 7 7"/>',
 chevron:'<path d="m6 9 6 6 6-6"/>',
 ellipsis:'<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
 swap:'<path d="M8 3 4 7l4 4M4 7h16m-4 6 4 4-4 4m4-4H4"/>',
 external:'<path d="M15 3h6v6M10 14 21 3M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/>',
 history:'<path d="M3 12a9 9 0 1 0 2.6-6.4L3 8M3 3v5h5M12 7v5l3 2"/>',
 user:'<circle cx="12" cy="8" r="4"/><path d="M20 21v-2a7 7 0 0 0-14 0v2"/>',
 search:'<circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/>',
 filter:'<path d="M4 7h16M7 12h10M10 17h4"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/>',
 archive:'<rect x="3" y="3" width="18" height="4" rx="1"/><path d="M5 7v14h14V7M10 11h4"/>',
 paperclip:'<path d="m21.4 11.6-9.2 9.2a6 6 0 0 1-8.5-8.5l10-10a4 4 0 0 1 5.7 5.7l-10 10a2 2 0 0 1-2.8-2.8l9.2-9.2"/>',
 'grip-vertical':'<circle cx="9" cy="5" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="19" r="1"/>'
};
export function routeIcon(name){
 if(['ticket','clipboard-check','bed-double','landmark'].includes(name))return categoryIcon(name);
 return paths[name]?`<svg class="route-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${paths[name]}</svg>`:pilotIcon(name);
}
export const routeRangeText=value=>esc(value).replace(/\b\d{2}:\d{2}–\d{2}:\d{2}\b/g,'<span class="route-clock-pair">$&</span>');
export function routeIssueList(heading,entries,{blocking=false,description=''}={}){
 if(!entries.length)return '';
 const rows=entries.map(({title,when,note})=>{
  const time=when?`<span class="route-issue-list-time">${routeRangeText(when)}</span>`:'';
  return `<li>${time}<span>${esc(title)}</span>${note?`<span class="route-issue-list-note">${esc(note)}</span>`:''}</li>`;
 }).join('');
 return `<div class="route-issue route-issue--list"${blocking?' data-blocking="true"':''}>
  <strong class="route-issue-title">${routeIcon('info')}<span>${esc(heading)}</span></strong>
  <ul class="route-issue-list">${rows}</ul>
  ${description?`<p class="route-issue-list-description">${esc(description)}</p>`:''}
 </div>`;
}
export function pill(label,tone='neutral',symbol=''){
 return `<span class="ui-pill" data-tone="${esc(tone)}">${symbol?routeIcon(symbol):''}<span>${esc(label)}</span></span>`;
}
export function pills(values){return `<span class="route-pills">${values.filter(Boolean).join('')}</span>`;}
export function sharedOptionLabel(){
 return `<span class="route-time route-shared-option">${routeIcon('link')}<span>Во всех вариантах</span></span>`;
}
export function readinessAppearance(status){
 const tone=['ready','satisfied'].includes(status)?'success':['not_required','waived','retired','dormant'].includes(status)?'neutral':status==='mismatch'?'danger':'warning';
 return {label:readinessLabels[status]||'Нужно уточнить',tone,icon:tone==='success'?'complete':tone==='neutral'?'check':status==='needs_preparation'||status==='missing'?'clipboard-check':'alert'};
}
export function readinessPill(status){const a=readinessAppearance(status);return pill(a.label,a.tone,a.icon);}
export function itemAppearance(s,item,placement=null){
 const kind=item?.kind||'task';
 if(kind==='stay')return {icon:routeIcon('bed-double'),tone:'lodging',label:'Проживание'};
 if(kind==='transport'){
  return {icon:routeIcon(transportInfo(item).mode),tone:'accent',label:'Переезд'};
 }
 if(kind==='decision')return {icon:routeIcon('decision'),tone:'decision',label:'Решение'};
 if(kind==='task')return {icon:routeIcon('clipboard-check'),tone:'neutral',label:'Подготовка'};
 const ids=new Set((s.placements||[]).filter(p=>p.item_id===item?.id&&p.archived_at==null&&(!placement||p.id===placement.id)).map(p=>p.id));
 const links=(s.placement_places||[]).filter(p=>ids.has(p.placement_id)&&p.archived_at==null&&p.selection==='chosen');
 const categories=[...new Set(links.map(l=>s.places?.find(p=>p.id===l.place_id)?.category_id).filter(Boolean))];
 const category=categories.length===1?categoryDefinitions.find(c=>c.id===categories[0]):null;
 return category?{icon:categoryIcon(category.icon),tone:'category',color:category.color,label:'Посещение'}:{icon:routeIcon('visit'),tone:'accent',label:'Пункт маршрута'};
}
export function placeAppearance(place){
 const category=categoryDefinitions.find(c=>c.id===place?.category_id);
 return category?{icon:categoryIcon(category.icon),tone:'category',color:category.color,label:category.label}:{icon:routeIcon('visit'),tone:'accent',label:'Место'};
}
export function iconBadge({icon,tone='neutral',color=''},className=''){
 const valid=/^#[\da-f]{6}$/i.test(color);
 return `<span class="route-type-icon ${className}" data-tone="${esc(tone)}" ${valid?`style="--ui-row-icon-color:${color}"`:''} aria-hidden="true">${icon}</span>`;
}
export function entityHeading(title,appearance,{id='',level=2}={}){
 return `${iconBadge(appearance)}<div class="route-heading-copy"><span class="route-kicker">${esc(appearance.label||'')}</span><h${level}${id?` id="${esc(id)}" tabindex="-1"`:''}>${esc(title)}</h${level}></div>`;
}
export const statePill=(state,kind='task')=>{
 const labels=kind==='decision'?{open:'Решение открыто',in_progress:'Выбираем',done:'Решение принято',cancelled:'Отменено'}:{open:'Открыта',in_progress:'В работе',done:'Выполнена',cancelled:'Отменена'};
 return pill(labels[state]||state,state==='done'?'success':state==='in_progress'?'accent':kind==='decision'?'decision':'neutral',state==='done'?'complete':state==='cancelled'?'close':'circle');
};
export const disclosure=(label,html,{count=null,open=false}={})=>`<details class="route-disclosure" ${open?'open':''}><summary><span>${esc(label)}</span>${count==null?'':pill(String(count))}${routeIcon('chevron')}</summary><div class="route-disclosure-body">${html}</div></details>`;
const actionIcons={
 'complete-preparation':'check','complete-purchase':'check','edit-item':'pencil','preparation-link':'sliders',
 'edit-slot':'clock','approve':'check','tentative':'undo','route-state':'check','exclude-placement':'archive','include-placement':'undo',
 'new-route-choice':'decision','copy-route-placement':'plus','remove-route-placement':'archive',
 'time-constraint':'pin','time-link':'link','registry':'ticket','excluded':'archive','reset-view':'undo','preparation':'clipboard-check',
 'new':'plus','new-need':'plus','new-document':'plus','new-booking':'plus','new-service':'plus','new-deadline':'plus',
 'edit-need':'pencil','prepare-need':'clipboard-check','bind-service':'ticket','need-links':'link','need-scope':'decision','need-lifecycle':'sliders',
 'task-state':'sliders','task-links':'link','task-scope':'decision','edit-booking':'pencil','edit-service':'pencil','service-state':'sliders',
 'service-links':'link','split-service':'decision','replace-service':'history','download':'download','replace-document':'upload',
 'attach-existing-document':'link','document-history':'history','document-events':'history','detach-document':'close','unlink-domain':'close',
 'legacy-decision':'decision','reopen':'undo','working':'check','accept':'check',
 'link-place':'plus','service-place':'plus','unlink-place':'close','transition':'sliders','reset-transition':'undo',
 'edit-deadline':'pencil','remove-deadline':'close','refresh-preview':'history','refresh-completion':'history','back':'back'
};
export function actionButton(action,id,label,style='quiet',symbol=null,disabledBy=''){
 const name=symbol??actionIcons[action],text=String(label).replace(/^[＋+]\s*/, '');
 return `<button type="button" class="ui-button ui-button--${style} route-button" data-route-action="${esc(action)}" data-id="${esc(id||'')}"${disabledBy?` disabled aria-describedby="${esc(disabledBy)}"`:''}>${name?routeIcon(name):''}<span>${text}</span></button>`;
}

export const visitResults={
 open:{label:'Запланировано',icon:'undo'},
 cancelled:{label:'Пропущено',icon:'skipped'},
 done:{label:'Состоялось',icon:'complete'}
};

export function visitResultActions(placementId,state,{iconOnly=false}={}){
 const current=Object.hasOwn(visitResults,state)?state:'open';
 return Object.entries(visitResults).filter(([result])=>result!==current).map(([result,{label,icon}])=>{
  const id=placementId+':'+result;
  return iconOnly?`<button type="button" class="ui-button ui-button--quiet ui-button--icon route-button" data-route-action="visit-result" data-visit-result="${result}" data-id="${esc(id)}" aria-label="${label}" title="${label}">${routeIcon(icon)}</button>`:
   actionButton('visit-result',id,label,'soft',icon);
 }).join('');
}
