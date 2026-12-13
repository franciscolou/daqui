import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Palette } from '../constants/Colors';
import { useT } from '../lib/i18n';
import {
  dismissRateLimitNotice,
  latestRateLimit,
  subscribeRateLimit,
  useCountdown,
  type RateLimitEntry,
} from '../lib/rateLimit';
import { useTheme, useThemedStyles } from '../lib/theme';
import { GlassBackdrop, glassSurface } from '../lib/glass';
import { rootBlurTarget } from '../lib/rootBlurTarget';

// Ícone por ação limitada — o aviso "se adapta" à tela de onde veio o
// bloqueio (publicar, comentar, conversar, buscar…), com título/texto próprios
// em locales (`rateLimit.scopes.<scope>`).
const SCOPE_ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  'auth.login': 'lock-closed-outline',
  'auth.signup': 'person-add-outline',
  'auth.email': 'mail-outline',
  'posts.create': 'create-outline',
  'comments.create': 'chatbubble-outline',
  'messages.send': 'paper-plane-outline',
  reactions: 'heart-outline',
  'reports.create': 'flag-outline',
  'support.create': 'help-buoy-outline',
  search: 'search-outline',
  geo: 'location-outline',
  uploads: 'cloud-upload-outline',
  'ads.checkout': 'megaphone-outline',
};

/** Aviso global (topo da tela) quando o backend responde 429 — montado uma vez
 * em app/_layout.tsx. O tempo de espera não aparece em texto, de propósito: só
 * uma barra no rodapé do card que vai esvaziando, e o aviso some quando ela zera. */
export default function RateLimitBanner() {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const [entry, setEntry] = useState<RateLimitEntry | null>(() => latestRateLimit());
  const remaining = useCountdown(entry?.until ?? null);
  const progress = useRef(new Animated.Value(1)).current;

  useEffect(() => subscribeRateLimit(setEntry), []);

  // Barra parte da fração que ainda falta (o aviso pode montar no meio do
  // bloqueio) e esvazia linearmente até `until`.
  useEffect(() => {
    if (!entry) return;
    const total = entry.until - entry.startedAt;
    const left = Math.max(0, entry.until - Date.now());
    progress.setValue(total > 0 ? left / total : 0);
    const anim = Animated.timing(progress, {
      toValue: 0,
      duration: left,
      easing: Easing.linear,
      useNativeDriver: false,
    });
    anim.start();
    return () => anim.stop();
  }, [entry, progress]);

  if (!entry || remaining <= 0) return null;

  const key = `rateLimit.scopes.${entry.scope}`;
  const title = t(`${key}.title`, { defaultValue: t('rateLimit.generic.title') });
  const body = t(`${key}.body`, { defaultValue: '' });

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { top: insets.top + 12 }]}>
      <View style={[styles.card, glassSurface(Colors, 16)]} accessibilityRole="alert" accessibilityLiveRegion="polite">
        {/* Montado ao lado do alvo da raiz (fora dele): pode desfocar o app no Android. */}
        <GlassBackdrop radius={16} blurTarget={rootBlurTarget} />
        <View style={styles.iconWrap}>
          <Ionicons name={SCOPE_ICONS[entry.scope] ?? 'time-outline'} size={18} color={Colors.warning} />
        </View>
        <View style={styles.texts}>
          <Text style={styles.title}>{title}</Text>
          {!!body && <Text style={styles.body}>{body}</Text>}
        </View>
        <Pressable onPress={dismissRateLimitNotice} hitSlop={10} style={styles.close} accessibilityLabel={t('common.close')}>
          <Ionicons name="close" size={18} color={Colors.textTertiary} />
        </Pressable>
        <View style={styles.track}>
          <Animated.View
            style={[
              styles.bar,
              { width: progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) },
            ]}
          />
        </View>
      </View>
    </View>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingHorizontal: 16,
    zIndex: 1000,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    width: '100%',
    maxWidth: 440,
    padding: 14,
    paddingBottom: 17,
    borderRadius: 16,
    overflow: 'hidden',
  },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.warning + '1F',
  },
  texts: { flex: 1, gap: 2 },
  title: { fontSize: 14, fontWeight: '700', color: Colors.text },
  body: { fontSize: 13, color: Colors.textSecondary, lineHeight: 18 },
  track: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: Colors.border },
  bar: { height: '100%', backgroundColor: Colors.warning },
  close: { padding: 2, borderRadius: 12 },
});
