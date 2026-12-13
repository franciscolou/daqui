import { StyleSheet } from 'react-native';

// Botão só de ícone (X de fechar/limpar): a película global de hover da web
// pega o retângulo do próprio botão — sem raio e sem folga, saía um quadrado
// colado no ícone. Folga de 4px pra fora (margem negativa: não mexe no
// layout) e círculo. O raio precisa estar no próprio Touchable (ver
// lib/hoverGlass.web.ts).
export const ROUND_ICON_HIT = StyleSheet.create({ s: { padding: 4, margin: -4, borderRadius: 999 } }).s;
