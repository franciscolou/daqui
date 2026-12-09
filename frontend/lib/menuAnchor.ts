import { Platform } from 'react-native';
import { unzoom } from './webZoom';

/**
 * De onde partiu o último toque/clique — pra menus de contexto (`ActionMenu`)
 * abrirem colados no botão que os originou sem cada tela precisar passar uma
 * ref do botão (são uma dúzia de "...", repostar, anexar, exportar...).
 *
 * - Web: listener de captura em `pointerdown` (e Enter/Espaço no teclado)
 *   guarda o retângulo do elemento interativo mais próximo do alvo.
 * - Nativo: o `_layout` raiz repassa o ponto de cada toque
 *   (`onStartShouldSetResponderCapture` → `recordTouchPoint`), e o menu abre
 *   junto ao dedo.
 */
export interface AnchorRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

let last: AnchorRect | null = null;

const INTERACTIVE = '[role="button"],[role="menuitem"],[role="link"],button,a,[tabindex]';

function rectOf(el: Element | null): AnchorRect | null {
  const target = el?.closest?.(INTERACTIVE) ?? el;
  if (!target || target === document.body) return null;
  const r = target.getBoundingClientRect();
  // getBoundingClientRect sai em pixels de tela (com o zoom da web aplicado).
  return { x: unzoom(r.left), y: unzoom(r.top), width: unzoom(r.width), height: unzoom(r.height) };
}

if (Platform.OS === 'web' && typeof document !== 'undefined') {
  document.addEventListener(
    'pointerdown',
    (e) => {
      last = rectOf(e.target as Element);
    },
    true,
  );
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Enter' || e.key === ' ') last = rectOf(document.activeElement);
    },
    true,
  );
}

export function recordTouchPoint(pageX: number, pageY: number) {
  if (Platform.OS === 'web') return;
  last = { x: pageX, y: pageY, width: 0, height: 0 };
}

export function lastMenuAnchor(): AnchorRect | null {
  return last;
}
