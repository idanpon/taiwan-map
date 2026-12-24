import test from 'node:test';
import assert from 'node:assert/strict';
import {installPlanningDrag} from '../public/planning-drag.js';
import {createRoutePlanningDrag} from '../public/route-planning-drag.js';
import {planRouteDrop,routeDropClock,routeMoveInterval} from '../public/route-drop-plan.js';
import {moveRouteCommands} from '../public/route-choice-actions.js';
import {routeFixture,ref} from './route-ui-fixture.mjs';

const classes=()=>{const values=new Set();return {add:v=>values.add(v),remove:v=>values.delete(v),contains:v=>values.has(v)}};
const events=()=>({handlers:{},addEventListener(name,fn){this.handlers[name]=fn}});
function fixture({overGrid=false,overRouteCalendar=false,onDragEnd}={}){
 const body={classList:classes(),append(node){this.preview=node}},surface=events(),document=events(),window=events();
 const area={scrollTop:30,getBoundingClientRect:()=>({top:200,bottom:500})};
 let preview,frame,hold,blocked=0,blockedIds=[],drops=[],captures=false,pageScroll=0;
 const source={dataset:{dragItem:'task',anchorDay:'2026-11-07'},classList:classes(),isConnected:true,
  closest:()=>area,getBoundingClientRect:()=>({left:100,top:230-area.scrollTop,width:612,height:96}),
  cloneNode:()=>preview={style:{},classList:classes(),removeAttribute(){},setAttribute(){},remove(){this.removed=true},get offsetWidth(){return parseFloat(this.style.width)},get offsetHeight(){return parseFloat(this.style.height)}},
  setPointerCapture(){captures=true},hasPointerCapture:()=>captures,releasePointerCapture(){captures=false}};
 const node={closest:selector=>selector==='[data-drag-item]'?source:null};
 const destination={dataset:{dropDay:'2026-11-08'},classList:classes()};
 const grid={},calendar={},hit={closest:selector=>{
  if(selector==='[data-drop-day]')return destination;
  if(selector==='[data-planning-scroller]')return area;
  if(selector==='.planning-month-grid'&&overGrid)return grid;
  if(selector==='.route-month'&&overRouteCalendar)return calendar;
  return null;
 }};
 Object.assign(surface,{contains:()=>true,getBoundingClientRect:()=>({left:0,right:1000})});
 Object.assign(document,{body,hidden:false,elementFromPoint:()=>hit});
 Object.assign(window,{innerWidth:1000,innerHeight:700,getComputedStyle:()=>({overflowY:'auto'}),requestAnimationFrame:fn=>(frame=fn,1),cancelAnimationFrame(){},setTimeout(fn){hold=fn;return 1},clearTimeout(){hold=null},scrollBy(x,y){pageScroll+=y}});
 const drag=installPlanningDrag({surface,document,window,enabled:()=>true,onDragEnd,onDrop:(...args)=>drops.push(args),onBlocked:id=>{blocked++;blockedIds.push(id)},onError:error=>{throw error}});
 const event=(x,y,extra={})=>({target:node,clientX:x,clientY:y,pointerId:1,pointerType:'mouse',button:0,preventDefault(){},...extra});
 const touch=(name,x,y)=>{
  const point={identifier:1,clientX:x,clientY:y};
  const e={target:node,touches:name==='touchend'?[]:[point],changedTouches:[point],cancelable:true,preventDefault(){this.prevented=true}};
  surface.handlers[name](e);return e;
 };
 return {surface,document,window,body,area,source,destination,drag,event,drops,blockedIds,touch,longPress:()=>hold?.(),get blocked(){return blocked},get preview(){return preview},get captures(){return captures},tick:()=>frame(),pageScroll:()=>pageScroll};
}
test('drag preserves card dimensions, scrolls its pane and saves only after release',()=>{
 const f=fixture();f.surface.handlers.pointerdown(f.event(200,230));f.document.handlers.pointermove(f.event(203,230));assert.equal(f.preview,undefined);
 f.document.handlers.pointermove(f.event(300,475));assert.equal(f.preview.style.width,'612px');assert.equal(f.preview.style.height,'96px');assert.deepEqual(f.drops,[]);
 assert.equal(f.captures,true);
 f.tick();assert.equal(f.area.scrollTop,40);assert.equal(f.pageScroll(),0);
 f.document.handlers.pointerup(f.event(300,475));assert.deepEqual(f.drops,[['task','2026-11-08','2026-11-07']]);assert.equal(f.preview.removed,true);assert.equal(f.drag.active,false);
 assert.equal(f.captures,false);
});
test('closing a gap above the dragged card does not scroll the feed on cancel',()=>{
 let gap=0;
 const f=fixture({onDragEnd:()=>{gap=0;}});
 const rect=f.source.getBoundingClientRect;
 f.source.getBoundingClientRect=()=>({...rect(),top:rect().top+gap});
 f.surface.handlers.pointerdown(f.event(200,230));
 f.document.handlers.pointermove(f.event(230,260));
 gap=34;
 f.document.handlers.keydown({key:'Escape',preventDefault(){}});
 assert.equal(f.area.scrollTop,30);
 assert.equal(f.source.getBoundingClientRect().top,200);
 assert.deepEqual(f.drops,[]);
});
test('a mouse click on the nested drag handle never captures the pointer',()=>{
 const f=fixture();
 const button={hasAttribute:name=>name==='data-item'};
 const target={closest:selector=>selector==='button'?button:selector==='[data-drag-item]'?f.source:null};
 const press=f.event(200,230,{target});
 f.surface.handlers.pointerdown(press);
 assert.equal(f.drag.active,true);
 assert.equal(f.captures,false);
 f.document.handlers.pointermove(f.event(203,230,{target}));
 f.document.handlers.pointerup(f.event(203,230,{target,preventDefault(){assert.fail('Native click should remain available')}}));
 assert.equal(f.captures,false);
 assert.equal(f.drag.active,false);
 assert.deepEqual(f.drops,[]);
});
test('nested completion buttons, same-day drops and Escape never save a move',()=>{
 const f=fixture();f.surface.handlers.pointerdown(f.event(200,230,{target:{closest:selector=>selector==='button'?{hasAttribute:()=>false}:null}}));assert.equal(f.drag.active,false);
 f.destination.dataset.dropDay='2026-11-07';f.surface.handlers.pointerdown(f.event(200,230));f.document.handlers.pointermove(f.event(300,240));f.document.handlers.pointerup(f.event(300,240));assert.deepEqual(f.drops,[]);
 f.surface.handlers.pointerdown(f.event(200,230));f.document.handlers.pointermove(f.event(300,240));f.document.handlers.keydown({key:'Escape',preventDefault(){}});assert.equal(f.preview.removed,true);assert.deepEqual(f.drops,[]);
});
test('touch drag floats past the screen edge, shrinks over the grid and clears the drop highlight on release',()=>{
 const f=fixture({overGrid:true});f.source.dataset.anchorDay='';
 f.touch('touchstart',200,230);f.longPress();
 const motion=f.touch('touchmove',8,12);
 assert.equal(motion.prevented,true);
 assert.equal(f.preview.style.translate,'-92px -18px');
 assert.equal(f.preview.style.transformOrigin,'100px 30px');
 assert.equal(f.preview.classList.contains('over-calendar'),true);
 assert.equal(f.destination.classList.contains('is-drop-target'),true);
 assert.equal(f.touch('touchend',8,12).prevented,true);
 assert.deepEqual(f.drops,[['task','2026-11-08',null]]);
 assert.equal(f.destination.classList.contains('is-drop-target'),false);
 assert.equal(f.body.classList.contains('planning-dragging'),false);
});
test('route calendar controls shrink the drag preview and stop feed autoscroll',()=>{
 const f=fixture({overRouteCalendar:true});
 f.surface.handlers.pointerdown(f.event(200,230));
 f.document.handlers.pointermove(f.event(300,475));
 assert.equal(f.preview.classList.contains('over-calendar'),true);
 f.tick();
 assert.equal(f.area.scrollTop,30);
 assert.equal(f.drag.claimed,true);
 f.drag.cancel();
});
test('multiday records respond only to a drag attempt and never start a move',()=>{
 const f=fixture();f.source.dataset.dragBlocked='';
 f.touch('touchstart',200,230);f.touch('touchend',200,230);assert.equal(f.blocked,0);
 f.touch('touchstart',200,230);f.touch('touchmove',200,251);f.longPress();assert.equal(f.blocked,0);
 f.touch('touchstart',200,230);f.longPress();assert.equal(f.blocked,1);
 assert.equal(f.preview,undefined);assert.equal(f.touch('touchend',200,230).prevented,true);
 f.surface.handlers.pointerdown(f.event(200,230));f.document.handlers.pointermove(f.event(240,260));f.document.handlers.pointermove(f.event(300,300));
 assert.equal(f.blocked,2);assert.deepEqual(f.blockedIds,['task','task']);f.document.handlers.pointerup(f.event(300,300));assert.deepEqual(f.drops,[]);
});

