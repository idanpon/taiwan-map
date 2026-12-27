// Match the close button on a genuine backdrop tap. Touch does not depend on
// Safari synthesizing a click outside the native dialog.
export function installDialogBackdrop(dialog,{canClose=()=>true}={}){
 let pointerStart=null,touchStart=null;
 const outside=point=>{
  const r=dialog.getBoundingClientRect();
  return point.clientX<r.left||point.clientX>r.right||point.clientY<r.top||point.clientY>r.bottom;
 };
 const moved=(start,point)=>Math.hypot(point.clientX-start.clientX,point.clientY-start.clientY)>8;
 const hitBackdrop=(event,point)=>event.target===dialog&&outside(point);
 const dismiss=()=>{if(canClose())dialog.close()};
 dialog.addEventListener('pointerdown',event=>{
  pointerStart=event.isPrimary!==false&&(event.button??0)===0&&hitBackdrop(event,event)?event:null;
 });
 dialog.addEventListener('pointermove',event=>{if(pointerStart&&moved(pointerStart,event))pointerStart=null});
 dialog.addEventListener('pointercancel',()=>{pointerStart=null});
 dialog.addEventListener('click',event=>{
  const start=pointerStart;pointerStart=null;
  if(start&&hitBackdrop(event,event)&&!moved(start,event))dismiss();
 });
 dialog.addEventListener('touchstart',event=>{
  const point=event.touches[0];
  touchStart=event.touches.length===1&&hitBackdrop(event,point)?point:null;
 },{passive:true});
 dialog.addEventListener('touchmove',event=>{
  if(touchStart&&(event.touches.length!==1||moved(touchStart,event.touches[0]))){
   touchStart=null;pointerStart=null;
  }
 },{passive:true});
 dialog.addEventListener('touchcancel',()=>{touchStart=null;pointerStart=null},{passive:true});
 dialog.addEventListener('touchend',event=>{
  const start=touchStart;touchStart=null;pointerStart=null;
  if(!start||event.touches.length)return;
  const point=Array.from(event.changedTouches).find(touch=>touch.identifier===start.identifier);
  if(!point||!hitBackdrop(event,point)||moved(start,point))return;
  if(event.cancelable)event.preventDefault();
  dismiss();
 },{passive:false});
 dialog.addEventListener('close',()=>{touchStart=null;pointerStart=null});
}

export function createDiscardDialog(prefix){
 const dialog=document.createElement('dialog');
 dialog.className='ui-panel ui-overlay ui-dialog ui-discard';
 dialog.setAttribute('role','alertdialog');
 dialog.setAttribute('aria-modal','true');
 dialog.setAttribute('aria-labelledby',prefix+'-title');
 dialog.setAttribute('aria-describedby',prefix+'-description');
 dialog.innerHTML=`<header class="ui-overlay-heading"><h2 class="ui-overlay-title" id="${prefix}-title">Изменения не сохранены</h2></header>
  <div class="ui-overlay-body"><p id="${prefix}-description">Если уйти сейчас, введённые данные пропадут.</p>
  <div class="ui-discard-actions"><button type="button" class="ui-button ui-button--primary" data-keep autofocus>Продолжить редактирование</button>
  <button type="button" class="ui-button ui-button--quiet" data-discard>Уйти без сохранения</button></div></div>`;
 document.body.append(dialog);
 installDialogBackdrop(dialog);
 dialog.querySelector('[data-keep]').onclick=()=>dialog.close();
 return dialog;
}
