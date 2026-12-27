import test from 'node:test';
import assert from 'node:assert/strict';
import {compactWhen} from '../public/route-time.js';
import {changeSummary} from '../public/route-change-summary.js';
import {routeFixture} from './route-ui-fixture.mjs';
import {routeUIScenario} from './route-ui-scenario.mjs';
import {routeHtml} from '../public/route-planning-view.js';
test('compact route time retains local dates, different zones and approximate precision',()=>{
 const start={precision:'exact',starts_at:'2035-01-04T09:00:00.000Z',ends_at:'2035-01-04T10:00:00.000Z',start_timezone:'Asia/Taipei',end_timezone:'Asia/Taipei'};
 assert.match(compactWhen(start,{year:true}),/2035/);assert.match(compactWhen(start),/17:00–18:00/);assert.match(compactWhen(start),/UTC\+8/);
 const flight={...start,starts_at:'2035-01-04T15:00:00.000Z',ends_at:'2035-01-04T23:00:00.000Z',end_timezone:'Europe/Moscow'};
 const text=compactWhen(flight);assert.match(text,/4 янв.*23:00/);assert.match(text,/5 янв.*02:00/);assert.match(text,/UTC\+3/);
 assert.match(compactWhen({...start,precision:'approximate'}),/^Около /);
 assert.match(compactWhen({precision:'part_of_day',date_start:'2035-01-04',part_of_day:'evening'}),/Вечер/);
 assert.equal(compactWhen({precision:'unscheduled'}),'Без даты');
});
test('time preview names each changed item and preserves both old and new times',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f),before=f.row('placements',ids.walk.placement),after={...before,starts_at:'2035-01-04T07:30:00.000Z',ends_at:'2035-01-04T08:30:00.000Z'};
 const {html}=changeSummary({changes:[{collection:'placements',id:before.id,before,after}]},f.model().sources);
 assert.match(html,/Прогулка по Синьи/);assert.match(html,/15:00/);assert.match(html,/15:30/);assert.match(html,/Сейчас/);assert.match(html,/После переноса/);
});
test('the mobile date caption and heading follow the feed without changing the desktop calendar selection',async t=>{
 const f=await routeFixture(t),ids=routeUIScenario(f);
 const html=routeHtml(f.model(),{focusDay:'2035-01-04',visibleDay:'2035-01-05',today:'2035-01-04'});
 assert.match(html,/aria-label="Календарь, день в ленте 5 янв\."/);
 assert.match(html,/data-route-date="2035-01-05" data-selected="true"/);
 assert.doesNotMatch(html,/data-route-date="2035-01-04" data-selected="true"/);
 assert.match(html,/data-id="2035-01-04"[^>]*aria-pressed="true"/);
 assert.match(html,/data-id="2035-01-05"[^>]*aria-pressed="false"/);
 f.write([f.change('placements',ids.alternative.placement,'upsert_placement',{data:{date_start:'2035-01-05'}})]);
 const alternative=routeHtml(f.model(),{focusDay:'2035-01-04',visibleDay:'2035-01-05',choices:{[ids.decision.decision]:ids.early.option}});
 assert.match(alternative,/data-route-branch-date="2035-01-05" data-selected="true"/);
});
test('satisfied need and cancelled coverage use different readiness signals, consistent with the route',async t=>{
 const {detail}=await import('../public/route-planning-details.js');
 const f=await routeFixture(t),ids=routeUIScenario(f);
 assert.match(detail(f.model(),'need',ids.ticketNeed.need,true).html,/data-tone="success"[\s\S]*?Обеспечено/);
 f.write([f.change('services',ids.ticket.service,'set_service_state',{state:'cancelled',reason:'Демонстрационная отмена'})]);
 const model=f.model();assert.notEqual(model.derived.needs.find(n=>n.id===ids.ticketNeed.need).status,'satisfied');
 assert.match(detail(model,'need',ids.ticketNeed.need,true).html,/data-tone="warning"/);
 assert.match(detail(model,'placement',ids.tower.placement,true).html,/Нужны билеты/);
});