function movedFixture(){
 const day='2035-01-05';
 const iso=(date,clock)=>new Date(date+'T'+clock+':00+08:00').toISOString();
 const placement=(id,start,end,{date=day,scope='root',item=id}={})=>({
  id,item_id:item,scope_id:scope,starts_at:iso(date,start),ends_at:iso(date,end),
  date_start:date,date_end:date,start_timezone:'Asia/Taipei',end_timezone:'Asia/Taipei',
  precision:'exact',participation:'included'
 });
 const model={evaluated_at:Date.parse(day),sources:{items:[],placements:[],scopes:[{id:'root'}],
  decisions:[],options:[],services:[],placement_places:[],places:[]}};
 const add=(...placements)=>{
  model.sources.placements.push(...placements);
  for(const p of placements)if(!model.sources.items.some(i=>i.id===p.item_id))model.sources.items.push({id:p.item_id,kind:'visit',title:p.item_id});
 };
 const addChoice=id=>{
  const opts=['1','2'].map(n=>id+n);
  model.sources.items.push({id,kind:'decision',title:id});
  model.sources.decisions.push({id,scope_id:'root',working_option_id:opts[0]});
  for(const option of opts){
   model.sources.options.push({id:option,item_id:id});
   model.sources.scopes.push({id:option,option_id:option,parent_scope_id:'root'});
  }
 };
 return {day,model,placement,add,addChoice};
}
test('the drop notice leads with both times and only includes dates for another day',()=>{
 const {placement}=movedFixture();
 const p=placement('walk','14:20','15:05');
 assert.equal(routeMoveInterval(p,p),'');
 assert.equal(routeMoveInterval(p,placement('walk','10:20','10:30')),'14:20–15:05 → 10:20–10:30');
 const tomorrow={date:'2035-01-06'};
 assert.match(routeMoveInterval(p,placement('walk','14:20','15:05',tomorrow)),/^5 .* → 6 .* · 14:20–15:05$/);
 assert.match(routeMoveInterval(p,placement('walk','11:30','12:15',tomorrow)),/^5 .* 14:20–15:05 → 6 .* 11:30–12:15$/);
});
const card=id=>({dataset:{placement:id}}),decisionCard=id=>({dataset:{decisionId:id}});

