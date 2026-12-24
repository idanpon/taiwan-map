import {escapeHtml as esc} from './client-runtime.js';
import {routeIcon as icon,pill,statePill,itemAppearance} from './route-ui.js';
import {preparationOptions} from './route-preparation-options.js';
import {softRow} from './soft-row.js';
import {preparationEdges,taskConditions,reachablePreparationItems} from './planning-preparation-graph.js';
import {activePlacement} from './planning-readiness.js';
import {labelFor,readinessLabels,issueText} from './planning-presentation.js';
import {placementScheduleIssues} from './route-planning-model.js';
export const preparationStates={open:'Открыта',in_progress:'В работе',done:'Выполнена',cancelled:'Отменена'};
export const preparationIcon=i=>icon(i.kind==='task'?'list':i.kind);
export function preparationTitle(s,id,option){
 const name=labelFor(s,'item',id);
 if(!s.decisions?.some(d=>d.id===id&&d.archived_at==null))return option?name+' · '+labelFor(s,'option',option):name;
 const {decisions,variants}=preparationOptions(s);
 return name+' · '+(variants[option]||decisions[id]);
}
const title=preparationTitle;
export function preparationItemRow(s,id,{meta,metaHtml,option,action=''}={}){
 const i=s.items.find(i=>i.id===id);if(!i)return '';
 const p=['visit','stay','transport'].includes(i.kind)&&s.placements.find(p=>p.item_id===id&&activePlacement(s,p));
 const appearance=itemAppearance(s,i,p);
 const status=['task','decision'].includes(i.kind)?statePill(i.state,i.kind):pill(i.state==='done'?'Состоялось':i.state==='cancelled'?'Отменено':'Запланировано',i.state==='done'?'success':'neutral',i.state==='done'?'complete':'calendar');
 return softRow({title:title(s,id,option),meta,metaHtml:metaHtml??(!meta?status:''),icon:appearance.icon,tone:appearance.color,iconTone:appearance.tone,attributes:`data-route-action="open" data-id="${p?'placement:'+p.id:'item:'+esc(id)}"`,action});
}
export function preparationRelations(model,id,allowed){
 const s=model.sources,edges=preparationEdges(s),incoming=edges.filter(e=>e.to===id),next=edges.filter(e=>e.from===id),conditions=taskConditions(s,id);
 const row=(e,direction)=>{
  const c=conditions.find(c=>c.id===e.id&&c.collection===e.collection),source=s.items.find(i=>i.id===e.from),target=s.items.find(i=>i.id===e.to),editable=allowed&&model.capabilities?.preparation_recovery&&target?.kind==='task'&&['task','decision'].includes(source?.kind);
  const action=editable?`<button type="button" class="ui-button ui-soft-row-action" data-route-action="preparation-link" data-id="${esc(e.collection+':'+e.id)}" aria-label="Настроить связь: ${esc(title(s,e.from,e.option))} → ${esc(title(s,e.to))}" title="Настроить связь">${icon('sliders')}</button>`:'';
  const item=direction==='in'?source:target;
  const state=['task','decision'].includes(item?.kind)?statePill(item.state,item.kind):pill('Запланировано','neutral','calendar');
  const relation=e.kind==='required'?pill(c?.exception?'Разовое исключение':'Обязательно',c?.exception?'warning':c?.satisfied?'neutral':'warning','lock'):pill('По порядку','neutral','link');
  return preparationItemRow(s,direction==='in'?e.from:e.to,{metaHtml:state+relation+(e.option?`<span>${esc(labelFor(s,'option',e.option))}</span>`:''),action});
 };
 const group=(heading,list)=>list.length?`<section class="preparation-section"><h3>${heading}</h3><div class="ui-list ui-soft-list">${list.map(e=>row(e,'in')).join('')}</div></section>`:'';
 const reachable=reachablePreparationItems(s,id),destinations=s.items.filter(i=>i.id!==id&&reachable.has(i.id)&&['visit','stay','transport'].includes(i.kind)&&i.archived_at==null);
 const needs=s.need_tasks.filter(l=>l.archived_at==null&&l.task_id===id).map(l=>l.need_id);
 const direct=s.need_targets.filter(t=>t.archived_at==null&&needs.includes(t.need_id)).map(t=>s.placements.find(p=>p.id===t.placement_id)).filter(Boolean).map(p=>s.items.find(i=>i.id===p.item_id));
 const purpose=[...new Map([...direct,...destinations].map(i=>[i.id,i])).values()];
 const history=(s.task_completion_exceptions||[]).filter(x=>x.task_id===id);
 return group('Обязательные задачи',incoming.filter(e=>e.kind==='required'))+group('Связанные шаги',incoming.filter(e=>e.kind==='order'))+
  (history.length?`<details class="preparation-section preparation-next"><summary>Исключения при завершении · ${history.length}</summary>${history.map(x=>`<div class="preparation-exception"><p>${esc(new Date(x.created_at).toLocaleString('ru'))} · ${esc(s.users.find(u=>u.id===x.created_by)?.display_name||'Участник')} · ${conditions.some(c=>c.exception?.id===x.id)?'Действует для этого завершения':'Сохранено в истории'}</p>${preparationItemRow(s,x.source_item_id)}${x.reason?`<p>${esc(x.reason)}</p>`:''}</div>`).join('')}</details>`:'')+
  (purpose.length?`<section class="preparation-section"><h3>Связанные пункты маршрута</h3><div class="ui-list ui-soft-list">${purpose.map(i=>preparationItemRow(s,i.id)).join('')}</div></section>`:'')+
  (next.length?`<details class="preparation-section preparation-next"><summary>Следующие шаги <span class="ui-status">${next.length}</span></summary><div class="ui-list ui-soft-list">${next.map(e=>row(e,'out')).join('')}</div></details>`:'');
}
export function relationDiagram(s,e){const source=title(s,e.from,e.option);return `<div class="preparation-flow" aria-label="${esc(source)} ведёт к ${esc(title(s,e.to))}"><div><small>Предыдущий шаг</small><strong>${esc(source)}</strong></div><span class="preparation-flow-arrow" aria-hidden="true">${icon('transport')}</span><div><small>Зависимая задача</small><strong>${esc(title(s,e.to))}</strong></div></div>`;}
export function preparationPreview(commands,s){
 const relations=commands.filter(c=>c.type==='change_preparation_link').map(c=>{
  const e=preparationEdges(s).find(e=>e.collection===c.collection&&e.id===c.id);if(!e)return '';
  return `<section class="preparation-section">${relationDiagram(s,e)}<p>${e.kind==='required'?'Обязательная задача':'Связь по порядку'} → ${c.relation==='required'?'Обязательная задача':'Связь по порядку'}</p><p class="route-caption">Меняется только связь. Оба шага сохранят свои статусы.</p></section>`;
 }).join('');
 const completedTasks=new Set();
 const choices=commands.filter(c=>c.type==='complete_preparation_task'&&c.actions.length).map(c=>{
  const edges=preparationEdges(s).filter(e=>e.to===c.id);
  completedTasks.add(c.id);
  const rows=c.actions.map(a=>{
   const e=edges.find(e=>e.id===a.id&&e.collection===a.collection);
   if(!e)return '';
   if(a.action==='complete_source')completedTasks.add(e.from);
   return preparationItemRow(s,e.from,{option:e.option,meta:({
    keep_open_once:'Разовое исключение · статус шага не изменится',
    complete_source:'Будет выполнена для всей поездки',
    soften_link:'Связь станет необязательной · статус шага не изменится'
   })[a.action]});
  }).join('');
  return `<section class="preparation-section"><h3>${esc(title(s,c.id))}</h3><p>Задача будет выполнена.</p><div class="ui-list ui-soft-list">${rows}</div>${c.reason?`<p>Пояснение: ${esc(c.reason)}</p>`:''}</section>`;
 }).join('');
 return {html:relations+choices,completedTasks};
}
export function preparationImpact(p,s){
 const tasks=p.derived.tasks.filter(t=>{const old=p.before_derived?.tasks.find(o=>o.id===t.id);return old&&old.state===t.state&&(JSON.stringify(old.blocked_by)!==JSON.stringify(t.blocked_by)||old.applicable!==t.applicable);});
 const placements=p.derived.placements.filter(t=>{const old=p.before_derived?.placements.find(o=>o.id===t.id);return old&&old.readiness!==t.readiness;});
 if(!tasks.length&&!placements.length)return '';
 const readiness=pending=>{
  const [issue]=placementScheduleIssues(p.derived.schedule,pending.id);
  return issue?readinessLabels.needs_review+' · '+issueText(issue):readinessLabels[pending.readiness];
 };
 return `<section class="preparation-section"><h3>Готовность связанных записей</h3><div class="ui-list ui-soft-list">${tasks.map(t=>preparationItemRow(s,t.id,{meta:!t.applicable?'Вне рабочего маршрута':t.blocked_by.length?'Останется обязательных условий: '+t.blocked_by.length:'Открытых обязательных условий больше нет'})).join('')}${placements.map(p=>preparationItemRow(s,p.item_id,{meta:readiness(p)})).join('')}</div><p class="route-caption">Их состояние выполнения не меняется автоматически.</p></section>`;
}
