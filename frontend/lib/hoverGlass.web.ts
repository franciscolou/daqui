// Hover "liquid glass" de tudo que é clicável na web — complementa a película
// global de hover de globalStyles.web.ts (div[tabindex="0"]::after), que
// continua sendo o tom de fundo e o fallback sem JS.
//
// O elemento sob o mouse ganha `data-hover-glass` e, a partir daí:
// - a película vira vidro: `backdrop-filter` com a mesma lente do
//   GlassBackdrop (liquidGlassCore), só que numa faixa estreita da borda —
//   o vidro fica POR CIMA do próprio conteúdo, então a distorção é só
//   transitória: ao entrar, refração e ondulação começam fortes e assentam
//   em zero numa mola (o vidro "escorre" pra forma do botão) — parado em
//   cima, texto/foto ficam nítidos. A ondulação mexe só na forma da lente
//   (borda), nunca no miolo, senão o conteúdo embaixo treme. O filtro fica
//   ligado (neutro) enquanto o mouse está em cima: tirá-lo ao assentar fazia
//   o texto trocar de antisserrilhado (cinza com backdrop-filter, subpixel
//   sem) uns 300ms depois de entrar — um "tremido" visível;
// - aro com um fio de luz do lado do cursor + eco oposto e um véu diagonal
//   (::before / ::after, CSS em globalStyles.web.ts; cores em
//   Colors.glass.hover*);
// - pressionado: estufa como gel (crescimento limitado em px, pra linha de
//   lista larga quase não mudar), refrata mais e chacoalha; arrastando com o
//   botão apertado segue o ponteiro um pouco (elástico com teto); solta com
//   overshoot.
//
// Um só filtro SVG pra todos: só um elemento fica "ativo" por vez (o mapa da
// forma é trocado ao trocar de elemento, com cache por tamanho/raio). O que
// sai só apaga o aro por transição CSS.
//
// Elementos sem a película global (regras `...-no-hover` em
// globalStyles.web.ts, ::after com display:none) ficam de fora sozinhos, e
// também os que têm outros clicáveis dentro (ver NESTED_INTERACTIVE).
// Quem tem `-plain-hover` no id mantém a película comum, só sem a lente
// (links de texto pequenos, ex.: "Remover voto"/"Alterar voto" da enquete).
//
// Dentro de um container que já faz o próprio gel (`data-glass-gel`: card
// com GlassBackdrop, switch líquido) o elemento não estufa nem segue o
// ponteiro — o container já deforma, e um item que preenche o card (menu de
// uma opção só) vazava pra fora dele.

import {
  HOVER_GLASS_BEZEL,
  HOVER_GLASS_DISPERSION,
  HOVER_GLASS_DRAG_MAX_PX,
  HOVER_GLASS_FADE_MS,
  HOVER_GLASS_PRESS_GROW_PX,
  HOVER_GLASS_PRESS_MAX_SCALE,
  HOVER_GLASS_REFRACTION,
  HOVER_GLASS_REFRACTION_APPEAR,
  HOVER_GLASS_REFRACTION_PRESS,
  HOVER_GLASS_WOBBLE_APPEAR,
  HOVER_GLASS_WOBBLE_PRESS,
} from '../constants/config';
import {
  createLiquidFilter,
  displacementMap,
  GEL_CONTAINER_ATTR,
  htmlZoom,
  reducedMotion,
  rubberBand,
  sizeLiquidFilter,
  Spring,
  supportsSvgBackdrop,
  svgDefs,
} from './liquidGlassCore';

const SELECTOR = 'div[tabindex="0"]';
const NESTED_INTERACTIVE = 'div[tabindex="0"], input, textarea, select, button, a[href]';
const ATTR = 'data-hover-glass';
// Elementos enormes (um card de post inteiro clicável) não ganham lente —
// gerar o mapa custaria demais e a borda fica longe de tudo mesmo.
const MAX_MAP_AREA = 900 * 700;
const MAP_CACHE_LIMIT = 60;

