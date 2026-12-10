import { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Modal,
  Animated,
  Easing,
  Platform,
  AccessibilityInfo,
  useWindowDimensions,
} from 'react-native';
import { Palette } from '../constants/Colors';
import { EVENT_TYPE_BURST_LONG_PRESS_MS, EVENT_TYPE_BURST_STAGGER_MS } from '../constants/config';
import { EventTypeRef } from '../data/mock';
import { useT } from '../lib/i18n';
import { useTheme, useThemedStyles } from '../lib/theme';
import { unzoom } from '../lib/webZoom';
import { GlassBackdrop, glassSurface } from '../lib/glass';

type Size = 'sm' | 'md';

/** Tag de um tipo de evento, na cor gravada do tipo. */
export function EventTypeTag({ type, size = 'sm' }: { type: Pick<EventTypeRef, 'name' | 'color'>; size?: Size }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={[styles.tag, size === 'md' && styles.tagMd, { backgroundColor: type.color + '1F' }]}>
      <Text style={[styles.tagText, size === 'md' && styles.tagTextMd, { color: type.color }]} numberOfLines={1}>
        {type.name}
      </Text>
    </View>
  );
}

/** Várias tags lado a lado (quebram linha). */
export function EventTypeTagList({ types, size }: { types: EventTypeRef[]; size?: Size }) {
  const styles = useThemedStyles(makeStyles);
  if (!types.length) return null;
  return (
    <View style={styles.list}>
      {types.map((type) => (
        <EventTypeTag key={type.id} type={type} size={size} />
      ))}
    </View>
  );
}

// Onde cada tag extra "pousa" em relação ao "+N": empilhadas pra cima, cada
// uma levemente desalinhada e torta — é o desalinho que dá o ar desajeitado.
const LANDING = [
  { x: -3, rotate: -3 },
  { x: 5, rotate: 2.5 },
  { x: -6, rotate: -2 },
  { x: 3, rotate: 3.5 },
  { x: -2, rotate: -3 },
];
const TAG_STEP = 30; // altura de uma tag + respiro

/** Hover só onde existe mouse de verdade; no resto, segurar o dedo. */
function usesHover(): boolean {
  return (
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    !!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches
  );
}

/**
 * "Primeira tag +N" — as demais tags pulam pra fora (com uma mola leve,
 * meio bobas de propósito) e pousam empilhadas perto dela.
 * - Mouse: abrem ao passar por cima, recolhem ao sair (inclusive de cima das
 *   próprias tags, que contam como parte da área).
 * - Toque: segurar o dedo escurece a tela e abre; tocar fora recolhe.
 * Toque curto continua sendo do card em volta (`onPress`).
 */
