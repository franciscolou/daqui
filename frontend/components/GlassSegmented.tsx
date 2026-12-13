// Seletor segmentado com polegar líquido (ex.: "Tudo" / "No recorte do mapa").
// Web: o polegar desliza numa mola e, enquanto anda ou é arrastado, levanta
// como lente de vidro por cima das opções — dá pra clicar e arrastar com o
// mouse (ver lib/liquidSlider.web.ts). Nativo: o polegar só desliza
// (Animated), sem lente.
//
// O visual fica com quem usa: `trackStyle` (o trilho), `optionStyle` (cada
// opção — sem fundo de ativo, quem marca o ativo é o polegar) e `thumbStyle`
// (a pílula do ativo). `radius` é o raio do polegar (o mesmo da opção) e
// `inset` o padding vertical do trilho (o polegar ocupa a altura da opção).

import { ReactNode, startTransition, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Animated, Platform, StyleProp, StyleSheet, TouchableOpacity, View, ViewStyle } from 'react-native';
import { Palette } from '../constants/Colors';
import { LIQUID_SLIDER_SPRING_DAMPING, LIQUID_SLIDER_SPRING_STIFFNESS } from '../constants/config';
import { attachLiquidSlider } from '../lib/liquidSlider';
import { useThemedStyles } from '../lib/theme';

export type GlassSegmentedItem<K extends string> = {
  key: K;
  render: (active: boolean) => ReactNode;
  accessibilityLabel?: string;
};

type Layout = { left: number; width: number };

export function GlassSegmented<K extends string>({
  items,
  value,
  onChange,
  radius,
  inset = 3,
  trackStyle,
  optionStyle,
  thumbStyle,
  accessibilityRole = 'tablist',
  accessibilityLabel,
}: {
  items: GlassSegmentedItem<K>[];
  value: K;
  onChange: (key: K) => void;
  radius: number;
  inset?: number;
  trackStyle?: StyleProp<ViewStyle>;
  optionStyle?: StyleProp<ViewStyle>;
  thumbStyle?: StyleProp<ViewStyle>;
  accessibilityRole?: 'tablist' | 'radiogroup';
  accessibilityLabel?: string;
}) {
  const styles = useThemedStyles(makeStyles);
  // O polegar anda na hora (estado local, render barato) e a troca de quem
  // usa vai como transição: a tela por trás (ex.: o mapa, que re-renderiza a
  // lista toda) pode demorar sem segurar a animação nem o toque.
  const [pending, setPending] = useState<K | null>(null);
  const [seenValue, setSeenValue] = useState(value);
  if (seenValue !== value) {
    setSeenValue(value);
    setPending(null);
  }
  const shown = pending ?? value;
  const index = Math.max(0, items.findIndex((i) => i.key === shown));
  const select = (key: K) => {
    if (key === shown) return;
    setPending(key);
    startTransition(() => onChange(key));
  };
  const itemRole = accessibilityRole === 'tablist' ? 'tab' : 'radio';

  const trackRef = useRef<View>(null);
  const thumbRef = useRef<View>(null);
  const lensRef = useRef<View>(null);
  const optionRefs = useRef<(View | null)[]>([]);
  const latest = useRef({ items, select, index });
  useLayoutEffect(() => {
    latest.current = { items, select, index };
  });
  const engine = useRef<ReturnType<typeof attachLiquidSlider> | null>(null);

  // ── Web ──
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const track = trackRef.current as unknown as HTMLElement | null;
    const thumb = thumbRef.current as unknown as HTMLElement | null;
    const lens = lensRef.current as unknown as HTMLElement | null;
    if (!track || !thumb || !lens) return;
    const eng = attachLiquidSlider({
      track,
      thumb,
      lens,
      slots: () =>
        optionRefs.current.map((r) => {
          const el = r as unknown as HTMLElement | null;
          return { left: el?.offsetLeft ?? 0, width: el?.offsetWidth ?? 0 };
        }),
      index: latest.current.index,
      radius,
      liftGrowX: 8,
      liftGrowY: 6,
      onSelect: (i) => {
        const item = latest.current.items[i];
        if (item) latest.current.select(item.key);
      },
    });
    engine.current = eng;
    return () => {
      eng.destroy();
      engine.current = null;
    };
  }, [items.length, radius]);

  useEffect(() => {
    engine.current?.setIndex(index);
  }, [index]);

  // ── Nativo ──
  const [layouts, setLayouts] = useState<Layout[]>([]);
  const [left] = useState(() => new Animated.Value(0));
  const [width] = useState(() => new Animated.Value(0));
  const placed = useRef(false);
  const target = layouts[index];
  useEffect(() => {
    if (Platform.OS === 'web' || !target) return;
    if (!placed.current) {
      placed.current = true;
      left.setValue(target.left);
      width.setValue(target.width);
      return;
    }
    const spring = { stiffness: LIQUID_SLIDER_SPRING_STIFFNESS, damping: LIQUID_SLIDER_SPRING_DAMPING, mass: 1, useNativeDriver: false };
    Animated.parallel([
      Animated.spring(left, { ...spring, toValue: target.left }),
      Animated.spring(width, { ...spring, toValue: target.width }),
    ]).start();
  }, [target, left, width]);

  const web = Platform.OS === 'web';
  return (
    <View
      ref={trackRef}
      style={[trackStyle, web && styles.noSelect]}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
    >
      <Animated.View
        ref={thumbRef}
        pointerEvents="none"
        style={[styles.thumb, { top: inset, bottom: inset, borderRadius: radius }, thumbStyle, !web && { left, width }]}
      />
      {items.map((item, i) => {
        const active = i === index;
        return (
          <TouchableOpacity
            key={item.key}
            ref={(el) => {
              optionRefs.current[i] = el;
            }}
            style={[optionStyle, styles.option, { borderRadius: radius }]}
            onPress={() => select(item.key)}
            onLayout={
              web
                ? undefined
                : (e) => {
                    const { x, width: w } = e.nativeEvent.layout;
                    setLayouts((prev) => {
                      const next = [...prev];
                      next[i] = { left: x, width: w };
                      return next;
                    });
                  }
            }
            activeOpacity={0.85}
            accessibilityRole={itemRole}
            accessibilityState={itemRole === 'tab' ? { selected: active } : { checked: active }}
            accessibilityLabel={item.accessibilityLabel}
          >
            {item.render(active)}
          </TouchableOpacity>
        );
      })}
      {web && <View ref={lensRef} pointerEvents="none" style={[styles.lens, { top: inset, bottom: inset, borderRadius: radius }]} />}
    </View>
  );
}

const makeStyles = (Colors: Palette) =>
  StyleSheet.create({
    noSelect: { userSelect: 'none' } as ViewStyle,
    // Topo/base pelo padding do trilho: o polegar ocupa a altura das opções.
    thumb: { position: 'absolute', left: 0, width: 0 },
    option: { zIndex: 1 },
    lens: {
      position: 'absolute',
      left: 0,
      width: 0,
      zIndex: 2,
      opacity: 0,
      backgroundColor: Colors.glass.lensTint,
      borderWidth: 1,
      borderColor: Colors.glass.border,
      ...Colors.shadow.md,
    },
  });
