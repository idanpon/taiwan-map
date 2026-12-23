import {newChoiceCommands} from '../public/route-choice-actions.js';
import {ticketTimeCommands} from '../public/route-ticket-timing.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {routeFixture} from './route-ui-fixture.mjs';
import {routeUIScenario} from './route-ui-scenario.mjs';
import {executeAssistantTool} from '../src/assistant-tools.mjs';
import {saveProposal,previewProposal,applyProposal,readProposal,keepDraft,cancelProposal} from '../src/assistant-proposals.mjs';
import {getChangeset,applyChangeset} from '../src/planning-command-service.mjs';
import {previewPlanningImport,applyPlanningImport} from '../server/import-planning.mjs';

test('MCP route proposals use the shared preview, exact acknowledgements and durable receipt',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),u=f.users.editor,commands=[f.change('decisions',ids.decision.decision,'choose_working',{option_id:ids.early.option})],input={id:crypto.randomUUID(),title:'Ранний переезд',planning_commands:commands};
 const d=saveProposal(f.db,u,input),p=previewProposal(f.db,u,d.id,d.version),args={id:p.id,version:p.version,confirmation_token:p.preview.confirmation_token,confirmed_via:'chat'};
 assert(p.preview.acknowledgements.length);assert.equal(f.row('decisions',ids.decision.decision).working_option_id,ids.normal.option);
 assert.throws(()=>applyProposal(f.db,u,args),e=>e.details?.code==='ACKNOWLEDGEMENTS_REQUIRED');
 const receipt=applyProposal(f.db,u,{...args,acknowledgements:p.preview.acknowledgements.map(a=>a.key)});
 assert.equal(receipt.operation_id,getChangeset(f.db,u,p.domain_changeset_id).result.operation_id);assert.deepEqual(applyProposal(f.db,u,args),receipt);
 assert.equal(readProposal(f.db,u,p.id).status,'applied');assert.equal(f.row('services',ids.hotelService.service).date_end,'2035-01-07');
 const viewer=executeAssistantTool(f.env,f.users.viewer,'trip_read',{});assert.equal(viewer.planning_v3.schema_version,3);assert(!JSON.stringify(viewer).includes('password_hash'));assert(!JSON.stringify(viewer).includes('storage_key'));
 assert.throws(()=>saveProposal(f.db,f.users.viewer,{...input,id:crypto.randomUUID()}),e=>e.status===403);
 const comparison=executeAssistantTool(f.env,f.users.viewer,'planning_evaluate',{version:3,choices:[{decision_id:ids.decision.decision,option_id:ids.normal.option}]});assert.equal(comparison.context,'comparison');
});
test('discarding or editing a proposal invalidates shared consent; a direct shared receipt is recovered',async t=>{
 const f=await routeFixture(t),u=f.users.editor,make=()=>saveProposal(f.db,u,{id:crypto.randomUUID(),title:'Task',planning_commands:[{key:'new',type:'create_item',data:{kind:'task',title:'Task'}}]});
 const d=make(),p=previewProposal(f.db,u,d.id,d.version),old=p.preview.domain_changeset;
 keepDraft(f.db,u,p.id,p.version);assert.throws(()=>applyChangeset(f.db,u,old.id,{version:old.version,fingerprint:old.fingerprint,idempotency_key:'stale',acknowledgements:[]}),e=>e.status===409);
 const next=previewProposal(f.db,u,p.id,p.version);cancelProposal(f.db,u,p.id,p.version);assert.throws(()=>applyProposal(f.db,u,{id:p.id,version:p.version,confirmation_token:next.preview.confirmation_token,confirmed_via:'button'}),e=>e.status===409);
 const direct=make(),ready=previewProposal(f.db,u,direct.id,direct.version),shared=ready.preview.domain_changeset;
 const r=applyChangeset(f.db,u,shared.id,{version:shared.version,fingerprint:shared.fingerprint,idempotency_key:'direct',acknowledgements:ready.preview.acknowledgements.map(a=>a.key)});
 assert.equal(readProposal(f.db,u,direct.id).result.operation_id,r.operation_id);
});
test('model 3 import preview is private, apply is explicit, stale or changed manifests cannot duplicate writes',async t=>{
 const f=await routeFixture(t),manifest={schema_version:3,id:'route-demo-v1',commands:[{key:'new',type:'create_item',data:{kind:'task',title:'Imported'}}]},before=f.model().sources.items.length;
 const p=previewPlanningImport(f.db,manifest,'editor');assert.equal(f.model().sources.items.length,before);
 const receipt={id:p.id,version:p.version,fingerprint:p.preview.fingerprint,acknowledgements:p.preview.allowed_acknowledgements};
 assert.throws(()=>applyPlanningImport(f.db,receipt,'editor'),/confirmation/);
 const done=applyPlanningImport(f.db,{...receipt,confirmed:true},'editor');assert.deepEqual(applyPlanningImport(f.db,{...receipt,confirmed:true},'editor'),done);
 assert.equal(previewPlanningImport(f.db,manifest,'editor').result.operation_id,done.operation_id);assert.equal(f.model().sources.items.length,before+1);
 assert.throws(()=>previewPlanningImport(f.db,{...manifest,commands:[{...manifest.commands[0],data:{kind:'task',title:'Different'}}]},'editor'),/Manifest changed/);
 assert.throws(()=>previewPlanningImport(f.db,manifest,'other'),e=>e.status===404);
});

