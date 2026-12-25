// fitBounds sees the entire canvas, including space underneath floating tools.
// Allow for the city marker radius (22.5px) and a small gap. On tiny viewports
// always leave some usable space for the projected bounds.
export function overviewPadding(view,zoom,tools,toggle,status){
 const clearance=30;
 const edge=(size,min,inset)=>Math.min(Math.floor(size*0.4),Math.max(min,Math.ceil(inset+clearance)));
 return {
  left:edge(view.width,60,0),
  right:edge(view.width,60,zoom.width?view.right-zoom.left:0),
  top:edge(view.height,70,Math.max(tools.bottom,status.bottom)-view.top),
  bottom:edge(view.height,70,toggle.height?view.bottom-toggle.top:0)
 };
}

// Apply the ordinary "All on map" fit once, independently of style loading.
export function createInitialMapFraming({fit}){
 let pending=true;
 return {
  update(ready,places){if(!pending||!ready||!places.length)return;pending=false;fit(places)},
  cancel(){pending=false}
 };
}
