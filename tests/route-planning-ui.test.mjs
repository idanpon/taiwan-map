import test from 'node:test';
import assert from 'node:assert/strict';
import {routeFixture,ref} from './route-ui-fixture.mjs';
import {extendedStayScenario,manualRouteDemoScenario,routeUIScenario} from './route-ui-scenario.mjs';
import {submitRouteChange} from '../public/route-planning-ui.js';
import {routeHtml,placementCard,preparationHtml,excludedList,issuesHtml} from '../public/route-planning-view.js';
import {stayPlan} from '../public/route-stay-editor.js';
import {detail,registry} from '../public/route-planning-details.js';
import {ticketTimeReviewFields,ticketTimeCommands} from '../public/route-ticket-timing.js';
import {attachmentCountLabel,roomCountLabel} from '../public/route-ticket-summary.js';
import {attachmentBindings,attachmentUses,attachmentPreview,createAttachmentEditor,localAttachmentCommands} from '../public/route-attachments.js';
import {viewedModel,calendarFacts,preparationRows,routeDayGroups,slotInput,instantInput,commandVersionTarget,excludedRoutePlacements} from '../public/route-planning-model.js';
import {createItemCommands,editedMetadata,serviceFields,serviceInput,serviceCorrection,constraintValues} from '../public/route-planning-forms.js';
import {preparationOptions} from '../public/route-preparation-options.js';
import {preparationTitle,preparationRelations,preparationPreview} from '../public/route-preparation-view.js';
import {planningPlaceSummary} from '../public/planning-links.js';
import {escapeHtml} from '../public/client-runtime.js';
import {calendarDots} from '../public/planning-calendar-indicators.js';
import {presentChanges,sourceLabels} from '../public/planning-presentation.js';
import {addRouteOptionCommands,moveRouteCommands,newChoiceCommands,routeChoiceContext} from '../public/route-choice-actions.js';
import {createRouteChoiceEditor} from '../public/route-choice-editor.js';
import {isTextEdit,compareItemText,newOptionPreview,routeCompositionSummary,changeSummary,routeChangeFields,routeChangeValue} from '../public/route-change-summary.js';
import {createRouteEditors,durationSlot} from '../public/route-planning-editors.js';
import {groupInput,groupPreview,groupRestriction} from '../public/route-group-shift.js';

test('only plain text edits use a single comparison against the latest item',async t=>{
 const f=await routeFixture(t),id=routeUIScenario(f).lunch.item;
 const edit=data=>f.change('items',id,'edit_item',{data});
 const other=f.users.other;
 f.apply(f.preview([edit({title:'Обед <у парка>',note:'У входа'})],other),other);
 const command=edit({title:'Обед & прогулка',note:''});
 assert.ok(isTextEdit([command]));
 assert.ok(!isTextEdit([command,command]));
 assert.ok(!isTextEdit([edit({title:'План',priority:2})]));
 assert.ok(!isTextEdit([{...command,type:'create_item'}]));
 const {preview}=f.preview([command]);
 const changes=presentChanges(preview.changes,f.model().sources);
 const html=compareItemText(changes);
 assert.match(html,/Сейчас в плане[\s\S]*Обед &lt;у парка&gt;[\s\S]*Ваш вариант[\s\S]*Обед &amp; прогулка/);
 assert.match(html,/Заметка участников[\s\S]*У входа[\s\S]*Удалить текст/);
 assert.equal(compareItemText([...changes,...changes]),'');
 assert.equal(compareItemText([{...changes[0],fields:['title','state']}]),'');
 assert.equal(f.row('items',id).title,'Обед <у парка>');
});

test('a lost apply response reads one receipt without creating or applying a second draft',async t=>{
 const f=await routeFixture(t),title='Обед у парка';
 const draft=f.preview([{type:'create_item',key:'lunch',data:{kind:'visit',title}}]);
 draft.idempotency_key='lost-response-'+draft.id;
 const calls=[];
 const api=async(path,{method='GET',body}={})=>{
  calls.push(method);
  const {status,data}=await f.call(path,method,body&&JSON.parse(body));
  assert.equal(status,200);
  if(method==='POST')throw new TypeError('Failed to fetch');
  return data;
 };
 const saved=await submitRouteChange(api,draft,draft.preview.allowed_acknowledgements);
 assert.ok(saved.operation_id);
 assert.deepEqual(calls,['POST','GET']);
 assert.equal(f.model().sources.items.filter(i=>i.title===title).length,1);
});

test('missing confirmation stays unresolved and a version conflict never becomes a network retry',async()=>{
 const draft={id:'change',version:2,preview:{fingerprint:'test'},idempotency_key:'one'};
 const calls=[];
 const unavailable=async(path,{method='GET'}={})=>{calls.push(method);throw new TypeError('Load failed');};
 assert.equal(await submitRouteChange(unavailable,draft,[]),null);
 assert.deepEqual(calls,['POST','GET']);
 const stale=async(path,{method='GET'}={})=>{calls.push(method);throw Object.assign(Error('stale'),{status:409});};
 await assert.rejects(submitRouteChange(stale,draft,[]),{status:409});
 assert.deepEqual(calls,['POST','GET','POST']);
});

test('retrying a note preserves another editor’s description and absent controls',async t=>{
 const f=await routeFixture(t),id=manualRouteDemoScenario(f).museumPurchase.item;
 const item=f.row('items',id);
 const data=editedMetadata(item,{title:item.title,description:item.description||'',priority:item.priority,note:'Заметка о билетах'});
 assert.deepEqual(data,{note:'Заметка о билетах'});
 const concurrent=f.preview([f.change('items',id,'edit_item',{data:{description:'Сохранить на телефон'}})],f.users.other);
 f.apply(concurrent,f.users.other);
 f.write([f.change('items',id,'edit_item',{data})]);
 assert.equal(f.row('items',id).description,'Сохранить на телефон');
 assert.equal(f.row('items',id).note,data.note);
 assert.deepEqual(editedMetadata(f.row('items',id),{note:''}),{note:''});
});

test('time constraints only include the requested boundaries, including dates without clocks',()=>{
 const v={starts_at:'2035-01-04T15:00',ends_at:'2035-01-04T16:00',date_start:'2035-01-04',date_end:'2035-01-05',
  start_timezone:'Asia/Taipei',end_timezone:'Asia/Taipei',minutes:'40'};
 const values=(kind,patch)=>constraintValues({...v,constraint_kind:kind,...patch});
 assert.deepEqual(values('fixed_start',{ends_at:'invalid'}),{at:'2035-01-04T07:00:00.000Z',timezone:'Asia/Taipei'});
 for(const key of ['min_duration','max_duration'])assert.deepEqual(values(key,{starts_at:'invalid'}),{minutes:40});
 for(const key of ['fixed_interval','window']){
  assert.equal(values(key).end,'2035-01-04T08:00:00.000Z');
  assert.throws(()=>values(key,{ends_at:v.starts_at}),/позже/);
 }
 assert.deepEqual(values('date_range'),{date_start:v.date_start,date_end:v.date_end,timezone:'Asia/Taipei'});
 assert.match(routeChangeValue('values_json',JSON.stringify(values('min_duration'))),/40 мин/);
 const duration=durationSlot({starts_at:'2035-01-04T15:00:00.000Z',start_timezone:'Asia/Taipei',end_timezone:'Asia/Tokyo'},90);
 assert.equal(duration.date_start,v.date_start);
 assert.equal(duration.date_end,v.date_end);
 assert.equal(duration.starts_at,'2035-01-04T15:00:00.000Z');
 assert.throws(()=>durationSlot(duration,0),/длительность/);
});

test('place roles and time links respect the item, purchase kind and route scope',async t=>{
 const f=await routeFixture(t),ids=manualRouteDemoScenario(f);
 let form;
 const editors=createRouteEditors({getModel:f.model,showForm:(_,html)=>{form=html;}});
 for(const [action,id] of [['link-place',ids.museum.placement],['service-place',ids.museumTicket.service]]){
  await editors.handle(action,id);
  assert.match(form,/value="visit"/);
  assert.match(form,/value="reference"/);
  assert.doesNotMatch(form,/value="(departure|arrival|lodging)"/);
 }
 const hotel=routeUIScenario(f);
 await editors.handle('service-place',hotel.hotelService.service);
 assert.doesNotMatch(form,/value="lodging"/);
 assert.match(form,/value="reference"/);
 await editors.handle('link-place',hotel.hotel.placement);
 assert.match(form,/value="lodging"/);
 await editors.handle('time-link',ids.museum.placement);
 assert.ok(form.includes(ids.gallery.placement)&&form.includes(ids.lunchYongkang.placement));
 assert.ok(!form.includes(ids.workshop.placement)&&!form.includes(ids.museum.placement));
});

test('editing one booking field does not fill in missing policies or overwrite untouched data',()=>{
 const old={terms_json:JSON.stringify({schema_version:1,notes:'Показать паспорт',currency:'TWD'})};
 const v={kind:'stay',title:'Номер',state:'confirmed',validity:'date_range',date_start:'2035-01-04',date_end:'2035-01-07',
  start_timezone:'Asia/Taipei',end_timezone:'Asia/Taipei',terms_notes:'Показать паспорт',change_policy:'unknown',cancellation_policy:'unknown'};
 assert.deepEqual(serviceCorrection(v,old,v),{});
 assert.deepEqual(serviceCorrection({...v,title:'Двухместный'},old,v),{title:'Двухместный'});
 assert.deepEqual(serviceCorrection({...v,terms_notes:''},old,v),{terms:{schema_version:1,currency:'TWD',notes:''}});
 assert.deepEqual(serviceCorrection({...v,date_end:'2035-01-06'},old,v),{date_end:'2035-01-06'});
});

test('an overnight trip shows the date and zone once per timed edge without masking date-only changes',()=>{
 const after={starts_at:'2035-01-11T15:45:00.000Z',ends_at:'2035-01-11T18:55:00.000Z',
  start_timezone:'Asia/Taipei',end_timezone:'Asia/Tokyo',date_start:'2035-01-11',date_end:'2035-01-12'};
 const c={entity:'placements',action:'create',fields:Object.keys(after),after};
 assert.deepEqual(routeChangeFields(c).fields,['starts_at','ends_at']);
 const before={...after,ends_at:null,date_end:'2035-01-11',end_timezone:'Asia/Taipei'};
 assert.deepEqual(routeChangeFields({...c,before,action:'update',fields:['ends_at','date_end','end_timezone']}).fields,['ends_at','date_end','end_timezone']);
 assert.deepEqual(routeChangeFields({...c,after:{...after,date_end:'2035-01-13'}}).fields,['starts_at','ends_at','end_timezone','date_end']);
 assert.deepEqual(routeChangeFields({...c,fields:['date_start','date_end']}).fields,['date_start','date_end']);
 assert.equal(routeChangeValue('end_timezone','Asia/Tokyo'),'Токио');
 assert.equal(routeChangeValue('start_timezone','Asia/Taipei'),'Тайбэй');
});

