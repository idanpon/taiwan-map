import {live} from './planning-readiness.js';
import {ref} from './route-planning-model.js';

export const purchaseKind=kind=>['admission','transport','accommodation'].includes(kind);
export const purchaseTitle=need=>need.kind==='accommodation'?'Оформить бронь':'Купить билет';

export function purchaseTask(s,need){
 const assigned=s.items.find(t=>t.id===need.purchase_task_id&&live(t));
 if(assigned)return assigned;
 const open=s.need_tasks.filter(l=>live(l)&&l.need_id===need.id&&l.relation==='produce')
  .map(l=>s.items.find(t=>t.id===l.task_id)).filter(t=>live(t)&&['open','in_progress'].includes(t.state));
 return open.length===1?open[0]:null;
}

export function purchasesForTask(s,taskId){
 return s.needs.filter(need=>live(need)&&need.lifecycle==='active'&&purchaseKind(need.kind)&&purchaseTask(s,need)?.id===taskId);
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
