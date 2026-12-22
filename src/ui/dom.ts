// A small element builder. Text is always set as a text node: a stranger's words never become markup.
import { TYPE_ICON_PATHS } from '../view/type-icons';

type Child = Node | string | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | boolean | undefined> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k === 'class') el.className = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(typeof c === 'string' ? document.createTextNode(c) : c);
  return el;
}

export function button(text: string, onPress: (e: MouseEvent) => void, attrs: Record<string, string | boolean | undefined> = {}): HTMLButtonElement {
  const b = h('button', { type: 'button', ...attrs }, text);
  b.addEventListener('click', onPress);
  return b;
}

export function clear(el: Element): void {
  while (el.firstChild) el.firstChild.remove();
}

/** A type slug as a word: `location` gives "Location". */
export function typeName(type: string | null): string {
  if (!type) return 'Unknown type';
  return type.charAt(0).toUpperCase() + type.slice(1).toLowerCase();
}

export function isPhone(): boolean {
  return window.matchMedia('(max-width: 640px)').matches || window.matchMedia('(pointer: coarse)').matches;
}

/**
 * The way back, in the house's look (the dashboard's back press): an arrow, then the name of where
 * it goes. The arrow is drawing, hidden from a screen reader, which hears "Back to" and the name, so
 * the name a person sees stays inside the name it is called by.
 */
export function backWords(name: string | null): Node[] {
  return [
    h('span', { class: 'back-arrow', 'aria-hidden': 'true' }, '←'),
    name ? h('span', { class: 'sr-only' }, 'Back to ') : null,
    h('span', { class: 'back-name' }, name ?? 'Back'),
  ].filter((n): n is HTMLSpanElement => !!n);
}

/** A back press (a button): the house's back control, for a way back that is the history's. A name not known: "Back". */
export function backButton(name: string | null, onPress: () => void, cls = 'back'): HTMLButtonElement {
  const b = h('button', { type: 'button', class: `${cls} back-to`, title: name ?? undefined }, ...backWords(name));
  b.addEventListener('click', onPress);
  return b;
}

const SVG = 'http://www.w3.org/2000/svg';

/**
 * A type's icon, the house's own (the glyph the SDK's ELEMENT_ICONS names, as Atlas shows it, held
 * here as paths in `view/type-icons.ts`): drawing only, hidden from a screen reader, which reads the
 * type's name beside it. Null for a type with no icon.
 */
export function typeIcon(type: string): SVGSVGElement | null {
  const d = TYPE_ICON_PATHS[type];
  if (!d) return null;
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'type-icon');
  svg.setAttribute('viewBox', '0 -960 960 960');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}