function mobileCalendarFixture(t){
 const fixture=movedFixture(),zone='Asia/Taipei';
 const source=fixture.placement('Lunch','13:00','14:00',{date:'2035-01-04'});
 const museum=fixture.placement('Museum','10:00','11:00');
 fixture.add(source,museum);
 const canvas=events(),document=events(),window=events(),navigation=[],drops=[];
 let calendarOpen=false,hit,frame;
 const box=(top,bottom)=>({left:0,right:402,top,bottom,width:402,height:bottom-top});
 const origin={
  dataset:{dragItem:source.id},classList:classes(),isConnected:true,
  getBoundingClientRect:()=>box(250-window.scrollY,310-window.scrollY),
  closest:selector=>selector==='[data-drag-item]'?origin:null
 };
 const preview={classList:classes(),style:{},removeAttribute(){},setAttribute(){},remove(){},getBoundingClientRect:()=>box(0,40)};
 const sidebar={getBoundingClientRect:()=>box(56,116),hasAttribute:()=>calendarOpen};
 const opener={};
 const target=(selector,node)=>({closest:value=>value===selector?node:null});
 const cancelHit={closest:()=>null};
 const cancelZone={hidden:true,active:false,contains:node=>node===cancelHit,
  toggleAttribute(_,value){this.active=value;},removeAttribute(){this.active=false;}};
 const gaps=[],destination={...card(museum.id),classList:classes(),querySelector:()=>null,append(){},removeAttribute(){}};
 const lane={dataset:{routeDate:fixture.day},classList:classes(),closest:()=>null,matches:()=>false,querySelectorAll:()=>[destination],
  insertBefore(node){gaps.push(node);}};
 const agenda={querySelectorAll:selector=>selector==='.route-list-day,.route-option-date'?[lane]:[]};
 Object.assign(canvas,{contains:()=>true,querySelectorAll:()=>[],getBoundingClientRect:()=>box(0,2000),
  querySelector:selector=>selector==='.route-sidebar'?sidebar:selector==='.route-agenda-controls'?{getBoundingClientRect:()=>box(0,100)}:selector==='.route-agenda'?agenda:null});
 Object.assign(document,{body:{classList:classes(),append(){}},elementFromPoint:()=>hit,createElement:()=>({
  content:{firstElementChild:preview},
  set innerHTML(html){
   if(html.includes('route-drop-gap'))this.content.firstElementChild={dataset:{},active:false,
    append(){},remove(){},getBoundingClientRect:()=>box(340,380),toggleAttribute(_,value){this.active=value;}};
   else if(html.includes('route-drop-place')||html.includes('route-drop-combine-cue'))this.content.firstElementChild={remove(){}};
  }
 })});
 Object.assign(window,{innerHeight:700,scrollY:0,scrollBy(_,delta){this.scrollY+=delta;},setTimeout,clearTimeout,
  requestAnimationFrame:fn=>(frame=fn,1),cancelAnimationFrame(){}});
 Object.assign(globalThis,{document,window,CSS:{escape:String}});
 t.after(()=>{delete globalThis.document;delete globalThis.window;delete globalThis.CSS;});
 const messages=[];
 const drag=createRoutePlanningDrag({canvas,cancelZone,getModel:()=>fixture.model,getDay:()=>fixture.day,getZone:()=>zone,editable:()=>true,enabled:()=>true,mobile:()=>true,calendarOpen:()=>calendarOpen,
  openCalendar(){calendarOpen=true;navigation.push('open');},closeCalendar(){if(calendarOpen)navigation.push('close');calendarOpen=false;},
  moveMonth:direction=>navigation.push(direction),pickDay:day=>{navigation.push(day);calendarOpen=false;hit=null;},
  commit:(placement,fit)=>drops.push({id:placement.id,day:fit.preview.date_start,time:routeDropClock(fit.preview)}),
  toast:message=>messages.push(message)});
 const touch=(name,y)=>{
  const point={identifier:1,clientX:180,clientY:y};
  const event={target:origin,touches:name==='touchend'?[]:[point],changedTouches:[point],cancelable:true,preventDefault(){}};
  canvas.handlers[name](event);
 };
 return {fixture,drag,navigation,drops,messages,gaps,cancelZone,window,touch,tickFrame:()=>frame(),get calendarOpen(){return calendarOpen;},
  onButton(){hit=target('.route-mobile-tools [data-route-action=calendar]',opener);touch('touchmove',86);},
  onCancel(){hit=cancelHit;touch('touchmove',675);},
  onGap(index,y){
   hit={closest:selector=>selector.includes('.route-list-day')?lane:selector==='.route-drop-gap,.route-drop-empty'?gaps[index]:null};
   touch('touchmove',y);
  },
  onOutside(y){hit=null;touch('touchmove',y);},
  onCalendar(y){hit=target('.route-calendar-frame',{});touch('touchmove',y);},
  onDate(day,y){hit=target('.route-month [data-route-action]',{dataset:{id:day,routeAction:'day'}});touch('touchmove',y);},
  onNext(){hit=target('.route-month [data-route-action]',{dataset:{id:'1',routeAction:'month'}});touch('touchmove',150);}
 };
}

