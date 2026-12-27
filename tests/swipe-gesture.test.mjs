import test from 'node:test';import assert from 'node:assert/strict';
import {installSwipeGesture} from '../public/swipe-gesture.js';
import {installPlanningNavigation,installRouteCalendarNavigation,installRouteOptionNavigation,createMonthWheelGesture} from '../public/planning-navigation.js';
import {installSheetSwipe} from '../public/sheet-swipe.js';
import {installRouteVisitSwipe} from '../public/route-visit-swipe.js';
function surface(){
 const handlers={};return {handlers,addEventListener(type,fn,options){handlers[type+(options===true||options?.capture?'Capture':'')]=fn},setPointerCapture(){}};
}
const target={closest:()=>null};
test('trackpad switches the hovered decision once and leaves vertical scroll and the tab strip native',()=>{
 const canvas=surface(),moves=[];
 installRouteOptionNavigation({canvas,enabled:()=>true,navigateOption:(...choice)=>moves.push(choice)});
 const card={dataset:{routeSwipe:'decision',prev:'first',next:'third'}};
 const node={closest:selector=>selector==='.route-decision[data-route-swipe]'?card:null};
 const overflow={closest:selector=>selector==='.route-option-tabs'?{scrollWidth:260,clientWidth:192}:node.closest(selector)};
 const wheel=(target,deltaX,deltaY,timeStamp)=>{
  const event={target,deltaX,deltaY,timeStamp,cancelable:true,preventDefault(){this.prevented=true}};
  canvas.handlers.wheel(event);return event.prevented;
 };
 assert.equal(wheel(target,70,0,0),undefined);
 assert.equal(wheel(overflow,70,0,10),undefined);
 assert.equal(wheel(node,2,60,20),undefined);
 assert.equal(wheel(node,30,2,240),true);
 assert.equal(wheel(node,28,2,256),true);
 assert.equal(wheel(node,24,1,270),true);
 assert.deepEqual(moves,[['decision','third']]);
 assert.equal(wheel(node,-64,0,600),true);
 assert.deepEqual(moves,[['decision','third'],['decision','first']]);
});
test('one horizontal trackpad gesture changes one month, including its inertial tail',()=>{
 const wheel=createMonthWheelGesture(),move=(x,y,time,deltaMode=0)=>wheel({deltaX:x,deltaY:y,timeStamp:time,deltaMode});
 assert.deepEqual(move(24,3,0),{claimed:true,direction:0});
 assert.deepEqual(move(34,4,16),{claimed:true,direction:1});
 for(let time=32;time<400;time+=16)assert.equal(move(20,1,time).direction,0);
 assert.equal(move(-60,0,700).direction,-1);
 assert.equal(move(4,0,1000,1).direction,1);
});
test('vertical trackpad scroll stays native and pinch, fields, cards and agenda never switch months',()=>{
 const wheel=createMonthWheelGesture();assert.equal(wheel({deltaX:2,deltaY:40,timeStamp:0}).claimed,false);assert.equal(wheel({deltaX:100,deltaY:0,timeStamp:16}).claimed,false);
 const canvas=surface(),document=surface(),moves=[];let enabled=true;
 installPlanningNavigation({canvas,document,navigate:n=>moves.push(n),enabled:()=>enabled});
 const event=(extra={})=>({target,timeStamp:0,deltaX:70,deltaY:0,cancelable:true,preventDefault(){this.prevented=true},...extra});
 for(const selector of ['input','planning-card','planning-day-panel'])canvas.handlers.wheel(event({target:{closest:s=>s.includes(selector)?{}:null}}));
 canvas.handlers.wheel(event({ctrlKey:true}));enabled=false;canvas.handlers.wheel(event());assert.deepEqual(moves,[]);
 enabled=true;const horizontal=event();canvas.handlers.wheel(horizontal);assert.equal(horizontal.prevented,true);assert.deepEqual(moves,[1]);
});
test('rapid consecutive strokes restart inside an inertial tail without any pointer movement',()=>{
 const wheel=createMonthWheelGesture(),directions=[];let time=0;
 const stroke=[18,38,30,20,12,7,4,2];
 for(let n=0;n<3;n++)for(const deltaX of stroke){const result=wheel({deltaX,deltaY:1,timeStamp:time});time+=20;if(result.direction)directions.push(result.direction)}
 assert.deepEqual(directions,[1,1,1]);
 for(const deltaX of [-16,-42,-28,-12,-5,-2]){const result=wheel({deltaX,deltaY:0,timeStamp:time});time+=20;if(result.direction)directions.push(result.direction)}
 assert.deepEqual(directions,[1,1,1,-1]);
});
test('a long decaying tail and small noisy rebound cannot trigger extra month changes',()=>{
 const wheel=createMonthWheelGesture(),directions=[];
 [60,48,40,32,24,18,12,7,4,2,4,2,1,2,0].forEach((deltaX,n)=>{const result=wheel({deltaX,deltaY:0,timeStamp:n*20});if(result.direction)directions.push(result.direction)});
 assert.deepEqual(directions,[1]);
});
test('large isolated wheel steps restart while dense or decaying events remain one gesture',()=>{
 for(const [events,expected] of [
  [[[0,1536],[63,1536],[113,1536]],[1,1,1]],
  [[[0,1536],[16,1536],[32,1536]],[1]],
  [[[0,1536],[60,900],[120,600],[180,300],[240,100]],[1]]
 ]){const wheel=createMonthWheelGesture();assert.deepEqual(events.map(([timeStamp,deltaX])=>wheel({timeStamp,deltaX,deltaY:0}).direction).filter(Boolean),expected)}
});
function touch(surface,type,x,y,time,{count=1,node=target,defaultPrevented=false}={}){
 const point={identifier:1,clientX:x,clientY:y},event={target:node,timeStamp:time,cancelable:true,defaultPrevented,touches:type==='touchend'?[]:Array.from({length:count},(_,i)=>({...point,identifier:i+1})),changedTouches:[point],preventDefault(){this.defaultPrevented=this.prevented=true}};
 surface.handlers[type](event);return event;
}
test('a route swipe switches once at 56px, including slow movement and a reversal before lift',()=>{
 const canvas=surface(),moves=[];
 installRouteOptionNavigation({canvas,enabled:()=>true,navigateOption:(id,option)=>moves.push(option)});
 const card={dataset:{routeSwipe:'choice',prev:'first',next:'third'}};
 const node={closest:s=>s.includes('data-route-swipe')?card:null};
 const fire=(type,x,time,y=100)=>touch(canvas,type,x,y,time,{node});
 fire('touchstart',200,0);
 fire('touchmove',145,100);
 assert.deepEqual(moves,[]);
 fire('touchmove',144,1300);
 assert.deepEqual(moves,['third']);
 fire('touchmove',100,1350);
 fire('touchmove',280,1400);
 fire('touchend',280,1410);
 assert.deepEqual(moves,['third']);
 fire('touchstart',200,1500);
 fire('touchmove',256,1550);
 assert.deepEqual(moves,['third','first']);
 fire('touchend',260,1600);
 fire('touchstart',200,1700);
 fire('touchmove',201,1750,145);
 fire('touchmove',90,1800,145);
 fire('touchend',90,1810,145);
 assert.deepEqual(moves,['third','first']);
});
test('calendar claims a slightly diagonal touch before native scrolling, survives pointercancel and keeps its initial axis',()=>{
 const canvas=surface(),document=surface(),moves=[];installPlanningNavigation({canvas,document,navigate:n=>moves.push(n),enabled:()=>true});
 touch(canvas,'touchstart',200,100,0);
 assert.equal(touch(canvas,'touchmove',190,107,20).prevented,true);
 canvas.handlers.pointercancel({pointerType:'touch'});
 assert.equal(touch(canvas,'touchmove',100,220,200).prevented,true);
 touch(canvas,'touchend',100,220,220);assert.deepEqual(moves,[1]);
});
test('compact agenda swipes switch one day while swipes on the grid switch months',()=>{
 const canvas=surface(),document=surface(),moves=[];
 let compact=true;
 installPlanningNavigation({
  canvas,document,enabled:()=>true,dayEnabled:()=>compact,
  navigate:n=>moves.push(['month',n]),navigateDay:n=>moves.push(['day',n])
 });
 const card={closest:selector=>selector.includes('.planning-selected-day')||selector.includes('.planning-card')?{}:null};
 const swipe=(node,dx,dy=0)=>{
  touch(canvas,'touchstart',200,100,0,{node});
  const move=touch(canvas,'touchmove',200+dx,100+dy,100,{node});
  touch(canvas,'touchend',200+dx,100+dy,120,{node});
  return move.prevented;
 };
 assert.equal(swipe(card,-80),true);
 assert.equal(swipe(card,80),true);
 assert.equal(swipe(card,0,80),undefined);
 assert.equal(swipe(target,-80),true);
 compact=false;
 assert.equal(swipe(card,-80),undefined);
 assert.deepEqual(moves,[['day',1],['day',-1],['month',1]]);
});
test('unified calendar handles month gestures and leaves the selected day native',()=>{
 const canvas=surface(),moves=[];
 let enabled=true;
 installRouteCalendarNavigation({
  canvas,enabled:()=>enabled,
  navigateMonth:n=>moves.push(n)
 });
 const zone=(selector,{variant=false}={})=>({closest:query=>query===selector||variant&&query.includes('[data-route-swipe]')?{}:null});
 const month=zone('.route-month'),day=zone('.route-list-day[data-selected]');
 const variant=zone('.route-list-day[data-selected]',{variant:true});
 const swipe=(node,dx,dy=0)=>{
  touch(canvas,'touchstart',200,100,0,{node});
  const move=touch(canvas,'touchmove',200+dx,100+dy,100,{node});
  touch(canvas,'touchend',200+dx,100+dy,120,{node});
  return move.prevented;
 };
 assert.equal(swipe(month,-80),true);
 assert.equal(swipe(day,80),undefined);
 assert.equal(swipe(day,2,80),undefined);
 assert.equal(swipe(variant,-80),undefined);
 const pointer=(clientX,timeStamp)=>({target:month,clientX,clientY:100,timeStamp,pointerId:1,button:0,cancelable:true,preventDefault(){}});
 canvas.handlers.pointerdown(pointer(200,1500));
 canvas.handlers.pointermove(pointer(135,1550));
 canvas.handlers.pointerup(pointer(110,1600));
 const wheel=(target,deltaX,timeStamp,properties={})=>{
  const event={target,deltaX,deltaY:0,timeStamp,cancelable:true,preventDefault(){this.prevented=true},...properties};
  canvas.handlers.wheel(event);
  return event.prevented;
 };
 assert.equal(wheel(month,80,2000),true);
 assert.equal(wheel(month,30,2020),true);
 assert.equal(wheel(day,-80,2700),undefined);
 assert.equal(wheel(variant,80,3000),undefined);
 assert.equal(wheel(day,0,3200,{deltaY:80}),undefined);
 assert.equal(wheel(day,80,3500,{ctrlKey:true}),undefined);
 enabled=false;
 assert.equal(wheel(month,80,4000),undefined);
 assert.deepEqual(moves,[1,1,1]);
});
test('an agenda swipe yields to a card drag or a blocked long press',()=>{
 const canvas=surface(),document=surface(),moves=[];
 let claimed=false;
 installPlanningNavigation({
  canvas,document,enabled:()=>true,dayEnabled:()=>!claimed,
  navigate:n=>moves.push(n),navigateDay:n=>moves.push(n)
 });
 const node={closest:selector=>selector.includes('.planning-selected-day')||selector.includes('.planning-card')?{}:null};
 touch(canvas,'touchstart',200,100,0,{node});
 touch(canvas,'touchmove',193,100,20,{node});
 claimed=true;
 assert.equal(touch(canvas,'touchmove',120,100,500,{node}).prevented,undefined);
 claimed=false;
 touch(canvas,'touchend',120,100,600,{node,defaultPrevented:true});
 touch(canvas,'touchstart',200,100,800,{node});
 touch(canvas,'touchmove',193,100,820,{node});
 touch(canvas,'touchend',120,100,1300,{node,defaultPrevented:true});
 assert.deepEqual(moves,[]);
});
test('an initially vertical gesture stays native even if the finger later travels sideways',()=>{
 const canvas=surface(),finished=[];installSwipeGesture({surface:canvas,axis:'x',onFinish:d=>finished.push(d)});
 touch(canvas,'touchstart',100,200,0);
 assert.equal(touch(canvas,'touchmove',102,190,20).prevented,undefined);
 assert.equal(touch(canvas,'touchmove',220,180,200).prevented,undefined);
 touch(canvas,'touchend',220,180,220);assert.deepEqual(finished,[]);
});

