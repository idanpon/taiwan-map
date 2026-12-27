import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewPlaceState} from '../public/place-state-review.js';
import {mergeTags} from '../public/place-tags.js';

const statuses=[{id:'maybe',label:'Под вопросом'}];
const start={note:'У входа',status_id:'want',tags:mergeTags(undefined,{
 limitedDates:{enabled:true,endDate:'2035-01-08',scheduleText:'После 11'},
 reservation:{enabled:true,url:'https://example.org/a'}
})};

test('a fresh note stays in the form when only status changed, identical edits converge',()=>{
 const current={...start,status_id:'maybe',note:'У кассы'};
 const draft={statusId:'maybe',note:'У входа',patch:{}};
 assert.deepEqual(reviewPlaceState(start,current,draft,statuses),{note:current.note,statusId:'maybe',conflicts:[]});
 assert.deepEqual(reviewPlaceState(start,current,{...draft,statusId:'want',note:current.note},statuses),{note:current.note,statusId:'maybe',conflicts:[]});
});

test('a place conflict shows the stored values of exactly the edited fields, including deletions',()=>{
 const current={note:'',status_id:'maybe',tags:mergeTags(start.tags,{
  limitedDates:{endDate:'2035-01-09',scheduleText:''},reservation:{url:'https://example.org/b'}
 })};
 const draft={note:'В кафе',statusId:null,patch:{limitedDates:{endDate:'2035-01-11',scheduleText:'К 17'},reservation:{url:''}}};
 assert.deepEqual(reviewPlaceState(start,current,draft,statuses),{note:'В кафе',statusId:null,conflicts:[
  ['Статус','Под вопросом'],['Заметка','Пусто'],['Дата окончания','09.01.2035'],['Расписание','Пусто'],['Ссылка на бронирование','https://example.org/b']
 ]});
});