test('touch drag opens the calendar on dwell, repeats month paging and waits for finger movement after a busy date',t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const f=mobileCalendarFixture(t);
 f.touch('touchstart',272);t.mock.timers.tick(400);
 f.touch('touchmove',350);f.tickFrame();assert.equal(f.window.scrollY,0);
 f.touch('touchmove',675);f.tickFrame();assert.equal(f.window.scrollY,10);
 f.onButton();t.mock.timers.tick(449);assert.deepEqual(f.navigation,[]);
 t.mock.timers.tick(1);assert.deepEqual(f.navigation,['open']);
 f.onNext();t.mock.timers.tick(450);t.mock.timers.tick(650);
 assert.deepEqual(f.navigation,['open',1,1]);
 f.onDate('2035-01-05',680);t.mock.timers.tick(450);
 f.tickFrame();assert.equal(f.window.scrollY,10);
 assert.deepEqual(f.messages,[]);
 f.touch('touchend',680);t.mock.timers.tick(1200);
 assert.deepEqual(f.messages,['Выберите место в ленте']);
 assert.deepEqual(f.navigation,['open',1,1,'2035-01-05']);assert.deepEqual(f.drops,[]);
 assert.equal(f.drag.moving,false);
});

test('lifting over an empty date after dwell saves the original hours',t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const f=mobileCalendarFixture(t);
 f.touch('touchstart',272);t.mock.timers.tick(400);
 f.onButton();t.mock.timers.tick(450);
 f.onDate('2035-01-12',240);t.mock.timers.tick(450);
 assert.deepEqual(f.drops,[]);
 f.touch('touchend',240);
 assert.deepEqual(f.drops,[{id:'Lunch',day:'2035-01-12',time:'13:00–14:00'}]);
});

