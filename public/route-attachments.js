import {activeRows,bookingServices,byId,ref} from './route-planning-model.js';
import {live} from './planning-readiness.js';
import {labelFor} from './planning-presentation.js';
import {escapeHtml as esc} from './client-runtime.js';
import {input,select,check,form,values} from './route-planning-forms.js';
import {preparePurchase,prepareVariantPurchase,variantPurchase} from './route-purchase.js';
import {routeIcon as icon,routeIssueList} from './route-ui.js';
import {attachmentFields,bindAttachmentFields,normalizeAttachmentUrl} from './route-attachment-fields.js';
import {compactWhen} from './route-time.js';
import {attachmentBindings} from './route-ticket-summary.js';

export {attachmentBindings};
function attachmentLocation(s,bookingId,serviceId){
 const booking=byId(s,'bookings',bookingId);
 const reference=booking?.reference?'№ '+booking.reference:'';
 if(serviceId)return [labelFor(s,'service',serviceId),reference||booking?.provider_name].filter(Boolean).join(' · ');
 const services=bookingServices(s,bookingId);
 const name=[booking?.provider_name||'Бронь',reference].filter(Boolean).join(' · ');
 return services.length?name+' — '+services.map(v=>labelFor(s,'service',v.id)).join(', '):name;
}

export function attachmentUses(s,documentId){
 const bindings=activeRows(s,'booking_documents').filter(link=>link.document_id===documentId);
 const tasks=(s.task_documents||[]).filter(link=>live(link)&&link.document_id===documentId);
 const labels=tasks.map(link=>labelFor(s,'item',link.task_id));
 const orders=new Set(bindings.filter(l=>!l.service_id).map(l=>l.booking_id));
 for(const link of bindings){
  if(link.service_id&&orders.has(link.booking_id))continue;
  labels.push(attachmentLocation(s,link.booking_id,link.service_id));
 }
 return {labels,shared:bindings.length+tasks.length>1||bindings.some(link=>!link.service_id&&bookingServices(s,link.booking_id).length>1)};
}

const locationsList=labels=>labels.length?`<ul class="route-attachment-uses">${labels.map(label=>'<li>'+esc(label)+'</li>').join('')}</ul>`:'';

// Use the resolved preview for the new version and any newly created task.
// Retained sibling links are not the destination of a local replacement.
export function attachmentPreview(context,preview,before,after){
 if(!context)return '';
 const {action,bookingId,serviceId,taskId,documentId,existingId,all}=context;
 const old=byId(before,'documents',documentId);
 const created=preview.changes.find(c=>c.collection==='documents'&&!c.before)?.after;
 const rename=action==='rename-attachment',remove=action==='remove-attachment';
 const next=remove?null:created||byId(after,'documents',rename?documentId:existingId);
 if((documentId&&!old)||(!remove&&!next))return '';
 const target=taskId||preview.changes.find(c=>c.collection==='task_documents'&&!c.before&&c.after?.document_id===next?.id)?.after.task_id;
 const uses=all?attachmentUses(before,documentId):null;
 const locations=all?uses.labels:
  target?[labelFor(after,'item',target)]:bookingId?[attachmentLocation(after,bookingId,serviceId)]:[];
 if(!locations.length)return '';
 if(target&&!all&&!remove){
  for(const change of preview.changes){
   const link=change.after;
   if(change.collection==='booking_documents'&&!change.before&&link?.document_id===next.id)
    locations.push(attachmentLocation(after,link.booking_id,link.service_id));
  }
 }
 const scope=locations.length>1&&!all?'В задаче и выбранных позициях':all?(uses.shared?'Во всех местах':'Где используется'):
  target?'В этой задаче':serviceId?'В этом билете':'В этой брони';
 const describe=d=>esc(d.title)+(rename?'':d.kind==='file'?' · файл':' · ссылка');
 const from=old?`<dt>${remove?'Убрать':'Сейчас'}</dt><dd>${describe(old)}</dd>`:'';
 const to=next?`<dt>${old?'Станет':'Добавить'}</dt><dd>${describe(next)}</dd>`:'';
 const href=next?.external_url&&!rename?`<dt>Адрес</dt><dd>${esc(next.external_url)}</dd>`:'';
 const retained=old&&!all?attachmentUses(after,documentId).labels:[];
 const kept=retained.length?`<h3>Где останется прежнее вложение</h3>${locationsList(retained)}`:'';
 return `<section class="route-change"><h3>${scope}</h3>${locationsList(locations)}<dl>${from}${to}${href}</dl>${kept}</section>`;
}