// The adapter and the browser must agree on effects as well as persisting the same plan.
function assistantRoute(f){
 const env={...f.env,ASSISTANT_ENABLED:'1',ASSISTANT_USER_IDS:'["editor","viewer"]'};
 const call=(name,args={})=>executeAssistantTool(env,f.users.editor,name,args);
 const read=()=>call('trip_read').planning_v3;
 const preview=commands=>{
  const before=read().revision;
  const evaluation=call('planning_evaluate',{version:3,commands});
  const draft=call('proposal_save',{id:crypto.randomUUID(),title:'Проверка маршрута',planning_commands:commands});
  const ready=call('proposal_preview',{id:draft.id,version:draft.version});
  assert.equal(ready.preview.can_apply,evaluation.can_apply);
  assert.equal(read().revision,before);
  return ready;
 };
 const confirm=ready=>{
  const {id,version,preview}=ready;
  assert.ok(preview.can_apply,JSON.stringify(preview.warnings));
  const keys=preview.acknowledgement_groups.flatMap(g=>g.keys);
  assert.deepEqual([...keys].sort(),preview.acknowledgements.map(a=>a.key).sort());
  const result=call('proposal_apply',{id,version,confirmation_token:preview.confirmation_token,confirmed_via:'button',acknowledgements:keys});
  assert.equal(result.status,'applied');
  assert.equal(call('proposal_read',{id}).result.operation_id,result.operation_id);
  return result.ids;
 };
 const example=key=>JSON.parse(JSON.stringify(call('planning_contract').examples[key]).replaceAll('PLACE_ID','taipei-101'));
 return {read,call,preview,confirm,example,write:c=>confirm(preview(c))};
}

test('the purchase example stays open until manual completion and replacement keeps every document binding',async t=>{
 const f=await routeFixture(t),a=assistantRoute(f);
 const ids=a.write(a.example('visit_with_purchase'));
 const readiness=()=>a.read().derived.placements.find(p=>p.id===ids.visit.placement).readiness;
 assert.equal(readiness(),'needs_preparation');
 assert.equal(a.read().sources.items.find(i=>i.id===ids.purchase.item).state,'open');
 f.write([f.change('items',ids.purchase.item,'set_task_state',{state:'done'})]);
 assert.equal(readiness(),'ready');
 const ticket=a.read().sources.services.find(s=>s.purchased_for_task_id===ids.purchase.item);
 assert.ok(ticket);
 const docId=ids.guide.document;
 const link={key:'copy',type:'attach_document',booking_id:ticket.booking_id,service_id:ticket.id,document_id:docId,expected_version:0};
 assert.throws(()=>a.preview([link]),e=>e.details?.code==='DUPLICATE_DOCUMENT_BINDING');
 const shared=a.write([{key:'another',type:'record_booking',data:{category:'activity',provider_name:'Вторая бронь'}},
  {key:'use',type:'attach_document',document_id:docId,booking_id:{command:'another',entity:'booking'},expected_version:0}]);
 const next=a.write([f.change('documents',docId,'replace_document',{data:{kind:'link',title:'Новая инструкция',external_url:'https://example.org/new'},reason:'Обновление'})]);
 const s=a.read().sources;
 assert.ok([...s.booking_documents,...s.task_documents].filter(l=>l.document_id===docId).every(l=>l.archived_at!=null));
 const active=l=>l.archived_at==null&&l.document_id===next.change.document;
 assert.deepEqual(s.task_documents.filter(active).map(l=>l.task_id),[ids.purchase.item]);
 assert.deepEqual(s.booking_documents.filter(active).map(l=>l.booking_id).sort(),[ticket.booking_id,shared.another.booking].sort());
 assert.equal(s.documents.find(d=>d.id===next.change.document).replaces_document_id,docId);
 assert.equal(s.services.length,1);
 assert.equal(readiness(),'ready');
});