test('calendar drop keeps hours over lodging and checkout, but a housing choice needs an explicit target',t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 for(const [date,choice] of [['2035-01-20',false],['2035-01-23',false],['2035-01-20',true]]){
  const f=mobileCalendarFixture(t),fixture=f.fixture;
  if(choice)fixture.addChoice('stay');
  fixture.add({id:'hotel',item_id:'hotel',scope_id:choice?'stay1':'root',participation:'included',
   date_start:'2035-01-18',date_end:'2035-01-23',precision:'day',start_timezone:'Asia/Taipei'});
  fixture.model.sources.items.find(i=>i.id==='hotel').kind='stay';
  f.touch('touchstart',272);t.mock.timers.tick(400);
  f.onButton();t.mock.timers.tick(450);
  f.onDate(date,240);t.mock.timers.tick(450);
  assert.deepEqual(f.drops,[]);
  f.touch('touchend',240);
  assert.deepEqual(f.messages,choice?['Выберите место в ленте']:[]);
  assert.deepEqual(f.drops,choice?[]:[{id:'Lunch',day:date,time:'13:00–14:00'}]);
 }
});

test('dropping on the cancel zone clears insertion and pauses autoscroll without saving',t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const f=mobileCalendarFixture(t);
 f.touch('touchstart',272);assert.equal(f.cancelZone.hidden,true);
 t.mock.timers.tick(400);assert.equal(f.cancelZone.hidden,false);
 f.onGap(1,360);t.mock.timers.tick(150);assert.equal(f.gaps[1].active,true);
 f.onCancel();f.tickFrame();assert.equal(f.window.scrollY,0);
 assert.equal(f.cancelZone.active,true);assert.equal(f.gaps[1].active,false);
 f.onGap(0,320);t.mock.timers.tick(150);
 assert.equal(f.cancelZone.active,false);assert.equal(f.gaps[0].active,true);
 f.onCancel();f.touch('touchend',675);
 assert.equal(f.cancelZone.hidden,true);assert.equal(f.cancelZone.active,false);
 assert.equal(f.drag.moving,false);assert.deepEqual(f.drops,[]);
});

