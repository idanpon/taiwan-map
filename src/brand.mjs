import {brandPath,brandStrokes} from '../public/brand-mark.js';
export {brandPath,brandStrokes};
const mark=path=>`<svg class="brand-mark" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><path d="${path}"/></svg>`;
const appMark=path=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#f4f5f7"/><path d="${path}" fill="none" stroke="#305d75" stroke-width="3.5" stroke-linecap="round"/></svg>\n`;
export const brandMark=mark(brandPath);
export const iconBackground=[244,245,247],iconForeground=[48,93,117];
export const favicon=appMark(brandPath);
export const testStandStrokes=brandStrokes.flatMap(([x,y,endX,endY])=>
 [[0,.15],[.38,.62],[.85,1]].map(([start,end])=>[
  x+(endX-x)*start,y+(endY-y)*start,x+(endX-x)*end,y+(endY-y)*end,
 ]));
const testStandPath=testStandStrokes.map(([x,y,endX,endY])=>`M${x} ${y}L${endX} ${endY}`).join('');
export const testStandBrandMark=mark(testStandPath);
export const testStandFavicon=appMark(testStandPath);
