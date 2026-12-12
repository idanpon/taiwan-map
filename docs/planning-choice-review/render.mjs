import {readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const here=fileURLToPath(new URL('.',import.meta.url));
const root=resolve(here,'../..');
const out=process.argv[2];
const entryFilter=process.argv[3];
if(!out)throw Error('Usage: node docs/planning-choice-review/render.mjs <output-dir> [entry|drag-approved|drag-refinement]');

const base=await Promise.all(['style','planning','ui-tokens','ui','route-planning','route-choice-review']
 .map(name=>readFile(resolve(root,'public',name+'.css'),'utf8')));
const layout=await readFile(resolve(here,'preview.css'),'utf8');
const theme=`(() => {
 const root=document.documentElement;
 if(root.dataset.theme)return;
 const dark=matchMedia('(prefers-color-scheme: dark)');
 const set=()=>{root.dataset.theme=dark.matches?'dark':'light';};
 set();
 dark.addEventListener('change',set);
})();`;

const previews=[
 {entry:'tickets',file:'route-choice-ticket-inline',title:'Билеты и готовность',group:'ticket'},
 {entry:'ticket-card',source:'tickets',file:'route-ticket-detail-spacing',title:'Вход в Музей изящных искусств',group:'ticket'},
 {entry:'ticket-empty-attachments',source:'tickets',file:'route-ticket-empty-attachments',title:'Вход в Музей изящных искусств',group:'ticket'},
 {entry:'drag',file:'route-choice-drag-calendar',title:'Перетаскивание',group:'drag',
  variants:[['line','Линия и время'],['card','Карточка в ленте']]},
 {entry:'drag-spacing',source:'drag',file:'route-choice-drag-target',title:'Вставка между карточками',group:'drag',
  scenes:['between']},
 {entry:'drag-windows',source:'drag',file:'route-choice-short-slot',title:'Короткие окна и соседние выборы',group:'drag',
  scenes:['blocked','combine-long']},
 {entry:'drag-calendar',source:'drag',file:'route-choice-calendar-repeat',title:'Перенос через календарь',group:'drag',
  scenes:['calendar']},
 {entry:'drag-placement',source:'drag',file:'route-choice-placement-mode',title:'Выбор места переноса',group:'drag',
  scenes:['between']},
 {entry:'drag-duration',source:'drag',file:'route-choice-duration-field',title:'Длительность в коротком окне',group:'drag',
  scenes:['short']},
 {entry:'drag-empty',source:'drag',file:'route-choice-empty-day-labels',title:'Перенос на пустой день',group:'drag',
  scenes:['calendar']}
];
const selected=entryFilter?previews.filter(preview=>preview.entry===entryFilter||
 (entryFilter==='drag-approved'&&['drag-spacing','drag-windows','drag-calendar'].includes(preview.entry))||
 (entryFilter==='drag-refinement'&&['drag-placement','drag-duration','drag-empty'].includes(preview.entry))):previews;
if(!selected.length)throw Error('Unknown preview: '+entryFilter);

await Promise.all(selected.map(async ({entry,source=entry,file,title,group,variants,scenes})=>{
 const result=await build({entryPoints:[resolve(here,source+'.js')],bundle:true,
  format:'iife',target:'es2022',write:false,legalComments:'inline'});
 const carousel=variants?'viz-carousel ':'';
 const navigation=variants?' data-previous-label="Предыдущий дизайн" data-next-label="Следующий дизайн"':'';
 const panels=variants?.map(([name,label],index)=>
  `<section data-variant="${label}" data-${group}-layout="${name}" aria-label="${label}"${index?' hidden':''}></section>`
 ).join('\n ')||(scenes?`<section data-drag-layout="line" data-drag-scenarios="${scenes.join(',')}"></section>`:'');
 const fragment=`<div class="${carousel}viz-dotted-background route-review-root route-review-${group}"
 lang="ru" id="${file}" aria-label="${title}"${navigation}>
 ${panels}
</div>
<style>
${base.join('\n')}
${layout}
</style>
<script>${theme}</script>
<script>
${result.outputFiles[0].text}
</script>
`;
 if(Buffer.byteLength(fragment)>=1_000_000)throw Error(file+' is over 1 MB');
 if(/\b(?:fetch|XMLHttpRequest|WebSocket)\s*\(/.test(fragment))throw Error(file+' contains network calls');
 await writeFile(resolve(out,file+'.html'),fragment);
}));
