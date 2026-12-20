import {variantPurchase,prepareVariantPurchase} from '../public/route-purchase.js';
import test from 'node:test';
import {run} from '../src/sqlite.mjs';
import assert from 'node:assert/strict';
import {routeFixture,ref} from './route-ui-fixture.mjs';
import {routeUIScenario,extendedStayScenario} from './route-ui-scenario.mjs';
import {addRouteOptionCommands,choiceRanges,moveRouteCommands,routeChoiceContext} from '../public/route-choice-actions.js';
import {changeSummary,acknowledgementGroups,bookingImpactText} from '../public/route-change-summary.js';
import {stayPlan} from '../public/route-stay-editor.js';
import {plannedNights,stayDays,bookedNights,stayDateFields} from '../public/planning-stay-nights.js';
import {routeDayGroups,slotInput,viewedModel,calendarFacts,preparationRows} from '../public/route-planning-model.js';
import {placementCard,routeHtml,issuesHtml} from '../public/route-planning-view.js';
import {detail} from '../public/route-planning-details.js';
const date=n=>'2035-01-'+String(n).padStart(2,'0');
const segment={start:date(4),end:date(7)};
test('switching a working stay shows the cancellation task and keeps only covered nights in the calendar',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),id=ids.decision.decision;
 const choose=option_id=>f.change('decisions',id,'choose_working',{option_id,manual_route:true});
 const covered=model=>[4,5,6].map(day=>calendarFacts(model,date(day)).housing);
 const proposal=f.preview([choose(ids.early.option)]);
 const original=f.model();
 assert.deepEqual(covered(original),[true,true,true]);
 const compared=routeHtml(original,{focusDay:date(6),choices:{[id]:ids.early.option}});
 assert.match(compared,/data-id="2035-01-06"[^>]+data-night/);
 assert.doesNotMatch(compared,/Убрать из брони ночь/);
 f.apply(proposal);
 const short=f.model(),{html}=changeSummary(proposal.preview,short.sources);
 assert.match(html,/Убрать из брони ночь 6–7 января/);
 assert.doesNotMatch(html,/Билет останется в реестре/);
 const impact=proposal.preview.issues.find(i=>i.code==='ROUTE_BOOKING_IMPACT');
 const groups=acknowledgementGroups(proposal.preview,short.sources);
 assert.equal(groups.length,1);
 assert.equal(groups[0].label,'Учитываю изменения по брони');
 assert.equal(groups[0].keys.length,2);
 assert.deepEqual(groups[0].keys.toSorted(),proposal.preview.allowed_acknowledgements.toSorted());
 assert.match(groups[0].details[0],/По плану 4–6 января, по брони 4–7 января/);
 assert.match(groups[0].details[1],/6–7 января/);
 const warning=issuesHtml([impact],short.sources);
 assert.match(warning,/6–7 января/);
 assert.doesNotMatch(warning,/2035-01-06/);
 assert.deepEqual(covered(short),[true,true,false]);
 const cancellation=short.sources.service_tasks.find(l=>l.stay_followup_json).task_id;
 const listed=(m,options)=>preparationRows(m,options).some(t=>t.id===cancellation);
 assert(listed(short));
 assert(listed(short,{mode:'linked_day',day:date(6)}));
 assert(!listed(short,{mode:'linked_day',day:date(7)}));
 assert(!listed(short,{mode:'scheduled_day',day:date(6)}));
 f.write([choose(ids.normal.option)]);
 const restored=f.model();
 assert.deepEqual(covered(restored),[true,true,true]);
 assert(!listed(restored));
 assert(!listed(restored,{mode:'linked_day',day:date(6)}));
 assert.deepEqual(restored.sources.services,original.sources.services);
});
// Reproduce a pending request persisted before the two-outcome editor.
function legacySent(f,id){
 run(f.db,"UPDATE planning_items SET state='in_progress' WHERE id=?",id);
 run(f.db,"UPDATE planning_service_tasks SET stay_followup_json=json_set(stay_followup_json,'$.sent',json_extract(stay_followup_json,'$.nights')) WHERE task_id=?",id);
}
test('one cancellation covering several nights follows their start days and retains the sent dates',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),stay=()=>f.row('placements',ids.hotel.placement);
 const plan=end=>stayPlan(f.model(),stay(),{...segment,end:date(end),segment:{...segment,end:stay().date_end}});
 f.write(plan(5).commands);
 const id=f.model().sources.service_tasks.find(l=>l.stay_followup_json).task_id;
 const counts=()=>[4,5,6,7].map(n=>preparationRows(f.model(),{mode:'linked_day',day:date(n)}).filter(t=>t.id===id).length);
 assert.deepEqual(counts(),[0,1,1,0]);
 const html=detail(f.model(),'item',id,true).html;
 assert.match(html,/Отмена подтверждена[\s\S]*Отменить не удалось/);
 assert.doesNotMatch(html,/Отметить отправку|:sent|Состояние задачи/);
 assert.throws(()=>f.preview([f.change('items',id,'set_task_state',{state:'in_progress'})]),/результат отмены/);
 legacySent(f,id);
 f.write(plan(7).commands);
 assert.deepEqual(counts(),[0,1,1,0]);
 f.write([f.change('items',id,'set_task_state',{state:'done',stay_outcome:'impossible'})]);
 assert.deepEqual(counts(),[0,0,0,0]);
});
test('shortening a planned stay preserves supplier dates and restores coverage after reload',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f);
 const plan=end=>stayPlan(f.model(),f.row('placements',ids.hotel.placement),{start:date(4),end:date(end),segment:{start:date(4),end:f.row('placements',ids.hotel.placement).date_end}});
 const short=plan(6);assert.deepEqual(short.blocking,[]);assert.match(short.messages,/Бронь на эти ночи больше не нужна/);f.write(short.commands);
 assert.equal(f.row('services',ids.hotelService.service).date_end,date(7));
 const link=f.model().sources.service_tasks.find(l=>l.stay_followup_json);assert(link);
 assert.equal(f.row('items',link.task_id).state,'open');
 assert.deepEqual(JSON.parse(link.stay_followup_json).nights,[date(6)]);
 f.write(plan(7).commands);assert.equal(f.row('items',link.task_id).state,'done');
 assert.equal(f.model().derived.housing_coverage.filter(n=>n.placement_id===ids.hotel.placement).length,3);
 assert.equal(f.model().sources.service_tasks.filter(l=>l.stay_followup_json).length,1);
});
test('restoring a shared checkout previews only the returned night in a stay with a later break',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),decision=ids.decision.decision;
 const shorten=stayPlan(f.model(),f.row('placements',ids.hotel.placement),{...segment,end:date(6),segment});
 f.write(shorten.commands);
 const follow=f.model().sources.service_tasks.find(l=>l.stay_followup_json);
 assert.equal(f.row('items',follow.task_id).state,'open');
 const added=f.write([
  f.change('decisions',decision,'add_option',{key:'late',decision_id:decision,data:{label:'Уехать 8 января',sort_order:2}}),
  {key:'lateHotel',type:'add_variant_placement',item_id:ids.hotel.item,expected_version:f.row('items',ids.hotel.item).version,
   option_id:ref('late','option'),source_placement_id:ids.hotel.placement},
  {key:'lateDates',type:'upsert_placement',id:ref('lateHotel','placement'),expected_version:1,data:stayDateFields([date(4),date(5),date(7)])}
 ]).lateHotel.placement;
 const window=()=>choiceRanges(f.model().sources).find(c=>c.decision.id===decision).range;
 const before=window();
 const returned=stayPlan(f.model(),f.row('placements',added),{...segment,segment:{...segment,end:date(6)},all:true});
 assert.deepEqual(returned.blocking,[]);
 assert.match(returned.messages,/Во всех вариантах/);
 assert.match(returned.messages,/Бронь есть на эти ночи/);
 assert.match(returned.messages,/6–7 января/);
 assert.doesNotMatch(returned.messages,/Войдут во все варианты|Нужна бронь на новые ночи|7–8 января/);
 f.write(returned.commands);
 assert.deepEqual(window(),before);
 const model=f.model(),root=model.sources.scopes.find(scope=>!scope.parent_scope_id);
 const rows=new Map(routeDayGroups(model,root.id,{focusDay:date(4),state:''})).get(date(4));
 for(const visit of [ids.lunch,ids.walk,ids.tower])assert(rows.some(entry=>entry.row.id===visit.placement));
 assert.deepEqual(plannedNights(f.row('placements',added)),[date(4),date(5),date(6),date(7)]);
 assert.deepEqual(model.derived.housing_coverage.filter(n=>n.placement_id===ids.hotel.placement).map(n=>n.night),[date(4),date(5),date(6)]);
 assert.equal(f.row('items',follow.task_id).state,'done');
 const extra=stayPlan(model,f.row('placements',ids.hotel.placement),{...segment,end:date(8),segment});
 assert.deepEqual(extra.blocking,[]);
 assert.match(extra.messages,/Нужна бронь на новые ночи[\s\S]*7–8 января/);
});
test('stay preview groups identical changes by variant and also shows a changed night inside an unchanged span',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),decision=ids.decision.decision;
 const late=f.write([
  f.change('placements',ids.alternative.placement,'upsert_placement',{key:'early',data:{date_end:date(7)}}),
  f.change('decisions',decision,'add_option',{key:'late',decision_id:decision,data:{label:'Уехать 8 января',sort_order:2}}),
  {key:'lateHotel',type:'add_variant_placement',item_id:ids.hotel.item,expected_version:f.row('items',ids.hotel.item).version,
   option_id:ref('late','option'),source_placement_id:ids.hotel.placement},
  {key:'lateDates',type:'upsert_placement',id:ref('lateHotel','placement'),expected_version:1,data:{date_end:date(8)}}
 ]).lateHotel.placement;
 const model=f.model();
 const plan=stayPlan(model,f.row('placements',ids.hotel.placement),{...segment,end:date(6),segment,all:true});
 const {preview}=f.preview(plan.commands);
 assert.equal(preview.can_apply,true);
 const {html,stayDatePlacements}=changeSummary(preview,model.sources);
 assert.equal((html.match(/<article class="route-shift">/g)||[]).length,1);
 assert.match(html,/Варианты 1 и 2/);
 assert.match(html,/Вариант 3[\s\S]*4 янв\. — 6 янв\., 7 янв\. — 8 янв\./);
 assert.deepEqual(stayDatePlacements,new Set([ids.hotel.placement,ids.alternative.placement,late]));
 assert.deepEqual(preview.route_impact.bookings.flatMap(b=>b.lost_nights),[date(6)]);
});
test('a confirmed partial cancellation stays cancelled when the plan comes back',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),p=()=>f.row('placements',ids.hotel.placement);
 f.write(stayPlan(f.model(),p(),{...segment,end:date(6),segment}).commands);
 const task=f.model().sources.service_tasks.find(l=>l.stay_followup_json).task_id;
 legacySent(f,task);
 const returned=stayPlan(f.model(),p(),{...segment,segment:{...segment,end:date(6)}});
 assert.match(returned.messages,/Нужна проверка[\s\S]*6–7 января/);
 assert.doesNotMatch(returned.messages,/Бронь есть на эти ночи|Нужна бронь на новые ночи/);
 f.write(returned.commands);
 assert.equal(f.row('items',task).state,'in_progress');
 assert(!f.model().derived.housing_coverage.some(c=>c.night===date(6)));
 const wait=f.model().derived.needs.find(n=>n.id===ids.hotelNeed.need).targets[0];
 assert.equal(wait.units.find(u=>u.night===date(6)).status,'unknown');
 f.write([f.change('items',task,'set_task_state',{state:'done',stay_outcome:'cancelled'})]);
 assert.deepEqual(bookedNights(f.row('services',ids.hotelService.service)),[date(4),date(5)]);
 assert(!f.model().derived.housing_coverage.some(c=>c.night===date(6)));
});
test('adding disjoint nights to a variant keeps one stay and recomputes check-in and checkout',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f);
 const variant=f.write([{key:'third',...f.change('decisions',ids.decision.decision,'add_option',{decision_id:ids.decision.decision,data:{label:'Ещё один вариант',sort_order:2}})}]).change;
 const source=f.row('placements',ids.hotel.placement);
 const copy=(start,end)=>stayPlan(f.model(),source,{start:date(start),end:date(end),segment,mode:'copy',selected:new Set([variant.option])});
 const first=copy(4,5);assert.deepEqual(first.blocking,[]);f.write(first.commands);
 f.write(copy(6,7).commands);
 const target=()=>f.model().sources.placements.find(q=>q.item_id===ids.hotel.item&&q.scope_id===variant.scope);
 assert.deepEqual(plannedNights(target()),[date(4),date(6)]);
 assert.deepEqual(stayDays(target()).map(r=>r.stayPhase),['Заселение','Выезд','Заселение','Выезд']);
 f.write(copy(5,6).commands);
 assert.deepEqual(stayDays(target()).map(r=>r.stayPhase),['Заселение','Проживание','Проживание','Выезд']);
 assert.equal(f.model().sources.bookings.filter(b=>b.id===ids.hotelBooking.booking).length,1);
});
test('housing shares daytime with visits; an occupied night locks an entire copy target',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f);
 f.write([{key:'other',type:'create_item',scope_id:ids.early.scope,data:{kind:'stay',title:'Другой отель'}},
 {key:'dates',type:'upsert_placement',id:ref('other','placement'),expected_version:1,data:{precision:'day',date_start:date(6),date_end:date(7),start_timezone:'Asia/Taipei',end_timezone:'Asia/Taipei'}}]);
 const plan=stayPlan(f.model(),f.row('placements',ids.hotel.placement),{...segment,segment,mode:'copy'});
 assert.match(plan.controls,/Другой отель/);assert.equal(plan.available.length,0);assert(plan.blocking.length);
 const empty=placementCard(f.model(),f.row('placements',ids.walk.placement));assert.match(empty,/Подготовка не требуется/);assert.doesNotMatch(empty,/0 из 0|Утверждено|Предварительно/);
 const html=routeHtml(f.model(),{focusDay:date(4),allowed:true});assert.match(html,/data-stay-day="2035-01-07"/);
});