test('route and assistant show what the exchange changes, without internal ticket snapshots or ids',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),m=f.model(),s=m.sources,p=f.row('placements',ids.tower.placement);
 const slot={starts_at:'2035-01-04T09:20:00.000Z',ends_at:'2035-01-04T10:20:00.000Z'};
 const {tickets}=ticketTimeReviewFields(m,p,slot),id=ids.ticket.service;
 const draft=f.preview(ticketTimeCommands(s,p,slot,tickets,{['ticket_'+id]:'other'}));
 const changes=presentChanges(draft.preview.changes,s),labels=sourceLabels(s);
 const review=changes.find(c=>c.entity==='ticket_reviews'),request=changes.find(c=>c.entity==='reschedule_requests');
 for(const sources of [s,null]){
  const fields=c=>routeChangeFields(c,sources,labels).fields;
  assert.ok(fields(review).includes('fits'));
  assert.ok(!fields(review).some(k=>k.endsWith('_context')));
  assert.equal(routeChangeValue('fits',review.after.fits),'Не подходит');
  assert.equal(routeChangeValue('fits',1),'Подходит');
  assert.ok(!fields(request).includes('sources_json'));
  assert.ok(fields(request).includes('ticket_subjects_json'));
  assert.ok(fields(request).includes('desired_json'));
 }
 assert.equal(routeChangeValue('ticket_subjects_json',request.after.ticket_subjects_json,labels),
  'Смотровая Taipei 101 · Билеты на смотровую');
 assert.match(routeChangeValue('desired_json',request.after.desired_json,labels),/17:20–18:20 · Тайбэй/);
 assert.ok(review.after.route_context&&request.after.sources_json);
 assert.equal(f.row('placements',p.id).starts_at,p.starts_at);
});

test('technical condition changes stay out of details while notes, dates and explicit amounts survive',()=>{
 const make=(after,before)=>routeChangeFields({entity:'services',action:before?'update':'create',after,before,fields:Object.keys(after)}).fields;
 const packed=(notes,ctx)=>({terms_json:JSON.stringify({schema_version:1,notes,route_context:ctx})});
 assert.deepEqual(make(packed(null,'v1')),[]);
 assert.deepEqual(make(packed('Вход по паспорту','v2'),packed('Вход по паспорту','v1')),[]);
 assert.deepEqual(make(packed(null,'v2'),packed('Вход по паспорту','v1')),['terms_json']);
 const text=routeChangeValue('terms_json',packed('Вход по паспорту','internal').terms_json);
 assert.match(text,/Вход по паспорту/);assert.doesNotMatch(text,/internal|schema|route_context/);
 assert.deepEqual(make({date_start:'2035-01-04',date_end:'2035-01-07',capacity_units:2}),['date_start','date_end','capacity_units']);
 const value=routeChangeValue('stay_nights_json',JSON.stringify(['2035-01-04','2035-01-06']));
 assert.match(value,/4–5 января, 6–7 января/);
 assert.deepEqual([1,2,5,21].map(roomCountLabel),['1\u00a0номер','2\u00a0номера','5\u00a0номеров','21\u00a0номер']);
});

test('route details omit empty defaults on creation but keep explicit deletion of a note',()=>{
 const after={kind:'task',title:'Купить билеты',note:'',event_timezone:'Asia/Taipei',fixed_external:0,
  completion_snapshot_json:null,transport_json:null,source_urls:'[]',sort_order:0,archived_at:null};
 const c={entity:'items',action:'create',fields:Object.keys(after),after};
 assert.deepEqual(routeChangeFields(c).fields,['kind','title']);
 assert.deepEqual(routeChangeFields({...c,name:after.title}).fields,['kind']);
 assert.deepEqual(routeChangeFields({...c,action:'update',before:{note:'Текст'},fields:['note']}).fields,['note']);
 assert.equal(routeChangeValue('state','closed'),'Закрыто');
});

test('the variant picker preselects eligible placements, blocks an empty list and preserves explicit replacement',async t=>{
 const fixture=await routeFixture(t);
 const ids=manualRouteDemoScenario(fixture);
 const originalFormData=globalThis.FormData;
 globalThis.FormData=function(form){return Object.entries(form.fields);};
 const originalDocument=Object.getOwnPropertyDescriptor(globalThis,'document');
 Object.defineProperty(globalThis,'document',{configurable:true,value:{activeElement:null}});
 t.after(()=>{
  globalThis.FormData=originalFormData;
  if(originalDocument)Object.defineProperty(globalThis,'document',originalDocument);
  else delete globalThis.document;
 });
 function open(action,placement,{day='2035-01-10',start='11:00',duration='5'}={}){
  const fit={innerHTML:''},tickets={querySelectorAll:()=>[]},submit={},pending={},handlers=new Map(),scopeLabel={};
  const form={fields:{day,start,duration},elements:{},querySelector:selector=>({
   '[type=submit]':submit,'[data-time-pending]':pending,'[data-route-choice-fit]':fit,'[data-route-choice-tickets]':tickets
  })[selector],querySelectorAll:()=>[],addEventListener(type,listener){
   const listeners=handlers.get(type)||[];
   listeners.push(listener);handlers.set(type,listeners);
  }};
  let save,commands;
  const editor=createRouteChoiceEditor({
   getModel:fixture.model,getViewedOption:()=>ids.museums.option,
   showForm(_title,markup,onSave){
    if(markup.includes('name="all_variants"'))form.elements.all_variants={name:'all_variants',checked:true,closest:()=>scopeLabel};
    save=onSave;
    return form;
   },
   stage(staged){commands=staged;}
  });
  assert.equal(editor.handle(action,placement),true);
  const change=target=>handlers.get('change').forEach(listener=>listener({target:{matches:()=>false,...target}}));
  return {
   selected:()=>[...fit.innerHTML.matchAll(/name="target_option" value="([^"]+)" checked/g)].map(match=>match[1]),
   get preview(){return fit.innerHTML;},
   get pending(){return !pending.hidden;},
   get disabled(){return submit.disabled;},
   toggle:(id,checked)=>change({name:'target_option',value:id,checked}),
   create:checked=>change({name:'create_choice',checked}),
   time(start,duration='5'){Object.assign(form.fields,{start,duration});change({name:'start'});},
   single(){form.elements.all_variants.checked=false;change(form.elements.all_variants);},
   addNew(){handlers.get('click').forEach(listener=>listener({
    target:{closest:selector=>selector==='[data-route-action=stage-target-option]'?{}:null},
    stopPropagation(){}
   }));},
   async save(){await save(form);return commands;}
  };
 }
 const ordinary=open('edit-slot',ids.walkOver.placement,{day:'2035-01-11',start:'14:20',duration:'45'});
 assert.equal(ordinary.disabled,true);
 ordinary.time('14:20','40');
 assert.equal(ordinary.disabled,false);
 ordinary.time('14:20','45');
 assert.equal(ordinary.disabled,true);
 const allOptions=[ids.museums.option,ids.workshops.option,ids.localMarket.option];
 const hotels=extendedStayScenario(fixture);
 const park=fixture.row('placements',hotels.parkHotel.placement);
 fixture.write(stayPlan(fixture.model(),park,{start:park.date_start,end:'2035-01-19',segment:{start:park.date_start,end:park.date_end},replace:true}).commands);
 const museum=open('edit-slot',hotels.lastMuseum.placement,{day:'2035-01-17',start:'11:00',duration:'60'});
 assert.equal(museum.selected().length,3);
 museum.time('11:01','60');
 assert.equal(museum.disabled,true);
 assert.match(museum.preview,/Все варианты заняты/);
 assert.equal(museum.preview.split('Обед у реки').length,2);
 assert.doesNotMatch(museum.preview,/Можно выбрать несколько/);
 museum.time('11:','60');
 assert.equal(museum.pending,true);
 assert.equal(museum.disabled,true);
 museum.time('13:00','60');
 assert.equal(museum.pending,false);
 assert.equal(museum.disabled,true);
 assert.match(museum.preview,/Выберите хотя бы один вариант/);
 museum.toggle(hotels.stayChoiceB.option,true);
 assert.equal(museum.disabled,false);
 museum.time('13:00','');
 assert.equal(museum.disabled,true);
 museum.time('13:00','60');
 assert.deepEqual(museum.selected(),[hotels.stayChoiceB.option]);
 const move=open('edit-slot',ids.walkOver.placement);
 assert.deepEqual(move.selected(),allOptions);
 assert.deepEqual((await move.save()).map(command=>command.type),['upsert_placement']);
 move.toggle(ids.localMarket.option,false);
 assert.deepEqual((await move.save()).filter(command=>command.type==='add_variant_placement').map(command=>command.option_id),[ids.workshops.option]);
 move.toggle(ids.museums.option,false);
 move.toggle(ids.workshops.option,false);
 assert.equal(move.disabled,true);
 await assert.rejects(move.save(),/Выберите хотя бы один доступный вариант/);
 move.time('11:01');
 assert.deepEqual(move.selected(),[]);

 const replace=open('edit-slot',ids.tea.placement,{start:'11:55',duration:'45'});
 assert.match(replace.preview,/route-form-preview-controls[\s\S]*name="target_option"[\s\S]*route-form-preview-messages[\s\S]*В отмеченных вариантах заменятся пункты/);
 assert.deepEqual(replace.selected(),[]);
 assert.equal(replace.disabled,true);
 replace.toggle(ids.workshops.option,true);
 assert.equal(replace.disabled,false);
 assert.ok((await replace.save()).some(command=>command.id===ids.lunchYongkang.item));
 replace.toggle(ids.workshops.option,false);
 replace.addNew();
 assert.deepEqual(replace.selected(),['new']);
 assert.equal(replace.disabled,false);
 assert.ok((await replace.save()).some(command=>command.type==='add_option'));

 const split=open('edit-slot',ids.readingPause.placement,{start:'11:27'});
 assert.deepEqual(split.selected(),[]);
 split.single();
 assert.deepEqual(split.selected(),[ids.museums.option]);
 split.toggle(ids.museums.option,false);
 assert.equal(split.disabled,true);
 const splitBusy=open('edit-slot',ids.readingPause.placement,{start:'11:37'});
 splitBusy.single();
 assert.deepEqual(splitBusy.selected(),[]);
 assert.equal(splitBusy.disabled,true);

 fixture.write([fixture.change('placements',ids.walkOver.placement,'set_participation',{participation:'excluded',manual_route:true})]);
 const restore=open('include-placement',ids.walkOver.placement);
 assert.deepEqual(restore.selected(),allOptions);
 assert.deepEqual((await restore.save()).map(command=>command.type),['set_participation','upsert_placement']);
 restore.time('15:30');
 assert.equal(restore.disabled,true);
 assert.match(restore.preview,/Чайная церемония/);
 restore.create(true);
 assert.equal(restore.disabled,false);
 assert.ok((await restore.save()).some(c=>c.type==='create_decision'));
 restore.create(false);
 assert.equal(restore.disabled,true);
 restore.time('17:00');
 assert.equal(restore.disabled,false);

 const model=fixture.model(),walk=fixture.row('placements',ids.walkOver.placement);
 fixture.write(moveRouteCommands(model,walk,slotInput({
  precision:'exact',starts_at:'2035-01-10T11:00',ends_at:'2035-01-10T11:05',
  start_timezone:'Asia/Taipei',end_timezone:'Asia/Taipei'
 }),{restore:true,decisionId:ids.morningChoice.decision,optionIds:[ids.museums.option]}));
 const copy=open('copy-route-placement',ids.walkOver.placement);
 assert.deepEqual(copy.selected(),[ids.workshops.option,ids.localMarket.option]);
 assert.deepEqual((await copy.save()).filter(command=>command.type==='add_variant_placement').map(command=>command.option_id),
  [ids.workshops.option,ids.localMarket.option]);
 copy.time('11:37');
 assert.deepEqual(copy.selected(),[ids.localMarket.option]);
 copy.time('11:00');
 assert.deepEqual(copy.selected(),[ids.localMarket.option]);
});

