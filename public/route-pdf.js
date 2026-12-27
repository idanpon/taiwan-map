// One reusable canvas keeps system fonts (including CJK) and makes export
// independent of network requests during an iOS share gesture.
const width=595,height=842,scale=2,margin=36,bottom=height-46;
const ink='#1c3038',muted='#465a63',accent='#245f66';
const font=(size,bold=false)=>(bold?'600 ':'400 ')+size+'px system-ui, sans-serif';

function wrap(ctx,text,limit){
 const lines=[];
 let line='';
 for(const word of String(text).trim().split(/\s+/)){
  const next=line?line+' '+word:word;
  if(ctx.measureText(next).width<=limit){line=next;continue;}
  if(line)lines.push(line);
  line='';
  // Long names may contain no spaces. Keep surrogate pairs together.
  for(const char of word){
   if(line&&ctx.measureText(line+char).width>limit){lines.push(line);line='';}
   line+=char;
  }
 }
 if(line)lines.push(line);
 return lines;
}

function renderPages({title,notice,days}){
 const page=document.createElement('canvas'),start=performance.now();
 page.width=width*scale;page.height=height*scale;
 const ctx=page.getContext('2d',{alpha:false});
 ctx.scale(scale,scale);
 ctx.textBaseline='top';
 const pages=[],right=width-margin,column=margin+156;
 let y;
 const draw=(text,x,top,size,color,bold=false)=>{
  ctx.font=font(size,bold);ctx.fillStyle=color;ctx.fillText(text,x,top);
 };
 function begin(){
  ctx.fillStyle='white';ctx.fillRect(0,0,width,height);
  draw(title,margin,30,20,ink,true);
  draw('TAIWAN',right-60,36,13,accent,true);
  draw('Страница '+(pages.length+1),margin,height-31,10,muted);
  y=64;
 }
 function finish(){
  const data=page.toDataURL('image/jpeg',0.93);
  if(!data.startsWith('data:image/jpeg;base64,'))throw Error('JPEG unavailable');
  const bytes=atob(data.split(',')[1]),buffer=new Uint8Array(bytes.length);
  for(let i=0;i<bytes.length;i++)buffer[i]=bytes.charCodeAt(i);
  pages.push(buffer);
  // Keep the tap responsive on very large trips. Browser print can paginate them.
  if(pages.length>16||performance.now()-start>900)throw Error('Use paginated print');
 }
 function heading(date){
  ctx.fillStyle='#e7f2f1';ctx.fillRect(margin,y,right-margin,28);
  draw(date,margin+8,y+5,14,accent,true);
  y+=30;
 }
 try{
  begin();
  if(notice){
   ctx.font=font(12);
   for(const line of wrap(ctx,notice,right-margin)){draw(line,margin,y,12,muted);y+=17;}
   y+=8;
  }
  for(const day of days){
   let needsHeading=true;
   for(const row of day.rows){
    ctx.font=font(12);
    const times=wrap(ctx,row.when,column-margin-18);
    ctx.font=font(13,true);
    const names=wrap(ctx,row.title,right-column-8);
    ctx.font=font(12);
    const places=row.where?wrap(ctx,row.where,right-column-8):[];
    const lines=Math.max(times.length,names.length+places.length);
    // Keep an entry with its date. Split only if longer than a full page.
    if(y+Math.min(lines*18+16,bottom-94)+(needsHeading?30:0)>bottom){
     finish();begin();needsHeading=true;
    }
    if(needsHeading){heading(day.date);needsHeading=false;}
    y+=7;
    for(let i=0;i<lines;i++){
     if(y+18>bottom){finish();begin();heading(day.date);y+=7;}
     if(times[i])draw(times[i],margin+8,y+1,12,accent);
     if(names[i])draw(names[i],column,y,13,ink,true);
     else if(places[i-names.length])draw(places[i-names.length],column,y,12,muted);
     y+=18;
    }
    y+=7;
    ctx.fillStyle='#d9e3e3';ctx.fillRect(margin,y,right-margin,0.5);
   }
   y+=10;
  }
  finish();
  return pages;
 }finally{page.width=page.height=0;}
}

// A4 pages with a single JPEG stream each. User content never enters PDF syntax.
export function itineraryPdf(route){
 const images=renderPages(route);
 const parts=[],offsets=[0];
 let size=0;
 const append=data=>{parts.push(data);size+=data.length;};
 function object(id,body,bytes){
  offsets[id]=size;
  append(id+' 0 obj\n'+body+'\n');
  if(bytes){append('stream\n');append(bytes);append('\nendstream\n');}
  append('endobj\n');
 }
 append('%PDF-1.4\n');
 object(1,'<< /Type /Catalog /Pages 2 0 R >>');
 object(2,'<< /Type /Pages /Count '+images.length+' /Kids ['+images.map((_,i)=>(4+i*2)+' 0 R').join(' ')+'] >>');
 const paint='q '+width+' 0 0 '+height+' 0 0 cm /PageImage Do Q';
 object(3,'<< /Length '+paint.length+' >>',paint);
 images.forEach((image,i)=>{
  const id=4+i*2;
  object(id,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+width+' '+height+'] /Resources << /XObject << /PageImage '+(id+1)+' 0 R >> >> /Contents 3 0 R >>');
  object(id+1,'<< /Type /XObject /Subtype /Image /Width '+width*scale+' /Height '+height*scale+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+image.length+' >>',image);
 });
 const start=size;
 append('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
 for(const offset of offsets.slice(1))append(String(offset).padStart(10,'0')+' 00000 n \n');
 append('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n');
 return new File(parts,'Рабочий маршрут.pdf',{type:'application/pdf'});
}