test('blur, backgrounding and Escape abandon only the current swipe, even without touchcancel',()=>{
 const win=new EventTarget(),doc=Object.assign(new EventTarget(),{defaultView:win,hidden:false});
 const canvas=Object.assign(surface(),{ownerDocument:doc});
 const escape=()=>doc.dispatchEvent(Object.assign(new Event('keydown',{cancelable:true}),{key:'Escape'}));
 let offset=0,finished=0;
 installSwipeGesture({surface:canvas,axis:'x',onMove:({dx})=>{offset=dx;},onCancel:()=>{offset=0;},onFinish:()=>{finished++;}});
 for(const interrupt of [()=>win.dispatchEvent(new Event('blur')),()=>win.dispatchEvent(new Event('pagehide')),
  ()=>{doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));doc.hidden=false;},()=>assert.equal(escape(),false)]){
  touch(canvas,'touchstart',215,96,0);
  touch(canvas,'touchmove',112,96,80);
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(offset,-103);
  interrupt();assert.equal(offset,0);
  touch(canvas,'touchend',100,96,180);
  assert.equal(finished,0);
  assert.equal(escape(),true);
 }
 touch(canvas,'touchstart',215,96,300);
 touch(canvas,'touchmove',215,160,360);
 assert.equal(escape(),true);
 touch(canvas,'touchend',215,175,400);
 touch(canvas,'touchstart',215,96,500);
 touch(canvas,'touchmove',112,96,580);
 touch(canvas,'touchend',100,96,680);
 assert.equal(finished,1);assert.equal(escape(),true);
});

