import {ref} from './route-ui-fixture.mjs';
export function routeUIScenario(f,lodging={}){
 const tz='Asia/Taipei',slot=(day,hour,end)=>({precision:'exact',starts_at:`2035-01-${day}T${hour}:00:00.000Z`,ends_at:`2035-01-${day}T${end}:00:00.000Z`,start_timezone:tz,end_timezone:tz});
 const route=(key,title,time)=>[{key,type:'create_item',data:{kind:'visit',title}},{key:key+'slot',type:'upsert_placement',id:ref(key,'placement'),expected_version:1,data:time},{key:key+'place',type:'link_place',placement_id:ref(key,'placement'),expected_version:0,data:{role:'visit',place_id:'taipei-101',selection:'chosen'}}];
 const ids=f.write([...route('lunch','Обед перед прогулкой',slot('04','05','06')),...route('walk','Прогулка по Синьи',slot('04','07','08')),...route('tower','Taipei 101',slot('04','09','10')),
  {key:'ticketNeed',type:'create_need',data:{kind:'admission',label:'Билеты на смотровую',required_units:2,unit_type:'person'}},
  {key:'ticketTarget',type:'set_need_target',expected_version:0,need_id:ref('ticketNeed','need'),placement_id:ref('tower','placement'),data:{}},
  {key:'ticketTask',type:'ensure_preparation',expected_version:1,need_id:ref('ticketNeed','need'),purchase:true,data:{title:'Купить билеты на Taipei 101'}},
  {key:'booking',type:'record_booking',data:{category:'activity',provider_name:'Taipei 101 · демонстрация',reference:'DEMO-101'}},
  {key:'ticket',type:'add_service',booking_id:ref('booking','booking'),data:{kind:'admission',title:'Смотровая Taipei 101',state:'confirmed',validity:'exact_start',starts_at:'2035-01-04T09:00:00.000Z',start_timezone:tz,capacity_units:2,unit_type:'person'}},
  {key:'ticketPlace',type:'set_service_place',expected_version:0,service_id:ref('ticket','service'),data:{role:'visit',place_id:'taipei-101'}},
  {key:'ticketBind',type:'set_need_service',expected_version:0,need_id:ref('ticketNeed','need'),service_id:ref('ticket','service'),data:{allocated_units:2}},
  {key:'hotel',type:'create_item',data:{kind:'stay',title:'Жильё в Тайбэе — уточнить отель',note:'Демонстрационная заметка. Сохранить при пересмотре маршрута.'}},
  {key:'hotelSlot',type:'upsert_placement',id:ref('hotel','placement'),expected_version:1,data:{precision:'day',date_start:'2035-01-04',date_end:'2035-01-07',start_timezone:tz,end_timezone:tz}},
  {key:'hotelPlace',type:'link_place',placement_id:ref('hotel','placement'),expected_version:0,data:{role:'lodging',place_id:lodging.hotel||'taipei-101',selection:'chosen'}},
  {key:'hotelNeed',type:'create_need',data:{kind:'accommodation',label:'Жильё на три ночи',required_units:1,unit_type:'room'}},
  {key:'hotelTarget',type:'set_need_target',expected_version:0,need_id:ref('hotelNeed','need'),placement_id:ref('hotel','placement'),data:{}},
  {key:'hotelTask',type:'ensure_preparation',need_id:ref('hotelNeed','need'),expected_version:1,data:{title:'Выбрать и забронировать жильё'}},
  {key:'hotelBooking',type:'record_booking',data:{category:'lodging',provider_name:'Демонстрационный отель',reference:'DEMO-HOTEL'}},
  {key:'hotelService',type:'add_service',booking_id:ref('hotelBooking','booking'),data:{kind:'stay',title:'Номер 4–7 января',state:'confirmed',validity:'date_range',date_start:'2035-01-04',date_end:'2035-01-07',start_timezone:tz,end_timezone:tz,capacity_units:1,unit_type:'room'}},
  {key:'hotelServicePlace',type:'set_service_place',expected_version:0,service_id:ref('hotelService','service'),data:{role:'lodging',place_id:lodging.hotel||'taipei-101'}},
  {key:'hotelBind',type:'set_need_service',expected_version:0,need_id:ref('hotelNeed','need'),service_id:ref('hotelService','service'),data:{allocated_units:1}},
  {key:'cancelDeadline',type:'set_deadline',expected_version:0,data:{service_id:ref('hotelService','service'),kind:'cancel_by',local_date:'2035-01-02',timezone:tz,origin:'provider',note:'Отмена до этой даты без штрафа'}},
  {key:'decision',type:'create_decision',data:{title:'Когда переезжаем в другой город?'}},
  {key:'normal',type:'add_option',decision_id:ref('decision','decision'),expected_version:1,data:{label:'Уехать 7 января',description:'Три ночи в Тайбэе, затем переезд.',sort_order:0}},
  {key:'early',type:'add_option',decision_id:ref('decision','decision'),expected_version:1,data:{label:'Уехать 6 января',description:'На одну ночь меньше в Тайбэе.',sort_order:1}}
 ]);
 f.write([{...f.change('items',ids.hotel.item,'reassign_route_owner',{decision_id:ids.decision.decision,mappings:[{placement_id:ids.hotel.placement,option_id:ids.normal.option}],reason:'Сравнить даты переезда'}),key:'owner'},f.change('decisions',ids.decision.decision,'choose_working',{option_id:ids.normal.option})]);
 const alternative=f.write([{key:'alternative',type:'add_variant_placement',item_id:ids.hotel.item,option_id:ids.early.option,expected_version:f.row('items',ids.hotel.item).version,source_placement_id:ids.hotel.placement},{key:'shorter',type:'upsert_placement',id:ref('alternative','placement'),expected_version:1,data:{date_end:'2035-01-06'}}]);
 Object.assign(ids,alternative);
 f.write([{...f.change('items',ids.ticketTask.item,'set_task_state',{state:'done'}),key:'done'}]);
 return ids;
}

