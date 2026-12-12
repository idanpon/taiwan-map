import {form, select} from '../../public/route-planning-forms.js';
import {detail} from '../../public/route-planning-details.js';
import {calendar} from '../../public/route-planning-view.js';
import {itemAppearance, routeIcon, routeIssueList} from '../../public/route-ui.js';
import {installPlanningDrag} from '../../public/planning-drag.js';
import {installDatePicker} from '../../public/date-picker.js';
import {transitionContext} from '../../public/planning-transitions.js';
import {fitRouteDrop, routeDropGhost, routeDropHandle, routeDropLimits, routeDropMarker} from '../../public/route-drop-target.js';
import {ticketFitReview} from '../../public/route-ticket-review.js';
import {escapeHtml as esc} from '../../public/client-runtime.js';
import {agenda, bindLocalForm, clock, day4, day5, dialogFor, moveFields, noticeFor, quietAction, rangeLabel, readMove,
  setupInputs, snapshot, stamp, timeLabel, toPlacement} from './fixture.js';

const events={
  tea:{title:'Чайная церемония',place:'Чайная у Юнкана',category:'activities'},
  museum:{title:'Музей изящных искусств',place:'Музейный квартал',category:'culture'},
  lunch:{title:'Обед на Юнкан',place:'Район Юнкан',category:'food'},
  park:{title:'Прогулка в парке Даань',place:'Парк Даань',category:'walks'},
  show:{title:'Выставка иллюстраций',place:'Выставочный зал',category:'culture'},
  train:{title:'Поезд до Тайчжуна',kind:'transport'},
  market:{title:'Книжный рынок',place:'Книжный квартал',category:'shopping'}
};
const scenarios={
  between:'Между событиями', short:'Короткое окно', inside:'В видимый вариант',
  outside:'Из выбора в ленту', combine:'Создать выбор', 'combine-long':'Создать выбор в коротком окне', blocked:'Рядом два выбора',
  ticket:'Короткое окно и билет', calendar:'Через календарь'
};
const scenarioGuide={
  between:'Потяните церемонию ниже её карточки и отпустите. Затем нажмите ручку «Перенести», сравните цели между карточками и нажмите на музей, чтобы открыть создание выбора. Закройте предпросмотр и нажмите «Отменить» или щёлкните в свободной области ленты.',
  short:'Нажмите ручку «Перенести» и выберите место между музеем и обедом. Попробуйте подставить 20 минут и изменить длительность в поле.',
  inside:'Откройте вкладку 2 и вставьте церемонию между событиями. Проверьте, в какой вариант она попала.',
  outside:'Сначала наведите музей на линию после прогулки в варианте 1. Затем вынесите его за нижний край жёлтой карточки. Сравните 13:30 внутри варианта и 15:00 в общей ленте.',
  combine:'Задержите церемонию над серединой карточки музея и отпустите. Проверьте состав нового выбора.',
  'combine-long':'Задержите церемонию над музеем. В форме сравните её окончание с началом обеда, затем подставьте длительность.',
  blocked:'Вставьте церемонию между первым выбором и обедом. Попробуйте подставить 20 минут. В конце варианта 1 сравните время на линии с началом обеда.',
  ticket:'Вставьте церемонию в короткое окно. Сверьте новое время и ответ о билете в одном окне.',
  calendar:'Нажмите ручку «Перенести», затем «К началу поездки» и щёлкните по пунктирной карточке. Для проверки жестом задержите событие над «К началу поездки». Сравните отпускание под рамкой и внутри неё.'
};
const layoutGuide={
  line:'Время стоит рядом с линией. Карточка под указателем показывает название.',
  card:'Место вставки показано карточкой с названием и временем. Сравните, сколько пространства она занимает.'
};
const finish = slot=>slot.start+slot.duration;
const maxDay = 24*60;
const day3='2035-01-03';
const day6='2035-01-06';
const calendarHoldMs=450;
const calendarRepeatMs=650;
const overlaps = (a,b) => a.start<b.end&&b.start<a.end;
const intersect = (a,b) => a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom;
const labelDay = new Intl.DateTimeFormat('ru',{day:'numeric',month:'short',timeZone:'UTC'});
const dateText = day=>labelDay.format(new Date(day+'T12:00:00Z'));

function keepTimeVisible(ghost,time){
  const preview=ghost.getBoundingClientRect();
  const label=time?.getBoundingClientRect();
  const covered=Boolean(label&&intersect(label,preview));
  ghost.classList.toggle('over-insertion-time',covered);
  if(!covered)return;
  const x=ghost.offsetWidth/preview.width,y=ghost.offsetHeight/preview.height;
  const left=Math.max(0,label.left-preview.left-2),top=Math.max(0,label.top-preview.top-2);
  const right=Math.min(preview.width,label.right-preview.left+2),bottom=Math.min(preview.height,label.bottom-preview.top+2);
  ghost.style.setProperty('--drop-cutout-position',`${left*x}px ${top*y}px`);
  ghost.style.setProperty('--drop-cutout-size',`${(right-left)*x}px ${(bottom-top)*y}px`);
}

