import { ReactNode, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Image, Linking, Animated, Easing } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Palette } from '../constants/Colors';
import { CATEGORY_ICONS, Post } from '../data/mock';
import EventSchedule from './EventSchedule';
import { EventTypeBurst, EventTypeTagList } from './EventTypeTags';
import { useT } from '../lib/i18n';
import { formatDistance } from '../lib/location';
import { useTheme, useThemedStyles } from '../lib/theme';
import { useReducedMotion } from '../lib/useReducedMotion';
import { MAP_DETAIL_EXPAND_MS, MAP_RESULT_ROW_HEIGHT } from '../constants/config';
import { MapMode } from './MapToolbar';

/** Cor do pin/ícone de um post no mapa (importante sobrepõe a categoria). */
export function postPinColor(post: Post, Colors: Palette): string {
  return post.important ? Colors.error : Colors.category[post.category] ?? Colors.primary;
}

export function MapResultRow({
  post,
  meters,
  mode,
  selected,
  onPress,
  onLocate,
  compact,
  bare,
}: {
  post: Post;
  meters: number | null;
  mode: MapMode;
  // Dentro de um painel que já é o fundo (tela cheia do celular): sem caixa
  // própria, só um divisor embaixo.
  bare?: boolean;
  selected?: boolean;
  // Telas estreitas: a pílula desce pra linha da distância, liberando a
  // largura toda pro título.
  compact?: boolean;
  onPress: () => void;
  // Visão normal: botão "ver no mapa" ao lado (o toque na linha abre o post).
  onLocate?: () => void;
}) {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const color = postPinColor(post, Colors);
  const isEvent = post.category === 'evento';
  const [burstOpen, setBurstOpen] = useState(false);
  const where = meters != null ? formatDistance(meters) : post.location ?? t('map.inNeighborhood');
  const types = post.eventTypes ?? [];
  // A primeira foto do post diz mais que o ícone da categoria (que em
  // "Eventos" seria o mesmo calendário em toda linha); sem foto, fica o ícone.
  const photo = post.media?.find((m) => m.type === 'image')?.url;

  // Pílula: em "Eventos" os tipos (todos já são eventos) — "Tipo +N", com
  // as demais tags pulando pra fora no hover/toque longo; em "Tudo" a
  // categoria, como antes.
  const showTypes = mode === 'events' && types.length > 0;
  const pill = showTypes ? (
    <EventTypeBurst types={types} onPress={onPress} onOpenChange={setBurstOpen} />
  ) : (
    <View style={[styles.pill, compact && styles.pillInline, { backgroundColor: color + '18' }]}>
      <Text style={[styles.pillText, { color }]} numberOfLines={1}>{t(`categories.${post.category}`)}</Text>
    </View>
  );

  return (
    <View style={[styles.rowWrap, burstOpen && styles.rowWrapRaised]}>
      <TouchableOpacity
        style={[styles.card, bare && styles.cardBare, selected && { borderColor: color, backgroundColor: color + '0D' }]}
        activeOpacity={0.9}
        onPress={onPress}
      >
        {photo ? (
          <Image source={{ uri: photo }} style={[styles.iconBox, styles.thumb]} accessibilityIgnoresInvertColors />
        ) : (
          <View style={[styles.iconBox, { backgroundColor: color + '18' }]}>
            <Ionicons name={CATEGORY_ICONS[post.category] as any} size={20} color={color} />
          </View>
        )}
        <View style={styles.info}>
          <Text style={styles.title} numberOfLines={1}>{post.title ?? post.content}</Text>
          {isEvent && <EventSchedule post={post} variant="meta" />}
          <View style={styles.meta}>
            <Ionicons name="navigate-outline" size={11} color={Colors.textTertiary} />
            <Text style={styles.metaText} numberOfLines={1}>{where}</Text>
            {compact && <View style={styles.pillInlineWrap}>{pill}</View>}
          </View>
        </View>
        {!compact && pill}
      </TouchableOpacity>
      {onLocate && (
        <TouchableOpacity
          style={styles.locateBtn}
          onPress={onLocate}
          accessibilityLabel={t('map.result.showOnMap')}
        >
          <Ionicons name="locate-outline" size={18} color={Colors.textTertiary} />
        </TouchableOpacity>
      )}
    </View>
  );
}

// Links de rota até o local. Google Maps: API de URLs oficial
// (developers.google.com/maps/documentation/urls). Moovit: link universal
// documentado em moovit.com/developers/links ("to" + "tll" lat_lon) — sem
// origem, cada app usa a localização atual de quem abriu.
export function directionsUrls(post: Post, language: string) {
  const lat = post.latitude as number;
  const lng = post.longitude as number;
  const name = post.location ?? post.title ?? '';
  return {
    google: `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`,
    moovit:
      `https://moovit.com/?to=${encodeURIComponent(name)}` +
      `&tll=${lat}_${lng}&lang=${language.startsWith('en') ? 'en' : 'pt'}`,
  };
}

