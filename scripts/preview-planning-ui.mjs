// A fresh synthetic database per demo. LAN mode binds only the selected private interface.
import http from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {tmpdir,networkInterfaces} from 'node:os';
import {randomBytes} from 'node:crypto';
import {join,resolve,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {seedRouteDemo} from './route-demo.mjs';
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
 const dir=mkdtempSync(lan?join(resolve(stateDir),'trip-'):join(tmpdir(),'taiwan-ui-parity-'));
 const passwords=Object.fromEntries(['editor','viewer'].map(id=>[id,lan?randomBytes(15).toString('base64url'):'route-demo-local']));
 const demo=await seedRouteDemo(dir,{passwords,keepFixtureSessions:!lan});
 writeFileSync(join(dir,'demo-ticket.pdf'),demo.bytes);
 return {...demo,accounts:Object.entries(passwords).map(([id,password])=>id+'  '+password)};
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
