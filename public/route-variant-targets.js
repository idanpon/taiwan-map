import {escapeHtml as esc} from './client-runtime.js';
import {routeIcon,routeRangeText} from './route-ui.js';

// Each row describes one option of the same decision, in tab order.
export function variantTargetList(options,selected,hint='Можно выбрать несколько.',{restore=false,create=null}={}){
 const action=restore?'Вернуть':'Добавить';
 const legend=restore?'В какие варианты вернуть':'В какие варианты добавить';
 const row=option=>{
  const {id,number,conflict,existing,draft,working,hint:detail}=option;
  const unavailable=Boolean(existing||conflict);
  const label=existing?'Вариант '+number+' · '+existing:
   conflict?'Вариант '+number+' занят':draft?'Вариант '+number+' · новый':action+' в вариант '+number;
  const title=label+(working?' · рабочий':'');
  const caption=draft?'Появится при сохранении':detail;
  const reason=conflict&&!existing?`<small><span class="route-target-range">${routeRangeText(conflict.range)}</span><span class="route-target-event" data-tooltip="${esc(conflict.title)}">${esc(conflict.title)}</span></small>`:
   caption?`<small><span class="route-target-event" data-tooltip="${esc(caption)}">${esc(caption)}</span></small>`:'';
  const copy=`<span class="route-target-copy"><strong>${esc(title)}</strong>${reason}</span>`;
  if(unavailable){
   return `<div class="route-choice" role="checkbox" aria-disabled="true" aria-checked="${Boolean(existing)}">${routeIcon(existing?'check':'lock')}${copy}</div>`;
  }
  return `<label class="route-choice"><input type="checkbox" name="target_option" value="${esc(id)}"${selected.has(id)?' checked':''}>${copy}</label>`;
 };
 let addition='';
 if(create){
  const actionRow=create.option?row(create.option):`<button type="button" class="ui-button ui-button--quiet route-button route-choice route-target-create-button"
   data-route-action="stage-target-option"${create.reason?' disabled':''}>${routeIcon('plus')}<span class="route-target-copy">
   <strong>Добавить вариант</strong><small>${esc(create.reason||'С этим пунктом')}</small></span></button>`;
  addition=`<div class="route-target-create">${actionRow}</div>`;
 }
 return `<fieldset class="route-choice-list route-target-list"><legend>${legend}</legend><p class="route-caption">${esc(hint)}</p>${options.map(row).join('')}${addition}</fieldset>`;
}
