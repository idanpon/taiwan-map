// A review belongs to the purchased service, event, exact interval and provider terms.
const live = row => row.archived_at == null;
const instant = value => value ? Date.parse(value) : null;

export function ticketReviewContext(s,p,service){
 const roles=service.kind==='transport'?['departure','arrival']:service.kind==='stay'?['lodging']:['visit'];
 const places=(collection,key,id)=>roles.map(role=>s[collection].filter(l=>live(l)&&l[key]===id&&l.role===role&&
  (collection!=='placement_places'||l.selection==='chosen')).map(l=>JSON.stringify(l.place_id??l.label_snapshot)).sort());
 const {min_duration_minutes,max_duration_minutes}=JSON.parse(service.terms_json);
 const slot=p.starts_at&&p.ends_at?[instant(p.starts_at),instant(p.ends_at)]:
  [p.precision,instant(p.starts_at),instant(p.ends_at),p.date_start,p.date_end,p.start_timezone,p.end_timezone,p.part_of_day,p.intended_duration_minutes];
 return {
  route_context:JSON.stringify([slot,places('placement_places','placement_id',p.id)]),
  service_context:JSON.stringify([service.validity,instant(service.starts_at),instant(service.ends_at),service.date_start,service.date_end,
   service.start_timezone,service.end_timezone,min_duration_minutes,max_duration_minutes,places('service_places','service_id',service.id)])
 };
}

export function rememberedTicketFit(s,p,service){
 const {route_context,service_context}=ticketReviewContext(s,p,service);
 return (s.ticket_reviews||[]).find(r=>live(r)&&r.service_id===service.id&&r.item_id===p.item_id&&r.route_context===route_context&&r.service_context===service_context)?.fits??null;
}

export function recordTicketFit({sources:s,audit,mark,trip},p,service,fits){
 const context=ticketReviewContext(s,p,service);
 let row=s.ticket_reviews.find(r=>r.service_id===service.id&&r.item_id===p.item_id&&r.route_context===context.route_context&&r.service_context===context.service_context);
 if(!row){
  row={id:'ticket-review-'+s.ticket_reviews.length,trip_id:trip.id,service_id:service.id,item_id:p.item_id,...context,...audit};
  s.ticket_reviews.push(row);
 }else if(live(row)&&row.fits===Number(fits))return;
 Object.assign(row,{fits:Number(fits),archived_at:null,archived_by:null});
 mark('ticket_reviews',row);
}