export function attachCommand(key,documentId,bookingId,serviceId){
 return {key,type:'attach_document',expected_version:0,document_id:documentId,booking_id:bookingId,...(serviceId?{service_id:serviceId}:{})};
}

export function localAttachmentCommands(s,{bookingId,serviceId,documentId,replacement,reason}){
 const visible=attachmentBindings(s,bookingId,serviceId);
 const links=visible.filter(link=>link.document_id===documentId);
 const doc=byId(s,'documents',documentId);
 if(!links.length||!live(doc))throw Error('Вложение больше не связано с этой карточкой.');
 const commands=[];
 for(const link of links){
  const detach={key:'detach'+commands.length,type:'detach_document',id:link.id,
   expected_version:link.version,expected_document_version:doc.version,reason};
  if(serviceId&&!link.service_id){
   const siblings=bookingServices(s,bookingId);
   detach.expected_service_ids=siblings.map(service=>service.id);
   for(const sibling of siblings){
    if(sibling.id===serviceId||activeRows(s,'booking_documents').some(
     l=>l.document_id===documentId&&l.booking_id===bookingId&&l.service_id===sibling.id))continue;
    commands.push(attachCommand('retain'+commands.length,documentId,bookingId,sibling.id));
   }
  }
  commands.push(detach);
 }
 if(replacement){
  if(visible.some(link=>link.document_id===replacement))throw Error('Это вложение уже есть в карточке.');
  commands.push(attachCommand('attachment',replacement,bookingId,serviceId));
 }
 return commands;
}

export function purchaseDestinations(s,taskId){
 if(!taskId||byId(s,'items',taskId)?.state!=='done')return [];
 return activeRows(s,'services').filter(v=>v.purchased_for_task_id===taskId&&v.state==='confirmed'&&!v.route_disposition);
}

