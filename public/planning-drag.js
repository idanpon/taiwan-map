import {planningScrollArea,scrollPlanningBy,planningScrollBounds} from './planning-scroll.js';

// A DOM copy keeps the original geometry and rounded transparent corners.
export function installPlanningDrag({
 surface,document,window,enabled,onDrop,onDragEnd=()=>{},onBlocked=()=>{},onError,makePreview,onTarget,scrollEdges,scrollAnchor,dropOutsideCalendar=false
}){
 let session=null,target=null,frame=0,suppressUntil=0;
 const holdMilliseconds=400,slop=8;
 function cancel(){
  const old=session;
  if(!old)return;
  session=null;window.cancelAnimationFrame(frame);frame=0;
  target?.classList.remove('is-drop-target');target=null;
  window.clearTimeout(old.timer);old.preview?.remove();old.source.classList.remove('is-drag-source');
  if(old.pointerId!==undefined&&old.source.hasPointerCapture(old.pointerId))old.source.releasePointerCapture(old.pointerId);
  if(old.preview){
   // Measure after removing the temporary insertion gap. Only compensate
   // for rows that disappear when leaving drag mode (legacy empty days).
   onDragEnd();
   const anchor=scrollAnchor?.(old.source,old.scroller)||old.source;
   const before=anchor.getBoundingClientRect().top;
   document.body.classList.remove('planning-dragging');
   if(anchor.isConnected)scrollPlanningBy(old.scroller,anchor.getBoundingClientRect().top-before,window);
  }
 }
 function sourceFor(element){
  if(!enabled())return null;
  if(element.closest('input,select,textarea,a,[contenteditable="true"]'))return null;
  const button=element.closest('button');if(button&&!button.hasAttribute('data-item'))return null;
  return element.closest('[data-drag-item]');
 }
 function updateTarget({scrolling=false}={}){
  if(!session?.preview)return;
  const hit=document.elementFromPoint(session.x,session.y);
  const calendar=hit?.closest('.route-month')||hit?.closest('.route-calendar-frame')||hit?.closest('.planning-month-grid');
  const overCalendar=Boolean(calendar&&surface.contains(calendar));
  if(overCalendar)session.preview.classList.add('over-calendar');else session.preview.classList.remove('over-calendar');
  let next=hit?.closest('[data-drop-day]');
  if(!next?.dataset.dropDay||!surface.contains(next)||next.dataset.dropDay===session.anchor)next=null;
  if(next!==target){target?.classList.remove('is-drop-target');target=next;target?.classList.add('is-drop-target')}
  onTarget?.(target?.dataset.dropDay||'',session.preview,{hit,x:session.x,y:session.y,scrolling});
 }
 function position(){
  const d=session;if(!d?.preview)return;
  d.preview.style.translate=`${d.x-d.offsetX}px ${d.y-d.offsetY}px`;
  refreshTarget();
 }
 function refreshTarget(){
  if(!session?.preview)return;
  updateTarget();
  if(!frame)frame=window.requestAnimationFrame(scrollFrame);
 }
 function scrollFrame(){
  frame=0;
  if(!session?.preview)return;
  const bounds=surface.getBoundingClientRect(),{x,y}=session;
  if(x>=bounds.left&&x<=bounds.right){
   const hit=document.elementFromPoint(x,y),area=scrollEdges?session.scroller:planningScrollArea(hit,window);
   const edge=scrollEdges?scrollEdges({hit,area,y}):planningScrollBounds(area,window);
   const speed=!edge||hit?.closest('.route-month')?0:y<edge.top?-10:y>edge.bottom?10:0;
   if(speed){
    const before=area?.scrollTop??window.scrollY;
    scrollPlanningBy(area,speed,window);
    if((area?.scrollTop??window.scrollY)!==before){
     updateTarget({scrolling:true});
     frame=window.requestAnimationFrame(scrollFrame);
    }
   }
  }
 }
 function activate(){
  const d=session;if(!d||!enabled())return cancel();
  if('dragBlocked' in d.source.dataset){d.blocked=true;onBlocked(d.id,d.source);return}
  const before=d.source.getBoundingClientRect();
  d.scroller=planningScrollArea(d.source,window);
  document.body.classList.add('planning-dragging');
  const customPreview=makePreview?.(d.id);
  d.preview=customPreview||d.source.cloneNode(true);
  d.preview.classList.add('planning-drag-preview');d.preview.removeAttribute('data-drag-item');d.preview.setAttribute('aria-hidden','true');d.preview.inert=true;
  if(!customPreview){d.preview.style.width=before.width+'px';d.preview.style.height=before.height+'px'}
  document.body.append(d.preview);
  if(customPreview){
   const size=d.preview.getBoundingClientRect();
   d.offsetX=size.width/2;d.offsetY=size.height/2;
  }
  d.preview.style.transformOrigin=`${d.offsetX}px ${d.offsetY}px`;
  d.source.classList.add('is-drag-source');
  // The legacy day list can reveal empty days above the source at pickup.
  scrollPlanningBy(d.scroller,d.source.getBoundingClientRect().top-before.top,window);
  position();
 }
 function begin(source,x,y,pointerId,touchId){
  cancel();const rect=source.getBoundingClientRect();
  session={source,id:source.dataset.dragItem,anchor:source.dataset.anchorDay||null,x,y,startX:x,startY:y,offsetX:x-rect.left,offsetY:y-rect.top,pointerId,touchId,preview:null,timer:0};
  if(touchId!==undefined){const current=session;current.timer=window.setTimeout(()=>{if(session===current)activate()},holdMilliseconds)}
 }
 function finish(x,y){
  const d=session;if(!d)return false;d.x=x;d.y=y;const active=!!d.preview;
  if(active)updateTarget();const day=active?target?.dataset.dropDay:null;
  cancel();if(active||d.blocked)suppressUntil=Date.now()+500;
  if(day||active&&dropOutsideCalendar)Promise.resolve(onDrop(d.id,day,d.anchor)).catch(onError);
  return active||Boolean(d.blocked);
 }
 surface.addEventListener('pointerdown',event=>{
  if(event.pointerType==='touch'||event.button!==0)return;
  suppressUntil=0;
  const source=sourceFor(event.target);if(!source)return;
  begin(source,event.clientX,event.clientY,event.pointerId);
 });
 document.addEventListener('pointermove',event=>{
  const d=session;if(!d||d.blocked||d.touchId!==undefined||d.pointerId!==event.pointerId)return;
  d.x=event.clientX;d.y=event.clientY;
  if(!d.preview){
   if(Math.hypot(d.x-d.startX,d.y-d.startY)<6)return;
   activate();
   // Capturing on pointerdown retargets ordinary clicks away from nested buttons.
   if(d.preview)d.source.setPointerCapture(d.pointerId);
  }
  event.preventDefault();position();
 });
 document.addEventListener('pointerup',event=>{if(session?.touchId===undefined&&session?.pointerId===event.pointerId&&finish(event.clientX,event.clientY))event.preventDefault()});
 for(const name of ['pointercancel','lostpointercapture'])document.addEventListener(name,event=>{if(session?.touchId===undefined&&session?.pointerId===event.pointerId){suppressUntil=Date.now()+500;cancel()}});
 surface.addEventListener('touchstart',event=>{
  if(event.touches.length!==1){cancel();return}
  suppressUntil=0;
  const source=sourceFor(event.target);if(!source)return;
  const touch=event.touches[0];begin(source,touch.clientX,touch.clientY,undefined,touch.identifier);
 },{passive:true});
 surface.addEventListener('touchmove',event=>{
  const d=session;if(d?.touchId===undefined)return;if(event.touches.length!==1){cancel();return}
  const touch=Array.from(event.touches).find(touch=>touch.identifier===d.touchId);if(!touch)return;
  d.x=touch.clientX;d.y=touch.clientY;
  if(d.blocked)return;
  if(!d.preview){if(Math.hypot(d.x-d.startX,d.y-d.startY)>slop){suppressUntil=Date.now()+500;cancel()}return}
  if(event.cancelable)event.preventDefault();position();
 },{passive:false});
 surface.addEventListener('touchend',event=>{if(session?.touchId===undefined)return;const touch=Array.from(event.changedTouches).find(touch=>touch.identifier===session.touchId);if(touch&&finish(touch.clientX,touch.clientY)&&event.cancelable)event.preventDefault()},{passive:false});
 surface.addEventListener('touchcancel',()=>{suppressUntil=Date.now()+500;cancel()});
 surface.addEventListener('contextmenu',event=>{if(sourceFor(event.target))event.preventDefault()});
 surface.addEventListener('dragstart',event=>{if(event.target.closest('.planning-card,[data-drag-item]'))event.preventDefault()});
 if(scrollEdges)surface.addEventListener('wheel',event=>{if(session?.preview&&event.cancelable)event.preventDefault();},{passive:false});
 surface.addEventListener('click',event=>{if(event.detail!==0&&Date.now()<suppressUntil){event.preventDefault();event.stopImmediatePropagation()}},true);
 document.addEventListener('keydown',event=>{if(event.key==='Escape'&&session){event.preventDefault();suppressUntil=Date.now()+500;cancel()}});
 window.addEventListener('blur',cancel);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel()});
 return {cancel,refreshTarget,get active(){return Boolean(session)},get claimed(){return Boolean(session?.preview||session?.blocked)}};
}
