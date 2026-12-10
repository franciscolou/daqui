// Coração de curtir: ao curtir, gira uma volta em profundidade (em torno do
// eixo vertical, como uma moeda) com um leve "pulo" e só no fim fica vermelho; descurtir volta na
// hora. Duas camadas empilhadas (contorno cinza + cheio vermelho, este com a
// opacidade ligada ao fim do giro), pra não precisar de estado extra.

import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LIKE_SPIN_MS } from '../constants/config';
import { useTheme } from '../lib/theme';

export function LikeHeart({ liked, size, color }: { liked: boolean; size: number; color?: string }) {
  const Colors = useTheme();
  const [spin] = useState(() => new Animated.Value(liked ? 1 : 0));
  const prev = useRef(liked);

  useEffect(() => {
    if (liked === prev.current) return;
    prev.current = liked;
    spin.stopAnimation();
    spin.setValue(0);
    if (!liked) return;
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduced) => {
        if (cancelled) return;
        if (reduced) spin.setValue(1);
        else
          Animated.timing(spin, {
            toValue: 1,
            duration: LIKE_SPIN_MS,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: Platform.OS !== 'web',
          }).start();
      });
    return () => {
      cancelled = true;
    };
  }, [liked, spin]);

  const transform = [
    { perspective: size * 8 },
    { rotateY: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) },
    { scale: spin.interpolate({ inputRange: [0, 0.45, 1], outputRange: [1, 1.3, 1] }) },
  ];
  // Fica vermelho no fim da volta (últimos ~15%).
  const fillOpacity = liked ? spin.interpolate({ inputRange: [0, 0.82, 1], outputRange: [0, 0, 1] }) : 0;
  // O contorno sai junto (senão a borda cinza aparece no antisserrilhado).
  const outlineOpacity = liked ? spin.interpolate({ inputRange: [0, 0.82, 1], outputRange: [1, 1, 0] }) : 1;

  return (
    <Animated.View style={{ width: size, height: size, transform }}>
      <Animated.View style={{ opacity: outlineOpacity }}>
        <Ionicons name="heart-outline" size={size} color={color ?? Colors.textTertiary} />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: fillOpacity }]} pointerEvents="none">
        <Ionicons name="heart" size={size} color={Colors.error} />
      </Animated.View>
    </Animated.View>
  );
}