function init() {
  let liquid: ReturnType<typeof createLiquidFilter> | null = null;
  const maps = new Map<string, string>();

  let active: HTMLElement | null = null;
  let leaving = false;
  let hasLens = false;
  // false dentro de um container com gel próprio (ver topo).
  let gel = true;
  let width = 0;
  let height = 0;
  let pressed: { x: number; y: number; zoom: number } | null = null;

  const refraction = new Spring(HOVER_GLASS_REFRACTION);
  const wobble = new Spring(0);
  const scale = new Spring(1);
  const tx = new Spring(0);
  const ty = new Spring(0);
  const springs = [refraction, wobble, scale, tx, ty];
  let phase = 0;
  let frame = 0;
  let last = 0;

  const radiusOf = (el: HTMLElement) => {
    const r = getComputedStyle(el).borderTopLeftRadius;
    const v = parseFloat(r) || 0;
    return r.endsWith('%') ? (v / 100) * Math.min(width, height) : v;
  };

  const mapFor = (r: number) => {
    const key = `${width}x${height}r${Math.round(r)}`;
    let map = maps.get(key);
    if (!map) {
      map = displacementMap(width, height, r, HOVER_GLASS_BEZEL, 0);
      if (maps.size >= MAP_CACHE_LIMIT) maps.delete(maps.keys().next().value as string);
      maps.set(key, map);
    }
    return map;
  };

  const backdropValue = () =>
    // O brightness varia (imperceptível) com a refração só pra invalidar o
    // backdrop a cada quadro — mudar atributos do filtro SVG sozinho não
    // repinta. Sem saturate/brightness de verdade: o filtro sai ao deixar o
    // elemento e qualquer ajuste de cor viraria um "piscar" nessa hora.
    `url(#${liquid!.id}) brightness(${(1 + Math.abs(refraction.value) * 1e-5 + Math.abs(wobble.value) * 1e-6).toFixed(7)})`;

  const clearMotion = (el: HTMLElement) => {
    el.style.removeProperty('scale');
    el.style.removeProperty('translate');
    el.style.removeProperty('--hg-backdrop');
  };

  const release = (el: HTMLElement) => {
    clearMotion(el);
    el.setAttribute(ATTR, 'off');
    setTimeout(() => {
      if (el !== active && el.getAttribute(ATTR) === 'off') el.removeAttribute(ATTR);
    }, HOVER_GLASS_FADE_MS + 40);
  };

  const render = () => {
    if (!active) return;
    if (hasLens && liquid && !leaving) {
      for (const d of liquid.displacements) d.el.setAttribute('scale', (refraction.value * d.k).toFixed(2));
      const w = Math.abs(wobble.value);
      liquid.wobbleMap.setAttribute('scale', w.toFixed(2));
      if (w > 0.05) {
        phase += 0.06;
        liquid.noise.setAttribute(
          'baseFrequency',
          `${(0.03 + 0.008 * Math.sin(phase)).toFixed(4)} ${(0.05 + 0.01 * Math.cos(phase * 0.8)).toFixed(4)}`,
        );
      }
      // Assentado o valor não muda mais (nada repinta), mas o filtro segue
      // ligado — ver topo.
      active.style.setProperty('--hg-backdrop', backdropValue());
    }
    const s = scale.value;
    if (Math.abs(s - 1) > 0.0002) active.style.setProperty('scale', s.toFixed(4));
    else active.style.removeProperty('scale');
    if (Math.abs(tx.value) > 0.01 || Math.abs(ty.value) > 0.01)
      active.style.setProperty('translate', `${tx.value.toFixed(2)}px ${ty.value.toFixed(2)}px`);
    else active.style.removeProperty('translate');
  };

  const tick = (now: number) => {
    const dt = Math.min(0.032, last ? (now - last) / 1000 : 1 / 60);
    last = now;
    if (active && !active.isConnected) {
      active = null;
      pressed = null;
    }
    for (const sp of springs) sp.step(dt);
    render();
    if (springs.every((sp) => sp.settled)) {
      springs.forEach((sp) => sp.snap());
      render();
      frame = 0;
      last = 0;
      if (leaving && active) {
        release(active);
        active = null;
        leaving = false;
      }
      return;
    }
    frame = requestAnimationFrame(tick);
  };
  const kick = () => {
    if (reducedMotion) {
      springs.forEach((sp) => sp.snap());
      render();
      if (leaving && active) {
        release(active);
        active = null;
        leaving = false;
      }
      return;
    }
    if (!frame) frame = requestAnimationFrame(tick);
  };

  const activate = (el: HTMLElement) => {
    if (active === el) {
      if (leaving) {
        leaving = false;
        el.setAttribute(ATTR, 'on');
      }
      return;
    }
    if (active) release(active);
    active = null;
    leaving = false;
    if (getComputedStyle(el, '::after').display === 'none') return;
    if (el.id.includes('-plain-hover')) return;
    // Container de outras coisas clicáveis (card de diálogo, post inteiro
    // clicável com botões dentro): não é "um botão" — o vidro cobriria a
    // caixa toda. Fica só com a película de hover comum.
    if (el.querySelector(NESTED_INTERACTIVE)) return;

    active = el;
    gel = !el.closest(`[${GEL_CONTAINER_ATTR}]`);
    width = el.offsetWidth;
    height = el.offsetHeight;
    el.setAttribute(ATTR, 'on');
    hasLens = supportsSvgBackdrop && width > 0 && height > 0 && width * height <= MAX_MAP_AREA;
    if (hasLens) {
      if (!liquid) liquid = createLiquidFilter('daqui-hover-glass', 0.03, 0.05, HOVER_GLASS_DISPERSION, true);
      if (!liquid.filter.isConnected) svgDefs().appendChild(liquid.filter);
      sizeLiquidFilter(liquid.filter, liquid.feImage, width, height, mapFor(radiusOf(el)));
    }
    springs.forEach((sp) => sp.snap());
    refraction.value = HOVER_GLASS_REFRACTION_APPEAR;
    refraction.target = HOVER_GLASS_REFRACTION;
    wobble.value = HOVER_GLASS_WOBBLE_APPEAR;
    render();
    kick();
  };

  const leave = () => {
    if (!active || pressed) return;
    // Deixa a mola terminar (ex.: overshoot de um toque) antes de soltar.
    leaving = true;
    active.setAttribute(ATTR, 'off');
    active.style.removeProperty('--hg-backdrop');
    kick();
  };

  const setLight = (e: PointerEvent) => {
    if (!active) return;
    const rect = active.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    active.style.setProperty('--gx', `${((e.clientX - rect.left) / rect.width) * active.offsetWidth}px`);
    active.style.setProperty('--gy', `${((e.clientY - rect.top) / rect.height) * active.offsetHeight}px`);
  };

  document.addEventListener(
    'pointerover',
    (e) => {
      if (e.pointerType !== 'mouse' || pressed) return;
      const el = (e.target as Element | null)?.closest?.(SELECTOR) as HTMLElement | null;
      // Painéis internos (app/admin, app/ads) ficam de fora — ver globalStyles.web.ts.
      if (el && !el.closest('[data-daqui-panel]')) {
        activate(el);
        setLight(e);
      } else leave();
    },
    true,
  );
  document.addEventListener(
    'pointerout',
    (e) => {
      if (e.pointerType === 'mouse' && !e.relatedTarget) leave();
    },
    true,
  );
  document.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse' || !active) return;
      setLight(e);
      if (pressed && gel) {
        tx.target = rubberBand((e.clientX - pressed.x) / pressed.zoom, HOVER_GLASS_DRAG_MAX_PX);
        ty.target = rubberBand((e.clientY - pressed.y) / pressed.zoom, HOVER_GLASS_DRAG_MAX_PX);
        kick();
      }
    },
    { capture: true, passive: true },
  );
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0 || !active || leaving) return;
      if (!active.contains(e.target as Node)) return;
      pressed = { x: e.clientX, y: e.clientY, zoom: htmlZoom() };
      if (gel) scale.target = Math.min(HOVER_GLASS_PRESS_MAX_SCALE, 1 + HOVER_GLASS_PRESS_GROW_PX / Math.max(width, height, 1));
      refraction.target = HOVER_GLASS_REFRACTION_PRESS;
      wobble.velocity += HOVER_GLASS_WOBBLE_PRESS * 18;
      kick();
    },
    true,
  );
  const up = () => {
    if (!pressed) return;
    pressed = null;
    scale.target = 1;
    tx.target = 0;
    ty.target = 0;
    refraction.target = HOVER_GLASS_REFRACTION;
    if (active && !active.matches(':hover')) leave();
    kick();
  };
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);
}

if (
  typeof window !== 'undefined' &&
  typeof document !== 'undefined' &&
  window.matchMedia?.('(hover: hover) and (pointer: fine)').matches
) {
  init();
}

export {};
