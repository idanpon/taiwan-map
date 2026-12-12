// Local-only, disposable demo. Never opens an existing database or binds publicly.
import http from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {routeFixture,ref,NOW} from '../tests/route-ui-fixture.mjs';
import {routeUIScenario} from '../tests/route-ui-scenario.mjs';
import {run,one} from '../src/sqlite.mjs';
import {TRIP,passwordHash} from '../src/auth.mjs';
import {createDocumentStorage,documentHash} from '../server/document-storage.mjs';
import {startDocumentUpload,receiveDocumentUpload,finalizeDocumentUpload} from '../src/documents.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));process.chdir(root);
const dir=mkdtempSync(join(tmpdir(),'taiwan-ui-parity-')),filename=join(dir,'demo.sqlite');
const f=await routeFixture({after(){}},{filename}),route=routeUIScenario(f),scope=f.model().sources.scopes.find(s=>!s.parent_scope_id).id;
run(f.db,"UPDATE trips SET departure_date='2035-01-03',start_date='2035-01-04',end_date='2035-01-09',timezone='Asia/Taipei' WHERE id=?",TRIP);
const extra=f.write([
 {key:'check',type:'create_item',data:{kind:'task',title:'Уточнить условия входа и возможность перенести время посещения',priority:'high'}},
 {key:'checkout',type:'create_item',data:{kind:'task',title:'Подтвердить время выезда из отеля'}},
 {key:'buy',type:'create_item',data:{kind:'task',title:'Купить билеты на смотровую Taipei 101',note:'Проверить условия возврата перед оплатой.'}},
 {key:'docs',type:'create_item',data:{kind:'task',title:'Проверить документы и сохранить билеты для посещения'}},
 {key:'own',type:'set_prerequisite',expected_version:0,required_task_id:ref('checkout','item'),task_id:ref('check','item'),data:{}},
 {key:'checkbuy',type:'set_prerequisite',expected_version:0,required_task_id:ref('check','item'),task_id:ref('buy','item'),data:{}},
 {key:'hotelbuy',type:'set_prerequisite',expected_version:0,required_task_id:ref('checkout','item'),task_id:ref('buy','item'),data:{}},
 {key:'transport',type:'create_item',data:{kind:'transport',title:'Поезд Тайбэй → Тайчжун'}},
 {key:'transportTime',type:'upsert_placement',id:ref('transport','placement'),expected_version:1,data:{precision:'exact',starts_at:'2035-01-07T02:00:00.000Z',ends_at:'2035-01-07T03:00:00.000Z',start_timezone:'Asia/Taipei',end_timezone:'Asia/Taipei'}},
 {key:'railNeed',type:'create_need',data:{kind:'transport',label:'Билеты на поезд',required_units:2,unit_type:'person'}},
 {key:'railTarget',type:'set_need_target',expected_version:0,need_id:ref('railNeed','need'),placement_id:ref('transport','placement'),data:{}},
 {key:'railTask',type:'ensure_preparation',need_id:ref('railNeed','need'),expected_version:1,data:{title:'Купить билеты на поезд'}},
 {key:'stay',type:'create_item',data:{kind:'stay',title:'Жильё в Тайчжуне — ещё не выбрано',note:'Плейсхолдер проживания: адрес и бронь появятся после выбора.'}},
 {key:'stayTime',type:'upsert_placement',id:ref('stay','placement'),expected_version:1,data:{precision:'day',date_start:'2035-01-07',date_end:'2035-01-09',start_timezone:'Asia/Taipei',end_timezone:'Asia/Taipei'}}
]);
run(f.db,"UPDATE planning_items SET transport_json=? WHERE id=?",JSON.stringify({mode:'train',arrival_timezone:'Asia/Taipei'}),extra.transport.item);
for(const [from,to] of [[extra.buy.item,extra.docs.item],[extra.docs.item,route.tower.item],[extra.buy.item,route.tower.item]])run(f.db,"INSERT INTO planning_preparation_links(id,trip_id,previous_item_id,next_item_id,relation,origin,created_at,updated_at) VALUES(?,?,?,?,'order','manual',1,1)",crypto.randomUUID(),TRIP,from,to);
// Named fixture data, not a reading of the real trip.
run(f.db,"INSERT INTO planning_items(id,trip_id,kind,title,event_timezone,activation_scope_id,decision_mode,created_at,updated_at,created_by,updated_by) VALUES('demo-choice',?,'decision','Выбрать место для свободного вечера','Asia/Taipei',?,'legacy_place',1,1,'editor','editor')",TRIP,scope);
for(const [id,label] of [['demo-option-a','Смотровая'],['demo-option-b','Прогулка']])run(f.db,'INSERT INTO planning_options(id,item_id,label,sort_order) VALUES(?,?,?,0)',id,'demo-choice',label);
run(f.db,"INSERT INTO planning_item_places(id,item_id,option_id,place_id,place_name,affects_visit,unselected_action) VALUES('demo-choice-place','demo-choice','demo-option-a','taipei-101','Taipei 101',1,'keep')");
for(const id of ['editor','viewer'])run(f.db,'UPDATE users SET username=?,password_hash=? WHERE id=?',id,await passwordHash('route-demo-local'),id);
const coords=one(f.db,"SELECT lat,lon FROM places WHERE id='taipei-101'");
const restaurant=one(f.db,"SELECT id FROM places WHERE category_id='food' AND hidden=0 LIMIT 1");
if(restaurant){run(f.db,'UPDATE planning_placement_places SET place_id=? WHERE placement_id=?',restaurant.id,route.lunch.placement);run(f.db,'UPDATE places SET lat=?,lon=? WHERE id=?',coords.lat,coords.lon,restaurant.id);}
f.db.documentStore=createDocumentStorage(join(dir,'documents'));
const bytes=Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
writeFileSync(join(dir,'demo-ticket.pdf'),bytes);
const upload=startDocumentUpload(f.db,f.users.editor,{original_name:'Taipei-101-demo.pdf',byte_size:bytes.length,sha256:documentHash(bytes),mime:'application/pdf'},NOW);
await receiveDocumentUpload(f.db,f.users.editor,upload.id,new Request('https://example.test',{method:'POST',body:bytes}),{now:()=>NOW});
const asset=finalizeDocumentUpload(f.db,f.users.editor,upload.id,NOW).asset;
const docs=f.write([{key:'document',type:'create_document',data:{kind:'file',title:'Электронный билет · Taipei 101',asset_id:asset.id}},{key:'attachment',type:'attach_document',expected_version:0,document_id:ref('document','document'),booking_id:route.booking.booking,service_id:route.ticket.service}]);
const model=f.model(),ids={...route,...extra,...docs};f.db.close();
const appPort=Number(process.env.PREVIEW_APP_PORT||8803),galleryPort=appPort+1;
const metadata={dir,filename,app:`http://127.0.0.1:${appPort}/planning.html`,gallery:`http://127.0.0.1:${galleryPort}/docs/planning-gallery.html`,ids};
mkdirSync('.local/ui-parity',{recursive:true});writeFileSync('.local/ui-parity/preview.json',JSON.stringify(metadata,null,2));
const server=spawn(process.execPath,['server/index.mjs'],{cwd:root,env:{...process.env,DATABASE_PATH:filename,APP_ORIGIN:`http://127.0.0.1:${appPort}`,PORT:String(appPort),HOST:'127.0.0.1',AUTO_BACKUPS:'0',DOCUMENT_ROOT:join(dir,'documents')},stdio:'inherit'});
const gallery=http.createServer((req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname;
 if(path==='/model.json'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({model,ids,app:metadata.app}));return;}
 let name;try{name=decodeURIComponent(path);}catch{res.writeHead(400);res.end();return;}
 const file=resolve(root,'.'+name),allowed=file.startsWith(resolve(root,'public')+'/')||['docs/planning-gallery.html','docs/planning-gallery.js','docs/ui-gallery.html'].some(p=>file===resolve(root,p));
 if(!allowed){res.writeHead(404);res.end();return;}
 try{const mime={'.html':'text/html','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml','.png':'image/png'};res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(readFileSync(file));}catch{res.writeHead(404);res.end();}
});
gallery.listen(galleryPort,'127.0.0.1',()=>console.log(JSON.stringify({app:metadata.app,gallery:metadata.gallery,fixture:'.local/ui-parity/preview.json'})));
const close=()=>{server.kill('SIGTERM');gallery.close();};process.on('SIGINT',close);process.on('SIGTERM',close);
server.on('exit',()=>gallery.close());
