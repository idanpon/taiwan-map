import {routeIcon as icon} from './route-ui.js';

export const pdfVersion='6.5.438';
const base=new URL('./vendor/pdfjs-'+pdfVersion+'/',import.meta.url);
const url=path=>new URL(path,base).href;

export async function mountPdfPreview(mount,blob,signal){
 const pdfjs=await import(url('legacy/build/pdf.min.mjs'));
 if(signal.aborted)return;
 pdfjs.GlobalWorkerOptions.workerSrc=url('legacy/build/pdf.worker.min.mjs');
 const task=pdfjs.getDocument({
  data:new Uint8Array(await blob.arrayBuffer()),
  cMapUrl:url('cmaps/'),standardFontDataUrl:url('standard_fonts/'),
  iccUrl:url('iccs/'),wasmUrl:url('wasm/'),useWasm:false,enableXfa:false
 });
 if(signal.aborted){await task.destroy();return;}
 signal.addEventListener('abort',()=>{void task.destroy().catch(()=>{});},{once:true});
 try{
  const pdf=await task.promise;
  if(signal.aborted)return;
  mount.innerHTML=`<div class="route-pdf-pages" ${pdf.numPages===1?'hidden':''}>
   <button type="button" class="ui-button ui-button--quiet route-button" data-pdf-prev aria-label="Предыдущая страница">${icon('left')}</button>
   <span role="status" data-pdf-page></span>
   <button type="button" class="ui-button ui-button--quiet route-button" data-pdf-next aria-label="Следующая страница">${icon('right')}</button>
  </div><div class="route-pdf-page" data-pdf-canvas></div>`;
  const previous=mount.querySelector('[data-pdf-prev]'),next=mount.querySelector('[data-pdf-next]');
  const position=mount.querySelector('[data-pdf-page]'),output=mount.querySelector('[data-pdf-canvas]');
  let pageNumber=1;
  async function render(number){
   previous.disabled=true;next.disabled=true;
   position.textContent=number+' из '+pdf.numPages;
   try{
    const page=await pdf.getPage(number);
    if(signal.aborted)return;
    const size=page.getViewport({scale:1});
    const scale=Math.min(2, (output.clientWidth||320)*Math.min(devicePixelRatio||1,2)/size.width, 2200/Math.max(size.width,size.height));
    const viewport=page.getViewport({scale});
    const canvas=document.createElement('canvas');
    canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
    canvas.setAttribute('role','img');canvas.setAttribute('aria-label','Страница PDF '+number+' из '+pdf.numPages);
    await page.render({canvas,viewport}).promise;
    if(signal.aborted)return;
    output.replaceChildren(canvas);pageNumber=number;
   }catch{
    if(!signal.aborted)output.textContent='Эту страницу можно открыть отдельно или скачать.';
   }finally{
    if(!signal.aborted){previous.disabled=number===1;next.disabled=number===pdf.numPages;}
   }
  }
  previous.onclick=()=>void render(pageNumber-1);
  next.onclick=()=>void render(pageNumber+1);
  await render(1);
 }catch{
  if(!signal.aborted)mount.textContent='PDF можно открыть отдельно или скачать.';
 }
}