for(const count of [1,2])test('existing ticket with capacity '+count+' has no redundant purchase task',async t=>{
 const f=await routeFixture(t),a=assistantRoute(f),commands=a.example('visit_already_booked');
 commands.find(c=>c.type==='add_service').data.capacity_units=count;
 commands.find(c=>c.type==='set_need_service').data.allocated_units=count;
 const ids=a.write(commands),coverage=()=>a.read().derived.needs.find(n=>n.id===ids.need.need).status;
 assert.equal(coverage(),count===1?'partial':'satisfied');
 const open=()=>a.read().sources.items.filter(i=>i.kind==='task'&&i.state==='open');
 assert.equal(open().length,count===1?1:0);
 if(count===1){
  const next=commands.slice(commands.findIndex(c=>c.type==='record_booking'));
  next.find(c=>c.type==='set_need_service').need_id=ids.need.need;
  a.write(next);
  assert.equal(coverage(),'satisfied');
  assert.equal(open().length,0);
 }
});

test('one visible acknowledgement covers the same two night effects as the route editor, and refresh invalidates consent',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),a=assistantRoute(f);
 const commands=[f.change('decisions',ids.decision.decision,'choose_working',{option_id:ids.early.option})];
 const web=f.preview(commands).preview;
 const ready=a.preview(commands),p=ready.preview;
 assert.equal(p.acknowledgements.length,2);
 assert.equal(p.acknowledgement_groups.length,1);
 assert.match(p.acknowledgement_groups[0].details.join(' '),/4–6 января.*4–7 января.*6–7 января/);
 assert.equal(p.other_warnings.length,0);
 assert.equal(p.route_warnings.length,2);
 assert.notEqual(p.route_warnings[0],p.route_warnings[1]);
 assert.equal(p.can_apply,web.can_apply);
 assert.deepEqual(p.acknowledgements.map(a=>a.key).sort(),[...web.allowed_acknowledgements].sort());
 const args={id:ready.id,version:ready.version,confirmation_token:p.confirmation_token,confirmed_via:'chat'};
 assert.throws(()=>a.call('proposal_apply',{...args,acknowledgements:[p.acknowledgements[0].key]}),e=>e.details?.code==='ACKNOWLEDGEMENTS_REQUIRED');
 const refreshed=a.call('proposal_preview',{id:ready.id,version:ready.version});
 assert.throws(()=>a.call('proposal_apply',{...args,acknowledgements:p.acknowledgements.map(a=>a.key)}),e=>e.status===409);
 a.confirm(refreshed);
 assert.equal(f.row('services',ids.hotelService.service).date_end,'2035-01-07');
 assert.equal(f.row('decisions',ids.decision.decision).working_option_id,ids.early.option);
 const later=a.preview([f.change('placements',ids.walk.placement,'upsert_placement',
  {data:{starts_at:'2035-01-04T05:10:00.000Z',ends_at:'2035-01-04T06:10:00.000Z'}})]).preview;
 assert.equal(later.can_apply,false);
 assert.match(later.other_warnings.join(' '),/Обед перед прогулкой.*Прогулка по Синьи.*пересекаются/);
 assert.doesNotMatch(later.other_warnings.join(' '),/Даты проживания/);
 assert.match(later.route_warnings.join(' '),/Даты проживания/);
});

test('fresh option after acceptance does not reopen the previous decision',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),a=assistantRoute(f);
 const create=()=>newChoiceCommands(f.model(),f.row('placements',ids.walk.placement));
 const id=a.write(create()).decision.decision;
 a.write([f.change('decisions',id,'accept_decision')]);
 const second=a.write(create()).decision.decision;
 assert.notEqual(second,id);
 assert.equal(f.row('decisions',id).resolution,'accepted');
 assert.equal(f.row('decisions',second).resolution,'open');
});

test('a ticket move and overlap have the same limits in the editor and assistant',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),a=assistantRoute(f);
 const ticket=f.row('services',ids.ticket.service),placement=f.row('placements',ids.tower.placement);
 a.write([{key:'file',type:'create_document',data:{kind:'link',title:'Билет',external_url:'https://example.org/ticket'}},
  {key:'attach',type:'attach_document',expected_version:0,document_id:{command:'file',entity:'document'},booking_id:ticket.booking_id,service_id:ticket.id}]);
 const data={starts_at:'2035-01-04T09:20:00.000Z',ends_at:'2035-01-04T10:20:00.000Z'};
 const blind=[f.change('placements',placement.id,'upsert_placement',{data})];
 const overlap=[f.change('placements',ids.walk.placement,'upsert_placement',{data:{starts_at:'2035-01-04T05:10:00.000Z',ends_at:'2035-01-04T06:10:00.000Z'}})];
 for(const commands of [blind,overlap]){
  assert.equal(f.preview(commands).preview.can_apply,false);
  assert.equal(a.preview(commands).preview.can_apply,false);
 }
 const commands=ticketTimeCommands(f.model().sources,placement,data,[ticket],{['ticket_'+ticket.id]:'other'});
 assert.ok(f.preview(commands).preview.can_apply);
 a.write(commands);
 assert.equal(f.row('placements',placement.id).starts_at,data.starts_at);
 assert.equal(f.row('services',ticket.id).starts_at,ticket.starts_at);
 assert.equal(a.read().sources.reschedule_requests.length,1);
});
