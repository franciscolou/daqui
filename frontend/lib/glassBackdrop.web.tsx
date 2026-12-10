// Web: o vidro "vivo". Camada absoluta atrás do conteúdo do card que:
//
// - refrata o que está atrás: `backdrop-filter: url(#filtro)` com um
//   feDisplacementMap cujo mapa é gerado no canvas a partir da forma do card
//   (lente forte na faixa da borda + lupa suave no miolo, como vidro grosso
//   curvo), com leve aberração cromática (R/G/B deslocados em escalas
//   diferentes). Antes da lente passa uma ondulação de turbulência — o
//   "líquido". Só o Chromium aplica filtro SVG em backdrop-filter — nos outros
//   fica o desfoque simples;
// - surge "derretido": refração e ondulação fortes + escala menor,
//   assentando numa mola;
// - reflexo especular discreto: um fio de luz no aro, mais forte do lado do
//   cursor (e um eco fraco do lado oposto, por onde a luz "sai");
// - ao pressionar cresce como gel, refrata mais e chacoalha; arrastando,
//   segue o ponteiro e estica em cada eixo como elástico (com teto), voltando
//   com overshoot ao soltar.
//
// A deformação vai nas propriedades CSS `scale`/`translate` do card (pai),
// que compõem com o `transform` que o próprio card já anima (ex.: ActionMenu)
// sem um sobrescrever o outro.

import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import {
  LIQUID_GLASS_APPEAR_SCALE,
  LIQUID_GLASS_BEZEL,
  LIQUID_GLASS_BLUR,
  LIQUID_GLASS_DISPERSION,
  LIQUID_GLASS_DRAG_MAX_PX,
  LIQUID_GLASS_DRAG_REF_PX,
  LIQUID_GLASS_DRAG_STRETCH,
  LIQUID_GLASS_MAGNIFY,
  LIQUID_GLASS_PRESS_SCALE,
  LIQUID_GLASS_REFRACTION,
  LIQUID_GLASS_REFRACTION_APPEAR,
  LIQUID_GLASS_REFRACTION_PRESS,
  LIQUID_GLASS_SPRING_DAMPING,
  LIQUID_GLASS_SPRING_STIFFNESS,
  LIQUID_GLASS_WOBBLE_APPEAR,
  LIQUID_GLASS_WOBBLE_PRESS,
} from '../constants/config';
import { useTheme } from './theme';

const SVG_NS = 'http://www.w3.org/2000/svg';
const supportsSvgBackdrop =
  typeof navigator !== 'undefined' &&
  /Chrome|Chromium|Edg\//.test(navigator.userAgent) &&
  !/Firefox/.test(navigator.userAgent);
const reducedMotion =
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

let seq = 0;
let defsRoot: SVGSVGElement | null = null;
function svgDefs(): SVGSVGElement {
  if (defsRoot && defsRoot.isConnected) return defsRoot;
  defsRoot = document.createElementNS(SVG_NS, 'svg');
  defsRoot.setAttribute('aria-hidden', 'true');
  defsRoot.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  document.body.appendChild(defsRoot);
  return defsRoot;
}

// Mapa de deslocamento de um retângulo arredondado (R = x, G = y; 0.5 = sem
// desvio). Duas parcelas, somadas e limitadas a 1:
// - lente da borda: na faixa junto ao contorno, empurra a amostragem pra
//   dentro, forte na borda e sumindo suave pro miolo (perfil de superfície
//   convexa — vidro grosso arredondado);
// - lupa do miolo: puxa de leve em direção ao centro, proporcional à
//   distância dele (o que está atrás aparece um pouco ampliado).
function displacementMap(w: number, h: number, radius: number): string {
  const W = Math.max(1, Math.round(w));
  const H = Math.max(1, Math.round(h));
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const img = ctx.createImageData(W, H);
  const r = Math.min(radius, W / 2, H / 2);
  const bezel = Math.max(6, Math.min(LIQUID_GLASS_BEZEL, Math.min(W, H) * 0.45));
  const hx = W / 2 - r;
  const hy = H / 2 - r;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const px = x + 0.5 - W / 2;
      const py = y + 0.5 - H / 2;
      const qx = Math.abs(px) - hx;
      const qy = Math.abs(py) - hy;
      // Distância até a borda (positiva dentro) e normal pra fora.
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
      // Inclinação de uma superfície "squircle": quase plana no miolo da
      // faixa, curvando rápido perto do contorno.
      const edge = 1 - Math.pow(1 - t, 3);
      let dx = -nx * edge * (1 - LIQUID_GLASS_MAGNIFY) - (px / (W / 2)) * LIQUID_GLASS_MAGNIFY;
      let dy = -ny * edge * (1 - LIQUID_GLASS_MAGNIFY) - (py / (H / 2)) * LIQUID_GLASS_MAGNIFY;
      const mag = Math.hypot(dx, dy);
      if (mag > 1) {
        dx /= mag;
        dy /= mag;
      }
      const i = (y * W + x) * 4;
      img.data[i] = Math.round(127.5 * (1 + dx));
      img.data[i + 1] = Math.round(127.5 * (1 + dy));
      img.data[i + 2] = 128;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL();
}