test('restoring the museum uses the last working time, independent of browsing, edit order and equal timestamps',async t=>{
 const f=await routeFixture(t),ids=manualRouteDemoScenario(f),id=ids.morningChoice.decision;
 const decide=(type,fields)=>f.write([f.change('decisions',id,type,fields)]);
 const choose=option=>decide('choose_working',{option_id:option.option,manual_route:true});
 const museum=async()=>{
  const {data:m}=await f.call('/api/planning?model=3','GET',undefined,'viewer');
  return excludedRoutePlacements(m.sources,m.working).find(p=>p.item_id===ids.museum.item);
 };
 assert.equal(await museum(),undefined);
 viewedModel(f.model(),{[id]:ids.workshops.option});
 choose(ids.localMarket);
 assert.equal(await museum(),undefined);
 decide('accept_decision');
 assert.equal((await museum()).id,ids.museum.placement);
 decide('reopen_decision');
 choose(ids.workshops);
 choose(ids.localMarket);
 decide('accept_decision');
 assert.equal((await museum()).id,ids.museumworkshops.placement);
 const m=f.model();
 const rows=excludedRoutePlacements(m.sources,m.working);
 assert.equal(rows.filter(p=>p.item_id===ids.museum.item).length,1);
 const viewer=excludedList(m.sources,rows.toReversed(),false);
 assert.match(viewer,/Музей изящных искусств[\s\S]*10:30[\s\S]*Гончарная мастерская[\s\S]*Выставка иллюстраций/);
 assert.doesNotMatch(viewer,/include-placement/);
 assert.match(excludedList(m.sources,rows,true),/aria-label="Вернуть в маршрут · Музей изящных искусств"/);
 assert.equal(f.row('services',ids.museumTicket.service).state,'confirmed');
});

test('new choice preview matches saved placements including an archived alternative and an inherited coffee',async t=>{
 const f=await routeFixture(t),ids=manualRouteDemoScenario(f),id=ids.morningChoice.decision;
 const preview=commands=>{
  const p=f.preview(commands);
  assert.equal(p.preview.can_apply,true);
  f.apply(p);
  const s=f.model().sources;
  return newOptionPreview(presentChanges(p.preview.changes,s).reverse(),s);
 };
 const added=preview(addRouteOptionCommands(f.model().sources,id));
 assert.match(added.html,/Вариант 4[\s\S]*Кофе в музейном квартале[^]*Перерыв в музейном квартале/);
 assert.equal(added.html.match(/Во всех вариантах/g).length,2);
 assert.doesNotMatch(added.html,/Обед на Юнкан/);
 assert.doesNotMatch(added.html,/Музей изящных искусств/);
 assert.deepEqual(added.changes,[]);
 f.write([f.change('decisions',id,'accept_decision')]);
 const market=f.row('placements',ids.market.placement);
 const created=preview(moveRouteCommands(f.model(),market,null,{createWith:[ids.museum.placement],restore:true}));
 assert.match(created.html,/Вариант 1 · рабочий[\s\S]*Музей изящных искусств[\s\S]*10:00–11:00[\s\S]*Вариант 2[\s\S]*Рынок Дунмэнь/);
 assert.match(created.html,/из прежних вариантов[\s\S]*10:30–11:00/);
 assert.deepEqual(created.changes,[]);
 assert.equal(f.row('items',ids.museumPurchase.item).state,'done');
 assert.equal(f.row('services',ids.museumTicket.service).state,'confirmed');
});

test('a shared-only working option explains the unused ticket once, without losing the booking confirmation',async t=>{
 const f=await routeFixture(t),ids=manualRouteDemoScenario(f),id=ids.morningChoice.decision;
 const added=f.write(addRouteOptionCommands(f.model().sources,id)).newoption;
 const model=f.model(),titles=[];
 const editor=createRouteChoiceEditor({getModel:()=>model,stage:(commands,title)=>{titles.push(title);return commands;}});
 const commands=editor.handle('working',id+':'+added.option);
 editor.handle('working',ids.overflowChoice.decision+':'+ids.overflowOption2.option);
 assert.deepEqual(titles,['Оставить только общие пункты','Оставить время свободным']);
 const draft=f.preview(commands);
 assert.equal(draft.preview.allowed_acknowledgements.length,1);
 f.apply(draft);
 const s=f.model().sources;
 const {html,bookings,explainedTickets}=changeSummary(draft.preview,s,model);
 assert.deepEqual([...explainedTickets],[ids.museumTicket.service]);
 assert.deepEqual(bookings,[]);
 assert.match(html,/Прежний билет останется действующим[^]*Подходит для варианта 1/);
 assert.equal(html.match(/Вход в Музей изящных искусств/g).length,1);
 assert.doesNotMatch(html,/Билет останется в реестре/);
 assert.equal(f.row('services',ids.museumTicket.service).state,'confirmed');
});

test('removing a copied visit names the source tab and keeps the visit in its destination',async t=>{
 const f=await routeFixture(t),ids=manualRouteDemoScenario(f);
 const original=ids.workshop.placement;
 const commands=moveRouteCommands(f.model(),f.row('placements',original),null,{
  copy:true,decisionId:ids.morningChoice.decision,optionIds:[ids.localMarket.option]});
 f.write(commands);
 const editor=createRouteChoiceEditor({getModel:f.model,stage:(changes,title)=>{
  assert.equal(title,'Убрать из варианта 2');
  f.write(changes);
 }});
 editor.handle('remove-route-placement',original);
 const included=f.model().sources.placements.filter(p=>!p.archived_at&&p.item_id===ids.workshop.item&&p.participation==='included');
 assert.deepEqual(included.map(p=>p.scope_id),[ids.localMarket.scope]);
});

test('choice composition distinguishes a shared-only branch and sorts the other visits by start',async t=>{
 const f=await routeFixture(t),ids=manualRouteDemoScenario(f),id=ids.morningChoice.decision;
 f.write(addRouteOptionCommands(f.model().sources,id));
 const model=f.model(),s=model.sources;
 s.placements.sort((a,b)=>(b.starts_at||'').localeCompare(a.starts_at||''));
 let html;
 const editor=createRouteChoiceEditor({getModel:()=>model,show:(_,text)=>{html=text;}});
 editor.handle('route-composition',id);
 assert.match(html,/Вариант 2[^]*Музей изящных искусств, Гончарная мастерская/);
 assert.match(html,/Вариант 4[^]*Только общие пункты/);
 editor.handle('route-composition',ids.overflowChoice.decision);
 assert.match(html,/Вариант 2<[^]*?Пока пусто/);
 const cmd=f.change('decisions',id,'choose_working',{option_id:ids.workshops.option,manual_route:true});
 f.write([cmd]);
 const preview=routeCompositionSummary(cmd,s,f.model().sources);
 assert.match(preview,/Музей изящных искусств[^]*Кофе в музейном квартале[^]*Перерыв в музейном квартале[^]*Гончарная мастерская/);
 assert.equal(preview.match(/Во всех вариантах/g).length,2);
 assert.doesNotMatch(preview,/Выставка иллюстраций|Обед на Юнкан/);
 const working=f.model().sources,accept=f.change('decisions',id,'accept_decision');
 f.write([accept]);
 const final=routeCompositionSummary(accept,working,f.model().sources);
 assert.match(final,/В общей ленте[^]*Кофе в музейном квартале[^]*Перерыв в музейном квартале[^]*Гончарная мастерская/);
 assert.doesNotMatch(final,/Во всех вариантах|Обед на Юнкан/);
});

test('choice preview includes a shared checkout without the rest of the hotel stay',async t=>{
 const f=await routeFixture(t),ids=extendedStayScenario(f),id=ids.lastChoice.decision;
 const s=f.model().sources;
 const walk=s.placements.find(p=>p.id===ids.firstWalk.placement);
 Object.assign(walk,{starts_at:'2035-01-22T13:00:00.000Z',ends_at:'2035-01-22T14:00:00.000Z',
  date_start:'2035-01-22',date_end:'2035-01-22'});
 const museum=s.placements.find(p=>p.id===ids.lastMuseum.placement);
 Object.assign(museum,{starts_at:'2035-01-22T15:15:00.000Z',ends_at:'2035-01-22T16:30:00.000Z',
  date_start:'2035-01-22',date_end:'2035-01-23'});
 const preview=routeCompositionSummary({type:'choose_working',id},s,s);
 assert.match(preview,/Отель у реки[^]*Выезд 23 января[^]*Во всех вариантах/);
 assert.equal(preview.match(/Отель у реки/g).length,1);
 assert.doesNotMatch(preview,/18 янв/);
});

