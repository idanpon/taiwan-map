import {escapeHtml as esc} from './client-runtime.js';
import {bookedNights} from './planning-stay-nights.js';
import {labelFor} from './planning-presentation.js';
import {activeRows,instantInput} from './route-planning-model.js';
import {input,select,check,zoneField} from './route-planning-forms.js';
import {compactWhen} from './route-time.js';

export function splitOptions(s,v){
 const modes={};
 if(!['held','confirmed','pending'].includes(v.state))return {modes,hint:'Разделить можно только действующую позицию.'};
 const nights=v.kind==='stay'?bookedNights(v):[];
 const points=v.kind==='transport'?activeRows(s,'service_places').filter(l=>l.service_id===v.id):[];
 const endpoint=role=>points.find(l=>l.role===role&&l.place_id)?.place_id;
 const departure=endpoint('departure'),arrival=endpoint('arrival');
 const trip=v.kind==='transport'&&v.validity==='exact_interval';
 if(nights.length>1)modes.nights='По ночам';
 if(trip&&departure&&arrival)modes.segments='По участкам переезда';
 if(v.capacity_units>1)modes.capacity='По количеству';
 const [mode]=Object.keys(modes);
 let hint='';
 if(trip&&!modes.segments)hint='Для разделения по участкам добавьте к билету места отправления и прибытия с карты.';
 else if(!mode)hint=v.kind==='stay'?'Для разделения нужны хотя бы две ночи или два номера.':
  v.kind==='transport'?'Укажите время и места отправления и прибытия или количество от двух.':
  v.capacity_units==null?'Количество не указано. Для разделения нужно хотя бы два билета.':'Один билет разделить нельзя.';
 return {modes,mode,hint,departure,arrival,nights};
}

