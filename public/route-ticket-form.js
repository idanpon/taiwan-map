import {shortZone} from './route-time.js';
import {escapeHtml as esc} from './client-runtime.js';
import {activePlacement,live} from './planning-readiness.js';
import {reachablePreparationItems} from './planning-preparation-graph.js';
import {localInput,instantInput,ref} from './route-planning-model.js';
import {input,select,area,form,values,serviceInput} from './route-planning-forms.js';
import {routeIcon as icon,pill,pills,disclosure,actionButton} from './route-ui.js';

const bookable=n=>live(n)&&n.lifecycle==='active'&&['admission','accommodation','transport'].includes(n.kind);
const kinds={admission:'Билет на посещение',stay:'Бронь проживания',transport:'Билет на транспорт'};
const categoryFor={admission:'activity',stay:'lodging',transport:'other'};
export function ticketCandidates(s,taskId){
 const direct=new Set(s.need_tasks.filter(l=>live(l)&&l.task_id===taskId).map(l=>l.need_id));
 const own=s.needs.filter(n=>bookable(n)&&direct.has(n.id));if(own.length)return own;
 const reachable=reachablePreparationItems(s,taskId);
 const targets=new Set(s.placements.filter(p=>activePlacement(s,p)&&reachable.has(p.item_id)).map(p=>p.id));
 const ids=new Set(s.need_targets.filter(l=>live(l)&&targets.has(l.placement_id)).map(l=>l.need_id));
 return s.needs.filter(n=>bookable(n)&&ids.has(n.id));
}
export function ticketDefaults(s,taskId,needId=null){
 const candidates=ticketCandidates(s,taskId),need=s.needs.find(n=>bookable(n)&&n.id===(needId??(candidates.length===1?candidates[0].id:null)));
 const targets=new Set(s.need_targets.filter(t=>live(t)&&t.need_id===need?.id).map(t=>t.placement_id));
 const placements=s.placements.filter(p=>activePlacement(s,p)&&targets.has(p.id));
 const p=placements.length===1?placements[0]:null,item=s.items.find(i=>i.id===p?.item_id),task=s.items.find(i=>i.id===taskId);
 let transport=item?.transport||item?.transport_json;try{if(typeof transport==='string')transport=JSON.parse(transport);}catch{transport=null;}
 const kind=({admission:'admission',accommodation:'stay',transport:'transport'})[need?.kind]||'admission';
 const exact=p?.precision==='exact',validity=kind==='stay'&&p?.date_start&&p?.date_end?'date_range':exact&&p.starts_at&&(kind!=='transport'||p.ends_at)?kind==='transport'?'exact_interval':'exact_start':'unknown';
 return {need,candidates,placements,kind,category:kind==='transport'?({plane:'air',train:'rail'})[transport?.mode]||'other':categoryFor[kind],title:item?.title||need?.label||task?.title||'',
  validity,starts_at:exact?localInput(p?.starts_at,p?.start_timezone):'',ends_at:exact?localInput(p?.ends_at,p?.end_timezone):'',
  date_start:p?.date_start||'',date_end:p?.date_end||'',start_timezone:p?.start_timezone||'Asia/Taipei',end_timezone:p?.end_timezone||p?.start_timezone||'Asia/Taipei',
  capacity_units:need?.required_units??'',unit_type:need?.unit_type||'unspecified'};
}
const validityOptions=kind=>kind==='stay'?{date_range:'Даты проживания',unknown:'Уточню позже'}:kind==='transport'?{exact_interval:'Вылет / отправление и прибытие',unknown:'Уточню позже'}:{exact_start:'Вход в указанное время',date_range:'Действует в эти даты',open_window:'Любое время в интервале',unknown:'Без уточнённого времени'};
function existingTickets(s,needId){
 const ids=new Set(s.need_services.filter(l=>live(l)&&l.need_id===needId).map(l=>l.service_id));
 const rows=s.services.filter(r=>live(r)&&ids.has(r.id)&&!['cancelled','superseded'].includes(r.state));
 return rows.length?disclosure('Уже связанные билеты и брони',`<p class="route-caption">Новый билет будет добавлен отдельно. Для исправления существующего откройте его карточку.</p><div class="route-actions">${rows.map(r=>actionButton('open','service:'+r.id,esc(r.title),'quiet','ticket')).join('')}</div>`,{count:rows.length}):'';
}
export function ticketFormHtml(s,taskId){
 const d=ticketDefaults(s,taskId),available=d.candidates.length?d.candidates:s.needs.filter(bookable),known=Boolean(d.need);
 const context=known?`<input type="hidden" name="need_id" value="${esc(d.need.id)}"><p class="route-ticket-context">${icon('link')}<span>${esc(d.need.label)}</span></p>`:select('need_id','Для какого пункта',{'':'Сохранить в реестре без привязки',...Object.fromEntries(available.map(n=>[n.id,n.label]))});
 return form(`<div class="route-ticket-intro">${pills([pill(kinds[d.kind],'accent','ticket'),pill('Подтверждён','success','complete')])}<p class="route-caption">Сохраните уже полученный билет или подтверждение брони.</p></div>${context}<div data-ticket-existing>${existingTickets(s,d.need?.id)}</div>${input('title','Название',d.title,'text','required maxlength="160"')}
 <fieldset class="route-ticket-document"><legend>Файл или ссылка</legend><div class="route-document-modes">${[['file','Файл','file'],['link','Ссылка','link'],['none','Позже','clock']].map(([value,label,symbol])=>`<label><input type="radio" name="document_mode" value="${value}" ${value==='file'?'checked':''}>${icon(symbol)}<span>${label}</span></label>`).join('')}</div><label data-ticket-file class="route-file-field">${icon('upload')}<span>Электронный билет или подтверждение</span><input type="file" name="file" accept="application/pdf,image/png,image/jpeg"><small>PDF, PNG или JPEG · до 20 МБ · общий доступ участникам</small></label><label data-ticket-url hidden>Ссылка<input class="ui-field ui-field--soft" name="document_url" type="url" placeholder="https://…"></label><p data-ticket-later hidden class="route-caption">Документ можно добавить позже в карточке брони.</p></fieldset>
 <div class="route-ticket-time"><div class="form-columns">${input('starts_at','Время посещения',d.starts_at,'datetime-local')}${input('ends_at','Окончание / прибытие',d.ends_at,'datetime-local')}${input('date_start','С даты / заселение',d.date_start,'date')}${input('date_end','До даты / выезд',d.date_end,'date')}</div><p data-ticket-time-help class="route-caption">${d.validity==='unknown'?'Время пока не подтверждено. Его можно уточнить в дополнительных параметрах.':'Взято из плана. Проверьте по билету перед сохранением.'}</p></div>
 <details><summary>Дополнительно ${icon('chevron')}</summary>${select('kind','Что получено',kinds,d.kind)}${select('validity','Как действует билет',validityOptions(d.kind),d.validity)}<div class="form-columns">${input('start_timezone','Часовой пояс начала',d.start_timezone)}${input('end_timezone','Часовой пояс окончания',d.end_timezone)}</div>${input('provider_name','Поставщик')}${input('reference','Номер брони')}<div class="form-columns">${input('capacity_units','Количество',d.capacity_units,'number','min="1" step="1"')}${select('unit_type','Единицы',{unspecified:'Не указаны',person:'Человек',room:'Номер',group:'Группа'},d.unit_type)}</div>${area('note','Заметка')}${select('booking_id','Добавить в существующую бронь',{'':'Создать отдельную бронь',...Object.fromEntries(s.bookings.filter(live).map(b=>[b.id,b.provider_name||b.reference||'Бронь']))})}<p class="route-caption">Состояние задачи и её обязательных условий не изменится.</p></details>`, 'Проверить и сохранить').replace('<form ', '<form data-ticket-form ');
}
export function ticketCommands(s,taskId,v,assetId=null){
 const selected=v.need_id?s.needs.find(n=>n.id===v.need_id&&bookable(n)):null;
 if(v.need_id&&!selected)throw Error('Потребность изменилась. Обновите карточку.');
 const kind=selected?({admission:'admission',accommodation:'stay',transport:'transport'})[selected.kind]:v.kind;
 if(!v.title?.trim())throw Error('Укажите название билета.');
 const data=serviceInput({...v,kind,state:'confirmed',source_url:'',terms_notes:'',arrival_lead_minutes:0,exit_allowance_minutes:0});
 if(!validityOptions(kind)[data.validity])throw Error('Уточните условия времени для выбранного типа брони.');
 const commands=[],booking=v.booking_id||ref('booking','booking');
 if(!v.booking_id)commands.push({key:'booking',type:'record_booking',data:{category:kind==='transport'&&selected?ticketDefaults(s,taskId,selected.id).category:categoryFor[kind],provider_name:v.provider_name?.trim()||'',reference:v.reference?.trim()||null,note:v.note||'',source_urls:[]}});
 commands.push({key:'service',type:'add_service',booking_id:booking,data});
 if(selected){
  commands.push({key:'coverage',type:'set_need_service',expected_version:0,need_id:selected.id,service_id:ref('service','service'),data:{allocated_units:selected.required_units,use_mode:'exclusive'}});
  if(taskId&&!s.need_tasks.some(l=>live(l)&&l.task_id===taskId&&l.need_id===selected.id))commands.push({key:'preparation',type:'set_need_task',expected_version:0,need_id:selected.id,task_id:taskId,data:{relation:'produce'}});
  const targets=new Set(s.need_targets.filter(t=>live(t)&&t.need_id===selected.id).map(t=>t.placement_id)),seen=new Set();
  for(const place of s.placement_places.filter(l=>live(l)&&targets.has(l.placement_id)&&l.selection==='chosen')){
   const key=place.role+':'+place.place_id+':'+place.label_snapshot;if(seen.has(key))continue;seen.add(key);
   commands.push({key:'place'+seen.size,type:'set_service_place',expected_version:0,service_id:ref('service','service'),data:{role:place.role,place_id:place.place_id,label_snapshot:place.label_snapshot}});
  }
 }
 const document=v.document_mode==='link'?{kind:'link',external_url:v.document_url}:assetId?{kind:'file',asset_id:assetId}:null;
 if(v.document_mode==='link'&&!v.document_url?.trim())throw Error('Укажите ссылку или выберите «Позже».');
 if(document)commands.push({key:'document',type:'create_document',data:{...document,title:v.title.trim()}},{key:'attachment',type:'attach_document',expected_version:0,document_id:ref('document','document'),booking_id:booking,service_id:ref('service','service')});
 return commands;
}
export function createTicketEditor({showForm,stage,getModel,upload}){
 return taskId=>{
  let s=getModel().sources,defaults=ticketDefaults(s,taskId);
  const f=showForm('Добавить билет / бронь',ticketFormHtml(s,taskId),async form=>{
   const v=values(form),file=form.elements.file.files[0];
   const asset=v.document_mode==='file'&&file?await upload(file):null;
   await stage(ticketCommands(getModel().sources,taskId,v,asset),'Сохранение билета / брони',taskId?'item:'+taskId:null);
  },{appearance:{icon:icon('ticket'),tone:'accent',label:'Билет или бронь'}});
  const sync=()=>{
   const v=values(f),need=s.needs.find(n=>n.id===v.need_id),kind=need?({admission:'admission',accommodation:'stay',transport:'transport'})[need.kind]:v.kind;
   f.elements.kind.closest('label').hidden=Boolean(need);
   f.querySelector('[data-ticket-file]').hidden=v.document_mode!=='file';f.querySelector('[data-ticket-url]').hidden=v.document_mode!=='link';f.querySelector('[data-ticket-later]').hidden=v.document_mode!=='none';
   f.elements.starts_at.closest('label').childNodes[0].textContent=kind==='transport'?'Отправление / вылет':'Время посещения';
   f.querySelector('.route-ticket-intro .route-pills').innerHTML=pill(kinds[kind],'accent','ticket')+pill('Подтверждён','success','complete');
   let at;try{at=v.starts_at?instantInput(v.starts_at,v.start_timezone):null;}catch{}
   const fromPlan=defaults.validity!=='unknown'&&['starts_at','ends_at','date_start','date_end','start_timezone','end_timezone'].every(k=>String(v[k])===String(defaults[k]));
   f.querySelector('[data-ticket-time-help]').textContent=v.validity==='unknown'?'Время пока не подтверждено. Его можно уточнить в дополнительных параметрах.':(fromPlan?'Время из плана · ':'')+shortZone(v.start_timezone,at)+'. Проверьте по билету.';
  };
  f.addEventListener('change',e=>{
   if(e.target.name==='need_id'){
    const next=ticketDefaults(s,taskId,f.elements.need_id.value||'');
    for(const key of ['title','starts_at','ends_at','date_start','date_end','start_timezone','end_timezone','capacity_units','unit_type'])if(String(f.elements[key].value)===String(defaults[key]))f.elements[key].value=next[key];
    f.elements.kind.value=next.kind;defaults=next;f.querySelector('[data-ticket-existing]').innerHTML=existingTickets(s,next.need?.id);
   }
   if(['need_id','kind'].includes(e.target.name)){
    const kind=f.elements.kind.value,options=validityOptions(kind),prior=f.elements.validity.value;
    f.elements.validity.innerHTML=Object.entries(options).map(([value,label])=>`<option value="${value}">${label}</option>`).join('');
    f.elements.validity.value=e.target.name==='need_id'?defaults.validity:options[prior]?prior:'unknown';
    // Re-evaluate generic time-field visibility after the options change.
    f.elements.validity.dispatchEvent(new Event('change',{bubbles:true}));
   }
   sync();
  });sync();return true;
 };
}