test('the demo saves the real choice commands through preview, apply and a fresh route read',async t=>{
 const f=await routeFixture(t);
 routeUIScenario(f);
 const ids=manualRouteDemoScenario(f);
 const base='/api/planning/changesets',current=async()=>{
  const response=await f.call('/api/planning?model=3');
  assert.equal(response.status,200);
  return response.data;
 };
 const preview=async commands=>{
  const draft=await f.call(base,'POST',{version:3,commands});
  assert.equal(draft.status,201,JSON.stringify(draft.data));
  return f.call(base+'/'+draft.data.id+'/preview','POST',{version:draft.data.version});
 };
 const apply=async commands=>{
  const response=await preview(commands);
  assert.equal(response.status,200,JSON.stringify(response.data));
  const draft=response.data;
  assert(draft.preview.can_apply,JSON.stringify(draft.preview.issues));
  const receipt=await f.call(base+'/'+draft.id+'/apply','POST',{
   version:draft.version,fingerprint:draft.preview.fingerprint,idempotency_key:'api-'+draft.id,acknowledgements:draft.preview.allowed_acknowledgements
  });
  assert.equal(receipt.status,200,JSON.stringify(receipt.data));
  return draft.preview.resolved_ids;
 };
 const placement=(model,id)=>model.sources.placements.find(p=>p.id===id);
 const data=(day,start,end)=>slotInput({
  precision:'exact',starts_at:`2035-01-${day}T${start}`,ends_at:`2035-01-${day}T${end}`,
  start_timezone:'Asia/Taipei',end_timezone:'Asia/Taipei'
 });
 let model=await current();
 const created=await apply(newChoiceCommands(model,placement(model,ids.walkOver.placement)));
 assert.equal((await current()).sources.decisions.find(d=>d.id===created.decision.decision).working_option_id,created.one.option);
 model=await current();
 const pause=placement(model,ids.readingPause.placement),newPause=data('10','11:28','11:33');
 await apply(moveRouteCommands(model,pause,newPause,{
  decisionId:ids.morningChoice.decision,optionIds:[ids.museums.option],sharedOptionIds:[ids.workshops.option,ids.localMarket.option]
 }));
 model=await current();
 assert.equal(placement(model,pause.id).starts_at,newPause.starts_at);
 const unchangedPause=model.sources.placements.filter(p=>p.item_id===pause.item_id&&p.id!==pause.id);
 assert.equal(unchangedPause.length,2);
 assert(unchangedPause.every(p=>p.starts_at===pause.starts_at&&p.ends_at===pause.ends_at));
 const tea=placement(model,ids.tea.placement),noMerge=data('10','11:55','13:30');
 assert.equal(routeChoiceContext(model,tea,noMerge).blocking.length,2);
 const rejected=await preview(moveRouteCommands(model,tea,noMerge));
 assert.equal(rejected.status,422);
 assert.equal(rejected.data.details.code,'ROUTE_MULTIPLE_CHOICES');
 assert.equal(placement(await current(),tea.id).starts_at,tea.starts_at);

 const requested=data('10','11:55','12:40'),context=routeChoiceContext(model,tea,requested);
 assert.deepEqual(context.replacing.map(p=>p.id),[ids.lunchYongkang.placement]);
 assert.equal(context.options.find(option=>option.id===ids.workshops.option).conflict,undefined);
 assert.equal(context.options.find(option=>option.id===ids.museums.option).conflict.id,ids.gallery.placement);
 const moved=await apply(moveRouteCommands(model,tea,requested,{
  decisionId:ids.morningChoice.decision,optionIds:[ids.workshops.option],addOption:true,replace:context.replacing
 }));
 model=await current();
 const optionsFor=(item,model)=>model.sources.placements.filter(p=>p.item_id===item&&p.archived_at==null&&p.participation==='included')
  .map(p=>model.sources.scopes.find(scope=>scope.id===p.scope_id)?.option_id).sort();
 assert.deepEqual(optionsFor(ids.tea.item,model),[ids.workshops.option,moved.newoption.option].sort());
 assert.deepEqual(optionsFor(ids.lunchYongkang.item,model),[ids.museums.option,ids.localMarket.option].sort());
 await apply(moveRouteCommands(model,placement(model,tea.id),data('10','11:50','12:15'),{
  copy:true,decisionId:ids.morningChoice.decision,optionIds:[ids.localMarket.option]
 }));
 model=await current();
 assert.deepEqual(optionsFor(ids.tea.item,model),[ids.workshops.option,ids.localMarket.option,moved.newoption.option].sort());
 const teaCopies=model.sources.placements.filter(p=>p.item_id===tea.item_id);
 const excluded=teaCopies.filter(p=>[ids.workshops.scope,ids.localMarket.scope].includes(p.scope_id));
 await apply(excluded.map((p,index)=>f.change('placements',p.id,'set_participation',{
  key:'exclude'+index,participation:'excluded',manual_route:true
 })));
 model=await current();
 await apply(moveRouteCommands(model,placement(model,tea.id),data('10','11:55','12:10'),{
  restore:true,decisionId:ids.morningChoice.decision,optionIds:[ids.workshops.option,ids.localMarket.option]
 }));
 model=await current();
 assert.deepEqual(optionsFor(ids.tea.item,model),[ids.workshops.option,ids.localMarket.option,moved.newoption.option].sort());
 assert.equal(model.sources.placements.filter(p=>p.item_id===tea.item_id).length,teaCopies.length);
 await apply(moveRouteCommands(model,placement(model,tea.id),data('12','15:20','16:05'),{detach:true}));
 model=await current();
 assert.deepEqual(optionsFor(ids.tea.item,model),[null]);
 assert.equal(placement(model,tea.id).date_start,'2035-01-12');
 const walk=placement(model,ids.walkOver.placement);
 await apply([f.change('placements',walk.id,'set_participation',{participation:'excluded',manual_route:true})]);
 model=await current();
 const commonTime=data('10','11:00','11:05'),common=routeChoiceContext(model,placement(model,walk.id),commonTime,'restore');
 assert.equal(common.target.decision.id,ids.morningChoice.decision);
 assert(common.options.every(o=>!o.conflict));
 await apply(moveRouteCommands(model,placement(model,walk.id),commonTime,{restore:true,decisionId:common.target.decision.id}));
 model=await current();
 assert.deepEqual(optionsFor(ids.walkOver.item,model),[null]);

 const empty=await apply(addRouteOptionCommands(model.sources,ids.morningChoice.decision));
 model=await current();
 assert(optionsFor(ids.coffee.item,model).includes(empty.newoption.option));
 const refusedBlank=await preview([f.change('decisions',ids.morningChoice.decision,'choose_working',{
  option_id:empty.newoption.option,manual_route:true
 })]);
 assert.equal(refusedBlank.data.details.code,'EMPTY_OPTION_CONFIRMATION');
 await apply([f.change('decisions',ids.morningChoice.decision,'accept_decision')]);
 model=await current();
 const workshop=placement(model,ids.workshop.placement),restoredTime=data('10','11:45','12:10');
 const restoreContext=routeChoiceContext(model,workshop,restoredTime,'restore');
 assert.deepEqual(restoreContext.outside.map(p=>p.id),[ids.gallery.placement]);
 assert.equal(restoreContext.target,null);
 const restored=await apply(moveRouteCommands(model,workshop,restoredTime,{
  restore:true,createWith:restoreContext.outside.map(p=>p.id)
 }));
 model=await current();
 assert.deepEqual(optionsFor(ids.workshop.item,model),[restored.two.option]);
 assert.deepEqual(optionsFor(ids.gallery.item,model),[restored.one.option]);
 assert.equal(model.sources.decisions.find(d=>d.id===ids.morningChoice.decision).resolution,'accepted');
});
test('real route cards derive readiness, calendar nights and comparison without changing preparation or facts',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),m=f.model(),before=JSON.stringify(m.sources);
 assert.equal(calendarFacts(m,'2035-01-06').housing,true);
 const view=viewedModel(m,{[ids.decision.decision]:ids.early.option});
 assert.equal(calendarFacts(view,'2035-01-06').housing,false);
 assert.match(detail(view,'placement',ids.alternative.placement,true).html,/Нужна проверка/);
 assert.equal(JSON.stringify(m.sources),before);
 const html=routeHtml(m,{focusDay:'2035-01-04',state:'active',choices:{[ids.decision.decision]:ids.early.option},allowed:true});
 assert.match(html,/data-route-action="working"[^>]*><span>Сделать рабочим/);
 assert.match(html,/Всё готово/);
 assert.match(html,/route-option-viewport/);
 assert.doesNotMatch(html,/data-route-swipe="undefined"/);
 const card=detail(m,'placement',ids.tower.placement,true);assert.match(card.html,/Условия времени/);assert.doesNotMatch(card.html,/Предварительно|Утвердить время/);
 assert.ok(!card.html.includes('data-id="service:'+ids.ticket.service+'"'));
 assert.equal(card.reminder.id,ids.tower.item);
 assert.equal(detail(view,'placement',ids.alternative.placement,true).reminder,null);
 assert.match(detail(m,'placement',ids.hotel.placement,true).html,/Условия времени/);
 for(const [type,id] of [['item',ids.hotelTask.item],['need',ids.hotelNeed.need],['booking',ids.hotelBooking.booking],['service',ids.hotelService.service],['decision',ids.decision.decision],['option',ids.early.option],['deadline',ids.cancelDeadline.link]])assert.doesNotThrow(()=>detail(m,type,id,true));
 assert.doesNotMatch(detail(m,'placement',ids.tower.placement,false).html,/data-route-action="edit-slot"/);
 for(const editor of [false,true]){
  assert.match(detail(m,'placement',ids.tower.placement,editor).html,/Мои напоминания/);
  assert.doesNotMatch(detail(m,'placement',ids.tower.placement,editor,{preview:true}).html,/Мои напоминания|data-route-reminder/);
 }
 assert.equal(preparationRows(m,{state:'active'}).length,1);assert.equal(preparationRows(m,{mode:'linked_day',day:'2035-01-05',state:'active'}).length,1);assert.equal(preparationRows(m,{mode:'scheduled_day',day:'2035-01-05',state:'active'}).length,0);
 assert.match(planningPlaceSummary(m,'taipei-101',escapeHtml),/#placement=/);
});
test('mobile preparation tracks the visible day while the desktop list keeps the selected day',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),m=f.model(),day='2035-01-05',other='2035-01-10';
 m.derived.deadlines.push({task_id:ids.hotelTask.item,local_date:day});
 for(const prepMode of ['linked_day','scheduled_day','trip']){
  for(const [focusDay,visibleDay] of [[day,other],[other,day]]){
   const html=routeHtml(m,{focusDay,visibleDay,prepMode});
   assert.equal(html.match(/Подготовка · (\d+)/)[1],prepMode==='trip'||visibleDay===day?'1':'0');
   assert.equal(html.match(/Подготовка <span>· (\d+)/)[1],prepMode==='trip'||focusDay===day?'1':'0');
  }
 }
});
test('form commands preserve metadata, exact zones and reject DST ambiguity; route completion stays separate from task completion',async t=>{
 const f=await routeFixture(t);const commands=createItemCommands({kind:'visit',title:'New',description:'description',note:'private note',priority:'normal',precision:'exact',starts_at:'2035-01-04T16:00',ends_at:'2035-01-04T17:00',start_timezone:'Asia/Taipei',end_timezone:'Asia/Taipei'});
 const ids=f.write(commands);assert.equal(f.row('placements',ids.new.placement).starts_at,'2035-01-04T08:00:00.000Z');assert.equal(f.row('items',ids.new.item).note,'private note');
 f.write([f.change('items',ids.new.item,'set_route_state',{state:'done'})]);assert.equal(f.row('items',ids.new.item).state,'done');
 assert.throws(()=>instantInput('2030-11-03T01:30','America/New_York'),/дважды/);
 assert.equal(slotInput({precision:'unscheduled'}).starts_at,null);
 const service=serviceInput({kind:'admission',state:'confirmed',title:'Ticket',validity:'exact_start',starts_at:'2035-01-04T16:00',start_timezone:'Asia/Taipei',end_timezone:'Asia/Taipei',unit_type:'person',capacity_units:'2',cancellation_policy:'allowed',change_policy:'unknown',terms_notes:'Keep conditions'});
 f.write([{key:'booking',type:'record_booking',data:{category:'activity'}},{key:'service',type:'add_service',booking_id:{command:'booking',entity:'booking'},data:service}]);
});

test('visit marks retain the route interval and require confirmation only for a real ticket consequence',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),day='2035-01-04';
 const dates=row=>[row.date_start,row.date_end,row.starts_at,row.ends_at];
 const original=dates(f.row('placements',ids.lunch.placement));
 const setState=(entry,state)=>f.preview([f.change('items',entry.item,'set_route_state',{state})]);
 const prep=preparationHtml(f.model(),{state:'active'});
 for(const state of ['cancelled','done','open']){
  const change=setState(ids.lunch,state);
  assert.equal(change.preview.can_apply,true);
  assert.deepEqual(change.preview.allowed_acknowledgements,[]);
  const displayed=presentChanges(change.preview.changes,f.model().sources).find(c=>c.id===ids.lunch.item);
  assert.ok(displayed.fields.includes('state'));
  assert.ok(!displayed.fields.some(field=>['date_start','date_end','starts_at','ends_at'].includes(field)));
  f.apply(change);
  const model=f.model();
  assert.deepEqual(dates(f.row('placements',ids.lunch.placement)),original);
  assert.equal(f.row('items',ids.lunch.item).state,state);
  const html=routeHtml(model,{focusDay:day,today:day,allowed:true});
  assert.ok(html.includes('data-placement="'+ids.lunch.placement+'"'));
  assert.match(html,/<option value="" selected>Все<\/option>/);
  assert.equal(preparationHtml(model,{}),prep);
  const card=placementCard(model,f.row('placements',ids.lunch.placement),{allowed:true});
  assert.match(card,/<article class="route-card route-visit-row"[^>]*><div class="route-visit-clip"><div class="route-visit-track"><div class="route-visit-frame"><button type="button" class="route-card-open"/);
  assert.match(card,/class="route-readiness[^"]*"[^>]*>.*<\/div><div class="route-visit-actions" inert role="group"/);
  assert.equal((card.match(/data-route-action="visit-result"/g)||[]).length,2);
  assert.ok(!card.includes('data-id="'+ids.lunch.placement+':'+state+'"'));
  for(const opts of [{allowed:false},{allowed:true,compact:true}])assert.doesNotMatch(placementCard(model,f.row('placements',ids.lunch.placement),opts),/route-visit-(row|clip|track|frame|actions)/);
 }
 const ticket=setState(ids.tower,'cancelled');
 assert.equal(ticket.preview.can_apply,true);
 assert.ok(ticket.preview.allowed_acknowledgements.length);
 assert.ok(ticket.preview.changes.some(c=>c.collection==='services'&&c.id===ids.ticket.service));
 const scheduled=f.row('placements',ids.tower.placement);
 f.apply(ticket);
 f.apply(setState(ids.tower,'open'));
 assert.deepEqual(dates(f.row('placements',ids.tower.placement)),dates(scheduled));
 assert.equal(f.row('services',ids.ticket.service).state,'confirmed');
 assert.equal(f.row('services',ids.ticket.service).route_disposition,null);
});
test('refresh resolves decision versions separately from item versions and supports indirect edit targets',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),s=f.model().sources;
 assert.deepEqual(commandVersionTarget({type:'choose_working',id:ids.decision.decision,expected_version:1},s),{collection:'decisions',id:ids.decision.decision});
 assert.deepEqual(commandVersionTarget({type:'edit_item',id:ids.decision.decision,expected_version:1},s),{collection:'items',id:ids.decision.decision});
 assert.deepEqual(commandVersionTarget({type:'ensure_preparation',need_id:ids.ticketNeed.need,expected_version:1},s),{collection:'needs',id:ids.ticketNeed.need});
 assert.deepEqual(commandVersionTarget({type:'add_option',decision_id:ids.decision.decision,expected_version:1},s),{collection:'decisions',id:ids.decision.decision});
 assert.equal(commandVersionTarget({type:'upsert_placement',id:{command:'new',entity:'placement'},expected_version:1},s),null);
 assert.equal(commandVersionTarget({type:'edit_need',id:'same',expected_version:1},{items:[{id:'same'}],needs:[{id:'same'}]}),null);
});
test('changing service time mode clears hidden old bounds and holding date',()=>{
 const values={kind:'stay',title:'Hotel',state:'confirmed',validity:'date_range',starts_at:'2035-01-04T12:00',ends_at:'2035-01-07T12:00',date_start:'2035-02-01',date_end:'2035-02-04',hold_expires:'2034-12-31T12:00',start_timezone:'Asia/Taipei',end_timezone:'Asia/Taipei',unit_type:'room'};
 const service=serviceInput(values);assert.equal(service.starts_at,null);assert.equal(service.ends_at,null);assert.equal(service.date_start,'2035-02-01');assert.equal(service.hold_expires_at,null);
});

