// DOM helpers. Data goes in as text nodes only; innerHTML is used for bundled icons alone.
type Child = Node | string | number | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, unknown> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    // Handlers are properties, so morph() can hand the fresh ones to a node it keeps.
    if (typeof v === 'function') Object.assign(el, { [k]: v });
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) {
    if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

export function icon(markup: string, cls = 'ico'): HTMLElement {
  const span = h('span', { class: cls, 'aria-hidden': 'true' });
  span.innerHTML = markup;
  return span;
}

const HANDLERS = ['onclick', 'onchange', 'oninput', 'onkeydown', 'onfocus', 'onblur', 'onmouseenter', 'onmouseleave', 'onsubmit', 'oncontextmenu'] as const;

/** What makes a new node "the same" as one already on screen. */
const identity = (n: Node) => n instanceof Element
  ? `${n.tagName} ${n.getAttribute('data-k') ?? n.getAttribute('data-keep') ?? n.getAttribute('data-scroll') ?? n.classList[0] ?? ''}`
  : n.nodeName;

/**
 * Brings the children of `old` in line with those of `next`, keeping the nodes that are already there,
 * so pictures do not blink and focus, scroll and an open <select> survive. A `data-keep` node is left
 * as it is while its key stays the same. A handler must not close over an element of its own render.
 */
export function morph(old: Node, next: Node): void {
  const wanted = [...next.childNodes]; // new ones move out of `next` as they are inserted
  wanted.forEach((fresh, i) => {
    const id = identity(fresh);
    let kept: ChildNode | undefined;
    for (let j = i; j < old.childNodes.length && !kept; j++) if (identity(old.childNodes[j]) === id) kept = old.childNodes[j];
    if (!kept) { old.insertBefore(fresh, old.childNodes[i] ?? null); return; }
    if (kept !== old.childNodes[i]) old.insertBefore(kept, old.childNodes[i]);
    patch(kept, fresh);
  });
  while (old.childNodes.length > wanted.length) old.lastChild!.remove();
}

function patch(old: ChildNode, next: ChildNode): void {
  if (!(old instanceof HTMLElement && next instanceof HTMLElement)) {
    // Text, or an SVG inside an icon.
    if (old instanceof Element) { if (!old.isEqualNode(next)) old.replaceWith(next.cloneNode(true)); }
    else if (old.nodeValue !== next.nodeValue) old.nodeValue = next.nodeValue;
    return;
  }
  if (old.dataset.keep !== undefined && old.dataset.keep === next.dataset.keep) return;
  for (const { name } of [...old.attributes]) if (!next.hasAttribute(name)) old.removeAttribute(name);
  for (const { name, value } of [...next.attributes]) {
    if (old.getAttribute(name) === value) continue;
    if (name === 'style') old.style.cssText = next.style.cssText; // CSSOM: a CSP may refuse the attribute
    else old.setAttribute(name, value);
  }
  for (const k of HANDLERS) old[k] = next[k] as never;
  morph(old, next);
  if (old instanceof HTMLInputElement) {
    const from = next as HTMLInputElement;
    if (old.checked !== from.checked) old.checked = from.checked;
    if (old.value !== from.value) old.value = from.value;
  }
  if (old instanceof HTMLSelectElement && old.value !== (next as HTMLSelectElement).value) old.value = (next as HTMLSelectElement).value;
}