function visitSwipeFixture(onClaim){
 const canvas=surface(),document=surface();let enabled=true;
 const gesture=installRouteVisitSwipe({canvas,document,enabled:()=>enabled,onClaim});
 function card(withActions=true){
  const attributes=new Set(),styles=new Map();
  const action={closest:()=>null};
  const panel={inert:true,offsetWidth:120,contains:node=>node===action};
  const track={getBoundingClientRect:()=>({left:8+(attributes.has('data-visit-open')?-panel.offsetWidth:0)})};
  const row={getBoundingClientRect:()=>({left:8}),querySelector:s=>s==='.route-visit-track'?track:withActions?panel:null,setAttribute:name=>attributes.add(name),removeAttribute:name=>attributes.delete(name),
   style:{setProperty:(name,value)=>styles.set(name,value),removeProperty:name=>styles.delete(name)}};
  const face={closest:selector=>selector==='.route-card-open'?face:selector==='.route-visit-row'&&withActions?row:null};
  return {face,action,panel,track,attributes,styles};
 }
 const swipe=(type,dx,dy,time,node)=>touch(canvas,type,200+dx,100+dy,time,{node});
 return {canvas,document,card,gesture,swipe,setEnabled:value=>{enabled=value;}};
}

test('visit actions follow horizontal touch and settle without exposing buttons to a stray tap',()=>{
 const f=visitSwipeFixture(),first=f.card(),second=f.card();
 f.swipe('touchstart',0,0,0,first.face);
 assert.equal(f.swipe('touchmove',-50,2,50,first.face).prevented,true);
 assert.equal(first.styles.get('--route-visit-offset'),'-50px');
 assert.equal(first.panel.inert,true);
 f.swipe('touchend',-50,2,100,first.face);
 assert.equal(first.attributes.has('data-visit-open'),true);
 assert.equal(first.styles.size,0);
 assert.equal(first.panel.inert,false);
 f.swipe('touchstart',0,0,150,second.face);f.swipe('touchmove',-60,0,200,second.face);f.swipe('touchend',-60,0,250,second.face);
 assert.equal(first.panel.inert,true);
 assert.equal(second.panel.inert,false);
 f.swipe('touchstart',0,0,300,second.face);f.swipe('touchmove',60,0,350,second.face);
 assert.equal(second.styles.get('--route-visit-offset'),'-60px');
 f.swipe('touchend',60,0,400,second.face);
 assert.equal(second.panel.inert,true);
 assert.equal(second.attributes.size,0);
});

