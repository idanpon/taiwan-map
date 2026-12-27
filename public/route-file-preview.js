import {routeIcon as icon,entityHeading} from './route-ui.js';
import {escapeHtml as esc} from './client-runtime.js';
import {networkFailure} from './api-client.js';
import {installDialogBackdrop} from './dialogs.js';
import {installSheetSwipe} from './sheet-swipe.js';
import {fitSheetTitle} from './sheet-title.js';
import {mountPdfPreview} from './route-pdf-preview.js';

export function makeDialog(id,title,appearance={icon:icon('clipboard-check'),label:'Маршрут и подготовка'}){
 const d=document.createElement('dialog');d.id=id;d.className='ui-panel ui-overlay ui-sheet route-sheet';d.setAttribute('aria-labelledby',id+'-title');
 d.innerHTML=`<header class="ui-overlay-heading"><div class="route-dialog-toolbar"><button type="button" class="ui-button ui-button--quiet route-button" data-route-back>${icon('back')}<span>Назад</span></button><button type="button" class="ui-button ui-button--quiet route-button" data-route-close aria-label="Закрыть">${icon('close')}</button></div><div class="route-dialog-identity">${entityHeading(title,appearance,{id:id+'-title'})}</div></header><div class="ui-overlay-body"><div data-route-content></div><p class="ui-error" data-route-error role="alert"></p></div>`;
 document.body.append(d);return d;
}

export function bindSheet(d,canClose,canSwipe,back){
 const close=()=>{if(canClose())d.close();};
 d.querySelector('[data-route-close]').onclick=close;
 d.querySelector('[data-route-back]').onclick=back||close;
 installDialogBackdrop(d,{canClose});
 d.addEventListener('cancel',e=>{if(!canClose())e.preventDefault();});
 const swipe=installSheetSwipe({card:d,document,enabled:()=>d.open&&canSwipe(),close});
 d.addEventListener('close',swipe.cancel);
}

// An installed app can save the already loaded file without navigating to a blob URL.
function enableAttachmentSave(link,blob,name,signal){
 if(!(navigator.standalone||matchMedia('(display-mode: standalone)').matches)||!navigator.share)return;
 let files;
 try{
  files=[new File([blob],name,{type:blob.type})];
  if(!navigator.canShare?.({files}))return;
 }catch{return;}
 const save=document.createElement('button');
 save.type='button';
 save.className=link.className;
 save.innerHTML=icon('download')+'<span>Сохранить</span>';
 save.onclick=async()=>{
  if(save.disabled)return;
  save.disabled=true;
  try{await navigator.share({files});}
  catch(error){
   if(signal.aborted||error.name==='AbortError')return;
   save.replaceWith(link);
   link.focus({preventScroll:true});
   const info=document.createElement('p');
   info.setAttribute('role','status');
   info.textContent='Системное меню недоступно. Файл можно скачать.';
   link.parentElement.after(info);
  }finally{save.disabled=false;}
 };
 link.replaceWith(save);
}

export function createFilePreview(api,getDocument,canSwipe=()=>true){
 const filePreview=makeDialog('route-planning-file','Вложение',{icon:icon('file'),label:'Просмотр вложения',tone:'accent'});
 const fileContent=filePreview.querySelector('[data-route-content]');
 let fileUrl='',fileAbort;
 filePreview.classList.add('route-file-preview');
 filePreview.querySelector('[data-route-back]').hidden=true;
 function releaseFile(){
  fileAbort?.abort();fileAbort=undefined;fileContent.replaceChildren();
  if(fileUrl){const previous=fileUrl;fileUrl='';setTimeout(()=>URL.revokeObjectURL(previous),1000);}
 }
 // The close event can arrive after a new preview has already opened.
 filePreview.addEventListener('close',()=>{if(!filePreview.open)releaseFile();});

 async function viewFile(id,trigger){
  releaseFile();
  fileAbort=new AbortController();
  const {signal}=fileAbort;
  const active=()=>!signal.aborted&&filePreview.open;
  const row=getDocument(id);
  filePreview.querySelector('h2').textContent=row?.title||'Вложение';
  fileContent.innerHTML='<p role="status">Загружаем вложение…</p>';
  if(!filePreview.open){
   // WebKit can leave the underlying dialog itself focused after a tap.
   // Native dialog close then restores that focus instead of the attachment.
   trigger?.focus({preventScroll:true});
   filePreview.showModal();
  }
  filePreview.querySelector('.ui-overlay-body').scrollTop=0;
  fitSheetTitle(filePreview);
  filePreview.querySelector('h2').focus({preventScroll:true});
  try{
   const path='/api/documents/'+encodeURIComponent(id);
   const metadata=await api(path,{signal});
   if(!active())return;
   const doc=metadata.documents[0],mime=doc.asset?.detected_mime;
   if(!['application/pdf','image/png','image/jpeg'].includes(mime)){
    fileContent.innerHTML='<p class="ui-error" role="alert">Этот формат нельзя просмотреть в приложении.</p>';
    return;
   }
   const blob=await api(path+'/content',{responseType:'blob',signal});
   if(!active())return;
   const data=blob.slice(0,blob.size,mime);
   fileUrl=URL.createObjectURL(data);
   const name=doc.asset.original_name||doc.title;
   const media=mime==='application/pdf'
    ?'<div data-pdf-preview><p role="status">Готовим страницы PDF…</p></div>'
    :`<img src="${esc(fileUrl)}" alt="${esc(doc.title)}">`;
   fileContent.innerHTML=`<div class="route-actions"><a class="ui-button ui-button--quiet route-button" download="${esc(name)}" href="${esc(fileUrl)}">${icon('download')}<span>Скачать</span></a><a class="ui-button ui-button--quiet route-button" target="_blank" rel="noopener noreferrer" href="${esc(fileUrl)}">${icon('external')}<span>Открыть отдельно</span></a></div>${media}`;
   enableAttachmentSave(fileContent.querySelector('a[download]'),data,name,signal);
   if(mime==='application/pdf'){
    const mount=fileContent.querySelector('[data-pdf-preview]');
    await mountPdfPreview(mount,blob,signal).catch(()=>{mount.textContent='PDF можно открыть отдельно или скачать.';});
   }
  }catch(error){
   if(!active())return;
   const retry=!error.status||error.status>=500||[408,429].includes(error.status);
   const message=retry?(networkFailure(error.message)?'Не удалось загрузить файл. Проверьте соединение.':'Не удалось загрузить файл. Попробуйте ещё раз.')
    :error.status===410?'Файл отсутствует или повреждён.':'Вложение недоступно.';
   fileContent.innerHTML=`<p class="ui-error" role="alert">${esc(message)}</p>`;
   if(retry){
    const button=document.createElement('button');
    button.type='button';button.className='ui-button ui-button--primary route-button';button.textContent='Повторить';
    button.onclick=()=>{if(active())viewFile(id);};
    fileContent.append(button);
   }
  }
 }
 bindSheet(filePreview,()=>true,canSwipe);
 return {filePreview,viewFile};
}
