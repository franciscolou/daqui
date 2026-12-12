// Switch liga/desliga com polegar líquido na web: clicar alterna (o polegar
// desliza e levanta como lente de vidro no caminho); dá pra arrastar o
// polegar com o mouse — ao soltar, fica do lado em que parou — e o trilho vai
// trocando de cor junto. Mesmo motor do GlassSegmented
// (lib/liquidSlider.web.ts). Nativo: o Switch do sistema.

import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, Switch, View } from 'react-native';
import { Palette } from '../constants/Colors';
import { attachLiquidSlider } from '../lib/liquidSlider';
import { useTheme, useThemedStyles } from '../lib/theme';

const PAD = 2;
// "sm": versão compacta (controle por cima do mapa).
const SIZES = { md: { w: 46, h: 28 }, sm: { w: 40, h: 22 } } as const;

export function GlassSwitch({
  value,
  onValueChange,
  disabled,
  trackColor,
  accessibilityLabel,
  size = 'md',
  icon,
}: {
  value: boolean;
  onValueChange?: (value: boolean) => void;
  disabled?: boolean;
  trackColor?: { false?: string; true?: string };
  accessibilityLabel?: string;
  size?: keyof typeof SIZES;
  // Ícone no trecho do trilho que o polegar não cobre: `on` à esquerda
  // (aparece ligado), `off` à direita (desligado); troca junto com o polegar.
  icon?: { on: ReactNode; off: ReactNode };
}) {
  const TRACK_W = SIZES[size].w;
  const TRACK_H = SIZES[size].h;
  const KNOB = TRACK_H - PAD * 2;
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const off = trackColor?.false ?? Colors.border;
  const on = trackColor?.true ?? Colors.primary;

  const trackRef = useRef<View>(null);
  const fillRef = useRef<View>(null);
  const thumbRef = useRef<View>(null);
  const lensRef = useRef<View>(null);
  const iconOnRef = useRef<View>(null);
  const iconOffRef = useRef<View>(null);
  const engine = useRef<ReturnType<typeof attachLiquidSlider> | null>(null);
  const latest = useRef({ value, onValueChange, disabled });
  useLayoutEffect(() => {
    latest.current = { value, onValueChange, disabled };
  });

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const track = trackRef.current as unknown as HTMLElement | null;
    const fill = fillRef.current as unknown as HTMLElement | null;
    const thumb = thumbRef.current as unknown as HTMLElement | null;
    const lens = lensRef.current as unknown as HTMLElement | null;
    if (!track || !fill || !thumb || !lens) return;
    const eng = attachLiquidSlider({
      track,
      thumb,
      lens,
      slots: () => [
        { left: PAD, width: KNOB },
        { left: TRACK_W - PAD - KNOB, width: KNOB },
      ],
      index: latest.current.value ? 1 : 0,
      radius: KNOB / 2,
      // Levantado, o polegar vira uma pílula de vidro mais larga que alta.
      liftGrowX: 10,
      liftGrowY: 4,
      liftedThumbOpacity: 0.15,
      onSelect: (i) => {
        const next = i === 1;
        if (next !== latest.current.value) latest.current.onValueChange?.(next);
      },
      onProgress: (p) => {
        fill.style.opacity = p.toFixed(3);
        const on = iconOnRef.current as unknown as HTMLElement | null;
        const offIcon = iconOffRef.current as unknown as HTMLElement | null;
        if (on) on.style.opacity = p.toFixed(3);
        if (offIcon) offIcon.style.opacity = (1 - p).toFixed(3);
      },
      disabled: () => !!latest.current.disabled,
    });
    engine.current = eng;
    return () => {
      eng.destroy();
      engine.current = null;
    };
  }, [TRACK_W, KNOB]);

  useEffect(() => {
    engine.current?.setIndex(value ? 1 : 0);
  }, [value]);

  if (Platform.OS !== 'web') {
    return (
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ false: off, true: on }}
        thumbColor="#fff"
        accessibilityLabel={accessibilityLabel}
      />
    );
  }

  return (
    <Pressable
      ref={trackRef}
      onPress={() => onValueChange?.(!value)}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.track,
        { width: TRACK_W, height: TRACK_H, borderRadius: TRACK_H / 2, backgroundColor: off },
        disabled && styles.disabled,
      ]}
    >
      <View ref={fillRef} pointerEvents="none" style={[styles.fill, { borderRadius: TRACK_H / 2, backgroundColor: on }]} />
      {icon && (
        <>
          <View ref={iconOnRef} pointerEvents="none" style={[styles.icon, { left: 0, width: TRACK_W - KNOB - PAD, opacity: value ? 1 : 0 }]}>
            {icon.on}
          </View>
          <View ref={iconOffRef} pointerEvents="none" style={[styles.icon, { right: 0, width: TRACK_W - KNOB - PAD, opacity: value ? 0 : 1 }]}>
            {icon.off}
          </View>
        </>
      )}
      <View ref={thumbRef} pointerEvents="none" style={[styles.knob, { width: KNOB, height: KNOB, borderRadius: KNOB / 2 }]} />
      <View ref={lensRef} pointerEvents="none" style={[styles.lens, { width: KNOB, height: KNOB, borderRadius: KNOB / 2 }]} />
    </Pressable>
  );
}

const makeStyles = (Colors: Palette) =>
  StyleSheet.create({
    track: {
      flexShrink: 0,
      userSelect: 'none',
    },
    disabled: { opacity: 0.5 },
    fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0 },
    icon: { position: 'absolute', top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
    knob: {
      position: 'absolute',
      top: PAD,
      left: PAD,
      backgroundColor: '#fff',
      boxShadow: '0px 1px 3px rgba(15,23,42,0.25)',
    },
    lens: {
      position: 'absolute',
      top: PAD,
      left: PAD,
      opacity: 0,
      backgroundColor: Colors.glass.lensTint,
      borderWidth: 1,
      borderColor: Colors.glass.border,
      ...Colors.shadow.md,
    },
  });
