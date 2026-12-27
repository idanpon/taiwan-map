import test from 'node:test';
import assert from 'node:assert/strict';
import {installRouteCalendarResize} from '../public/route-planning-calendar.js';

test('the compact calendar resists an upward pull, then closes as soon as it crosses the threshold',t=>{
 const properties=new Map(),attributes=new Set(),aria=new Map();
 const pixels=name=>parseFloat(properties.get(name))||0;
 const rowHeight=()=>pixels('--route-calendar-row-size')||36;
 let frame,captured=false,closed=0;
 const row={getBoundingClientRect:()=>({height:rowHeight()})};
 const grid={querySelector:()=>row};
 const calendar={
  dataset:{weeks:'5'},offsetWidth:370,style:{setProperty:(name,value)=>properties.set(name,value)},
  get offsetHeight(){return (pixels('--route-calendar-fitted-height')||300)-pixels('--route-calendar-pull');},
  get clientHeight(){return this.offsetHeight-2;},get scrollHeight(){return 118+5*rowHeight();},
  querySelector:()=>grid,toggleAttribute:(name,value)=>value?attributes.add(name):attributes.delete(name),
  removeAttribute:name=>attributes.delete(name)
 };
 let top=56;
 const panel={clientHeight:650,getBoundingClientRect:()=>({top}),querySelector:()=>({offsetHeight:0})};
 const divider=Object.assign(new EventTarget(),{
  ownerDocument:Object.assign(new EventTarget(),{defaultView:new EventTarget()}),
  parentElement:{offsetHeight:1},dataset:{},offsetWidth:402,matches:()=>false,
  getAttribute:name=>aria.get(name)||'0',setAttribute:(name,value)=>aria.set(name,value),
  setPointerCapture(){captured=true;},hasPointerCapture:()=>captured,releasePointerCapture(){captured=false;}
 });
 Object.assign(globalThis,{
  window:{addEventListener(){},removeEventListener(){},requestAnimationFrame(fn){frame=fn;return 1;},cancelAnimationFrame(){frame=null;}},
  getComputedStyle:()=>({top:'56px',marginBottom:'8px',minHeight:'0px',maxHeight:'420px',
   getPropertyValue:name=>name==='--route-calendar-dots-min-row'?'34px':'36px'}),
  ResizeObserver:class { observe(){} disconnect(){} }
 });
 const bind=()=>installRouteCalendarResize({panel,calendar,divider,compact:{matches:true},
  rowAdjustment:0,onResize(){},onClose(){closed++;}});
 // The trip heading can use some of the room above the open month.
 top=196;
 let dispose=bind();
 assert.equal(pixels('--route-calendar-fitted-height'),280);
 dispose();
 top=56;dispose=bind();
 assert.equal(pixels('--route-calendar-fitted-height'),300);
 assert.equal(pixels('--route-calendar-height-limit'),390);
 t.after(()=>{dispose();delete globalThis.window;delete globalThis.getComputedStyle;delete globalThis.ResizeObserver;});
 const pointer=(type,y)=>divider.dispatchEvent(Object.assign(new Event(type),{pointerId:1,pointerType:'touch',isPrimary:true,button:0,clientY:y}));
 const pull=()=>pixels('--route-calendar-pull');

 assert.equal(divider.dispatchEvent(new Event('touchstart',{cancelable:true})),false);
 pointer('pointerdown',300);pointer('pointermove',360);frame();
 assert.equal(calendar.offsetHeight,360);
 // A stale lift coordinate must not undo the resize or close the calendar.
 pointer('pointerup',0);
 assert.equal(calendar.offsetHeight,360);assert.equal(closed,0);
 pointer('pointerdown',360);pointer('pointermove',300);frame();pointer('pointerup',300);
 assert.equal(calendar.offsetHeight,300);

 pointer('pointerdown',300);pointer('pointermove',284);frame();
 const first=pull();
 assert.ok(first>0&&first<16);
 pointer('pointermove',264);frame();
 assert.ok(pull()-first<first);
 assert.equal(closed,0);
 pointer('pointercancel',264);
 assert.equal(pull(),0);assert.equal(closed,0);
 pointer('pointerdown',300);pointer('pointermove',264);frame();
 divider.ownerDocument.defaultView.dispatchEvent(new Event('blur'));
 assert.equal(captured,false);assert.equal(pull(),0);
 pointer('pointerup',210);assert.equal(closed,0);
 pointer('pointerdown',300);pointer('pointermove',284);frame();pointer('pointerup',284);
 assert.equal(pull(),0);assert.ok(attributes.has('data-rebounding'));
 assert.equal(closed,0);
 dispose();dispose=bind();
 pointer('pointerdown',300);pointer('pointermove',157);frame();
 assert.equal(closed,0);
 pointer('pointermove',156);
 assert.equal(closed,1);
 pointer('pointerup',154);
 assert.equal(closed,1);
});

test('a short desktop gives six weeks more than half the sidebar without losing the task list',t=>{
 const props=new Map(),row=()=>parseFloat(props.get('--route-calendar-row-size'))||36;
 const calendar={dataset:{weeks:'6'},offsetWidth:320,offsetTop:0,offsetHeight:336,clientHeight:334,
  get scrollHeight(){return 110+6*row();},style:{setProperty:(name,value)=>props.set(name,value)},
  querySelector:()=>({querySelector:()=>({getBoundingClientRect:()=>({height:row()})})}),toggleAttribute(){}};
 const panel={clientHeight:438,querySelector:()=>({offsetHeight:82})};
 const divider=Object.assign(new EventTarget(),{parentElement:{offsetHeight:1},offsetWidth:320,
  getAttribute:()=>null,setAttribute(){}});
 Object.assign(globalThis,{
  window:{addEventListener(){},removeEventListener(){},cancelAnimationFrame(){}},
  getComputedStyle:()=>({marginBottom:'8px',minHeight:'64px',getPropertyValue:key=>key.endsWith('min-row')?'28px':'36px'}),
  ResizeObserver:class {observe(){} disconnect(){}}
 });
 t.after(()=>{delete globalThis.window;delete globalThis.getComputedStyle;delete globalThis.ResizeObserver;});
 const dispose=installRouteCalendarResize({panel,calendar,divider,compact:{matches:false},rowAdjustment:0});
 assert.equal(props.get('--route-calendar-height-limit'),'283px');
 assert.ok(row()>=28&&calendar.scrollHeight+2<=283);
 dispose();
});
