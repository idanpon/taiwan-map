// Shared by the authenticated site and the isolated MCP Apps card.
import {transportModes} from './planning-travel.js';
import {parseDateInput} from './date-picker.js';
import {fieldNames,valueNames,bookingChangeText} from './planning-change-fields.js';
import {when} from './planning-presentation.js';
import {dateLabel} from './planning-model.js';

export function node(tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;}
const statusLabels={draft:'Личный черновик',ready:'Ожидает подтверждения',applied:'Сохранено в поездку',cancelled:'Предложение отменено'};
const names={name:'Название',local_name:'Местное название',city:'Город',category_id:'Категория',lat:'Широта',lon:'Долгота',address:'Адрес',summary:'Описание',tip:'Совет',verified_at:'Проверено',coordinate_accuracy:'Точность точки',coordinate_source_url:'Источник координат',hours:'Часы работы',links:'Ссылки',hidden:'Скрыто с карты',status_id:'Статус места',note:'Заметка участников',tags:'Ярлыки',kind:'Тип',title:'Название',description:'Описание',state:'Состояние',priority:'Приоритет',assignee_id:'Ответственный',date_start:'Дата начала',date_end:'Дата окончания',starts_at:'Начало',ends_at:'Окончание',event_timezone:'Часовой пояс',fixed_external:'Фиксированный срок',source_urls:'Источники',options:'Варианты',places:'Связанные места',dependencies:'Зависит от',selected_option_id:'Выбранный вариант',resolved_at:'Решение принято',sort_order:'Порядок',label:'Название',url:'Ссылка',timezone:'Часовой пояс',weekly:'По дням недели',exceptions:'Исключения',always:'Круглосуточно',source_url:'Источник',intervals:'Время',day:'День недели',date:'Дата',photoSpot:'Место для фото',limitedDates:'Ограниченные даты',startDate:'С',endDate:'По',scheduleText:'Расписание',enabled:'Включено',reservation:'Бронирование',affects_visit:'Влияет на посещение',unselected_action:'Если не выбран',option_id:'Вариант',place_id:'Место',place_name:'Название места',transport:'Переезд',mode:'Вид транспорта',arrival_timezone:'Пояс прибытия',service_number:'Номер',departure_details:'Детали отправления',arrival_details:'Детали прибытия',stops:'Остановки'};
const enumLabels={task:'Задача',visit:'Посещение',decision:'Решение',stay:'Проживание',transport:'Транспорт',open:'Открыто',in_progress:'В работе',done:'Готово',cancelled:'Отменено',low:'Низкий',normal:'Обычный',high:'Высокий',critical:'Срочный',keep:'Оставить',hide:'Скрыть',official:'Официальный',source:'Источник',booking:'Бронирование',other:'Другое'};
const routeNames={...names,...fieldNames,location_state:'Место',place_match_override:'Место проверено вручную',task_activation:'Когда нужна задача',cancelled_nights_json:'Отменённые ночи',
  route_owner_decision_id:'Выбор',purchase_placement_id:'Пункт покупки',nights:'Ночи',ticket_count:'Число билетов',
  completion_placement_id:'Завершённый пункт',completion_snapshot_json:'Результат задачи',transport_json:'Переезд',
  purchase_task_id:'Задача покупки',owner_scope_id:'Общий участок',shared:'Общее использование'};
const routeValues={...valueNames,...enumLabels,manual:'Вручную',none:'Нет',verified:'Да',cancel:'Отмена',exchange:'Обмен',review:'Проверка',linked_needs:'По связанным требованиям',
  independent:'Во всей своей области',scope:'В рабочем варианте',pending:'Нужна проверка',lodging:'Проживание',activity:'Посещение',
  produce:'Подготовка',task_result:'Выполнение задачи',admission:'Вход',rail:'Поезд'};
