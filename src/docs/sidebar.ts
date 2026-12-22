import { createElement } from 'react';
import { paint } from '../components/lib/paint.ts';
import { DocList, type NavDoc } from './DocsNav.tsx';

const sidebarEl = document.getElementById('sidebar')!;
const overlayEl = document.getElementById('sidebar-overlay')!;
const navToggleEl = document.getElementById('nav-toggle')!;

export function closeSidebar() {
  sidebarEl.classList.remove('open');
  overlayEl.classList.remove('visible');
}

let repaint: (active: string) => void = () => {};

export function setActiveDoc(filename: string) {
  repaint(filename);
}

export function initSidebar(docs: NavDoc[], onDocSelect: (file: string) => void) {
  const itemsEl = document.getElementById('sidebar-items')!;
  repaint = active => paint(itemsEl, createElement(DocList, { docs, active, onSelect: onDocSelect }));
  repaint('');

  navToggleEl.addEventListener('click', () => {
    const open = sidebarEl.classList.toggle('open');
    overlayEl.classList.toggle('visible', open);
  });
  overlayEl.addEventListener('click', closeSidebar);
}
