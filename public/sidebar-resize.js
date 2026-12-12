export function sidebarWidthDivider({ id, panelId, label }) {
  return `<div id="${id}" class="sidebar-divider sidebar-divider--width" role="separator" tabindex="0" aria-label="${label}" aria-orientation="vertical" aria-controls="${panelId}" aria-valuemin="80" aria-valuemax="150" aria-valuenow="100"></div>`;
}

export function sidebarHeightDivider({ id, panelId, label, min = 0, max = 100, value = min }) {
  return `<div id="${id}" class="sidebar-divider sidebar-divider--height" role="separator" tabindex="0" aria-label="${label}" aria-orientation="horizontal" aria-controls="${panelId}" aria-valuemin="${min}" aria-valuemax="${max}" aria-valuenow="${value}"></div>`;
}

function bindDivider(divider, { measure, apply, reset, coordinate, decrease, increase, onBelowMinimum }) {
  const minimum = Number(divider.getAttribute('aria-valuemin'));
  const maximum = Number(divider.getAttribute('aria-valuemax'));
  let drag;

  function layout() {
    const { size, unit, min = minimum, limit = maximum } = measure(maximum);
    const max = Math.max(0, limit);
    return { unit, value: size / unit, min: Math.min(min, max), max };
  }

  function clamp(value, { min, max }) {
    return Math.max(min, Math.min(max, value));
  }

  divider.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || drag) return;
    // Let native pointer focus replace an existing keyboard focus ring.
    if (divider.matches(':focus-visible')) divider.blur();
    divider.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, start: event[coordinate], ...layout() };
    divider.dataset.dragging = '';
  });

  divider.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const value = drag.value + (event[coordinate] - drag.start) / drag.unit;
    apply(clamp(value, drag));
  });

  if (onBelowMinimum) divider.addEventListener('pointerup', event => {
    if (drag?.id !== event.pointerId) return;
    const distance = (drag.min - drag.value) * drag.unit - (event[coordinate] - drag.start);
    if (distance > 0) onBelowMinimum(distance);
  });

  divider.addEventListener('lostpointercapture', event => {
    if (drag?.id !== event.pointerId) return;
    drag = undefined;
    delete divider.dataset.dragging;
  });

  divider.addEventListener('dblclick', reset);

  divider.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      reset();
      return;
    }
    const bounds = layout();
    const { value, min, max } = bounds;
    const step = 16 / bounds.unit;
    const targets = { [decrease]: value - step, [increase]: value + step, Home: min, End: max };
    if (!Object.hasOwn(targets, event.key)) return;
    event.preventDefault();
    apply(clamp(targets[event.key], bounds));
  });

  return () => {
    if (!divider.offsetWidth) return;
    const bounds = layout();
    divider.setAttribute('aria-valuemin', bounds.min);
    divider.setAttribute('aria-valuemax', Math.round(bounds.max));
    divider.setAttribute('aria-valuenow', Math.round(clamp(bounds.value, bounds)));
  };
}

export function installSidebarWidthResize({ panel, divider, widthOwner = panel }) {
  const workspace = panel.parentElement;
  const update = bindDivider(divider, {
    measure: () => {
      const style = getComputedStyle(panel);
      const base = parseFloat(style.getPropertyValue('--sidebar-base-width'));
      const extra = parseFloat(style.getPropertyValue('--sidebar-extra-width')) || 0;
      const unit = (base + extra) / 100;
      const limit = style.maxWidth.endsWith('%')
        ? workspace.clientWidth * parseFloat(style.maxWidth) / 100 / unit
        : undefined;
      return { size: panel.offsetWidth, unit, limit };
    },
    apply: value => widthOwner.style.setProperty('--sidebar-width-factor', value / 100),
    reset: () => widthOwner.style.removeProperty('--sidebar-width-factor'),
    coordinate: 'clientX',
    decrease: 'ArrowLeft',
    increase: 'ArrowRight',
  });
  const observer = new ResizeObserver(update);
  observer.observe(panel);
  observer.observe(workspace);
  return () => observer.disconnect();
}

export function installSidebarHeightResize({ divider, measure, apply, reset, observe, onBelowMinimum }) {
  const update = bindDivider(divider, {
    measure, apply, reset, onBelowMinimum,
    coordinate: 'clientY',
    decrease: 'ArrowUp',
    increase: 'ArrowDown',
  });
  const observer = new ResizeObserver(update);
  for (const element of observe) observer.observe(element);
  return () => observer.disconnect();
}

export function installSidebarResize({ panel, filters, list, heading, footer, widthDivider, heightDivider }) {
  installSidebarWidthResize({ panel, divider: widthDivider });
  installSidebarHeightResize({
    divider: heightDivider,
    measure: maximum => {
      const unit = panel.clientHeight / 100;
      const listReserve = parseFloat(getComputedStyle(list).minHeight);
      const roomForFilters = panel.clientHeight - heading.offsetHeight - footer.offsetHeight - listReserve;
      return { size: filters.offsetHeight, unit, limit: Math.min(maximum, Math.floor(roomForFilters / unit)) };
    },
    apply: value => panel.style.setProperty('--sidebar-filter-size', `${value}%`),
    reset: () => panel.style.removeProperty('--sidebar-filter-size'),
    observe: [panel, filters, heading, footer],
  });
}
