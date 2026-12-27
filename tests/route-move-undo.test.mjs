import test from 'node:test';
import assert from 'node:assert/strict';
import {routeFixture,ref,NOW} from './route-ui-fixture.mjs';
import {routeUIScenario} from './route-ui-scenario.mjs';
import {moveRouteCommands} from '../public/route-choice-actions.js';
import {ticketTimeCommands} from '../public/route-ticket-timing.js';
import {undoRouteMove} from '../src/planning-command-service.mjs';
import {one} from '../src/sqlite.mjs';

const undoPath=draft=>'/api/planning/changesets/'+draft.id+'/undo-move';
const active=rows=>rows.filter(row=>row.archived_at==null);

test('undo restores the original visit and preparation after a ticket review, and the same move can be saved again',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f);
 const ticket=f.row('services',ids.ticket.service),original=f.row('placements',ids.tower.placement);
 const slot={starts_at:'2035-01-04T09:20:00.000Z',ends_at:'2035-01-04T10:20:00.000Z'};
 const preparation=()=>f.model().derived.needs.find(n=>n.id===ids.ticketNeed.need).status;
 const move=()=>{
  const p=f.row('placements',original.id);
  return f.preview(ticketTimeCommands(f.model().sources,p,slot,[ticket],{['ticket_'+ticket.id]:'other'},[],{manualRoute:true}));
 };
 assert.equal(preparation(),'satisfied');
 const draft=move(),receipt=f.apply(draft);
 assert.ok(receipt.undo_move_until>NOW);
 const moved=f.model();
 const request=active(moved.sources.reschedule_requests).find(r=>r.placement_id===original.id);
 assert.ok(request);
 assert.equal(preparation(),'mismatch');
 const undone=await f.call(undoPath(draft),'POST',{});
 assert.equal(undone.status,200,JSON.stringify(undone.data));
 assert.equal(undone.data.undo_of,receipt.operation_id);
 const p=f.row('placements',original.id);
 assert.equal(p.starts_at,original.starts_at);
 assert.equal(p.ends_at,original.ends_at);
 assert.ok(p.version>original.version);
 assert.equal(preparation(),'satisfied');
 assert.ok(f.row('items',request.task_id).archived_at);
 assert.ok(f.row('reschedule_requests',request.id).archived_at);
 assert.deepEqual(f.row('services',ticket.id),ticket);
 assert.equal(active(f.model().sources.ticket_reviews).length,active(moved.sources.ticket_reviews).length-draft.preview.changes.filter(c=>c.collection==='ticket_reviews'&&!c.before).length);
 const repeated=move();
 assert.equal(repeated.preview.can_apply,true);
 const repeatReceipt=f.apply(repeated);
 assert.ok(repeatReceipt.undo_move_until);
 assert.equal(f.row('placements',original.id).starts_at,slot.starts_at);
});

test('undo archives a choice created by the move, restores both placements and replays only for its author',async t=>{
 const f=await routeFixture(t),zone='Asia/Taipei';
 const instant=clock=>new Date('2035-01-05T'+clock+':00+08:00').toISOString();
 const slot=(start,end)=>({precision:'exact',starts_at:instant(start),ends_at:instant(end),start_timezone:zone,end_timezone:zone});
 const ids=f.write([['first','10:00','10:30'],['second','11:00','11:30']].flatMap(([key,start,end])=>[
  {key,type:'create_item',data:{kind:'visit',title:key}},
  {key:key+'Time',type:'upsert_placement',id:ref(key,'placement'),expected_version:1,data:slot(start,end)}
 ]));
 const first=f.row('placements',ids.first.placement),second=f.row('placements',ids.second.placement);
 const draft=f.preview(moveRouteCommands(f.model(),second,slot('10:00','10:30'),{createWith:[first.id]})),original=f.apply(draft);
 const decision=draft.preview.resolved_ids.decision.decision;
 assert.equal(f.row('items',first.item_id).route_owner_decision_id,decision);
 assert.equal((await f.call(undoPath(draft),'POST',{},'viewer')).status,403);
 assert.equal((await f.call(undoPath(draft),'POST',{},'other')).status,404);
 const undone=await f.call(undoPath(draft),'POST',{});
 assert.equal(undone.status,200,JSON.stringify(undone.data));
 assert.equal(undone.data.undo_of,original.operation_id);
 for(const before of [first,second]){
  const restored=f.row('placements',before.id);
  assert.equal(restored.scope_id,before.scope_id);
  assert.equal(restored.starts_at,before.starts_at);
  assert.equal(f.row('items',before.item_id).route_owner_decision_id,null);
 }
 assert.ok(f.row('decisions',decision).archived_at);
 assert.equal(active(f.model().sources.options).filter(row=>row.item_id===decision).length,0);
 const replay=await f.call(undoPath(draft),'POST',{});
 assert.deepEqual(replay,undone);
 assert.equal(one(f.db,"SELECT COUNT(*) total FROM planning_events WHERE action='model3_undo_move'").total,1);
});

test('an expired or superseded move leaves later edits intact',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),p=f.row('placements',ids.walk.placement);
 const draft=f.preview(moveRouteCommands(f.model(),p,{starts_at:'2035-01-12T07:00:00Z',ends_at:'2035-01-12T08:00:00Z'}));
 const receipt=f.apply(draft);
 assert.throws(()=>undoRouteMove(f.db,f.users.editor,draft.id,{},receipt.undo_move_until),e=>e.details.code==='MOVE_UNDO_UNAVAILABLE');
 const later=f.preview([f.change('items',p.item_id,'edit_item',{data:{note:'Поздняя правка'}})],f.users.other);
 f.apply(later,f.users.other);
 const unchanged=f.model().revision;
 const response=await f.call(undoPath(draft),'POST',{});
 assert.equal(response.status,409);
 assert.equal(f.row('placements',p.id).date_start,'2035-01-12');
 assert.equal(f.row('items',p.item_id).note,'Поздняя правка');
 assert.equal(f.model().revision,unchanged);
});