installDatePicker(document,{today:()=>day5});
for(const id of ['route-choice-drag-calendar','route-choice-drag-target','route-choice-short-slot','route-choice-calendar-repeat',
  'route-choice-placement-mode','route-choice-duration-field','route-choice-empty-day-labels']){
  const root=document.getElementById(id);
  for(const host of root?.querySelectorAll('[data-drag-layout]')||[])mountDrag(host);
}

function example(name, prefix){
  const choice=(id)=>({id:prefix+'-'+id,options:[1,2].map(n=>prefix+'-'+id+'-'+n),working:prefix+'-'+id+'-1'});
  const first=choice('day'),second=choice('late');
  const [a,b]=first.options;
  const [c,d]=second.options;
  const tea=stamp('tea',day4,'11:40',45);
  if(name==='calendar')return {source:tea,choices:[],slots:[
    tea,stamp('show',day5,'10:00',45),stamp('museum',day6,'10:00',60),stamp('lunch',day6,'12:00',45)
  ]};
  const museum=stamp('museum',day5,'10:00',60);
  const lunch=stamp('lunch',day5,name==='short'||name==='ticket'?'11:20':'12:00',45);
  if(name==='between'){
    const laterTea=stamp('tea',day5,'13:10',45);
    return {source:laterTea,choices:[],slots:[museum,lunch,laterTea]};
  }
  if(name==='inside')return {source:tea,choices:[first],slots:[
    tea,{...museum,scope:a},{...lunch,scope:a},stamp('show',day5,'10:00',80,b),stamp('park',day5,'12:30',60,b)
  ]};
  if(name==='outside'){
    const source=stamp('museum',day5,'11:00',45,a);
    return {source,choices:[first],slots:[source,stamp('park',day5,'12:00',90,a),stamp('train',day5,'12:30',150,b)]};
  }
  if(name==='blocked')return {source:tea,choices:[first,second],slots:[
    tea,stamp('museum',day5,'10:00',60,a),stamp('show',day5,'10:30',60,b),
    stamp('lunch',day5,'11:50',20),stamp('market',day5,'12:10',55,c),stamp('park',day5,'12:20',45,d)
  ]};
  if(name==='combine-long')return {source:tea,choices:[],slots:[
    tea,stamp('museum',day5,'10:00',20),stamp('lunch',day5,'10:30',45)
  ]};
  return {source:tea,choices:[],slots:[tea,museum,lunch]};
}

