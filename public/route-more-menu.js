// The native disclosure supplies the trigger and keyboard activation.
// Outside interactions are observed only while the floating panel is open.
function placeMenu(menu,panel,view){
 const rect=menu.getBoundingClientRect(),viewport=view.visualViewport;
 const left=viewport?.offsetLeft||0,top=viewport?.offsetTop||0;
 const width=viewport?.width||view.innerWidth,height=viewport?.height||view.innerHeight;
 const gap=8,above=rect.top-top-gap,below=top+height-rect.bottom-gap;
 panel.style.maxWidth=width-2*gap+'px';
 // iOS can stretch the popover to the available space. Cap it at its rows.
 const css=view.getComputedStyle(panel);
 const frame=['paddingTop','paddingBottom','borderTopWidth','borderBottomWidth']
  .reduce((n,key)=>n+parseFloat(css[key]),0);
 const content=[...panel.children].reduce((n,row)=>n+row.getBoundingClientRect().height,frame);
 panel.style.maxHeight=Math.min(Math.ceil(content),Math.max(above,below))+'px';
 const up=panel.offsetHeight>below&&above>below;
 panel.style.top=(up?rect.top-panel.offsetHeight:rect.bottom)+'px';
 panel.style.left=Math.max(left+gap,Math.min(rect.right,left+width-gap)-panel.offsetWidth)+'px';
}

export function installRouteMoreMenu(canvas){
 const doc=canvas.ownerDocument;
 let menu=null,listeners;
 function close(restoreFocus=false){
  if(!menu)return;
  const summary=menu.querySelector('summary');
  listeners.abort();
  const panel=menu.lastElementChild;
  if(panel?.hidePopover&&panel.matches(':popover-open'))panel.hidePopover();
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
  const view=doc.defaultView,panel=menu.lastElementChild;
  if(panel?.showPopover){
   panel.showPopover();
   const place=()=>placeMenu(menu,panel,view);
   place();
   view.addEventListener('resize',place,passive);
   view.visualViewport?.addEventListener('resize',place,passive);
  }
  // Focus can scroll the feed before the tap, then deliver that scroll event afterwards.
  const positions=new Map([doc.scrollingElement,summary.closest('.route-main-scroll')].filter(Boolean)
   .map(el=>[el,[el.scrollLeft,el.scrollTop]]));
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
  view.addEventListener('scroll',e=>{
   if(e.target!==view&&menu.contains(e.target))return;
   const el=e.target===doc||e.target===view?doc.scrollingElement:e.target;
   const start=positions.get(el);
   if(start&&el.scrollLeft===start[0]&&el.scrollTop===start[1])return;
   close(menu.contains(doc.activeElement));
  },passive);
 });
 return close;
}
