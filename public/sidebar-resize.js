import {watchGestureInterruption} from './swipe-gesture.js';

export function sidebarWidthDivider({ id, panelId, label }) {
  return `<div id="${id}" class="sidebar-divider sidebar-divider--width" role="separator" tabindex="0" aria-label="${label}" aria-orientation="vertical" aria-controls="${panelId}" aria-valuemin="80" aria-valuemax="150" aria-valuenow="100"></div>`;
}

export function sidebarHeightDivider({ id, panelId, label, min = 0, max = 100, value = min }) {
  return `<div id="${id}" class="sidebar-divider sidebar-divider--height" role="separator" tabindex="0" aria-label="${label}" aria-orientation="horizontal" aria-controls="${panelId}" aria-valuemin="${min}" aria-valuemax="${max}" aria-valuenow="${value}"></div>`;
}

function bindDivider(divider, { measure, apply, reset, coordinate, decrease, increase, onPull, onRelease }) {
  const minimum = Number(divider.getAttribute('aria-valuemin'));
  const maximum = Number(divider.getAttribute('aria-valuemax'));
  const controller = new AbortController();
  const listen = (type, handler) => divider.addEventListener(type, handler, { signal: controller.signal });
  let drag;

  function layout() {
    const measured = measure(maximum);
    const { size, unit, min = minimum, limit = maximum } = measured;
    const max = Math.max(0, limit);
    return { ...measured, unit, value: size / unit, min: Math.min(min, max), max };
  }

  function clamp(value, { min, max }) {
    return Math.max(min, Math.min(max, value));
  }

  listen('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || drag) return;
    // Let native pointer focus replace an existing keyboard focus ring.
    if (divider.matches(':focus-visible')) divider.blur();
    divider.setPointerCapture(event.pointerId);
    const bounds = layout();
    const initial = clamp(bounds.value, bounds);
    drag = { id: event.pointerId, start: event[coordinate], initial, applied: initial, bounds };
    drag.stopWatching = watchGestureInterruption(divider, interrupt);
    divider.dataset.dragging = '';
    onPull?.(0);
  });

  function applyPosition(position) {
    const { start, initial, bounds } = drag;
    const value = initial + (position - start) / bounds.unit;
    const next = clamp(value, bounds);
    if (next !== drag.applied) {
      apply(next, bounds);
      drag.applied = next;
    }
    return Math.max(0, (bounds.min - value) * bounds.unit);
  }

  listen('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const distance = applyPosition(event[coordinate]);
    onPull?.(distance);
  });

  function endDrag() {
    const { id, stopWatching } = drag;
    stopWatching?.();
    drag = undefined;
    delete divider.dataset.dragging;
    if (divider.hasPointerCapture(id)) divider.releasePointerCapture(id);
  }

  listen('pointerup', event => {
    if (drag?.id !== event.pointerId) return;
    // On touch, commit the position painted by pointermove. A lift is not
    // another resize and must not cross a dismissal threshold by itself.
    const distance = event.pointerType === 'touch' ? 0 : applyPosition(event[coordinate]);
    endDrag();
    onRelease?.(distance);
  });

  function interrupt() {
    if (!drag) return;
    endDrag();
    onRelease?.(0);
  }
  const cancel = event => {
    if (drag?.id === event.pointerId) interrupt();
  };
  listen('pointercancel', cancel);
  listen('lostpointercapture', cancel);

  listen('dblclick', reset);

  listen('keydown', event => {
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
    apply(clamp(targets[event.key], bounds), bounds);
  });

  const update = () => {
    if (!divider.offsetWidth) return;
    const bounds = layout();
    divider.setAttribute('aria-valuemin', bounds.min);
    divider.setAttribute('aria-valuemax', Math.round(bounds.max));
    divider.setAttribute('aria-valuenow', Math.round(clamp(bounds.value, bounds)));
  };
  function dispose() {
    controller.abort();
    if (!drag) return;
    endDrag();
  }

  return { update, dispose };
}

export function installSidebarWidthResize({ panel, divider, widthOwner = panel }) {
  const workspace = panel.parentElement;
  const { update, dispose } = bindDivider(divider, {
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
  return () => { observer.disconnect(); dispose(); };
}

export function installSidebarHeightResize({ divider, measure, apply, reset, observe, onPull, onRelease }) {
  const { update, dispose } = bindDivider(divider, {
    measure, apply, reset, onPull, onRelease,
    coordinate: 'clientY',
    decrease: 'ArrowUp',
    increase: 'ArrowDown',
  });
  const observer = new ResizeObserver(update);
  for (const element of observe) observer.observe(element);
  return () => { observer.disconnect(); dispose(); };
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
