import {installSwipeGesture} from './swipe-gesture.js';

const actions=card=>card.querySelector('.route-visit-actions');
const cardFor=target=>target.closest?.('.route-card-open')?.closest('.route-visit-row');

export function installRouteVisitSwipe({canvas,document,enabled,onClaim}){
 const threshold=42;
 const overpullLimit=16;
 let opened=null,moving=null,width=0,startOffset=0;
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
    moving=card;
    width=actions(card).offsetWidth;
    // A second stroke can catch the card while it is still settling.
    startOffset=card.querySelector('.route-visit-track').getBoundingClientRect().left-card.getBoundingClientRect().left;
    card.setAttribute('data-visit-swiping','');
    onClaim?.();
   }
   let offset=Math.min(0,startOffset+dx);
   // When caught during rebound, start resisting from the card's current position.
   const edge=Math.min(-width,startOffset);
   if(offset<edge){
    const extra=edge-offset;
    const remaining=Math.max(0,overpullLimit+width+edge);
    offset=edge-remaining*extra/(remaining+extra);
   }
   card.style.setProperty('--route-visit-offset',offset+'px');
  },
  onFinish({dx,target}){
   const card=cardFor(target);
   const fullyRevealed=moving===card&&startOffset+dx<=-width;
   if(dx<=-threshold||fullyRevealed)reveal(card);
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
  if(hadFocus)card.querySelector('.route-card-open')?.focus({preventScroll:true});
  event.preventDefault();
 });
 return {close};
}
