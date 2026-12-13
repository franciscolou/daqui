import { Platform } from 'react-native';
import { WEB_DESKTOP_ZOOM } from '../constants/config';

// Zoom padrão da web no desktop (ver WEB_DESKTOP_ZOOM em constants/config.ts):
// equivale a abrir o site com o zoom do navegador em 110%, sem o usuário
// precisar mexer nisso. Só em dispositivo com mouse — no celular o layout
// mobile já está dimensionado pro toque.
//
// Como é feito: `zoom` CSS no <html> escala tudo, e o layout em % continua
// cabendo na janela (o `clientWidth` do documento já passa a reportar a
// largura "dividida" pelo zoom, igual ao zoom do navegador). Só falta o
// react-native-web: o `Dimensions`/`useWindowDimensions` dele lê
// `visualViewport.width * visualViewport.scale`, que o `zoom` CSS não afeta —
// então dividimos o `scale` pelo zoom pra breakpoints e larguras calculadas
// enxergarem a mesma largura que o layout.
//
// Pegadinha: coordenadas de getBoundingClientRect/clientX (o que está por
// trás de `measureInWindow` e de `nativeEvent.locationX`) saem em pixels de
// tela, já multiplicados pelo zoom. Ao posicionar algo com elas dentro do
// app (popover, tooltip, hover de gráfico), passe por `unzoom()`.
let zoom = 1;

if (
  Platform.OS === 'web' &&
  typeof window !== 'undefined' &&
  WEB_DESKTOP_ZOOM !== 1 &&
  window.matchMedia?.('(hover: hover) and (pointer: fine)').matches
) {
  zoom = WEB_DESKTOP_ZOOM;
  document.documentElement.style.setProperty('zoom', String(zoom));
  const vv = window.visualViewport;
  const scaleDesc = vv && Object.getOwnPropertyDescriptor(Object.getPrototypeOf(vv), 'scale');
  if (vv && scaleDesc?.get) {
    const nativeScale = scaleDesc.get;
    Object.defineProperty(vv, 'scale', {
      configurable: true,
      get() {
        return nativeScale.call(vv) / zoom;
      },
    });
  }
  // Caso o Dimensions já tenha sido lido antes deste módulo rodar.
  window.dispatchEvent(new Event('resize'));
}

export const webZoom = zoom;
const baseZoom = zoom;

/** Os painéis internos (app/admin, app/ads) foram desenhados pra 100% e
 * posicionam tooltips pelas coordenadas do mouse: enquanto um deles está
 * aberto, o zoom sai (e `unzoom()`/`visualViewport.scale` acompanham). */
export function setWebZoomSuspended(suspended: boolean): void {
  if (baseZoom === 1) return;
  zoom = suspended ? 1 : baseZoom;
  document.documentElement.style.setProperty('zoom', String(zoom));
  window.dispatchEvent(new Event('resize'));
}

/** Converte uma medida em pixels de tela (measureInWindow, locationX) pra
 * pixels de layout do app. No nativo (e na web sem zoom) é identidade. */
export function unzoom(value: number): number {
  return value / zoom;
}
