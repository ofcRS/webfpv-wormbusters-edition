/*
 * dom.js: the two helpers every menu screen shares.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/* el('button', { className: 'x', onclick }, 'text', child, ...) */
export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/* A hidden full-window screen holding one panel; .open shows it. */
export function makeScreen(container, title, ...children) {
  const panel = el('div', { className: 'panel' }, el('h1', {}, title), ...children);
  const screen = el('div', { className: 'screen' }, panel);
  container.appendChild(screen);
  return {
    panel,
    show() { screen.classList.add('open'); },
    hide() { screen.classList.remove('open'); },
  };
}
