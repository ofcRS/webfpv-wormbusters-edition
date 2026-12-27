/*
 * paper.js: as much of a page as the paper screens need to be built under
 * `bun test`, and what a player would read on it. For tests/words.test.js.
 *
 *   openPage() -> container     puts document and window in place. They stay:
 *                               what the screens listen with is never let go, and
 *                               a later change of language still finds a page
 *   readable(node) -> string    the text that can be seen: nothing hidden, and
 *                               of what is folded only its label
 *   find(node, className) -> [node]
 *   wordsIn(text) -> number     what has a letter in it is a word
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

class Node {
  constructor(tag) {
    Object.assign(this, { tagName: tag, childNodes: [], parentElement: null, hidden: false, className: '', attributes: {}, heard: {}, style: { setProperty() {}, removeProperty() {} } });
  }

  get classList() {
    const all = () => this.className.split(' ').filter(Boolean);
    const set = (list) => { this.className = [...new Set(list)].join(' '); };
    return {
      add: (...names) => set([...all(), ...names]),
      remove: (...names) => set(all().filter((c) => !names.includes(c))),
      contains: (name) => all().includes(name),
      toggle: (name, on = !all().includes(name)) => set(on ? [...all(), name] : all().filter((c) => c !== name)),
    };
  }

  get children() { return this.childNodes.filter((c) => c instanceof Node); }
  get firstElementChild() { return this.children[0] ?? null; }
  get lastElementChild() { return this.children.at(-1) ?? null; }
  get textContent() { return this.childNodes.map((c) => (c instanceof Node ? c.textContent : c.data)).join(''); }
  set textContent(text) { this.childNodes = text === '' ? [] : [{ data: String(text) }]; }
  append(...nodes) {
    for (const node of nodes) {
      if (node instanceof Node) node.parentElement = this;
      this.childNodes.push(typeof node === 'object' ? node : { data: String(node) });
    }
  }
  appendChild(node) { this.append(node); return node; }
  replaceChildren(...nodes) { this.childNodes = []; this.append(...nodes); }
  remove() { if (this.parentElement) this.parentElement.childNodes = this.parentElement.childNodes.filter((c) => c !== this); }
  contains(node) { return node === this || this.children.some((c) => c.contains(node)); }
  matches(selector) { return this.classList.contains(selector.slice(1)); }
  querySelectorAll(selector) { return find(this, selector.slice(1)); }
  setAttribute(name, value) { this.attributes[name] = value; }
  removeAttribute(name) { delete this.attributes[name]; }
  addEventListener(type, fn) { (this.heard[type] ??= []).push(fn); }
  fire(type, event = {}) { for (const fn of this.heard[type] ?? []) fn({ target: this, ...event }); }
  focus() { document.activeElement = this; }
  getContext() { return new Proxy({}, { get: () => () => new Proxy({}, { get: () => () => ({ addColorStop() {} }) }), set: () => true }); }
}

export function openPage() {
  const heard = {};
  globalThis.document = {
    activeElement: null, createElement: (tag) => new Node(tag), createElementNS: (_, tag) => new Node(tag), createTextNode: (data) => ({ data }), getElementById: () => null,
  };
  globalThis.window = {
    innerHeight: 900, devicePixelRatio: 1, matchMedia: () => ({ matches: false }), addEventListener: (type, fn) => { (heard[type] ??= []).push(fn); },
    fire: (type, event) => { for (const fn of heard[type] ?? []) fn(event); },
  };
  globalThis.MutationObserver = class { observe() {} };
  return new Node('div');
}

export const find = (node, name) => [...(node.classList.contains(name) ? [node] : []), ...node.children.flatMap((c) => find(c, name))];

export function readable(node) {
  if (!(node instanceof Node)) return node.data;
  if (node.hidden || node.classList.contains('unseen')) return '';
  const folded = node.tagName === 'details' && !node.open;
  return (folded ? node.children.filter((c) => c.tagName === 'summary') : node.childNodes).map(readable).join(' ');
}

export const wordsIn = (text) => text.split(/\s+/).filter((w) => /\p{L}/u.test(w)).length;
