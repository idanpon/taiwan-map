// The native disclosure supplies the trigger and keyboard activation.
// Outside interactions are observed only while the floating panel is open.
export function installRouteMoreMenu(canvas){
 const doc=canvas.ownerDocument;
 let menu=null,listeners;
 function close(restoreFocus=false){
  if(!menu)return;
  const summary=menu.querySelector('summary');
  listeners.abort();
  menu.open=false;
  menu=null;
  if(restoreFocus)summary.focus({preventScroll:true});
 }
 canvas.addEventListener('click',event=>{
  const summary=event.target.closest('.route-more>summary');
  if(!summary)return;
  // Install dismissal in the activation event, before a second tap or Escape.
  event.preventDefault();
  const next=summary.parentElement;
  if(menu===next){close();return;}
  close();
  menu=next;
  menu.open=true;
  listeners=new AbortController();
  const options={capture:true,signal:listeners.signal};
  const passive={...options,passive:true};
  let pressingInside=false;
  const endPress=()=>{pressingInside=false;};
  doc.addEventListener('pointerdown',e=>{
   pressingInside=menu.contains(e.target);
   if(!pressingInside)close();
  },passive);
  doc.addEventListener('pointerup',endPress,passive);
  doc.addEventListener('pointercancel',endPress,passive);
  doc.addEventListener('click',e=>{
   if(!menu.contains(e.target))close();
   else if(e.target.closest('[data-route-action]'))close(true);
  },options);
  // Safari can focus the scroll region on mousedown before activating a menu button.
  doc.addEventListener('focusin',e=>{if(!pressingInside&&!menu.contains(e.target))close();},options);
  doc.addEventListener('keydown',e=>{
   if(e.key!=='Escape')return;
   e.preventDefault();e.stopPropagation();close(true);
  },options);
  doc.defaultView.addEventListener('scroll',e=>{
   if(e.target===doc.defaultView||!menu.contains(e.target))close(menu.contains(doc.activeElement));
  },passive);
 });
 return close;
}
