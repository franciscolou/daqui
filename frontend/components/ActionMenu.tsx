import { useState } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Palette } from '../constants/Colors';
import { ACTION_MENU_APPEAR_MS, ACTION_MENU_GAP } from '../constants/config';
import { AnchorRect, lastMenuAnchor } from '../lib/menuAnchor';
import { useTheme, useThemedStyles } from '../lib/theme';
import { useReducedMotion } from '../lib/useReducedMotion';
import { GlassBackdrop, glassSurface } from '../lib/glass';
import { ModalGlassScope } from '../lib/rootBlurTarget';

export interface ActionMenuOption {
  key: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  destructive?: boolean;
  onPress: () => void;
}

const EDGE = 8; // distância mínima das bordas da janela

/**
 * Menu de contexto (o "..." de posts/comentários/perfis, repostar, anexar,
 * exportar...). Abre colado no botão que o originou (`lib/menuAnchor.ts`
 * guarda de onde veio o último toque/clique) — abaixo dele, ou acima quando
 * não cabe; alinhado pela direita se o botão está na metade direita da tela.
 * Sem escurecer a tela: tocar fora (ou Esc) fecha.
 */
export default function ActionMenu({
  visible,
  onClose,
  options,
}: {
  visible: boolean;
  onClose: () => void;
  options: ActionMenuOption[];
}) {
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { width: winW, height: winH } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(0));

  // Âncora lida no instante em que o menu abre (e não a cada render).
  const [openedFor, setOpenedFor] = useState(false);
  const [anchor, setAnchor] = useState<AnchorRect | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  if (visible !== openedFor) {
    setOpenedFor(visible);
    if (visible) {
      setAnchor(lastMenuAnchor());
      setSize(null);
    }
  }

  // Uma opção só: sem respiro em volta, o hover ocupa a caixa inteira.
  const single = options.length === 1;

  let left = 0;
  let top = 0;
  let above = false;
  let alignRight = false;
  if (size) {
    if (anchor) {
      alignRight = anchor.x + anchor.width / 2 > winW / 2;
      left = alignRight ? anchor.x + anchor.width - size.w : anchor.x;
      top = anchor.y + anchor.height + ACTION_MENU_GAP;
      if (top + size.h > winH - EDGE && anchor.y - ACTION_MENU_GAP - size.h >= EDGE) {
        above = true;
        top = anchor.y - ACTION_MENU_GAP - size.h;
      }
    } else {
      left = (winW - size.w) / 2;
      top = (winH - size.h) / 2;
    }
    left = Math.min(Math.max(EDGE, left), winW - size.w - EDGE);
    top = Math.min(Math.max(EDGE, top), winH - size.h - EDGE);
  }

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose}>
      <ModalGlassScope>
      <View style={{ width: winW, height: winH }}>
        {/* tabIndex -1: a regra global de hover da web põe position:relative
            em div[tabindex="0"], o que anularia o absoluteFill. */}
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} tabIndex={-1} />
        <Animated.View
          accessibilityRole="menu"
          onLayout={(e) => {
            if (size) return;
            const { width, height } = e.nativeEvent.layout;
            setSize({ w: width, h: height });
            progress.setValue(0);
            Animated.timing(progress, {
              toValue: 1,
              duration: reduceMotion ? 0 : ACTION_MENU_APPEAR_MS,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: false,
            }).start();
          }}
          style={[
            styles.card,
            glassSurface(Colors, 12),
            single && styles.cardSingle,
            {
              left,
              top,
              opacity: size ? progress : 0,
              transformOrigin: `${above ? 'bottom' : 'top'} ${alignRight ? 'right' : 'left'}`,
              transform: [
                { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) },
                { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [above ? 4 : -4, 0] }) },
              ],
            },
          ]}
        >
          <GlassBackdrop radius={12} />
          {options.map((opt) => (
            <TouchableOpacity
              key={opt.key}
              style={[styles.option, single && styles.optionSingle]}
              onPress={() => {
                onClose();
                opt.onPress();
              }}
              activeOpacity={0.7}
              accessibilityRole="menuitem"
            >
              <Ionicons
                name={opt.icon}
                size={17}
                color={opt.destructive ? Colors.error : Colors.textSecondary}
              />
              <Text style={[styles.optionText, opt.destructive && { color: Colors.error }]} numberOfLines={1}>
                {opt.label}
              </Text>
            </TouchableOpacity>
          ))}
        </Animated.View>
      </View>
      </ModalGlassScope>
      </Modal>
  );
}

const makeStyles = (Colors: Palette) =>
  StyleSheet.create({
    card: {
      position: 'absolute',
      minWidth: 200,
      maxWidth: 300,
      padding: 4,
    },
    cardSingle: { padding: 0 },
    option: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: 8,
    },
    // Raio da caixa menos a borda de 1px, pro hover encaixar no contorno.
    optionSingle: { borderRadius: 11, paddingVertical: 12 },
    optionText: { fontSize: 14, fontWeight: '600', color: Colors.text, flexShrink: 1 },
  });
