// Reuse the established place-decision policy through the model3 transaction.
import {computePreview} from './planning-decisions.mjs';
import {readSources,problem,insertRow} from './planning-domain-store.mjs';
import {activePlacement} from '../public/planning-readiness.js';
import {all,one,run} from './sqlite.mjs';
import {TRIP,SHARED_USER} from './auth.mjs';
export function legacyDecisionPreviews(db,commands){
 const choices=commands.filter(c=>c.type==='resolve_legacy_decision');
 if(!choices.length)return [];
 // Old choices have place effects, so two choices must not preview against the same old state.
 if(commands.length!==1)problem(422,'LEGACY_DECISION_SEPARATE','Выбор прежнего решения применяется отдельным пакетом.');
 const c=choices[0],s=readSources(db).sources,item=s.items.find(i=>i.id===c.id);
 if(!item||item.archived_at!=null||s.decisions.some(d=>d.id===c.id))problem(422,'LEGACY_DECISION_REQUIRED','Это не прежнее решение мест.');
 if(c.mode==='resolve'&&!s.options.some(o=>o.item_id===c.id&&o.id===c.option_id&&o.archived_at==null))problem(422,'OPTION_UNAVAILABLE','Вариант недоступен.');
 const places=s.legacy_places.filter(l=>l.item_id===c.id&&l.place_id),alternatives=Object.fromEntries(places.map(l=>[l.place_id,'keep']));
 for(const [id,value] of Object.entries(c.alternatives||{})){if(!places.some(l=>l.place_id===id))problem(422,'PLACE_NOT_RELATED','Место не связано с решением.');alternatives[id]=value;}
 const p=computePreview(db,c.id,{mode:c.mode,option_id:c.option_id,alternatives});
 const active=new Set(s.placements.filter(x=>activePlacement(s,x)).map(x=>x.id));
 for(const e of p.effects){
  const inRoute=s.placement_places.some(l=>l.archived_at==null&&l.place_id===e.id&&l.selection==='chosen'&&active.has(l.placement_id));
  if(e.after.hidden&&!e.before.hidden&&(inRoute||e.before.status_id==='visited')){
   e.after.hidden=e.before.hidden;e.after.visibility_version=e.before.visibility_version;p.warnings.push(e.name+': место уже используется маршрутом или посещено; скрытие не применяется.');
  }
 }
 return [p];
}
export function persistLegacyDecisions(db,user,previews=[],now){
 for(const p of previews){
  for(const e of p.effects){
   if(e.before.status_id!==e.after.status_id){
    const note=one(db,'SELECT note FROM user_place_states WHERE user_id=? AND place_id=?',SHARED_USER,e.id)?.note||'';
    run(db,'INSERT INTO user_place_states(user_id,place_id,status_id,note,version,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(user_id,place_id) DO UPDATE SET status_id=excluded.status_id,version=excluded.version,updated_at=excluded.updated_at',SHARED_USER,e.id,e.after.status_id,note,e.after.state_version,now);
    run(db,'INSERT INTO state_events VALUES(?,?,?,?,?,?,?)',crypto.randomUUID(),user.id,e.id,e.after.status_id,note,e.after.state_version,now);
   }
   if(e.before.hidden!==e.after.hidden)run(db,'UPDATE places SET hidden=?,visibility_version=?,updated_at=? WHERE id=?',e.after.hidden,e.after.visibility_version,now,e.id);
  }
  insertRow(db,'planning_events',{id:crypto.randomUUID(),trip_id:TRIP,item_id:p.item_id,actor_id:user.id,action:p.mode==='reopen'?'reopen':'resolve',payload:JSON.stringify(p),created_at:now});
 }
}
