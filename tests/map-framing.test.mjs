import test from 'node:test';import assert from 'node:assert/strict';
import {createInitialMapFraming,overviewPadding} from '../public/map-framing.js';
test('overview keeps entire city circles clear of visible floating controls',()=>{
 const view={width:390,height:788,top:56,bottom:844,right:390};
 const zoom={width:44,left:334},tools={height:44,bottom:112},toggle={height:48,top:768};
 const padding=overviewPadding(view,zoom,tools,toggle,{bottom:0});
 const loading=overviewPadding(view,zoom,tools,toggle,{bottom:172});
 assert(view.top+loading.top-23>172);
 assert(view.right-padding.right+23<zoom.left);
 assert(view.top+padding.top-23>tools.bottom);
 assert(view.bottom-padding.bottom+23<toggle.top);
 const hidden=overviewPadding(view,zoom,tools,{height:0,top:0},{bottom:0});
 assert(hidden.bottom<padding.bottom);
 const tiny=overviewPadding({...view,width:110,height:160},zoom,tools,toggle,{bottom:172});
 assert(tiny.top+tiny.bottom<160&&tiny.left+tiny.right<110);
});
test('initial overview waits for both the engine and data, regardless of arrival order',()=>{
 const places=[{lon:120.2,lat:22.6},{lon:121.6,lat:25.1}];
 for(const mapFirst of [true,false]){
  const calls=[],view=createInitialMapFraming({fit:p=>calls.push(p)});
  view.update(mapFirst,mapFirst?[]:places);assert.equal(calls.length,0);
  view.update(true,places);assert.deepEqual(calls,[places]);
 }
});
test('initial framing does not reset the view on refresh, filter or theme renders, including after an empty catalog',()=>{
 const calls=[],view=createInitialMapFraming({fit:p=>calls.push(p)}),places=[{id:'all'}];
 view.update(true,[]);view.update(true,places);view.update(true,[{id:'filtered'}]);view.update(true,places);assert.deepEqual(calls,[places]);
});
test('an explicit focus, fit or location before readiness overrides automatic framing',()=>{
 const calls=[],view=createInitialMapFraming({fit:p=>calls.push(p)});
 view.update(false,[{id:'p'}]);view.cancel();view.update(true,[{id:'p'}]);assert.equal(calls.length,0);
});
