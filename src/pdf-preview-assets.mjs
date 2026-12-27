import {readFileSync} from 'node:fs';
import {extname,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {pdfVersion} from '../public/route-pdf-preview.js';

export const pdfAssetsDirectory='vendor/pdfjs-'+pdfVersion;
export const pdfPackageRoot=fileURLToPath(new URL('../node_modules/pdfjs-dist/',import.meta.url));
export const pdfAssetEntries=['LICENSE','legacy/build/pdf.min.mjs','legacy/build/pdf.worker.min.mjs','cmaps','standard_fonts','iccs','wasm'];
const mime={'.mjs':'text/javascript','.js':'text/javascript','.wasm':'application/wasm','.cbf':'application/octet-stream','.bcmap':'application/octet-stream','.icc':'application/octet-stream','.pfb':'application/octet-stream','.ttf':'font/ttf'};

export function pdfAssetResponse(pathname){
 const prefix='/'+pdfAssetsDirectory+'/';
 if(!pathname.startsWith(prefix))return null;
 const path=pathname.slice(prefix.length);
 if(!pdfAssetEntries.some(entry=>path===entry||path.startsWith(entry+'/'))||
    !/^[a-z0-9_./-]+$/i.test(path)||path.split('/').some(part=>!part||part==='.'||part==='..'))return new Response(null,{status:404});
 const file=resolve(pdfPackageRoot,path);
 if(!file.startsWith(resolve(pdfPackageRoot)+sep))return new Response(null,{status:404});
 try{return new Response(readFileSync(file),{headers:{'Content-Type':mime[extname(file)]||'text/plain','X-Content-Type-Options':'nosniff'}});}
 catch{return new Response(null,{status:404});}
}