// Elástico: cresce linear no começo e satura em `max` (nunca passa), seja
// qual for a distância arrastada.
const rubberBand = (d: number, max: number) =>
  Math.sign(d) * max * (1 - Math.exp(-Math.abs(d) / LIQUID_GLASS_DRAG_REF_PX));

// Zoom do <html> (ver lib/webZoom.ts): clientX/Y vêm em px de tela.
const htmlZoom = () => parseFloat(getComputedStyle(document.documentElement).zoom || '1') || 1;

class Spring {
  velocity = 0;
  constructor(public value: number, public target = value) {}
  step(dt: number) {
    const force =
      -LIQUID_GLASS_SPRING_STIFFNESS * (this.value - this.target) - LIQUID_GLASS_SPRING_DAMPING * this.velocity;
    this.velocity += force * dt;
    this.value += this.velocity * dt;
  }
  get settled() {
    return Math.abs(this.value - this.target) < 0.0005 && Math.abs(this.velocity) < 0.0005;
  }
  snap() {
    this.value = this.target;
    this.velocity = 0;
  }
}

export function GlassBackdrop({ radius = 14 }: { radius?: number }) {
  const Colors = useTheme();
  const ref = useRef<View>(null);

  useEffect(() => {
    const layer = ref.current as unknown as HTMLElement | null;
    const card = layer?.parentElement;
    if (!layer || !card) return;

    // ── Filtro SVG (refração + aberração cromática) ──
    const id = `daqui-liquid-${++seq}`;
    const filter = document.createElementNS(SVG_NS, 'filter');
    filter.setAttribute('id', id);
    filter.setAttribute('filterUnits', 'userSpaceOnUse');
    filter.setAttribute('color-interpolation-filters', 'sRGB');
    const feImage = document.createElementNS(SVG_NS, 'feImage');
    feImage.setAttribute('result', 'map');
    feImage.setAttribute('preserveAspectRatio', 'none');
    filter.appendChild(feImage);
    // Ondulação "líquida": turbulência suave desloca a imagem antes da lente.
    const noise = document.createElementNS(SVG_NS, 'feTurbulence');
    noise.setAttribute('type', 'fractalNoise');
    noise.setAttribute('baseFrequency', '0.012 0.02');
    noise.setAttribute('numOctaves', '2');
    noise.setAttribute('seed', String(seq % 97));
    noise.setAttribute('result', 'noise');
    const wobbleMap = document.createElementNS(SVG_NS, 'feDisplacementMap');
    wobbleMap.setAttribute('in', 'SourceGraphic');
    wobbleMap.setAttribute('in2', 'noise');
    wobbleMap.setAttribute('xChannelSelector', 'R');
    wobbleMap.setAttribute('yChannelSelector', 'G');
    wobbleMap.setAttribute('result', 'wob');
    filter.appendChild(noise);
    filter.appendChild(wobbleMap);
    const channels = [
      { matrix: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0', k: 1 },
      { matrix: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0', k: 1 - LIQUID_GLASS_DISPERSION / 2 },
      { matrix: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0', k: 1 - LIQUID_GLASS_DISPERSION },
    ];
    const displacements = channels.map((c, idx) => {
      const disp = document.createElementNS(SVG_NS, 'feDisplacementMap');
      disp.setAttribute('in', 'wob');
      disp.setAttribute('in2', 'map');
      disp.setAttribute('xChannelSelector', 'R');
      disp.setAttribute('yChannelSelector', 'G');
      disp.setAttribute('result', `d${idx}`);
      const iso = document.createElementNS(SVG_NS, 'feColorMatrix');
      iso.setAttribute('in', `d${idx}`);
      iso.setAttribute('type', 'matrix');
      iso.setAttribute('values', c.matrix);
      iso.setAttribute('result', `c${idx}`);
      filter.appendChild(disp);
      filter.appendChild(iso);
      return { el: disp, k: c.k };
    });
    const blendRG = document.createElementNS(SVG_NS, 'feBlend');
    blendRG.setAttribute('in', 'c0');
    blendRG.setAttribute('in2', 'c1');
    blendRG.setAttribute('mode', 'screen');
    blendRG.setAttribute('result', 'rg');
    const blendB = document.createElementNS(SVG_NS, 'feBlend');
    blendB.setAttribute('in', 'rg');
    blendB.setAttribute('in2', 'c2');
    blendB.setAttribute('mode', 'screen');
    filter.appendChild(blendRG);
    filter.appendChild(blendB);
    if (supportsSvgBackdrop) svgDefs().appendChild(filter);

    const applyBackdrop = (blurExtra: number) => {
      const value = supportsSvgBackdrop
        ? `blur(${(LIQUID_GLASS_BLUR + blurExtra).toFixed(1)}px) url(#${id}) saturate(180%) brightness(1.04)`
        : `blur(${(18 + blurExtra).toFixed(1)}px) saturate(180%)`;
      layer.style.setProperty('backdrop-filter', value);
      layer.style.setProperty('-webkit-backdrop-filter', value);
    };

    const resize = () => {
      const w = card.offsetWidth;
      const h = card.offsetHeight;
      if (!w || !h) return;
      for (const node of [filter]) {
        node.setAttribute('x', '0');
        node.setAttribute('y', '0');
        node.setAttribute('width', String(w));
        node.setAttribute('height', String(h));
      }
      feImage.setAttribute('width', String(w));
      feImage.setAttribute('height', String(h));
      if (supportsSvgBackdrop) feImage.setAttribute('href', displacementMap(w, h, radius));
    };
    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(card);

    // ── Reflexo especular: fio de luz no aro (forte do lado do cursor, eco
    // fraco do lado oposto) + um véu bem leve no miolo. Discreto de
    // propósito — vidro real só "acende" na borda.
    const rimMask =
      '-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;' +
      'mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0)';
    const rim = document.createElement('div');
    rim.style.cssText =
      'position:absolute;inset:0;border-radius:inherit;pointer-events:none;opacity:0;padding:1px;' +
      'background:radial-gradient(140px circle at var(--gx,50%) var(--gy,0%), rgba(255,255,255,.7), rgba(255,255,255,0) 70%),' +
      'radial-gradient(120px circle at calc(100% - var(--gx,50%)) calc(100% - var(--gy,0%)), rgba(255,255,255,.22), rgba(255,255,255,0) 70%);' +
      rimMask;
    const veil = document.createElement('div');
    veil.style.cssText =
      'position:absolute;inset:0;border-radius:inherit;pointer-events:none;opacity:0;' +
      'background:radial-gradient(260px circle at var(--gx,50%) var(--gy,0%), rgba(255,255,255,.08), rgba(255,255,255,0) 65%)';
    layer.appendChild(veil);
    layer.appendChild(rim);

    // ── Molas ──
    const refraction = new Spring(reducedMotion ? LIQUID_GLASS_REFRACTION : LIQUID_GLASS_REFRACTION_APPEAR, LIQUID_GLASS_REFRACTION);
    const blur = new Spring(reducedMotion ? 0 : 10, 0);
    const scale = new Spring(reducedMotion ? 1 : LIQUID_GLASS_APPEAR_SCALE, 1);
    const wobble = new Spring(reducedMotion ? 0 : LIQUID_GLASS_WOBBLE_APPEAR, 0);
    // Estiramento por eixo, independentes: nunca "troca" de eixo no meio do
    // arrasto (antes alternava entre horizontal/vertical e a forma pulava).
    const stretchX = new Spring(0, 0);
    const stretchY = new Spring(0, 0);
    const tx = new Spring(0, 0);
    const ty = new Spring(0, 0);
    const light = new Spring(0, 0);
    const springs = [refraction, blur, scale, wobble, stretchX, stretchY, tx, ty, light];
    let phase = 0;

    const render = () => {
      for (const d of displacements) d.el.setAttribute('scale', (refraction.value * d.k).toFixed(2));
      const w = Math.abs(wobble.value);
      wobbleMap.setAttribute('scale', w.toFixed(2));
      if (w > 0.05) {
        // Faz a ondulação "escorrer" enquanto está viva.
        phase += 0.05;
        noise.setAttribute('baseFrequency', `${(0.012 + 0.003 * Math.sin(phase)).toFixed(4)} ${(0.02 + 0.004 * Math.cos(phase * 0.8)).toFixed(4)}`);
      }
      applyBackdrop(Math.max(0, blur.value));
      const s = scale.value;
      const sx = s * (1 + stretchX.value - stretchY.value * 0.5);
      const sy = s * (1 + stretchY.value - stretchX.value * 0.5);
      card.style.setProperty('scale', `${sx.toFixed(4)} ${sy.toFixed(4)}`);
      card.style.setProperty('translate', `${tx.value.toFixed(2)}px ${ty.value.toFixed(2)}px`);
      const l = Math.max(0, Math.min(1, light.value));
      rim.style.opacity = String(l);
      veil.style.opacity = String(l);
    };

    let frame = 0;
    let last = 0;
    const tick = (now: number) => {
      const dt = Math.min(0.032, last ? (now - last) / 1000 : 1 / 60);
      last = now;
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
        springs.forEach((sp) => sp.snap());
        render();
        return;
      }
      if (!frame) frame = requestAnimationFrame(tick);
    };

    // ── Ponteiro ──
    // Posição do reflexo: relativa ao card sem a deformação (offsetWidth),
    // pra o brilho não "correr" enquanto o card estica.
    const local = (e: PointerEvent) => {
      const rect = card.getBoundingClientRect();
      return {
        x: ((e.clientX - rect.left) / rect.width) * card.offsetWidth,
        y: ((e.clientY - rect.top) / rect.height) * card.offsetHeight,
      };
    };
    // Arrasto: delta bruto da tela (sem passar pelo retângulo já deformado —
    // isso realimentava a deformação), descontado o zoom da web.
    let pressed: { x: number; y: number; zoom: number; lastX: number; lastY: number; lastT: number } | null = null;
    const onMove = (e: PointerEvent) => {
      const p = local(e);
      layer.style.setProperty('--gx', `${p.x}px`);
      layer.style.setProperty('--gy', `${p.y}px`);
      if (pressed) {
        const dx = (e.clientX - pressed.x) / pressed.zoom;
        const dy = (e.clientY - pressed.y) / pressed.zoom;
        tx.target = rubberBand(dx, LIQUID_GLASS_DRAG_MAX_PX);
        ty.target = rubberBand(dy, LIQUID_GLASS_DRAG_MAX_PX);
        stretchX.target = Math.abs(rubberBand(dx, LIQUID_GLASS_DRAG_STRETCH));
        stretchY.target = Math.abs(rubberBand(dy, LIQUID_GLASS_DRAG_STRETCH));
        // Ondula conforme a velocidade do arrasto.
        const now = performance.now();
        const dt = Math.max(1, now - pressed.lastT);
        const speed = Math.hypot(e.clientX - pressed.lastX, e.clientY - pressed.lastY) / dt;
        wobble.velocity += Math.min(speed, 3) * 40;
        pressed.lastX = e.clientX;
        pressed.lastY = e.clientY;
        pressed.lastT = now;
        refraction.target = LIQUID_GLASS_REFRACTION_PRESS + Math.hypot(tx.target, ty.target);
      }
      kick();
    };
    const onEnter = (e: PointerEvent) => {
      light.target = 1;
      onMove(e);
    };
    const onLeave = () => {
      if (!pressed) light.target = 0;
      kick();
    };
    const onDown = (e: PointerEvent) => {
      pressed = { x: e.clientX, y: e.clientY, zoom: htmlZoom(), lastX: e.clientX, lastY: e.clientY, lastT: performance.now() };
      scale.target = LIQUID_GLASS_PRESS_SCALE;
      refraction.target = LIQUID_GLASS_REFRACTION_PRESS;
      wobble.velocity += LIQUID_GLASS_WOBBLE_PRESS * 18;
      light.target = 1;
      kick();
    };
    const onUp = () => {
      if (!pressed) return;
      pressed = null;
      scale.target = 1;
      stretchX.target = 0;
      stretchY.target = 0;
      tx.target = 0;
      ty.target = 0;
      refraction.target = LIQUID_GLASS_REFRACTION;
      if (!card.matches(':hover')) light.target = 0;
      kick();
    };
    card.addEventListener('pointerenter', onEnter);
    card.addEventListener('pointerleave', onLeave);
    card.addEventListener('pointermove', onMove);
    card.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    const windowMove = (e: PointerEvent) => {
      if (pressed) onMove(e);
    };
    window.addEventListener('pointermove', windowMove);

    render();
    kick();

    return () => {
      cancelAnimationFrame(frame);
      ro?.disconnect();
      filter.remove();
      veil.remove();
      rim.remove();
      card.removeEventListener('pointerenter', onEnter);
      card.removeEventListener('pointerleave', onLeave);
      card.removeEventListener('pointermove', onMove);
      card.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('pointermove', windowMove);
      card.style.removeProperty('scale');
      card.style.removeProperty('translate');
    };
  }, [radius]);

  return (
    <View ref={ref} pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]}>
      <LinearGradient
        colors={Colors.glass.sheen}
        locations={[0, 0.45, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.9, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}
