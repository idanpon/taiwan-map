// A fresh synthetic database per demo. LAN mode binds only the selected private interface.
import http from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {tmpdir,networkInterfaces} from 'node:os';
import {randomBytes} from 'node:crypto';
import {join,resolve,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {routeFixture,ref,NOW} from '../tests/route-ui-fixture.mjs';
import {manualRouteDemoScenario,routeUIScenario,extendedStayScenario} from '../tests/route-ui-scenario.mjs';
import {run,one} from '../src/sqlite.mjs';
import {TRIP,passwordHash} from '../src/auth.mjs';
import {createDocumentStorage,documentHash} from '../server/document-storage.mjs';
import {startDocumentUpload,receiveDocumentUpload,finalizeDocumentUpload} from '../src/documents.mjs';
import {openDatabase,migrate} from '../server/database.mjs';
import {readModel3} from '../src/planning-command-service.mjs';
import {pdfAssetResponse} from '../src/pdf-preview-assets.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));process.chdir(root);
const lan=process.argv.includes('--lan');
const host=lan?(networkInterfaces()[process.env.PREVIEW_INTERFACE||'en0']||[]).find(a=>a.family==='IPv4'&&!a.internal&&/^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(a.address))?.address:'127.0.0.1';
if(!host)throw Error('Для демосборки нужен локальный IPv4-адрес Wi-Fi');
const stateDir=lan?'.local/route-acceptance':'.local/ui-parity';
mkdirSync(stateDir,{recursive:true,mode:0o700});
async function seedDemo(){
 const dir=mkdtempSync(lan?join(resolve(stateDir),'trip-'):join(tmpdir(),'taiwan-ui-parity-')),filename=join(dir,'demo.sqlite');
 const f=await routeFixture({after(){}},{filename}),route=routeUIScenario(f),scope=f.model().sources.scopes.find(s=>!s.parent_scope_id).id;
 run(f.db,"UPDATE trips SET departure_date='2035-01-03',start_date='2035-01-04',end_date='2035-01-23',timezone='Asia/Taipei' WHERE id=?",TRIP);
 const extra=f.write([
  {key:'check',type:'create_item',data:{kind:'task',title:'Уточнить условия входа и возможность перенести время посещения',priority:'high'}},
  {key:'checkout',type:'create_item',data:{kind:'task',title:'Подтвердить время выезда из отеля'}},
  {key:'buy',type:'create_item',data:{kind:'task',title:'Согласовать условия покупки для группы',note:'Самостоятельный результат: согласованные условия возврата перед оплатой.'}},
  {key:'docs',type:'create_item',data:{kind:'task',title:'Проверить документы и сохранить билеты для посещения'}},
  {key:'own',type:'set_prerequisite',expected_version:0,required_task_id:ref('checkout','item'),task_id:ref('check','item'),data:{}},
  {key:'checkbuy',type:'set_prerequisite',expected_version:0,required_task_id:ref('check','item'),task_id:ref('buy','item'),data:{}},
  {key:'hotelbuy',type:'set_prerequisite',expected_version:0,required_task_id:ref('checkout','item'),task_id:ref('buy','item'),data:{}},
  {key:'transport',type:'create_item',data:{kind:'transport',title:'Поезд Тайбэй → Тайчжун'}},
  {key:'transportTime',type:'upsert_placement',id:ref('transport','placement'),expected_version:1,data:{precision:'exact',starts_at:'2035-01-07T02:00:00.000Z',ends_at:'2035-01-07T03:00:00.000Z',start_timezone:'Asia/Taipei',end_timezone:'Asia/Taipei'}},
  {key:'railNeed',type:'create_need',data:{kind:'transport',label:'Билеты на поезд',criteria:{schema_version:1,ticket_count:2}}},
  {key:'railPurchase',type:'ensure_preparation',need_id:ref('railNeed','need'),expected_version:1,purchase:true,data:{title:'Купить билеты на поезд'}},
  {key:'railTarget',type:'set_need_target',expected_version:0,need_id:ref('railNeed','need'),placement_id:ref('transport','placement'),data:{}},
  {key:'stay',type:'create_item',data:{kind:'stay',title:'Жильё в Тайчжуне — ещё не выбрано',note:'Плейсхолдер проживания: адрес и бронь появятся после выбора.'}},
  {key:'southNeed',type:'create_need',data:{kind:'accommodation',label:'Проживание в Тайчжуне',required_units:1,unit_type:'room'}},
  {key:'southTarget',type:'set_need_target',expected_version:0,need_id:ref('southNeed','need'),placement_id:ref('stay','placement'),data:{}},
  {key:'stayTime',type:'upsert_placement',id:ref('stay','placement'),expected_version:1,data:{precision:'day',date_start:'2035-01-07',date_end:'2035-01-09',start_timezone:'Asia/Taipei',end_timezone:'Asia/Taipei'}}
 ]);
 run(f.db,"UPDATE planning_items SET transport_json=? WHERE id=?",JSON.stringify({mode:'train',arrival_timezone:'Asia/Taipei'}),extra.transport.item);
 f.write([f.change('items',extra.transport.item,'reassign_route_owner',{decision_id:route.decision.decision,
  mappings:[{placement_id:extra.transport.placement,option_id:route.normal.option}],reason:'Показать поезд на дате выбранного варианта'})]);
 f.write([
  {key:'earlyTrain',type:'add_variant_placement',item_id:extra.transport.item,option_id:route.early.option,
   expected_version:f.row('items',extra.transport.item).version,source_placement_id:extra.transport.placement},
  {key:'earlyTrainTime',type:'upsert_placement',id:ref('earlyTrain','placement'),expected_version:1,
   data:{starts_at:'2035-01-06T02:00:00.000Z',ends_at:'2035-01-06T03:00:00.000Z'}},
  {key:'earlyWalk',type:'create_item',scope_id:route.early.scope,data:{kind:'visit',title:'Прогулка по Тайчжуну после поезда'}},
  {key:'earlyWalkTime',type:'upsert_placement',id:ref('earlyWalk','placement'),expected_version:1,
   data:{precision:'exact',starts_at:'2035-01-06T06:00:00.000Z',ends_at:'2035-01-06T07:00:00.000Z',start_timezone:'Asia/Taipei',end_timezone:'Asia/Taipei'}},
 ]);
 const late=f.write([{
  ...f.change('decisions',route.decision.decision,'add_option',{decision_id:route.decision.decision,data:{
   label:'Уехать 8 января',description:'Четыре ночи в Тайбэе, затем переезд.',sort_order:2
  }}),key:'late'
 }]);
 const lateStays=f.write([
  {key:'lateTrain',type:'add_variant_placement',item_id:extra.transport.item,option_id:late.late.option,
   expected_version:f.row('items',extra.transport.item).version,source_placement_id:extra.transport.placement},
  {key:'lateTrainTime',type:'upsert_placement',id:ref('lateTrain','placement'),expected_version:1,
   data:{starts_at:'2035-01-08T02:00:00.000Z',ends_at:'2035-01-08T03:00:00.000Z'}},
  {key:'lateHotel',type:'add_variant_placement',item_id:route.hotel.item,option_id:late.late.option,
   expected_version:f.row('items',route.hotel.item).version,source_placement_id:route.hotel.placement}
 ]);
 // Imported draft with an existing conflict for the activation regression in acceptance.
 run(f.db,'UPDATE planning_placements SET date_end=? WHERE id=?','2035-01-08',lateStays.lateHotel.placement);
 for(const [from,to] of [[extra.buy.item,extra.docs.item],[extra.docs.item,route.tower.item],[extra.buy.item,route.tower.item]])run(f.db,"INSERT INTO planning_preparation_links(id,trip_id,previous_item_id,next_item_id,relation,origin,created_at,updated_at) VALUES(?,?,?,?,'order','manual',1,1)",crypto.randomUUID(),TRIP,from,to);
 // Named fixture data, not a reading of the real trip.
 run(f.db,"INSERT INTO planning_items(id,trip_id,kind,title,event_timezone,activation_scope_id,decision_mode,created_at,updated_at,created_by,updated_by) VALUES('demo-choice',?,'decision','Выбрать место для свободного вечера','Asia/Taipei',?,'legacy_place',1,1,'editor','editor')",TRIP,scope);
 for(const [id,label] of [['demo-option-a','Смотровая'],['demo-option-b','Прогулка']])run(f.db,'INSERT INTO planning_options(id,item_id,label,sort_order) VALUES(?,?,?,0)',id,'demo-choice',label);
 run(f.db,"INSERT INTO planning_item_places(id,item_id,option_id,place_id,place_name,affects_visit,unselected_action) VALUES('demo-choice-place','demo-choice','demo-option-a','taipei-101','Taipei 101',1,'keep')");
 if(lan)run(f.db,'DELETE FROM sessions');
 const accounts=[];
 for(const id of ['editor','viewer']){
  const password=lan?randomBytes(15).toString('base64url'):'route-demo-local';
  run(f.db,'UPDATE users SET username=?,password_hash=? WHERE id=?',id,await passwordHash(password),id);
  accounts.push(id+'  '+password);
 }

 const coords=one(f.db,"SELECT lat,lon FROM places WHERE id='taipei-101'");
 const restaurant=one(f.db,"SELECT id FROM places WHERE category_id='food' AND hidden=0 LIMIT 1");
 if(restaurant){run(f.db,'UPDATE planning_placement_places SET place_id=? WHERE placement_id=?',restaurant.id,route.lunch.placement);run(f.db,'UPDATE places SET lat=?,lon=? WHERE id=?',coords.lat,coords.lon,restaurant.id);}
 f.db.documentStore=createDocumentStorage(join(dir,'documents'));
 const stream='BT /F1 26 Tf 56 342 Td (Taipei 101) Tj /F1 14 Tf 0 -32 Td (Demo ticket - for preview only) Tj 0 -28 Td (8 January 2035  |  17:00) Tj ET\n';
 const objects=[
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 432 432] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  '<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream'
 ];
 let pdf='%PDF-1.4\n';
 const offsets=objects.map((object,index)=>{
  const offset=pdf.length;pdf+=(index+1)+' 0 obj\n'+object+'\nendobj\n';return offset;
 });
 const xref=pdf.length;
 pdf+='xref\n0 6\n0000000000 65535 f \n'+offsets.map(offset=>String(offset).padStart(10,'0')+' 00000 n \n').join('')+
  'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
 const bytes=Buffer.from(pdf);
 writeFileSync(join(dir,'demo-ticket.pdf'),bytes);
 const upload=startDocumentUpload(f.db,f.users.editor,{original_name:'Taipei-101-demo.pdf',byte_size:bytes.length,sha256:documentHash(bytes),mime:'application/pdf'},NOW);
 await receiveDocumentUpload(f.db,f.users.editor,upload.id,new Request('https://example.test',{method:'POST',body:bytes}),{now:()=>NOW});
 const asset=finalizeDocumentUpload(f.db,f.users.editor,upload.id,NOW).asset;
 const docs=f.write([{key:'document',type:'create_document',data:{kind:'file',title:'Электронный билет · Taipei 101',asset_id:asset.id}},{key:'attachment',type:'attach_document',expected_version:0,document_id:ref('document','document'),booking_id:route.booking.booking,service_id:route.ticket.service}]);
 const evening=f.write([
  {key:'evening',type:'create_item',data:{kind:'visit',title:'Taipei 101 · вечерний вход'}},
  {key:'eveningSlot',type:'upsert_placement',id:ref('evening','placement'),expected_version:1,data:{precision:'exact',starts_at:'2035-01-08T09:00:00.000Z',ends_at:'2035-01-08T10:00:00.000Z',start_timezone:'Asia/Taipei',end_timezone:'Asia/Taipei'}},
  {key:'eveningPlace',type:'link_place',placement_id:ref('evening','placement'),expected_version:0,data:{role:'visit',place_id:'taipei-101',selection:'chosen'}},
  {key:'eveningNeed',type:'create_need',data:{kind:'admission',label:'Вечерний вход',criteria:{schema_version:1,ticket_count:2}}},
  {key:'eveningTarget',type:'set_need_target',expected_version:0,need_id:ref('eveningNeed','need'),placement_id:ref('evening','placement'),data:{}},
  {key:'eveningTask',type:'ensure_preparation',need_id:ref('eveningNeed','need'),expected_version:1,purchase:true,data:{title:'Купить билеты на вечерний вход'}},
  {key:'eveningBooking',type:'record_booking',data:{category:'activity',provider_name:'Taipei 101 · демонстрация',reference:'DEMO-102'}},
  {key:'eveningTicket',type:'add_service',booking_id:ref('eveningBooking','booking'),data:{kind:'admission',title:'Taipei 101 · вечерний вход',state:'confirmed',validity:'exact_start',starts_at:'2035-01-08T09:00:00.000Z',start_timezone:'Asia/Taipei',capacity_units:1,unit_type:'person'}},
  {key:'eveningTicketPlace',type:'set_service_place',expected_version:0,service_id:ref('eveningTicket','service'),data:{role:'visit',place_id:'taipei-101'}},
  {key:'eveningCoverage',type:'set_need_service',expected_version:0,need_id:ref('eveningNeed','need'),service_id:ref('eveningTicket','service'),data:{allocated_units:1}},
  {key:'orderPdf',type:'attach_document',expected_version:0,document_id:docs.document.document,booking_id:ref('eveningBooking','booking')},
  {key:'termsLink',type:'create_document',data:{kind:'link',title:'Инструкция для входа · демонстрационная ссылка',external_url:'https://example.com/'}},
  {key:'ticketLink',type:'attach_document',expected_version:0,document_id:ref('termsLink','document'),booking_id:ref('eveningBooking','booking'),service_id:ref('eveningTicket','service')}
 ]);
 const manual=manualRouteDemoScenario(f),extraStays=extendedStayScenario(f);
 const model=f.model(),ids={...route,...extra,...docs,...evening,manual,extraStays};f.db.close();
 return {dir,filename,model,ids,bytes,accounts};
}

