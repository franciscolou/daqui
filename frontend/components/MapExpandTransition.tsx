import { ReactNode, RefObject, useEffect, useRef, useState } from 'react';
import { Platform, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import {
  MAP_EXPAND_CLOSE_MS,
  MAP_EXPAND_MAP_FADE_MS,
  MAP_EXPAND_OPEN_MS,
  MAP_EXPAND_READY_TIMEOUT_MS,
} from '../constants/config';
import { unzoom } from '../lib/webZoom';
import { useThemeMode } from '../lib/theme';
import { MAP_PAGE_BG } from './leafletHtml';

export type Rect = { x: number; y: number; width: number; height: number };

// Retângulo de uma view na janela (web: sem o zoom de 110% do desktop, ver
// lib/webZoom.ts). `null` se ela não está montada.
export function measureRect(ref: RefObject<View | null>): Promise<Rect | null> {
  return new Promise((resolve) => {
    const node = ref.current;
    if (!node) return resolve(null);
    node.measureInWindow((x, y, width, height) => {
      if (!width || !height) return resolve(null);
      const fix = Platform.OS === 'web' ? unzoom : (v: number) => v;
      resolve({ x: fix(x), y: fix(y), width: fix(width), height: fix(height) });
    });
  });
}

// Arranca decidido e assenta macio (a curva das transições do iOS): rápida,
// mas sem "teleportar" o mapa nos primeiros quadros como um expo-out.
const EASE = Easing.bezier(0.32, 0.72, 0, 1);

/**
 * Transição do mapa da página pra tela cheia (e de volta), usada pela aba
 * Mapa (celular e desktop) e pelo painel de bairros (celular). A tela cheia é
 * uma camada por cima da página — o mapa pequeno segue montado embaixo.
 *
 * O mapa da camada já nasce do tamanho final e nunca é redimensionado: só a
 * "janela" que o recorta (`clip`) anda do retângulo do mapa da página
 * (`origin`, em coordenadas da janela) até `target` (relativo à camada),
 * arredondada como o cartão no começo e reta no fim, com o mapa sempre
 * centrado nela. Com a mesma câmera (centro + zoom) dos dois lados, no
 * primeiro quadro a janela mostra exatamente o que o mapa da página mostrava.
 * Por isso a animação só começa quando o mapa novo terminou de desenhar
 * (`ready`, com um teto de MAP_EXPAND_READY_TIMEOUT_MS): até lá a camada fica
 * (quase) invisível sobre o cartão.
 *
 * `progress` (0 → 1) é de quem usa: o resto da tela cheia (painel, barra
 * lateral, botões) entra junto com `ExpandReveal`, e a página de trás pode
 * recuar. `closing` faz o caminho de volta e chama `onClosed` no fim.
 */
export function MapExpandTransition({
  origin,
  originRadius,
  target,
  ready,
  closing,
  onClosed,
  onOpened,
  progress,
  backdropColor,
  map,
  children,
}: {
  origin: Rect | null;
  originRadius: number;
  target: (size: { width: number; height: number }) => Rect;
  ready: boolean;
  closing: boolean;
  onClosed: () => void;
  // Fim da abertura — quem usa segura até aqui o que faria a tela
  // re-renderizar (pins, lista), pra não roubar quadros da animação.
  onOpened?: () => void;
  progress: SharedValue<number>;
  backdropColor: string;
  map: ReactNode;
  children?: ReactNode;
}) {
  const rootRef = useRef<View>(null);
  // Tamanho da camada e onde ela está na janela (pra trazer `origin` pra cá).
  const [geo, setGeo] = useState<Rect | null>(null);
  const [timedOut, setTimedOut] = useState(false);

  const from = useSharedValue<Rect>({ x: 0, y: 0, width: 0, height: 0 });
  const to = useSharedValue<Rect>({ x: 0, y: 0, width: 0, height: 0 });
  // O mapa novo, até desenhar: quase transparente, mas não 0 — com 0 o
  // navegador nem compõe o WebGL, e o primeiro quadro visível travava a
  // página por segundos. Enquanto isso a janela mostra o fundo do mapa.
  const mapShown = useSharedValue(0.01);
  const { mode, mapMode } = useThemeMode();
  const mapBg = MAP_PAGE_BG[(mapMode === 'system' ? mode : mapMode) === 'dark' ? 'dark' : 'light'];

  const onLayout = () => {
    measureRect(rootRef).then((r) => {
      if (r) setGeo(r);
    });
  };

  // Mapa novo demorando: começa assim mesmo (melhor que travar a tela).
  useEffect(() => {
    if (ready) return;
    const timer = setTimeout(() => setTimedOut(true), MAP_EXPAND_READY_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [ready]);

  useEffect(() => {
    if (!geo) return;
    const end = target({ width: geo.width, height: geo.height });
    to.set(end);
    // Sem o retângulo da página (não mediu): surge de um pouco menor que o fim.
    from.set(
      origin
        ? { x: origin.x - geo.x, y: origin.y - geo.y, width: origin.width, height: origin.height }
        : { x: end.x + end.width * 0.06, y: end.y + end.height * 0.06, width: end.width * 0.88, height: end.height * 0.88 },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo, origin]);

  // O mapa novo aparece (fade curto) quando desenhou — ou no teto de espera.
  const mapReady = ready || timedOut;
  useEffect(() => {
    if (mapReady) mapShown.set(withTiming(1, { duration: MAP_EXPAND_MAP_FADE_MS }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady]);

  // A expansão começa já no toque (assim que a camada se mede): esperar o
  // mapa novo desenhar parecia que o toque não tinha funcionado.
  useEffect(() => {
    if (!geo) return;
    if (closing) {
      progress.set(
        withTiming(0, { duration: MAP_EXPAND_CLOSE_MS, easing: EASE }, (done) => {
          if (done) scheduleOnRN(onClosed);
        }),
      );
      return;
    }
    progress.set(
      withTiming(1, { duration: MAP_EXPAND_OPEN_MS, easing: EASE }, (done) => {
        if (done && onOpened) scheduleOnRN(onOpened);
      }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo, closing]);

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), [0, 0.7], [0, 1], 'clamp'),
  }));
  const clipStyle = useAnimatedStyle(() => {
    const p = progress.get();
    const a = from.get();
    const b = to.get();
    return {
      left: a.x + (b.x - a.x) * p,
      top: a.y + (b.y - a.y) * p,
      width: a.width + (b.width - a.width) * p,
      height: a.height + (b.height - a.height) * p,
      borderRadius: originRadius * (1 - p),
    };
  });
  const placeholderStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), [0, 0.25], [0, 1], 'clamp'),
  }));
  // O mapa fica do tamanho final, centrado na janela que cresce.
  const innerStyle = useAnimatedStyle(() => {
    const p = progress.get();
    const a = from.get();
    const b = to.get();
    const w = a.width + (b.width - a.width) * p;
    const h = a.height + (b.height - a.height) * p;
    return { left: (w - b.width) / 2, top: (h - b.height) / 2, opacity: mapShown.get() };
  });
  // Tamanho final já no render (não pelo shared value, que só chega depois
  // do efeito): o mapa só monta com a camada medida e nasce do tamanho certo
  // — criado com tamanho zero, o MapLibre ficava desenhando num canto.
  const end = geo ? target({ width: geo.width, height: geo.height }) : null;

  return (
    <View ref={rootRef} style={StyleSheet.absoluteFill} onLayout={onLayout} pointerEvents="box-none">
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: backdropColor }, backdropStyle]} />
      <Animated.View style={[styles.clip, clipStyle]}>
        {/* Fundo do mapa enquanto o novo não desenhou: transparente no começo
            (a janela ainda está sobre o cartão — aparece o mapa da página
            embaixo) e firme à medida que cresce. */}
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: mapBg }, placeholderStyle]} />
        {end && (
          <Animated.View style={[styles.inner, { width: end.width, height: end.height }, innerStyle]}>{map}</Animated.View>
        )}
      </Animated.View>
      {geo && children}
    </View>
  );
}

/**
 * Peça da tela cheia que entra junto com a transição: dentro do trecho
 * `range` do progresso, sai do deslocamento/escala inicial e da opacidade 0
 * pro lugar dela. Trechos diferentes em peças vizinhas dão o efeito cascata.
 */
export function ExpandReveal({
  progress,
  range = [0, 1],
  translateX = 0,
  translateY = 0,
  scale = 1,
  style,
  pointerEvents,
  children,
}: {
  progress: SharedValue<number>;
  range?: [number, number];
  translateX?: number;
  translateY?: number;
  scale?: number;
  style?: StyleProp<ViewStyle>;
  pointerEvents?: 'auto' | 'none' | 'box-none' | 'box-only';
  children?: ReactNode;
}) {
  const animated = useAnimatedStyle(() => {
    const t = interpolate(progress.get(), range, [0, 1], 'clamp');
    return {
      opacity: t,
      transform: [
        { translateX: translateX * (1 - t) },
        { translateY: translateY * (1 - t) },
        { scale: scale + (1 - scale) * t },
      ],
    };
  });
  return (
    <Animated.View style={[style, animated]} pointerEvents={pointerEvents}>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  clip: { position: 'absolute', overflow: 'hidden' },
  inner: { position: 'absolute' },
});
