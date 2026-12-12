import {createRoutePlanningUI} from '../public/route-planning-ui.js';
import {routeIcon} from '../public/route-ui.js';
const {model,ids,app}=await fetch('/model.json').then(r=>r.json()),canvas=document.querySelector('#review-canvas');
document.querySelector('#review-app').href=app;
let display={view:'month',focusDay:'2035-01-04',today:'2035-01-04',kind:'',state:'',search:''};
const toast=message=>document.querySelector('#review-status').textContent=message;
const ui=createRoutePlanningUI({canvas,api:async(path,options)=>{if(!options&&path.endsWith('/reminder'))return {reminder:null};throw Error('Сохранение доступно в полной тестовой сборке. Здесь показаны те же компоненты.');},getUsers:()=>[],getZone:()=>({revision:1,changes:[{at:-8640000000000000,zone:'Asia/Taipei',region:'Тайвань'}]}),notifications:()=>({status:()=>({detail:'Демонстрационный режим',noDevices:true})}),openSettings:()=>{},onRefresh:async()=>{},onDay:day=>{display.focusDay=day;ui.render(display);},onMonth:delta=>{const d=new Date(display.focusDay+'T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+delta);display.focusDay=d.toISOString().slice(0,10);ui.render(display);},toast});
ui.update(model,true);ui.render(display);
for(const button of document.querySelectorAll('[data-review]'))button.onclick=()=>{
 const map={preparation:['item',ids.buy.item],tower:['placement',ids.tower.placement],stay:['placement',ids.hotel.placement],transport:['placement',ids.transport.placement],booking:['booking',ids.booking.booking],document:['document',ids.document.document],decision:['item','demo-choice']};
 if(button.dataset.review==='route'){display.view='list';ui.render(display);canvas.scrollIntoView({block:'start'});}else ui.open(...map[button.dataset.review]);
};
document.querySelector('#review-theme').innerHTML=routeIcon('sliders')+'<span>Сменить тему</span>';
document.querySelector('#review-theme').onclick=()=>{const theme=document.documentElement.dataset.theme==='dark'?'light':'dark';document.documentElement.dataset.theme=theme;document.documentElement.style.colorScheme=theme;try{localStorage.setItem('taiwan-map-theme',theme)}catch{}};