function mountDrag(host){
  const {dragLayout:layout}=host.dataset;
  const prefix=(host.parentElement.id||'drag')+'-'+layout;
  const allowed=host.dataset.dragScenarios?.split(',')||Object.keys(scenarios);
  const firstScenario=allowed[0];
  const choices=Object.fromEntries(allowed.map(key=>[key,scenarios[key]]));
  const stage=document.createElement('div');
  stage.className='route-review-stage route-review-drag-stage';
  stage.innerHTML=`<div class="route-review-drag-controls">
    ${allowed.length>1?`<div class="route-review-picker">${select('scenario','Сценарий',choices,firstScenario)}</div>`:''}
    <div class="route-review-drag-guide"><p class="route-caption">${layoutGuide[layout]}</p>
      <p id="${prefix}-guide" data-drag-guide></p></div>
    </div>
    <div class="route-drop-mode ui-panel" hidden>
      <span><strong>Выберите место</strong><span class="route-caption" data-drop-source-title></span></span>
      ${quietAction('cancel-drop','Отменить','close')}
    </div>
    <div class="route-review-content route-review-drag-content">
      <div class="route-review-calendar-rail" hidden></div>
      <div class="route-review-drag-feed" aria-label="Лента маршрута"></div>
    </div>`;
  host.append(stage);
  const surface=stage.querySelector('.route-review-content');
  const pickBar=stage.querySelector('.route-drop-mode');
  const pickTitle=pickBar.querySelector('[data-drop-source-title]');
  const cancelPick=pickBar.querySelector('button');
  const rail=surface.querySelector('.route-review-calendar-rail');
  const feed=surface.querySelector('.route-review-drag-feed');
  const picker=stage.querySelector('[name=scenario]');
  const guide=stage.querySelector('[data-drag-guide]');
  picker?.setAttribute('aria-describedby',guide.id);
  const dialog=dialogFor(host,prefix+'-dialog');
  const notice=noticeFor(host);
  let state, plan, targets, active, picking, pending, mode, hold, armed, tracked, lastReady;
  let focusDay, calendarMonth;
  const scenario=()=>picker?.value||firstScenario;
  const hasCalendar=()=>scenario()==='calendar';
  const sourceId=()=>toPlacement(state.source).id;
  const sourceTitle=()=>events[state.source.item].title;
  const sourceAppearance=()=>itemAppearance(plan.sources,plan.sources.items.find(item=>item.id===state.source.item));
  const ticketRequired=()=>scenario()==='ticket';
  const checkTicket=()=>ticketRequired()&&!state.ticketMoved;
  const gestures=installPlanningDrag({surface, document, window, enabled:()=>!dialog.element.open&&!picking,
    makePreview:()=>{
      const template=document.createElement('template');
      template.innerHTML=routeDropGhost({title:sourceTitle(),appearance:sourceAppearance()});
      return template.content.firstElementChild;
    },
    onTarget:(id,ghost)=>{
      track(id);
      keepTimeVisible(ghost,targets.get(id)?.button?.querySelector('.route-drop-time'));
    },
    onDragEnd:()=>{
      lastReady=armed;
      setActive('');
      stopHold();
    },
    onDrop:(_source,id)=>chooseTarget(targets.get(id),{drag:true,ready:id===lastReady}),
    onError:error=>notice.show(error.message,{tone:'warning'})
  });

  function stopHold(){
    clearTimeout(hold);
    if(armed)targets.get(armed)?.element.removeAttribute('data-armed');
    armed='';
    tracked='';
  }

  function holdMonth(target,delay=calendarHoldMs){
    hold=setTimeout(()=>{
      gestures.refreshTarget();
      if(tracked!==target.id)return;
      moveMonth(target.delta);
      holdMonth(target,calendarRepeatMs);
    },delay);
  }

  function track(id){
    if(id===tracked)return;
    stopHold();
    if(!id){setActive('');return;}
    tracked=id;
    const target=targets.get(id);
    setActive(target?.kind==='gap'?id:'');
    if(target?.kind==='calendar'&&target.day!==focusDay)hold=setTimeout(()=>selectDay(target.day),calendarHoldMs);
    if(target?.kind==='calendar-jump')hold=setTimeout(()=>goToDay(target.day),calendarHoldMs);
    if(target?.kind==='calendar-month')holdMonth(target);
    if(target?.kind==='combine'){
      hold=setTimeout(()=>{
        armed=id;
        target.element.dataset.armed=target.blocked?'blocked':'true';
      },520);
    }
  }

  function reset(){
    gestures.cancel();notice.clear();
    state={...example(scenario(),prefix),viewed:{},ticketMoved:false};
    picking=false;
    focusDay=hasCalendar()?day4:day5;
    calendarMonth=focusDay.slice(0,7);
    stage.toggleAttribute('data-calendar-route',hasCalendar());
    rail.hidden=!hasCalendar();
    if(hasCalendar())feed.dataset.planningScroller='day';
    else delete feed.dataset.planningScroller;
    guide.textContent=scenarioGuide[scenario()];
    render();
  }

  function bounds(id, day,{excludeSource=false,excludeCopies=false}={}){
    const options=state.choices.find(choice=>choice.id===id).options;
    const peers=state.slots.filter(slot=>slot.day===day&&options.includes(slot.scope)&&
      (!excludeSource||slot!==state.source)&&(!excludeCopies||slot.item!==state.source.item));
    if(!peers.length)return null;
    return {start:Math.min(...peers.map(p=>p.start)),end:Math.max(...peers.map(finish))};
  }

  function outsideIntervals(day, owner=null, other=null){
    const intervals=state.slots.filter(slot=>slot.day===day&&slot.scope==='trip'&&slot!==state.source&&slot!==other)
      .map(slot=>({start:slot.start,end:finish(slot),title:events[slot.item].title}));
    for(const choice of state.choices){
      if(choice===owner)continue;
      const interval=bounds(choice.id,day,{excludeCopies:true});
      if(interval)intervals.push({...interval,title:'Варианты маршрута'});
    }
    return intervals;
  }

  function occupied(element,day){
    if(!element)return null;
    const title=cardTitle(element);
    if(element.dataset.decisionId){
      const window=bounds(element.dataset.decisionId,day,{excludeCopies:true});
      return window?{...window,title}:null;
    }
    const slot=state.slots.find(slot=>toPlacement(slot).id===element.dataset.placement);
    return slot?{start:slot.start,end:finish(slot),title}:null;
  }

  const cardTitle=element=>element?.querySelector('.route-card-name, .route-decision-heading h4')?.textContent;

  function registerGap(group, previous, next, day, scope, i){
    const before=occupied(next,day),after=occupied(previous,day);
    let boundary=before;
    const owner=state.choices.find(choice=>choice.options.includes(state.source.scope));
    const attach=scope==='trip'&&owner&&previous?.dataset.decisionId===owner.id?'after':
      scope==='trip'&&owner&&next?.dataset.decisionId===owner.id?'before':null;
    const window={preferred:state.source.start,after:after?.end??0,before:before?.start??maxDay,attach};
    const targetChoice=state.choices.find(choice=>choice.options.includes(scope));
    if(targetChoice){
      const envelope=bounds(targetChoice.id,day);
      if(envelope){
        const intervals=outsideIntervals(day,targetChoice);
        const limits=routeDropLimits(envelope,intervals);
        if(limits.before<window.before)boundary=intervals.find(interval=>interval.start===limits.before);
        window.after=Math.max(window.after,limits.after);
        window.before=Math.min(window.before,limits.before);
        if(limits.overlapping.length)window.before=window.after;
      }
    }
    const fit=fitRouteDrop({...window,duration:state.source.duration});
    if(fit.status==='fits'&&day===state.source.day&&scope===state.source.scope&&fit.start===state.source.start)return;
    const id=[day,scope,'gap',i].join('/');
    const el=document.createElement('div');
    const button=document.createElement('button');
    const title=cardTitle(previous), nextTitle=cardTitle(next);
    const format=s=>s?'«'+s+'»':'';
    const label=previous?.dataset.decisionId?'После выбора':next?.dataset.decisionId?'Перед выбором':
      title?'После '+format(title):nextTitle?'Перед '+format(nextTitle):'В начало дня';
    el.className='route-drop-gap';
    el.dataset.dropDay=id;
    el.toggleAttribute('data-drop-previous',Boolean(previous));
    el.toggleAttribute('data-drop-next',Boolean(next));
    button.type='button';
    button.className='ui-button ui-button--quiet ui-button--block route-button route-drop-place';
    button.dataset.routeAction='drop-slot';
    button.dataset.id=id;
    button.hidden=!picking;
    const value=fit.status==='fits'?rangeLabel(fit):fit.status==='short'?'Доступно '+fit.available+' мин':'Между пунктами нет свободного времени';
    button.setAttribute('aria-label',dateText(day)+' · '+label+' · '+value);
    button.innerHTML=routeDropMarker({layout:picking?'line':layout,title:sourceTitle(),label:picking?label:'',status:fit.status,value,
      appearance:sourceAppearance()});
    el.append(button);
    group.insertBefore(el,next||null);
    targets.set(id,{id,element:el,button,fit,window,day,scope,kind:'gap',previous,next,boundary});
  }

  function registerCombining(el, day){
    const other=state.slots.find(slot=>toPlacement(slot).id===el.dataset.placement);
    const intervals=outsideIntervals(day,null,other);
    const limits=routeDropLimits({start:other.start,end:finish(other)},intervals);
    const boundary=intervals.find(interval=>interval.start===limits.before);
    const window={preferred:other.start,after:other.start,before:limits.before,attach:'after'};
    const fit=fitRouteDrop({...window,duration:state.source.duration});
    const blockers=limits.overlapping.map(interval=>({title:interval.title,when:rangeLabel(interval)}));
    const blocked=blockers.length>0||fit.status==='blocked';
    const id='combine/'+el.dataset.placement;
    el.dataset.dropDay=id;
    el.classList.add('route-drop-combine-target');
    const cue=document.createElement('span');
    cue.className='route-drop-combine-cue';
    cue.innerHTML=routeIcon(blocked?'lock':'decision')+'<span>'+
      (blocked?'Здесь нельзя создать выбор':fit.status==='short'?'Создать выбор · до '+fit.available+' мин':'Создать выбор')+'</span>';
    el.append(cue);
    if(picking){
      const action=el.querySelector('.route-card-open');
      const label=blocked?'Проверить пересечение':'Создать выбор';
      action.dataset.routeAction='combine-slot';
      action.dataset.id=id;
      action.setAttribute('aria-label',label+' с событием «'+events[other.item].title+'»');
      const title=action.querySelector('.route-card-name');
      const titleRow=document.createElement('span');
      titleRow.className='route-drop-card-title';
      title.before(titleRow);
      titleRow.append(title);
      titleRow.insertAdjacentHTML('beforeend',`<span class="route-drop-card-action" ${blocked?'data-blocked':''}>${routeIcon(blocked?'lock':'decision')}${label}</span>`);
    }
    targets.set(id,{id,element:el,kind:'combine',day,scope:'trip',blockers,blocked,other,window,fit,boundary});
  }

  function registerEmptyDay(empty, day, scope){
    const window={preferred:state.source.start,after:0,before:maxDay};
    const fit=fitRouteDrop({...window,duration:state.source.duration});
    const id=[day,scope,'empty'].join('/');
    const button=document.createElement('button');
    const emptyMessage=empty.querySelector('p');
    const label='Перенести на этот день';
    const value=rangeLabel(fit);
    empty.dataset.dropDay=id;
    empty.classList.add('route-drop-empty');
    button.type='button';
    button.className='ui-button ui-button--quiet ui-button--block route-button route-drop-place';
    button.dataset.routeAction='drop-slot';
    button.dataset.id=id;
    button.setAttribute('aria-label',dateText(day)+' · '+label+' · '+value);
    button.innerHTML=`<span>${esc(label)}</span><span class="route-drop-time">${routeIcon('clock')}<strong>${esc(value)}</strong></span>`;
    empty.append(button);
    const target={id,element:empty,button,fit,window,day,scope,kind:'gap',emptyMessage};
    setTargetVisibility(target,picking);
    targets.set(id,target);
  }

  function markGroup(group){
    group.classList.add('route-drop-lane');
    const day=group.dataset.routeDate||group.dataset.routeBranchDate;
    const decision=group.closest('[data-decision-id]')?.dataset.decisionId;
    const scope=decision?(state.viewed[decision]||state.choices.find(choice=>choice.id===decision).working):'trip';
    const empty=group.querySelector(':scope > .route-empty');
    if(empty){
      registerEmptyDay(empty,day,scope);
      return;
    }
    const candidates=Array.from(group.children).filter(el=>el.matches('.route-card, .route-decision')&&el.dataset.placement!==sourceId());
    for(let i=0;i<=candidates.length;i++)registerGap(group,candidates[i-1],candidates[i],day,scope,i);
    if(scope==='trip'&&!ticketRequired())
      for(const card of candidates.filter(el=>el.matches('.route-card')))registerCombining(card,day);
  }

  function firstDayGap(day){
    return Array.from(targets.values()).find(target=>target.kind==='gap'&&target.scope==='trip'&&target.day===day);
  }

  function renderCalendar(){
    if(!hasCalendar()){rail.replaceChildren();return;}
    for(const id of targets.keys()){
      if(id.startsWith('calendar/'))targets.delete(id);
    }
    rail.innerHTML=calendar(plan,{focusDay,today:day4,calendarMonth,kind:'',state:'active',search:''});
    rail.firstElementChild.id=prefix+'-calendar';
    for(const element of rail.querySelectorAll('[data-route-action=day], [data-route-action=month]')){
      const value=element.dataset.id;
      const kind=element.matches('.route-month-day')?'calendar':
        element.dataset.routeAction==='month'?'calendar-month':'calendar-jump';
      const id='calendar/'+kind+'/'+value;
      element.dataset.dropDay=id;
      targets.set(id,{id,kind,element,day:value,delta:Number(value)});
    }
  }

  function moveMonth(delta){
    const date=new Date(calendarMonth+'-01T12:00:00Z');
    date.setUTCMonth(date.getUTCMonth()+delta);
    calendarMonth=date.toISOString().slice(0,7);
    renderCalendar();
  }

  function goToDay(day, revealMonth=true){
    if(revealMonth&&day.slice(0,7)!==calendarMonth){
      calendarMonth=day.slice(0,7);
      renderCalendar();
    }
    return selectDay(day);
  }

  function selectDay(day){
    const agendaElement=feed.querySelector('.route-agenda');
    const groups=Array.from(agendaElement.querySelectorAll('.route-list-day'));
    let dayGroup=groups.find(group=>group.dataset.routeDate===day);
    if(!dayGroup){
      dayGroup=agenda(plan,day,state.viewed).querySelector(`[data-route-date="${day}"]`);
      if(!dayGroup)return;
      agendaElement.insertBefore(dayGroup,groups.find(group=>group.dataset.routeDate>day)||null);
      markGroup(dayGroup);
    }
    focusDay=day;
    for(const group of groups){
      if(group!==dayGroup)delete group.dataset.selected;
    }
    dayGroup.dataset.selected='true';
    for(const cell of rail.querySelectorAll('.route-month-day')){
      cell.setAttribute('aria-pressed',String(cell.dataset.id===day));
    }
    feed.scrollTop+=dayGroup.getBoundingClientRect().top-feed.getBoundingClientRect().top;
    return dayGroup;
  }

  function model(){
    const result=snapshot({events,slots:state.slots,choices:state.choices,prepare:sources=>{
      // These sample stops have a confirmed zero-minute transfer when adjacent.
      for(const from of sources.placements){
        for(const to of sources.placements){
          if(from.ends_at!==to.starts_at)continue;
          sources.transition_overrides.push({id:from.id+'-'+to.id,from_placement_id:from.id,to_placement_id:to.id,
            mode:'disabled',route_checked:true,context_hash:transitionContext(sources,from,to)});
        }
      }
      if(!ticketRequired())return;
      const purchaseId='tea-purchase';
      const item=state.source;
      sources.items.push({id:purchaseId,kind:'task',title:'Купить билет · Чайная церемония',
        state:state.ticketMoved?'open':'done',activation_scope_id:item.scope,task_activation:'linked_needs'});
      sources.needs.push({id:'tea-need',scope_id:item.scope,kind:'admission',lifecycle:'active',
        label:'Чайная церемония',required_units:1,unit_type:'group',criteria_json:'{"schema_version":1}',purchase_task_id:purchaseId});
      sources.need_targets.push({id:'tea-target',need_id:'tea-need',placement_id:toPlacement(item).id});
      sources.need_tasks.push({id:'tea-task',need_id:'tea-need',task_id:purchaseId,relation:'produce'});
    }});
    if(hasCalendar())Object.assign(result.trip,{start_date:day3,end_date:day6});
    return result;
  }

  function render(){
    targets=new Map();
    active='';
    pickBar.hidden=!picking;
    surface.classList.toggle('route-drop-picking',picking);
    if(picking)pickTitle.textContent=sourceTitle();
    plan=model();
    feed.replaceChildren(agenda(plan,focusDay,state.viewed));
    renderCalendar();
    const card=feed.querySelector(`[data-placement="${sourceId()}"]`);
    if(card){
      card.dataset.dragItem=sourceId();
      card.querySelector('.route-card-open').dataset.item=sourceId();
      card.insertAdjacentHTML('afterbegin',routeDropHandle(sourceId(),sourceTitle()));
      card.querySelector('.route-drop-handle').setAttribute('aria-pressed',String(picking));
    }
    for(const group of feed.querySelectorAll('.route-list-day, .route-option-date'))markGroup(group);
    if(picking){
      for(const inactive of feed.querySelectorAll('[data-route-action=open],.route-option-action'))inactive.inert=true;
    }
    if(hasCalendar())selectDay(focusDay);
  }

  function setTargetVisibility(target, visible){
    target.button.hidden=!visible;
    if(!target.emptyMessage)return;
    if(visible)target.emptyMessage.setAttribute('aria-hidden','true');
    else target.emptyMessage.removeAttribute('aria-hidden');
  }

  function setActive(id){
    if(id===active)return;
    const old=targets.get(active);
    if(old){
      delete old.element.dataset.activeDrop;
      setTargetVisibility(old,picking);
    }
    const next=targets.get(id);
    active=next?id:'';
    if(next){
      setTargetVisibility(next,true);
      next.element.dataset.activeDrop='';
    }
  }

  function proposal(target, duration=state.source.duration){
    const start=duration===state.source.duration?target.fit.start:fitRouteDrop({...target.window,duration}).start;
    return {...state.source,day:target.day,start,duration,scope:target.scope};
  }

  function durationFields(target){
    if(target.fit.status!=='short')return '';
    const {available}=target.fit;
    const {boundary}=target;
    const fieldId=prefix+'-duration';
    const helpId=prefix+'-duration-limit';
    const reason=boundary?.title?`В ${clock(boundary.start)} начинается «${boundary.title}».`:
      'Перенос должен завершиться до конца дня.';
    return `<div class="route-short-window">
      <label for="${fieldId}">Длительность, мин</label>
      <input class="ui-field ui-field--soft" id="${fieldId}" name="duration" type="number"
        value="${state.source.duration}" min="1" max="${available}" aria-describedby="${helpId}" required>
      ${quietAction('fill-max','Подставить '+available+' мин')}
      <p id="${helpId}" class="route-caption">${esc(reason)}</p></div>`;
  }

  function chooseTarget(target,{drag=false,ready=false}={}){
    if(target?.kind==='calendar'||target?.kind==='calendar-jump'){
      const dayGroup=goToDay(target.day,target.kind==='calendar-jump');
      if(!dayGroup?.querySelector(':scope > .route-empty'))return;
      target=firstDayGap(target.day);
    }
    if(!target||target.kind==='calendar-month')return;
    if(target.kind==='combine'){
      if(drag&&!ready)return;
      return showCombine(target);
    }
    if(target.fit.status==='blocked'){
      notice.show('В этом месте нет свободного времени. Выберите другой промежуток.',{tone:'warning'});
      return;
    }
    if(target.fit.status==='short'||checkTicket())return showPlacement(target);
    commit(proposal(target));
  }

  function showPlacement(target){
    pending=target;mode='insert';
    const short=target.fit.status==='short';
    const ticket=checkTicket()?ticketFitReview({title:'Билет на чайную церемонию',ticketWhen:
      dateText(state.source.day)+' · '+clock(state.source.start),id:prefix,ticketId:'tea-ticket'}):'';
    const heading=short?'Сократить длительность':'Проверить перенос';
    const when=target.fit.status==='fits'?timeLabel(proposal(target)):dateText(target.day)+' · '+rangeLabel(target.fit);
    dialog.show(heading,form(`<p class="route-detail-time">${routeIcon('clock')}<span data-drop-time>${esc(when)}</span></p>`+
      durationFields(target)+ticket,'Перенести',{cancel:true}),{kicker:sourceTitle()});
    dialog.element.querySelector('form').elements.namedItem('duration')?.focus({preventScroll:true});
    refreshForm();
  }

  function showCombine(target){
    if(target.blocked){
      mode='blocked';
      if(!target.blockers.length){
        notice.show('У этого пункта нет свободного времени для нового варианта.',{tone:'warning'});
        return;
      }
      dialog.show('Здесь нельзя создать выбор',
        routeIssueList('Новый выбор пересекает занятое время',target.blockers,{blocking:true,
          description:'Выберите другой пункт или другое время.'}),{symbol:'lock',kicker:sourceTitle()});
      return;
    }
    pending=target;mode='combine';
    const picked=events[target.other.item].title;
    const list=routeIssueList('Два варианта маршрута',[
      {title:picked,when:rangeLabel({start:target.other.start,end:finish(target.other)}),note:'Вариант 1 · рабочий'},
      {title:sourceTitle(),when:rangeLabel(target.fit),note:'Вариант 2'}
    ]);
    dialog.show('Создать выбор',form(list+durationFields(target),'Создать выбор',{cancel:true}),
      {kicker:dateText(target.day),symbol:'decision'});
    dialog.element.querySelector('form').elements.namedItem('duration')?.focus({preventScroll:true});
    refreshForm();
  }

  function showTime(slot){
    mode='time';
    dialog.show('Изменить время',form(moveFields(slot), 'Сохранить время'),{kicker:sourceTitle()});
  }

  function refreshForm(){
    if(mode!=='insert'&&mode!=='combine')return;
    const form=dialog.element.querySelector('form');
    const field=form.elements.namedItem('duration');
    const within=!field||field.validity.valid;
    const length=field?field.valueAsNumber:state.source.duration;
    if(mode==='combine'){
      const label=form.querySelector('.route-issue-list li:last-child .route-issue-list-time');
      const shownLength=within?length:state.source.duration;
      label.textContent=rangeLabel({start:pending.fit.start,end:pending.fit.start+shownLength});
    }else{
      const label=form.querySelector('[data-drop-time]');
      label.textContent=within?timeLabel(proposal(pending,length)):dateText(pending.day)+' · '+rangeLabel(pending.fit);
    }
    const answer=form.querySelector('[type=radio]:checked');
    const hint=form.querySelector('[data-ticket-fit-hint]');
    if(hint)hint.textContent=answer?.value==='other'?'Появятся покупка на новое время и задача по прежнему билету.':'';
    form.querySelector('[type=submit]').disabled=!within||Boolean(hint&&!answer);
  }

  function commit(next,{other=null,ticket=false}={}){
    const before=state.source;
    const oldOwner=state.choices.find(choice=>choice.options.includes(before.scope));
    const changesOwner=other||Boolean(oldOwner&&!oldOwner.options.includes(next.scope));
    const peers=state.slots.filter(slot=>slot!==other&&slot!==before&&
      (slot.item!==before.item||!changesOwner&&slot.scope!==next.scope));
    if(other){
      const id=prefix+'-new-choice-'+state.choices.length;
      const scopes=[id+'-1',id+'-2'];
      state.choices.push({id,options:scopes,working:scopes[0]});
      peers.push({...other,scope:scopes[0]});
      next.scope=scopes[1];
      state.viewed[id]=scopes[1];
    }
    const owner=state.choices.find(choice=>choice.options.includes(next.scope));
    state.source=next;state.slots=[...peers,next];state.ticketMoved=ticket||state.ticketMoved;
    if(hasCalendar())focusDay=next.day;
    picking=false;
    dialog.close();
    render();
    surface.querySelector(`[data-placement="${sourceId()}"]>.route-card-open`)?.focus({preventScroll:true});
    const timeChanged=before.day!==next.day||before.start!==next.start||before.duration!==next.duration;
    const scopeChanged=before.scope!==next.scope;
    if(!timeChanged&&!scopeChanged)return;
    const oldDate=before.day===next.day?'':dateText(before.day)+', ';
    const newDate=before.day===next.day?'':dateText(next.day)+', ';
    const place=scopeChanged?(owner?'вариант '+(owner.options.indexOf(next.scope)+1):'общая лента'):'';
    const shownTime=slot=>before.duration===next.duration?clock(slot.start):rangeLabel({start:slot.start,end:finish(slot)});
    const change=timeChanged?oldDate+shownTime(before)+' → '+newDate+shownTime(next):'';
    notice.show([sourceTitle(),change,place].filter(Boolean).join(' · '),
      {action:{label:'Изменить время',run:()=>showTime(next)}});
  }

  function browse(id, option){
    state.viewed[id]=option;render();
    surface.querySelector(`[data-decision-id="${id}"] [aria-selected=true]`)?.focus({preventScroll:true});
  }

  function focusFirstTarget(){
    const target=hasCalendar()?firstDayGap(focusDay)?.button:surface.querySelector('.route-drop-place:not([hidden])');
    (target||cancelPick).focus();
  }

  function setPicking(next,{restoreFocus=true}={}){
    picking=next;
    render();
    if(picking)focusFirstTarget();
    else if(restoreFocus)surface.querySelector('.route-drop-handle')?.focus({preventScroll:true});
  }

  host.addEventListener('click',event=>{
    const button=event.target.closest('[data-route-action]');
    if(!button)return;
    const {routeAction:action,id}=button.dataset;
    if(action==='dismiss'||action==='back'){dialog.close();return;}
    if(action==='day'&&hasCalendar())goToDay(id,!button.matches('.route-month-day'));
    if(action==='month'&&hasCalendar()){
      moveMonth(Number(id));
      rail.querySelector(`[data-route-action=month][data-id="${id}"]`)?.focus({preventScroll:true});
    }
    if(action==='pick-drop')setPicking(!picking);
    if(action==='cancel-drop')setPicking(false);
    if(action==='drop-slot'||action==='combine-slot')chooseTarget(targets.get(id));
    if(action==='view-option')browse(...id.split(':'));
    if(action==='fill-max'){
      dialog.element.querySelector('[name=duration]').value=pending.fit.available;
      refreshForm();
    }
    if(action==='open'&&!picking){
      const info=detail(plan,...id.split(':'),false);
      mode='detail';dialog.show(info.title,info.html,{kicker:'План поездки',symbol:'visit'});
    }
  });
  document.addEventListener('click',event=>{
    const path=event.composedPath();
    if(!picking||dialog.element.open||path.includes(dialog.element))return;
    const inside=path.includes(host);
    const target=event.target.closest('[data-route-action], [name=scenario]');
    const remainsInMode=inside&&target&&(target.name==='scenario'||
      ['pick-drop','cancel-drop','drop-slot','combine-slot','view-option','day','month'].includes(target.dataset.routeAction));
    if(!remainsInMode)setPicking(false,{restoreFocus:inside});
  });
  document.addEventListener('keydown',event=>{
    if(event.defaultPrevented||dialog.element.open)return;
    if(event.target.closest?.('input, select, textarea, [contenteditable="true"]'))return;
    const held=gestures.claimed;
    if(!held&&(!picking||!host.contains(event.target)))return;
    const {key}=event;
    if(key==='Escape'&&!held){
      event.preventDefault();
      setPicking(false);
      return;
    }
    if(hasCalendar()&&(key==='ArrowLeft'||key==='ArrowRight')){
      event.preventDefault();
      stopHold();
      const date=new Date(focusDay+'T12:00:00Z');
      date.setUTCDate(date.getUTCDate()+(key==='ArrowLeft'?-1:1));
      goToDay(date.toISOString().slice(0,10));
      if(!held)focusFirstTarget();
      return;
    }
    if(!held&&(key==='ArrowUp'||key==='ArrowDown')){
      const group=hasCalendar()?feed.querySelector(`[data-route-date="${focusDay}"]`):feed;
      const buttons=Array.from(group?.querySelectorAll('.route-drop-place:not([hidden])')||[]);
      const next=buttons[buttons.indexOf(event.target)+(key==='ArrowUp'?-1:1)];
      if(next){
        event.preventDefault();
        next.focus();
      }
    }
  });
  dialog.element.addEventListener('input',refreshForm);
  bindLocalForm(dialog.element,form=>{
    if(mode==='insert'){
      const duration=form.elements.namedItem('duration')?.valueAsNumber??state.source.duration;
      const otherTime=form.querySelector('[type=radio]:checked')?.value==='other';
      commit(proposal(pending,duration),{ticket:otherTime});
    }
    if(mode==='combine'){
      const duration=form.elements.namedItem('duration')?.valueAsNumber??state.source.duration;
      commit(proposal(pending,duration),{other:pending.other});
    }
    if(mode==='time'){
      const origin=state.source;
      const next=readMove(form,origin);
      const error=form.querySelector('[data-route-form-error]');
      if(!next){error.textContent='Укажите дату и время.';return;}
      const interval={start:next.start,end:finish(next)};
      const owner=state.choices.find(choice=>choice.options.includes(next.scope));
      const peers=state.slots.filter(slot=>slot!==origin&&slot.day===next.day&&slot.scope===next.scope);
      const conflict=peers.find(slot=>overlaps(interval,{start:slot.start,end:finish(slot)}));
      if(owner){
        const rest=bounds(owner.id,next.day,{excludeSource:true});
        const window={start:Math.min(interval.start,rest?.start??interval.start),end:Math.max(interval.end,rest?.end??interval.end)};
        const boundary=outsideIntervals(next.day,owner).find(outside=>overlaps(outside,window));
        if(boundary){
          error.textContent='Выбор пересечётся с «'+boundary.title+'» ('+rangeLabel(boundary)+'). Выберите другое время.';
          return;
        }
      }
      if(conflict){error.textContent='В это время уже стоит «'+events[conflict.item].title+'».';return;}
      if(!owner&&state.choices.some(choice=>{
        const window=bounds(choice.id,next.day);
        return window&&overlaps(window,interval);
      })){
        error.textContent='Это время входит в карточку выбора. Выберите время в общей ленте.';return;
      }
      if(checkTicket()&&(next.day!==origin.day||next.start!==origin.start)){
        return showPlacement({fit:{status:'fits',start:next.start,end:finish(next)},day:next.day,scope:next.scope});
      }
      commit(next);
    }
  });
  picker?.addEventListener('change',reset);
  setupInputs(host,browse);
  reset();
}
