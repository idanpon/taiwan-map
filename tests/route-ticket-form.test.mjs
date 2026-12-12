import test from 'node:test';
import assert from 'node:assert/strict';
import {routeFixture,ref} from './route-ui-fixture.mjs';
import {routeUIScenario} from './route-ui-scenario.mjs';
import {ticketCandidates,ticketDefaults,ticketCommands,ticketFormHtml} from '../public/route-ticket-form.js';
const formValues=d=>({...d,need_id:d.need?.id||'',document_mode:'none',booking_id:'',provider_name:'',reference:'',note:''});
test('ticket from task uses explicit route context, attaches link atomically and keeps task blockers open',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f);
 f.write([f.change('items',ids.ticketTask.item,'set_task_state',{state:'open'})]);
 const own=f.write([{key:'blocker',type:'create_item',data:{kind:'task',title:'Проверить условия'}},{key:'link',type:'set_prerequisite',expected_version:0,task_id:ids.ticketTask.item,required_task_id:ref('blocker','item'),data:{}}]);
 const s=f.model().sources,d=ticketDefaults(s,ids.ticketTask.item);
 assert.equal(d.title,'Taipei 101');assert.equal(d.starts_at,'2035-01-04T17:00');assert.equal(d.validity,'exact_start');assert.equal(d.capacity_units,2);
 const v={...formValues(d),document_mode:'link',document_url:'https://example.com/ticket-demo'};
 const commands=ticketCommands(s,ids.ticketTask.item,v),result=f.write(commands);
 assert.equal(f.row('items',ids.ticketTask.item).state,'open');assert.equal(f.row('items',own.blocker.item).state,'open');
 assert.equal(f.row('services',result.service.service).starts_at,'2035-01-04T09:00:00.000Z');
 assert.equal(f.row('documents',result.document.document).external_url,v.document_url);
 const m=f.model();assert.ok(m.sources.booking_documents.some(l=>l.service_id===result.service.service&&l.document_id===result.document.document));
 assert.equal(commands.filter(c=>c.type==='set_need_service').length,1);
 assert.ok(ticketFormHtml(s,ids.ticketTask.item).includes('data-ticket-form'));
});
test('ambiguous destinations are not silently combined; no date is taken from task deadline',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f);
 f.write([f.change('items',ids.ticketTask.item,'set_task_state',{state:'open'})]);
 f.write([{key:'also',type:'ensure_preparation',need_id:ids.hotelNeed.need,expected_version:f.row('needs',ids.hotelNeed.need).version,task_id:ids.ticketTask.item}]);
 const s=f.model().sources,d=ticketDefaults(s,ids.ticketTask.item);
 assert.equal(ticketCandidates(s,ids.ticketTask.item).length,2);assert.equal(d.need,undefined);assert.equal(d.starts_at,'');assert.equal(d.validity,'unknown');
 const hotel=ticketDefaults(s,ids.ticketTask.item,ids.hotelNeed.need);assert.equal(hotel.kind,'stay');assert.equal(hotel.date_start,'2035-01-04');assert.equal(hotel.date_end,'2035-01-07');
 const commands=ticketCommands(s,ids.ticketTask.item,formValues(hotel));
 assert.equal(commands.filter(c=>c.type==='set_need_service').length,1);assert.equal(commands.find(c=>c.type==='set_need_service').need_id,ids.hotelNeed.need);
 assert.equal(commands.find(c=>c.type==='add_service').data.starts_at,null);
 assert.equal(commands.some(c=>c.type==='create_document'),false);
 assert.throws(()=>ticketCommands(s,ids.ticketTask.item,{...formValues(hotel),document_mode:'link',document_url:''}),/ссылку/);
});
test('ticket type follows selected need, and file grant stays a create/attach pair without fabricated upload',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),s=f.model().sources,d=ticketDefaults(s,ids.hotelTask.item);
 const commands=ticketCommands(s,ids.hotelTask.item,{...formValues(d),kind:'admission',document_mode:'file'},'ready-file-asset');
 assert.equal(commands.find(c=>c.type==='add_service').data.kind,'stay');assert.equal(commands.find(c=>c.type==='record_booking').data.category,'lodging');
 assert.deepEqual(commands.find(c=>c.type==='create_document').data,{kind:'file',asset_id:'ready-file-asset',title:d.title});
 assert.equal(commands.filter(c=>c.type==='attach_document').length,1);
 const noFile=ticketCommands(s,ids.hotelTask.item,{...formValues(d),document_mode:'file'});assert.equal(noFile.some(c=>c.type==='create_document'),false);
 // Wrong time shape for the selected type cannot create a broken stay/transport.
 assert.throws(()=>ticketCommands(s,ids.hotelTask.item,{...formValues(d),validity:'exact_start'}),/условия времени/);
});
test('recording from a completed task links the selected need without reopening or completing anything else',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),s=f.model().sources;
 const d=ticketDefaults(s,ids.ticketTask.item,ids.hotelNeed.need);
 const commands=ticketCommands(s,ids.ticketTask.item,formValues(d));
 assert.ok(commands.some(c=>c.type==='set_need_task'));
 f.write(commands);
 assert.equal(f.row('items',ids.ticketTask.item).state,'done');
 assert.equal(f.row('items',ids.hotelTask.item).state,'open');
 assert.ok(f.model().sources.need_tasks.some(l=>l.need_id===ids.hotelNeed.need&&l.task_id===ids.ticketTask.item&&l.archived_at==null));
});