test('a slow horizontal stroke claims the pending hold and can catch a partially closed card',()=>{
 let claims=0;
 const f=visitSwipeFixture(()=>claims++),card=f.card();
 card.track.getBoundingClientRect=()=>({left:8-30});
 f.swipe('touchstart',0,0,0,card.face);
 f.swipe('touchmove',-6,1,210,card.face);
 assert.equal(claims,1);
 assert.equal(card.styles.get('--route-visit-offset'),'-36px');
 f.swipe('touchmove',-7,1,510,card.face);
 assert.equal(claims,1);
 assert.equal(card.styles.get('--route-visit-offset'),'-37px');
 f.swipe('touchend',-7,1,540,card.face);
 assert.equal(card.panel.inert,true);
});

test('visit actions resist overpull and settle at the ordinary open position',()=>{
 const f=visitSwipeFixture(),card=f.card(),width=card.panel.offsetWidth;
 const offset=()=>Number.parseFloat(card.styles.get('--route-visit-offset'));
 f.swipe('touchstart',0,0,0,card.face);
 f.swipe('touchmove',-width,0,20,card.face);
 assert.equal(offset(),-width);
 f.swipe('touchmove',-width-16,0,80,card.face);
 const first=-width-offset();
 f.swipe('touchmove',-width-32,0,160,card.face);
 const second=-width-offset();
 assert.ok(first>0&&first<16);
 assert.ok(second>first&&second-first<first);
 f.swipe('touchmove',-width-120,0,240,card.face);
 assert.ok(-width-offset()<16);
 f.swipe('touchmove',-width-16,0,300,card.face);
 assert.equal(offset(),-width-first);
 assert.equal(card.panel.inert,true);
 f.swipe('touchend',-width-16,0,400,card.face);
 assert.deepEqual([...card.attributes],['data-visit-open']);
 assert.equal(card.styles.size,0);
 assert.equal(card.panel.inert,false);
});

