import test from 'node:test';
import assert from 'node:assert/strict';
import {installRouteMoreMenu} from '../public/route-more-menu.js';

function setup(){
 const canvas=new EventTarget(),doc=new EventTarget(),view=new EventTarget();
 canvas.ownerDocument=doc;
 doc.defaultView=view;
 const summary={closest:()=>summary,focus:()=>{doc.activeElement=summary;}};
 const command={closest:()=>command};
 const menu={open:false,contains:target=>target===summary||target===command,querySelector:()=>summary};
 summary.parentElement=menu;
 installRouteMoreMenu(canvas);
 function send(to,type,target){
  const event=new Event(type,{cancelable:true});
  Object.defineProperty(event,'target',{value:target});
  to.dispatchEvent(event);
 }
 const open=()=>send(canvas,'click',summary);
 return {doc,view,menu,command,summary,send,open};
}

test('a WebKit pointer press that focuses the surrounding feed still activates the menu command',()=>{
 const {doc,menu,command,summary,send,open}=setup();
 open();
 send(doc,'pointerdown',command);
 send(doc,'focusin',doc);
 assert.equal(menu.open,true);
 send(doc,'pointerup',command);
 send(doc,'click',command);
 assert.equal(menu.open,false);
 assert.equal(doc.activeElement,summary);
});

test('outside scrolling or keyboard focus dismisses the menu, including after a cancelled pointer',()=>{
 const {doc,view,menu,command,send,open}=setup();
 open();
 send(view,'scroll',command);
 assert.equal(menu.open,true);
 send(view,'scroll',doc);
 assert.equal(menu.open,false);
 open();
 send(doc,'pointerdown',command);
 send(doc,'pointercancel',command);
 send(doc,'focusin',doc);
 assert.equal(menu.open,false);
});
