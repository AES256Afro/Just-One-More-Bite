export const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const last = new WeakMap<Element, string>();
/** Replaces content only when it changed, and puts keyboard focus and scroll back where they were. */
export function setHtml(el: HTMLElement, html: string): void {
  if (last.get(el) === html) return;
  last.set(el, html);
  const a = document.activeElement, key = a && el.contains(a) ? a.getAttribute('data-act') : null, top = el.scrollTop;
  el.innerHTML = html;
  el.scrollTop = top;
  if (key) el.querySelector<HTMLElement>(`[data-act="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}

/** One listener per root. Panels redraw while the game runs, so handlers on the buttons themselves would be lost mid-tap. */
export function onAct(el: HTMLElement, f: (act: string, arg: string) => void): void {
  el.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-act]');
    if (!b || b.disabled) return;
    const [act, arg = ''] = b.dataset.act!.split(':');
    f(act, arg);
  });
}
export const btn = (act: string, text: string, o: { on?: boolean; go?: boolean; off?: boolean; cls?: string; label?: string } = {}): string =>
  `<button data-act="${act}"${o.on === undefined ? '' : ` aria-pressed="${o.on}"`}${o.off ? ' disabled' : ''}${o.label ? ` aria-label="${esc(o.label)}"` : ''} class="${o.go ? 'go ' : ''}${o.cls ?? ''}">${text}</button>`;
