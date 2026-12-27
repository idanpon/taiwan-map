import {createFilePreview} from './route-file-preview.js';
import {softRow} from './soft-row.js';
import {readClientConfiguration,sessionStores,trackTouchInput,escapeHtml as esc} from './client-runtime.js';
import {planningPlaceSummary,planningConflictContent,hydratePlanningLinks} from './planning-links.js';
import {createGoogleMapsOpener,googleMapsUrl} from './place-maps.js';
import {copyTextControl,installPlaceCopy} from './copy-text.js';
import {createPlaceTagControls} from './place-tag-controls.js';
import {tagDefinitions,tagIcon,tagsHeading,tagsDetails,matchesTags,taipeiDay} from './place-tags.js';
import {installDatePicker} from './date-picker.js';
import {createApiClient,networkFailure} from './api-client.js';
import {reviewPlaceState} from './place-state-review.js';
import {createAccountUI} from './accounts.js';
import {cityOptions,statusAppearance,hoursVerification,hoursOverview,placeCountLabel} from './map-model.js';
import {fixedPlaceStatuses} from './place-statuses.js';
import {categoryIcon as icon} from './categories.js';
import {createHelpUI} from './help.js';
import {createThemeUI} from './theme.js';
import {createMapView} from './map-view.js';
import {installMapMarkerActions} from './map-marker-actions.js';
import {createAuthStartup,createLoadingScreenUI} from './auth-startup.js';
import {createPlaceLifecycleUI} from './place-lifecycle.js';
import {installSheetSwipe} from './sheet-swipe.js';
import {fitSheetTitle} from './sheet-title.js';
import {createNotice} from './notice.js';
import {createPlaceRatings} from './place-ratings.js';
import {installSidebarResize} from './sidebar-resize.js';
const $=id=>document.getElementById(id);
trackTouchInput(document);
const closeDatePicker=installDatePicker(document,{today:taipeiDay});
const config=window.TAIWAN_CONFIG||{apiBase:'',requiresApi:false};
const {apiBase,configurationError,authMode}=readClientConfiguration(config,{missing:'Сервер данных ещё не подключён. Адрес API будет добавлен после настройки VPS.',invalid:'В настройках сайта указан некорректный HTTPS-адрес API.'});
const testStand=config.testStand===true;

