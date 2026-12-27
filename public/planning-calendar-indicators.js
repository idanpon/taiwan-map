export function calendarDots(count){
 return `<span class="planning-day-dots" aria-hidden="true">${'<span></span>'.repeat(Math.min(3,count))}</span>`;
}

export const calendarNightHouse='<svg class="planning-day-house-small" viewBox="0 0 7 7" aria-hidden="true"><path d="M0 3.5 3.5 0 7 3.5H6V7H1V3.5Z" fill="currentColor" stroke="none"/></svg>';
