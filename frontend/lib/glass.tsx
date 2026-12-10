// "Liquid glass": material dos popovers, menus, tooltips, banners e diálogos
// que entram animados. Duas peças, usadas juntas:
//
//   <Animated.View style={[styles.card, glassSurface(Colors, 14)]}>
//     <GlassBackdrop radius={14} />
//     ...conteúdo
//   </Animated.View>
//
// - `glassSurface`: tom translúcido, aro claro e sombra do card.
// - `GlassBackdrop`: camada absoluta (sem toque) que faz o vidro de verdade —
//   desfoque + refração do que está atrás, reflexo, brilho especular que
//   segue o cursor e a deformação de gel ao surgir/pressionar/arrastar (web);
//   BlurView + reflexo ao surgir (nativo).
//
// Tokens por tema em constants/Colors.ts (`glass`).

import { Platform, type ViewStyle } from 'react-native';
import { Palette } from '../constants/Colors';

export function glassSurface(Colors: Palette, radius = 14): ViewStyle {
  const web = Platform.OS === 'web';
  return {
    borderRadius: radius,
    borderWidth: 1,
    borderColor: Colors.glass.border,
    backgroundColor: web ? Colors.glass.fill : Colors.glass.fillNative,
    ...(web
      ? ({
          boxShadow: `${Colors.glass.shadow}, inset 0px 1px 0px ${Colors.glass.highlight}, inset 0px -1px 0px ${Colors.glass.edge}`,
        } as ViewStyle)
      : ({ boxShadow: Colors.glass.shadow } as ViewStyle)),
  };
}

// Implementação por plataforma: glassBackdrop.web.tsx (refração, brilho que
// segue o cursor, deformação elástica) e glassBackdrop.tsx (nativo).
export { GlassBackdrop } from './glassBackdrop';
