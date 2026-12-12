import {live} from './planning-readiness.js';
import {escapeHtml as esc} from './client-runtime.js';
import {input} from './route-planning-forms.js';
import {routeIcon as icon} from './route-ui.js';

export function attachmentFields(documents,{excludeId,sourceFirst=false}={}){
 const rows=documents.filter(doc=>live(doc)&&doc.id!==excludeId);
 const modes=[['file','Файл','Загрузить файл'],['link','Ссылка','Вставить ссылку']];
 if(rows.length)modes.push(['existing','Сохранённые','Из сохранённых']);
 const title=`<div data-attachment-title hidden>${input('attachment_title','Название','','text','maxlength="300"')}</div>`;
 return `<fieldset class="route-ticket-document" data-attachment-fields>
  <legend>Источник</legend>
  ${sourceFirst?'':title}
  <div class="route-document-modes">${modes.map(([value,label,accessible])=>`<label title="${accessible}"><input type="radio" name="document_mode" value="${value}" ${value==='file'?'checked':''}><span>${label}</span></label>`).join('')}</div>
  <label class="route-file-field" data-attachment-source="file" hidden>
   <input name="file" type="file" aria-label="Файл для вложения" accept="application/pdf,image/png,image/jpeg"><small>PDF, PNG или JPEG · до 20 МБ</small>
  </label>
  <div data-attachment-source="link" hidden>${input('document_url','Ссылка','','text','inputmode="url" autocapitalize="off" spellcheck="false" placeholder="example.com/bilet"')}</div>
  ${rows.length?`<fieldset class="route-attachment-library" data-attachment-source="existing" hidden>
   <legend>Сохранённые вложения</legend><div>${rows.map(doc=>`<label><input type="radio" name="existing_document_id" value="${esc(doc.id)}">${icon(doc.kind==='file'?'file':'link')}<span>${esc(doc.title)}</span></label>`).join('')}</div>
  </fieldset>`:''}
  ${sourceFirst?title:''}
 </fieldset>`;
}
const attachmentField=(root,name)=>root.querySelector(`[name="${name}"]`);
const checked=(root,name)=>root.querySelector(`[name="${name}"]:checked:not(:disabled)`);

export function normalizeAttachmentUrl(value){
 const text=String(value??'').trim();
 if(!text||text.length>4000||/[\s\\]/u.test(text))return '';
 const explicit=/^https?:\/\/[^/]/i.test(text);
 const host=text.split(/[/?#]/,1)[0].replace(/:\d+$/,'');
 if(!explicit&&(!host.includes('.')||/[:@]/.test(host)))return '';
 try{
  const url=new URL(explicit?text:'https://'+text);
  if(!explicit&&!url.hostname.replace(/\.$/,'').split('.').every(part=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(part)))return '';
  if(!url.username&&!url.password&&url.hostname&&url.href.length<=4000)return url.href;
 }catch{}
 return '';
}
export function linkTitle(value){
 const href=normalizeAttachmentUrl(value);
 return href?new URL(href).hostname.replace(/^www\./i,''):'';
}

export function bindAttachmentFields(form,{root=form.querySelector('[data-attachment-fields]'),allowExisting=()=>true,savedTitle=()=>''}={}){
 const title=attachmentField(root,'attachment_title'),file=attachmentField(root,'file'),link=attachmentField(root,'document_url');
 const existing=root.querySelector('[name="document_mode"][value="existing"]');
 const titles={};
 let lastMode='',lastDefault='';
 function sync(){
  if(existing){
   existing.disabled=!allowExisting();
   if(existing.disabled&&existing.checked){
    existing.checked=false;
    root.querySelector('[name="document_mode"][value="file"]').checked=true;
   }
  }
  const mode=checked(root,'document_mode')?.value;
  const suggestion=mode==='file'?file.files[0]?.name?.slice(0,300)
   :mode==='link'?linkTitle(link.value):mode==='existing'?savedTitle(root.querySelector('[name="existing_document_id"]:checked')?.value):'';
  if(lastMode&&mode!==lastMode)titles[lastMode]={text:title.value,auto:lastDefault};
  if(mode!==lastMode)title.value=titles[mode]?.text??'';
  const previous=mode===lastMode?lastDefault:titles[mode]?.auto??'';
  if(mode==='existing'||!title.value||title.value===previous)title.value=suggestion||'';
  title.readOnly=mode==='existing';
  lastMode=mode;lastDefault=suggestion||'';
  for(const panel of root.querySelectorAll('[data-attachment-source]')){
   panel.hidden=panel.dataset.attachmentSource!==mode;
   for(const control of panel.querySelectorAll('input'))control.disabled=panel.hidden;
  }
  root.querySelector('[data-attachment-title]').hidden=!suggestion;
  file.required=mode==='file';
  link.required=mode==='link';
  link.setCustomValidity(mode==='link'&&link.value.trim()&&!normalizeAttachmentUrl(link.value)?'Укажите адрес сайта, например example.com/bilet.':'');
  const firstSaved=attachmentField(root,'existing_document_id');
  if(firstSaved)firstSaved.required=mode==='existing';
  title.disabled=!suggestion;
  title.required=Boolean(suggestion);
 }
 root.addEventListener('change',sync);
 root.addEventListener('input',event=>{if(event.target===link)sync();});
 sync();
 return sync;
}