test('readiness opens the matching context and ticket access deduplicates two attachment bindings',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),booking=ids.booking.booking,service=ids.ticket.service;
 f.write([
  {key:'terms',type:'create_document',data:{kind:'link',title:'Условия входа',external_url:'https://example.test/entry'}},
  {key:'order',type:'attach_document',expected_version:0,document_id:ref('terms','document'),booking_id:booking},
  {key:'ticket',type:'attach_document',expected_version:0,document_id:ref('terms','document'),booking_id:booking,service_id:service}
 ]);
 let model=f.model();
 const ticket=detail(model,'service',service,false).html;
 assert.equal(ticket.match(/href="https:\/\/example\.test\/entry"/g)?.length,1);
 assert.doesNotMatch(ticket,/data-route-action="new-document"/);
 assert.ok(registry(model).includes('data-id="service:'+service+'"'));
 assert.ok(placementCard(model,f.row('placements',ids.tower.placement)).includes('data-id="item:'+ids.ticketTask.item+'"'));

 f.write([f.change('services',service,'set_service_state',{state:'cancelled',reason:'Поставщик отменил вход'})]);
 model=f.model();
 const placement=ids.tower.placement;
 const replacement=f.row('needs',ids.ticketNeed.need).purchase_task_id;
 assert.notEqual(replacement,ids.ticketTask.item);
 assert.ok(placementCard(model,f.row('placements',placement)).includes('data-id="item:'+replacement+'"'));
 const preparation=detail(model,'placement-preparation',placement,false);
 assert.equal(preparation.title,'Taipei 101');
 assert.match(preparation.html,/Купить билет/);
 const conditions=detail(f.model(),'placement',placement,true).html;
 assert.match(conditions,/Подготовка/);
 assert.doesNotMatch(conditions,/Загрузить файл|Добавить файл/);
 assert.ok(conditions.includes('data-id="item:'+replacement+'"'));
 assert.match(conditions,/data-tone="(?:warning|danger)"/);
});

test('an unused ticket shows its route status and keeps links to other records',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f);
 const {service:{service}}=f.write([{
  key:'service',type:'add_service',booking_id:ids.booking.booking,
  data:{kind:'admission',title:'Билет вне плана',state:'confirmed'}
 }]);
 const model=f.model();
 assert.ok(model.derived.issues.some(i=>i.code==='SERVICE_NOT_USED_BY_PLAN'&&i.refs.service_id===service));
 model.derived.issues.push({code:'SERVICE_USE_LIMIT_EXCEEDED',refs:[
  {type:'service',id:service},{type:'need',id:ids.ticketNeed.need}
 ]});
 const html=detail(model,'service',service,false).html;
 assert.match(html,/Вне маршрута/);
 assert.doesNotMatch(html,/Услуга пока не используется в рабочем маршруте/);
 assert.doesNotMatch(html,/<h3>Вложения<\/h3>/);
 assert.match(detail(model,'service',service,true).html,/data-route-action="new-document"/);
 assert.ok(!html.includes('data-id="service:'+service+'"'));
 assert.ok(html.includes('data-id="need:'+ids.ticketNeed.need+'"'));
});

test('a combined order counts only visible shared documents and each ticket counts its own distinct files',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f);
 const bookingId=ids.booking.booking,serviceId=ids.ticket.service;
 const result=f.write([
  {key:'sibling',type:'add_service',booking_id:bookingId,data:{kind:'admission',title:'Другой билет',state:'confirmed'}},
  {key:'common',type:'create_document',data:{kind:'link',title:'Общий билет',external_url:'https://example.test/common'}},
  {key:'orderFile',type:'attach_document',booking_id:bookingId,document_id:ref('common','document'),expected_version:0},
  {key:'duplicate',type:'attach_document',booking_id:bookingId,service_id:serviceId,document_id:ref('common','document'),expected_version:0},
  {key:'map',type:'create_document',data:{kind:'link',title:'Схема входа',external_url:'https://example.test/map'}},
  {key:'personal',type:'attach_document',booking_id:bookingId,service_id:serviceId,document_id:ref('map','document'),expected_version:0}
 ]);
 const m=f.model(),s=m.sources,documentId=result.common.document;
 assert.match(registry(m),/1 общее вложение/);
 const order=detail(m,'booking',bookingId,false).html;
 assert.match(order,/2 вложения/);
 assert.match(order,/1 вложение/);
 assert.equal(order.split('https://example.test/common').length,2);
 assert.doesNotMatch(order,/Схема входа/);
 assert.equal(attachmentCountLabel(s,bookingId,serviceId),'2 вложения');
 assert.equal(attachmentCountLabel(s,bookingId,result.sibling.service),'1 вложение');
 assert.equal(attachmentUses(s,documentId).labels.length,1);
 assert.throws(()=>localAttachmentCommands(s,{bookingId,serviceId,documentId,replacement:result.map.document}),/уже есть/);
 const removal=f.preview(localAttachmentCommands(s,{bookingId,documentId,reason:'Снять общую привязку'}));
 f.apply(removal);
 const after=f.model().sources;
 assert.equal(attachmentCountLabel(after,bookingId,null,{shared:true}),'Общих вложений нет');
 assert.equal(attachmentCountLabel(after,bookingId,serviceId),'2 вложения');
 assert.equal(attachmentCountLabel(after,bookingId,result.sibling.service),'Вложений нет');
 const summary=attachmentPreview({action:'remove-attachment',bookingId,documentId},removal.preview,s,after);
 assert.match(summary,/Где останется прежнее вложение/);
 assert.doesNotMatch(summary.split('Где останется прежнее вложение')[1],/Другой билет/);
});

test('replacement asks for scope only for a shared document and before choosing a source',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),booking=ids.booking.booking,ticket=ids.ticket.service;
 const doc=f.write([
  {key:'link',type:'create_document',data:{kind:'link',title:'Порядок входа',external_url:'https://example.test/entry'}},
  {key:'direct',type:'attach_document',booking_id:booking,service_id:ticket,document_id:ref('link','document'),expected_version:0}
 ]).link.document;
 let html;
 const open=createAttachmentEditor({getModel:f.model,showForm:(_title,markup)=>{html=markup;}});
 const id=booking+':'+ticket+':'+doc;
 open('replace-attachment',id);
 assert.doesNotMatch(html,/name="scope"/);
 assert.match(html,/data-attachment-fields/);
 f.write([{key:'other',type:'attach_document',booking_id:ids.hotelBooking.booking,document_id:doc,expected_version:0}]);
 open('replace-attachment',id);
 assert.match(html,/name="scope"[^>]*><option value="" selected>Выберите область замены<[^]*?Только в этом билете[^]*?Во всех местах[^]*?data-attachment-fields/);
 assert.doesNotMatch(html,/value="(local|all)" selected/);
 open('new-document',booking+':'+ticket);
 assert.doesNotMatch(html,/name="scope"/);
});

test('replacing an inherited attachment in one ticket preserves sibling tickets and other orders',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f);
 const bookingId=ids.booking.booking,serviceId=ids.ticket.service;
 const result=f.write([
  {key:'sibling',type:'add_service',booking_id:bookingId,data:{kind:'admission',title:'Другой билет'}},
  {key:'original',type:'create_document',data:{kind:'link',title:'Общий файл',external_url:'https://example.test/order'}},
  {key:'bookingFile',type:'attach_document',expected_version:0,document_id:ref('original','document'),booking_id:bookingId},
  {key:'otherFile',type:'attach_document',expected_version:0,document_id:ref('original','document'),booking_id:ids.hotelBooking.booking},
  {key:'new',type:'create_document',data:{kind:'link',title:'Другой файл',external_url:'https://example.test/one'}},
  {key:'existing',type:'attach_document',expected_version:0,document_id:ref('new','document'),booking_id:ids.hotelBooking.booking}
 ]);
 const documentId=result.original.document,replacement=result.new.document;
 const build=()=>localAttachmentCommands(f.model().sources,{bookingId,serviceId,documentId,replacement,reason:'Только для этого входа'});
 assert.equal(attachmentUses(f.model().sources,documentId).shared,true);
 const stale=build();
 f.write([{key:'third',type:'add_service',booking_id:bookingId,data:{kind:'admission',title:'Добавленный билет'}}]);
 assert.throws(()=>f.preview(stale),/Состав заказа изменился/);
 const before=f.model().sources,p=f.preview(build());
 f.apply(p);
 const s=f.model().sources;
 const summary=attachmentPreview({action:'replace-attachment',bookingId,serviceId,documentId,existingId:replacement},p.preview,before,s);
 assert.match(summary,/В этом билете/);
 assert.match(summary,/Общий файл.*Другой файл/);
 const [target,retained]=summary.split('Где останется прежнее вложение');
 assert.doesNotMatch(target,/Во всех местах|Другой билет|Добавленный билет/);
 assert.match(retained,/Другой билет/);
 assert.match(retained,/Добавленный билет/);
 assert.deepEqual(attachmentBindings(s,bookingId,serviceId).map(l=>l.document_id),[replacement]);
 assert.deepEqual(attachmentBindings(s,bookingId,result.sibling.service).map(l=>l.document_id),[documentId]);
 assert.ok(attachmentBindings(s,ids.hotelBooking.booking,ids.hotelService.service).some(l=>l.document_id===documentId));
 assert.equal(s.documents.find(doc=>doc.id===documentId).archived_at,null);
});


