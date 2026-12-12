import {installSidebarHeightResize} from './sidebar-resize.js';

export function installRouteCalendarResize({panel,calendar,divider,compact,rowAdjustment,onResize,onClose}){
 const grid=calendar.querySelector('.route-month-grid');
 const day=grid.querySelector('.route-month-day');
 const list=panel.querySelector('.route-prep-scroll');
 const heading=panel.querySelector('.route-prep-heading');
 const weeks=Number(calendar.dataset.weeks);
 const boundary=divider.parentElement;
 const height=(element)=>element.getBoundingClientRect().height;
 const pixels=(value)=>Number.parseFloat(value)||0;
 const measure=()=>{
  const style=getComputedStyle(calendar);
  const rowMin=pixels(style.getPropertyValue('--route-calendar-min-row'));
  const defaultRow=pixels(style.getPropertyValue('--route-calendar-default-row'));
  const dotsMin=pixels(style.getPropertyValue('--route-calendar-dots-min-row'));
  const rowExpansion=height(day)-rowMin;
  const naturalHeight=calendar.scrollHeight+calendar.offsetHeight-calendar.clientHeight;
  const min=Math.round(naturalHeight-weeks*rowExpansion);
  const defaultHeight=min+(defaultRow-rowMin)*weeks+(compact.matches?0:5);
  const margin=pixels(style.marginBottom);
  const midpointLimit=panel.clientHeight/2-calendar.offsetTop-margin;
  const preparationLimit=panel.clientHeight-heading.offsetHeight-boundary.offsetHeight-pixels(getComputedStyle(list).minHeight)-margin;
  const limit=compact.matches?Math.min(pixels(style.maxHeight),Math.round(defaultHeight*1.3)):
   Math.max(0,Math.floor(Math.min(midpointLimit,preparationLimit)));
  return {size:calendar.offsetHeight,unit:1,min,limit,rowMin,dotsMin,defaultHeight};
 };
 const setHeight=(adjustment,bounds,persist)=>{
  if(!calendar.offsetWidth)return;
  const {min,limit,rowMin,dotsMin,defaultHeight}=bounds;
  rowAdjustment=adjustment;
  const fittedHeight=Math.max(min,Math.min(defaultHeight+adjustment*weeks,limit));
  const rowSize=rowMin+(fittedHeight-min)/weeks;
  calendar.style.setProperty('--route-calendar-height-limit',limit+'px');
  calendar.style.setProperty('--route-calendar-row-size',rowSize+'px');
  calendar.toggleAttribute('data-hide-dots',rowSize<dotsMin);
  if(persist)onResize(adjustment);
 };
 const fit=()=>setHeight(rowAdjustment,measure(),false);
 const stop=installSidebarHeightResize({
  divider,measure,
  apply:size=>{
   const bounds=measure();
   setHeight((size-bounds.defaultHeight)/weeks,bounds,true);
  },
  reset:()=>setHeight(0,measure(),true),
  onBelowMinimum:distance=>{if(compact.matches&&distance>=24)onClose();},
  observe:[calendar,heading,list,boundary],
 });
 fit();
 window.addEventListener('resize',fit);
 return ()=>{stop();window.removeEventListener('resize',fit);};
}

const tooltipDay='.route-month-day:is([data-route-day-count],[data-night])';
const hoverDelay=500;
const viewportInset=8;

export function installRouteCalendarTooltip(calendar){
 const document=calendar.ownerDocument;
 const window=document.defaultView;
 const hover=window.matchMedia('(hover:hover) and (pointer:fine)');
 const controller=new AbortController();
 const {signal}=controller;
 const tooltip=document.createElement('div');
 const panel=document.createElement('div');
 tooltip.className='route-calendar-tooltip';
 tooltip.hidden=true;
 // The date button's accessible name already includes both facts.
 tooltip.setAttribute('aria-hidden','true');
 panel.className='ui-panel';
 tooltip.append(panel);
 document.body.append(tooltip);
 let anchor=null,timer;

 function hide(){
  window.clearTimeout(timer);
  tooltip.hidden=true;
  anchor=null;
 }
 function show(){
  const count=anchor.dataset.routeDayCount||0;
  const summary=document.createElement('span');
  summary.textContent='Пунктов в маршруте: '+count;
  panel.replaceChildren(summary);
  if(anchor.hasAttribute('data-night')){
   const stay=document.createElement('span');
   stay.textContent='Подтверждённая ночёвка';
   panel.append(stay);
  }
  tooltip.hidden=false;
  const rect=anchor.getBoundingClientRect();
  const {width,height}=tooltip.getBoundingClientRect();
  const above=rect.bottom+height+viewportInset>window.innerHeight&&rect.top>=height+viewportInset;
  const left=Math.max(viewportInset,Math.min(rect.left+(rect.width-width)/2,document.documentElement.clientWidth-width-viewportInset));
  tooltip.toggleAttribute('data-above',above);
  tooltip.style.left=left+'px';
  tooltip.style.top=(above?rect.top-height:rect.bottom)+'px';
 }
 function schedule(day){
  if(!day||day===anchor)return;
  hide();
  anchor=day;
  timer=window.setTimeout(show,hoverDelay);
 }
 function leave(event){
  if(!anchor)return;
  const next=event.relatedTarget;
  if(next&&(anchor.contains(next)||tooltip.contains(next)))return;
  if(event.type==='pointerout'&&anchor.matches(':focus-visible'))return;
  if(event.type==='focusout'&&hover.matches&&(anchor.matches(':hover')||tooltip.matches(':hover')))return;
  hide();
 }
 calendar.addEventListener('pointerover',event=>{
  if(!hover.matches||event.pointerType==='touch'||event.buttons)return;
  const day=event.target.closest(tooltipDay);
  if(day&&!day.contains(event.relatedTarget))schedule(day);
 },{signal});
 calendar.addEventListener('pointerout',leave,{signal});
 tooltip.addEventListener('pointerout',leave,{signal});
 calendar.addEventListener('focusin',event=>{
  if(event.target.matches(':focus-visible'))schedule(event.target.closest(tooltipDay));
 },{signal});
 calendar.addEventListener('focusout',leave,{signal});
 window.addEventListener('pointerdown',hide,{capture:true,signal});
 window.addEventListener('scroll',hide,{capture:true,signal});
 window.addEventListener('resize',hide,{signal});
 document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&anchor)hide();
 },{signal});
 return ()=>{hide();controller.abort();tooltip.remove();};
}