function reopenDemo(){
 const saved=JSON.parse(readFileSync(join(stateDir,'preview.json'),'utf8'));
 if(!lan||saved.format!==1||!saved.dir.startsWith(resolve(stateDir)+'/trip-')||
    saved.filename!==resolve(saved.dir,'demo.sqlite')||!existsSync(saved.filename))
  throw Error('Сохранённая локальная демопоездка не найдена');
 const db=openDatabase(saved.filename);
 try{
  migrate(db,'drizzle');
  return {...saved,model:readModel3(db,{id:'editor',role:'editor'},NOW),bytes:readFileSync(join(saved.dir,'demo-ticket.pdf'))};
 }finally{db.close();}
}
const demo=process.argv.includes('--resume')?reopenDemo():await seedDemo();
const {dir,filename,model,ids,bytes}=demo;
const appPort=Number(process.env.PREVIEW_APP_PORT||demo.appPort||(lan?8861:8803)),galleryPort=appPort+1;
const metadata={format:1,dir,filename,appPort,app:`http://${host}:${appPort}/planning.html`,gallery:`http://127.0.0.1:${galleryPort}/docs/planning-gallery.html`,ids};
writeFileSync(join(stateDir,'preview.json'),JSON.stringify(metadata,null,2),{mode:0o600});
if(lan&&demo.accounts)writeFileSync(join(stateDir,'demo-access.txt'),'Демопоездка · локальный вход\n'+demo.accounts.join('\n')+'\n',{mode:0o600});
if(process.argv.includes('--prepare')){
 console.log('Синтетическая демопоездка готова к локальному запуску');
 process.exit(0);
}
const server=spawn(process.execPath,['server/index.mjs'],{cwd:root,env:{...process.env,DATABASE_PATH:filename,APP_ORIGIN:`http://${host}:${appPort}`,PORT:String(appPort),HOST:host,LOCAL_DEMO:'1',AUTO_BACKUPS:'0',DOCUMENT_ROOT:join(dir,'documents')},stdio:'inherit'});
const gallery=http.createServer((req,res)=>{
 const {pathname:path,searchParams}=new URL(req.url,'http://localhost');
 if(path==='/docs/planning-gallery.html'&&['route','day'].includes(searchParams.get('example'))){
  res.writeHead(302,{Location:metadata.app,'Cache-Control':'no-store'});res.end();return;
 }
 if(path==='/model.json'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({model,ids,app:metadata.app}));return;}
 if(path==='/demo-ticket.pdf'){res.writeHead(200,{'Content-Type':'application/pdf','Cache-Control':'no-store'});res.end(bytes);return;}
 const pdfAsset=pdfAssetResponse(path.replace(/^\/public\//,'/'));
 if(pdfAsset){res.writeHead(pdfAsset.status,Object.fromEntries(pdfAsset.headers));void pdfAsset.arrayBuffer().then(body=>res.end(Buffer.from(body)));return;}
 let name;try{name=decodeURIComponent(path);}catch{res.writeHead(400);res.end();return;}
 const file=resolve(root,'.'+name),allowed=file.startsWith(resolve(root,'public')+'/')||['docs/planning-gallery.html','docs/planning-gallery.js','docs/planning-targets-preview.js','docs/ui-gallery.html'].some(p=>file===resolve(root,p));
 if(!allowed){res.writeHead(404);res.end();return;}
 try{const mime={'.html':'text/html','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml','.png':'image/png'};res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(readFileSync(file));}catch{res.writeHead(404);res.end();}
});
gallery.listen(galleryPort,'127.0.0.1',()=>console.log(JSON.stringify({app:metadata.app,gallery:metadata.gallery,fixture:join(stateDir,'preview.json')})));
const close=()=>{server.kill('SIGTERM');gallery.close();};process.on('SIGINT',close);process.on('SIGTERM',close);
server.on('exit',()=>gallery.close());