test('date focus keeps surrounding route groups and shares filters with calendar',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f);
 f.write([
  {key:'last',type:'create_item',data:{kind:'visit',title:'Прогулка в последний день'}},
  {key:'lastDate',type:'upsert_placement',id:ref('last','placement'),expected_version:1,data:{precision:'day',date_start:'2035-01-09',start_timezone:'Asia/Taipei'}},
 ]);
 const m=f.model();
 const root=m.sources.scopes.find(s=>!s.parent_scope_id).id;
 const focusDay='2035-01-06',options={focusDay,today:'2035-01-04',state:''};
 const away=routeDayGroups(m,root,options);
 assert.equal(away.find(([date])=>date==='2035-01-04')[1][0].stayPhase,'Заселение');
 assert.ok(away.some(([date])=>date===focusDay));
 const decisions=away.flatMap(([,items])=>items).filter(entry=>entry.type==='decision');
 assert.equal(decisions.length,1);
 assert.deepEqual(decisions[0].branch.map(entry=>[entry.date,entry.stayPhase]),[['2035-01-06','Проживание'],['2035-01-07','Выезд']]);
 assert.ok(away.find(([date])=>date==='2035-01-04')[1].some(entry=>entry.row.id===ids.tower.placement));
 const focused=routeHtml(m,options);
 assert.match(focused,/data-route-date="2035-01-04"[\s\S]*data-route-start="2035-01-04" data-route-end="2035-01-07"[\s\S]*data-route-date="2035-01-09"/);
 assert.match(focused,/data-route-date="2035-01-06"/);
 assert.doesNotMatch(focused,/Период маршрута/);
 assert.doesNotMatch(focused,/data-route-action="step-day"|class="route-agenda-heading"/);
 assert.match(focused,/class="route-search-controls"[^]*?class="route-more"[^]*?Билеты и брони/);
 assert.doesNotMatch(focused,/data-route-action="clear-search"/);
 assert.deepEqual(calendarFacts(m,focusDay,{kind:'visit',state:'active'}),{count:0,housing:false});
 assert.equal(calendarFacts(m,focusDay,{kind:'stay',search:'TAIPEI 101',state:'active'}).housing,true);
 const unplanned=routeHtml(m,{...options,focusDay:'2035-01-08'});
 assert.match(unplanned,/data-route-date="2035-01-08"[^>]*>[^]*?<div class="route-empty"><p>На этот день планов нет<\/p><\/div><\/section>/);
 const empty=routeHtml(m,{...options,focusDay:'2035-01-05',kind:'transport',search:'несуществующий рейс'});
 assert.match(empty,/data-route-action="clear-search" aria-label="Очистить поиск"/);
 assert.match(empty,/data-route-date="2035-01-05"/);
 assert.match(empty,/В маршруте нет совпадений/);
 assert.match(empty,/id="route-filter-panel"[^]*?data-route-action="clear-filters"[^>]*><span>Сбросить фильтры/);
 assert.match(empty,/class="route-empty"[^]*?data-route-action="clear-search-and-filters"[^>]*><span>Сбросить поиск и фильтры/);
 assert.equal(empty.match(/Сбросить поиск и фильтры/g).length,1);
 const byState=routeHtml(m,{...options,state:'cancelled',filtersOpen:true});
 assert.match(byState,/data-route-action="clear-filters"[^>]*><span>Сбросить фильтры/);
 assert.doesNotMatch(byState,/data-route-action="clear-search/);
 f.write([{key:'only',type:'create_item',data:{kind:'task',title:'Уточнить завтрак в пути'}}]);
 const onlyPrep=routeHtml(f.model(),{...options,search:'Завтрак в пути'});
 assert.match(onlyPrep,/Совпадения есть только в «Подготовке»/);
 const otherDay=routeHtml(m,{...options,focusDay:'2035-01-05',search:'Обед перед прогулкой'});
 assert.match(otherDay,/На эту дату нет совпадений/);
 assert.match(otherDay,/Обед перед прогулкой/);
 assert.match(otherDay,/class="route-empty"[^]*?data-route-action="clear-search"[^>]*><span>Очистить поиск/);
 assert.doesNotMatch(otherDay,/data-route-action="clear-filters"|Сбросить поиск и фильтры/);
 assert.doesNotMatch(focused,/data-route-action="clear-filters"/);
 assert.match(empty,/Календарь поездки/);
 assert.doesNotMatch(empty,/data-route-date="2035-01-04"/);
 f.write([f.change('items',ids.lunch.item,'set_route_state',{state:'cancelled'})]);
 const cancelled=f.model();
 assert.equal(calendarFacts(cancelled,'2035-01-04',{kind:'visit',state:'cancelled'}).count,1);
 assert.ok(routeDayGroups(cancelled,root,{...options,focusDay:'2035-01-04',kind:'visit',state:'cancelled'})[0][1].some(e=>e.row.id===ids.lunch.placement));
});

test('a same-day lodging transfer follows the visible pair from a variant into the main feed',async t=>{
 const f=await routeFixture(t), ids=extendedStayScenario(f);
 const day='2035-01-16', options={focusDay:day,today:'2035-01-04'};
 const choiceId=ids.stayChoice.decision, second=ids.stayChoiceB.option;
 const source=f.row('placements',ids.parkHotel.placement);
 f.write(stayPlan(f.model(),source,{
  start:day,end:'2035-01-17',segment:{start:'2035-01-14',end:'2035-01-17'},mode:'copy',selected:new Set([second])
 }).commands);
 const pair=/Выезд[\s\S]*Апартаменты на Старой улице[\s\S]*Заселение[\s\S]*Отель у парка[\s\S]*route-stay-transfer-arrow"[^>]*aria-hidden="true"[^>]*focusable="false"/;
 const visibleVariant={...options,choices:{[choiceId]:second}};
 assert.match(routeHtml(f.model(),visibleVariant),pair);
 assert.doesNotMatch(routeHtml(f.model(),options),/route-stay-transfer-arrow/);
 assert.doesNotMatch(routeHtml(f.model(),{...visibleVariant,search:'на Старой улице'}),/route-stay-transfer-arrow/);
 f.write([f.change('decisions',choiceId,'choose_working',{option_id:second})]);
 f.write([f.change('decisions',choiceId,'accept_decision')]);
 const mainDay=routeHtml(f.model(),options).match(new RegExp(`<section class="route-list-day" data-route-date="${day}"[^>]*>([\\s\\S]*?)</section>`))?.[1];
 assert.match(mainDay??'',pair);
});

test('the tabbed decision keeps only the viewed placements on their dates inside it, with generated copy',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f);
 f.write([f.change('placements',ids.alternative.placement,'upsert_placement',{data:{date_start:'2035-01-05'}})]);
 const m=f.model(),root=m.sources.scopes.find(s=>!s.parent_scope_id).id,focusDay='2035-01-04';
 const choices={[ids.decision.decision]:ids.early.option};
 const working=Object.fromEntries(routeDayGroups(m,root,{focusDay}));
 const alternative=Object.fromEntries(routeDayGroups(viewedModel(m,choices),root,{focusDay}));
 assert.equal(working[focusDay].at(-1).row.id,ids.decision.decision);
 assert.equal(alternative[focusDay].at(-1).row.id,ids.decision.decision);
 assert.deepEqual(working[focusDay].at(-1).branch.filter(e=>!e.shared).map(e=>e.row.id).filter((v,i,a)=>i===a.indexOf(v)),[ids.hotel.placement]);
 assert.deepEqual(alternative[focusDay].at(-1).branch.filter(e=>!e.shared).map(e=>e.row.id).filter((v,i,a)=>i===a.indexOf(v)),[ids.alternative.placement]);
 assert.ok(!Object.hasOwn(alternative,'2035-01-05'));
 const html=routeHtml(m,{focusDay:'2035-01-05',choices,allowed:false});
 assert.match(html,/Рабочий вариант · 1/);
 assert.match(html,/Варианты маршрута/);
 assert.match(html,/role="tab"[^>]*aria-selected="true"[^>]*aria-label="Вариант 2"[^>]*><span class="planning-day-number">2</);
 assert.match(html,/role="tabpanel"[^]*?data-route-branch-date="2035-01-05" data-selected="true"/);
 assert.ok(html.includes('data-id="placement:'+ids.alternative.placement+'"'));
 assert.doesNotMatch(html,/Когда переезжаем|Уехать \d января|Три ночи в Тайбэе|На одну ночь меньше в Тайбэе/);
 assert.doesNotMatch(html,/data-route-action="(?:working|accept|new-in-scope)"/);
});

test('working and accepted route variants are distinct and use generated names across the planner',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),decision=ids.decision.decision,second=ids.early.option;
 const header=(model,choices={})=>routeHtml(model,{focusDay:'2035-01-04',choices,allowed:true})
  .match(/class="route-decision"[^]*?<header>([^]*?)<\/header>/)[1];
 const names=/Когда переезжаем|Уехать \d января|Три ночи в Тайбэе|На одну ночь меньше в Тайбэе/;
 const original=f.model();
 const openHeader=header(original);
 assert.match(openHeader,/Рабочий вариант · 1[^]*class="[^"]*ui-button--primary[^"]*" data-route-action="accept"/);
 assert.match(openHeader,/aria-selected="true"[^>]*aria-label="Вариант 1, рабочий" data-working/);
 assert.doesNotMatch(openHeader,/Утверждён/);
 const alternative=header(original,{[decision]:second});
 assert.match(alternative,/aria-label="Вариант 1, рабочий" data-working/);
 assert.match(alternative,/data-route-action="working"/);
 assert.doesNotMatch(alternative,/data-route-action="accept"/);
 const details=detail(original,'decision',decision,true),option=detail(original,'option',second,true);
 assert.equal(option.appearance.label,'Вариант участка');
 assert.ok(option.html.includes('data-id="decision:'+decision+'"'));
 assert.equal(details.title,'Варианты маршрута');
 assert.equal(option.title,'Вариант 2');
 assert.doesNotMatch(details.html+option.html,names);
 assert.doesNotMatch(openHeader,/О решении/);
 const placement=detail(original,'placement',ids.hotel.placement,true);
 assert.doesNotMatch(details.html+option.html+placement.html,
  /data-route-action="(?:add-option|archive-option|copy-option|option-links|variant-placement|route-owner|clear-working)"/);
 const choose=f.change('decisions',decision,'choose_working',{option_id:second});
 const preview=f.preview([choose]).preview;
 assert.doesNotMatch(JSON.stringify(presentChanges(preview.changes,original.sources)),names);
 assert.equal(sourceLabels(original.sources)[second],'Вариант 2');
 f.write([choose]);
 f.write([f.change('decisions',decision,'accept_decision')]);
 const accepted=f.model();
 for(const choices of [{},{[decision]:ids.normal.option}]){
  const html=routeHtml(accepted,{focusDay:'2035-01-04',choices,allowed:true});
  assert.doesNotMatch(html,/data-decision-id=|data-route-action="(?:working|accept|reopen)"/);
  assert.ok(html.includes('data-placement="'+ids.alternative.placement+'"'));
  assert.ok(!html.includes('data-placement="'+ids.hotel.placement+'"'));
 }
});

