// Skeleton loading: blocos no formato do conteúdo que vai chegar, pulsando
// devagar — usado no lugar do spinner nas telas de conteúdo (feed, conversas,
// notificações, perfil...). Spinner continua só em botão/ação pontual.
//
// Todos os blocos de uma mesma tela pulsam juntos: o valor animado vem de um
// único <SkeletonGroup> (cada preset abaixo já abre o seu), em vez de cada
// bloco ter o próprio relógio e sair de fase com os vizinhos.

import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { StyleSheet, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { Palette } from '../constants/Colors';
import { SKELETON_PULSE_MS } from '../constants/config';
import { useTheme, useThemedStyles } from '../lib/theme';

const PulseContext = createContext<SharedValue<number> | null>(null);

export function SkeletonGroup({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const pulse = useSharedValue(1);
  const reducedMotion = useReducedMotion();
  useEffect(() => {
    if (reducedMotion) return;
    pulse.value = withRepeat(
      withTiming(0.45, { duration: SKELETON_PULSE_MS, easing: Easing.inOut(Easing.quad) }),
      -1,
      true,
    );
    return () => cancelAnimation(pulse);
  }, [pulse, reducedMotion]);
  return (
    <PulseContext.Provider value={pulse}>
      <View style={style} accessibilityRole="progressbar" accessibilityState={{ busy: true }}>
        {children}
      </View>
    </PulseContext.Provider>
  );
}

export function Skeleton({
  width = '100%',
  height = 12,
  radius = 6,
  style,
}: {
  width?: DimensionValue;
  height?: DimensionValue;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const Colors = useTheme();
  const pulse = useContext(PulseContext);
  const animStyle = useAnimatedStyle(() => ({ opacity: pulse ? pulse.value : 1 }));
  return (
    <Animated.View
      style={[{ width, height, borderRadius: radius, backgroundColor: Colors.skeleton }, animStyle, style]}
    />
  );
}

const repeat = (count: number) => Array.from({ length: count }, (_, i) => i);

// Mesmo desenho do PostCard: avatar à esquerda, nome/@, texto e ações.
export function PostCardSkeleton({ count = 3, withMedia = true }: { count?: number; withMedia?: boolean }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <SkeletonGroup>
      {repeat(count).map((i) => (
        <View key={i} style={styles.postRow}>
          <Skeleton width={48} height={48} radius={24} />
          <View style={styles.postBody}>
            <View style={styles.inline}>
              <Skeleton width="34%" height={13} />
              <Skeleton width="20%" height={11} />
            </View>
            <Skeleton width="92%" height={12} style={styles.gapTop} />
            <Skeleton width="70%" height={12} style={styles.gapSmall} />
            {withMedia && i % 2 === 0 && <Skeleton height={170} radius={14} style={styles.gapTop} />}
            <View style={[styles.inline, styles.actions]}>
              {repeat(4).map((a) => (
                <Skeleton key={a} width={34} height={12} />
              ))}
            </View>
          </View>
        </View>
      ))}
    </SkeletonGroup>
  );
}

// Linha de lista (conversa, notificação, membro, grupo): avatar + 2 linhas.
export function ListRowSkeleton({
  count = 6,
  avatar = 'circle',
  trailing = false,
}: {
  count?: number;
  avatar?: 'circle' | 'square';
  trailing?: boolean;
}) {
  const styles = useThemedStyles(makeStyles);
  return (
    <SkeletonGroup>
      {repeat(count).map((i) => (
        <View key={i} style={styles.listRow}>
          <Skeleton width={46} height={46} radius={avatar === 'circle' ? 23 : 12} />
          <View style={styles.listBody}>
            <Skeleton width={`${45 + ((i * 17) % 30)}%`} height={13} />
            <Skeleton width={`${60 + ((i * 23) % 30)}%`} height={11} style={styles.gapSmall} />
          </View>
          {trailing && <Skeleton width={36} height={10} />}
        </View>
      ))}
    </SkeletonGroup>
  );
}

// Conversa: balões alternando os dois lados, larguras variadas.
const CHAT_PATTERN: { mine: boolean; width: DimensionValue; height: number }[] = [
  { mine: false, width: '58%', height: 38 },
  { mine: false, width: '40%', height: 38 },
  { mine: true, width: '52%', height: 38 },
  { mine: false, width: '66%', height: 56 },
  { mine: true, width: '36%', height: 38 },
  { mine: true, width: '60%', height: 56 },
  { mine: false, width: '46%', height: 38 },
];

export function ChatSkeleton() {
  const styles = useThemedStyles(makeStyles);
  return (
    <SkeletonGroup style={styles.chat}>
      {CHAT_PATTERN.map((b, i) => (
        <View key={i} style={[styles.chatRow, b.mine && styles.chatRowMine]}>
          <Skeleton width={b.width} height={b.height} radius={18} />
        </View>
      ))}
    </SkeletonGroup>
  );
}

// Tela de um post: autor grande, texto, mídia, ações e alguns comentários.
export function PostDetailSkeleton() {
  const styles = useThemedStyles(makeStyles);
  return (
    <SkeletonGroup style={styles.detail}>
      <View style={styles.inline}>
        <Skeleton width={48} height={48} radius={24} />
        <View style={styles.listBody}>
          <Skeleton width="40%" height={14} />
          <Skeleton width="25%" height={11} style={styles.gapSmall} />
        </View>
      </View>
      <Skeleton width="60%" height={20} style={styles.gapLarge} />
      <Skeleton width="96%" height={13} style={styles.gapTop} />
      <Skeleton width="88%" height={13} style={styles.gapSmall} />
      <Skeleton width="54%" height={13} style={styles.gapSmall} />
      <Skeleton height={220} radius={16} style={styles.gapLarge} />
      <View style={[styles.inline, styles.actions]}>
        {repeat(4).map((a) => (
          <Skeleton key={a} width={44} height={14} />
        ))}
      </View>
      <View style={styles.divider} />
      <ListRowSkeleton count={3} />
    </SkeletonGroup>
  );
}

// Perfil: capa, avatar sobreposto, nome/bio, números e o começo do feed.
export function ProfileSkeleton() {
  const styles = useThemedStyles(makeStyles);
  return (
    <SkeletonGroup>
      <Skeleton height={140} radius={0} />
      <View style={styles.profileHead}>
        <View style={styles.profileAvatar}>
          <Skeleton width={84} height={84} radius={42} />
        </View>
        <Skeleton width="45%" height={20} style={styles.gapTop} />
        <Skeleton width="28%" height={12} style={styles.gapSmall} />
        <Skeleton width="80%" height={12} style={styles.gapTop} />
        <View style={[styles.inline, styles.gapTop]}>
          {repeat(3).map((a) => (
            <Skeleton key={a} width={70} height={12} />
          ))}
        </View>
      </View>
      <PostCardSkeleton count={2} />
    </SkeletonGroup>
  );
}

// Grade de mídia (galeria de fotos/vídeos de uma conversa).
export function MediaGridSkeleton({ columns = 3, rows = 4, gap = 2 }: { columns?: number; rows?: number; gap?: number }) {
  return (
    <SkeletonGroup style={{ padding: gap, gap }}>
      {repeat(rows).map((r) => (
        <View key={r} style={{ flexDirection: 'row', gap }}>
          {repeat(columns).map((c) => (
            <Skeleton key={c} radius={0} height={undefined} style={{ flex: 1, aspectRatio: 1 }} />
          ))}
        </View>
      ))}
    </SkeletonGroup>
  );
}

const makeStyles = (Colors: Palette) =>
  StyleSheet.create({
    inline: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    gapSmall: { marginTop: 7 },
    gapTop: { marginTop: 12 },
    gapLarge: { marginTop: 18 },
    postRow: {
      flexDirection: 'row',
      gap: 12,
      paddingHorizontal: 16,
      paddingVertical: 16,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: Colors.border,
    },
    postBody: { flex: 1 },
    actions: { justifyContent: 'space-between', marginTop: 16, paddingRight: 24 },
    listRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
    listBody: { flex: 1 },
    chat: { flex: 1, justifyContent: 'flex-end', padding: 16, gap: 10 },
    chatRow: { flexDirection: 'row' },
    chatRowMine: { justifyContent: 'flex-end' },
    detail: { padding: 16 },
    divider: { height: StyleSheet.hairlineWidth, backgroundColor: Colors.border, marginVertical: 16, marginHorizontal: -16 },
    profileHead: { paddingHorizontal: 16, paddingBottom: 16 },
    profileAvatar: { marginTop: -42, alignSelf: 'flex-start', borderRadius: 46, borderWidth: 4, borderColor: Colors.background },
  });
