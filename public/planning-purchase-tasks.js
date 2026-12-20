import {live} from './planning-readiness.js';

export const purchaseKind=kind=>['admission','transport','accommodation'].includes(kind);
export function purchaseTask(s,need){
 const assigned=s.items.find(t=>t.id===need.purchase_task_id&&live(t));
 if(assigned)return assigned;
 const open=s.need_tasks.filter(l=>live(l)&&l.need_id===need.id&&l.relation==='produce'&&!l.purchase_placement_id)
  .map(l=>s.items.find(t=>t.id===l.task_id)).filter(t=>live(t)&&['open','in_progress'].includes(t.state));
 return open.length===1?open[0]:null;
}

export function assignedPurchase(s,taskId,needId){
 return s.need_tasks.some(l=>live(l)&&l.task_id===taskId&&l.need_id===needId&&l.purchase_placement_id&&l.relation==='produce');
}
export function purchasesForTask(s,taskId){
 return s.needs.filter(need=>live(need)&&need.lifecycle==='active'&&purchaseKind(need.kind)&&(purchaseTask(s,need)?.id===taskId||assignedPurchase(s,taskId,need.id)));
}
