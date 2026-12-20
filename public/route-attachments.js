import {activeRows,bookingServices,byId,ref} from './route-planning-model.js';
import {live} from './planning-readiness.js';
import {labelFor} from './planning-presentation.js';
import {escapeHtml as esc} from './client-runtime.js';
import {input,select,form,values} from './route-planning-forms.js';
import {preparePurchase,prepareVariantPurchase,variantPurchase} from './route-purchase.js';
import {routeIcon as icon,routeIssueList} from './route-ui.js';
import {attachmentFields,bindAttachmentFields,normalizeAttachmentUrl} from './route-attachment-fields.js';

export function attachmentBindings(s,bookingId,serviceId){
 return activeRows(s,'booking_documents').filter(link=>link.booking_id===bookingId&&
  (!link.service_id||link.service_id===serviceId)&&live(byId(s,'documents',link.document_id)));
}

export function attachmentUses(s,documentId){
 const bindings=activeRows(s,'booking_documents').filter(link=>link.document_id===documentId);
 const taskLinks=(s.task_documents||[]).filter(link=>live(link)&&link.document_id===documentId);
 const labels=new Set(taskLinks.map(link=>labelFor(s,'item',link.task_id)));
 for(const link of bindings){
  const booking=labelFor(s,'booking',link.booking_id);
  if(link.service_id)labels.add(labelFor(s,'service',link.service_id)+' · '+booking);
  else{
   const services=bookingServices(s,link.booking_id);
   labels.add(booking+(services.length?' · весь заказ ('+services.map(service=>service.title).join(', ')+')':''));
  }
 }
 return {labels:[...labels],shared:bindings.length+taskLinks.length>1||bindings.some(link=>!link.service_id&&bookingServices(s,link.booking_id).length>1)};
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
 if(replacement&&!visible.some(link=>link.document_id===replacement)){
  commands.push(attachCommand('attachment',replacement,bookingId,serviceId));
 }
 return commands;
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
  const locations=labels.length?`<ul class="route-attachment-uses">${labels.map(label=>'<li>'+esc(label)+'</li>').join('')}</ul>`:'';
  const edit=(title,html,build)=>showForm(title,form(html),async f=>stage(await build(values(f),f),title,after),{appearance});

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
    v=>[{key:'rename',type:'edit_document',id:doc.id,expected_version:doc.version,data:{title:v.title}}]);
  }
  if(action==='remove-attachment'){
   return edit('Убрать вложение',
    '<p>Убрать «'+esc(doc.title)+'» из этой карточки?</p>',
    ()=>taskMode?[taskDetach('Вложение убрано из задачи')]:localAttachmentCommands(s,{bookingId,serviceId,documentId,reason:'Вложение убрано из карточки'}));
  }

  const replacing=action==='replace-attachment';
  const scope=replacing&&shared?select('scope','Где заменить',{all:'Во всех местах',local:taskMode?'Только в этой задаче':serviceId?'Только в этом билете':'Только в этой брони'},'all'):'';
  const scopeFields=scope?`<div class="route-attachment-scope">${scope}<p class="route-caption">Сейчас вложение используется здесь:</p>${locations}</div>`:'';
  const fields=attachmentFields(s.documents,{excludeId:documentId,sourceFirst:taskMode})+scopeFields;
  const f=edit(replacing?'Заменить вложение':taskMode?'Добавить файл':'Добавить вложение',fields,async(v,f)=>{
   if(replacing&&shared&&!v.scope)throw Error('Выберите, где заменить вложение.');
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
    return [...owner.commands,...commands,{key:'attachment',type:'attach_task_document',expected_version:0,
     document_id:replacement,task_id:owner.task_id}];
   }
   if(replacing)return [...commands,...localAttachmentCommands(s,{bookingId,serviceId,documentId,replacement,reason:'Вложение заменено в этой карточке'})];
   if(attachmentBindings(s,bookingId,serviceId).some(link=>link.document_id===replacement))throw Error('Это вложение уже есть в карточке.');
   return [...commands,attachCommand('attachment',replacement,bookingId,serviceId)];
  });
  if(!f)return false;
  const syncSource=bindAttachmentFields(f,{allowExisting:()=>f.elements.scope?.value!=='all'});
  f.elements.scope?.addEventListener('change',syncSource);
  const existing=f.querySelector('[name="document_mode"][value="existing"]');
  const all=f.elements.scope?.querySelector('option[value="all"]');
  if(existing&&all){
   const updateScope=()=>{all.disabled=existing.checked;};
   f.addEventListener('change',updateScope);
   updateScope();
  }
  return true;
 };
}
