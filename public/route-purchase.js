import {live,activePlacement,purchaseContext,derivePreparation,placementPurchase} from './planning-readiness.js';
import {ref} from './route-planning-model.js';

export const purchaseKind=kind=>['admission','transport','accommodation'].includes(kind);
export const purchaseTitle=need=>need.kind==='accommodation'?'Оформить бронь':'Купить билет';

export function purchaseTask(s,need){
 const assigned=s.items.find(t=>t.id===need.purchase_task_id&&live(t));
 if(assigned)return assigned;
 const open=s.need_tasks.filter(l=>live(l)&&l.need_id===need.id&&l.relation==='produce'&&!l.purchase_placement_id)
  .map(l=>s.items.find(t=>t.id===l.task_id)).filter(t=>live(t)&&['open','in_progress'].includes(t.state));
 return open.length===1?open[0]:null;
}

// Keep comparison navigation separate from the task in the working list.
export function variantPurchaseLink(model,need,placementId){
 const s=model.workingSources;
 if(!s||!purchaseKind(need.kind)||activePlacement(s,s.placements.find(p=>p.id===placementId)))return '';
 const target=s.need_targets.find(l=>live(l)&&l.need_id===need.id&&l.placement_id===placementId);
 return target?'variant-purchase:'+target.id:'';
}

export function variantPurchase(model,id){
 const s=model.sources,target=s.need_targets.find(l=>live(l)&&l.id===id);
 const p=s.placements.find(p=>live(p)&&p.id===target?.placement_id);
 const need=s.needs.find(n=>live(n)&&n.id===target?.need_id&&n.lifecycle==='active'&&purchaseKind(n.kind));
 const view=p&&purchaseContext(s,p);
 if(!need||!view||view===s)return null;
 const coverage=derivePreparation(view,model.evaluated_at,{usePurchaseState:false}).needs.find(n=>n.id===need.id)?.targets.find(t=>t.placement_id===p.id);
 if(!coverage)return null;
 const taskId=placementPurchase(s,need,p.id);
 const only=s.need_targets.filter(l=>live(l)&&l.need_id===need.id).length===1;
 const assigned=only||assignedPurchase(s,taskId,need.id);
 const task=assigned?s.items.find(t=>live(t)&&t.id===taskId):null;
 return {p,need,coverage,task};
}

export function prepareVariantPurchase(model,id){
 const current=variantPurchase(model,id);
 if(!current||['satisfied','waived'].includes(current.coverage.status))throw Error('Покупка изменилась. Откройте пункт маршрута заново.');
 const {p,need,task}=current;
 if(task&&['open','in_progress'].includes(task.state))return {commands:[],task_id:task.id,version:task.version};
 const title=need.kind!=='accommodation'&&/^билеты?(?=\s|$)/iu.test(need.label)?
  'Купить '+need.label.replace(/^Б/,'б'):purchaseTitle(need)+' · '+need.label;
 const command={key:'purchase',type:'ensure_preparation',need_id:need.id,expected_version:need.version,purchase:true,
  placement_id:p.id,placement_version:p.version,data:{title:title.slice(0,300)}};
 return {commands:[command],task_id:ref('purchase','item'),version:1};
}

// Only the service attached directly to the review task can be returned here.
export function returnableTicket(model,taskId){
 const s=model.sources,task=s.items.find(t=>t.id===taskId&&live(t));
 if(!taskId.startsWith('ticket-follow-up-')||!task||!['open','in_progress'].includes(task.state)||
    model.derived.tasks.some(t=>t.id===taskId&&t.blocked_by?.length))return null;
 const links=s.service_tasks.filter(l=>live(l)&&l.task_id===taskId&&l.action==='review');
 if(links.length!==1)return null;
 return s.services.find(v=>live(v)&&v.id===links[0].service_id&&v.kind!=='stay'&&
  v.state==='confirmed'&&v.route_disposition==='follow_up')||null;
}

export function assignedPurchase(s,taskId,needId){
 return s.need_tasks.some(l=>live(l)&&l.task_id===taskId&&l.need_id===needId&&l.purchase_placement_id&&l.relation==='produce');
}
export function purchasesForTask(s,taskId){
 return s.needs.filter(need=>live(need)&&need.lifecycle==='active'&&purchaseKind(need.kind)&&(purchaseTask(s,need)?.id===taskId||assignedPurchase(s,taskId,need.id)));
}

export function preparePurchase(s,needId,taskId,key='purchase'){
 const need=s.needs.find(n=>n.id===needId&&live(n)&&purchaseKind(n.kind)&&n.lifecycle==='active');
 if(!need)throw Error('Покупка больше недоступна. Обновите карточку.');
 const task=purchaseTask(s,need);
 if(taskId&&task?.id!==taskId)throw Error('Связь покупки изменилась. Обновите карточку.');
 if(need.purchase_task_id&&task?.id===need.purchase_task_id)return {commands:[],task_id:task.id,version:task.version};
 const command={key,type:'ensure_preparation',need_id:need.id,expected_version:need.version,purchase:true,
  ...(task?{task_id:task.id}:{}),data:{title:purchaseTitle(need)+' · '+need.label}};
 return {commands:[command],task_id:task?.id||ref(key,'item'),version:task?.version||1};
}
