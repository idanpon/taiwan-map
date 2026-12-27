import http from 'node:http';
import {readFileSync,readdirSync,mkdirSync,unlinkSync,existsSync,rmSync} from 'node:fs';
import {resolve,dirname,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {handle,apiErrorResponse} from '../src/core.mjs';
import {planningPage} from '../src/planning-ui.mjs';
import {assistantPage} from '../src/assistant-ui.mjs';
import {assistantRoute} from '../src/assistant-http.mjs';
import {page,securityHeaders} from '../src/ui.mjs';
import {appIcon} from '../scripts/generate-icons.mjs';
import {openDatabase,migrate} from './database.mjs';
import {pushTransport} from './push-transport.mjs';
import {createPushScheduler} from './push-scheduler.mjs';
import {Readable} from 'node:stream';
import {createDocumentStorage} from './document-storage.mjs';
import {backupDocuments} from './document-backup.mjs';
import {collectDocumentGarbage} from '../src/documents.mjs';
import {pdfAssetResponse} from '../src/pdf-preview-assets.mjs';
import {assertTestStandStorage,testStandManifest,testStandPage} from './test-stand.mjs';
import {testStandFavicon,testStandStrokes} from '../src/brand.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');

const origin=new URL(process.env.APP_ORIGIN||'http://localhost:8080');
if(!['http:','https:'].includes(origin.protocol))throw new Error('APP_ORIGIN must be http(s).');
const testStand=process.env.TAIWAN_TEST_STAND==='1';
const host=process.env.HOST||'127.0.0.1';
const localPreview=process.env.LOCAL_DEMO==='1'||['localhost','127.0.0.1','[::1]'].includes(origin.hostname);
const previewPrefix='/preview-assets';
function renderPage(source){
 if(testStand)source=testStandPage(source);
 // Give local modules a new URL tree so even cached relative imports are bypassed.
 const html=localPreview?source.replace(/((?:src|href)=")\/(?!config\.js")([a-z-]+\.(?:js|css))"/g,`$1${previewPrefix}/$2"`):source;
 return new Response(html,{headers:testStand?{...securityHeaders,'X-Robots-Tag':'noindex'}:securityHeaders});
}
const databasePath=resolve(process.env.DATABASE_PATH||'data/taiwan.sqlite');
const documentRoot=resolve(process.env.DOCUMENT_ROOT||resolve(dirname(databasePath),'documents'));
if(testStand){
 if(!process.env.DATABASE_PATH||origin.protocol!=='https:'||origin.origin!==process.env.APP_ORIGIN||!['127.0.0.1','::1'].includes(host)){
  throw new Error('Test stand requires its own DATABASE_PATH, an exact HTTPS APP_ORIGIN and a loopback bind.');
 }
 assertTestStandStorage(databasePath,documentRoot);
}
const DB=openDatabase(databasePath);migrate(DB,resolve(root,'drizzle'));
DB.documentStore=createDocumentStorage(documentRoot,{
 ...(process.env.DOCUMENT_MAX_BYTES?{maxBytes:Number(process.env.DOCUMENT_MAX_BYTES)}:{}),
 ...(process.env.DOCUMENT_QUOTA_BYTES?{quotaBytes:Number(process.env.DOCUMENT_QUOTA_BYTES)}:{}),
});
const frontend=!testStand&&process.env.FRONTEND_ORIGIN?new URL(process.env.FRONTEND_ORIGIN):null;
if(frontend&&(frontend.origin!==process.env.FRONTEND_ORIGIN||frontend.protocol!=='https:'))throw new Error('FRONTEND_ORIGIN must be an exact HTTPS origin without a path.');
const cookiePath=process.env.SESSION_COOKIE_PATH||'/';
if(!/^\/[a-zA-Z0-9/_-]*$/.test(cookiePath))throw new Error('Invalid SESSION_COOKIE_PATH');
const authMode=testStand?'cookie':(process.env.AUTH_MODE||'cookie');
if(!['cookie','bearer'].includes(authMode))throw new Error('AUTH_MODE must be cookie or bearer');
const automaticBackups=process.env.AUTO_BACKUPS!=='0';
const PUSH=testStand?null:pushTransport(process.env,frontend?.origin,origin.origin);
const env={DB,PUSH,TEST_STAND:testStand,APP_ORIGIN:origin.origin,FRONTEND_ORIGIN:frontend?.origin,SESSION_COOKIE_PATH:cookiePath,AUTH_MODE:authMode};
if(!testStand)for(const key of ['APP_PASSWORD_HASH','TELEGRAM_CLIENT_ID','ASSISTANT_ENABLED','ASSISTANT_CLIENT_ID','ASSISTANT_REDIRECT_URIS','ASSISTANT_USER_IDS','ASSISTANT_UI_URL'])env[key]=process.env[key];
const scheduler=PUSH&&createPushScheduler(DB,PUSH.send,{onError:error=>console.error('Push queue failed',error.name)});
const mime={'.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.txt':'text/plain; charset=utf-8','.webmanifest':'application/manifest+json'};
const generatedIcons=new Map();
const server=http.createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,origin);let response;
  if(url.pathname.startsWith('/api/')||assistantRoute(url.pathname)){
   const maxBytes=['/api/assistant/mcp','/api/assistant/tool'].includes(url.pathname)?131072:url.pathname.startsWith('/api/auth/passkeys')?65536:url.pathname.startsWith('/api/planning')||url.pathname==='/api/places/hidden/delete-all'?131072:/^\/api\/places\/[a-zA-Z0-9-]+\/state$/.test(url.pathname)?32768:8192;
   const streamedUpload=req.method==='POST'&&/^\/api\/documents\/uploads\/[a-f0-9-]{36}\/content$/.test(url.pathname);
   let size=0,chunks=[];
   if(!streamedUpload)for await(const chunk of req){
    size+=chunk.length;
    if(size>maxBytes){
     const rejected=apiErrorResponse(new Request(url,{headers:{Origin:req.headers.origin||''}}),env,413,'Слишком большой запрос.');
     res.writeHead(rejected.status,Object.fromEntries(rejected.headers));
     res.end(await rejected.text());return;
    }
    chunks.push(chunk);
   }
   const headers=new Headers();for(const [k,v] of Object.entries(req.headers))if(v!==undefined)headers.set(k,Array.isArray(v)?v.join(','):v);
   const request=new Request(url,{method:req.method,headers,...(!['GET','HEAD'].includes(req.method)?streamedUpload?{body:Readable.toWeb(req),duplex:'half'}:{body:Buffer.concat(chunks)}:{})});
   const clientIp=process.env.TRUST_PROXY==='1'?headers.get('x-real-ip')||'unknown':req.socket.remoteAddress||'unknown';
   response=await handle(request,env,{clientIp});
   if(streamedUpload&&!req.complete)req.resume();
   if(automaticBackups&&response.ok&&req.method==='POST'&&['/api/login','/api/auth/setup','/api/auth/telegram/login'].includes(url.pathname))tryBackup();
  }else if(req.method!=='GET'&&req.method!=='HEAD'){response=new Response('Method not allowed',{status:405})}
  else if(url.pathname==='/'){response=renderPage(page)}
  else if(url.pathname==='/planning.html'){response=renderPage(planningPage)}
  else if(url.pathname==='/assistant.html'&&!testStand){response=renderPage(assistantPage)}
  else if(/^\/icon-(192|512)\.png$/.test(url.pathname)||testStand&&url.pathname==='/apple-touch-icon.png'){
   const size=url.pathname==='/apple-touch-icon.png'?180:Number(url.pathname.match(/\d+/)[0]);
   if(!generatedIcons.has(size))generatedIcons.set(size,appIcon(size,testStand?testStandStrokes:undefined));
   response=new Response(generatedIcons.get(size),{headers:{'Content-Type':mime['.png'],'Cache-Control':testStand?'no-store':'public, max-age=86400'}});
  }
  else if(testStand&&url.pathname==='/favicon.svg'){
   response=new Response(testStandFavicon,{headers:{'Content-Type':mime['.svg'],'Cache-Control':'no-store'}});
  }
  else if(testStand&&url.pathname==='/manifest.webmanifest'){
   const manifest=JSON.parse(readFileSync(resolve(root,'public/manifest.webmanifest'),'utf8'));
   response=new Response(JSON.stringify(testStandManifest(manifest)),{headers:{'Content-Type':mime['.webmanifest'],'Cache-Control':'no-store'}});
  }
  else if(url.pathname==='/config.js'){response=new Response('window.TAIWAN_CONFIG = Object.freeze('+JSON.stringify({apiBase:'',requiresApi:false,authMode,...(testStand?{testStand}: {})})+');',{headers:{'Content-Type':mime['.js'],'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})}
  else{
   const previewAsset=localPreview&&url.pathname.startsWith(previewPrefix+'/');
   const assetPath=previewAsset?url.pathname.slice(previewPrefix.length):url.pathname;
   const cache=assetPath==='/sw.js'?'no-cache':(testStand||previewAsset)&&!assetPath.startsWith('/vendor/')?'no-store':'public, max-age=3600';
   let path;try{path=resolve(root,'public','.'+decodeURIComponent(assetPath))}catch{path=''}
   const pdfAsset=pdfAssetResponse(assetPath);
   if(pdfAsset)response=pdfAsset;
   else if(!path.startsWith(resolve(root,'public')+'/'))response=new Response('Not found',{status:404});
   else try{response=new Response(readFileSync(path),{headers:{'Content-Type':mime[extname(path)]||'application/octet-stream','X-Content-Type-Options':'nosniff','Cache-Control':cache}})}catch{response=new Response('Not found',{status:404})}
  }
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(req.method==='HEAD'?undefined:Buffer.from(await response.arrayBuffer()));
 }catch(error){console.error('Request failed',error.name);res.writeHead(500);res.end('Internal server error')}
});
server.requestTimeout=20000;server.headersTimeout=15000;server.maxHeadersCount=50;
async function backup(){
 if(!DB.sqlite.prepare('SELECT 1 FROM places LIMIT 1').get())return;
 const directory=resolve(dirname(databasePath),'backups');mkdirSync(directory,{recursive:true,mode:0o700});
 const day=new Date().toISOString().slice(0,10);
 if(DB.sqlite.prepare('SELECT planning_model FROM trips LIMIT 1').get()?.planning_model===3){
  // A DB-only backup is insufficient once the model can hold private assets.
  const target=resolve(directory,`taiwan-${day}.bundle`);
  if(!existsSync(target))await backupDocuments(DB,DB.documentStore,target);
  else if(existsSync(resolve(target,'INCOMPLETE')))throw new Error('Previous document backup incomplete');
  for(const name of readdirSync(directory).filter(n=>/^taiwan-\d{4}-\d{2}-\d{2}\.bundle$/.test(n)&&existsSync(resolve(directory,n,'manifest.json'))&&!existsSync(resolve(directory,n,'INCOMPLETE'))).sort().reverse().slice(14))rmSync(resolve(directory,name),{recursive:true});
 }else{
  const target=resolve(directory,`taiwan-${day}.sqlite`);if(!existsSync(target))DB.sqlite.exec(`VACUUM INTO '${target.replaceAll("'","''")}'`);
  for(const file of readdirSync(directory).filter(x=>/^taiwan-\d{4}-\d{2}-\d{2}\.sqlite$/.test(x)).sort().reverse().slice(14))unlinkSync(resolve(directory,file));
 }
}
let pendingBackup=null;
function tryBackup(){if(!pendingBackup)pendingBackup=backup().catch(e=>console.error('Backup failed',e.name)).finally(()=>{pendingBackup=null;});return pendingBackup;}
function tryGarbageCollection(){try{collectDocumentGarbage(DB);}catch(e){console.error('Document cleanup failed',e.name)}}
const documentTimer=setInterval(tryGarbageCollection,3600000);documentTimer.unref();tryGarbageCollection();
const timer=automaticBackups?setInterval(tryBackup,6*3600000):null;
if(timer){tryBackup();timer.unref()}
server.listen(Number(process.env.PORT||8080),host,()=>{console.log('Taiwan Map listening on port '+server.address().port);scheduler?.start()});
for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>{clearInterval(timer);clearInterval(documentTimer);const stopped=scheduler?.stop();server.close(async()=>{await stopped;await pendingBackup;DB.close();process.exit(0)});setTimeout(()=>process.exit(1),10000).unref()});
