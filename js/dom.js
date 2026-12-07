// Safe DOM construction helpers. All text goes through textContent / text nodes;
// there is deliberately no innerHTML path, so user data can never become markup.

const PROPERTY_KEYS = new Set(['checked', 'disabled', 'selected', 'hidden', 'readOnly', 'required', 'multiple', 'open']);
const SVG_NS = 'http://www.w3.org/2000/svg';

function appendChildren(parent, children) {
  for (const child of children) {
    if (child == null || child === false || child === true) continue;
    if (Array.isArray(child)) appendChildren(parent, child);
    else if (child instanceof Node) parent.append(child);
    else parent.append(document.createTextNode(String(child)));
  }
}

/** Like Element.append, but flattens arrays and skips null/false (native append would insert "null"). */
export function append(parent, ...children) {
  appendChildren(parent, children);
  return parent;
}

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  let deferredValue;
  if (props) {
    for (const [key, val] of Object.entries(props)) {
      if (val == null || (val === false && !PROPERTY_KEYS.has(key))) continue;
      if (key === 'innerHTML' || key === 'outerHTML') throw new Error('innerHTML is not allowed');
      if (key === 'value') deferredValue = val;
      else if (key === 'class') el.className = Array.isArray(val) ? val.filter(Boolean).join(' ') : String(val);
      else if (key === 'text') el.textContent = String(val);
      else if (key === 'style') Object.assign(el.style, val);
      else if (key === 'dataset') Object.assign(el.dataset, val);
      else if (key.startsWith('on') && typeof val === 'function') el.addEventListener(key.slice(2).toLowerCase(), val);
      else if (PROPERTY_KEYS.has(key)) el[key] = Boolean(val);
      else el.setAttribute(key, val === true ? '' : String(val));
    }
  }
  appendChildren(el, children);
  if (deferredValue !== undefined) el.value = String(deferredValue);
  return el;
}

export function svg(tag, attrs, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [key, val] of Object.entries(attrs)) {
      if (val == null || val === false) continue;
      el.setAttribute(key, String(val));
    }
  }
  appendChildren(el, children);
  return el;
}

export const clear = (el) => el.replaceChildren();

export function field(label, control, hint) {
  return h('label', { class: 'field' },
    h('span', { class: 'field__label' }, label),
    control,
    hint ? h('span', { class: 'field__hint' }, hint) : null);
}

export function checkboxRow(input, label, hint) {
  return h('label', { class: 'check-row' }, input,
    h('span', { class: 'check-row__text' }, h('span', {}, label), hint ? h('span', { class: 'field__hint' }, hint) : null));
}

export function toast(message, { actionLabel, onAction, duration = 3500, variant = 'info', sticky = false } = {}) {
  const region = document.getElementById('toasts');
  if (!region) return () => {};
  let timer = null;
  const close = () => { clearTimeout(timer); item.remove(); };
  const item = h('div', { class: ['toast', `toast--${variant}`] },
    h('span', { class: 'toast__msg' }, message),
    actionLabel ? h('button', { type: 'button', class: 'toast__action', onclick: () => { close(); onAction?.(); } }, actionLabel) : null,
    h('button', { type: 'button', class: 'toast__close', 'aria-label': 'Dismiss notification', onclick: close }, '×'));
  region.append(item);
  while (region.children.length > 2) region.firstElementChild.remove();
  if (!sticky) timer = setTimeout(close, duration);
  return close;
}

let dialogSeq = 0;

/**
 * Modal dialog. Buttons: { label, value | () => value, variant, validate() }.
 * Resolves with the chosen button's value, or dismissValue on Escape.
 */
export function showDialog({ title, content, buttons = [{ label: 'OK', value: true, variant: 'primary' }], dismissValue = null }) {
  return new Promise((resolve) => {
    const titleId = `dialog-title-${++dialogSeq}`;
    let result = dismissValue;
    const dialog = h('dialog', { class: 'dialog', 'aria-labelledby': titleId });
    const actions = buttons.map((button) => h('button', {
      type: 'button',
      class: ['btn', `btn--${button.variant || 'ghost'}`],
      onclick: () => {
        if (button.validate && !button.validate()) return;
        result = typeof button.value === 'function' ? button.value() : button.value;
        dialog.close();
      },
    }, button.label));
    append(dialog,
      h('h2', { id: titleId, class: 'dialog__title' }, title),
      content ? h('div', { class: 'dialog__body' }, content) : null,
      h('div', { class: 'dialog__actions' }, actions),
    );
    dialog.addEventListener('close', () => { dialog.remove(); resolve(result); });
    document.body.append(dialog);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  });
}

export function confirmAction({ title, message, confirmLabel = 'Confirm', danger = false, requireText = null }) {
  let input = null;
  const content = [h('p', {}, message)];
  if (requireText) {
    input = h('input', { type: 'text', class: 'input', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' });
    content.push(field(`Type ${requireText} to confirm`, input));
  }
  return showDialog({
    title,
    content,
    dismissValue: false,
    buttons: [
      { label: 'Cancel', value: false },
      {
        label: confirmLabel,
        value: true,
        variant: danger ? 'danger' : 'primary',
        validate: () => {
          if (!input) return true;
          const ok = input.value.trim().toUpperCase() === requireText;
          input.setAttribute('aria-invalid', String(!ok));
          if (!ok) input.focus();
          return ok;
        },
      },
    ],
  });
}

export function progressBar(pct, label) {
  const fill = h('div', { class: 'progress__fill' });
  fill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  return h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(pct), 'aria-label': label }, fill);
}

export function setProgress(bar, pct) {
  const value = Math.max(0, Math.min(100, pct));
  bar.setAttribute('aria-valuenow', String(Math.round(value)));
  bar.firstElementChild.style.width = `${value}%`;
}
