import {installSwipeGesture} from './swipe-gesture.js';

const actions=card=>card?.querySelector(':scope>.route-visit-actions');
function cardFor(target){
 const card=target.closest('.route-card-open')?.parentElement;
 return actions(card)?card:null;
}

export function installRouteVisitSwipe({canvas,document,enabled}){
 const threshold=42;
 let opened=null,moving=null,width=0;
 function reveal(card){
  if(card===opened)return;
  if(opened){opened.removeAttribute('data-visit-open');actions(opened).inert=true;}
  opened=card;
  if(opened){opened.setAttribute('data-visit-open','');actions(opened).inert=false;}
 }
 function resetMotion(){
  if(!moving)return;
  moving.removeAttribute('data-visit-swiping');
  moving.style.removeProperty('--route-visit-offset');
  moving=null;
 }
 const gesture=installSwipeGesture({surface:canvas,axis:'x',pointer:false,clickTarget:document,
  enabled:target=>enabled()&&Boolean(cardFor(target)),
  onMove({dx,target}){
   const card=cardFor(target);
   if(!moving){
    if(opened!==card&&dx>=0)return;
    if(opened!==card)reveal(null);
    moving=card;width=actions(card).offsetWidth;
    card.setAttribute('data-visit-swiping','');
   }
   const start=opened===card?-width:0;
   card.style.setProperty('--route-visit-offset',Math.max(-width,Math.min(0,start+dx))+'px');
  },
  onFinish({dx,target}){
   const card=cardFor(target);
   if(dx<=-threshold)reveal(card);
   else if(dx>=threshold&&opened===card)reveal(null);
   resetMotion();
  },
  onCancel:resetMotion
 });
 function close(){gesture.cancel();reveal(null);}
 document.addEventListener('click',event=>{
  if(!opened||actions(opened).contains(event.target))return;
  if(cardFor(event.target)===opened){event.preventDefault();event.stopImmediatePropagation();}
  close();
 },true);
 document.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||event.defaultPrevented||!opened)return;
  const card=opened,hadFocus=actions(card).contains(document.activeElement);
  close();
  if(hadFocus)card.querySelector(':scope>.route-card-open')?.focus({preventScroll:true});
  event.preventDefault();
 });
 return {close};
}
