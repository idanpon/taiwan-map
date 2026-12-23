import {labelFor,isStayBookingMismatch,issueText} from './planning-presentation.js';
import {nightRanges,nightLabel,plannedNights,bookedNights} from './planning-stay-nights.js';

const rangesText=days=>nightRanges(days).map(nightLabel).join(', ');
function acknowledgement(issue,s){
 if(isStayBookingMismatch(issue)){
  const {placement_id,source_id}=issue.values.constraint;
  const placement=s.placements.find(p=>p.id===placement_id),service=s.services.find(v=>v.id===source_id);
  if(placement&&service){
   const nights=plannedNights(placement),plan=rangesText(nights),booked=rangesText(bookedNights(service));
   const name=labelFor(s,'placement',placement_id);
   const detail=plan&&booked?'По плану '+plan+', по брони '+booked:issueText(issue);
   return {key:issue.key,booking:service.booking_id,service:service.id,first:nights[0]||'',label:name+' · '+detail};
  }
 }
 return {key:issue.key,issue,label:'Я учитываю: '+issueText(issue)};
}

export function acknowledgementGroups(preview,s){
 const rows=preview.allowed_acknowledgements.map(key=>acknowledgement(preview.issues.find(i=>i.key===key)||{key,code:key},s));
 const stays=rows.filter(row=>row.booking);
 const pair=stays.length===2&&stays[0].booking!==stays[1].booking;
 // A change of variant can also release nights on the very same room.
 // Match the service, since one booking can contain several rooms.
 const separate=rows.filter(({issue})=>{
  if(issue?.code!=='ROUTE_BOOKING_IMPACT'||!issue.values?.lost_nights?.length)return true;
  const matches=stays.filter(stay=>stay.service===issue.values.service_id&&stay.booking===issue.values.booking_id);
  if(matches.length!==1)return true;
  (matches[0].losses??=[]).push(issue);
  return false;
 });
 return separate.flatMap(row=>{
  if(pair&&row===stays[1])return [];
  if(!row.losses&&!(pair&&row.booking))return [{keys:[row.key],details:[],label:row.label}];
  const group=pair?stays:[row];
  const details=group.toSorted((a,b)=>a.first.localeCompare(b.first)).flatMap(stay=>[stay.label,...(stay.losses||[]).map(issueText)]);
  const keys=group.flatMap(stay=>[stay.key,...(stay.losses||[]).map(issue=>issue.key)]);
  return [{keys,details,label:pair?'Учитываю изменения по обеим броням':'Учитываю изменения по брони'}];
 });
}