let planning=null,loadSequence=0;
let data,map,selected=null,city='',types=new Set(),status='',query='',tags=new Set(),dirty=false,busy=false,tagDirty=false,tagControls;
function resetDirty(){dirty=false;tagDirty=false}
function syncPlaceChanges(p){
 const form=$('state-form');
 dirty=tagDirty||$('place-status').value!==(p.status_id||'')||$('place-note').value!==(p.note||'');
 $('save-state').disabled=!dirty||form.hasAttribute('aria-busy');
 if(!dirty){
  $('place-state-review')?.remove();
  $('place-save-error').textContent='';
 }
}
const themeUI=createThemeUI({document,window,onChange:value=>{map?.setTheme(value);if(data)render()}});
const notice=createNotice($('toast'));
const placeRatings=createPlaceRatings({api,notice});
const toast=(message,tone='neutral')=>notice.show(message,{tone});
const {storage,legacyStorage}=sessionStores(window);
const transport=createApiClient({apiBase,authMode,storage,legacyStorage,onUnauthorized:()=>{
 if(startup?.running)return;
 if(testStand){showLogin();return}
 void load().then(()=>toast('Вход завершился. Карта доступна для просмотра.')).catch(e=>toast(e.message));
}});
async function api(path,options={}){if(configurationError)throw new Error(configurationError);return transport(path,options)}
async function exportData(event){event.preventDefault();try{const content=await api('/api/export');const blob=new Blob([JSON.stringify(content,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download='taiwan-map.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}catch(e){toast(e.message)}}
let accountUI,placeUI,startup;
const canEdit=()=>['admin','editor'].includes(data?.user?.role);
const compactMap=matchMedia('(max-width:1000px)');
const openGoogleMaps=createGoogleMapsOpener(window);
const placeGroup=$('place-group');
const placeGroupList=$('place-group-list');
let openGroupKey;
const groupSwipe=installSheetSwipe({
 card:placeGroup,document,enabled:()=>placeGroup.open,close:()=>placeGroup.close()
});
placeGroup.querySelector('.ui-overlay-close').onclick=()=>placeGroup.close();
placeGroup.addEventListener('close',()=>{if(!placeGroup.open)groupSwipe.cancel()});
placeGroupList.onclick=event=>{
 const row=event.target.closest('[data-group-place]');
 if(row)openPlace(row.dataset.groupPlace);
};
function mapMarkerActionsAllowed(){
 return !busy&&!$('application').inert&&!document.querySelector('dialog:modal');
}
installMapMarkerActions($('map'),{
 actionsFor(id){
  if(!compactMap.matches||!mapMarkerActionsAllowed())return [];
  const place=data?.places.find(value=>value.id===id);
  if(!place)return [];
  return canEdit()&&place.status_id!=='visited'?['maps','visited']:['maps'];
 },
 onAction:runMarkerAction,
 canHoldGroup:()=>compactMap.matches&&mapMarkerActionsAllowed(),
 onHoldGroup:openPlaceGroup
});
function showLogin(){
 notice.clear();
 closeDatePicker();
 if(placeGroup.open)placeGroup.close();
 if(testStand&&data){
  filePreview.close();
  ++loadSequence;data=null;planning=null;selected=null;openGroupKey=null;
  resetDirty();map?.dispose();map=null;
  for(const id of ['place-list','detail','place-group-list','help-content'])$(id).replaceChildren();
  $('detail').hidden=true;$('application').classList.remove('detail-open');
  placeUI?.close();$('accounts-dialog').close();$('help-dialog').close();
  $('application').hidden=true;document.body.classList.remove('app-active');
 }
 $('auth-loading').hidden=true;$('auth-content').hidden=false;$('login').hidden=false;
 $('login').classList.toggle('login-overlay',Boolean(data));
 $('login-back').hidden=!data;$('application').inert=Boolean(data);accountUI?.showLogin();$('username').focus({preventScroll:true});
}
function closeLogin(){if(!data)return;$('login').hidden=true;$('application').inert=false;$('login').classList.remove('login-overlay');accountUI?.hideLogin();$('login-open').focus({preventScroll:true})}
$('login-open').onclick=showLogin;$('login-back').onclick=closeLogin;

function setSidebar(open){
 $('places-panel').classList.toggle('mobile-open',open);
 $('mobile-toggle').setAttribute('aria-expanded',String(open));
}
function closeDetail(restoreFocus=false,{recenter=true}={}){
 if($('detail').hidden)return true;
 if(busy){toast('Дождитесь завершения сохранения.');return false}
 if(dirty&&!window.confirm('Изменения не сохранены. Закрыть карточку без сохранения?'))return false;
 const id=selected,p=data?.places.find(p=>p.id===id);detailSwipe.cancel();selected=null;resetDirty();$('detail').hidden=true;$('application').classList.remove('detail-open');render();if(p&&recenter)map?.centerPlace(p);
 if(restoreFocus){const card=Array.from(document.querySelectorAll('[data-place]')).find(el=>el.dataset.place===id);const target=matchMedia('(max-width:1000px)').matches?$('fit'):card||$('fit');target.focus({preventScroll:true})}
 return true;
}
const detailCard=$('detail');
const {filePreview,viewFile}=createFilePreview(api,id=>planning?.sources.documents.find(doc=>doc.id===id));
detailCard.addEventListener('click',event=>{
 const trigger=event.target.closest('#place-planning-links [data-route-action="view-file"]');
 if(trigger&&data?.user&&planning?.schema_version===3)void viewFile(trigger.dataset.id,trigger);
});
// Keep the return point only on this map history entry, including non-hash opens.
detailCard.addEventListener('click',event=>{
 const link=event.target.closest('.map-planning-link');
 if(!link||!selected||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
 if(dirty||busy){event.preventDefault();toast(busy?'Дождитесь сохранения.':'Сначала сохраните изменения в карточке места.');return;}
 const scroll=link.closest('.ui-overlay-body').scrollTop;
 history.replaceState({...history.state,routeMapReturn:{id:selected,hash:link.hash,scroll}},'');
});
function takeMapReturn(){
 const state=history.state;
 if(!state?.routeMapReturn)return;
 const {routeMapReturn,...rest}=state;
 history.replaceState(rest,'');
 if(!location.hash&&data.user&&data.places.some(p=>p.id===routeMapReturn.id))return routeMapReturn;
}
const detailSwipe=installSheetSwipe({card:detailCard,document,enabled:()=>!detailCard.hidden&&!placeGroup.open&&!busy&&!$('application').inert&&!document.querySelector('dialog:modal'),close:()=>closeDetail()});
function getCategory(p){return data.categories.find(c=>c.id===p.category_id)}
function getStatus(p){const value=data.statuses.find(s=>s.id===p.status_id);return value?statusAppearance(value,themeUI.value):undefined}
function visible(){return data.places.filter(p=>(!city||p.city===city)&&(!types.size||types.has(p.category_id))&&(!status||(status==='none'?!p.status_id:p.status_id===status))&&matchesTags(p.tags,tags)&&(!query||`${p.name} ${p.local_name} ${p.summary} ${p.address}`.toLowerCase().includes(query)))}
function populateFilters(){
 const cities=cityOptions(data.places);if(city&&!cities.some(c=>c.name===city))city='';
 $('city-filter').innerHTML=`<option value="">Все места · ${data.places.length}</option>`+cities.map(c=>`<option value="${esc(c.name)}">${esc(c.name)} · ${c.count}</option>`).join('');$('city-filter').value=city;
 $('category-filters').innerHTML=data.categories.map(c=>`<button class="ui-chip ${types.has(c.id)?'active':''}" data-category="${esc(c.id)}" aria-pressed="${types.has(c.id)}">${icon(c.icon)}${esc(c.label)}</button>`).join('');
 $('tag-filters').innerHTML=tagDefinitions.map(t=>`<button type="button" class="ui-chip ${tags.has(t.id)?'active':''}" data-tag="${t.id}" aria-pressed="${tags.has(t.id)}">${tagIcon(t.icon)}${esc(t.filterLabel||t.label)}</button>`).join('');
 const previous=$('status-filter').value;$('status-filter').innerHTML='<option value="">Все статусы</option><option value="none">Без статуса</option>'+data.statuses.map(s=>`<option value="${esc(s.id)}">${esc(s.label)}</option>`).join('');$('status-filter').value=previous;
}
function render(){if(!data)return;const ps=visible();$('place-count').textContent=`${ps.length} из ${data.places.length} мест`;$('map-label').textContent=`${city||'Тайвань'} · ${ps.length} мест`;
 $('place-list').innerHTML=ps.length?ps.map(p=>{const c=getCategory(p),s=getStatus(p);return `<button class="place-card ui-list-item ${selected===p.id?'selected':''}" data-place="${esc(p.id)}" aria-pressed="${selected===p.id}" style="--category:${c.color};--category-bg:${c.color}14;--status:${s?.color||'#697568'};--status-opacity:${s?.opacity??1};--status-symbol:${s?.symbolColor||'#ffffff'};--status-text:${s?.textColor||'var(--ui-text-muted)'}"><span class="place-icon">${icon(c.icon)}</span><span class="place-card-content"><span class="place-name">${esc(p.name)}</span><span class="place-meta">${esc(p.city)} <span>·</span> ${esc(c.label)}</span><span class="card-status"><i class="status-dot" aria-hidden="true">${esc(s?.symbol||'')}</i> ${esc(s?.label||'Без статуса')}</span></span></button>`}).join(''):'<p class="empty">Под эти фильтры пока нет мест.<br>Попробуйте другой статус или сбросьте фильтры.</p>';
 if(selected&&!ps.some(p=>p.id===selected)&&!dirty){const p=data.places.find(p=>p.id===selected);if(p)map?.centerPlace(p);selected=null;$('detail').hidden=true;$('application').classList.remove('detail-open');resetDirty()}renderMarkers(ps);
}
function renderMarkers(ps=visible()){
 map?.setPlaces(ps.map(p=>({...p,category:getCategory(p),status:getStatus(p)})),selected);
 if(placeGroup.open){
  const group=map.getGroup(openGroupKey);
  if(group.length>1)renderPlaceGroup(group);
  else placeGroup.close();
 }
}
function initMap(){
 map=createMapView({container:$('map'),statusElement:$('map-status'),statusText:$('map-status-text'),retryButton:$('map-retry'),listButton:$('map-list'),zoomIn:$('map-zoom-in'),zoomOut:$('map-zoom-out'),listToggle:$('mobile-toggle'),northButton:$('map-north'),theme:themeUI.value,onSelect:openPlace,onSelectGroup:openPlaceGroup});
}
function renderPlaceGroup(group){
 const focused=document.activeElement?.dataset.groupPlace;
 $('place-group-title').textContent=placeCountLabel(group.length)+' в этой точке';
 placeGroupList.classList.add('ui-soft-list');
 placeGroupList.innerHTML=group.map(({id,name,category,status})=>softRow({title:name,meta:category.label+' · '+(status?.label||'Без статуса'),icon:icon(category.icon),tone:category.color,attributes:`data-group-place="${esc(id)}"`})).join('');
 if(focused){
  const row=Array.from(placeGroupList.querySelectorAll('[data-group-place]')).find(el=>el.dataset.groupPlace===focused);
  (row||$('place-group-title')).focus({preventScroll:true});
 }
}
function openPlaceGroup(key){
 if(!mapMarkerActionsAllowed())return;
 if(dirty){toast('Сначала сохраните изменения в открытой карточке.');return}
 const group=map.getGroup(key);
 if(group.length<2)return;
 closeDetail(false,{recenter:false});
 openGroupKey=key;
 renderPlaceGroup(group);
 if(!placeGroup.open){
  $('map').querySelector('[data-map-group="'+CSS.escape(key)+'"]')?.focus({preventScroll:true});
  placeGroup.show();
 }else $('place-group-title').focus({preventScroll:true});
}
function fit(){map?.fit()}
function detail(p){detailSwipe.cancel();resetDirty();tagControls=undefined;const c=getCategory(p),s=getStatus(p),links=p.links.filter(l=>/^https:\/\//.test(l.url));$('detail').style.setProperty('--category',c.color);
 $('detail').innerHTML=`<div class="ui-overlay-heading"><div><p class="eyebrow">${esc(p.city)} / ${esc(c.label)}</p><h2 id="detail-heading" class="ui-overlay-title" tabindex="-1" aria-label="${esc(p.name)}">${copyTextControl(p.name,'name',esc)}</h2></div><button type="button" class="ui-overlay-close ui-button ui-button--quiet ui-button--icon" id="detail-close" aria-label="Закрыть карточку">×</button></div><div class="ui-overlay-body"><div class="detail-tags" id="detail-tags">${tagsHeading(p.tags,esc)}</div>${p.local_name?`<p class="local-name">${copyTextControl(p.local_name,'local_name',esc)}</p>`:''}<p class="detail-summary">${esc(p.summary)}</p><div class="detail-info"><strong>Часы · Тайвань (UTC+8)</strong><p>${esc(p.hours.label)}</p>${p.hours.note?`<p class="hours-note">${esc(p.hours.note)}</p>`:''}<strong>Адрес</strong><p>${copyTextControl(p.address,'address',esc)}</p></div><div id="place-tag-details">${tagsDetails(p.tags,esc)}</div><p class="tip">${esc(p.tip)}</p><a class="google-link ui-button ui-button--block" target="_blank" rel="noopener noreferrer" href="${esc(googleMapsUrl(p))}">Открыть в Google Maps ↗</a>${links.length?`<details class="place-links"><summary><span>Ссылки и источники</span>${tagIcon('chevron-down')}</summary><div class="detail-links">${links.map(l=>`<a target="_blank" rel="noopener noreferrer" href="${esc(l.url)}">${esc(l.label)} ↗</a>`).join('')}</div></details>`:''}<div id="place-planning-links">${planningPlaceSummary(planning,p.id,esc)}</div>${data.user?`<form id="state-form"><label for="place-status">Наш статус</label><select id="place-status" class="ui-field ui-field--soft"><option value="">Без статуса</option>${data.statuses.map(s=>`<option value="${esc(s.id)}" ${s.id===p.status_id?'selected':''}>${esc(s.label)}</option>`).join('')}</select><label for="place-note">Заметка к месту</label><textarea class="ui-field ui-field--soft" id="place-note" maxlength="2000" placeholder="Что попробовать или не забыть">${esc(p.note)}</textarea>${canEdit()?'<div id="place-tag-editor"></div>':''}<p id="place-save-error" class="ui-error" role="alert"></p><button type="submit" id="save-state" class="ui-button ui-button--primary ui-button--block">Сохранить</button></form>`:''}<p class="verification">${esc(hoursVerification(p.verified_at))}</p>${canEdit()?'<div class="place-actions"><button type="button" class="ui-button ui-button--quiet" data-place-action="hide">Скрыть место</button><button type="button" class="ui-button ui-button--quiet ui-button--danger" data-place-action="delete">Удалить</button></div>':''}</div>`;
 const ratingSection=document.createElement('section');
 ratingSection.className='place-ratings';
 $('place-planning-links').after(ratingSection);
 placeRatings.mountCard(ratingSection,p);
 if(data.user&&!canEdit()){const form=$('state-form');form.insertAdjacentHTML('afterbegin','<p class="muted">Доступ только для просмотра</p>');form.querySelectorAll('select,textarea').forEach(el=>el.disabled=true);$('save-state').hidden=true;}
 bindTagHints();
 if(canEdit()){
  const form=$('state-form');
  form.oninput=()=>syncPlaceChanges(p);
  form.onchange=event=>{
   syncPlaceChanges(p);
   if(!dirty||busy||$('place-state-review')||$('place-save-error').textContent||$('place-note').value!==(p.note||''))return;
   if(event.target===$('place-status')&&!tagDirty)void saveState(event,p,'status');
   if(event.target.name==='photoSpot'&&$('place-status').value===(p.status_id||'')){
    if(tagControls.onlyPhotoSpotChanged())void saveState(event,p,'photoSpot');
   }
  };
  form.onsubmit=event=>saveState(event,p);
  tagControls=createPlaceTagControls({root:$('place-tag-editor'),place:p,esc,onDirty:value=>{tagDirty=value;syncPlaceChanges(p)}});
 }
 for(const button of $('detail').querySelectorAll('[data-place-action]'))button.onclick=()=>button.dataset.placeAction==='hide'?placeUI.hide(p):placeUI.remove(p);
 $('detail').hidden=false;$('application').classList.add('detail-open');fitSheetTitle(detailCard);$('detail-close').onclick=()=>closeDetail(true);
}
function focusPlaceOnMap(p){
 if(!map)return;
 const card=detailCard.getBoundingClientRect(),viewport=$('map').getBoundingClientRect();
 const compact=matchMedia('(max-width:1000px)').matches;
 const bottomGap=compact?Number.parseFloat(getComputedStyle(detailCard).bottom)||0:0;
 const coveredHeight=Math.min(viewport.height,detailCard.offsetHeight+bottomGap);
 const coveredWidth=Math.max(0,Math.min(viewport.width,viewport.right-card.left));
 const offset=compact?[0,-coveredHeight/2]:[-coveredWidth/2,0];
 map.focusPlace(p,offset);
}
function openPlace(id,{keepMapCredits=false}={}){
 if(busy)return;
 if(dirty){if(id!==selected)toast('Сначала сохраните изменения в открытой карточке.');return}
 const p=data.places.find(p=>p.id===id);
 if(!p)return;
 if(placeGroup.open)placeGroup.close();
 detailCard.toggleAttribute('data-keep-map-credits',keepMapCredits);
 selected=id;
 detail(p);render();setSidebar(false);focusPlaceOnMap(p);
 $('detail-heading').focus({preventScroll:true});
}

function bindTagHints(){for(const button of $('detail').querySelectorAll('[data-tag-info]'))button.onclick=()=>toast(tagDefinitions.find(t=>t.id===button.dataset.tagInfo).tooltip)}

async function writePlaceState(place,statusId,note,tags={}){
 const payload={version:place.version,note,status_id:statusId,...tags};
 const result=await api(`/api/places/${encodeURIComponent(place.id)}/state`,{method:'PUT',body:JSON.stringify(payload)});
 Object.assign(place,{note,status_id:statusId,...result});
}

function showPlaceSaved(place,becameVisited){
 if(!becameVisited||!placeRatings.offer([place]))toast('Изменения сохранены.','success');
}

function runMarkerAction(id,action){
 if(dirty){toast('Сначала сохраните изменения в открытой карточке.');return}
 const place=data.places.find(value=>value.id===id);
 if(!place)return;
 if(action==='maps'){
  openGoogleMaps(place);
 }else if(canEdit()&&place.status_id!=='visited'){
  void markPlaceVisited(place);
 }
}

async function markPlaceVisited(place){
 busy=true;
 ++loadSequence;
 try{
  await writePlaceState(place,'visited',place.note);
  render();
  const statusField=$('place-status');
  if(selected===place.id&&statusField&&!dirty){
   statusField.value='visited';
   document.querySelector('#detail .planning-status-conflict')?.remove();
   placeRatings.refreshCard(place);
  }
  showPlaceSaved(place,true);
 }catch(error){
  if(error.details?.code==='planning_decision_required'){
   const decision=error.details.decisions?.[0];
   notice.show(error.message,{tone:'warning',action:decision&&{
    label:'В План',
    run:()=>location.assign('./planning.html#item='+encodeURIComponent(decision.id))
   }});
  }else if([404,409].includes(error.status)){
   try{
    if(!dirty)await load();
    toast(error.message,'warning');
   }catch(refreshError){toast(refreshError.message,'warning')}
  }else toast(error.message,'warning');
 }finally{
  busy=false;
 }
}

function undoPlaceChange(p,previous){
 const {id,version,tags_version}=p;
 return {label:'Отменить',run:async()=>{
  if(!canEdit()||busy||dirty)return toast('Сначала завершите изменения в карточке.');
  const current=data.places.find(x=>x.id===id);
  if(!current||current.version!==version||current.tags_version!==tags_version)
   return toast('Место уже изменилось. Проверьте карточку.','warning');
  busy=true;
  const form=$('state-form');
  if(form)form.inert=true;
  try{
   const tags=previous.photoSpot==null?{}:{tags:{photoSpot:previous.photoSpot},tags_version};
   await writePlaceState(current,previous.statusId,current.note,tags);
   render();
   if(selected===id)detail(current);
   toast('Изменение отменено.','success');
  }catch(error){
   if(error.status===409)await load().catch(()=>{});
   toast(error.message,'warning');
  }finally{busy=false;if(form)form.inert=false;}
 }};
}

function placeSaveError(message){
 const field=$('place-save-error');
 if(!field){toast(message,'warning');return;}
 field.textContent=message;
 field.scrollIntoView({block:'nearest'});
}

function showPlaceReview(conflicts){
 if(!dirty){toast('Эти изменения уже сохранены.','success');return;}
 const panel=document.createElement('div');
 panel.id='place-state-review';panel.setAttribute('role','alert');
 const title=document.createElement('strong');
 title.textContent=conflicts.length?'Сейчас на карте':'Другие поля обновлены';
 panel.append(title);
 for(const [label,value] of conflicts){
  const line=document.createElement('div');
  line.textContent=label+' · '+value;
  panel.append(line);
 }
 const hint=document.createElement('div');
 hint.textContent=conflicts.length?'Проверьте поля ниже. При сохранении ваши правки заменят эти данные.':'Ваши правки остались в форме. Проверьте и сохраните их.';
 panel.append(hint);
 $('state-form').prepend(panel);
 panel.scrollIntoView({block:'start'});
}

async function saveState(event,p,quick=null){
 event.preventDefault();if(!canEdit()||busy||!dirty)return;
 let patch;try{patch=tagControls?.patch()||{}}catch(error){toast(error.message);return}
 const note=$('place-note').value,statusId=$('place-status').value||null,tagDraft=tagDirty?tagControls?.snapshot():null;
 const previous={statusId:p.status_id||null,photoSpot:quick==='photoSpot'?Boolean(p.tags?.photoSpot):null};
 const becameVisited=statusId==='visited'&&p.status_id!=='visited';
 const tagPayload=Object.keys(patch).length?{tags:patch,tags_version:p.tags_version}:{};
 const form=$('state-form'),origin=document.activeElement;
 const keyboard=form.contains(origin)&&!document.documentElement.hasAttribute('data-ui-pointer');
 busy=true;form.setAttribute('aria-busy','true');$('place-save-error').textContent='';$('save-state').textContent='Сохраняем…';$('save-state').setAttribute('aria-busy','true');form.querySelectorAll('input,select,textarea,button').forEach(el=>el.disabled=true);tagControls?.setBusy(true);
 try{
  await writePlaceState(p,statusId,note,tagPayload);
  resetDirty();tagControls?.commit(p.tags);
  document.querySelector('#detail .planning-status-conflict')?.remove();
  $('detail-tags').innerHTML=tagsHeading(p.tags,esc);$('place-tag-details').innerHTML=tagsDetails(p.tags,esc);bindTagHints();render();
  placeRatings.refreshCard(p);
  if(quick){
   const action=undoPlaceChange(p,previous);
   if(!becameVisited||!placeRatings.offer([p],{action}))
    notice.show(quick==='status'?'Статус изменён.':patch.photoSpot?'Фотоспот добавлен.':'Фотоспот убран.',{tone:'success',action});
  }else showPlaceSaved(p,becameVisited);
 }catch(error){
  if(error.details?.code==='planning_decision_required'){
   $('place-status').value=p.status_id||'';
   document.querySelector('.planning-status-conflict')?.remove();
   $('state-form').insertAdjacentHTML('beforebegin',planningConflictContent(error.details,esc));
   document.querySelector('#detail .planning-status-conflict').scrollIntoView({block:'nearest'});
   return;
  }
  if(error.status!==409){
   placeSaveError(networkFailure(error.message)?'Не удалось проверить сохранение. Проверьте связь и нажмите «Сохранить» ещё раз.':error.message);
   return;
  }
  try{
   data=await api('/api/data');const current=data.places.find(x=>x.id===p.id);populateFilters();render();
   if(!current){placeSaveError(error.message);return;}
   detail(current);
   if(!canEdit())return;
   const review=reviewPlaceState(p,current,{note,statusId,patch},data.statuses);
   $('place-note').value=review.note;
   $('place-status').value=review.statusId||'';
   if(tagDraft)tagControls.restore(tagDraft);
   syncPlaceChanges(current);
   showPlaceReview(review.conflicts);
  }catch(refreshError){placeSaveError(refreshError.message)}
 }finally{
  busy=false;const currentForm=$('state-form');
  if(currentForm&&canEdit()){currentForm.removeAttribute('aria-busy');currentForm.querySelectorAll('input,select,textarea,button').forEach(el=>el.disabled=false);$('save-state').textContent='Сохранить';$('save-state').removeAttribute('aria-busy')}
  tagControls?.setBusy(false);
  // Disabling the form drops keyboard focus. Never steal it from a newer action.
  if(keyboard&&currentForm&&document.activeElement===document.body&&!document.documentElement.hasAttribute('data-ui-pointer')){
   const next=origin.isConnected&&!origin.disabled?origin:$('place-note');
   next?.focus();
  }
 }
}

async function load({signal}={}){
 const sequence=++loadSequence,wasAuthenticated=Boolean(data?.user),id=selected;
 let next;
 try {
  next=await api(testStand||transport.hasSession()?'/api/data':'/api/public/data',{signal,allowAnonymous:true});
 }catch(error){
  if(testStand||error.status!==401)throw error;
  next=await api('/api/public/data',{signal});
 }
 if(sequence!==loadSequence)return;
 if(data?.user?.id!==next.user?.id)filePreview.close();
 closeDatePicker();data=next;data.statuses=fixedPlaceStatuses(data.statuses);planning=null;
 if(!data.user&&wasAuthenticated){
  resetDirty();$('detail').replaceChildren();$('detail').hidden=true;
  $('application').classList.remove('detail-open');placeUI?.close();$('accounts-dialog').close();$('help-dialog').close();
 }
 const returning=takeMapReturn();
 if(data.user)void hydratePlanningLinks({api,current:data,getCurrent:()=>data,signal,onReady:value=>{
  planning=value;
  const target=$('place-planning-links');
  if(!target||!selected)return;
  target.innerHTML=planningPlaceSummary(planning,selected,esc);
  if(returning?.id!==selected||dirty||document.activeElement!==$('detail-heading'))return;
  const link=[...target.querySelectorAll('.map-planning-link')].find(a=>a.hash===returning.hash);
  if(link){
   link.closest('.ui-overlay-body').scrollTop=returning.scroll;
   link.focus({preventScroll:true});
   link.scrollIntoView({block:'nearest'});
  }
 },onError:error=>toast('Календарь временно недоступен. '+error.message)});
 accountUI?.update();accountUI?.hideLogin();
 $('login').hidden=true;$('application').inert=false;$('application').hidden=false;document.body.classList.add('app-active');
 populateFilters();$('verified').textContent=hoursOverview(data.places);
 if(!map){setSidebar(false);initMap()}
 render();if(id&&data.places.some(p=>p.id===id)&&!dirty)detail(data.places.find(p=>p.id===id));
 if(map)setTimeout(()=>map.resize(),0);
 if(returning&&!dirty)openPlace(returning.id,{keepMapCredits:true});
 else await openPlanningHash();
}
$('login-form').onsubmit=async e=>{e.preventDefault();const button=e.currentTarget.querySelector('button[type=submit]');if(button.disabled)return;button.disabled=true;$('login-error').textContent='';try{await api('/api/login',{method:'POST',body:JSON.stringify({username:$('username').value,password:$('password').value})});accountUI.resetLoginPassword();await load()}catch(err){$('login-error').textContent=err.message}finally{button.disabled=false}};
$('logout').onclick=async()=>{
 if(dirty){toast('Сначала сохраните изменения.');return}
 try{
  await api('/api/logout',{method:'POST'});
  if(testStand)showLogin();
  await accountUI.notifications.signOut();
  if(!testStand){await load();toast('Вы вышли. Карта доступна для просмотра.')}
 }catch(e){toast(e.message)}
};
$('city-filter').onchange=e=>{if(dirty){e.target.value=city;toast('Сначала сохраните изменения.');return}city=e.target.value;render();fit()};
$('category-filters').onclick=e=>{const b=e.target.closest('[data-category]');if(!b)return;if(dirty){toast('Сначала сохраните изменения.');return}const id=b.dataset.category;types.has(id)?types.delete(id):types.add(id);populateFilters();render()};
$('status-filter').onchange=e=>{if(dirty){e.target.value=status;toast('Сначала сохраните изменения.');return}status=e.target.value;render()};
$('search').oninput=e=>{if(dirty){toast('Сначала сохраните изменения.');e.target.value=query;return}query=e.target.value.trim().toLowerCase();render()};
$('tag-filters').onclick=e=>{const b=e.target.closest('[data-tag]');if(!b)return;if(dirty){toast('Сначала сохраните изменения.');return}const id=b.dataset.tag;tags.has(id)?tags.delete(id):tags.add(id);populateFilters();render()};
$('reset').onclick=()=>{if(dirty){toast('Сначала сохраните изменения.');return}city='';types.clear();tags.clear();status='';query='';$('search').value='';$('status-filter').value='';populateFilters();render();fit()};
$('place-list').onclick=e=>{const b=e.target.closest('[data-place]');if(b)openPlace(b.dataset.place)};$('fit').onclick=fit;
$('locate').onclick=()=>{if(!map?.available){toast('Карта недоступна. Места и ссылки доступны в списке.');return}if(!window.isSecureContext||!navigator.geolocation){toast('Геопозиции нужен HTTPS и поддержка браузера.');return}const button=$('locate');button.disabled=true;navigator.geolocation.getCurrentPosition(p=>{button.disabled=false;map?.showPosition(p.coords);toast('Ваше положение показано на карте.');},e=>{button.disabled=false;toast(e.code===1?'Доступ к геопозиции запрещён. Разрешите его в настройках браузера.':'Не удалось определить положение. Попробуйте у окна или на улице.')},{enableHighAccuracy:true,timeout:15000,maximumAge:60000})};
$('map-list').onclick=()=>{setSidebar(true);$('search').focus()};
const helpUI=createHelpUI({$,getData:()=>data,esc,testStand});$('help-open').onclick=()=>helpUI.open();
$('mobile-toggle').onclick=()=>{if(!closeDetail())return;if(placeGroup.open)placeGroup.close();setSidebar(!$('places-panel').classList.contains('mobile-open'));if(map)setTimeout(()=>map.resize(),0)};
let outsidePlacePress=null;
function outsidePlaceCard(target){
 return (placeGroup.open||!detailCard.hidden)&&!document.querySelector('dialog:modal')&&
  !target.closest('#login, #login-open, #detail, #place-group, #help-open, #hidden-places-open, [data-place], .maplibregl-marker, .maplibregl-ctrl, .map-tools, .map-zoom, #map-status, .theme-control, .ui-notice');
}
function movedFromPlacePress(event){
 return Math.hypot(event.clientX-outsidePlacePress.clientX,event.clientY-outsidePlacePress.clientY)>8;
}
document.addEventListener('pointerdown',event=>{
 outsidePlacePress=event.isPrimary&&event.button===0&&outsidePlaceCard(event.target)?event:null;
},true);
document.addEventListener('pointermove',event=>{if(outsidePlacePress&&movedFromPlacePress(event))outsidePlacePress=null},true);
document.addEventListener('pointercancel',()=>{outsidePlacePress=null},true);
document.addEventListener('click',event=>{
 const tap=outsidePlacePress&&!movedFromPlacePress(event);outsidePlacePress=null;
 if(!tap||!outsidePlaceCard(event.target))return;
 if(placeGroup.open)placeGroup.close();
 else if(!closeDetail()){event.preventDefault();event.stopPropagation()}
},true);
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!$('login').hidden&&data){closeLogin();return}if(event.key!=='Escape'||document.querySelector('dialog:modal'))return;if(placeGroup.open){event.preventDefault();placeGroup.close()}else if(!detailCard.hidden){event.preventDefault();closeDetail(true)}else if($('places-panel').classList.contains('mobile-open')){setSidebar(false);$('mobile-toggle').focus()}});
window.addEventListener('resize',()=>{if(map)map.resize();if(!detailCard.hidden)fitSheetTitle(detailCard);if(filePreview.open)fitSheetTitle(filePreview)});
const placesPanel=$('places-panel');
installSidebarResize({
 panel:placesPanel,filters:$('side-filters'),list:$('place-list'),
 heading:placesPanel.querySelector('.list-heading'),footer:placesPanel.querySelector('.side-footer'),
 widthDivider:$('sidebar-width-divider'),heightDivider:$('sidebar-height-divider'),
});
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}});
document.addEventListener('visibilitychange',async()=>{if(document.hidden||!data||dirty||busy||!$('login').hidden||$('accounts-dialog').open)return;try{await load()}catch(e){toast(e.message)}});
installPlaceCopy({root:$('detail'),getPlace:()=>data?.places.find(p=>p.id===selected),toast});
$('export-data').onclick=exportData;
placeUI=createPlaceLifecycleUI({api,$,esc,getData:()=>data,toast,onBusy:value=>{busy=value},canOpen:()=>{if(dirty||busy){toast('Сначала сохраните изменения.');return false}return true},canChange:(place,question)=>{if(busy)return false;const warning=dirty?'Несохранённые изменения в карточке будут потеряны.':'';return !(question||warning)||window.confirm([question,warning].filter(Boolean).join('\n\n'))},onChange:(place,action)=>{
 const removedSelection=place.id===selected;
 if(removedSelection){map?.centerPlace(place);resetDirty();selected=null;$('detail').hidden=true;$('application').classList.remove('detail-open')}
 data.places=data.places.filter(p=>p.id!==place.id);
 if(action==='restore')data.places.push(place);
 populateFilters();$('verified').textContent=hoursOverview(data.places);render();
 if(removedSelection){
  const target=matchMedia('(max-width:1000px)').matches?$('fit'):$('hidden-places-open');
  target.focus({preventScroll:true});
 }
}});
accountUI=createAccountUI({api,$,esc,testStand,load,toast,showLogin,getData:()=>data,canOpen:()=>{if(dirty||busy){toast('Сначала сохраните изменения.');return false}return true}});
const loadingScreen=createLoadingScreenUI({$,message:'Загружаем карту…'});
startup=createAuthStartup({initialize:signal=>accountUI.init(signal),load:signal=>load({signal}),onLoading:()=>loadingScreen.show(),onLogin:showLogin,onError:message=>loadingScreen.error(message)});
$('auth-retry').onclick=()=>startup.run();
if(configurationError){loadingScreen.error(configurationError)}else void startup.run();

async function openPlanningHash(){
 if(!data)return;const params=new URLSearchParams(location.hash.slice(1)),id=params.get('place');
 if(!id)return;const p=data.places.find(p=>p.id===id);
 if(p){if(!visible().some(p=>p.id===id)){city='';types.clear();tags.clear();status='';query='';$('search').value='';$('status-filter').value='';populateFilters();toast('Фильтры сброшены, чтобы показать выбранное место.')}openPlace(id,{keepMapCredits:true})}
 else if(data.user){$('hidden-places-open').click();toast('Место скрыто или удалено. Скрытые места можно вернуть из этого списка.')}
 else toast('Место скрыто или удалено. Связанная запись календаря сохранена.');
 history.replaceState(null,'',location.pathname+location.search);
}
window.addEventListener('hashchange',()=>{if(!dirty&&!busy)void openPlanningHash()});
