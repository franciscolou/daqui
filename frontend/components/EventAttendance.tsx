import { useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, Animated, Easing, Platform, type GestureResponderEvent } from 'react-native';
import { FontAwesome5, Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { Palette } from '../constants/Colors';
import { AttendanceStatus, Post } from '../data/mock';
import { api } from '../lib/api';
import { trackClick } from '../lib/analytics';
import { useT } from '../lib/i18n';
import { formatCompactNumber } from './charts/chartUtils';
import {
  EVENT_ATTENDANCE_HOVER_IN_MS as HOVER_FADE_IN_MS,
  EVENT_ATTENDANCE_HOVER_OUT_MS as HOVER_FADE_OUT_MS,
  EVENT_ATTENDANCE_RIPPLE_MS as RIPPLE_MS,
} from '../constants/config';
import { getPostStatus } from '../lib/postStatus';
import { useTheme, useThemedStyles } from '../lib/theme';

/**
 * Confirmação de presença num evento: "Quero ir" e "Vou" (exclusivos —
 * tocar no marcado desmarca), cada um com a própria contagem. Atualização
 * otimista, com rollback se falhar. Evento encerrado só mostra quantos foram.
 * Usado no `PostCard` (feed/perfil) e na tela do post. O estado parte do
 * `post` recebido; post recarregado por fora pede um `key` novo.
 */
export default function EventAttendance({
  post,
  onChange,
  spaced,
}: {
  post: Post;
  onChange?: (updated: Post) => void;
  // Mídia logo abaixo: um respiro maior antes dela.
  spaced?: boolean;
}) {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [status, setStatus] = useState<AttendanceStatus | null>(post.myAttendance ?? null);
  const [going, setGoing] = useState(post.goingCount ?? 0);
  const [interested, setInterested] = useState(post.interestedCount ?? 0);
  const [busy, setBusy] = useState(false);

  if (post.category !== 'evento') return null;
  const ended = getPostStatus(post) === 'expired';

  if (ended) {
    if (!going) return null;
    return (
      <View style={styles.ended}>
        <Ionicons name="people-outline" size={14} color={Colors.textTertiary} />
        <Text style={styles.summary}>{t('post.attendance.wentCount', { count: going })}</Text>
      </View>
    );
  }

  const choose = async (next: AttendanceStatus) => {
    if (busy) return;
    const target = status === next ? null : next;
    const prev = { status, going, interested };
    const delta = (s: AttendanceStatus) => (target === s ? 1 : 0) - (status === s ? 1 : 0);
    trackClick(target ? `event_${target}` : 'event_attendance_clear');
    setStatus(target);
    setGoing((n) => Math.max(0, n + delta('going')));
    setInterested((n) => Math.max(0, n + delta('interested')));
    setBusy(true);
    try {
      const updated = await api.setAttendance(post.id, target);
      setStatus(updated.myAttendance ?? null);
      setGoing(updated.goingCount ?? 0);
      setInterested(updated.interestedCount ?? 0);
      onChange?.(updated);
    } catch {
      setStatus(prev.status);
      setGoing(prev.going);
      setInterested(prev.interested);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.row, spaced && styles.rowSpaced]}>
      <AttendanceButton
        label={t('post.attendance.interested')}
        count={interested}
        selected={status === 'interested'}
        color={Colors.category.evento}
        icon={(filled, color) => <FontAwesome5 name="hand-point-up" solid={filled} size={14} color={color} />}
        onPress={() => choose('interested')}
      />
      <AttendanceButton
        label={t('post.attendance.going')}
        count={going}
        selected={status === 'going'}
        color={Colors.primary}
        icon={(filled, color) => <MaterialCommunityIcons name={filled ? 'check-bold' : 'check'} size={17} color={color} />}
        onPress={() => choose('going')}
      />
    </View>
  );
}

/** Mistura a cor com branco (0–1) — o tom do "pulso" do clique, mais claro que o hover. */
function lighten(hex: string, amount: number): string {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16);
  const mix = (c: number) => Math.round(c + (255 - c) * amount).toString(16).padStart(2, '0');
  return `#${mix((n >> 16) & 255)}${mix((n >> 8) & 255)}${mix(n & 255)}`;
}

/**
 * Botão sem contorno, alinhado com a linha de ações do post. O chip (fundo
 * tingido) só aparece no hover — entra/sai num fade rápido — e já mostra o
 * ícone preenchido e a cor de marcado; marcado fica só com o ícone
 * preenchido e o texto colorido. Cada clique solta o próprio pulso, num tom
 * mais claro, a partir do ponto tocado até cobrir o chip (cliques seguidos
 * não interrompem os anteriores).
 */
