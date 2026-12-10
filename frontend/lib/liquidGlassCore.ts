// Peças compartilhadas do liquid glass na web: o vidro dos popovers
// (glassBackdrop.web.tsx) e o do hover global (hoverGlass.web.ts).

import {
  LIQUID_GLASS_DISPERSION,
  LIQUID_GLASS_DRAG_REF_PX,
  LIQUID_GLASS_SPRING_DAMPING,
  LIQUID_GLASS_SPRING_STIFFNESS,
} from '../constants/config';

export const SVG_NS = 'http://www.w3.org/2000/svg';
export const supportsSvgBackdrop =
  typeof navigator !== 'undefined' &&
  /Chrome|Chromium|Edg\//.test(navigator.userAgent) &&
  !/Firefox/.test(navigator.userAgent);
export const reducedMotion =
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// Marca um container que já faz o próprio gel (card de vidro, switch
// líquido): o hover dos elementos dentro dele não estufa nem segue o ponteiro
// (ver hoverGlass.web.ts).
export const GEL_CONTAINER_ATTR = 'data-glass-gel';

let seq = 0;

let defsRoot: SVGSVGElement | null = null;
export function svgDefs(): SVGSVGElement {
  if (defsRoot && defsRoot.isConnected) return defsRoot;
  defsRoot = document.createElementNS(SVG_NS, 'svg');
  defsRoot.setAttribute('aria-hidden', 'true');
  defsRoot.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  document.body.appendChild(defsRoot);
  return defsRoot;
}

// Mapa de deslocamento de um retângulo arredondado (R = x, G = y; 0.5 = sem
// desvio). Duas parcelas, somadas e limitadas a 1:
// - lente da borda: na faixa junto ao contorno (`bezel`), empurra a amostragem
//   pra dentro, forte na borda e sumindo suave pro miolo (perfil de superfície
//   convexa — vidro grosso arredondado);
// - lupa do miolo (`magnify`): puxa de leve em direção ao centro,
//   proporcional à distância dele (o que está atrás aparece um pouco ampliado).
export function displacementMap(w: number, h: number, radius: number, bezelPx: number, magnify: number): string {
  const W = Math.max(1, Math.round(w));
  const H = Math.max(1, Math.round(h));
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const img = ctx.createImageData(W, H);
  const r = Math.min(radius, W / 2, H / 2);
  const bezel = Math.max(4, Math.min(bezelPx, Math.min(W, H) * 0.45));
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
      let dx = -nx * edge * (1 - magnify) - (px / (W / 2)) * magnify;
      let dy = -ny * edge * (1 - magnify) - (py / (H / 2)) * magnify;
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
export const rubberBand = (d: number, max: number) =>
  Math.sign(d) * max * (1 - Math.exp(-Math.abs(d) / LIQUID_GLASS_DRAG_REF_PX));

// Zoom do <html> (ver lib/webZoom.ts): clientX/Y vêm em px de tela.
export const htmlZoom = () => parseFloat(getComputedStyle(document.documentElement).zoom || '1') || 1;

export class Spring {
  velocity = 0;
  constructor(
    public value: number,
    public target = value,
    private stiffness = LIQUID_GLASS_SPRING_STIFFNESS,
    private damping = LIQUID_GLASS_SPRING_DAMPING,
  ) {}
  step(dt: number) {
    const force = -this.stiffness * (this.value - this.target) - this.damping * this.velocity;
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

// Cadeia do filtro: mapa da forma (feImage, `href` definido por quem usa) →
// ondulação de turbulência (`wobbleMap`, o "líquido") → lente em três canais
// com escalas um pouco diferentes (aberração cromática), recombinados.
// `displacements[i].k` é o fator do canal sobre a escala de refração.
//
// `edgeWobble`: a turbulência ondula o MAPA (a forma da lente), não a imagem
// — o miolo, onde o mapa é neutro, fica parado e só a faixa da borda escorre.
// Pra vidro POR CIMA do conteúdo (hover, polegar de switch): ondular a imagem
// inteira faz o texto/ícone embaixo tremer.
export function createLiquidFilter(
  prefix: string,
  freqX: number,
  freqY: number,
  dispersion = LIQUID_GLASS_DISPERSION,
  edgeWobble = false,
) {
  const n = ++seq;
  const id = `${prefix}-${n}`;
  const filter = document.createElementNS(SVG_NS, 'filter');
  filter.setAttribute('id', id);
  filter.setAttribute('filterUnits', 'userSpaceOnUse');
  filter.setAttribute('color-interpolation-filters', 'sRGB');
  const feImage = document.createElementNS(SVG_NS, 'feImage');
  feImage.setAttribute('result', 'map');
  feImage.setAttribute('preserveAspectRatio', 'none');
  filter.appendChild(feImage);
  const noise = document.createElementNS(SVG_NS, 'feTurbulence');
  noise.setAttribute('type', 'fractalNoise');
  noise.setAttribute('baseFrequency', `${freqX} ${freqY}`);
  noise.setAttribute('numOctaves', '2');
  noise.setAttribute('seed', String(n % 97));
  noise.setAttribute('result', 'noise');
  const wobbleMap = document.createElementNS(SVG_NS, 'feDisplacementMap');
  wobbleMap.setAttribute('in', edgeWobble ? 'map' : 'SourceGraphic');
  wobbleMap.setAttribute('in2', 'noise');
  wobbleMap.setAttribute('xChannelSelector', 'R');
  wobbleMap.setAttribute('yChannelSelector', 'G');
  wobbleMap.setAttribute('result', 'wob');
  filter.appendChild(noise);
  filter.appendChild(wobbleMap);
  const channels = [
    { matrix: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0', k: 1 },
    { matrix: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0', k: 1 - dispersion / 2 },
    { matrix: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0', k: 1 - dispersion },
  ];
  const displacements = channels.map((c, idx) => {
    const disp = document.createElementNS(SVG_NS, 'feDisplacementMap');
    disp.setAttribute('in', edgeWobble ? 'SourceGraphic' : 'wob');
    disp.setAttribute('in2', edgeWobble ? 'wob' : 'map');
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
  return { id, filter, feImage, noise, wobbleMap, displacements };
}

// Mantém o filtro do tamanho do elemento e o mapa com a forma dele.
export function sizeLiquidFilter(
  filter: SVGFilterElement,
  feImage: SVGFEImageElement,
  w: number,
  h: number,
  map: string,
) {
  filter.setAttribute('x', '0');
  filter.setAttribute('y', '0');
  filter.setAttribute('width', String(w));
  filter.setAttribute('height', String(h));
  feImage.setAttribute('width', String(w));
  feImage.setAttribute('height', String(h));
  feImage.setAttribute('href', map);
}