test('one checkbox covers both hotel changes while an unrelated warning still requires consent',()=>{
 const hotel=(id,start,end)=>({id,item_id:id,date_start:date(start),date_end:date(end)});
 const s={items:[{id:'p',title:'Парк'},{id:'r',title:'Река'}],placements:[hotel('p',6,9),hotel('r',9,11)],
  services:[{...hotel('a',6,8),booking_id:'one'},{...hotel('b',8,11),booking_id:'two'},{...hotel('c',6,8),booking_id:'two'}]};
 const warning=(key,placement_id,source_id)=>({key,code:'PIN_MISMATCH',values:{constraint:{placement_id,source_id,stay:true,kind:'date_range',type:'service'}}});
 const issues=[warning('river','r','b'),{key:'other',code:'PIN_MISMATCH'},warning('park','p','a')];
 const groups=keys=>acknowledgementGroups({issues,allowed_acknowledgements:keys},s);
 const [pair,other]=groups(['river','other','park']);
 assert.deepEqual(pair,{keys:['river','park'],details:['Парк · По плану 6–9 января, по брони 6–8 января','Река · По плану 9–11 января, по брони 8–11 января'],label:'Учитываю изменения по обеим броням'});
 assert.deepEqual(other.keys,['other']);
 assert.deepEqual(groups(['river','other']).map(g=>g.keys),[['river'],['other']]);
 issues.push(warning('same','p','c'));
 assert.deepEqual(groups(['river','same']).map(g=>g.keys),[['river'],['same']]);
 issues.push({key:'release',code:'ROUTE_BOOKING_IMPACT',values:{booking_id:'two',service_id:'b',lost_nights:[date(8)]}});
 assert.deepEqual(groups(['release','same']).map(g=>g.keys),[['release'],['same']]);
 assert.deepEqual(groups(['release','other','river']).map(g=>g.keys),[['other'],['river','release']]);
 assert.deepEqual(groups(['release','park','other','river']).map(g=>g.keys),[['park','river','release'],['other']]);
});
test('checkout can meet a daytime choice, but extending across it shows the actual windows in order',async t=>{
 const f=await routeFixture(t),ids=extendedStayScenario(f);
 const park=f.row('placements',ids.parkHotel.placement);
 const plan=(start,end,opts={})=>stayPlan(f.model(),park,{start:date(start),end:date(end),segment:{start:date(14),end:date(17)},...opts});
 const edge=plan(14,21,{replace:true});
 assert.deepEqual(edge.blocking,[]);
 assert.equal(f.preview(edge.commands).preview.can_apply,true);
 for(const result of [plan(14,22),plan(23,24)]){
  assert.deepEqual(result.commands,[]);
  assert.match(result.messages.replace(/<[^>]+>/g,''),/14–17 января[\s\S]*Где остановиться[\s\S]*21 января · 10:00–13:00[\s\S]*Маршрут последнего дня/);
  assert.doesNotMatch(result.messages,/21–22 января/);
 }
 const conflict=plan(14,22,{commonEnd:true});
 assert.deepEqual(conflict.commands,[]);
 assert.match(conflict.messages,/18–22 января[\s\S]*Отель у реки/);
 assert.doesNotMatch(conflict.messages,/В общей ленте|два выбора/);
 assert.equal(conflict.replaceKey,null);
 assert.equal(plan(14,17,{end:''}).invalid,'Укажите дату выезда');
});
test('an extension can remain common or replace only the selected nights with one supplier record',async t=>{
 const f=await routeFixture(t),ids=extendedStayScenario(f);
 const source=()=>f.row('placements',ids.parkHotel.placement);
 const options={start:date(14),end:date(19),segment:{start:date(14),end:date(17)}};
 const plan=opts=>stayPlan(f.model(),source(),{...options,...opts});
 assert(plan({commonEnd:true}).blocking.length);assert(plan({}).blocking.length);
 const accepted=plan({replace:true});assert.deepEqual(accepted.blocking,[]);assert.match(accepted.messages,/Обед у реки/);
 const preview=f.preview(accepted.commands);
 assert(preview.preview.can_apply);
 f.apply(preview);
 const m=f.model(),river=m.sources.placements.filter(p=>p.item_id===ids.riverHotel.item&&p.participation==='included');
 const mismatch=preview.preview.issues.find(i=>i.code==='PIN_MISMATCH'&&preview.preview.allowed_acknowledgements.includes(i.key));
 assert.equal(acknowledgementGroups(preview.preview,m.sources).find(g=>g.keys.includes(mismatch.key)).label,'Отель у реки · По плану 19–23 января, по брони 18–23 января');
 assert.match(issuesHtml([mismatch],m.sources),/Даты проживания отличаются от дат брони/);
 const missing=preview.preview.issues.find(i=>i.code==='NEED_MISSING'&&i.refs.need_id===ids.parkHotelNeed.need);
 const warning=issuesHtml([missing],m.sources);
 assert.match(warning,/Нужна бронь[\s\S]*Подготовка[\s\S]*Отель у парка/);
 assert.equal(warning.split('Отель у парка').length,2);
 const impact=preview.preview.route_impact.bookings.find(b=>b.service_id===ids.riverService.service);
 assert.equal(bookingImpactText(impact,m.sources),'Проживание у реки · Бронь на 18–19 января больше не нужна');
 const {html}=changeSummary(preview.preview,m.sources);
 assert.match(html,/<h4>Отель у парка<\/h4>[\s\S]*<h4>Отель у реки<\/h4>/);
 assert.equal(river.length,3);
 assert.deepEqual(plannedNights(river.find(p=>p.scope_id===ids.stayChoiceA.scope)),[date(19),date(20),date(21),date(22)]);
 assert(river.filter(p=>p.scope_id!==ids.stayChoiceA.scope).every(p=>plannedNights(p).includes(date(18))));
 assert.equal(f.row('services',ids.riverService.service).date_start,date(18));
 const follow=m.sources.service_tasks.find(l=>l.service_id===ids.riverService.service&&l.stay_followup_json);assert.deepEqual(JSON.parse(follow.stay_followup_json).nights,[date(18)]);
 f.write([f.change('decisions',ids.stayChoice.decision,'choose_working',{option_id:ids.stayChoiceB.option})]);
 assert.equal(f.row('items',follow.task_id).state,'done');
});
test('stay preview sorts by resulting check-in and uses the old check-in for removed stays',async t=>{
 const f=await routeFixture(t),ids=extendedStayScenario(f);
 const park=f.row('placements',ids.parkHotel.placement);
 const river=f.row('placements',ids.riverHotel.placement);
 const {preview}=f.preview([
  f.change('placements',park.id,'upsert_placement',{key:'movePark',data:stayDateFields([date(19),date(20)])}),
  f.change('placements',river.id,'archive_placement',{key:'removeRiver'})
 ]);
 const {html}=changeSummary(preview,f.model().sources);
 assert.match(html,/<h4>Отель у реки<\/h4>[\s\S]*Жильё убрано из варианта[\s\S]*<h4>Отель у парка<\/h4>/);
});
test('extending a free night into the main timeline keeps the original choice bounds',async t=>{
 const f=await routeFixture(t),ids=extendedStayScenario(f),source=f.row('placements',ids.parkHotel.placement);
 const plan=stayPlan(f.model(),source,{start:date(14),end:date(18),segment:{start:date(14),end:date(17)},commonEnd:true});
 assert.deepEqual(plan.blocking,[]);f.write(plan.commands);
 const m=f.model(),others=m.sources.placements.filter(p=>p.item_id===ids.parkHotel.item&&p.id!==source.id);
 assert.equal(others.length,2);assert(others.every(q=>JSON.stringify(plannedNights(q))===JSON.stringify([date(17)])));
 const bad=stayPlan(m,f.row('placements',source.id),{start:date(14),end:date(22),segment:{start:date(14),end:date(18)}});
 assert(bad.blocking.some(x=>x.includes('выбор')));
 assert.equal(bad.blocking.length,1);assert.doesNotMatch(bad.controls,/name="replace"/);
});

