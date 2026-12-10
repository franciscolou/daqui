// Motor dos switches líquidos na web (GlassSegmented, GlassSwitch): um
// polegar que desliza entre posições ("slots") de um trilho.
//
// - Duas camadas na mesma posição: `thumb` (pílula sólida, atrás das opções)
//   e `lens` (vidro, por cima delas). Parado, só a pílula aparece. Enquanto
//   anda ou está pressionado o polegar "levanta" (`lift`): a pílula esmaece,
//   a lente surge com refração na borda + lupa no miolo (amplia o rótulo que
//   passa embaixo), cresce um pouco e estica no eixo do movimento conforme a
//   velocidade — ao assentar volta a ser a pílula.
// - Mouse: clicar numa opção desliza até ela (o clique em si é da opção);
//   arrastar (a partir de LIQUID_SLIDER_DRAG_THRESHOLD_PX) leva o polegar
//   junto com o ponteiro, elástico além das pontas, e ao soltar ele cai no
//   slot mais perto — o clique que o navegador dispara depois é engolido.
//
// Distorção da lente só por cima das opções e só transitória (mesmo motivo do
// hover em hoverGlass.web.ts: parado, o texto fica nítido).

import {
  LIQUID_SLIDER_BEZEL,
  LIQUID_SLIDER_DRAG_THRESHOLD_PX,
  LIQUID_SLIDER_EDGE_REFRACTION,
  LIQUID_SLIDER_MAGNIFY,
  LIQUID_SLIDER_OVERDRAG_PX,
  LIQUID_SLIDER_SPRING_DAMPING,
  LIQUID_SLIDER_SPRING_STIFFNESS,
  LIQUID_SLIDER_STRETCH_PX,
  LIQUID_SLIDER_STRETCH_SPEED,
  LIQUID_SLIDER_WOBBLE,
} from '../constants/config';
import {
  createLiquidFilter,
  GEL_CONTAINER_ATTR,
  htmlZoom,
  reducedMotion,
  rubberBand,
  sizeLiquidFilter,
  Spring,
  supportsSvgBackdrop,
  svgDefs,
} from './liquidGlassCore';

export type SliderSlot = { left: number; width: number };

export interface LiquidSliderOptions {
  track: HTMLElement;
  thumb: HTMLElement;
  lens: HTMLElement;
  // Posições possíveis, em px locais do trilho (sem zoom).
  slots: () => SliderSlot[];
  index: number;
  radius: number;
  onSelect: (index: number) => void;
  // 0..1: onde o polegar está entre o primeiro e o último slot (ex.: cor do
  // trilho do GlassSwitch acompanhando o arrasto).
  onProgress?: (p: number) => void;
  // Quanto o polegar cresce (px) levantado, em cada eixo.
  liftGrowX: number;
  liftGrowY: number;
  // Opacidade da pílula sólida com o polegar todo levantado.
  liftedThumbOpacity?: number;
  disabled?: () => boolean;
}

const MAP_BUCKET_PX = 4;

// Mapa da lente: lupa UNIFORME (deslocamento proporcional à distância do
// centro em px, igual nos dois eixos — o displacementMap genérico normaliza
// por eixo e, num polegar largo e baixo, esticava o texto na vertical) + uma
// dobra pequena na faixa da borda. Devolve também a escala do
// feDisplacementMap que dá esses px (o mapa é 8 bits em [-1, 1]).
function lensMap(w: number, h: number, radius: number) {
  const W = Math.max(1, Math.round(w));
  const H = Math.max(1, Math.round(h));
  const half = Math.max(W, H) / 2;
  const magPx = half * LIQUID_SLIDER_MAGNIFY;
  const scale = 2 * (magPx + LIQUID_SLIDER_EDGE_REFRACTION);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { map: '', scale: 0 };
  const img = ctx.createImageData(W, H);
  const r = Math.min(radius, W / 2, H / 2);
  const bezel = Math.max(2, Math.min(LIQUID_SLIDER_BEZEL, Math.min(W, H) * 0.3));
  const hx = W / 2 - r;
  const hy = H / 2 - r;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const px = x + 0.5 - W / 2;
      const py = y + 0.5 - H / 2;
      const qx = Math.abs(px) - hx;
      const qy = Math.abs(py) - hy;
      let dist: number;
      let nx: number;
      let ny: number;
      if (qx > 0 && qy > 0) {
        const len = Math.hypot(qx, qy) || 1;
        dist = r - len;
        nx = (qx / len) * Math.sign(px);
        ny = (qy / len) * Math.sign(py);
      } else if (qx > qy) {
        dist = r - qx;
        nx = Math.sign(px);
        ny = 0;
      } else {
        dist = r - qy;
        nx = 0;
        ny = Math.sign(py);
      }
      const t = dist < bezel ? 1 - Math.max(0, dist) / bezel : 0;
      const edge = t * t * LIQUID_SLIDER_EDGE_REFRACTION;
      // Amostra mais perto do centro = amplia.
      const dx = (-(px / half) * magPx - nx * edge) / (scale / 2);
      const dy = (-(py / half) * magPx - ny * edge) / (scale / 2);
      const i = (y * W + x) * 4;
      img.data[i] = Math.round(127.5 * (1 + Math.max(-1, Math.min(1, dx))));
      img.data[i + 1] = Math.round(127.5 * (1 + Math.max(-1, Math.min(1, dy))));
      img.data[i + 2] = 128;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return { map: canvas.toDataURL(), scale };
}
const MAP_CACHE_LIMIT = 30;
const CLICK_SWALLOW_MS = 400;
// Some com o hover/pressionado das opções enquanto arrasta (globalStyles.web.ts).
const DRAGGING_ATTR = 'data-slider-dragging';