export function manualRouteDemoScenario(f){
 const zone='Asia/Taipei';
 const instant=(day,time)=>new Date(`2035-01-${day}T${time}:00+08:00`).toISOString();
 const slot=(day,start,end)=>({precision:'exact',starts_at:instant(day,start),ends_at:instant(day,end),start_timezone:zone,end_timezone:zone});
 const timed=[
  ['museum','Музей изящных искусств','10','10:00','11:00'],
  ['gallery','Выставка иллюстраций','10','11:35','12:00'],
  ['workshop','Гончарная мастерская','10','11:30','11:50'],
  ['coffee','Кофе в музейном квартале','10','11:05','11:20'],
  ['readingPause','Перерыв в музейном квартале','10','11:20','11:25'],
  ['market','Рынок Дунмэнь','10','10:00','10:45'],
  ['lunchYongkang','Обед на Юнкан','10','12:20','13:10'],
  ['concert','Камерный концерт','10','13:10','14:00'],
  ['garden','Ботанический сад','10','13:30','14:50'],
  ['tea','Чайная церемония','10','15:20','16:05'],
  ['exhibit','Зал керамики','11','10:00','10:20'],
  ['cafe','Кафе у вокзала','11','10:30','11:15'],
  ['walkOver','Прогулка вдоль реки','11','14:20','15:05'],
  ['overflowFirst','Прогулка у реки','13','10:00','10:40'],
  ['overflowTenth','Утренний рынок','13','10:00','10:40']
 ];
 const options=[['morning',['museums','workshops','localMarket']],['afternoon',['music','outdoors']],
  ['overflow',Array.from({length:10},(_,index)=>'overflowOption'+(index+1))]];
 const membership={museum:'museums',gallery:'museums',coffee:'museums',workshop:'workshops',market:'localMarket',concert:'music',garden:'outdoors',overflowFirst:'overflowOption1',overflowTenth:'overflowOption10'};
 const ids=f.write([
  ...timed.flatMap(([key,title,day,start,end])=>[
   {key,type:'create_item',...(membership[key]?{scope_id:ref(membership[key],'scope')}:{}),data:{kind:'visit',title}},
   {key:key+'Slot',type:'upsert_placement',id:ref(key,'placement'),expected_version:1,data:slot(day,start,end)}
  ]),
  ...options.flatMap(([key,keys])=>[
   {key:key+'Choice',type:'create_decision',manual_route:true,data:{title:'Варианты маршрута'}},
   ...keys.map((option,index)=>({key:option,type:'add_option',decision_id:ref(key+'Choice','decision'),
    expected_version:1,data:{label:'Вариант '+(index+1),sort_order:index}}))
  ]),
  {key:'museumNeed',type:'create_need',data:{kind:'admission',label:'Вход в Музей изящных искусств'}},
  {key:'museumTarget',type:'set_need_target',expected_version:0,need_id:ref('museumNeed','need'),placement_id:ref('museum','placement'),data:{}},
  {key:'museumPurchase',type:'ensure_preparation',need_id:ref('museumNeed','need'),expected_version:1,purchase:true,data:{title:'Купить билет в Музей изящных искусств'}},
  {key:'museumBooking',type:'record_booking',data:{category:'activity',provider_name:'Музей изящных искусств',reference:'DEMO-MUSEUM'}},
  {key:'museumTicket',type:'add_service',booking_id:ref('museumBooking','booking'),data:{kind:'admission',title:'Вход в Музей изящных искусств',state:'confirmed',validity:'exact_start',starts_at:instant('10','10:00'),start_timezone:zone}},
  {key:'museumBind',type:'set_need_service',expected_version:0,need_id:ref('museumNeed','need'),service_id:ref('museumTicket','service'),data:{}}
 ]);
 f.write(options.map(([key,[option]])=>f.change('decisions',ids[key+'Choice'].decision,'choose_working',{
  key:key+'Working',option_id:ids[option].option,manual_route:true})));
 const copy=f.write([
  ...[['museum','workshops'],['coffee','workshops'],['coffee','localMarket']].map(([key,option])=>({
   key:key+option,type:'add_variant_placement',item_id:ids[key].item,option_id:ids[option].option,
   expected_version:f.row('items',ids[key].item).version,source_placement_id:ids[key].placement
  })),
  {key:'museumSecondSlot',type:'upsert_placement',id:ref('museumworkshops','placement'),expected_version:1,manual_route:true,data:slot('10','10:30','11:00')},
  f.change('items',ids.museumPurchase.item,'set_task_state',{key:'purchaseMuseum',state:'done'})
 ]);
 return {...ids,...copy};
}

