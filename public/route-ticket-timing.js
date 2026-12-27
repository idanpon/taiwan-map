import {rememberedTicketFit} from './planning-ticket-reviews.js';
import {disclosure} from './route-ui.js';
import {optionalTicket,ticketsForTimeReview,purchasesForTimeReview,changesTicketTime} from './planning-schedule-commands.js';
import {matchTime} from './planning-readiness.js';
import {compactWhen} from './route-time.js';
import {labelFor,parseJson} from './planning-presentation.js';
import {escapeHtml as esc} from './client-runtime.js';
import {form,select,values} from './route-planning-forms.js';
import {ticketFitReview} from './route-ticket-review.js';

export function ticketTimeCommands(s,p,slot,tickets,answers,purchases=[],{placementId=p.id,expectedVersion=p.version,manualRoute=false,key='change'}={}){
 const next={...p,...slot};
 const ticketChoices=tickets.filter(t=>!optionalTicket(t)||answers['ticket_'+t.id]).map(ticket=>{
  const remembered=rememberedTicketFit(s,next,ticket);
  const answer=answers['ticket_'+ticket.id]??(remembered===null?'':remembered?'fits':'other');
  if(!['fits','other'].includes(answer))throw Error('Укажите, подходит ли каждый билет.');
  return {service_id:ticket.id,version:ticket.version,fits:answer==='fits'};
 });
 const purchaseChoices=purchases.map(task=>{
  const answer=answers['purchase_'+task.id];
  if(!['fits','other'].includes(answer))throw Error('Укажите, подходят ли вложения каждой покупки.');
  return {task_id:task.id,version:task.version,fits:answer==='fits'};
 });
 if(!ticketChoices.length&&!purchaseChoices.length)return [{key,type:'upsert_placement',id:placementId,expected_version:expectedVersion,data:slot,...(manualRoute?{manual_route:true}:{})}];
 return [{key,type:'request_reschedule',id:placementId,expected_version:expectedVersion,data:slot,
  ...(placementId!==p.id?{source_placement_id:p.id}:{}),...(manualRoute?{manual_route:true}:{}),
  ...(ticketChoices.length?{ticket_choices:ticketChoices}:{}),...(purchaseChoices.length?{purchase_choices:purchaseChoices}:{})}];
}

function ticketRestriction(ticket){
 const {min_duration_minutes:min,max_duration_minutes:max}=parseJson(ticket.terms_json);
 return [compactWhen(ticket,{year:true}),min!=null?'от '+min+' мин':'',max!=null?'до '+max+' мин':''].filter(Boolean).join(' · ');
}

export function ticketTimeReviewFields(model,p,slot){
 if(!changesTicketTime(p,slot))return null;
 const tickets=ticketsForTimeReview(model.sources,p,model.evaluated_at??Date.now());
 const purchases=purchasesForTimeReview(model.sources,p);
 if(!tickets.length&&!purchases.length)return null;
 const next={...p,...slot};
 const render=ticket=>{
   const remembered=optionalTicket(ticket)?null:rememberedTicketFit(model.sources,next,ticket);
   const name=labelFor(model.sources,'service',ticket.id);
   const outside=ticket.route_disposition==='unused'?'Оставлен без использования':ticket.route_disposition?'Вне маршрута':'';
   const conflict=matchTime(next,ticket,null)==='mismatch';
   return ticketFitReview({id:ticket.id,optional:optionalTicket(ticket),title:[name,outside].filter(Boolean).join(' · '),ticketWhen:compactWhen(next,{year:true}),
    restriction:conflict?ticketRestriction(ticket):'',
    name:'ticket_'+ticket.id,ticketId:ticket.id,answer:remembered===null?'':remembered?'fits':'other',remembered:remembered!==null});
  };
 const extra=tickets.filter(optionalTicket);
 const count=extra.length;
 const unit={one:'билет',few:'билета',many:'билетов'}[new Intl.PluralRules('ru').select(count)];
 const html=tickets.filter(t=>!optionalTicket(t)).map(render).join('')+
  (count?disclosure(`Ещё ${count} ${unit} вне маршрута`,
   '<p class="route-caption">Отвечать необязательно. Если билет снова подходит, укажите это здесь.</p>'+extra.map(render).join('')):'')+
  purchases.map(task=>select('purchase_'+task.id,task.title,{'':'Выберите…',fits:'Вложения подходят',other:'Вложения на другое время'})).join('');
 return {html,tickets,purchases,slot};
}

export function initTicketTimeReview(f){
 if(!f)return;
 for(const el of f.querySelectorAll('select[name^="purchase_"]'))el.required=true;
 f.addEventListener('change',event=>{
  const field=event.target;
  if(!field.matches('input[name^="ticket_"]'))return;
  field.closest('.route-ticket-fit').querySelector('[data-ticket-fit-hint]').textContent=
   field.checked&&field.value==='other'?'Если понадобится обмен, в «Подготовке» появится задача.':'';
 });
 f.addEventListener('click',event=>{
  const button=event.target.closest('[data-route-action="recheck-ticket"]');
  if(!button)return;
  event.preventDefault();event.stopPropagation();
  const section=button.closest('.route-ticket-fit');
  section.querySelector('[data-ticket-fit-remembered]').hidden=true;
  const group=section.querySelector('.route-ticket-fit-answers');
  group.hidden=false;
  group.querySelector('input:checked')?.focus();
  button.parentElement.hidden=true;
 });
}

export function reviewTicketTime({showForm,stage},model,p,slot,after,{commands=[],...options}={}){
 const review=ticketTimeReviewFields(model,p,slot);
 if(!review)return false;
 const format={year:true,transport:model.sources.items.find(i=>i.id===p.item_id)?.kind==='transport'};
 const html=`<dl class="route-facts"><dt>Сейчас</dt><dd>${esc(compactWhen(p,format))}</dd><dt>После переноса</dt><dd>${esc(compactWhen({...p,...slot},format))}</dd></dl>${review.html}`;
 const f=showForm('Билеты при переносе',form(html,'Согласовать перенос'),async f=>{
  await stage([...commands,...ticketTimeCommands(model.sources,p,slot,review.tickets,values(f),review.purchases,options)],'Перенос пункта и покупка билета',after);
 });
 initTicketTimeReview(f);
 return true;
}