test('the cancel zone takes priority over a previously selected empty calendar date',t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const f=mobileCalendarFixture(t);
 f.touch('touchstart',272);t.mock.timers.tick(400);
 f.onButton();t.mock.timers.tick(450);
 f.onDate('2035-01-12',675);t.mock.timers.tick(450);
 f.onCancel();assert.equal(f.cancelZone.active,true);
 f.touch('touchend',675);
 assert.deepEqual(f.navigation,['open','2035-01-12']);
 assert.deepEqual(f.drops,[]);
});

test('holding outside the calendar folds it without dropping or ending the drag',t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const f=mobileCalendarFixture(t);
 f.touch('touchstart',272);t.mock.timers.tick(400);
 f.onButton();t.mock.timers.tick(900);assert.equal(f.calendarOpen,true);
 f.onOutside(510);t.mock.timers.tick(300);
 f.onOutside(525);t.mock.timers.tick(449);assert.equal(f.calendarOpen,true);
 t.mock.timers.tick(1);assert.equal(f.calendarOpen,false);assert.equal(f.drag.moving,true);
 f.onButton();t.mock.timers.tick(450);assert.equal(f.calendarOpen,true);
 f.onCalendar(245);t.mock.timers.tick(450);assert.equal(f.calendarOpen,true);
 f.onButton();t.mock.timers.tick(450);assert.equal(f.calendarOpen,false);
 f.touch('touchend',86);
 assert.deepEqual(f.navigation,['open','close','open','close']);
 assert.deepEqual(f.drops,[]);
});

test('insertion expands only after dwelling over one gap and an earlier release still saves',t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const f=mobileCalendarFixture(t);
 f.touch('touchstart',272);t.mock.timers.tick(400);
 assert.equal(f.gaps.length,0,'other days keep their original layout until the finger reaches them');
 f.onGap(0,320);t.mock.timers.tick(149);
 assert.deepEqual(f.gaps.map(g=>g.active),[false,false]);
 f.onGap(1,360);t.mock.timers.tick(149);
 assert.deepEqual(f.gaps.map(g=>g.active),[false,false]);
 t.mock.timers.tick(1);
 assert.deepEqual(f.gaps.map(g=>g.active),[false,true]);
 f.onGap(0,320);
 assert.deepEqual(f.gaps.map(g=>g.active),[false,false]);
 f.touch('touchend',320);t.mock.timers.tick(150);
 assert.deepEqual(f.drops,[{id:'Lunch',day:'2035-01-05',time:'09:00–10:00'}]);
 assert.deepEqual(f.gaps.map(g=>g.active),[false,false]);
});