export function EventTypeBurst({
  types,
  onPress,
  onOpenChange,
  compact,
}: {
  types: EventTypeRef[];
  onPress?: () => void;
  // Mesmo tamanho da tag de categoria ao lado (cabeçalho do post), em vez
  // da pílula um pouco maior da lista do mapa.
  compact?: boolean;
  // Quem está em volta sobe o próprio zIndex enquanto aberto, pra as tags
  // passarem por cima das linhas vizinhas.
  onOpenChange?: (open: boolean) => void;
}) {
  const { t } = useT();
  const styles = useThemedStyles(makeStyles);
  const Colors = useTheme();
  const { width: screenW, height: screenH } = useWindowDimensions();
  const hover = useMemo(() => usesHover(), []);
  const [first, ...rest] = types;
  const anchorRef = useRef<View>(null);
  // Fica montado durante a animação de recolher, depois some.
  const [mounted, setMounted] = useState(false);
  const [anchor, setAnchor] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const progress = useMemo(() => rest.map(() => new Animated.Value(0)), [rest.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const [dim] = useState(() => new Animated.Value(0));
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => {});
  }, []);
  const nativeDriver = Platform.OS !== 'web';

  const animateTo = (toOpen: boolean) => {
    const order = toOpen ? progress : [...progress].reverse();
    const anims = order.map((value) =>
      reduceMotion
        ? Animated.timing(value, { toValue: toOpen ? 1 : 0, duration: 0, useNativeDriver: nativeDriver })
        : toOpen
        ? Animated.spring(value, { toValue: 1, friction: 6.5, tension: 120, useNativeDriver: nativeDriver })
        : Animated.timing(value, {
            toValue: 0,
            duration: 140,
            easing: Easing.in(Easing.back(1.1)),
            useNativeDriver: nativeDriver,
          }),
    );
    const sequence = Animated.stagger(toOpen ? EVENT_TYPE_BURST_STAGGER_MS : 25, anims);
    const fade = Animated.timing(dim, {
      toValue: toOpen ? 1 : 0,
      duration: reduceMotion ? 0 : 160,
      useNativeDriver: nativeDriver,
    });
    Animated.parallel([sequence, fade]).start(({ finished }) => {
      if (finished && !toOpen) {
        setMounted(false);
        onOpenChange?.(false);
      }
    });
  };

  // Estado real de aberto numa ref: o Pressable pode chamar handlers de um
  // render anterior (closure com `open` velho), e aí o recolher era ignorado.
  const openRef = useRef(false);
  const backdropArmed = useRef(false);
  const show = () => {
    if (openRef.current || !rest.length) return;
    openRef.current = true;
    backdropArmed.current = false;
    setMounted(true);
    onOpenChange?.(true);
    animateTo(true);
  };
  const hide = () => {
    if (!openRef.current) return;
    openRef.current = false;
    animateTo(false);
  };

  // Mouse: entre a pílula e as tags há um respiro — atravessá-lo dispara
  // "saiu" antes de o cursor chegar numa tag. Um atraso curto e cancelável
  // (mesmo "hover intent" do balão do mapa) evita recolher no meio do caminho.
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverIn = () => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = null;
    if (openRef.current) return;
    // Mede antes de abrir: perto do topo da janela (ex.: cabeçalho da tela
    // do post) as tags descem em vez de subir.
    anchorRef.current?.measureInWindow((x, y, w, h) => {
      setAnchor({ x: unzoom(x), y: unzoom(y), w: unzoom(w), h: unzoom(h) });
      show();
    });
  };
  const hoverOut = () => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(hide, 160);
  };
  useEffect(() => () => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
  }, []);

  const openFromLongPress = () => {
    // No toque as tags abrem num Modal (por cima de tudo, com a tela
    // escurecida) — precisa da posição da pílula na janela.
    anchorRef.current?.measureInWindow((x, y, w, h) => {
      setAnchor({ x: unzoom(x), y: unzoom(y), w: unzoom(w), h: unzoom(h) });
      show();
    });
  };

  if (!first) return null;

  const label = rest.length ? `${first.name} +${rest.length}` : first.name;
  // Perto do topo da tela não cabe empilhar pra cima — vira pra baixo.
  const goDown = !!anchor && anchor.y < (rest.length + 1) * TAG_STEP + 24;

  const burst = (direction: 1 | -1) =>
    rest.map((type, i) => {
      const spot = LANDING[i % LANDING.length];
      const lift = direction * (i + 1) * TAG_STEP;
      const value = progress[i];
      return (
        <Animated.View
          key={type.id}
          style={[
            styles.burstTag,
            glassSurface(Colors, 999),
            direction === -1 ? { bottom: 0 } : { top: 0 },
            {
              opacity: value.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 1, 1], extrapolate: 'clamp' }),
              transform: [
                { translateX: value.interpolate({ inputRange: [0, 1], outputRange: [0, spot.x] }) },
                { translateY: value.interpolate({ inputRange: [0, 1], outputRange: [0, lift] }) },
                { scale: value.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) },
                { rotate: value.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${spot.rotate}deg`] }) },
              ],
            },
          ]}
        >
          <GlassBackdrop radius={999} />
          <EventTypeTag type={type} size="md" />
        </Animated.View>
      );
    });

  const pill = (
    <View style={[styles.pill, compact && styles.pillCompact, { backgroundColor: first.color + '1F' }]}>
      <Text style={[styles.pillText, { color: first.color }]} numberOfLines={1}>{label}</Text>
    </View>
  );

  return (
    <>
      <Pressable
        ref={anchorRef}
        onPress={onPress}
        onHoverIn={hover ? hoverIn : undefined}
        onHoverOut={hover ? hoverOut : undefined}
        onLongPress={!hover && rest.length ? openFromLongPress : undefined}
        delayLongPress={EVENT_TYPE_BURST_LONG_PRESS_MS}
        accessibilityLabel={t('events.typesA11y', { names: types.map((x) => x.name).join(', ') })}
        style={styles.anchor}
        {...({ tabIndex: -1 } as any)}
      >
        {pill}
        {hover && mounted && (
          <View style={styles.burstLayer} pointerEvents="box-none">{burst(goDown ? 1 : -1)}</View>
        )}
      </Pressable>

      {!hover && (
        <Modal visible={mounted} transparent animationType="none" onRequestClose={hide} statusBarTranslucent>
          {/* Raiz com o tamanho da janela: no react-native-web o container do
              Modal não tem altura própria, e um absoluteFill direto nele vira
              uma faixa de 0px (sem fundo escuro e sem capturar o toque). */}
          <View style={{ width: screenW, height: screenH }}>
          {/* Só fecha com um toque que COMEÇOU no fundo: o soltar do próprio
              toque longo que abriu cai aqui também e fecharia na hora. */}
          {/* tabIndex -1: com tabindex 0 a regra global de hover
              (lib/globalStyles.web.ts) força position: relative e o fundo
              deixa de cobrir a tela. Esc/voltar fecham via onRequestClose. */}
          <Pressable
            style={StyleSheet.absoluteFill}
            {...({ tabIndex: -1 } as any)}
            onPressIn={() => {
              backdropArmed.current = true;
            }}
            onPress={() => {
              if (backdropArmed.current) hide();
            }}
            accessibilityLabel={t('events.closeTypes')}
          >
            <Animated.View style={[StyleSheet.absoluteFill, styles.dim, { opacity: dim }]} />
          </Pressable>
          {anchor && (
            <View
              pointerEvents="none"
              style={[
                styles.modalAnchor,
                {
                  left: anchor.x,
                  top: goDown ? anchor.y : undefined,
                  bottom: goDown ? undefined : screenH - anchor.y - anchor.h,
                  minWidth: anchor.w,
                  height: anchor.h,
                },
              ]}
            >
              {/* Fundo opaco: o tom da pílula é translúcido e, por cima da
                  tela escurecida, ela também ficaria apagada. */}
              <View style={styles.pillLifted}>{pill}</View>
              <View style={styles.burstLayer} pointerEvents="none">{burst(goDown ? 1 : -1)}</View>
            </View>
          )}
          </View>
        </Modal>
      )}
    </>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  list: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  tag: { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, maxWidth: 180 },
  tagMd: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  tagText: { fontSize: 11, fontWeight: '700' },
  tagTextMd: { fontSize: 12 },
  anchor: { position: 'relative', borderRadius: 8, maxWidth: 150 },
  pill: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  pillCompact: { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6 },
  pillText: { fontSize: 11, fontWeight: '700' },
  pillLifted: { alignSelf: 'flex-start', borderRadius: 8, backgroundColor: Colors.surface },
  // As tags extras nascem exatamente em cima da pílula (mesmo canto) e
  // daí "pulam" pra posição delas via translateY.
  burstLayer: { position: 'absolute', left: 0, top: 0, bottom: 0, right: 0, zIndex: 30 },
  // Vidro por baixo do tom da tag (glassSurface no JSX): ela flutua por cima da lista.
  burstTag: { position: 'absolute', left: 0, borderRadius: 999 },
  dim: { backgroundColor: 'rgba(2, 6, 23, 0.55)' },
  modalAnchor: { position: 'absolute', justifyContent: 'center' },
});
