// Switch liga/desliga com polegar líquido na web: clicar alterna (o polegar
// desliza e levanta como lente de vidro no caminho); dá pra arrastar o
// polegar com o mouse — ao soltar, fica do lado em que parou — e o trilho vai
// trocando de cor junto. Mesmo motor do GlassSegmented
// (lib/liquidSlider.web.ts). Nativo: o Switch do sistema.

import { useEffect, useLayoutEffect, useRef } from 'react';
import { Platform, Pressable, StyleSheet, Switch, View } from 'react-native';
import { Palette } from '../constants/Colors';
import { attachLiquidSlider } from '../lib/liquidSlider';
import { useTheme, useThemedStyles } from '../lib/theme';

const TRACK_W = 46;
const TRACK_H = 28;
const PAD = 2;
const KNOB = TRACK_H - PAD * 2;

export function GlassSwitch({
  value,
  onValueChange,
  disabled,
  trackColor,
  accessibilityLabel,
}: {
  value: boolean;
  onValueChange?: (value: boolean) => void;
  disabled?: boolean;
  trackColor?: { false?: string; true?: string };
  accessibilityLabel?: string;
}) {
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const off = trackColor?.false ?? Colors.border;
  const on = trackColor?.true ?? Colors.primary;

  const trackRef = useRef<View>(null);
  const fillRef = useRef<View>(null);
  const thumbRef = useRef<View>(null);
  const lensRef = useRef<View>(null);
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
      },
      disabled: () => !!latest.current.disabled,
    });
    engine.current = eng;
    return () => {
      eng.destroy();
      engine.current = null;
    };
  }, []);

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
      style={[styles.track, { backgroundColor: off }, disabled && styles.disabled]}
    >
      <View ref={fillRef} pointerEvents="none" style={[styles.fill, { backgroundColor: on }]} />
      <View ref={thumbRef} pointerEvents="none" style={styles.knob} />
      <View ref={lensRef} pointerEvents="none" style={styles.lens} />
    </Pressable>
  );
}

const makeStyles = (Colors: Palette) =>
  StyleSheet.create({
    track: {
      width: TRACK_W,
      height: TRACK_H,
      borderRadius: TRACK_H / 2,
      flexShrink: 0,
      userSelect: 'none',
    },
    disabled: { opacity: 0.5 },
    fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: TRACK_H / 2, opacity: 0 },
    knob: {
      position: 'absolute',
      top: PAD,
      left: PAD,
      width: KNOB,
      height: KNOB,
      borderRadius: KNOB / 2,
      backgroundColor: '#fff',
      boxShadow: '0px 1px 3px rgba(15,23,42,0.25)',
    },
    lens: {
      position: 'absolute',
      top: PAD,
      left: PAD,
      width: KNOB,
      height: KNOB,
      borderRadius: KNOB / 2,
      opacity: 0,
      backgroundColor: Colors.glass.lensTint,
      borderWidth: 1,
      borderColor: Colors.glass.border,
      ...Colors.shadow.md,
    },
  });