export function splitEditor(s,v,placeSelect){
 const {modes,mode,hint,departure,arrival,nights}=splitOptions(s,v);
 if(!mode)throw Error(hint);
 const links=activeRows(s,'booking_documents').filter(l=>l.service_id===v.id);
 const needs=activeRows(s,'need_services').filter(l=>l.service_id===v.id);
 const parts=[0,1];
 const targets=[...links.map(l=>['doc',l.document_id,'document']),...needs.map(l=>['need',l.need_id,'need'])];
 const skip=targets.map(([prefix,id,type])=>check('skip_'+prefix+'_'+id,'Не переносить · '+labelFor(s,type,id))).join('');
 const assignments=links.length||needs.length?parts.map(i=>
  `<fieldset><legend>Часть ${i+1}</legend>${links.map(l=>check('doc'+i+'_'+l.document_id,labelFor(s,'document',l.document_id))).join('')}${
   needs.map(l=>check('need'+i+'_'+l.need_id,labelFor(s,'need',l.need_id))+
    input('units'+i+'_'+l.need_id,'Использовать единиц',l.allocated_units??'','number','min="1"')).join('')
  }</fieldset>`).join(''):'';
 const html=`<p data-service-split="${esc(v.capacity_units??'')}">${esc(v.title)} · ${esc(compactWhen(v,{year:true}))}</p>`+
  (hint?`<p class="route-caption">${esc(hint)}</p>`:'')+
  select('mode','Разделить',modes,mode)+
  (modes.nights?input('split_date','Первая ночь второй части','','date'):'')+
  (modes.capacity?input('first_units','В первой части (всего '+v.capacity_units+')',1,'number',`min="1" max="${v.capacity_units-1}"`):'')+
  (modes.segments?input('connection_arrival','Прибытие на пересадку','','datetime-local')+
    input('connection_departure','Отправление после пересадки','','datetime-local')+
    zoneField('connection_timezone','Пояс пересадки',v.start_timezone||'Asia/Taipei')+placeSelect():'')+
  '<p class="route-caption">Исходная позиция останется в истории.</p>'+
  (assignments?'<p>Отметьте вложения и требования для каждой части. Один файл можно оставить в обеих частях.</p>'+assignments+skip:'');

 function build(data){
  const mode=data.mode,first=Number(data.first_units);
  if(!Object.hasOwn(modes,mode))throw Error('Условия разделения изменились. Откройте билет заново.');
  if(mode==='capacity'&&(!Number.isInteger(first)||first<1||first>=v.capacity_units))throw Error('В каждой части должна остаться хотя бы одна единица.');
  if(mode==='nights'&&!(nights[0]<data.split_date&&data.split_date<=nights.at(-1)))
   throw Error('Выберите дату между заселением и выездом, чтобы в каждой части осталась хотя бы одна ночь.');
  let incoming,outgoing;
  if(mode==='segments'){
   if(!data.connection_place)throw Error('Выберите место пересадки.');
   incoming=instantInput(data.connection_arrival,data.connection_timezone);
   outgoing=instantInput(data.connection_departure,data.connection_timezone);
   if(!incoming||!outgoing)throw Error('Укажите даты и время прибытия и отправления на пересадке.');
   if(!(Date.parse(v.starts_at)<Date.parse(incoming)&&Date.parse(incoming)<=Date.parse(outgoing)&&Date.parse(outgoing)<Date.parse(v.ends_at)))
    throw Error('Пересадка должна быть внутри переезда. Отправление не может быть раньше прибытия.');
  }
  for(const [prefix,id,type] of targets){
   if(!parts.some(i=>data[prefix+i+'_'+id])&&!data['skip_'+prefix+'_'+id])
    throw Error('Выберите часть или отметьте «Не переносить» для «'+labelFor(s,type,id)+'».');
  }
  return {mode,parts:parts.map(i=>{
   const range=mode==='nights'?{date_start:i?data.split_date:v.date_start,date_end:i?v.date_end:data.split_date}:
    mode==='capacity'?{capacity_units:i?v.capacity_units-first:first}:{
     starts_at:i?outgoing:v.starts_at,
     ends_at:i?v.ends_at:incoming,
     start_timezone:i?data.connection_timezone:v.start_timezone,end_timezone:i?v.end_timezone:data.connection_timezone,
     places:[{role:'departure',place_id:i?data.connection_place:departure},{role:'arrival',place_id:i?arrival:data.connection_place}]};
   const document_ids=links.filter(l=>data['doc'+i+'_'+l.document_id]).map(l=>l.document_id);
   const allocations=needs.filter(l=>data['need'+i+'_'+l.need_id]).map(l=>{
    const value=data['units'+i+'_'+l.need_id],allocated_units=value?Number(value):null;
    const limit=range.capacity_units??v.capacity_units;
    if(limit!=null&&allocated_units>limit)throw Error('Часть '+(i+1)+' содержит меньше единиц, чем указано для требования.');
    return {need_id:l.need_id,allocated_units,use_mode:l.use_mode,context_note:l.context_note};
   });
   return {...range,document_ids,allocations};
  })};
 }
 return {html,build};
}

// Disabled fields keep their draft when toggled, but do not participate in validation or submission.
export function setupSplitForm(form){
 const context=form.querySelector('[data-service-split]');
 if(!context)return;
 const {mode,first_units:first}=form.elements,total=Number(context.dataset.serviceSplit);
 const fields=Array.from(form.querySelectorAll('input[name^=units]'),field=>{
  const suffix=field.name.slice('units'.length),choice=form.elements['need'+suffix];
  const initial=field.value;
  let edited=false;
  field.addEventListener('input',()=>{edited=true;});
  return ()=>{
   const count=mode.value==='capacity'?(suffix.startsWith('0_')?Number(first.value):total-Number(first.value)):total;
   if(!edited)field.value=initial&&count>0?String(Math.min(Number(initial),count)):initial;
   field.disabled=!choice.checked;
   field.closest('label').hidden=field.disabled;
  };
 });
 for(const field of form.querySelectorAll('input[name^=skip_]')){
  const [,prefix,...rest]=field.name.split('_'),id=rest.join('_');
  const choices=[0,1].map(i=>form.elements[prefix+i+'_'+id]);
  fields.push(()=>{
   field.disabled=choices.some(el=>el.checked);
   if(field.disabled)field.checked=false;
   field.closest('label').hidden=field.disabled;
  });
 }
 const update=()=>fields.forEach(refresh=>refresh());
 first?.addEventListener('input',update);
 form.addEventListener('change',update);
 update();
}
