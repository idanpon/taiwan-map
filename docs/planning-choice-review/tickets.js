import {pill, routeIcon} from '../../public/route-ui.js';
import {form, select} from '../../public/route-planning-forms.js';
import {detail} from '../../public/route-planning-details.js';
import {taskCard} from '../../public/route-planning-view.js';
import {ticketFitReview, ticketUseSummary} from '../../public/route-ticket-review.js';
import {softRow} from '../../public/soft-row.js';
import {installDatePicker} from '../../public/date-picker.js';
import {escapeHtml as esc} from '../../public/client-runtime.js';
import {agenda, bindLocalForm, clock, day5, dialogFor, moveFields, noticeFor, quietAction,
  readMove, setupInputs, sheetContent, snapshot, stamp, toPlacement} from './fixture.js';

const scenarios = {move:'Перенос посещения', working:'Смена рабочего варианта', registry:'Билеты вне маршрута'};
const visitTitle = 'Музей изящных искусств';
const ticketTitle = 'Вход в Музей изящных искусств';
const buyTitle = 'Купить билет · '+visitTitle;
const taskTitle = 'Разобраться с билетом';
const sample = stamp('museum',day5,'12:00',45,'option-1');
const alternative = stamp('museum',day5,'14:00',45,'option-2');
const keyOf = slot => [slot.day,slot.start,slot.duration,slot.item].join('/');
const shortDay = day => new Intl.DateTimeFormat('ru',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(day+'T12:00:00Z'));
const oldTicketTime = shortDay(sample.day)+' · '+clock(sample.start);

installDatePicker(document,{today:()=>day5});
const emptyAttachmentsPreview=document.getElementById('route-ticket-empty-attachments');
const detailPreview=emptyAttachmentsPreview??document.getElementById('route-ticket-detail-spacing');
mountTickets(detailPreview??document.getElementById('route-choice-ticket-inline'),{
  detailOnly:Boolean(detailPreview), showEmptyAttachments:Boolean(emptyAttachmentsPreview)
});