test('a new option inherits exactly the nights shared by all prior options',async t=>{
 const f=await routeFixture(t),ids=extendedStayScenario(f),p=f.row('placements',ids.parkHotel.placement);
 f.write(stayPlan(f.model(),p,{start:date(14),end:date(18),segment:{start:date(14),end:date(17)},commonEnd:true}).commands);
 const added=f.write(addRouteOptionCommands(f.model().sources,ids.stayChoice.decision)).newoption;
 const inherited=f.model().sources.placements.filter(q=>q.scope_id===added.scope);
 assert.deepEqual(inherited.map(q=>[q.item_id,plannedNights(q)]),[[p.item_id,[date(17)]]]);
});
test('a checkout from the main timeline cuts the linked stay in every variant',async t=>{
 const f=await routeFixture(t),ids=extendedStayScenario(f);
 const source=()=>f.row('placements',ids.parkHotel.placement);
 const initial={start:date(14),end:date(17)};
 f.write(stayPlan(f.model(),source(),{start:date(16),end:date(17),segment:initial,mode:'copy',selected:new Set([ids.stayChoiceB.option])}).commands);
 f.write(stayPlan(f.model(),source(),{...initial,end:date(18),segment:initial,commonEnd:true}).commands);
 const shorten=(end,fromCommon=true)=>stayPlan(f.model(),source(),{...initial,end:date(end),segment:{...initial,end:date(18)},fromCommon});
 assert.match(shorten(14).invalid,/позже заселения/);
 assert.match(shorten(13).invalid,/позже заселения/);
 const insideVariant=shorten(17,false);
 assert.match(insideVariant.messages,/Войдут во все варианты[\s\S]*Обед у реки/);
 const insidePreview=f.preview(insideVariant.commands).preview;
 assert.deepEqual(insidePreview.changes.filter(c=>c.collection==='placements').map(c=>c.id),[source().id]);
 const plan=shorten(16);
 assert.deepEqual(plan.blocking,[]);
 assert.match(plan.messages,/Ночи будут убраны[\s\S]*16–18 января/);
 assert.match(plan.messages,/Вариант 2 · проживание исчезнет/);
 assert.match(plan.messages,/Вариант 3 · проживание исчезнет/);
 assert.doesNotMatch(plan.messages,/Обед у реки/);
 const result=f.preview(plan.commands);
 assert(result.preview.can_apply);
 const summary=changeSummary(result.preview,f.model().sources);
 assert.match(summary.html,/Вариант 3[\s\S]*Жильё убрано из варианта/);
 f.apply(result);
 const m=f.model(),park=m.sources.placements.filter(p=>p.item_id===ids.parkHotel.item&&p.participation==='included');
 assert.deepEqual(park.map(p=>plannedNights(p)),[[date(14),date(15)]]);
 assert.deepEqual(bookedNights(f.row('services',ids.riverService.service)),[18,19,20,21,22].map(date));
 const root=m.sources.scopes.find(scope=>!scope.parent_scope_id);
 assert(routeDayGroups(m,root.id,{focusDay:date(17)}).some(([,entries])=>entries.some(e=>e.row.item_id===ids.sharedLunch.item)));
});
for(const example of [
 {edge:'checkout',day:18,phase:'Выезд',start:14,end:15,variants:[[16,17],[15,17]],remaining:[[14],[],[15]]},
 {edge:'check-in',day:14,phase:'Заселение',start:17,end:18,variants:[[14,15,16],[14,16]],remaining:[[17],[],[16]]}
])test(`shortening at the common ${example.edge} preserves a disjoint stay at the same hotel`,async t=>{
 const f=await routeFixture(t),ids=extendedStayScenario(f);
 const source=()=>f.row('placements',ids.parkHotel.placement);
 const initial={start:date(14),end:date(17)};
 f.write(stayPlan(f.model(),source(),{...initial,end:date(18),segment:initial,commonEnd:true}).commands);
 const scopes=[ids.stayChoiceA,ids.stayChoiceB,ids.stayChoiceC].map(o=>o.scope);
 const placements=()=>{
  const rows=f.model().sources.placements;
  return scopes.map(scope=>rows.find(p=>p.item_id===ids.parkHotel.item&&p.scope_id===scope&&p.participation==='included'));
 };
 if(example.edge==='check-in')f.write([f.change('placements',ids.streetHotel.placement,'set_participation',{participation:'excluded'})]);
 const variants=placements().slice(1);
 f.write(example.variants.map((days,i)=>f.change('placements',variants[i].id,'upsert_placement',{
  key:'dates'+i,data:stayDateFields(days.map(date))
 })));
 const model=f.model(),root=model.sources.scopes.find(scope=>!scope.parent_scope_id),commonDay=date(example.day);
 assert(routeDayGroups(model,root.id,{focusDay:commonDay}).some(([,entries])=>entries.some(e=>
  e.row.id===source().id&&e.date===commonDay&&e.stayPhase===example.phase)));
 const plan=stayPlan(model,source(),{
  start:date(example.start),end:date(example.end),segment:{...initial,end:date(18)},fromCommon:true,commonDay
 });
 assert.deepEqual(plan.blocking,[]);
 assert.doesNotMatch(plan.messages,/Вариант 3 · проживание исчезнет/);
 f.write(plan.commands);
 assert.deepEqual(placements().map(plannedNights),example.remaining.map(days=>days.map(date)));
});
test('extending a linked check-in checks other variants and preserves their checkouts',async t=>{
 const f=await routeFixture(t),ids=extendedStayScenario(f);
 const source=()=>f.row('placements',ids.parkHotel.placement);
 const initial={start:date(14),end:date(17)};
 f.write(stayPlan(f.model(),source(),{...initial,end:date(18),segment:initial,commonEnd:true}).commands);
 const [second,third]=[ids.stayChoiceB,ids.stayChoiceC].map(o=>f.model().sources.placements
  .find(p=>p.item_id===ids.parkHotel.item&&p.scope_id===o.scope));
 f.write([
  f.change('placements',ids.streetHotel.placement,'upsert_placement',{key:'street',data:stayDateFields([date(13)])}),
  f.change('placements',second.id,'upsert_placement',{key:'second',data:stayDateFields([14,15].map(date))}),
  f.change('placements',third.id,'upsert_placement',{key:'third',data:stayDateFields([14,15,16].map(date))})
 ]);
 const plan=()=>stayPlan(f.model(),source(),{
  start:date(13),end:date(18),segment:{...initial,end:date(18)},fromCommon:true,commonDay:date(14)
 });
 const blocked=plan();
 assert.deepEqual(blocked.blocking,['Ночи уже заняты в варианте']);
 assert.match(blocked.messages,/13–14 января[\s\S]*Апартаменты на Старой улице[\s\S]*Вариант 2/);
 assert.equal(blocked.commands.length,0);
 f.write([f.change('placements',ids.streetHotel.placement,'set_participation',{participation:'excluded'})]);
 const accepted=plan();
 assert.deepEqual(accepted.blocking,[]);
 assert.match(accepted.messages,/Ночи будут добавлены/);
 f.write(accepted.commands);
 const saved=[source(),f.row('placements',second.id),f.row('placements',third.id)];
 assert.deepEqual(saved.map(p=>[p.date_start,p.date_end]),[18,16,17].map(end=>[date(13),date(end)]));
});
test('a shared hotel edits all options together and reports a conflict in an unselected tab',async t=>{
 const f=await routeFixture(t),ids=extendedStayScenario(f),p=f.row('placements',ids.riverHotel.placement);
 f.write([{key:'hotel',type:'create_item',scope_id:ids.lastChoiceB.scope,data:{kind:'stay',title:'Отель у вокзала'}},
 {key:'dates',type:'upsert_placement',id:ref('hotel','placement'),expected_version:1,data:{precision:'day',date_start:date(23),date_end:date(24),start_timezone:'Asia/Taipei',end_timezone:'Asia/Taipei'}}]);
 const args={start:date(18),end:date(24),segment:{start:date(18),end:date(23)}};
 const together=stayPlan(f.model(),p,{...args,all:true});
 assert(together.commonAcross);assert.match(together.messages,/Отель у вокзала/);assert(together.blocking.length);assert.equal(together.commands.length,0);
 const current=stayPlan(f.model(),p,{...args,viewed:ids.lastChoiceB.option,all:false});
 assert(current.blocking.length);assert.equal(current.marked.size,0);
 const free=stayPlan(f.model(),p,{...args,viewed:ids.lastChoiceA.option,all:false});
 assert.deepEqual(free.blocking,[]);assert.deepEqual([...free.marked],[ids.lastChoiceA.option]);
});
test('a restored stay can occupy an existing and a new option in one save',async t=>{
 const f=await routeFixture(t),ids=extendedStayScenario(f);
 const spare=f.write([{key:'spare',type:'create_item',data:{kind:'stay',title:'Запасной отель'}},
 {key:'hide',type:'set_participation',id:ref('spare','placement'),expected_version:1,participation:'excluded'},
 {key:'dates',type:'upsert_placement',id:ref('spare','placement'),expected_version:1,data:{precision:'day',date_start:date(14),date_end:date(15),start_timezone:'Asia/Taipei',end_timezone:'Asia/Taipei'}}]).spare;
 const p=f.row('placements',spare.placement);
 const plan=stayPlan(f.model(),p,{start:date(14),end:date(15),mode:'restore',add:true});
 assert.deepEqual(plan.blocking,[]);assert.deepEqual(plan.available,[ids.stayChoiceC.option]);
 const saved=f.write(plan.commands);const rows=f.model().sources.placements.filter(q=>q.item_id===spare.item&&q.participation==='included');
 assert.deepEqual(new Set(rows.map(q=>q.scope_id)),new Set([ids.stayChoiceC.scope,saved.newoption.scope]));
});

