// Nativo: BlurView faz o desfoque (a View não tem backdrop-filter) e, ao
// surgir, um reflexo atravessa o vidro uma vez. Refração por mapa de
// deslocamento e a deformação elástica no toque são só da web
// (glassBackdrop.web.tsx) — aqui o card não expõe o nó pra deformar.

import { type RefObject, useEffect } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from './theme';
import { rootBlurTarget, useInModalGlass } from './rootBlurTarget';

// Aqui não há reação ao toque; `interactive={false}` (diálogos) só troca pelo
// vidro fosco quase opaco, igual à web (ver glassBackdrop.web.tsx).
//
// Android: o BlurView do expo-blur só desfoca de verdade apontado pra um
// `BlurTargetView` com o conteúdo de trás (`blurTarget`) — sem ele, o padrão
// (`blurMethod: 'none'`) é só um véu translúcido, sem desfoque nenhum. Quem
// quer o vidro de verdade embrulha o fundo num BlurTargetView e passa a ref
// (ex.: components/MapFullscreen). `tint`: véu por cima (ver web).
export function GlassBackdrop({
  radius = 14,
  interactive = true,
  tint,
  blurTarget,
}: {
  radius?: number;
  interactive?: boolean;
  tint?: string;
  blurTarget?: RefObject<View | null>;
  gel?: boolean; // só web (no nativo o vidro não deforma)
}) {
  const Colors = useTheme();
  // Dentro de <Modal> (ModalGlassScope), desfoca o app de trás pelo alvo da
  // raiz — ver lib/rootBlurTarget.tsx.
  const inModal = useInModalGlass();
  const target = blurTarget ?? (inModal ? rootBlurTarget : undefined);
  const reducedMotion = useReducedMotion();
  const sweep = useSharedValue(reducedMotion ? 1 : 0);
  useEffect(() => {
    if (reducedMotion) return;
    sweep.value = withTiming(1, { duration: 700, easing: Easing.out(Easing.cubic) });
  }, [sweep, reducedMotion]);
  const sweepStyle = useAnimatedStyle(() => ({
    opacity: 1 - sweep.value,
    transform: [{ translateX: `${-100 + sweep.value * 200}%` }],
  }));
  if (!interactive) {
    return (
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]}>
        <BlurView intensity={30} tint={Colors.glass.blurTint} style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: Colors.glass.dialogFill }]} />
      </View>
    );
  }
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]}>
      <BlurView
        intensity={40}
        tint={Colors.glass.blurTint}
        style={StyleSheet.absoluteFill}
        {...(target && Platform.OS === 'android'
          ? { blurTarget: target, blurMethod: 'dimezisBlurViewSdk31Plus' as const }
          : null)}
      />
      {!!tint && <View style={[StyleSheet.absoluteFill, { backgroundColor: tint }]} />}
      <LinearGradient
        colors={Colors.glass.sheen}
        locations={[0, 0.45, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.9, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <Animated.View style={[StyleSheet.absoluteFill, sweepStyle]}>
        <LinearGradient
          colors={['rgba(255,255,255,0)', Colors.glass.highlight, 'rgba(255,255,255,0)']}
          start={{ x: 0, y: 0.3 }}
          end={{ x: 1, y: 0.7 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
    </View>
  );
}
