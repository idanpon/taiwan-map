// Explicit directed relations. Titles never determine purpose or blocking.
import {scopeActive, decisionSatisfied, optionIssues} from './planning-scopes.js';
const live=r=>r&&r.archived_at==null;
// These tasks have mutually exclusive outcomes. Completing a different task
// must never choose one of those outcomes as a side effect.
export function requiredTaskOutcome(s,id){
 const links=s.service_tasks.filter(l=>live(l)&&l.task_id===id);
 if(links.some(l=>l.stay_followup_json))return 'stay';
 if(id.startsWith('ticket-follow-up-')&&links.some(l=>l.action==='review'))return 'ticket';
 if(s.reschedule_requests.some(r=>live(r)&&r.task_id===id&&r.state==='open'&&r.ticket_subjects_json))return 'exchange';
 return null;
}
export function preparationEdges(s,{dedupe=true}={}){
 const edges=[];
 for(const l of (s.task_prerequisites||[]).filter(live))edges.push({id:l.id,collection:'task_prerequisites',from:l.required_task_id,to:l.task_id,kind:'required',version:l.version,option:null});
 for(const l of (s.decision_prerequisites||[]).filter(live))edges.push({id:l.id,collection:'decision_prerequisites',from:l.decision_id,to:l.task_id,kind:'required',version:l.version,option:l.required_option_id});
 for(const l of (s.preparation_links||[]).filter(live))edges.push({id:l.id,collection:'preparation_links',from:l.previous_item_id,to:l.next_item_id,kind:l.relation,version:l.version,option:l.required_option_id});
 if(!s.preparation_links)for(const l of s.legacy_dependencies||[])edges.push({id:l.item_id+':'+l.depends_on_id,collection:'legacy_dependencies',from:l.depends_on_id,to:l.item_id,kind:'order',version:0,option:null});
 // Typed requirements take precedence over a legacy ordering of the same pair.
 return dedupe?[...new Map(edges.sort((a,b)=>(a.kind==='required'?1:0)-(b.kind==='required'?1:0)).map(e=>[e.from+':'+e.to,e])).values()]:edges;
}
export function conditionSatisfied(s,e){
 const source=s.items.find(i=>i.id===e.from);
 if(!live(source))return false;
 if(source.kind==='decision'&&s.decisions.some(d=>d.id===source.id))return decisionSatisfied(s,source.id,e.option);
 if(source.kind==='decision'&&!s.options.some(o=>live(o)&&o.id===source.selected_option_id&&o.item_id===source.id))return false;
 return source.state==='done'&&(!e.option||source.selected_option_id===e.option);
}
export function conditionContext(s,e){
 const i=s.items.find(i=>i.id===e.from),target=s.items.find(i=>i.id===e.to),d=s.decisions.find(d=>d.id===e.from);
 return JSON.stringify([e.collection,e.id,e.version,e.from,e.to,e.kind,e.option,i?.state,i?.preparation_state_version??1,i?.archived_at??null,i?.task_activation,i?.activation_scope_id,
  i?.activation_scope_id?scopeActive(s,i.activation_scope_id):null,i?.selected_option_id,d?.resolution,d?.accepted_option_id,d?.working_option_id,
  s.options.find(o=>o.id===i?.selected_option_id)?.archived_at??null,s.options.find(o=>o.id===e.option)?.archived_at??null,d?.working_option_id?optionIssues(s,d.working_option_id):null,
  target?.activation_scope_id,target?.task_activation,target?.activation_scope_id?scopeActive(s,target.activation_scope_id):null]);
}
export function taskConditions(s,id){
 const task=s.items.find(i=>i.id===id);
 return preparationEdges(s).filter(e=>e.to===id&&e.kind==='required').map(e=>{
  const satisfied=conditionSatisfied(s,e),exception=(s.task_completion_exceptions||[]).find(x=>live(x)&&task?.state==='done'&&task.task_completion_key===x.completion_key&&x.task_id===id&&x.edge_id===e.id&&x.edge_collection===e.collection&&x.context_json===conditionContext(s,e));
  return {...e,satisfied,exception:exception||null};
 });
}
export function reachablePreparationItems(s,id){
 const edges=preparationEdges(s),seen=new Set([id]),queue=[id];
 while(queue.length){const from=queue.shift();for(const e of edges.filter(e=>e.from===from))if(!seen.has(e.to)){seen.add(e.to);queue.push(e.to);}}
 return seen;
}