test('growing a choice by a visit previews only newly included nights of a longer shared hotel',async t=>{
 const f=await routeFixture(t),ids=extendedStayScenario(f);
 const museum=f.row('placements',ids.lastMuseum.placement);
 const changed={...museum,starts_at:'2035-01-19T03:00:00Z',ends_at:'2035-01-19T04:00:00Z',date_start:date(19),date_end:date(19)};
 const preview=routeChoiceContext(f.model(),museum,changed);
 const lodging=preview.newShared.filter(entry=>entry.id===ids.riverHotel.placement);
 assert.deepEqual(lodging.map(row=>row.range),['20–22 января']);
});

test('a later finish adds only the checkout beyond midnight, including a stay shared across different arrival dates',async t=>{
 const f=await routeFixture(t),ids=extendedStayScenario(f);
 const park=f.row('placements',ids.parkHotel.placement);
 const museum=()=>f.row('placements',ids.lastMuseum.placement);
 const slot=(start,end)=>slotInput({precision:'exact',starts_at:date(22)+'T'+start,ends_at:date(23)+'T'+end,start_timezone:'Asia/Taipei'});
 const booking=f.row('services',ids.riverService.service);
 const decisionId=ids.lastChoice.decision;
 f.write(moveRouteCommands(f.model(),museum(),slot('23:00','00:00'),{decisionId}));
 for(const split of [false,true]){
  if(split)f.write(stayPlan(f.model(),park,{start:date(14),end:date(19),segment:{start:date(14),end:date(17)},replace:true}).commands);
  const rows=end=>routeChoiceContext(f.model(),museum(),slot('23:00',end)).newShared.map(r=>[r.range,r.title]);
  assert.deepEqual(rows('00:00'),[]);
  assert.deepEqual(rows('00:01'),[['Выезд 23 января','Отель у реки']]);
 }
 f.write(moveRouteCommands(f.model(),museum(),slot('23:30','00:30'),{decisionId}));
 const root=f.model().sources.scopes.find(scope=>!scope.parent_scope_id);
 for(const {option} of [ids.lastChoiceA,ids.lastChoiceB,ids.lastChoiceC]){
  const entries=routeDayGroups(viewedModel(f.model(),{[decisionId]:option}),root.id,{focusDay:date(23)}).flatMap(([,rows])=>rows);
  const branch=entries.find(e=>e.type==='decision'&&e.row.id===decisionId).branch;
  assert.equal(branch.filter(e=>e.date===date(23)&&e.row.item_id===ids.riverHotel.item&&e.stayPhase==='Выезд'&&e.shared).length,1);
 }
 assert.deepEqual(f.row('services',booking.id),booking);
});