// Additional dates keep the original acceptance examples and their neighbours intact.
export function extendedStayScenario(f,lodging={}){
 const zone='Asia/Taipei',day=n=>'2035-01-'+n;
 const stay=(key,title,first,last,scope)=>[
  {key,type:'create_item',...(scope?{scope_id:scope}:{}),data:{kind:'stay',title}},
  {key:key+'Dates',type:'upsert_placement',id:ref(key,'placement'),expected_version:1,data:{precision:'day',date_start:day(first),date_end:day(last),start_timezone:zone,end_timezone:zone}},
  {key:key+'Need',type:'create_need',data:{kind:'accommodation',label:title,required_units:1,unit_type:'room'}},
  {key:key+'Target',type:'set_need_target',expected_version:0,need_id:ref(key+'Need','need'),placement_id:ref(key,'placement'),data:{}},
  {key:key+'Place',type:'link_place',expected_version:0,placement_id:ref(key,'placement'),data:{role:'lodging',selection:'chosen',place_id:lodging[key]||'taipei-101'}}
 ];
 const visit=(key,title,at,h,scope)=>[
  {key,type:'create_item',...(scope?{scope_id:scope}:{}),data:{kind:'visit',title}},
  {key:key+'Time',type:'upsert_placement',id:ref(key,'placement'),expected_version:1,data:{precision:'exact',starts_at:day(at)+'T0'+h+':00:00.000Z',ends_at:day(at)+'T0'+(h+1)+':00:00.000Z',start_timezone:zone,end_timezone:zone}}
 ];
 const choice=key=>[{key,type:'create_decision',data:{title:key==='stayChoice'?'Где остановиться':'Маршрут последнего дня'}},
  ...['A','B','C'].map((v,i)=>({key:key+v,type:'add_option',decision_id:ref(key,'decision'),expected_version:1,data:{label:'Вариант '+(i+1),sort_order:i}}))];
 const ids=f.write([...choice('stayChoice'),...choice('lastChoice'),
  ...stay('parkHotel','Отель у парка',14,17,ref('stayChoiceA','scope')),
  ...stay('streetHotel','Апартаменты на Старой улице',14,16,ref('stayChoiceB','scope')),
  ...stay('riverHotel','Отель у реки',18,23),
  ...visit('sharedLunch','Обед у реки',17,4),
  ...visit('firstWalk','Прогулка по старому городу',21,2,ref('lastChoiceA','scope')),
  ...visit('lastMuseum','Музей городских историй',21,4,ref('lastChoiceB','scope')),
  {key:'riverBooking',type:'record_booking',data:{category:'lodging',provider_name:'Демонстрационный отель'}},
  {key:'riverService',type:'add_service',booking_id:ref('riverBooking','booking'),data:{kind:'stay',title:'Проживание у реки',state:'confirmed',validity:'date_range',date_start:day(18),date_end:day(23),start_timezone:zone,end_timezone:zone,capacity_units:1,unit_type:'room'}},
  {key:'riverLocation',type:'set_service_place',expected_version:0,service_id:ref('riverService','service'),data:{role:'lodging',place_id:lodging.riverHotel||'taipei-101'}},
  {key:'riverBind',type:'set_need_service',expected_version:0,need_id:ref('riverHotelNeed','need'),service_id:ref('riverService','service'),data:{allocated_units:1}}
 ]);
 f.write(['stayChoice','lastChoice'].map(key=>({...f.change('decisions',ids[key].decision,'choose_working',{option_id:ids[key+'A'].option}),key})));
 return ids;
}