test('actual edge scrolling closes the gap and defers expansion even over the same target',t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const f=mobileCalendarFixture(t);
 f.touch('touchstart',272);t.mock.timers.tick(400);
 f.onGap(1,360);t.mock.timers.tick(150);
 assert.equal(f.gaps[1].active,true);
 f.onGap(1,675);f.tickFrame();
 assert.equal(f.window.scrollY,10);
 assert.equal(f.gaps[1].active,false);
 t.mock.timers.tick(149);f.tickFrame();t.mock.timers.tick(149);
 assert.equal(f.window.scrollY,20);
 assert.equal(f.gaps[1].active,false);
 f.onGap(1,360);f.tickFrame();t.mock.timers.tick(1);
 assert.equal(f.window.scrollY,20);
 assert.equal(f.gaps[1].active,true);
 f.touch('touchcancel',360);
 assert.deepEqual(f.drops,[]);
});

test('housing leaves the clock free and timed transport is a drop boundary',()=>{
 const {model,day,placement,add}=movedFixture();
 const source=placement('Lunch','13:00','14:00',{date:'2035-01-04'});
 const stay={id:'Stay',item_id:'Stay',scope_id:'root',date_start:day,date_end:'2035-01-06',
  precision:'day',participation:'included'};
 add(source,stay);
 model.sources.items.find(item=>item.id==='Stay').kind='stay';
 assert.equal(routeDropClock(planRouteDrop(model,source,{day}).preview),'13:00–14:00');
 model.sources.placements=model.sources.placements.filter(row=>row!==stay);
 add(placement('Train','13:30','14:30'));
 model.sources.items.find(item=>item.id==='Train').kind='transport';
 assert.equal(routeDropClock(planRouteDrop(model,source,{day,next:card('Train')}).preview),'12:30–13:30');
 assert.equal(routeDropClock(planRouteDrop(model,source,{day,prev:card('Train')}).preview),'14:30–15:30');
});
test('line preserves full original hours or moves to the closest edge of the chosen window',()=>{
 const {model,day,placement,add}=movedFixture();
 const from=placement('Museum','11:40','12:25',{date:'2035-01-06'});
 add(from,placement('First','10:00','11:00'),placement('Lunch','11:50','12:50'));
 const gap={day,prev:card('First'),next:card('Lunch')};
 assert.equal(routeDropClock(planRouteDrop(model,from,gap).preview),'11:05–11:50');
 const early=placement('Early','10:40','11:25',{date:'2035-01-06'});
 add(early);
 assert.equal(routeDropClock(planRouteDrop(model,early,gap).preview),'11:00–11:45');
 assert.equal(routeDropClock(planRouteDrop(model,from,{day:'2035-01-09'}).preview),'11:40–12:25');
 assert.equal(planRouteDrop(model,from,{day:'2035-01-06'}).noChange,true);
});
test('a short gap includes the limiting card, and combining does not move the underlying card',()=>{
 const {model,day,placement,add}=movedFixture();
 const from=placement('Ceremony','12:00','12:45',{date:'2035-01-06'});
 add(from,placement('Museum','10:00','10:20'),placement('Lunch','10:40','11:00'));
 const short=planRouteDrop(model,from,{day,prev:card('Museum'),next:card('Lunch')});
 assert.equal(short.status,'short');assert.equal(short.available,20);
 assert.equal(short.reason,'В 10:40 начинается «Lunch»');
 assert.equal(routeDropClock(short.slot(15)),'10:25–10:40');
 const combine=planRouteDrop(model,from,{day,combineId:'Museum'});
 assert.equal(combine.available,40);assert.deepEqual(combine.options,{createWith:['Museum']});
 assert.equal(routeDropClock(combine.slot(30)),'10:00–10:30');
});
test('pulling a card out excludes its other copies and offers the first moment beyond the remaining choice',()=>{
 const {model,day,placement,add,addChoice}=movedFixture();
 addChoice('first');addChoice('next');
 const museum=placement('Museum A','13:30','14:15',{scope:'first1',item:'Museum'});
 add(museum,placement('Museum B','14:15','15:00',{scope:'first2',item:'Museum'}),
  placement('Walk A','12:00','13:30',{scope:'first1'}),placement('Shops','11:00','13:00',{scope:'first2'}),
  placement('Tea','14:00','14:45',{scope:'next1'}),placement('Concert','14:05','15:00',{scope:'next2'}));
 const fit=planRouteDrop(model,museum,{day,prev:decisionCard('first'),next:decisionCard('next')});
 assert.equal(fit.status,'short');assert.equal(fit.available,30);
 assert.equal(routeDropClock(fit.slot(30)),'13:30–14:00');
 assert.deepEqual(fit.options,{detach:true});
 const branch=planRouteDrop(model,museum,{day,decisionId:'first',optionId:'first1',prev:card('Walk A')});
 assert.equal(branch.status,'short');assert.equal(branch.available,30);
});