test('growing a neighbouring choice previews a common night from unequal stay variants',async t=>{
 const f=await routeFixture(t),ids=extendedStayScenario(f);
 const park=()=>f.row('placements',ids.parkHotel.placement);
 f.write([f.change('placements',park().id,'upsert_placement',{data:stayDateFields([date(14),date(15)])})]);
 f.write(stayPlan(f.model(),park(),{start:date(14),end:date(19),segment:{start:date(14),end:date(16)},replace:true}).commands);
 const booking=f.row('services',ids.riverService.service),model=f.model();
 const museum=f.row('placements',ids.lastMuseum.placement),choice=ids.lastChoice.decision;
 const time=(day,start,end)=>slotInput({precision:'exact',starts_at:date(day)+'T'+start,ends_at:date(day)+'T'+end,start_timezone:'Asia/Taipei'});
 const moved=time(20,'11:00','12:00');
 const forecast=routeChoiceContext(model,museum,moved);
 assert.deepEqual(forecast.blocking,[]);
 assert.deepEqual(forecast.newShared.map(({title,range})=>[title,range]),[['Отель у реки','21–22 января']]);
 f.write(moveRouteCommands(model,museum,moved,{decisionId:choice}));
 const root=model.sources.scopes.find(scope=>!scope.parent_scope_id);
 const timeline=option=>routeDayGroups(viewedModel(f.model(),{[choice]:option}),root.id,{focusDay:date(21)}).flatMap(([,entries])=>entries);
 const hotel=entry=>entry.row.item_id===ids.riverHotel.item;
 for(const {option} of [ids.lastChoiceA,ids.lastChoiceB,ids.lastChoiceC]){
  const entries=timeline(option);
  const branch=entries.find(entry=>entry.type==='decision'&&entry.row.id===choice).branch;
  assert.deepEqual(branch.filter(hotel).map(({date,shared})=>[date,shared]),[[date(21),true]]);
  assert(entries.some(entry=>hotel(entry)&&entry.date===date(20)));
  assert(entries.some(entry=>hotel(entry)&&entry.date===date(22)));
 }
 const current=f.row('placements',museum.id);
 f.write(moveRouteCommands(f.model(),current,time(21,'12:00','13:00'),{decisionId:choice}));
 const restored=timeline(ids.lastChoiceB.option);
 assert(restored.some(entry=>hotel(entry)&&entry.date===date(21)));
 assert.deepEqual(f.row('services',booking.id),booking);
});