/**
 * Cresce a partir da altura de uma linha da lista até o tamanho natural do
 * conteúdo (e encolhe de volta ao fechar) — é o que faz o post escolhido na
 * tela cheia "se abrir" no lugar dele. Mede o conteúdo no primeiro layout;
 * depois de aberto a altura volta a ser automática, pra o conteúdo poder
 * mudar de tamanho (ex.: "+N dias" expandido) sem ficar cortado.
 */
export function ExpandInPlace({
  open,
  onOpened,
  onClosed,
  children,
}: {
  open: boolean;
  onOpened?: () => void;
  onClosed?: () => void;
  children: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const [height] = useState(() => new Animated.Value(MAP_RESULT_ROW_HEIGHT));
  const [fade] = useState(() => new Animated.Value(0));
  const [settled, setSettled] = useState(false);
  const natural = useRef(0);
  const started = useRef(false);
  const callbacks = useRef({ onOpened, onClosed });
  useEffect(() => {
    callbacks.current = { onOpened, onClosed };
  });

  const run = (toOpen: boolean) => {
    const duration = reduceMotion ? 0 : MAP_DETAIL_EXPAND_MS;
    Animated.parallel([
      Animated.timing(height, {
        toValue: toOpen ? natural.current : MAP_RESULT_ROW_HEIGHT,
        duration,
        easing: toOpen ? Easing.out(Easing.cubic) : Easing.inOut(Easing.cubic),
        useNativeDriver: false,
      }),
      Animated.timing(fade, {
        toValue: toOpen ? 1 : 0,
        duration: toOpen ? duration : duration * 0.6,
        delay: toOpen ? duration * 0.2 : 0,
        easing: Easing.out(Easing.quad),
        useNativeDriver: false,
      }),
    ]).start(({ finished }) => {
      if (!finished) return;
      if (toOpen) {
        setSettled(true);
        callbacks.current.onOpened?.();
      } else callbacks.current.onClosed?.();
    });
  };

  // Fechar (ou reabrir no meio do fechamento): parte da altura atual.
  useEffect(() => {
    if (!started.current) return;
    if (!open) height.setValue(natural.current);
    run(open);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const animating = !(settled && open);
  return (
    <Animated.View style={animating ? { height, overflow: 'hidden' } : undefined}>
      <Animated.View
        style={{ opacity: animating ? fade : 1 }}
        onLayout={(e) => {
          natural.current = e.nativeEvent.layout.height;
          if (!started.current) {
            started.current = true;
            run(true);
          }
        }}
      >
        {children}
      </Animated.View>
    </Animated.View>
  );
}

/** Cartão do post escolhido na barra lateral da tela cheia. */
export function MapPlaceDetail({
  post,
  meters,
  onClose,
  onOpen,
  bare,
}: {
  post: Post;
  meters: number | null;
  onClose: () => void;
  onOpen: () => void;
  // Integrado ao painel de baixo da tela cheia do celular, sem caixa própria.
  bare?: boolean;
}) {
  const { t, i18n } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const color = postPinColor(post, Colors);
  const isEvent = post.category === 'evento';
  const urls = directionsUrls(post, i18n.language);
  const types = post.eventTypes ?? [];

  return (
    <View style={[styles.detail, bare && styles.detailBare]}>
      <View style={styles.detailTop}>
        <View style={[styles.pill, { backgroundColor: color + '18' }]}>
          <Ionicons name={CATEGORY_ICONS[post.category] as any} size={12} color={color} />
          <Text style={[styles.pillText, { color }]}>
            {post.important ? t('post.important') : t(`categories.${post.category}`)}
          </Text>
        </View>
        <TouchableOpacity style={styles.closeBtn} onPress={onClose} accessibilityLabel={t('map.detail.close')}>
          <Ionicons name="close" size={18} color={Colors.textSecondary} />
        </TouchableOpacity>
      </View>

      <Text style={styles.detailTitle} numberOfLines={3}>{post.title ?? post.content}</Text>

      <View style={styles.facts}>
        {isEvent && <EventSchedule post={post} variant="fact" />}
        <View style={styles.fact}>
          <Ionicons name="location-outline" size={15} color={Colors.textSecondary} />
          <Text style={styles.factText}>
            {post.location ?? t('map.inNeighborhood')}
            {meters != null && <Text style={styles.factMuted}>{`  ${formatDistance(meters)}`}</Text>}
          </Text>
        </View>
        {isEvent && !!post.goingCount && (
          <View style={styles.fact}>
            <Ionicons name="checkmark-circle-outline" size={15} color={Colors.category.evento} />
            <Text style={styles.factText}>{t('post.attendance.goingCount', { count: post.goingCount })}</Text>
          </View>
        )}
      </View>

      {types.length > 0 && <EventTypeTagList types={types} />}

      {!!post.title && !!post.content && (
        <Text style={styles.detailBody} numberOfLines={3}>{post.content}</Text>
      )}

      <View style={styles.author}>
        <Image source={{ uri: post.author.avatar }} style={styles.avatar} />
        <Text style={styles.authorName} numberOfLines={1}>{post.author.name}</Text>
      </View>

      <View style={styles.divider} />

      <Text style={styles.routeTitle}>{t('map.detail.directions')}</Text>
      <View style={styles.routeRow}>
        <TouchableOpacity style={styles.routeBtn} onPress={() => Linking.openURL(urls.google)} activeOpacity={0.85}>
          <Ionicons name="logo-google" size={16} color={Colors.text} />
          <Text style={styles.routeText}>Google Maps</Text>
          <Ionicons name="open-outline" size={13} color={Colors.textTertiary} />
        </TouchableOpacity>
        <TouchableOpacity style={styles.routeBtn} onPress={() => Linking.openURL(urls.moovit)} activeOpacity={0.85}>
          <Ionicons name="bus-outline" size={16} color={Colors.text} />
          <Text style={styles.routeText}>Moovit</Text>
          <Ionicons name="open-outline" size={13} color={Colors.textTertiary} />
        </TouchableOpacity>
      </View>

      <TouchableOpacity style={styles.openBtn} onPress={onOpen} activeOpacity={0.85}>
        <Text style={styles.openText}>{t('map.detail.openPost')}</Text>
      </TouchableOpacity>
    </View>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  rowWrap: { flexDirection: 'row', alignItems: 'center', gap: 8, position: 'relative', zIndex: 0 },
  // Tags do "+N" abertas: a linha passa por cima das vizinhas.
  rowWrapRaised: { zIndex: 20 },
  cardBare: {
    backgroundColor: 'transparent',
    borderWidth: 0,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
    borderRadius: 0,
    paddingHorizontal: 0,
    shadowOpacity: 0,
    elevation: 0,
    boxShadow: 'none',
  } as object,
  card: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.surface,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    ...Colors.shadow.sm,
  },
  iconBox: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  thumb: { backgroundColor: Colors.borderLight },
  info: { flex: 1, minWidth: 0, gap: 3 },
  title: { fontSize: 14, fontWeight: '700', color: Colors.text },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaText: { fontSize: 12, color: Colors.textTertiary, flexShrink: 1 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    maxWidth: 130,
  },
  pillText: { fontSize: 11, fontWeight: '700', flexShrink: 1 },
  pillInline: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  pillInlineWrap: { marginLeft: 4, flexShrink: 1 },
  locateBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detail: {
    backgroundColor: Colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    padding: 16,
    gap: 12,
    ...Colors.shadow.md,
  },
  detailBare: {
    backgroundColor: 'transparent',
    borderWidth: 0,
    borderRadius: 0,
    paddingHorizontal: 0,
    paddingTop: 4,
    shadowOpacity: 0,
    elevation: 0,
    boxShadow: 'none',
  } as object,
  detailTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -6,
    marginTop: -4,
  },
  detailTitle: { fontSize: 18, fontWeight: '800', color: Colors.text, letterSpacing: -0.3, lineHeight: 23 },
  facts: { gap: 6 },
  fact: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  factText: { flex: 1, fontSize: 13, color: Colors.text, fontWeight: '600', lineHeight: 18 },
  factMuted: { color: Colors.textTertiary, fontWeight: '500' },
  detailBody: { fontSize: 13, color: Colors.textSecondary, lineHeight: 19 },
  author: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  avatar: { width: 22, height: 22, borderRadius: 11, backgroundColor: Colors.borderLight },
  authorName: { flex: 1, fontSize: 12, fontWeight: '600', color: Colors.textSecondary },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: Colors.border },
  routeTitle: { fontSize: 13, fontWeight: '800', color: Colors.text },
  routeRow: { flexDirection: 'row', gap: 8 },
  routeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  routeText: { fontSize: 13, fontWeight: '700', color: Colors.text },
  openBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: Colors.primary,
  },
  openText: { fontSize: 14, fontWeight: '800', color: '#fff' },
});
