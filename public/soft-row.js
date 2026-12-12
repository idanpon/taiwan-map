import {escapeHtml as esc} from './client-runtime.js';
// The caller supplies trusted icon/control markup; all user text is escaped here.
export function softRow({title,meta='',metaHtml='',icon='',tone='',iconTone='neutral',attributes='',action='',className=''}){
 const color=/^#[\da-f]{6}$/i.test(tone)?tone:null;
 return `<div class="ui-soft-row ${className}"><button type="button" class="ui-soft-row-main" ${attributes}><span class="ui-soft-row-icon${color?' ui-soft-row-icon--colored':''}" data-tone="${esc(iconTone)}" ${color?`style="--ui-row-icon-color:${color}"`:''} aria-hidden="true">${icon}</span><span class="ui-soft-row-text"><span class="ui-soft-row-title">${esc(title)}</span>${metaHtml||meta?`<span class="ui-soft-row-meta">${metaHtml||esc(meta)}</span>`:''}</span></button>${action}</div>`;
}
