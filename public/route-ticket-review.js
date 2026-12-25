import {escapeHtml as esc} from './client-runtime.js';
import {actionButton, pill, pills, routeIcon} from './route-ui.js';

export function ticketFitReview({title, ticketWhen, answer='', remembered=false, ticketId, id, name='ticket-fit-'+id}){
 const choices=[['fits','Да, подходит'],['other','Билет на другое время']];
 const headingId=name+'-title';
 const hintId=name+'-hint',contextId=name+'-context';
 const summary=remembered?`<div data-ticket-fit-remembered>${pills([answer==='fits'?pill('Билет подходит','success','complete'):pill('Нужен билет','warning','ticket')])}</div>`:'';
 const display=`<div class="route-ticket-fit-answers" ${remembered?'hidden':''} role="radiogroup" aria-labelledby="${esc(headingId)} ${esc(contextId)}" aria-describedby="${esc(hintId)}">
     ${choices.map(([value,label])=>`<label><input type="radio" name="${esc(name)}" value="${value}" ${answer===value?'checked':''}><span>${label}</span></label>`).join('')}
    </div>`;
 return `<section class="route-ticket-fit${remembered?'':' route-issue'}" aria-labelledby="${esc(headingId)}">
  <strong id="${esc(headingId)}" class="route-issue-title">${routeIcon('ticket')}<span>${remembered?'Билет для этого времени уже проверен':'Подходит ли билет на новое время?'}</span></strong>
  <p class="route-ticket-fit-context" id="${esc(contextId)}"><span>${esc(title)}</span><span>${esc(ticketWhen)}</span></p>
  ${summary}${display}
  <p id="${esc(hintId)}" class="route-caption route-ticket-fit-hint" data-ticket-fit-hint role="status"></p>
  ${remembered?`<div class="route-actions route-ticket-fit-actions">${actionButton('recheck-ticket',ticketId,'Проверить снова','quiet','history')}</div>`:''}
 </section>`;
}

export function ticketUseSummary(changes){
 if(!changes.length)return '';
 return `<section class="route-section"><h3>Билеты и подготовка</h3><ul class="route-ticket-use-list">
  ${changes.map(({title,description,tone='neutral',symbol='ticket'})=>`<li>
    <span class="route-ticket-use-icon" data-tone="${esc(tone)}">${routeIcon(symbol)}</span>
    <span><strong>${esc(title)}</strong><small>${esc(description)}</small></span>
  </li>`).join('')}
 </ul></section>`;
}
