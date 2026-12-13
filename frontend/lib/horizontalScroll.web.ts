// Faixas que rolam na horizontal (filtro de categorias do perfil, campanhas
// em "Meus anúncios", chips em geral — qualquer ScrollView `horizontal`) com
// o mouse, na web:
//
// - roda do mouse em cima da faixa rola a FAIXA, não a página. Só a roda
//   "vertical" é convertida (trackpad que já manda deltaX segue nativo). Na
//   ponta da faixa (nada mais pra rolar naquele sentido) a roda não faz
//   nada — não "vaza" pra página;
// - segurar e arrastar pros lados também rola, com inércia ao soltar. Quem
//   arrastou além do limiar não "clica" no que estava embaixo (o onPress do
//   react-native-web sai do `click`, que é engolido aqui na captura).
//
// Instalado uma vez, globalmente (importado por globalStyles.web.ts), e
// detecta a faixa pelo CSS calculado — nenhuma tela precisa fazer nada.

import {
  HORIZONTAL_SCROLL_DRAG_THRESHOLD_PX,
  HORIZONTAL_SCROLL_INERTIA_DECAY,
  HORIZONTAL_SCROLL_WHEEL_SMOOTHING,
} from '../constants/config';
import { unzoom } from './webZoom';

const isScrollableX = (el: HTMLElement) => {
  if (el.scrollWidth <= el.clientWidth + 1) return false;
  const { overflowX } = getComputedStyle(el);
  return overflowX === 'auto' || overflowX === 'scroll';
};

// Elemento que rola na vertical também (lista com as duas direções) fica de
// fora: ali a roda tem dono óbvio.
const isScrollableY = (el: HTMLElement) => {
  if (el.scrollHeight <= el.clientHeight + 1) return false;
  const { overflowY } = getComputedStyle(el);
  return overflowY === 'auto' || overflowY === 'scroll';
};

function strip(target: EventTarget | null): HTMLElement | null {
  let el = target instanceof Element ? (target as HTMLElement) : null;
  // Painéis internos (app/admin, app/ads): tabelas largas rolam do jeito normal.
  if (el?.closest('[data-daqui-panel]')) return null;
  while (el && el !== document.body) {
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return null;
    if (isScrollableY(el)) return null;
    if (isScrollableX(el)) return el;
    el = el.parentElement;
  }
  return null;
}

const maxLeft = (el: HTMLElement) => el.scrollWidth - el.clientWidth;

// ── Roda: rolagem suave própria (scrollBy smooth reinicia a cada evento e
// perde distância) — acumula um alvo e aproxima dele a cada quadro.
const wheelAnim = new WeakMap<HTMLElement, { target: number; pos: number; frame: number }>();