export function attachLiquidSlider(o: LiquidSliderOptions) {
  const { track, thumb, lens } = o;
  track.setAttribute(GEL_CONTAINER_ATTR, '');

  const liquid = supportsSvgBackdrop ? createLiquidFilter('daqui-slider', 0.03, 0.05, 0, true) : null;
  if (liquid) svgDefs().appendChild(liquid.filter);
  const maps = new Map<string, { map: string; scale: number }>();
  const mapFor = (w: number, h: number) => {
    const bw = Math.max(MAP_BUCKET_PX, Math.round(w / MAP_BUCKET_PX) * MAP_BUCKET_PX);
    const key = `${bw}x${h}`;
    let map = maps.get(key);
    if (!map) {
      map = lensMap(bw, h, o.radius);
      if (maps.size >= MAP_CACHE_LIMIT) maps.delete(maps.keys().next().value as string);
      maps.set(key, map);
    }
    return map;
  };

  let index = o.index;
  const first = o.slots()[index] ?? { left: 0, width: 0 };
  const x = new Spring(first.left, first.left, LIQUID_SLIDER_SPRING_STIFFNESS, LIQUID_SLIDER_SPRING_DAMPING);
  const w = new Spring(first.width, first.width, LIQUID_SLIDER_SPRING_STIFFNESS, LIQUID_SLIDER_SPRING_DAMPING);
  const lift = new Spring(0);
  const wobble = new Spring(0);
  const springs = [x, w, lift, wobble];
  let phase = 0;

  let pressed: { x: number; zoom: number; grab: number; onThumb: boolean; dragging: boolean } | null = null;
  let swallowUntil = 0;

  const local = (e: PointerEvent) => {
    const rect = track.getBoundingClientRect();
    return rect.width ? ((e.clientX - rect.left) / rect.width) * track.offsetWidth : 0;
  };
  const nearest = (center: number) => {
    const slots = o.slots();
    let best = 0;
    slots.forEach((s, i) => {
      if (Math.abs(s.left + s.width / 2 - center) < Math.abs(slots[best].left + slots[best].width / 2 - center)) best = i;
    });
    return best;
  };
  const aim = (i: number) => {
    const s = o.slots()[i];
    if (!s) return;
    x.target = s.left;
    w.target = s.width;
  };

  const setLens = (lifted: number, width: number, height: number) => {
    if (!liquid || lifted < 0.02 || width < 2 || height < 2) {
      lens.style.removeProperty('backdrop-filter');
      lens.style.removeProperty('-webkit-backdrop-filter');
      return;
    }
    const { map, scale } = mapFor(width, height);
    sizeLiquidFilter(liquid.filter, liquid.feImage, width, height, map);
    for (const d of liquid.displacements) d.el.setAttribute('scale', (scale * lifted * d.k).toFixed(2));
    const wob = Math.abs(wobble.value);
    liquid.wobbleMap.setAttribute('scale', wob.toFixed(2));
    if (wob > 0.05) {
      phase += 0.06;
      liquid.noise.setAttribute(
        'baseFrequency',
        `${(0.03 + 0.008 * Math.sin(phase)).toFixed(4)} ${(0.05 + 0.01 * Math.cos(phase * 0.8)).toFixed(4)}`,
      );
    }
    // brightness ~1 variando só pra invalidar o backdrop a cada quadro.
    const value = `url(#${liquid.id}) brightness(${(1 + lifted * 1e-5 + wob * 1e-6 + x.value * 1e-7).toFixed(8)})`;
    lens.style.setProperty('backdrop-filter', value);
    lens.style.setProperty('-webkit-backdrop-filter', value);
  };

  const render = () => {
    const width = Math.max(0, w.value);
    const height = thumb.offsetHeight;
    const l = Math.max(0, Math.min(1, lift.value));
    const speed = Math.min(1, Math.abs(x.velocity) / LIQUID_SLIDER_STRETCH_SPEED);
    const growX = width ? 1 + (o.liftGrowX * lift.value) / width : 1;
    const growY = height ? 1 + (o.liftGrowY * lift.value) / height : 1;
    const sx = (width ? 1 + (speed * LIQUID_SLIDER_STRETCH_PX) / width : 1) * growX;
    const sy = (height ? 1 - (speed * LIQUID_SLIDER_STRETCH_PX * 0.5) / height : 1) * growY;
    for (const el of [thumb, lens]) {
      el.style.left = `${x.value.toFixed(2)}px`;
      el.style.width = `${width.toFixed(2)}px`;
      el.style.setProperty('scale', `${sx.toFixed(4)} ${sy.toFixed(4)}`);
    }
    thumb.style.opacity = (1 - (1 - (o.liftedThumbOpacity ?? 0.35)) * l).toFixed(3);
    lens.style.opacity = l.toFixed(3);
    setLens(l, width, height);
    if (o.onProgress) {
      const slots = o.slots();
      const a = slots[0];
      const b = slots[slots.length - 1];
      const span = b && a ? b.left - a.left : 0;
      o.onProgress(span ? Math.max(0, Math.min(1, (x.value - a.left) / span)) : 0);
    }
  };

  let frame = 0;
  let last = 0;
  const tick = (now: number) => {
    const dt = Math.min(0.032, last ? (now - last) / 1000 : 1 / 60);
    last = now;
    lift.target = pressed?.onThumb || pressed?.dragging || Math.abs(x.value - x.target) > 1.5 ? 1 : 0;
    for (const sp of springs) sp.step(dt);
    render();
    if (springs.every((sp) => sp.settled)) {
      springs.forEach((sp) => sp.snap());
      render();
      frame = 0;
      last = 0;
      return;
    }
    frame = requestAnimationFrame(tick);
  };
  const kick = () => {
    if (reducedMotion) {
      lift.target = 0;
      springs.forEach((sp) => sp.snap());
      render();
      return;
    }
    if (!frame) frame = requestAnimationFrame(tick);
  };

  const onDown = (e: PointerEvent) => {
    if (e.pointerType === 'touch' || e.button !== 0 || o.disabled?.()) return;
    const p = local(e);
    const onThumb = p >= x.value && p <= x.value + w.value;
    pressed = { x: e.clientX, zoom: htmlZoom(), grab: onThumb ? p - x.value : w.value / 2, onThumb, dragging: false };
    if (onThumb) wobble.velocity += LIQUID_SLIDER_WOBBLE * 18;
    kick();
  };
  const onMove = (e: PointerEvent) => {
    if (!pressed) return;
    if (!pressed.dragging) {
      if (Math.abs(e.clientX - pressed.x) / pressed.zoom < LIQUID_SLIDER_DRAG_THRESHOLD_PX) return;
      pressed.dragging = true;
      track.setAttribute(DRAGGING_ATTR, '');
      wobble.velocity += LIQUID_SLIDER_WOBBLE * 12;
    }
    e.preventDefault();
    const slots = o.slots();
    const near = slots[nearest(local(e) - pressed.grab + w.value / 2)];
    if (near) w.target = near.width;
    const min = slots[0]?.left ?? 0;
    const max = slots[slots.length - 1]?.left ?? 0;
    let left = local(e) - pressed.grab;
    if (left < min) left = min + rubberBand(left - min, LIQUID_SLIDER_OVERDRAG_PX);
    else if (left > max) left = max + rubberBand(left - max, LIQUID_SLIDER_OVERDRAG_PX);
    x.target = left;
    kick();
  };
  const onUp = () => {
    if (!pressed) return;
    const { dragging } = pressed;
    pressed = null;
    track.removeAttribute(DRAGGING_ATTR);
    if (dragging) {
      swallowUntil = performance.now() + CLICK_SWALLOW_MS;
      const i = nearest(x.target + w.target / 2);
      aim(i);
      if (i !== index) {
        index = i;
        o.onSelect(i);
      }
    }
    kick();
  };
  // O clique que vem depois de um arrasto não pode selecionar a opção onde o
  // ponteiro foi solto (quem decide é o slot mais perto do polegar).
  const onClick = (e: MouseEvent) => {
    if (performance.now() < swallowUntil) {
      swallowUntil = 0;
      e.stopPropagation();
      e.preventDefault();
    }
  };
  // Sem isso o navegador seleciona o texto dos rótulos durante o arrasto.
  const onSelectStart = (e: Event) => {
    if (pressed) e.preventDefault();
  };

  track.addEventListener('pointerdown', onDown);
  track.addEventListener('click', onClick, true);
  track.addEventListener('selectstart', onSelectStart);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);

  const ro =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          aim(index);
          if (!frame) {
            x.snap();
            w.snap();
          }
          render();
        })
      : null;
  ro?.observe(track);

  render();

  return {
    setIndex(i: number) {
      if (i === index && !pressed) return;
      index = i;
      if (pressed?.dragging) return;
      aim(i);
      kick();
    },
    destroy() {
      cancelAnimationFrame(frame);
      ro?.disconnect();
      liquid?.filter.remove();
      track.removeAttribute(GEL_CONTAINER_ATTR);
      track.removeEventListener('pointerdown', onDown);
      track.removeEventListener('click', onClick, true);
      track.removeEventListener('selectstart', onSelectStart);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    },
  };
}
