import {choiceWindows} from './planning-choice-windows.js';
import {live} from './planning-readiness.js';
import {routeOptions,labelFor} from './planning-presentation.js';
import {civil} from './trip-timezones.js';

// Presentation only. Existing task states, scopes and dependency rules stay active.
export const taskEditorFeatures={manualScope:false,specialLinks:false,markInProgress:false};

export const activationLabels={
 independent:'Во всей своей области',
 linked_needs:'Когда нужны связанные потребности',
 scope:'В рабочем варианте области'
};

const shortDay=new Intl.DateTimeFormat('ru',{day:'numeric',month:'short',timeZone:'UTC'});
// Keep the same anonymous variant numbers as the route cards.
export function preparationOptions(s){
 const starts=new Map(choiceWindows(s).map(w=>[w.id,w.start]));
 const ordered=s.decisions.filter(live).sort((a,b)=>
  (starts.get(a.id)??Infinity)-(starts.get(b.id)??Infinity)||a.id.localeCompare(b.id));
 const decisions={},scopes={},variants={},seen=new Set();
 const byOption=new Map(s.scopes.filter(live).map(sc=>[sc.option_id,sc.id]));
 const common=s.scopes.find(sc=>live(sc)&&!sc.option_id);
 if(common)scopes[common.id]='Общий маршрут';
 for(const [i,d] of ordered.entries()){
  let label='Выбор '+(i+1);
  if(starts.has(d.id)){
   const {day,time}=civil(starts.get(d.id),'Asia/Taipei');
   const date=shortDay.format(new Date(day));
   label=date+(time==='00:00'?'':' · '+time);
  }
  if(seen.has(label))label+=' · Выбор '+(i+1);
  seen.add(label);
  decisions[d.id]=label;
  for(const o of routeOptions(s,d.id)){
   const scope=byOption.get(o.id);
   variants[o.id]=label+' · '+labelFor(s,'option',o.id);
   if(scope)scopes[scope]=variants[o.id];
  }
 }
 for(const sc of s.scopes.filter(live))scopes[sc.id]??=labelFor(s,'scope',sc.id);
 return {decisions,scopes,variants};
}

export function syncPreparationLink(f,s,showFields){
 const fields=f.elements,relation=fields.relation.value;
 const decision=relation==='decision_prerequisite'||relation==='decision_result';
 showFields(['decision_id','required_option_id'],decision,true);
 showFields(['required_task_id'],relation==='prerequisite',true);
 showFields(['need_id'],relation==='task_result',true);
 showFields(['placement_id'],relation==='target',true);
 const options=fields.required_option_id,id=fields.decision_id.value;
 options.disabled=!decision||!id;
 if(options.dataset.owner!==id){
  options.dataset.owner=id;
  options.replaceChildren(new Option('Любой вариант',''));
  if(id)for(const o of routeOptions(s,id))options.add(new Option(labelFor(s,'option',o.id),o.id));
 }
}
