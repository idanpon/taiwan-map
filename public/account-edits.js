import {createDiscardDialog,installDialogBackdrop} from './dialogs.js';
import {resetPasswordFields} from './password-fields.js';

function edited(input){
 if(!input.name||input.disabled||input.closest('[hidden]'))return false;
 if(input.type==='checkbox')return input.defaultChecked!==input.checked;
 if(input.type==='select-one'){
  const initial=[...input.options].find(o=>o.defaultSelected)||input.options[0];
  return input.value!==initial?.value;
 }
 return input.value!==input.defaultValue;
}
const hasAccountEdits=form=>[...form.elements].some(edited);

// The server accepts partial updates. Do not write an old role when only the name changed.
export function memberChanges(form){
 const fields=form.elements,changes={};
 for(const key of ['name','username','role']){
  const field=fields[key];
  if(!edited(field))continue;
  const value=key==='username'?field.value.trim().toLowerCase():field.value.trim();
  if(value!==field.defaultValue)changes[key]=value;
 }
 if(edited(fields.disabled))changes.disabled=fields.disabled.checked;
 if(fields.password.value){
  changes.password=fields.password.value;
  changes.password_confirmation=fields.password_confirmation.value;
 }
 return changes;
}

// Keep each unfinished edit in its own form without copying passwords between rows.
export function updateMemberRows(list,html,{saved,discard=false}={}){
 const incoming=document.createElement('template');
 incoming.innerHTML=html;
 const old=new Map([...list.querySelectorAll('form[data-user]')].map(f=>[f.dataset.user,f]));
 for(const form of incoming.content.querySelectorAll('form[data-user]')){
  const prior=old.get(form.dataset.user);
  if(!prior)continue;
  const row=prior.closest('details'),next=form.closest('details');
  next.open=row.open;
  if(discard||saved===prior||!hasAccountEdits(prior))continue;
  // A concurrent edit can also change the last admin's available actions.
  const baseline=f=>[f.dataset.name,f.elements.username.defaultValue,
   f.elements.role.querySelector('option[selected]')?.value,f.elements.disabled.defaultChecked,
   f.elements.disabled.disabled,f.dataset.linked];
  const current=baseline(form);
  if(baseline(prior).some((value,i)=>value!==current[i])&&!prior.dataset.stale){
   prior.dataset.stale='true';
   const message=document.createElement('p');
   message.className='ui-error';message.setAttribute('role','alert');
   message.textContent='Данные участника изменились. Скопируйте нужные правки и нажмите «Обновить» над списком.';
   prior.querySelector('.account-actions').before(message);
   for(const button of prior.querySelectorAll('.account-actions button'))button.disabled=true;
  }
  next.replaceWith(row);
 }
 list.replaceChildren(incoming.content);
}

export function installProfileEdits(dialog){
 const forms=()=>[...dialog.querySelectorAll('form')];
 let prompt;
 function confirmLoss(description,label,proceed){
  prompt??=createDiscardDialog('profile-discard');
  if(prompt.open)return;
  prompt.querySelector('p').textContent=description;
  const leave=prompt.querySelector('[data-discard]');
  leave.textContent=label;
  leave.onclick=()=>{prompt.close();proceed();};
  prompt.showModal();
 }
 function canClose(){
  if(dialog.querySelector('form[aria-busy="true"]'))return false;
  if(!forms().some(hasAccountEdits))return true;
  confirmLoss('Если закрыть профиль, введённые данные пропадут.','Уйти без сохранения',()=>dialog.close());
  return false;
 }
 installDialogBackdrop(dialog,{canClose});
 dialog.querySelector('#accounts-close').onclick=()=>{if(canClose())dialog.close();};
 dialog.addEventListener('cancel',e=>{if(!canClose())e.preventDefault();});
 dialog.addEventListener('close',()=>{
  if(dialog.open)return;
  prompt?.close();
  for(const form of forms())form.reset();
  resetPasswordFields(dialog);
 });
 return {
  refresh(run){
   const dirty=forms().some(f=>f.dataset.user&&hasAccountEdits(f));
   if(!dirty){run();return;}
   confirmLoss('При обновлении списка несохранённые правки участников пропадут.','Обновить без сохранения',run);
  },
  beforeSignOut(form,run){
   if(!forms().some(f=>f!==form&&hasAccountEdits(f))){run();return;}
   confirmLoss('После сохранения придётся войти заново. Несохранённые правки в других полях пропадут.','Сохранить и выйти',run);
  }
 };
}