function onWheel(e: WheelEvent) {
  if (e.ctrlKey || e.defaultPrevented) return;
  if (Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return; // já é horizontal
  const el = strip(e.target);
  if (!el) return;
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientWidth : 1;
  const delta = e.deltaY * unit;
  const state = wheelAnim.get(el);
  // Parte do alvo em andamento (roladas seguidas somam), ou de onde está.
  const from = state?.frame ? state.target : el.scrollLeft;
  // A roda em cima da faixa é sempre dela: na ponta, não faz nada (nem
  // rola a página).
  e.preventDefault();
  if ((delta < 0 && from <= 0) || (delta > 0 && from >= maxLeft(el) - 1)) return;
  const target = Math.max(0, Math.min(maxLeft(el), from + delta));
  const s = state ?? { target, pos: el.scrollLeft, frame: 0 };
  s.target = target;
  if (!s.frame) s.pos = el.scrollLeft;
  wheelAnim.set(el, s);
  if (s.frame) return;
  const step = () => {
    // Rolou por outro meio no meio (barra, arrasto): desiste.
    if (Math.abs(el.scrollLeft - s.pos) > 2) {
      s.frame = 0;
      return;
    }
    const diff = s.target - s.pos;
    if (Math.abs(diff) < 0.5) {
      el.scrollLeft = s.target;
      s.frame = 0;
      return;
    }
    s.pos += diff * HORIZONTAL_SCROLL_WHEEL_SMOOTHING;
    el.scrollLeft = s.pos;
    s.frame = requestAnimationFrame(step);
  };
  s.frame = requestAnimationFrame(step);
}

// ── Arrastar ──────────────────────────────────────────────────────────
let drag: {
  el: HTMLElement;
  pointerId: number;
  startX: number;
  startY: number;
  startLeft: number;
  active: boolean;
  lastX: number;
  lastT: number;
  velocity: number; // px de layout por ms
} | null = null;
let inertiaFrame = 0;
let swallowClick = false;

function onPointerDown(e: PointerEvent) {
  if (e.pointerType !== 'mouse' || e.button !== 0) return;
  const el = strip(e.target);
  if (!el) return;
  cancelAnimationFrame(inertiaFrame);
  const s = wheelAnim.get(el);
  if (s?.frame) {
    cancelAnimationFrame(s.frame);
    s.frame = 0;
  }
  drag = {
    el,
    pointerId: e.pointerId,
    startX: e.clientX,
    startY: e.clientY,
    startLeft: el.scrollLeft,
    active: false,
    lastX: e.clientX,
    lastT: e.timeStamp,
    velocity: 0,
  };
}

function onPointerMove(e: PointerEvent) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  const dx = unzoom(e.clientX - drag.startX);
  if (!drag.active) {
    const dy = unzoom(e.clientY - drag.startY);
    if (Math.abs(dx) < HORIZONTAL_SCROLL_DRAG_THRESHOLD_PX) return;
    if (Math.abs(dy) > Math.abs(dx)) {
      drag = null; // gesto vertical: não é com a faixa
      return;
    }
    drag.active = true;
    document.documentElement.style.cursor = 'grabbing';
    document.body.style.userSelect = 'none';
    window.getSelection?.()?.removeAllRanges();
  }
  e.preventDefault();
  drag.el.scrollLeft = drag.startLeft - dx;
  const dt = e.timeStamp - drag.lastT;
  if (dt > 0) {
    const v = unzoom(e.clientX - drag.lastX) / dt;
    drag.velocity = drag.velocity * 0.6 + v * 0.4; // suaviza o tranco do último evento
  }
  drag.lastX = e.clientX;
  drag.lastT = e.timeStamp;
}

function endDrag(e: PointerEvent) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  const { el, active } = drag;
  let velocity = drag.velocity;
  // Parou antes de soltar: sem inércia.
  if (e.timeStamp - drag.lastT > 80) velocity = 0;
  drag = null;
  if (!active) return;
  document.documentElement.style.cursor = '';
  document.body.style.userSelect = '';
  swallowClick = true;
  // O click (se vier) chega logo depois do pointerup; se não vier, solta.
  setTimeout(() => {
    swallowClick = false;
  }, 0);
  let last = performance.now();
  const glide = (now: number) => {
    const dt = Math.min(48, now - last);
    last = now;
    velocity *= Math.pow(HORIZONTAL_SCROLL_INERTIA_DECAY, dt / 16);
    if (Math.abs(velocity) < 0.02) return;
    const before = el.scrollLeft;
    el.scrollLeft = before - velocity * dt;
    if (el.scrollLeft === before) return; // bateu na ponta
    inertiaFrame = requestAnimationFrame(glide);
  };
  inertiaFrame = requestAnimationFrame(glide);
}

function onClick(e: MouseEvent) {
  if (!swallowClick) return;
  swallowClick = false;
  e.preventDefault();
  e.stopPropagation();
}

// Imagem/link arrastável nativo roubaria o gesto ("fantasma" da imagem).
function onDragStart(e: DragEvent) {
  if (strip(e.target)) e.preventDefault();
}

if (typeof window !== 'undefined' && !(window as any).__daquiHorizontalScroll) {
  (window as any).__daquiHorizontalScroll = true;
  window.addEventListener('wheel', onWheel, { passive: false, capture: true });
  window.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('pointermove', onPointerMove, { passive: false, capture: true });
  window.addEventListener('pointerup', endDrag, true);
  window.addEventListener('pointercancel', endDrag, true);
  window.addEventListener('click', onClick, true);
  window.addEventListener('dragstart', onDragStart, true);
}
