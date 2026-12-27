import {actionButton,routeIcon as icon} from './route-ui.js';
import {escapeHtml as esc} from './client-runtime.js';
import {preparationEdges,taskConditions,requiredTaskOutcome} from './planning-preparation-graph.js';
import {relationDiagram,preparationItemRow,preparationTitle} from './route-preparation-view.js';
import {form,select,values} from './route-planning-forms.js';
export function createPreparationEditors({showForm,stage,getModel}){
 const drafts=new Map();
 return {reset(){drafts.clear();},discard(id){drafts.delete(id);},applied(commands){for(const c of commands)if(c.type==='complete_preparation_task')drafts.delete(c.id);},handle(action,id,{resume=false}={}){
  if(!['preparation-link','complete-preparation','legacy-decision'].includes(action))return false;
  const model=getModel(),s=model.sources;if(!model.capabilities?.preparation_recovery)throw Error('Сначала обновите сервер подготовки.');
  if(action==='preparation-link'){
   const [collection,edgeId]=id.split(':'),e=preparationEdges(s).find(e=>e.collection===collection&&e.id===edgeId);if(!e)throw Error('Связь изменилась. Обновите план.');
   showForm('Связь между шагами',form(relationDiagram(s,e)+`<fieldset class="route-choice-list"><legend>Роль предыдущего шага</legend>${[{value:'required',title:'Обязательная задача',text:'Предыдущий шаг должен быть выполнен, чтобы завершить зависимую задачу. Разовое исключение подтверждается отдельно.'},{value:'order',title:'Связь по порядку',text:'Предыдущий шаг показан для контекста. Зависимую задачу можно завершить без его выполнения.'}].map(o=>`<label class="route-choice"><input type="radio" name="relation" value="${o.value}" ${e.kind===o.value?'checked':''}><span><strong>${o.title}</strong><small>${o.text}</small></span></label>`).join('')}</fieldset>`),async f=>stage([{key:'relation',type:'change_preparation_link',collection,id:edgeId,expected_version:e.version,relation:values(f).relation}],'Изменение связи','item:'+e.to),{hasChanges:f=>f.elements.relation.value!==e.kind,appearance:{icon:icon('link'),label:'Одна связь',tone:'accent'}});
  }else if(action==='complete-preparation'){
   const task=s.items.find(i=>i.id===id),conditions=taskConditions(s,id).filter(e=>!e.satisfied);
   const saved=resume?drafts.get(id):null;
   const choiceKey=e=>[e.collection,e.id,e.version,e.from,e.option].join(':');
   const selected=(e,options)=>{
    const choice=saved?.get(choiceKey(e));
    return Object.hasOwn(options,choice)?choice:'';
   };
   const answered=(f,n)=>!!f.elements['condition_'+n].value;
   const blockedText='Сначала выполните обязательные шаги или выберите другое действие.';
   const prerequisites=conditions.map(e=>taskConditions(s,e.from).filter(p=>!p.satisfied&&!p.exception));
   const closingIds=v=>new Set(conditions.filter((e,n)=>v['condition_'+n]==='complete_source').map(e=>e.from));
   const body=conditions.map((e,n)=>{
    const source=s.items.find(i=>i.id===e.from),own=prerequisites[n],next=preparationEdges(s).filter(l=>l.from===e.from&&l.to!==id);
    const open=source?.kind==='task'&&source.archived_at==null&&['open','in_progress'].includes(source.state);
    const outcome=open&&requiredTaskOutcome(s,source.id);
    const options={'':'Выберите действие',keep_open_once:'Разовое исключение',...(open&&!outcome?{complete_source:'Выполнить задачу'}:{}),soften_link:'Убрать обязательность'};
    const label={stay:'Указать результат отмены',ticket:'Выбрать действие с билетом',exchange:'Указать результат обмена'}[outcome];
    const review=label?actionButton('open','item:'+e.from,label,'soft','ticket'):'';
    const unavailable=source?.archived_at!=null?'Шаг в архиве.':source?.state==='cancelled'?'Шаг отменён.':'';
    return `<fieldset class="preparation-condition"><legend>${esc(preparationTitle(s,e.from,e.option))}</legend>${unavailable?`<p class="route-caption">${unavailable}</p>`:review}${select('condition_'+n,'Действие',options,selected(e,options))}<p class="route-caption" data-condition-effect="${n}"></p><div data-source-conditions="${n}" hidden><p class="ui-error">Сначала нужно выполнить</p><div class="ui-list ui-soft-list">${own.map(e=>`<div data-own-source="${esc(e.from)}">${preparationItemRow(s,e.from,{option:e.option})}</div>`).join('')}</div></div>${next.length?`<details class="preparation-next"><summary>Другие связанные шаги · ${next.length}</summary><p class="route-caption">Выполнение учитывается во всех связанных шагах. Исключение и снятие обязательности действуют только для этой связи.</p><div class="ui-list ui-soft-list">${next.map(e=>preparationItemRow(s,e.to,{meta:e.kind==='required'?'Зависит от выполнения':'Связь по порядку'})).join('')}</div></details>`:''}</fieldset>`;
   }).join('');
   const notice=resume?(conditions.length?
    '<p role="status" class="route-caption">Условия обновлены. Проверьте оставшиеся действия.</p>':
    '<p role="status" class="ui-feedback">Все условия выполнены.</p>'):'';
   const f=showForm('Завершение задачи',form(notice+body+`<button type="button" class="ui-button ui-button--quiet route-button" data-route-action="refresh-completion" data-id="${esc(id)}">${icon('history')}<span>Обновить условия</span></button>`),async f=>{
    const v=values(f),actions=conditions.map((e,n)=>({collection:e.collection,id:e.id,expected_version:e.version,source_version:s.items.find(i=>i.id===e.from).version,action:v['condition_'+n]}));
    const closing=closingIds(v);
    const blocked=conditions.find((e,n)=>closing.has(e.from)&&prerequisites[n].some(p=>!closing.has(p.from)));
    if(blocked)throw Error(blockedText);
    await stage([{key:'complete',type:'complete_preparation_task',id,expected_version:task.version,actions}],'Завершение подготовки','item:'+id);
   },{
    push:!resume,key:{type:'completion',id},appearance:{icon:icon('check'),label:task.title,tone:'accent'},
    hasChanges:f=>conditions.some((e,n)=>answered(f,n)),
    canSubmit:f=>conditions.every((e,n)=>answered(f,n))
   });
   const remember=()=>drafts.set(id,new Map(conditions.map((e,n)=>[choiceKey(e),f.elements['condition_'+n].value])));
   const sync=()=>{
    const v=values(f),closing=closingIds(v);
    const error=f.querySelector('[data-route-form-error]');
    if(error.textContent===blockedText)error.textContent='';
    conditions.forEach((e,n)=>{
     const effect=f.querySelector(`[data-condition-effect="${n}"]`);
     effect.hidden=!answered(f,n);
     effect.textContent=({
      keep_open_once:'Шаг можно пропустить один раз. После возврата в работу он снова обязателен.',
      complete_source:'Задача будет выполнена для всей поездки.',
      soften_link:'Только эта связь станет необязательной. Возврат в работу её не изменит.'
     })[v['condition_'+n]]||'';
     const box=f.querySelector(`[data-source-conditions="${n}"]`);
     box.hidden=!closing.has(e.from)||prerequisites[n].every(p=>closing.has(p.from));
     for(const row of box.querySelectorAll('[data-own-source]'))row.hidden=closing.has(row.dataset.ownSource);
    });
   };
   if(f){f.addEventListener('input',remember);f.addEventListener('change',()=>{remember();sync();});remember();sync();}
  }else{
   const item=s.items.find(i=>i.id===id),reopen=item.state==='done',options=s.options.filter(o=>o.item_id===id&&o.archived_at==null),places=[...new Set(s.legacy_places.filter(l=>l.item_id===id&&l.place_id).map(l=>l.place_id))];
   if(!reopen&&!options.length)throw Error('У решения нет доступных вариантов.');
   const fields=reopen?'<p>Решение снова станет открытым. Предпросмотр покажет, какие прежние изменения мест можно отменить. Более поздние ручные изменения сохраняются.</p>':select('option_id','Вариант',Object.fromEntries(options.map(o=>[o.id,o.label])),options[0]?.id)+`<details class="preparation-next"><summary>Не выбранные места</summary><p class="route-caption">По умолчанию все места сохраняются. Скрытие применяется только к невыбранным альтернативам, которые не используются рабочим маршрутом.</p>${places.map((id,n)=>select('place_'+n,s.places.find(p=>p.id===id)?.name||'Место',{keep:'Оставить на карте',hide:'Скрыть, если это невыбранная альтернатива'},'keep')).join('')}</details>`;
   showForm(reopen?'Пересмотр решения':'Выбор варианта',form(fields+'<p class="route-caption">Билеты, брони и задачи сохраняются. Выбор места не меняет варианты многодневного участка.</p>'),async f=>{const v=values(f);await stage([{key:'decision',type:'resolve_legacy_decision',id,expected_version:item.version,mode:reopen?'reopen':'resolve',...(reopen?{}:{option_id:v.option_id,alternatives:Object.fromEntries(places.map((id,n)=>[id,v['place_'+n]]))})}],'Последствия решения','item:'+id);});
  }
  return true;
 }};
}
