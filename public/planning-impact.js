// Typed reverse links for history/navigation; no title matching and no inferred facts.
export function affectedReferences(before,after,changes){
  const result={items:new Set(),placements:new Set(),needs:new Set(),services:new Set(),bookings:new Set()};
  for(const c of changes){
    if(result[c.collection])result[c.collection].add(c.id);
    for(const row of [c.before,c.after].filter(Boolean))for(const [field,collection] of Object.entries({item_id:'items',task_id:'items',required_task_id:'items',placement_id:'placements',anchor_placement_id:'placements',from_placement_id:'placements',to_placement_id:'placements',need_id:'needs',service_id:'services',booking_id:'bookings'}))if(row[field])result[collection].add(row[field]);
  }
  for(const s of [before,after]){
    // Booking/service changes can affect capacity in every linked need, even if one allocation changed.
    for(const service of s.services)if(result.bookings.has(service.booking_id))result.services.add(service.id);
    for(const link of s.need_services)if(result.services.has(link.service_id))result.needs.add(link.need_id);
    for(const link of s.need_targets)if(result.needs.has(link.need_id))result.placements.add(link.placement_id);
    for(const link of s.need_tasks)if(result.needs.has(link.need_id))result.items.add(link.task_id);
    for(const link of s.service_tasks)if(result.services.has(link.service_id))result.items.add(link.task_id);
    for(const p of s.placements)if(result.placements.has(p.id))result.items.add(p.item_id);
  }
  return Object.fromEntries(Object.entries(result).map(([key,ids])=>[key,[...ids].sort()]));
}
