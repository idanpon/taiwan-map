import {planningCommandFields} from '../public/planning-domain.js';

// Examples are synthetic. Exercise them through the same proposal path as the client.
const visit={command:'visit',entity:'placement'},need={command:'need',entity:'need'};
const admission=[
  {key:'visit',type:'create_item',data:{kind:'visit',title:'Смотровая площадка'}},
  {key:'time',type:'upsert_placement',id:visit,expected_version:1,manual_route:true,
   data:{precision:'exact',starts_at:'2035-01-05T08:00:00.000Z',ends_at:'2035-01-05T09:00:00.000Z',start_timezone:'Asia/Taipei',end_timezone:'Asia/Taipei'}},
  {key:'place',type:'link_place',placement_id:visit,expected_version:0,data:{place_id:'PLACE_ID',role:'visit',selection:'chosen'}},
  {key:'need',type:'create_need',data:{kind:'admission',label:'Вход на двоих',required_units:2,unit_type:'person'}},
  {key:'target',type:'set_need_target',expected_version:0,need_id:need,placement_id:visit,data:{}},
];
export const assistantPlanningContract={
  schema_version:3,commands:planningCommandFields,
  guidance:[
    'Сначала trip_read. Замени PLACE_ID, даты, количество и названия фактическими данными. Проверь существующие записи и версии. Примеры независимы.',
    'item — запись, placement — её даты и вариант. need — требование к пункту. booking — заказ, service — подтверждённые условия, document — вложение.',
    'Для новой связи expected_version равна 0, для созданного в пакете пункта 1. Для правок существующих записей бери version из planning_v3.sources.',
    'Сначала planning_evaluate с version 3 и commands или choices. Для записи отправь проверенные команды в proposal_save как planning_commands, затем proposal_preview.',
    'Покажи последствия и дождись подтверждения конкретного предпросмотра. Передай все отмеченные ключи из acknowledgements, в том числе все keys отмеченной группы. После сбоя прочитай proposal_read.',
  ],
  examples:{
    visit_with_purchase:[...admission,
      {key:'purchase',type:'ensure_preparation',need_id:need,expected_version:1,purchase:true,data:{title:'Купить билеты на смотровую'}},
      {key:'guide',type:'create_document',data:{kind:'link',title:'Инструкция по покупке',external_url:'https://example.org/guide'}},
      {key:'attach',type:'attach_task_document',document_id:{command:'guide',entity:'document'},task_id:{command:'purchase',entity:'item'},expected_version:0},
    ],
    visit_already_booked:[...admission,
      {key:'booking',type:'record_booking',data:{category:'activity',provider_name:'Смотровая площадка'}},
      {key:'ticket',type:'add_service',booking_id:{command:'booking',entity:'booking'},
       data:{kind:'admission',title:'Вход на двоих',validity:'exact_start',starts_at:'2035-01-05T08:00:00.000Z',start_timezone:'Asia/Taipei',state:'confirmed',capacity_units:2,unit_type:'person'}},
      {key:'where',type:'set_service_place',expected_version:0,service_id:{command:'ticket',entity:'service'},data:{role:'visit',place_id:'PLACE_ID'}},
      {key:'bind',type:'set_need_service',expected_version:0,service_id:{command:'ticket',entity:'service'},need_id:need,data:{allocated_units:2}},
    ],
  },
};
