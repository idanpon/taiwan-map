// Keep the sheet's controls fixed and the full title reachable in a short window.
export function fitSheetTitle(sheet){
 const header=sheet.querySelector('.ui-overlay-heading'),body=sheet.querySelector('.ui-overlay-body');
 const home=header.querySelector('.route-heading-copy')||header.firstElementChild;
 const title=home.querySelector('h2')||body.querySelector(':scope > h2');
 if(!title)return;
 const focused=title.contains(document.activeElement)?document.activeElement:null;
 const top=body.scrollTop;
 if(title.parentElement!==home)home.append(title);
 if(header.offsetHeight>sheet.clientHeight/2&&body.scrollHeight>body.clientHeight){
  body.prepend(title);
 }
 if(top)body.scrollTop=top;
 focused?.focus({preventScroll:true});
}