test('a timed decision follows earlier appointments and stays available when its alternative is empty',async t=>{
 const f=await routeFixture(t),focusDay='2035-01-06',tz='Asia/Taipei';
 const visit=(key,title,start,end,scope_id)=>[
  {key,type:'create_item',...(scope_id?{scope_id}:{}),data:{kind:'visit',title}},
  {key:key+'Time',type:'upsert_placement',id:ref(key,'placement'),expected_version:1,data:{
   precision:'exact',starts_at:focusDay+'T'+start+':00.000Z',ends_at:focusDay+'T'+end+':00.000Z',
   date_start:focusDay,date_end:focusDay,start_timezone:tz,end_timezone:tz
  }}
 ];
 const ids=f.write([
  {key:'decision',type:'create_decision',data:{title:'Как провести день?'}},
  {key:'working',type:'add_option',decision_id:ref('decision','decision'),expected_version:1,data:{label:'Музей'}},
  {key:'empty',type:'add_option',decision_id:ref('decision','decision'),expected_version:1,data:{label:'Оставить время свободным',sort_order:1}},
  ...visit('earlier','Завтрак','01:00','02:00'),
  ...visit('museum','Музей','04:00','05:00',ref('working','scope'))
 ]);
 f.write([f.change('decisions',ids.decision.decision,'choose_working',{option_id:ids.working.option})]);
 const m=f.model(),root=m.sources.scopes.find(s=>!s.parent_scope_id).id;
 const rows=model=>new Map(routeDayGroups(model,root,{focusDay})).get(focusDay);
 const choices={[ids.decision.decision]:ids.empty.option};
 assert.deepEqual(rows(m).map(entry=>entry.row.id),[ids.earlier.placement,ids.decision.decision]);
 assert.deepEqual(rows(m)[1].branch.map(entry=>entry.row.id),[ids.museum.placement]);
 assert.deepEqual(rows(viewedModel(m,choices)).map(entry=>entry.row.id),[ids.earlier.placement,ids.decision.decision]);
 assert.deepEqual(rows(viewedModel(m,choices))[1].branch,[]);
 const empty=routeHtml(m,{focusDay,choices,allowed:true});
 assert.match(empty,/data-route-action="working"[^>]*>[^]*?Сделать рабочим/);
 assert.match(empty,/В этом варианте время останется свободным\./);
 assert.doesNotMatch(empty,/Оставить время свободным/);
 const filtered=routeHtml(m,{focusDay,choices,allowed:true,search:'Музей'});
 assert.match(filtered,/Есть совпадения в варианте 1/);
 assert.doesNotMatch(filtered,/Нет пунктов по этому фильтру/);
 assert.equal(f.row('decisions',ids.decision.decision).working_option_id,ids.working.option);
 assert.doesNotMatch(filtered,/время останется свободным/);
});

test('calendar counts visits and transport while showing confirmed nights separately',async t=>{
 const f=await routeFixture(t);
 routeUIScenario(f);
 f.write([
  {key:'pendingStay',type:'create_item',data:{kind:'stay',title:'Жильё пока не выбрано'}},
  {key:'pendingStayDate',type:'upsert_placement',id:ref('pendingStay','placement'),expected_version:1,data:{precision:'day',date_start:'2035-01-08',date_end:'2035-01-09',start_timezone:'Asia/Taipei'}},
  {key:'train',type:'create_item',data:{kind:'transport',title:'Утренний поезд'}},
  {key:'trainDate',type:'upsert_placement',id:ref('train','placement'),expected_version:1,data:{precision:'exact',starts_at:'2035-01-09T02:00:00Z',ends_at:'2035-01-09T03:00:00Z',start_timezone:'Asia/Taipei',end_timezone:'Asia/Taipei'}},
 ]);
 const today='2035-01-04',html=routeHtml(f.model(),{today,focusDay:today});
 const dateMarkup=day=>html.match(new RegExp('<button[^>]*data-route-action="day" data-id="'+day+'"[^>]*>[\\s\\S]*?</button>'))[0];
 const dots=markup=>[...markup.matchAll(/<span><\/span>/g)].length;
 assert.deepEqual([0,1,2,3,4].map(n=>dots(calendarDots(n))),[0,1,2,3,3]);
 const confirmed=dateMarkup(today),stayOnly=dateMarkup('2035-01-05'),pending=dateMarkup('2035-01-08'),train=dateMarkup('2035-01-09');
 assert.match(confirmed,/aria-pressed="true" aria-current="date"/);
 assert.match(confirmed,/посещений и переездов — 3, сегодня, подтверждённое проживание/);
 assert.match(confirmed,/data-route-day-count="3" data-night\b/);
 assert.equal(dots(confirmed),3);
 assert.match(stayOnly,/data-night\b/);
 assert.doesNotMatch(stayOnly,/data-route-day-count\b/);
 assert.equal(dots(stayOnly),0);
 assert.equal(dots(pending),0);
 assert.doesNotMatch(pending,/data-night\b/);
 assert.match(train,/data-route-day-count="1"/);
 assert.doesNotMatch(train,/data-night\b/);
 assert.equal(dots(train),1);
 assert.match(html,/id="route-calendar-divider"[^>]*aria-orientation="horizontal" aria-controls="route-calendar"/);
});

test('group moves use the original clock and duration, stop at a ticket and never propose an empty repeat',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),slot=key=>f.row('placements',ids[key].placement);
 const preview=(key,operation,start,duration='60')=>{
  const p=slot(key),data=groupInput(p,{operation,starts_at:'2035-01-04T'+start,duration,ends_at:'2035-01-04T14:00'});
  return f.preview([f.change('placements',p.id,'apply_group_shift',{data})]);
 };
 const initial=f.model();
 assert.throws(()=>preview('lunch','forward','12:55'),/сдвиг назад/);
 assert.throws(()=>preview('lunch','forward','13:00'),/Измените/);
 assert.equal(preview('lunch','forward','13:10').preview.groups[0].changes.length,1);
 const proposed=preview('lunch','forward','15:30').preview;
 assert.equal(proposed.can_apply,false);
 const unrelated={code:'TIME_LINK_VIOLATION',refs:[],blocking:true};
 const shown=groupPreview({...proposed,issues:[...proposed.issues,unrelated]},initial.sources);
 assert.match(shown.html,/Не хватает 50 мин[\s\S]*Taipei 101[\s\S]*14:40/);
 assert.deepEqual(shown.issues.filter(i=>i.blocking),[unrelated]);
 assert.equal(slot('lunch').starts_at,'2035-01-04T05:00:00.000Z');
 const fit=preview('lunch','forward','14:40');
 assert.equal(fit.preview.can_apply,true);
 f.apply(fit);
 assert.equal(slot('walk').starts_at,'2035-01-04T07:50:00.000Z');
 assert.equal(slot('tower').starts_at,'2035-01-04T09:00:00.000Z');
 assert.equal(preview('lunch','forward','14:45').preview.groups[0].nearest_start,null);
 const back=preview('walk','backward','13:30','90');
 assert.equal(back.preview.can_apply,true);
 f.apply(back);
 const result=f.model().sources,summary=changeSummary(back.preview,result,initial);
 assert.match(summary.html,/Обед перед прогулкой[\s\S]*12:20–13:20[\s\S]*Прогулка по Синьи[\s\S]*13:30–14:30/);
 assert.equal(slot('walk').ends_at,'2035-01-04T06:30:00.000Z');
 assert.deepEqual(result.services,initial.sources.services);
 assert.deepEqual(slot('hotel'),initial.sources.placements.find(p=>p.id===slot('hotel').id));
});

test('v1 keeps single and duration edits without offering group operations or hints',async t=>{
 const f=await routeFixture(t),ids=manualRouteDemoScenario(f);
 let form;
 const editors=createRouteEditors({getModel:f.model,getViewedOption:()=>ids.workshops.option,
  showForm:(_,html)=>{form=html;}});
 for(const key of ['lunchYongkang','workshop','readingPause']){
  form='';
  await editors.handle('edit-advanced-slot',ids[key].placement);
  assert.match(form,/Перенести один пункт/);
  assert.match(form,/Только длительность/);
  assert.doesNotMatch(form,/групп|Сделать рабочим|value="(?:forward|backward)"/i);
 }
});

test('retained group rules restrict spare tabs for their own and shared events',async t=>{
 const f=await routeFixture(t),ids=manualRouteDemoScenario(f);
 const id=ids.morningChoice.decision,option=ids.workshops.option;
 const restriction=key=>groupRestriction(f.model().sources,f.row('placements',ids[key].placement),d=>d===id?option:null);
 for(const key of ['workshop','coffeeworkshops','readingPause'])assert.match(restriction(key),/Сделать рабочим/);
 assert.equal(restriction('lunchYongkang'),'');
 f.write([f.change('decisions',id,'choose_working',{option_id:option,manual_route:true})]);
 for(const key of ['workshop','coffeeworkshops','readingPause'])assert.equal(restriction(key),'');
 const p=f.row('placements',ids.workshop.placement);
 const move=time=>f.preview([f.change('placements',p.id,'apply_group_shift',{data:groupInput(p,{starts_at:'2035-01-10T'+time,duration:'20',operation:'forward'})})]);
 const bad=move('12:00').preview;
 assert.equal(bad.can_apply,false);
 const {html}=groupPreview(bad,f.model().sources);
 assert.match(html,/Не хватает 15 мин[\s\S]*Обед на Юнкан[\s\S]*11:45/);
 f.apply(move('11:45'));
 assert.equal(f.row('placements',p.id).ends_at,'2035-01-10T04:05:00.000Z');
 assert.equal(f.row('placements',ids.lunchYongkang.placement).starts_at,'2035-01-10T04:20:00.000Z');
});

test('place links follow the working itinerary even when rows arrive out of order',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),m=f.model();
 const render=()=>planningPlaceSummary(m,'taipei-101',escapeHtml);
 const html=render();
 assert.deepEqual([...html.matchAll(/#placement=([^"]+)/g)].map(x=>x[1]),
  [ids.hotel,ids.lunch,ids.walk,ids.tower].map(r=>r.placement));
 assert.match(html,/13:00–14:00/);
 assert.doesNotMatch(html,/Asia\/Taipei/);
 m.sources.placements.reverse();
 m.sources.placement_places.reverse();
 assert.equal(render(),html);
 assert.equal(planningPlaceSummary(m,'missing',escapeHtml),'');
 m.working.placement_ids=[ids.alternative.placement];
 assert.ok(render().includes('#placement='+ids.alternative.placement));
 assert.ok(!render().includes('#placement='+ids.hotel.placement));
});

test('preparation shows the date of the choice and the matching option in dependencies and scopes',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),task=ids.hotelTask.item;
 f.write([{type:'set_decision_prerequisite',key:'depends',expected_version:0,
  task_id:task,decision_id:ids.decision.decision,required_option_id:ids.early.option}]);
 const m=f.model(),s=m.sources,names=preparationOptions(s);
 const scope=s.scopes.find(r=>r.option_id===ids.early.option);
 assert.equal(Object.values(names.scopes)[0],'Общий маршрут');
 assert.match(names.scopes[scope.id],/6 янв.*Вариант 2/);
 assert.match(preparationTitle(s,ids.decision.decision,ids.early.option),/6 янв.*Вариант 2/);
 const html=preparationRelations(m,task,true);
 assert.match(html,/6 янв.*Вариант 2/s);
 assert.doesNotMatch(html,/Когда переезжаем|Уехать 6 января/);
 const dependency=s.decision_prerequisites.find(e=>e.task_id===task&&e.required_option_id===ids.early.option);
 const actions=[{collection:'decision_prerequisites',id:dependency.id,action:'keep_open_once'}];
 const preview=preparationPreview([{type:'complete_preparation_task',id:task,actions}],s);
 assert.match(preview.html,/6 янв.*Вариант 2/);
});

test('preparation distinguishes choices that start at different times on one day',async t=>{
 const f=await routeFixture(t);manualRouteDemoScenario(f);
 const {decisions,scopes}=preparationOptions(f.model().sources);
 assert.ok(Object.values(decisions).some(n=>/10 янв.*10:00/.test(n)));
 assert.ok(Object.values(decisions).some(n=>/10 янв.*13:10/.test(n)));
 assert.equal(new Set(Object.values(scopes)).size,Object.keys(scopes).length);
});

