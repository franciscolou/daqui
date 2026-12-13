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
//
// `interactive={false}` (diálogos: ConfirmModal, RateModal, ReportModal...):
// vidro fosco — fundo quase opaco (`Colors.glass.dialogFill`), só desfoque,
// sem lente/aberração/brilho, sem reflexo seguindo o cursor nem gel; do
// surgir fica só a escala. Sobre o fundo escurecido do modal a lente e o
// `saturate/brightness` lavavam o card (cinza leitoso no claro, brilho
// azulado no escuro), e o fade do <Modal> (opacidade num ancestral) desliga
// o backdrop-filter durante a animação — o card trocava de cor ao assentar.

import { type RefObject, useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import {
  LIQUID_GLASS_APPEAR_SCALE,
  LIQUID_GLASS_BEZEL,
  LIQUID_GLASS_BLUR,
  LIQUID_GLASS_DRAG_MAX_PX,
  LIQUID_GLASS_DRAG_STRETCH,
  LIQUID_GLASS_MAGNIFY,
  LIQUID_GLASS_PRESS_SCALE,
  LIQUID_GLASS_REFRACTION,
  LIQUID_GLASS_REFRACTION_APPEAR,
  LIQUID_GLASS_REFRACTION_PRESS,
  LIQUID_GLASS_WOBBLE_APPEAR,
  LIQUID_GLASS_WOBBLE_PRESS,
} from '../constants/config';
import { useTheme } from './theme';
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

// `tint`: véu por cima do vidro (sob o brilho) — o painel do mapa em tela
// cheia (Colors.glass.sheetFill) precisa de mais corpo que um menu pra ler
// texto longo. `gel={false}`: mantém a refração e o reflexo, mas o card não
// estica/cresce com o toque nem "derrete" ao surgir — pra superfície que o
// próprio app arrasta (o painel do mapa), onde o gel brigava com o arrasto.
// `blurTarget` é só do Android (ver glassBackdrop.tsx).
export function GlassBackdrop({
  radius = 14,
  interactive = true,
  tint,
  gel = true,
}: {
  radius?: number;
  interactive?: boolean;
  tint?: string;
  gel?: boolean;
  blurTarget?: RefObject<View | null>;
}) {
  const Colors = useTheme();
  const ref = useRef<View>(null);

  useEffect(() => {
    const layer = ref.current as unknown as HTMLElement | null;
    const card = layer?.parentElement;
    if (!layer || !card) return;
    // Sem gel próprio, o hover dos botões de dentro volta ao normal.
    if (interactive) card.setAttribute(GEL_CONTAINER_ATTR, '');

    // ── Filtro SVG (refração + aberração cromática + ondulação) ──
    const { id, filter, feImage, noise, wobbleMap, displacements } = createLiquidFilter('daqui-liquid', 0.012, 0.02);
    if (supportsSvgBackdrop && interactive) svgDefs().appendChild(filter);

    const applyBackdrop = (blurExtra: number) => {
      const value = !interactive
        ? 'blur(16px)'
        : supportsSvgBackdrop
        ? `blur(${(LIQUID_GLASS_BLUR + blurExtra).toFixed(1)}px) url(#${id}) saturate(120%) brightness(1.04)`
        : `blur(${(18 + blurExtra).toFixed(1)}px) saturate(120%)`;
      layer.style.setProperty('backdrop-filter', value);
      layer.style.setProperty('-webkit-backdrop-filter', value);
    };

    const resize = () => {
      const w = card.offsetWidth;
      const h = card.offsetHeight;
      if (!w || !h) return;
      if (supportsSvgBackdrop) sizeLiquidFilter(filter, feImage, w, h, displacementMap(w, h, radius, LIQUID_GLASS_BEZEL, LIQUID_GLASS_MAGNIFY));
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
    const still = reducedMotion || !interactive;
    const refraction = new Spring(still ? LIQUID_GLASS_REFRACTION : LIQUID_GLASS_REFRACTION_APPEAR, LIQUID_GLASS_REFRACTION);
    const blur = new Spring(still ? 0 : 10, 0);
    const scale = new Spring(reducedMotion || !gel ? 1 : LIQUID_GLASS_APPEAR_SCALE, 1);
    const wobble = new Spring(still ? 0 : LIQUID_GLASS_WOBBLE_APPEAR, 0);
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
    const windowMove = (e: PointerEvent) => {
      if (pressed) onMove(e);
    };
    if (interactive) {
      card.addEventListener('pointerenter', onEnter);
      card.addEventListener('pointerleave', onLeave);
      card.addEventListener('pointermove', onMove);
      if (gel) card.addEventListener('pointerdown', onDown);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
      window.addEventListener('pointermove', windowMove);
    }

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
      card.removeAttribute(GEL_CONTAINER_ATTR);
    };
  }, [radius, interactive, gel]);

  return (
    <View
      ref={ref}
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        { borderRadius: radius, overflow: 'hidden' },
        !interactive && { backgroundColor: Colors.glass.dialogFill },
        !!tint && interactive && { backgroundColor: tint },
      ]}
    >
      {interactive && (
        <LinearGradient
          colors={Colors.glass.sheen}
          locations={[0, 0.45, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0.9, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      )}
    </View>
  );
}