function AttendanceButton({
  label,
  count,
  selected,
  color,
  icon,
  onPress,
}: {
  label: string;
  count: number;
  selected: boolean;
  color: string;
  icon: (filled: boolean, color: string) => React.ReactNode;
  onPress: () => void;
}) {
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [hovered, setHovered] = useState(false);
  const [hover] = useState(() => new Animated.Value(0));
  const size = useRef({ w: 0, h: 0 });
  const nodeRef = useRef<View>(null);
  const rippleSeq = useRef(0);
  const [ripples, setRipples] = useState<{ id: number; x: number; y: number; r: number; value: Animated.Value }[]>([]);
  const nativeDriver = Platform.OS !== 'web';
  const on = selected || hovered;

  const setHover = (next: boolean) => {
    setHovered(next);
    Animated.timing(hover, {
      toValue: next ? 1 : 0,
      duration: next ? HOVER_FADE_IN_MS : HOVER_FADE_OUT_MS,
      easing: Easing.out(Easing.quad),
      useNativeDriver: nativeDriver,
    }).start();
  };

  const pulse = (e: GestureResponderEvent) => {
    const { w, h } = size.current;
    let x = e.nativeEvent.locationX;
    let y = e.nativeEvent.locationY;
    if (Platform.OS === 'web') {
      // locationX na web é relativo ao alvo (pode ser o texto de dentro) e
      // vem em px de tela (zoom) — mede contra a caixa do próprio botão.
      const el = nodeRef.current as unknown as HTMLElement | null;
      const rect = el?.getBoundingClientRect();
      const ne = e.nativeEvent as unknown as { pageX: number; pageY: number };
      if (rect && rect.width) {
        const ratio = w ? rect.width / w : 1;
        x = (ne.pageX - window.scrollX - rect.left) / ratio;
        y = (ne.pageY - window.scrollY - rect.top) / ratio;
      }
    }
    // Raio até o canto mais distante: o pulso sempre cobre o chip todo.
    const r = Math.max(Math.hypot(x, y), Math.hypot(w - x, y), Math.hypot(x, h - y), Math.hypot(w - x, h - y));
    const id = ++rippleSeq.current;
    const value = new Animated.Value(0);
    setRipples((list) => [...list.slice(-3), { id, x, y, r, value }]);
    Animated.timing(value, {
      toValue: 1,
      duration: RIPPLE_MS,
      easing: Easing.out(Easing.quad),
      useNativeDriver: nativeDriver,
    // Sai da lista no fim, termine ou não (nunca fica uma bola parada).
    }).start(() => setRipples((list) => list.filter((rp) => rp.id !== id)));
  };

  return (
    <Pressable
      ref={nodeRef}
      onPress={onPress}
      onPressIn={pulse}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      onLayout={(e) => {
        size.current = { w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height };
      }}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={styles.btn}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          styles.chip,
          {
            backgroundColor: color + '1F',
            opacity: hover,
            transform: [{ scale: hover.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) }],
          },
        ]}
      />
      {ripples.map((rp) => (
        <Animated.View
          key={rp.id}
          pointerEvents="none"
          style={[
            styles.ripple,
            {
              left: rp.x - rp.r,
              top: rp.y - rp.r,
              width: rp.r * 2,
              height: rp.r * 2,
              borderRadius: rp.r,
              backgroundColor: lighten(color, 0.35) + '4D',
              opacity: rp.value.interpolate({ inputRange: [0, 0.6, 1], outputRange: [1, 1, 0] }),
              transform: [{ scale: rp.value.interpolate({ inputRange: [0, 1], outputRange: [0.05, 1] }) }],
            },
          ]}
        />
      ))}
      {icon(on, on ? color : Colors.textTertiary)}
      <Text style={[styles.btnText, on && { color }]}>
        {label}
        {count > 0 && (
          <Text style={[styles.btnCount, on && { color, opacity: 0.7 }]}>{` (${formatCompactNumber(count)})`}</Text>
        )}
      </Text>
    </Pressable>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  // Margem negativa: o ícone alinha com o texto do post, e o chip do hover
  // sobra pra fora como na linha de ações.
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexWrap: 'wrap',
    marginLeft: -9,
    marginTop: -2,
    marginBottom: 4,
  },
  // Antes de uma foto/vídeo: mais respiro até a mídia.
  rowSpaced: { marginBottom: 12 },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 6,
    overflow: 'hidden',
  },
  chip: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 999 },
  ripple: { position: 'absolute' },
  btnText: { fontSize: 13.5, lineHeight: 18, fontWeight: '700', color: Colors.textSecondary },
  btnCount: { fontWeight: '600', color: Colors.textTertiary },
  ended: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2, marginBottom: 6 },
  summary: { fontSize: 12.5, fontWeight: '600', color: Colors.textTertiary, flexShrink: 1 },
});