test('v1 offers a task prerequisite and explicit cancellation, including for legacy tasks',async t=>{
 const f=await routeFixture(t);
 const {a,b}=f.write(['a','b'].map(key=>({key,type:'create_item',data:{kind:'task',title:'Задача '+key}})));
 const id=a.item;
 let form;
 let staged;
 const editors=createRouteEditors({getModel:f.model,stage:async(...args)=>{staged=args;},showForm:(_,html)=>{form=html;}});
 const settings=edit=>detail(f.model(),'item',id,edit).html;
 assert.doesNotMatch(settings(true),/data-route-action="task-scope"/);
 assert.match(settings(true),/data-route-action="task-links"/);
 assert.doesNotMatch(settings(false),/data-route-action="task-(?:state|scope|links)"/);
 await editors.handle('task-links',id);
 assert.match(form,/Зависит от задачи/);
 assert.match(form,new RegExp(b.item));
 assert.doesNotMatch(form,new RegExp(id));
 assert.doesNotMatch(form,/name="(?:relation|need_id|decision_id|required_option_id)"/);
 await editors.handle('task-state',id);
 assert.equal(staged[0][0].state,'cancelled');
 assert.equal(staged[3].direct,'simple');
 f.write([f.change('items',id,'set_task_state',{state:'in_progress'})]);
 await editors.handle('task-state',id);
 assert.equal(staged[0][0].state,'cancelled');
 assert.equal(staged[0][0].expected_version,f.row('items',id).version);
 assert.equal(f.row('items',id).state,'in_progress');
});

test('task state has one entry and only finished or cancelled tasks offer reopening',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f);
 const {a}=f.write([{key:'a',type:'create_item',data:{kind:'task',title:'Проверить документы'}}]);
 function check(id,done){
  const html=detail(f.model(),'item',id,true).html;
  const [main,settings]=html.split('<summary>Настройки задачи</summary>');
  assert.equal(html.match(/data-route-action="task-state"/g)?.length,1);
  assert.match(done?main:settings,/data-route-action="task-state"/);
  assert.match(done?main:settings,done?/Вернуть в работу/:/Отменить задачу/);
  if(!done)assert.doesNotMatch(html,/Вернуть в работу/);
  assert.doesNotMatch(detail(f.model(),'item',id,false).html,/data-route-action="task-state"/);
 }
 check(ids.ticketTask.item,true);
 check(a.item,false);
 for(const state of ['in_progress','done','open','cancelled']){
  f.write([f.change('items',a.item,'set_task_state',{state})]);
  check(a.item,['done','cancelled'].includes(state));
 }
});

test('creation applies only the selected kind, allowing unknown dates and optional place links',async t=>{
 const f=await routeFixture(t),defaults={title:'Проверка',description:'',note:'',priority:'high',assignee_id:'other'};
 const task=f.write(createItemCommands({...defaults,kind:'task',timezone:'Asia/Taipei',local_date:'2035-01-11',deadline_time:'1025',place_id:'taipei-101'}));
 const deadline=f.row('deadlines',task.deadline.link);
 assert.equal(deadline.task_id,task.new.item);
 assert.equal(deadline.at,'2035-01-11T02:25:00.000Z');
 assert.equal(f.row('items',task.new.item).assignee_id,'other');
 assert.equal(task.slot,undefined);
 const stay=f.write(createItemCommands({...defaults,kind:'stay',precision:'day',place_id:'taipei-101'}));
 assert.equal(f.row('placements',stay.new.placement).precision,'unscheduled');
 assert.equal(f.row('items',stay.new.item).assignee_id,null);
 assert.equal(f.row('placement_places',stay.lodging.link).label_snapshot,'Taipei 101');
 assert.throws(()=>createItemCommands({...defaults,kind:'stay',date_start:'2035-01-12',date_end:'2035-01-12'}),/выезда/);
 assert.throws(()=>createItemCommands({...defaults,kind:'task',deadline_time:'13:10'}),/дату/);
});

test('transport details and text endpoints survive preview and edits, with no metadata bypass',async t=>{
 const f=await routeFixture(t);
 const commands=createItemCommands({kind:'transport',title:'Переезд',note:'',description:'',transport_mode:'train',precision:'unscheduled',
  departure_label:'Тайбэй',arrival_id:'taipei-101',arrival_label:'Черновик',service_number:'125',stops:'А\nБ',assignee_id:'other'});
 const ids=f.write(commands),item=f.row('items',ids.new.item);
 assert.equal(f.row('placement_places',ids.departure.link).label_snapshot,'Тайбэй');
 assert.equal(f.row('placement_places',ids.arrival.link).label_snapshot,'Taipei 101');
 assert.equal(item.assignee_id,null);
 assert.deepEqual(JSON.parse(item.transport_json).stops,['А','Б']);
 const data=editedMetadata(item,{transport_mode:'bus',service_number:'220',stops:'А\nБ'});
 const command=f.change('items',item.id,'edit_item',{data});
 const response=await f.call('/api/planning/commands','POST',{version:3,idempotency_key:'direct-transport',commands:[command]});
 assert.equal(response.status,409);
 assert.equal(JSON.parse(f.row('items',item.id).transport_json).mode,'train');
 for(const transport of [{mode:'bad'},{mode:'train',stops:['']},{mode:'bus',unexpected:1}])
  assert.throws(()=>f.preview([{...command,data:{transport}}]));
 f.write([command]);
 assert.equal(JSON.parse(f.row('items',item.id).transport_json).mode,'bus');
 assert.throws(()=>f.preview([{key:'bad',type:'create_item',data:{kind:'task',title:'Задача',transport:{mode:'train'}}}]));
});

test('one place for service status and one owner for each route action',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),m=f.model();
 const old=f.row('services',ids.hotelService.service);
 assert.doesNotMatch(serviceFields(old),/<select[^>]+name="state"/);
 assert.match(serviceFields(),/<select[^>]+name="state"/);
 const html=detail(m,'placement',ids.walk.placement,true).html;
 for(const action of ['time-constraint','time-link','new-need','new-route-choice']){
  assert.equal(html.split('data-route-action="'+action+'"').length,2);
  assert.ok(html.indexOf(action)>html.indexOf(action==='new-need'?'Подготовка':action==='new-route-choice'?'Настройки пункта':'Время и дорога'));
  assert.ok(!detail(m,'placement',ids.walk.placement,false).html.includes('data-route-action="'+action+'"'));
 }
});

test('a blocking stay conflict leads with all affected nights and links in check-in order',()=>{
 const s={items:[{id:'a',kind:'stay',title:'Первый отель'},{id:'b',kind:'stay',title:'Второй отель'}],
  placements:[{id:'second',item_id:'b',date_start:'2035-01-07'},{id:'first',item_id:'a',date_start:'2035-01-04'}]};
 const refs=[{type:'placement',id:'second'},{type:'placement',id:'first'}];
 const issues=[{code:'NEED_MISSING'},{code:'STAY_NIGHT_OVERLAP',blocking:true,refs,values:{nights:['2035-01-07','2035-01-08','2035-01-11']}}];
 const html=issuesHtml(issues,s);
 assert.match(html,/^<div class="route-issue" data-blocking="true"/);
 assert.match(html,/7–9 января, 11–12 января.*Первый отель.*Второй отель/s);
 assert.equal(issues[0].code,'NEED_MISSING');assert.equal(refs[0].id,'second');
});

test('working visit and place expose only scoped documents, once and without management',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),booking=ids.booking.booking,ticket=ids.ticket.service;
 const doc=key=>({key,type:'create_document',data:{kind:'link',title:'Вход <'+key+'>',external_url:'https://example.test/'+key}});
 const attach=(key,document,service_id)=>({key,type:'attach_document',booking_id:booking,
  ...(service_id?{service_id}:{}),document_id:ref(document,'document'),expected_version:0});
 f.write([doc('gate'),attach('shared','gate'),attach('personal','gate',ticket),doc('taskOnly'),
  {key:'taskFile',type:'attach_task_document',task_id:ids.ticketTask.item,document_id:ref('taskOnly','document'),expected_version:0},
  doc('room'),{...attach('stay','room',ids.hotelService.service),booking_id:ids.hotelBooking.booking}]);
 const model=f.model(),s=model.sources,id=ids.tower.placement;
 const visit=()=>detail(model,'placement',id,true).html,place=()=>planningPlaceSummary(model,'taipei-101',escapeHtml);
 const room=detail(model,'placement',ids.hotel.placement,false).html;
 assert.match(room,/example.test\/room/);
 assert.doesNotMatch(room,/example.test\/gate/);
 assert.doesNotMatch(visit(),/example.test\/room/);
 assert.doesNotMatch(detail(model,'placement',ids.walk.placement,true).html,/Билеты и брони/);
 assert.doesNotMatch(detail(model,'placement',ids.alternative.placement,false).html,/example.test\/room/);
 assert.doesNotMatch(detail(model,'placement',id,false,{preview:true}).html,/example.test\/gate/);
 for(const html of [visit(),detail(model,'placement',id,false).html,place()]){
  assert.equal(html.split('https://example.test/gate').length,2);
  assert.match(html,/Вход &lt;gate&gt;/);
  assert.match(html,/target="_blank" rel="noopener noreferrer"/);
  assert.doesNotMatch(html,/taskOnly|remove-attachment|rename-attachment/);
 }
 assert.equal(place().split('example.test/room').length,2);
 assert.ok(visit().indexOf('example.test/gate')<visit().indexOf('Подготовка'));
 const link=s.placement_places.find(l=>l.placement_id===id);
 link.selection='candidate';
 assert.doesNotMatch(place(),/example.test\/gate/);
 link.selection='chosen';
 s.service_places.find(l=>l.service_id===ticket).archived_at=1;
 assert.doesNotMatch(place(),/example.test\/gate/);
 assert.match(place(),/example.test\/room/);
 model.working.placement_ids=[];
 assert.doesNotMatch(visit(),/example.test\/gate/);
 assert.equal(place(),'');
 assert.equal(planningPlaceSummary(null,'taipei-101',escapeHtml),'');
});

test('missing files, unsafe links, stale services and uncertain coverage have no shortcuts',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),model=f.model(),s=model.sources;
 const id=ids.tower.placement,service=s.services.find(v=>v.id===ids.ticket.service);
 const doc={id:'file',kind:'file',title:'Билет',asset_id:'asset'};
 const asset={id:'asset',detected_mime:'application/pdf',availability:'ready'};
 const link={id:'link',document_id:'file',booking_id:service.booking_id,service_id:service.id};
 s.documents.push(doc);s.document_assets.push(asset);s.booking_documents.push(link);
 const target=model.derived.needs.find(n=>n.id===ids.ticketNeed.need).targets[0],candidate=target.units[0].candidates[0];
 const cards=()=>[detail(model,'placement',id,false).html,planningPlaceSummary(model,'taipei-101',escapeHtml)];
 for(const html of cards())assert.match(html,/data-route-action="view-file" data-id="file"/);
 for(const [row,key,value] of [
  [service,'state','superseded'],[service,'state','cancelled'],[service,'route_disposition','unused'],
  [service,'route_disposition','follow_up'],[target,'status','unknown'],[candidate,'time','mismatch'],
  [candidate,'pending',true],[candidate,'incomplete',true],[link,'service_id','sibling'],[doc,'archived_at',1],
  [link,'archived_at',1],[asset,'availability','unavailable'],[s.bookings.find(b=>b.id===service.booking_id),'archived_at',1]
 ]){
  const before=row[key];row[key]=value;
  for(const html of cards())assert.doesNotMatch(html,/route-attachment-list/,key+' = '+value);
  row[key]=before;
 }
 doc.kind='link';
 for(const url of ['javascript:alert(1)','https://user@example.test/','not a URL']){
  doc.external_url=url;
  for(const html of cards())assert.doesNotMatch(html,/route-attachment-list/);
 }
});