export function createAttachmentEditor({showForm,stage,getModel,upload,getReturn}){
 return (action,id)=>{
  const [owner,ownerId,documentId,needId]=id.split(':');
  const variant=owner==='variant-purchase',taskMode=variant||['task','purchase'].includes(owner),purchaseId=owner==='purchase'?ownerId:needId;
  const taskId=owner==='task'?ownerId:variant?variantPurchase(getModel(),ownerId)?.task?.id:null;
  const bookingId=taskMode?null:owner,serviceId=taskMode?null:ownerId;
  const s=getModel().sources;
  const doc=documentId?byId(s,'documents',documentId):null;
  const after=getReturn?.()||(variant?'variant-purchase:'+ownerId:taskId?'item:'+taskId:purchaseId?'purchase:'+purchaseId:serviceId?'service:'+serviceId:'booking:'+bookingId);
  const appearance={icon:icon('paperclip'),label:'Вложения',tone:'accent'};
  const {shared,labels}=doc?attachmentUses(s,documentId):{shared:false,labels:[]};
  const locations=locationsList(labels);
  const edit=(title,html,build,options={})=>showForm(title,form(html),async f=>{
   const v=values(f),commands=await build(v,f);
   const attachment={action,bookingId,serviceId,taskId,documentId,existingId:v.existing_document_id,
    all:action==='rename-attachment'||v.scope==='all'};
   await stage(commands,title,after,{attachment});
  },{appearance,...options});

  const taskLinks=(s.task_documents||[]).filter(l=>live(l)&&l.task_id===taskId);
  const taskDetach=reason=>{
   const link=taskLinks.find(l=>l.document_id===documentId);
   if(!link)throw Error('Вложение больше не связано с задачей.');
   return {key:'detach',type:'detach_task_document',id:link.id,expected_version:link.version,expected_document_version:doc.version,reason};
  };
  if(action==='rename-attachment'){
   const consequences=shared?routeIssueList('Название изменится во всех местах использования',labels.map(title=>({title}))):'';
   return edit('Переименовать вложение',
    consequences+
    input('title','Название',doc.title,'text','required maxlength="300"'),
    v=>[{key:'rename',type:'edit_document',id:doc.id,expected_version:doc.version,data:{title:v.title.trim()}}],
    {hasChanges:f=>f.elements.title.value.trim()!==doc.title,canSubmit:f=>!!f.elements.title.value.trim()&&f.elements.title.value.trim()!==doc.title});
  }
  if(action==='remove-attachment'){
   return edit('Убрать вложение',
    '<p>Убрать «'+esc(doc.title)+'» из этой карточки?</p>',
    ()=>taskMode?[taskDetach('Вложение убрано из задачи')]:localAttachmentCommands(s,{bookingId,serviceId,documentId,reason:'Вложение убрано из карточки'}));
  }

  const replacing=action==='replace-attachment';
  const scope=replacing&&shared?select('scope','Где заменить',{
   '':'Выберите область замены',
   local:taskMode?'Только в этой задаче':serviceId?'Только в этом билете':'Только в этой брони',
   all:'Во всех местах'
  }):'';
  const scopeFields=scope?`<div class="route-attachment-scope">${scope}<p class="route-caption">Сейчас вложение используется здесь:</p>${locations}</div>`:'';
  const attached=new Set((taskMode?taskLinks:attachmentBindings(s,bookingId,serviceId)).map(link=>link.document_id));
  const destinations=replacing?[]:purchaseDestinations(s,taskId);
  const taskNote=destinations.length?'<fieldset><legend>Сохранить в задаче и добавить к покупке</legend>'+
   destinations.map((v,i)=>check('destination_'+i,[labelFor(s,'service',v.id),compactWhen(v)].filter(Boolean).join(' · '),destinations.length===1)).join('')+
   '<p class="route-caption">Оставьте все флажки пустыми, чтобы сохранить только в задаче.</p></fieldset>':'';
  const fields=taskNote+scopeFields+attachmentFields(s.documents.filter(d=>!attached.has(d.id)));
  const options=scope?{
   hasChanges:f=>Boolean(f.elements.scope.value||f.elements.file.files.length||f.elements.document_url.value||
    f.querySelector('[name="existing_document_id"]:checked')),
   // WebKit can keep :valid after enabling the empty file fieldset.
   canSubmit:f=>Boolean(f.elements.scope.value)&&f.checkValidity()
  }:{};
  const f=edit(replacing?'Заменить вложение':taskMode?'Добавить файл':'Добавить вложение',fields,async(v,f)=>{
   if(replacing&&shared&&!['local','all'].includes(v.scope))throw Error('Выберите, где заменить вложение.');
   const mode=v.document_mode;
   if(!mode)throw Error('Выберите источник вложения.');
   if(v.scope==='all'&&mode==='existing')throw Error('Для замены во всех местах загрузите файл или укажите ссылку.');
   let newDocument=null;
   if(mode==='existing'&&!s.documents.some(candidate=>live(candidate)&&candidate.id===v.existing_document_id&&candidate.id!==documentId))throw Error('Выберите сохранённое вложение.');
   if(mode==='link'){
    const external_url=normalizeAttachmentUrl(v.document_url);
    if(!external_url)throw Error('Укажите адрес сайта, например example.com/bilet.');
    newDocument={kind:'link',title:v.attachment_title,external_url};
   }
   if(mode==='file'){
    const file=f.elements.file.files[0];
    if(!file)throw Error('Выберите файл.');
    newDocument={kind:'file',title:v.attachment_title,asset_id:await upload(file)};
   }
   if(v.scope==='all')return [{key:'replace',type:'replace_document',id:doc.id,expected_version:doc.version,data:newDocument,reason:'Вложение заменено во всех местах'}];
   const replacement=newDocument?ref('document','document'):v.existing_document_id;
   const commands=newDocument?[{key:'document',type:'create_document',data:newDocument}]:[];
   if(taskMode){
    if(taskLinks.some(l=>l.document_id===replacement))throw Error('Это вложение уже в задаче.');
    if(replacing)commands.push(taskDetach('Вложение заменено в задаче'));
    const owner=variant?prepareVariantPurchase(getModel(),ownerId):purchaseId?preparePurchase(getModel().sources,purchaseId,taskId):{commands:[],task_id:taskId};
    for(const [i,service] of destinations.entries()){
     if(!v['destination_'+i]||attachmentBindings(s,service.booking_id,service.id).some(l=>l.document_id===replacement))continue;
     commands.push(attachCommand('destination'+i,replacement,service.booking_id,service.id));
    }
    return [...owner.commands,...commands,{key:'attachment',type:'attach_task_document',expected_version:0,
     document_id:replacement,task_id:owner.task_id}];
   }
   if(replacing)return [...commands,...localAttachmentCommands(s,{bookingId,serviceId,documentId,replacement,reason:'Вложение заменено в этой карточке'})];
   if(attached.has(replacement))throw Error('Это вложение уже есть в карточке.');
   return [...commands,attachCommand('attachment',replacement,bookingId,serviceId)];
  },options);
  if(!f)return false;
  const source=f.querySelector('[data-attachment-fields]');
  const syncSource=bindAttachmentFields(f,{root:source,allowExisting:()=>f.elements.scope?.value!=='all'});
  if(scope){
   const area=f.elements.scope;
   area.required=true;
   const updateScope=()=>{
    source.hidden=source.disabled=!area.value;
    if(area.value)syncSource();
   };
   area.addEventListener('change',updateScope);
   updateScope();
  }
  return true;
 };
}