function mountTickets(host,{detailOnly,showEmptyAttachments}){
  const prefix = 'ticket-review';
  const optionId = n => prefix+'-'+n;
  const choice = {id:prefix,options:[optionId(1),optionId(2)]};
  const stage = document.createElement('div');
  stage.className='route-review-stage';
  const scenarioPicker=detailOnly?'':`<div class="route-review-picker">${select('scenario','Сценарий',scenarios,'move')}</div>`;
  stage.innerHTML = scenarioPicker+'<div class="route-review-content"></div>';
  host.append(stage);
  const content=stage.querySelector('.route-review-content');
  const picker=stage.querySelector('[name=scenario]');
  const dialog=dialogFor(host,prefix+'-dialog');
  const notice=noticeFor(host);
  const existing=id=>id===optionId(1)?1:2;
  let state, draft, workingTarget, reopened, phase;

  function reset(scenario){
    notice.clear();
    phase='route';
    state={scenario, reviewed:new Map([[keyOf(sample),'fits'],[keyOf(alternative),'other']]),
      slots:[sample,alternative].map((slot,i)=>({...slot,scope:optionId(i+1)})),
      working:scenario==='registry'?2:1, viewed:scenario==='move'?1:2,
      excluded:scenario==='registry', settled:false, final:false};
    if(scenario==='move') beginEdit();
    else render();
  }

  const answerFor = slot => state.reviewed.get(keyOf(slot));
  const activeSlot = () => state.slots[state.working-1];
  const ticketUsed = () => answerFor(activeSlot())==='fits';
  const unused = () => state.excluded&&!ticketUsed();
  const caption = slot => shortDay(slot.day)+' · '+clock(slot.start)+'–'+clock(slot.start+slot.duration);

  function model(){
    const events={museum:{title:visitTitle,category:'culture',place:'Тайбэй'}};
    const selected=state.final?activeSlot():null;
    const slots=selected?[{...selected,scope:'trip'}]:state.slots;
    return snapshot({events,slots,choices:state.final?[]:[{...choice,working:optionId(state.working)}],prepare:sources=>{
      sources.bookings.push({id:'museum-booking',category:'activity',provider_name:'Музей изящных искусств'});
      sources.services.push({id:'museum-ticket',booking_id:'museum-booking',category:'activity',
        kind:'admission',title:ticketTitle,state:'confirmed',validity:'exact_start',
        starts_at:toPlacement(sample).starts_at,start_timezone:'Asia/Taipei',capacity_units:1,unit_type:'group',
        terms_json:'{"schema_version":1}'});
      sources.service_places.push({id:'venue',service_id:'museum-ticket',place_id:'museum',role:'visit'});
      for(const slot of slots){
        const id=slot.scope+'-entry',p=toPlacement(slot);
        const ready=answerFor(slot)==='fits';
        const working=slot===activeSlot()||state.final;
        const task=ready?id+'-bought':working?id+'-buy':null;
        if(task)sources.items.push({id:task,title:buyTitle,kind:'task',priority:'normal',state:ready?'done':'open',
          activation_scope_id:slot.scope,task_activation:'linked_needs'});
        sources.needs.push({id,scope_id:slot.scope,kind:'admission',lifecycle:'active',label:visitTitle,
          required_units:1,unit_type:'group',criteria_json:'{"schema_version":1}',purchase_task_id:task});
        sources.need_targets.push({id:id+'-target',need_id:id,placement_id:p.id});
        if(task)sources.need_tasks.push({id:id+'-task',need_id:id,task_id:task,relation:'produce'});
        if(ready)sources.need_services.push({id:id+'-ticket',need_id:id,service_id:'museum-ticket',allocated_units:1});
      }
      if(unused()){
        sources.items.push({id:'resolve-ticket',kind:'task',title:taskTitle,activation_scope_id:'trip',
          state:state.settled?'done':'open',priority:'normal'});
        sources.service_tasks.push({id:'ticket-task',task_id:'resolve-ticket',service_id:'museum-ticket'});
      }
    }});
  }

  function beginEdit(){
    const option=state.final?state.working:state.viewed;
    const current=state.slots[option-1];
    const start=current.start===sample.start?alternative.start:sample.start;
    draft={from:{...current},to:{...current,start},answer:'',valid:true,option};
    reopened=false;
    phase='edit';
    render();
  }

  function fillFit(){
    const area=content.querySelector('[data-fit]');
    if(!area)return;
    const known=answerFor(draft.to);
    const unchanged=keyOf(draft.from)===keyOf(draft.to);
    const review=reopened||!unchanged&&(known||answerFor(draft.from)==='fits');
    area.innerHTML=!review?'':ticketFitReview({
      title:ticketTitle,ticketWhen:oldTicketTime,answer:draft.answer||known,
      remembered:Boolean(known&&!reopened),ticketId:'museum-ticket',id:prefix
    });
    updateFit();
  }

  function updateFit(){
    const decision=draft.answer||answerFor(draft.to);
    const hint=content.querySelector('[data-ticket-fit-hint]');
    if(hint)hint.textContent=decision==='other'
      ? (draft.option===state.working
        ? 'В подготовке появятся покупка на новое время и задача по прежнему билету.'
        : 'Задача на покупку появится, если этот вариант станет рабочим.')
      : decision==='fits'?'Подготовка посещения закрыта на это время.':'';
    const submit=content.querySelector('button[type=submit]');
    const needsAnswer=content.querySelector('input[type=radio]')&&!decision;
    if(submit)submit.disabled=!draft.valid||Boolean(needsAnswer);
  }

  function renderEditor(){
    const timeBlock=`<p class="route-caption route-review-current">Сейчас ${esc(caption(draft.from))} · Тайбэй</p>`+
      moveFields(draft.to)+`<p class="route-caption route-review-end" data-review-end>Окончание в ${clock(draft.to.start+draft.to.duration)}</p>`;
    content.innerHTML=`<section class="ui-panel ui-overlay ui-sheet route-sheet route-review-sheet">
      ${sheetContent('Изменить время',
        form(timeBlock+'<div data-fit></div>','Сохранить время'),
        {id:prefix+'-edit',kicker:visitTitle})}
    </section>`;
    fillFit();
  }

  function registryContent(){
    const matches=state.final?[]:state.slots.flatMap((slot,i)=>answerFor(slot)==='fits'?
      [`<span>Подходит для варианта ${i+1} · ${esc(caption(slot))}</span>`]:[]);
    const badge=pill(state.settled?'Без использования':'Вне маршрута','neutral','archive');
    const row=softRow({title:ticketTitle,metaHtml:`<span>${esc(oldTicketTime)}</span>${badge}${matches.join('')}`,
      icon:routeIcon('ticket'),iconTone:'accent',attributes:'data-route-action="open" data-id="service:museum-ticket"'});
    return `<div class="ui-list ui-soft-list route-ticket-registry-list">${row}</div>`;
  }

  function render(){
    if(phase==='edit'){renderEditor();return;}
    const plan=model();
    if(detailOnly){
      const ticket=detail(plan,'service','museum-ticket',false);
      content.innerHTML=`<section class="ui-panel ui-overlay ui-sheet route-sheet route-review-sheet">
        ${sheetContent(ticket.title,ticket.html,{id:prefix+'-ticket',symbol:'ticket',kicker:'Билеты и брони'})}
      </section>`;
      if(showEmptyAttachments&&!content.querySelector('.route-attachment-list')){
        content.querySelector('.route-service-overview .route-caption')?.append(document.createElement('br'),'Вложений нет');
      }
      return;
    }
    if(state.scenario==='registry'){
      content.innerHTML=`<section class="ui-panel ui-overlay ui-sheet route-sheet route-review-sheet">
        ${sheetContent('Билеты вне маршрута',registryContent(),{id:prefix+'-registry',symbol:'ticket',kicker:'Билеты и брони'})}
      </section>`;
      return;
    }
    const month=activeSlot().day;
    content.replaceChildren(agenda(plan,month,state.final?{}:{[prefix]:optionId(state.viewed)}));
    const actions=document.createElement('div');
    actions.className='route-actions route-review-actions';
    actions.innerHTML=quietAction('edit-sample','Изменить время','clock')+
      (unused()?quietAction('show-registry', 'Билеты вне маршрута', 'ticket'):'');
    content.append(actions);
    const tasks=plan.derived.tasks.filter(task=>task.applicable&&task.state==='open');
    if(tasks.length){
      const list=document.createElement('section');
      list.className='route-section route-review-preparation';
      list.innerHTML=`<h3>Подготовка</h3><div class="ui-list ui-soft-list">${tasks.map(d=>taskCard({
        ...plan.sources.items.find(i=>i.id===d.id),derived:d
      },plan)).join('')}</div>`;
      content.append(list);
    }
    if(phase==='saved'){
      const record=content.querySelector('.route-card-open');
      record?.focus({preventScroll:true});
    }
  }

  function showWorking(n,accept=false){
    workingTarget={n,accept};
    const next=state.slots[n-1], fits=answerFor(next)==='fits';
    const rows=fits?[
      {title:'Билет подходит',description:'Подготовка посещения закрыта.',tone:'success',symbol:'complete'},
      ...(unused()?[{title:'Билет вернётся в маршрут',description:'Задача по этому билету перестанет быть актуальной.',symbol:'ticket'}]:[])
    ]:[
      {title:buyTitle,description:caption(next)+' · Открытая задача в подготовке',tone:'warning',symbol:'clipboard-check'},
      ...(!unused()?[{title:'Прежний билет вне маршрута',description:'Появится задача «Разобраться с билетом». Запись о покупке сохранится.',symbol:'ticket'}]:[])
    ];
    const title=accept?'Утвердить вариант':'Сделать рабочим';
    dialog.show(title,form(ticketUseSummary(rows),title),{kicker:'Вариант '+n,symbol:'decision'});
    dialog.element.dataset.view='working';
  }

  function showTicket(type,id){
    const info=detail(model(),type,id,false);
    dialog.show(info.title,info.html,{symbol:type==='item'?'clipboard-check':'ticket',kicker:type==='service'?'Билеты и брони':'Подготовка'});
    dialog.element.dataset.view='details';
  }

  function showResolve(){
    const body=`<p class="route-review-note">${esc(ticketTitle)} · ${oldTicketTime}</p>
      <p class="route-caption">Запись о билете останется в реестре.</p>`;
    dialog.show(taskTitle,form(body,'Оставить без использования'),{symbol:'clipboard-check',kicker:'Подготовка'});
    dialog.element.dataset.view='resolve';
  }

  function showRegistry(){
    dialog.show('Билеты вне маршрута',registryContent(),{symbol:'ticket',kicker:'Билеты и брони'});
    dialog.element.dataset.view='registry';
  }

  function browse(_id, target){
    state.viewed=existing(target);phase='route';render();
    content.querySelector('[aria-selected=true]')?.focus({preventScroll:true});
  }

  host.addEventListener('input',event=>{
    if(phase!=='edit'||!content.contains(event.target))return;
    const field=event.target;
    if(field.type==='radio'){draft.answer=field.value;updateFit();return;}
    if(!['date','start'].includes(field.name))return;
    if(field.name==='start'&&/^\d{4}$/.test(field.value))field.value=field.value.replace(/^(..)/,'$1:');
    const proposed=readMove(field.form,draft.to);
    draft.valid=Boolean(proposed);
    field.form.querySelector('[data-review-end]').textContent=proposed?'Окончание в '+clock(proposed.start+proposed.duration):'';
    if(!proposed){updateFit();return;}
    if(keyOf(proposed)!==keyOf(draft.to)){
      draft.to=proposed;draft.answer='';reopened=false;
      fillFit();
    }
    updateFit();
  });

  bindLocalForm(host,form=>{
    if(dialog.element.contains(form)){
      const view=dialog.element.dataset.view;
      if(view==='working'){
        state.working=workingTarget.n;state.viewed=state.working;
        state.excluded=!ticketUsed();
        state.settled=state.excluded&&state.settled;
        state.final=workingTarget.accept;
        dialog.close();render();
        notice.show(state.final?'Вариант утверждён':'Вариант '+state.working+' стал рабочим',{tone:'success'});
      }
      if(view==='resolve'){
        state.settled=true;dialog.close();render();
        notice.show('Билет оставлен без использования',{tone:'success'});
      }
      return;
    }
    const next=readMove(form,draft.to)||draft.to;
    draft.to=next;
    const answer=form.querySelector('[type=radio]:checked')?.value;
    const result=answer||draft.answer||answerFor(next)||(answerFor(draft.from)!=='fits'?'other':null);
    if(!result)return;
    state.reviewed.set(keyOf(next),result);
    state.slots[draft.option-1]=next;
    state.excluded=!ticketUsed();
    state.settled=state.excluded&&state.settled;
    phase='saved';render();notice.show('Время посещения сохранено',{tone:'success'});
  });

  host.addEventListener('click',event=>{
    const button=event.target.closest('[data-route-action]');
    if(!button)return;
    const {routeAction:action,id=''}=button.dataset;
    if(action==='dismiss'){dialog.close();return;}
    if(action==='back'){
      if(dialog.element.open){dialog.close();return;}
      phase='route';render();return;
    }
    if(action==='recheck-ticket'){
      reopened=true;fillFit();
      const answer=content.querySelector('[type=radio]:checked')||content.querySelector('[type=radio]');
      answer?.focus();
      return;
    }
    if(action==='edit-sample'){beginEdit();return;}
    if(action==='show-registry'){showRegistry();return;}
    if(action==='view-option'){browse(prefix,id.split(':')[1]);return;}
    if(action==='working'||action==='accept'){showWorking(action==='accept'?state.working:existing(id.split(':')[1]),action==='accept');return;}
    if(action==='open'){
      const [type,target]=id.split(':');
      if(type==='item'&&target==='resolve-ticket'){showResolve();return;}
      showTicket(type,target);
    }
  });
  picker?.addEventListener('change',()=>reset(picker.value));
  setupInputs(host,browse);
  reset(detailOnly?'registry':'move');
}
