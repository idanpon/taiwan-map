import {installLoginAutofill} from './login-autofill.js';
import {createPasskeyUI} from './passkeys.js';
import {createNotificationUI} from './notifications.js';
import {installProfileEdits,memberChanges,updateMemberRows} from './account-edits.js';
import {installPasswordFields,enhancePasswordFields,confirmPassword,resetPasswordFields} from './password-fields.js';
const roleNames={admin:'Admin',editor:'Редактирование',viewer:'Просмотр'};
export function createAccountUI({api,$,esc,testStand=false,load,toast,getData,canOpen=()=>true,showLogin=()=>{},onNotificationsChange}){
 installPasswordFields(document);
 const edits=installProfileEdits($('accounts-dialog'));
 const errorLine=$('account-error'),errorAnchor=errorLine.previousElementSibling;
 let membersRequest=0;
 let authConfig={mode:'shared',telegram_client_id:null},sdkPromise,refreshed=false;
 const autofill=installLoginAutofill({form:$('login-form')});
 const notifications=createNotificationUI({api,esc,testStand,getUser:()=>getData()?.user,toast,root:$('notification-settings'),onChange:onNotificationsChange});
 const passkeys=createPasskeyUI({api,$,esc,load,toast,reauthenticate:showLogin});
 const options=selected=>Object.entries(roleNames).map(([id,name])=>`<option value="${id}" ${id===selected?'selected':''}>${name}</option>`).join('');
 function error(message,source){
  if(!source?.isConnected)errorAnchor.after(errorLine);
  else if(source.matches('form')){
   const actions=source.querySelector('.account-actions,button[type=submit]');
   if(actions)actions.before(errorLine);else source.append(errorLine);
  }else source.after(errorLine);
  errorLine.textContent=message;
  if(message&&$('accounts-dialog').open)errorLine.scrollIntoView({block:'nearest'});
 }
 function sdk(){
  if(!sdkPromise)sdkPromise=new Promise((resolve,reject)=>{
   if(window.Telegram?.Login){resolve();return}
   const script=document.createElement('script');script.src='https://oauth.telegram.org/js/telegram-login.js?6';script.onload=resolve;script.onerror=()=>{sdkPromise=null;reject(new Error('Не удалось загрузить вход Telegram. Попробуйте вход по логину.'))};document.head.append(script);
  });return sdkPromise;
 }
 async function prepareTelegram(button,purpose,target){
  button.hidden=!authConfig.telegram_client_id;if(button.hidden)return;button.disabled=true;
  try{
   await sdk();const {nonce}=await api('/api/auth/telegram/challenge',{method:'POST',body:JSON.stringify({purpose})});
   button.onclick=()=>{
    button.disabled=true;
    // Open synchronously in the click handler, with a nonce prepared in advance.
    window.Telegram.Login.auth({client_id:Number(authConfig.telegram_client_id),scope:['profile'],lang:'ru',nonce},async result=>{
     try{
      if(!result?.id_token)throw new Error('Вход через Telegram отменён.');
      await api('/api/auth/telegram/'+(purpose==='link'?'link':'login'),{method:'POST',body:JSON.stringify({nonce,id_token:result.id_token})});
      target.textContent='';await load();
      if(purpose==='link'){button.hidden=true;toast('Telegram привязан. Теперь можно входить двумя способами.');}
     }catch(e){target.textContent=e.message;await prepareTelegram(button,purpose,target)}
    });
    button.disabled=false;
   };button.disabled=false;
   clearTimeout(button.telegramTimer);button.telegramTimer=setTimeout(()=>{
    if((purpose==='login'&&!$('login').hidden)||(purpose==='link'&&$('accounts-dialog').open))prepareTelegram(button,purpose,target);
   },240000);
  }catch(e){target.textContent=e.message;button.disabled=false;button.onclick=()=>prepareTelegram(button,purpose,target)}
 }
 async function init(signal){
  authConfig=await api('/api/auth/config',{signal});
  $('username-field').hidden=authConfig.mode!=='accounts';$('username').required=authConfig.mode==='accounts';
  $('password-label').textContent=authConfig.mode==='accounts'?'Пароль':'Пароль к поездке';
  $('telegram-login').hidden=!authConfig.telegram_client_id;passkeys.configure(authConfig.passkeys);
 }
 function update(){
  notifications.update();
  const user=getData()?.user;
  $('login-open').hidden=Boolean(user);$('accounts-open').hidden=!user;$('logout').hidden=!user;document.querySelector('.profile-summary').hidden=!user;
  const calendar=document.querySelector('.planning-nav');if(calendar)calendar.hidden=!user;
  if($('export-data'))$('export-data').hidden=!user;
  $('hidden-places-open').hidden=!user;
  if(!user){membersRequest++;error('');$('profile-name').textContent='';$('profile-description').textContent='';for(const id of ['account-users','telegram-requests','passkey-list'])$(id).replaceChildren();resetPasswordFields($('accounts-dialog'));return}
  if(!refreshed&&authConfig.mode==='accounts'){refreshed=true;void api('/api/auth/session/refresh',{method:'POST',body:'{}',allowAnonymous:true}).catch(()=>{})}
  $('profile-name').textContent=user.name;
  $('accounts-open').textContent=user.can_setup?'Настроить аккаунты':user.role==='admin'?'Пользователи':'Профиль';
  $('hidden-places-open').hidden=false;
 }
 async function refreshUsers({saved,discard=false}={}){
  const actor=getData()?.user,request=++membersRequest;
  if(actor?.role!=='admin')return;
  const result=await api('/api/admin/users');
  if(request!==membersRequest||!$('accounts-dialog').open||getData()?.user?.id!==actor.id||getData().user.role!=='admin')return;
  const activeAdmins=result.users.filter(u=>u.role==='admin'&&!u.disabled).length;
  const html=result.users.map(u=>{
   const self=u.id===actor.id,lastAdmin=u.role==='admin'&&!u.disabled&&activeAdmins===1;
   return `<details class="account-user"><summary>${esc(u.name)} · ${roleNames[u.role]}${self?' · это вы':''}${u.disabled?' · доступ отключён':''}</summary><form data-user="${esc(u.id)}" data-name="${esc(u.name)}" data-linked="${Boolean(u.telegram_linked)}"><label>Имя<input class="ui-field ui-field--soft" name="name" value="${esc(u.name)}" maxlength="80" required></label><label>Логин<input class="ui-field ui-field--soft" name="username" value="${esc(u.username||'')}" minlength="3" maxlength="40" autocomplete="off" placeholder="${u.telegram_linked?'Необязательно для Telegram':'Логин'}"></label><p class="muted">Telegram: ${u.telegram_linked?'привязан':'не привязан'}</p><label>Права<select class="ui-field ui-field--soft" name="role">${options(u.role)}</select></label>${lastAdmin?'<p class="muted">Последний активный admin: понижение прав и отключение недоступны.</p>':''}<label>Новый пароль<input name="password" type="password" minlength="6" maxlength="256" autocomplete="new-password" placeholder="Без изменений"></label><label>Повторите новый пароль<input name="password_confirmation" type="password" minlength="6" maxlength="256" autocomplete="new-password" placeholder="Если меняете пароль"></label><label class="checkbox-label"><input name="disabled" type="checkbox" ${u.disabled?'checked':''} ${self||lastAdmin?'disabled':''}> Доступ отключён${self?' (свой аккаунт отключить нельзя)':''}</label><p class="muted">${self?'После сохранения вы выйдете из аккаунта на всех устройствах.':'После сохранения участник выйдет из аккаунта на всех устройствах.'}</p><div class="account-actions"><button class="ui-button ui-button--primary" type="submit" disabled>Сохранить</button><button class="ui-button ui-button--danger" type="button" data-delete-user ${self||lastAdmin?'disabled':''}>Удалить аккаунт</button></div></form></details>`;
  }).join('');
  updateMemberRows($('account-users'),html,{saved,discard});
  for(const form of $('account-users').querySelectorAll('form')){
   const user=result.users.find(u=>u.id===form.dataset.user);
   syncMemberSave(form);
   if(user.role==='admin'&&!user.disabled&&activeAdmins===1)for(const option of form.elements.role.options)option.disabled=option.value!=='admin';
  }
  enhancePasswordFields($('account-users'));
  $('telegram-requests').innerHTML=result.requests.length?'<h3>Заявки Telegram</h3>'+result.requests.map(u=>`<div class="telegram-request" data-request="${esc(u.subject)}"><strong>${esc(u.name)}</strong><select class="ui-field ui-field--soft" aria-label="Права нового участника">${options('viewer')}</select><button type="button" class="ui-button ui-button--primary" data-approve>Одобрить</button><button type="button" class="ui-button ui-button--quiet ui-button--compact" data-reject>Отклонить</button></div>`).join(''):'<p class="muted">Новых заявок нет.</p>';
  $('telegram-requests').onclick=async event=>{
   const row=event.target.closest('[data-request]');if(!row||!event.target.closest('button'))return;
   event.target.disabled=true;error('');try{
    if(event.target.hasAttribute('data-approve'))await api('/api/admin/users',{method:'POST',body:JSON.stringify({telegram_request:row.dataset.request,name:row.querySelector('strong').textContent,role:row.querySelector('select').value})});
    else await api('/api/admin/telegram-requests/reject',{method:'POST',body:JSON.stringify({subject:row.dataset.request})});
    await refreshUsers();
   }catch(e){error(e.message);event.target.disabled=false}
  };
 }
 async function openProfile({focusNotifications=false}={}){
  const user=getData()?.user;if(!user||!focusNotifications&&!canOpen())return;error('');
  const dialog=$('accounts-dialog'),title=$('account-title');
  title.textContent=user.can_setup?'Первый admin':user.role==='admin'?'Профиль и пользователи':'Мой профиль';
  if(!dialog.open){dialog.showModal();dialog.querySelector('.ui-overlay-body').scrollTop=0}
  title.focus({preventScroll:true});
  resetPasswordFields($('change-password'));$('change-password').reset();
  if(user.role==='admin'&&!user.can_setup){$('account-users').replaceChildren();$('telegram-requests').replaceChildren()}
  $('own-profile').hidden=user.can_setup;$('own-profile').querySelector('h3').hidden=user.role!=='admin';
  $('current-password-field').hidden=!user.has_password;$('change-password').elements.current_password.required=user.has_password;
  $('own-username-field').hidden=Boolean(user.username);$('change-password').elements.username.required=!user.username;
  $('setup-account').hidden=!user.can_setup;$('admin-section').hidden=user.can_setup||user.role!=='admin';
  $('profile-description').textContent=user.can_setup?'Задайте личный логин и новый пароль. Нынешний общий пароль после настройки перестанет действовать.':`${user.name} · ${roleNames[user.role]}`;
  $('telegram-link').hidden=user.can_setup||user.telegram_linked||!authConfig.telegram_client_id;
  if(focusNotifications)notifications.open();
  try{
   if(!user.can_setup)await passkeys.open();
   if(user.role==='admin'&&!user.can_setup)await refreshUsers();
   if(!$('telegram-link').hidden)await prepareTelegram($('telegram-link'),'link',$('account-error'));
  }catch(e){error(e.message)}
 }
 $('accounts-open').onclick=e=>{e.currentTarget.focus({preventScroll:true});return openProfile()};
 $('users-refresh').onclick=()=>edits.refresh(async()=>{
  const button=$('users-refresh'),list=$('account-users');
  error('');button.disabled=true;list.inert=true;
  try{await refreshUsers({discard:true})}
  catch(e){error(e.message,button)}
  finally{button.disabled=false;list.inert=false}
 });
 function submitAccount(event,save){
  event.preventDefault();
  const form=event.target,group=form.closest('#admin-section')||form;
  if(form.dataset.stale||group.inert)return;
  error('');
  if(!confirmPassword(form)){error('Пароли не совпадают.',form);return;}
  const proceed=async()=>{
   group.inert=true;form.setAttribute('aria-busy','true');
   try{await save(form)}catch(e){error(e.message,form)}
   finally{group.inert=false;form.removeAttribute('aria-busy')}
  };
  if(form.id==='change-password'||form.dataset.user===getData()?.user?.id)edits.beforeSignOut(form,proceed);
  else void proceed();
 }
 $('setup-account').onsubmit=event=>submitAccount(event,async form=>{
   await api('/api/auth/setup',{method:'POST',body:JSON.stringify({name:form.elements.name.value,username:form.elements.username.value,password:form.elements.password.value,password_confirmation:form.elements.password_confirmation.value,state_scope:'shared'})});
   form.reset();resetPasswordFields(form);$('accounts-dialog').close();await init();await load();toast('Учётная запись admin создана. Общий пароль больше не действует.');
 });
 $('create-account').onsubmit=event=>submitAccount(event,async form=>{
   await api('/api/admin/users',{method:'POST',body:JSON.stringify({name:form.elements.name.value,username:form.elements.username.value,password:form.elements.password.value,password_confirmation:form.elements.password_confirmation.value,role:form.elements.role.value})});
   form.reset();resetPasswordFields(form);await refreshUsers();toast('Пользователь добавлен.');
 });
 $('change-password').onsubmit=event=>submitAccount(event,async form=>{
   await api('/api/auth/password',{method:'POST',body:JSON.stringify({current_password:form.elements.current_password.value,username:form.elements.username.value,password:form.elements.password.value,password_confirmation:form.elements.password_confirmation.value})});
   resetPasswordFields(form);$('accounts-dialog').close();await load().catch(e=>{if(e.status!==401)throw e});toast('Пароль изменён. Войдите с новым паролем.');
 });
 function syncMemberSave(form){
  form.querySelector('button[type="submit"]').disabled=!Object.keys(memberChanges(form)).length;
 }
 $('account-users').oninput=$('account-users').onchange=event=>{
  if(event.target.form)syncMemberSave(event.target.form);
  const form=event.target.closest('form');if(form&&event.target.name==='password')form.elements.password_confirmation.required=Boolean(event.target.value);
 };
 $('account-users').onclick=async event=>{
  const button=event.target.closest('[data-delete-user]');if(!button)return;
  const form=button.closest('form');
  if(!window.confirm(`Удалить аккаунт «${form.dataset.name}»? Вход станет недоступен. Заметки и история карты сохранятся. Это действие нельзя отменить.`))return;
  button.disabled=true;error('');
  try{await api('/api/admin/users/'+form.dataset.user,{method:'DELETE'});await refreshUsers();toast('Аккаунт удалён.');}
  catch(e){error(e.message,form);button.disabled=false}
 };
 $('account-users').onsubmit=event=>{
  if(!Object.keys(memberChanges(event.target)).length){event.preventDefault();return;}
  submitAccount(event,async form=>{
   const payload=memberChanges(form);
   if(!Object.keys(payload).length)return;
   const result=await api('/api/admin/users/'+form.dataset.user,{method:'PUT',body:JSON.stringify(payload)});
   resetPasswordFields(form);
   if(result.reauthenticate){$('accounts-dialog').close();await load().catch(e=>{if(e.status!==401)throw e});toast('Аккаунт обновлён. Войдите снова.');}
   else{await refreshUsers({saved:form});toast('Данные сохранены. Участник вышел из аккаунта на всех устройствах.');}
  });
 };
 return {init,update,notifications,openNotifications:()=>openProfile({focusNotifications:true}),resetLoginPassword:()=>resetPasswordFields($('login-form')),hideLogin:()=>autofill.hide(),showLogin:()=>{resetPasswordFields($('login-form'));autofill.show();if(authConfig.telegram_client_id)prepareTelegram($('telegram-login'),'login',$('login-error'))}};
}
