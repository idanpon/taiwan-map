import {createRoutePlanningUI} from '../public/route-planning-ui.js';
import {routeIcon,routeIssueList} from '../public/route-ui.js';
import {issuesHtml} from '../public/route-planning-view.js';
import {installDatePicker} from '../public/date-picker.js';
import {mountTargetsPreview} from './planning-targets-preview.js';
const {model,ids,app}=await fetch('/model.json').then(r=>r.json()),canvas=document.querySelector('#review-canvas');
document.querySelector('#review-app').href=app;
const today='2035-01-04';
installDatePicker(document,{today:()=>today});
const toast=message=>document.querySelector('#review-status').textContent=message;
const api=async(path,options)=>{
 if(!options&&path.endsWith('/reminder'))return {reminder:null};
 const match=/^\/api\/documents\/([^/]+)(\/content)?$/.exec(path);
 const doc=match&&model.sources.documents.find(doc=>doc.id===match[1]&&doc.kind==='file');
 if(doc){
  if(match[2])return fetch('/demo-ticket.pdf').then(response=>response.blob());
  return {documents:[{...doc,asset:model.sources.document_assets.find(asset=>asset.id===doc.asset_id)}]};
 }
 throw Error('Сохранение доступно в полной тестовой сборке. Здесь показаны те же компоненты.');
};
const ui=createRoutePlanningUI({canvas,api,getUsers:()=>[],getZone:()=>({revision:1,changes:[{at:-8640000000000000,zone:'Asia/Taipei',region:'Тайвань'}]}),notifications:()=>({status:()=>({detail:'Демонстрационный режим',noDevices:true})}),openSettings:()=>{},onRefresh:async()=>{},toast});
ui.update(model,true);ui.render({today});
const examples={
 'ticket-no-file':['service',ids.hotelService.service],
 'ticket-one-file':['service',ids.ticket.service],
 'ticket-many-files':['service',ids.eveningTicket?.service],
 'ticket-task':['item',ids.ticketTask.item],
 'evening-task':['item',ids.eveningTask?.item],
 'train-task':['item',ids.railPurchase?.item],
 'evening-placement':['placement',ids.evening.placement]
};
for(const button of document.querySelectorAll('[data-review]'))button.onclick=()=>{
 const map={preparation:['item',ids.buy.item],tower:['placement',ids.tower.placement],stay:['placement',ids.hotel.placement],transport:['placement',ids.transport.placement],booking:examples['ticket-one-file'],document:['document',ids.document.document],decision:['item','demo-choice']};
 const example=button.dataset.review;
 if(example==='readiness'){ui.render({focusDay:'2035-01-08',state:'active'});const button=canvas.querySelector('.route-mobile-tools [data-route-action="preparation"]');if(matchMedia('(max-width:1000px)').matches)button.click();else canvas.scrollIntoView({block:'start'});return;}
 if(examples[example]){ui.open(...examples[example]);return;}
 ui.open(...map[example]);
};
const selectedExample=new URLSearchParams(location.search).get('example');
const warningsExample=document.getElementById('review-warnings');
warningsExample.querySelector('[data-review-warnings]').innerHTML=
 routeIssueList('Войдут в выбор во всех вариантах',[{when:'15:00–15:45',title:'Обед в Тайчжуне'}])+
 routeIssueList('Время пересекает два выбора',[
  {when:'10:00–12:00',title:'Утро в Тайбэе'},{when:'14:00–16:00',title:'Планы в Бэйтоу'}
 ],{blocking:true})+
 issuesHtml([{blocking:true,code:'SCHEDULE_OVERLAP',refs:[],values:{}}],model.sources);
if(selectedExample==='warnings')warningsExample.open=true;
const targetsExample=document.getElementById('review-targets');
targetsExample.addEventListener('toggle',()=>{
 const root=document.getElementById('review-targets-example');
 if(targetsExample.open&&!root.hasChildNodes())mountTargetsPreview(root);
});
if(selectedExample==='variant-targets')targetsExample.open=true;
if(['evening-task','train-task'].includes(selectedExample)&&examples[selectedExample]?.[1])ui.open(...examples[selectedExample]);
for(const button of document.querySelectorAll('[data-review]')){
 if(button.dataset.review===selectedExample){button.click();break;}
}
document.querySelector('#review-theme').innerHTML=routeIcon('sliders')+'<span>Сменить тему</span>';
document.querySelector('#review-theme').onclick=()=>{const theme=document.documentElement.dataset.theme==='dark'?'light':'dark';document.documentElement.dataset.theme=theme;document.documentElement.style.colorScheme=theme;try{localStorage.setItem('taiwan-map-theme',theme)}catch{}};