function routeValue(value,key,row,labels){
  if(value==null||value==='')return '—';
  const booking=bookingChangeText(key,value);
  if(booking!==undefined)return booking;
  if(key==='asset_id')return 'Загруженный файл';
  if(key==='fixed_external')return value?'Да':'Нет';
  if(key==='state'&&row.kind==='task')return ({open:'Открыта',done:'Выполнена',cancelled:'Отменена'})[value]||enumLabels[value]||String(value);
  if(['completed_at','archived_at'].includes(key)&&typeof value==='number')return new Date(value).toLocaleString('ru');
  if(['date_start','date_end','local_date'].includes(key))return dateLabel(value);
  if(['starts_at','ends_at','at'].includes(key))return when({at:value,timezone:row[key==='ends_at'?'end_timezone':'start_timezone']||row.timezone||row.event_timezone});
  if(typeof value==='string'&&(key.endsWith('_json')||key==='source_urls')){
    try{value=JSON.parse(value);}catch{return value;}
  }
  if(Array.isArray(value))return value.map(v=>routeValue(v,'',row,labels)).join(', ')||'—';
  if(value&&typeof value==='object')return Object.entries(value).filter(([k,v])=>k!=='schema_version'&&v!=null)
    .map(([k,v])=>(routeNames[k]||k)+' · '+routeValue(v,k,row,labels)).join(', ')||'—';
  if(key.endsWith('_id'))return Object.hasOwn(labels,value)?labels[value]:String(value);
  if(typeof value==='boolean')return value?'Да':'Нет';
  if(['title','description','note','reference','label','provider_name','reason'].includes(key))return String(value);
  return Object.hasOwn(routeValues,value)?routeValues[value]:String(value);
}
function format(value,labels={},key=''){
  if(key==='status_id'&&value===null)return 'Без статуса';
  if(value===undefined||value===null||value==='')return '—';
  if(typeof value==='boolean')return value?'Да':'Нет';
  if(Array.isArray(value))return value.length?value.map(v=>format(v,labels,key)).join('; '):'—';
  if(key==='mode')return transportModes[value]||String(value);
  if(key==='places'&&typeof value==='object')return [({lodging:'Жильё',departure:'Отправление',arrival:'Прибытие'})[value.role],value.place_name||labels[value.place_id]||'Место',value.option_id?'вариант «'+(labels[value.option_id]||value.option_id)+'»':'',value.affects_visit?'влияет на посещение':'',value.unselected_action==='hide'?'скрыть, если не выбрано':'',value.deleted?'место удалено':''].filter(Boolean).join(' · ');
  if(key==='tags'&&typeof value==='object')return [value.photoSpot?'Место для фото':'',value.limitedDates?.enabled?format(value.limitedDates,labels):'',value.reservation?.enabled?'Бронирование: '+(value.reservation.url||'ссылка не указана'):''].filter(Boolean).join('; ')||'—';
  if(typeof value==='object')return Object.entries(value).filter(([k,v])=>!['id','item_id'].includes(k)&&v!==null&&v!==''&&(!Array.isArray(v)||v.length)).map(([k,v])=>`${names[k]||k}: ${format(v,labels,k)}`).join(' · ')||'—';
  if(key==='day')return ['Вс','Пн','Вт','Ср','Чт','Пт','Сб'][value];
  if(key==='resolved_at'&&typeof value==='number')return new Date(value).toLocaleString('ru');
  return labels[value]||enumLabels[value]||String(value);
}
export function unpack(result){
  const value=result.structuredContent||result;
  if(result.isError||value.error){const error=new Error(value.error||result.content?.find(c=>c.type==='text')?.text||'Не удалось выполнить действие.');error.status=value.status;throw error;}
  return value;
}
export async function applyWithRecovery(call,proposal,acknowledgements=[]){
  const args={id:proposal.id,version:proposal.version,confirmation_token:proposal.preview.confirmation_token,confirmed_via:'button',...(acknowledgements.length?{acknowledgements}:{})};
  for(let attempt=0;attempt<4;attempt++){
    try{return await call('proposal_apply',args);}catch(error){
      if(error.status&&error.status<500)throw error;
      let current;
      try{current=await call('proposal_read',{id:proposal.id});}catch(readError){if(readError.status&&readError.status<500)throw readError;}
      if(current?.status==='applied')return current.result;
      if(attempt===3){const unknown=new Error('Результат пока не подтверждён. Нажмите «Проверить результат» или вернитесь к предложению позже. Не создавайте повторный пакет.');unknown.unknown=true;throw unknown;}
      await new Promise(resolve=>setTimeout(resolve,300*2**attempt));
    }
  }
}
export function mountAssistant(root,call,{onApplied=()=>{},openLink}={}){
  let proposal=null,busy=false,confirmed=new Set();
  const message=node('p','','assistant-message');message.setAttribute('role','status');
  const button=(text,fn,primary=false)=>{const b=node('button',text,primary?'assistant-primary':'');b.type='button';b.addEventListener('click',()=>action(fn));return b;};
  function syncApply(){const b=root.querySelector('[data-confirm-proposal]');if(b)b.disabled=busy||proposal?.preview?.can_apply===false||(proposal?.preview?.acknowledgements||[]).some(a=>!confirmed.has(a.key));}
  async function action(fn){if(busy)return;busy=true;root.querySelectorAll('button').forEach(b=>b.disabled=true);message.textContent='Проверяем…';try{await fn();}catch(e){message.textContent=e.message+(e.status===409?' Обновите данные и подтвердите новый предпросмотр.':'');message.className='assistant-message assistant-error';}finally{busy=false;root.querySelectorAll('button').forEach(b=>b.disabled=false);syncApply();}}
  function set(value){if(value.proposal_id&&value.status==='applied')proposal={...proposal,id:value.proposal_id,title:value.title||proposal?.title,status:'applied',preview:proposal?.preview||{labels:value.labels},result:value,review_url:value.review_url||proposal?.review_url};else proposal=value;render();}
  async function refresh(){set(await call('proposal_read',{id:proposal.id}));}
  function render(){
    confirmed=new Set();
    root.replaceChildren();message.textContent='';message.className='assistant-message';
    if(!proposal?.id){root.append(node('p','Предложение ещё не подготовлено. Продолжите обсуждение в чате.'));return;}
    const blocked=proposal.status==='ready'&&proposal.preview?.can_apply===false;
    root.append(node('p',blocked?'Есть конфликт':statusLabels[proposal.status]||proposal.status,'assistant-badge'),node('h2',proposal.title||'Изменения поездки'));
    const details=proposal.status==='applied'?proposal.result:proposal.preview;
    const route=Boolean(proposal.planning_commands||proposal.input?.planning_commands||proposal.preview?.domain_changeset||proposal.domain_changeset_id||proposal.result?.schema_version===3);
    const ready=proposal.status==='ready';
    if(proposal.status==='applied')root.append(node('p','Сервер подтвердил сохранение. Повторное нажатие не создаст дубликатов.','assistant-success'));
    else if(route){
      root.append(node('p',ready?proposal.preview.visibility:'Изменений в общем плане нет.','assistant-muted'));
      if(blocked)root.append(node('p','Сначала устраните конфликт и обновите предпросмотр.','assistant-error'));
    }
    else root.append(node('p','Места видны публично, если не скрыты. План и заметки доступны только участникам поездки.','assistant-muted'));
    if(details?.changes){
      const labels=details.labels||proposal.preview?.labels||{};
      if(proposal.preview?.reasons?.length){const reasons=node('ul');for(const reason of proposal.preview.reasons)reasons.append(node('li',reason.reason));root.append(reasons);}
      for(const change of details.changes){
        const item=node('article',undefined,'assistant-change');
        const noun=change.entity==='decisions'?'выбор':change.entity==='place'?'место':({task:'задачу',visit:'посещение',decision:'решение',stay:'проживание',transport:'переезд'})[(change.after||change.before)?.kind]||'запись плана';
        const verb={create:'Добавить',update:'Изменить',delete:'Удалить'}[change.action];
        if(route&&change.entity==='service_tasks')item.append(node('h3','Связь задачи с бронью'));
        else item.append(node('h3',`${proposal.status==='applied'?(change.action==='delete'?'Удалено':'Сохранено'):verb+' '+noun}: ${change.name}`));
        const list=node('dl'),extra=node('dl'),fold=node('details');
        const important=new Set(['hidden','status_id','selected_option_id','state','date_start','date_end','starts_at','ends_at','assignee_id','fixed_external','dependencies','places','kind','transport','event_timezone']);
        if(route)for(const k of ['working_option_id','accepted_option_id','service_id','task_id','stay_followup_json','action','document_id','required_units','allocated_units','external_url'])important.add(k);
        const display=(row,key)=>route?routeValue(row?.[key],key,row,labels):format(row?.[key],labels,key);
        for(const key of change.fields){
          const after=display(change.after,key),before=display(change.before,key);
          if(route&&change.action==='create'){
            if(key==='kind'&&change.entity==='items')continue;
            if(key==='event_timezone'&&!change.after.starts_at&&!change.after.ends_at)continue;
          }
          if(change.action==='create'&&(after==='—'||['name','title','sort_order'].includes(key)||(after==='Нет'&&key!=='hidden')))continue;
          const target=important.has(key)?list:extra,dd=node('dd',change.action==='create'?after:change.action==='delete'?before:`${before} → ${after}`);
          if(change.action==='create'&&/^https?:\/\//.test(after)&&!after.includes(' ')){const link=node('a',after);link.href=after;link.target='_blank';link.rel='noopener noreferrer';if(openLink)link.addEventListener('click',e=>{e.preventDefault();action(()=>openLink(after));});dd.replaceChildren(link);}
          target.append(node('dt',(route?routeNames:names)[key]||key),dd);
        }
        if(list.childElementCount)item.append(list);
        if(extra.childElementCount){fold.append(node('summary','Сведения и источники: '+[...extra.querySelectorAll('dt')].map(e=>e.textContent.toLowerCase()).join(', ')),extra);item.append(fold);}
        root.append(item);
      }
      if(!details.changes.length)root.append(node('p','Новых изменений нет.'));
      const warnings=[...(ready&&details.other_warnings||details.warnings||[]),...(proposal.preview?.uncertainties||[])];
      if(warnings.length){const list=node('ul',undefined,'assistant-warning');for(const warning of warnings)list.append(node('li',typeof warning==='string'?warning:format(warning)));root.append(node('h3','Нужно учесть'),list);}
      if(ready&&details.route_warnings?.length){
        const fold=node('details'),list=node('ul');
        for(const text of details.route_warnings)list.append(node('li',text));
        fold.append(node('summary','Другие предупреждения маршрута · '+details.route_warnings.length),list);
        root.append(fold);
      }
    }else if(route&&proposal.status==='draft'){
      root.append(node('p','Откройте предпросмотр, чтобы проверить изменения маршрута и подготовки.'));
    }else if(proposal.operations&&!route){const list=node('ul');for(const op of proposal.operations)list.append(node('li',`${op.data?.name||op.data?.title||'Изменение записи'} — ${op.reason}`));root.append(list,node('p','Черновик сохранён лично для вас. На карту ничего не добавлено.'));}
    const actions=node('div',undefined,'assistant-actions');
    if(ready){
      const groups=proposal.preview.acknowledgement_groups??
        (proposal.preview.acknowledgements||[]).map(ack=>({keys:[ack.key],details:[],label:ack.label}));
      for(const group of groups){
        const label=node('label',undefined,'assistant-warning'),input=node('input');input.type='checkbox';
        for(const text of group.details)root.append(node('p',text));
        input.addEventListener('change',()=>{
          for(const key of group.keys)input.checked?confirmed.add(key):confirmed.delete(key);
          syncApply();
        });
        label.append(input,document.createTextNode(group.label));root.append(label);
      }
    }
    if(!['applied','cancelled'].includes(proposal.status)){
      if(proposal.status==='ready'){const b=button('Подтвердить изменения',async()=>{const receipt=await applyWithRecovery(call,proposal,[...confirmed]);set(receipt);try{await onApplied(receipt);}catch{/* A chat notification is not the write receipt. */}},true);b.dataset.confirmProposal='';actions.append(b);}
      actions.append(button(proposal.status==='ready'?'Обновить предпросмотр':'Проверить и показать',async()=>set(await call('proposal_preview',{id:proposal.id,version:proposal.version})),proposal.status==='draft'));
      actions.append(button(route?'Как изменить':'Изменить',edit),button('Оставить черновиком',async()=>set(await call('proposal_draft',{id:proposal.id,version:proposal.version}))),button('Отменить предложение',async()=>set(await call('proposal_cancel',{id:proposal.id,version:proposal.version}))));
    }
    actions.append(button('Проверить результат',refresh));root.append(actions,message);
    syncApply();
    if(proposal.review_url&&openLink){const link=button('Открыть на сайте',()=>openLink(proposal.review_url));root.append(link);}
  }
  async function edit(){
    if(proposal.input?.planning_commands||proposal.planning_commands){message.textContent='Уточните изменения в чате или оставьте этот пакет черновиком и внесите правки в плане. После правки нужен новый предпросмотр.';return;}
    const context=await call('trip_read',{}),input=structuredClone(proposal.input),form=node('form');
    const field=(parent,label,value,type='text')=>{
      const wrap=node('label',label),control=node('input');
      control.type='text';
      control.value=type==='date'&&value?value.split('-').reverse().join('.'):value??'';
      if(type==='date'){control.placeholder='ДД.ММ.ГГГГ';control.inputMode='numeric';}
      wrap.append(control);parent.append(wrap);return control;
    };
    const title=field(form,'Название предложения',input.title);title.maxLength=160;
    const edits=[];
    for(const op of input.operations){
      const box=node('fieldset'),legend=node('legend',op.data?.name||op.data?.title||op.reason);box.append(legend);
      const include=field(box,'Включить в пакет',null,'checkbox');include.checked=true;
      const update={op,include};
      if(op.data?.title!==undefined)update.title=field(box,'Название',op.data.title);
      if(op.data&&op.kind.startsWith('plan.')){
        const current=context.planning.items.find(i=>i.id===op.id)||{};
        // Exact time editing needs a timezone-aware form in the calendar.
        const values={...current,...op.data};
        if(!values.starts_at&&!values.ends_at){for(const k of ['date_start','date_end'])update[k]=field(box,names[k],values[k],'date');}
        else box.append(node('p','Точное время и часовой пояс можно уточнить в чате.','assistant-muted'));
      }
      if(['place.create','place.visibility'].includes(op.kind)){update.hidden=field(box,'Скрыть место с публичной карты',null,'checkbox');update.hidden.checked=Boolean(op.hidden);}
      if(op.kind==='place.state'){
        const label=node('label','Статус места'),select=node('select'),p=context.places.find(p=>p.id===op.id);
        const none=node('option','Без статуса');none.value='';select.append(none);
        for(const s of context.statuses.filter(s=>!s.archived)){const option=node('option',s.label);option.value=s.id;select.append(option);}
        select.value=Object.hasOwn(op.data,'status_id')?op.data.status_id||'':p?.status_id||'';label.append(select);box.append(label);update.status=select;
      }
      box.append(node('p',op.reason,'assistant-muted'));form.append(box);edits.push(update);
    }
    const buttons=node('div',undefined,'assistant-actions');
    buttons.append(button('Сохранить и проверить',async()=>{
      const operations=edits.filter(e=>e.include.checked).map(e=>{
        const op=e.op;
        if(e.title)op.data.title=e.title.value;
        for(const k of ['date_start','date_end'])if(e[k]){
          const date=parseDateInput(e[k].value);
          if(date===null)throw Error('Укажите дату в формате ДД.ММ.ГГГГ.');
          op.data[k]=date||null;
        }
        if(e.hidden)op.hidden=e.hidden.checked;
        if(e.status)op.data.status_id=e.status.value||null;
        return op;
      });
      if(!operations.length)throw new Error('Оставьте хотя бы одно изменение или отмените предложение.');
      const saved=await call('proposal_save',{id:proposal.id,version:proposal.version,title:title.value,operations,uncertainties:input.uncertainties});
      set(saved);set(await call('proposal_preview',{id:saved.id,version:saved.version}));
    },true),button('Вернуться без изменений',async()=>render()));
    form.addEventListener('submit',e=>e.preventDefault());form.append(buttons,message);root.replaceChildren(node('h2','Уточнить предложение'),node('p','После правки потребуется новый предпросмотр и подтверждение. Зависимые записи должны оставаться в пакете.','assistant-muted'),form);
  }
  return {set};
}