test('a projected common event keeps the unmoved placements when dragged inside one variant',()=>{
 const {model,day,placement,add,addChoice}=movedFixture();
 addChoice('choice');
 const common=placement('Coffee','10:20','10:30');
 add(common,placement('Garden','10:00','10:15',{scope:'choice1'}),
  placement('Market','11:00','11:30',{scope:'choice1'}),placement('Park','10:00','11:45',{scope:'choice2'}));
 const fit=planRouteDrop(model,common,{day,decisionId:'choice',optionId:'choice1',prev:card('Market'),
  sourceContext:{decisionId:'choice',optionId:'choice1',shared:true}});
 assert.equal(routeDropClock(fit.preview),'11:30–11:40');
 assert.deepEqual(fit.options,{decisionId:'choice',optionIds:['choice1'],sharedOptionIds:['choice2']});
});

test('a short drop and a new choice persist through the same commands as the live planner',async t=>{
 const f=await routeFixture(t);
 const day='2035-02-05',tomorrow='2035-02-06',zone='Asia/Taipei';
 const rows=[
  ['gallery','10:00','10:20',day],['lunch','10:40','11:10',day],['ceremony','12:00','12:45',tomorrow],
 ];
 const ids=f.write(rows.flatMap(([id,start,end,date])=>[
  {key:id,type:'create_item',data:{kind:'visit',title:id}},
  {key:id+'Time',type:'upsert_placement',id:ref(id,'placement'),expected_version:1,data:{precision:'exact',
   start_timezone:zone,end_timezone:zone,starts_at:new Date(date+'T'+start+':00+08:00').toISOString(),ends_at:new Date(date+'T'+end+':00+08:00').toISOString()}}
 ]));
 const p=()=>f.row('placements',ids.ceremony.placement);
 const short=planRouteDrop(f.model(),p(),{day,prev:card(ids.gallery.placement),next:card(ids.lunch.placement)});
 assert.equal(short.available,20);
 assert.equal(p().date_start,tomorrow);
 f.write(moveRouteCommands(f.model(),p(),short.slot(15),short.options));
 assert.equal(p().date_start,day);assert.equal(routeDropClock(p()),'10:25–10:40');
 const combine=planRouteDrop(f.model(),p(),{day,combineId:ids.gallery.placement});
 assert.equal(combine.status,'fits');
 f.write(moveRouteCommands(f.model(),p(),combine.preview,combine.options));
 assert.equal(routeDropClock(f.row('placements',ids.gallery.placement)),'10:00–10:20');
 assert.equal(routeDropClock(p()),'10:00–10:15');
 assert.equal(routeDropClock(f.row('placements',ids.lunch.placement)),'10:40–11:10');
 const decision=f.row('items',p().item_id).route_owner_decision_id;
 assert.ok(decision);
 assert.equal(f.row('items',ids.gallery.item).route_owner_decision_id,decision);
 assert.equal(f.model().sources.options.filter(o=>o.item_id===decision&&o.archived_at==null).length,2);
});