test('a spare stay books only the missing night, with consequences visible before cancellation',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f);
 const choose=option_id=>f.write([f.change('decisions',ids.decision.decision,'choose_working',{option_id,manual_route:true})]);
 choose(ids.early.option);
 const model=f.model(),id=model.sources.service_tasks.find(l=>l.stay_followup_json).task_id;
 const html=detail(model,'item',id,true).html;
 assert.match(html,/Подходит для варианта 1/);
 assert.doesNotMatch(html,/Запрос отправлен|Отметить отправку|Состояние задачи/);
 const proposal=f.preview([f.change('items',id,'set_task_state',{state:'done',stay_outcome:'cancelled'})]);
 f.apply(proposal);
 const current=f.model();
 const summary=changeSummary(proposal.preview,current.sources,model).html;
 assert.match(summary,/Подходит для варианта 1/);
 assert.match(summary,/6–7 января/);
 assert.doesNotMatch(summary,/stay_followup|resolved|nights/);
 const target=current.sources.need_targets.find(l=>variantPurchase(current,l.id)?.p.date_end===date(7));
 const owner=prepareVariantPurchase(current,target.id);
 f.write([...owner.commands,{key:'confirm',type:'set_task_state',id:owner.task_id,expected_version:owner.version,state:'done'}]);
 const after=f.model();
 const extra=after.sources.services.filter(v=>!current.sources.services.some(u=>u.id===v.id));
 assert.deepEqual(extra.map(v=>[v.date_start,v.date_end]),[[date(6),date(7)]]);
 const task=after.sources.service_tasks.find(l=>l.service_id===extra[0].id).task_id;
 assert.match(detail(after,'item',task,true).html,/Подходит для варианта 1/);
 assert.equal(variantPurchase(after,target.id).coverage.status,'satisfied');
 choose(ids.normal.option);
 assert.equal(f.row('items',task).state,'done');
 assert.equal(calendarFacts(f.model(),date(6)).housing,true);
});