test('catching the visit card during motion continues smoothly from its visible position',()=>{
 const f=visitSwipeFixture(),card=f.card();
 const offset=()=>Number.parseFloat(card.styles.get('--route-visit-offset'));
 card.track.getBoundingClientRect=()=>({left:8-110});
 f.swipe('touchstart',0,0,0,card.face);
 f.swipe('touchmove',-22,0,60,card.face);
 assert.ok(offset()<-120);
 f.swipe('touchend',-22,0,100,card.face);
 assert.equal(card.attributes.has('data-visit-open'),true);

 card.track.getBoundingClientRect=()=>({left:8-132});
 f.swipe('touchstart',0,0,160,card.face);
 f.swipe('touchmove',-6,0,220,card.face);
 assert.ok(offset()<-132&&offset()>-136);
 f.swipe('touchmove',12,0,250,card.face);
 assert.equal(offset(),-120);
 f.swipe('touchcancel',12,0,300,card.face);
 assert.deepEqual([...card.attributes],['data-visit-open']);
 assert.equal(card.styles.size,0);
});

test('visit action reveal leaves vertical scroll, option cards and an active drag available',()=>{
 const f=visitSwipeFixture(),row=f.card(),branch=f.card(false);
 for(const [node,dx,dy] of [[row.face,-4,65],[branch.face,-90,0]]){
  f.swipe('touchstart',0,0,0,node);
  assert.equal(f.swipe('touchmove',dx,dy,70,node).prevented,undefined);
  f.swipe('touchend',dx,dy,100,node);
  assert.equal(row.attributes.size,0);
 }
 f.swipe('touchstart',0,0,200,row.face);f.swipe('touchmove',-20,0,230,row.face);
 f.setEnabled(false);
 assert.equal(f.swipe('touchmove',-100,0,650,row.face).prevented,undefined);
 assert.equal(row.styles.size,0);
 assert.equal(row.panel.inert,true);
});
test('a week table with native horizontal overflow never claims touch gestures',()=>{
 const canvas=surface(),document=surface(),moves=[],area={scrollWidth:980,clientWidth:393},node={closest:s=>s.includes('[data-planning-scroll]')?area:null};
 installPlanningNavigation({canvas,document,navigate:n=>moves.push(n),enabled:()=>true});
 touch(canvas,'touchstart',200,100,0,{node});assert.equal(touch(canvas,'touchmove',100,105,100,{node}).prevented,undefined);touch(canvas,'touchend',100,105,200,{node});assert.deepEqual(moves,[]);
});
test('pinch, touchcancel and a disabled surface cancel without completing a swipe',()=>{
 for(const mode of ['pinch','cancel','disabled']){
  const canvas=surface(),finished=[];let enabled=true;installSwipeGesture({surface:canvas,axis:'x',enabled:()=>enabled,onFinish:d=>finished.push(d)});
  touch(canvas,'touchstart',200,100,0);touch(canvas,'touchmove',180,102,20);
  if(mode==='pinch')touch(canvas,'touchstart',180,102,30,{count:2});else if(mode==='cancel')canvas.handlers.touchcancel();else enabled=false;
  touch(canvas,'touchend',50,105,200);assert.deepEqual(finished,[],mode);
 }
});
test('swipe clicks are suppressed, keyboard clicks and a fresh intentional tap remain available',()=>{
 const canvas=surface();installSwipeGesture({surface:canvas,axis:'x',onFinish:()=>{}});
 touch(canvas,'touchstart',200,100,0);touch(canvas,'touchmove',100,100,100);touch(canvas,'touchend',100,100,150);
 const click=detail=>({detail,timeStamp:160,preventDefault(){this.prevented=true},stopImmediatePropagation(){this.stopped=true}});
 const ghost=click(1);canvas.handlers.clickCapture(ghost);assert.equal(ghost.stopped,true);
 const keyboard=click(0);canvas.handlers.clickCapture(keyboard);assert.equal(keyboard.stopped,undefined);
 touch(canvas,'touchstart',100,100,200);touch(canvas,'touchend',100,100,250);const tap=click(1);tap.timeStamp=251;canvas.handlers.clickCapture(tap);assert.equal(tap.stopped,undefined);
});
function cardFixture(){
 const card=surface(),document=surface(),styles=new Map(),classes=new Set(),body={scrollTop:0};let closed=0;
 card.style={setProperty:(k,v)=>styles.set(k,v),removeProperty:k=>styles.delete(k)};card.classList={add:v=>classes.add(v),remove:v=>classes.delete(v)};card.querySelector=()=>body;
 const gesture=installSheetSwipe({card,document,enabled:()=>true,close:()=>closed++});
 const node=kind=>({closest:s=>s.includes('input,textarea')?(kind==='input'?{}:null):s==='.ui-overlay-heading'?(kind==='header'?{}:null):null});
 const drag=(kind,dy=110)=>{const n=node(kind);touch(card,'touchstart',100,100,0,{node:n});const move=touch(card,'touchmove',103,100+dy,200,{node:n});touch(card,'touchend',103,100+dy,300,{node:n});return move};
 return {card,document,body,styles,classes,gesture,drag,closed:()=>closed};
}
test('a card can be pulled from its header or from the top of its body and always resets its transform',()=>{
 for(const kind of ['header','body']){const f=cardFixture();assert.equal(f.drag(kind).prevented,true);assert.equal(f.closed(),1);assert.equal(f.styles.size,0);assert.equal(f.classes.size,0)}
 const f=cardFixture();f.body.scrollTop=150;f.drag('header');assert.equal(f.closed(),1);
});
test('scrolling a card body, editing fields, upward pulls and short pulls do not dismiss it',()=>{
 const f=cardFixture();f.body.scrollTop=150;assert.equal(f.drag('body').prevented,undefined);assert.equal(f.closed(),0);
 f.body.scrollTop=0;f.drag('input');f.drag('body',-110);f.drag('header',20);assert.equal(f.closed(),0);assert.equal(f.styles.size,0);
});
test('panning a zoomed page cannot dismiss a sheet, normal swipes resume after zooming out',()=>{
 const f=cardFixture();
 f.document.defaultView={visualViewport:{scale:2}};
 assert.equal(f.drag('body').prevented,undefined);
 f.drag('header');
 assert.equal(f.closed(),0);
 f.document.defaultView.visualViewport.scale=1;
 f.drag('header');
 assert.equal(f.closed(),1);
});
test('dismissing a card blocks its ghost click but allows a fresh tap on the map immediately',()=>{
 const f=cardFixture();f.drag('header');
 const event=()=>({detail:1,timeStamp:310,preventDefault(){},stopImmediatePropagation(){this.stopped=true}});
 const ghost=event();f.document.handlers.clickCapture(ghost);assert.equal(ghost.stopped,true);
 f.document.handlers.pointerdownCapture({});const fresh=event();f.document.handlers.clickCapture(fresh);assert.equal(fresh.stopped,undefined);
});
