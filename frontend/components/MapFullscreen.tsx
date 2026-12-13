import { ReactNode, useEffect, useRef, useState } from 'react';
import {
  BackHandler,
  Keyboard,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurTargetView } from 'expo-blur';
import { GestureDetector, ScrollView as GestureScrollView, usePanGesture } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, SharedValue, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { Palette } from '../constants/Colors';
import { MAP_SHEET_HALF_RATIO, MAP_SHEET_TOP_GAP } from '../constants/config';
import { GlassBackdrop, glassSurface } from '../lib/glass';
import { ExpandReveal, MapExpandTransition, Rect } from './MapExpandTransition';
import { useT } from '../lib/i18n';
import { useImmersive } from '../lib/immersive';
import { useTheme, useThemedStyles } from '../lib/theme';
import { ROUND_ICON_HIT } from '../lib/iconHit';

export type SheetDetent = 'collapsed' | 'half' | 'full';

const SHEET_RADIUS = 28;
// O painel passa da borda de baixo da tela por esta folga: os cantos de baixo
// (arredondados pelo vidro) nunca aparecem, nem com ele aberto até o topo.
const SHEET_OVERSCAN = 80;
// Índice = posição no arrasto (0 = topo, 2 = recolhido) — os worklets
// trabalham com o índice, o resto do app com o nome.
const DETENTS: SheetDetent[] = ['full', 'half', 'collapsed'];
// Mola firme, quase sem quicar: assenta rápido e segue o embalo do dedo.
const SPRING = { damping: 32, stiffness: 320, mass: 0.9 };

type Offsets = { full: number; half: number; collapsed: number };

// Onde o painel para ao soltar (velocidade em px/s): arrasto curto e lento
// vai pra altura mais perto; arrasto decidido (distância ou embalo) anda pelo
// menos uma altura na direção dele — de recolhido, puxar pra cima para na
// metade (ou no topo, se foi longe); da metade, pra cima vai ao topo e pra
// baixo recolhe; do topo, pra baixo volta à metade.
function settle(start: number, dy: number, vy: number, o: Offsets, current: number): number {
  'worklet';
  const offs = [o.full, o.half, o.collapsed];
  const projected = start + dy + vy * 0.16;
  let next = 0;
  for (let i = 1; i < offs.length; i++) {
    if (Math.abs(offs[i] - projected) < Math.abs(offs[next] - projected)) next = i;
  }
  const decided = Math.abs(dy) > 40 || Math.abs(vy) > 350;
  if (!decided) return next;
  const dir = Math.abs(vy) > 350 ? Math.sign(vy) : Math.sign(dy); // + = pra baixo
  if (dir > 0 && next <= current) next = Math.min(offs.length - 1, current + 1);
  if (dir < 0 && next >= current) next = Math.max(0, current - 1);
  return next;
}

/**
 * Mapa em tela cheia no celular (toque duplo no mapa da aba Mapa ou do painel
 * de bairros), no jeito do app Mapas do iPhone: o mapa ocupa tudo, com só um
 * botão de voltar em cima e, embaixo, um painel em vidro com a busca. O painel
 * tem três alturas (`detent`): só a busca, metade da tela e quase o topo.
 * Tocar na busca abre até o topo pra mostrar as sugestões; o conteúdo
 * (sugestões, detalhes do que foi tocado no mapa, lista) é da tela que usa,
 * por `children`.
 *
 * Arrasto: gesture-handler + reanimated, na thread de UI (o PanResponder com
 * Animated atrasava e "pulava" no aparelho). A faixa de cima (alça + busca)
 * arrasta sempre; a lista arrasta o painel enquanto ele não está no topo e,
 * no topo, quando ela já está no começo e o dedo desce.
 *
 * Entra e sai com MapExpandTransition (o mapa voa do cartão da página até a
 * tela toda; o botão de voltar surge crescendo e o painel sobe de baixo):
 * `onBack` só pede pra fechar — quem usa marca `closing` e desmonta em
 * `onClosed`, quando o mapa já voltou pro lugar dele na página.
 *
 * Esconde a tab bar enquanto montado (lib/immersive.ts); o "voltar" do
 * Android cancela a busca, se aberta, ou sai da tela cheia.
 */
export default function MapFullscreen({
  map,
  onBack,
  detent,
  onDetentChange,
  restingDetent,
  query,
  onChangeQuery,
  onSubmitQuery,
  placeholder,
  searchActive,
  onSearchActiveChange,
  origin,
  originRadius,
  ready,
  closing,
  onClosed,
  onOpened,
  progress,
  children,
}: {
  map: ReactNode; // o mapa, já com estilo de preencher a tela
  // Transição (ver MapExpandTransition): retângulo do mapa na página, mapa
  // novo carregado, fechando, fim do fechamento e o progresso (de quem usa).
  origin: Rect | null;
  originRadius: number;
  ready: boolean;
  closing: boolean;
  onClosed: () => void;
  onOpened?: () => void;
  progress: SharedValue<number>;
  onBack: () => void;
  detent: SheetDetent;
  onDetentChange: (detent: SheetDetent) => void;
  // Pra onde o painel volta ao cancelar a busca (metade se há detalhe aberto).
  restingDetent: SheetDetent;
  query: string;
  onChangeQuery: (query: string) => void;
  onSubmitQuery?: () => void;
  placeholder: string;
  searchActive: boolean;
  onSearchActiveChange: (active: boolean) => void;
  children: ReactNode;
}) {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  useImmersive(true);

  const [height, setHeight] = useState(0);
  const [headerHeight, setHeaderHeight] = useState(64);
  const inputRef = useRef<TextInput>(null);
  // Android: o vidro só desfoca de verdade o que estiver num BlurTargetView
  // (ver lib/glassBackdrop.tsx) — o mapa vai dentro de um.
  const blurTarget = useRef<View>(null);

  // Altura do painel (aberto até o topo) e quanto ele desce em cada altura.
  const sheetHeight = Math.max(0, height - insets.top - MAP_SHEET_TOP_GAP);
  const offsets: Offsets = {
    full: 0,
    half: Math.max(0, sheetHeight - height * MAP_SHEET_HALF_RATIO),
    collapsed: Math.max(0, sheetHeight - (headerHeight + insets.bottom + 10)),
  };
  const hidden = offsets[detent];

  const translateY = useSharedValue(0);
  const offsetsSV = useSharedValue<Offsets>(offsets);
  const currentSV = useSharedValue(DETENTS.indexOf(detent));
  const startSV = useSharedValue(0);
  // A lista está no começo — no topo, só aí puxar pra baixo desce o painel.
  // Estado (não shared value): só muda ao cruzar o começo, e o `enabled` do
  // gesto acompanha em toda plataforma (na web o shared value não refletia).
  const [atTop, setAtTop] = useState(true);
  const scrollRef = useRef<ScrollView | null>(null);
  // Web: com a lista no começo, o navegador só rola com o dedo subindo (como
  // no "puxar pra atualizar", `touch-action: pan-down`) — o dedo descendo fica
  // com o arrasto do painel; senão o navegador tomava o toque pra rolagem e o
  // gesto nunca ativava. No nativo quem resolve é o `simultaneousWith` da lista.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = scrollRef.current?.getScrollableNode?.() as HTMLElement | undefined | null;
    node?.style.setProperty('touch-action', detent === 'full' && atTop ? 'pan-down' : 'pan-y');
  }, [detent, atTop, height]);

  // Altura que o próprio arrasto acabou de escolher: a mola já foi disparada
  // no worklet, com o embalo do dedo — o efeito abaixo não a reinicia.
  const settledByGesture = useRef<SheetDetent | null>(null);
  const placed = useRef(false);
  useEffect(() => {
    if (!height) return;
    offsetsSV.set(offsets);
    currentSV.set(DETENTS.indexOf(detent));
    if (!placed.current) {
      // Primeira medida: no lugar, sem animar (senão "cairia" do topo).
      placed.current = true;
      translateY.set(offsets[detent]);
      return;
    }
    if (settledByGesture.current === detent) {
      settledByGesture.current = null;
      return;
    }
    translateY.set(withSpring(offsets[detent], SPRING));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detent, height, headerHeight, insets.top, insets.bottom]);

  // Fim do arrasto, de volta na thread JS (estável: o gesto guarda a função).
  const live = useRef({ onDetentChange, onSearchActiveChange, searchActive });
  useEffect(() => {
    live.current = { onDetentChange, onSearchActiveChange, searchActive };
  });
  const [onGestureSettle] = useState(() => (index: number) => {
    const next = DETENTS[index];
    settledByGesture.current = next;
    live.current.onDetentChange(next);
    // Baixou o painel no meio de uma busca: fecha o teclado e a busca.
    if (live.current.searchActive && next !== 'full') {
      Keyboard.dismiss();
      live.current.onSearchActiveChange(false);
    }
  });

  // Mesma física pros dois gestos (funções nomeadas: o plugin de worklets não
  // aceita espalhar um objeto de callbacks na config do gesto).
  const dragStart = (e: { translationY: number }) => {
    'worklet';
    cancelAnimation(translateY);
    startSV.set(translateY.get() - e.translationY);
  };
  const dragMove = (e: { translationY: number }) => {
    'worklet';
    const o = offsetsSV.get();
    translateY.set(Math.min(o.collapsed, Math.max(o.full, startSV.get() + e.translationY)));
  };
  const dragEnd = (e: { translationY: number; velocityY: number }) => {
    'worklet';
    const o = offsetsSV.get();
    const next = settle(startSV.get(), e.translationY, e.velocityY, o, currentSV.get());
    const offs = [o.full, o.half, o.collapsed];
    translateY.set(withSpring(offs[next], { ...SPRING, velocity: e.velocityY }));
    if (next !== currentSV.get()) {
      currentSV.set(next);
      scheduleOnRN(onGestureSettle, next);
    }
  };
  // Faixa de cima: qualquer arrasto vertical (até começando no campo de busca).
  const headerPan = usePanGesture({
    activeOffsetY: [-6, 6],
    failOffsetX: [-24, 24],
    onActivate: dragStart,
    onUpdate: dragMove,
    onDeactivate: dragEnd,
  });
  // Lista: fora do topo, arrastar em qualquer sentido move o painel (a lista
  // não rola); no topo, só puxar pra baixo com ela no começo.
  const full = detent === 'full';
  const contentPan = usePanGesture({
    activeOffsetY: full ? 8 : [-8, 8],
    failOffsetX: [-24, 24],
    enabled: !full || atTop,
    onActivate: dragStart,
    onUpdate: dragMove,
    onDeactivate: dragEnd,
  });

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: translateY.get() }] }));

  const cancelSearch = () => {
    Keyboard.dismiss();
    onChangeQuery('');
    onSearchActiveChange(false);
    onDetentChange(restingDetent);
  };

  // Busca fechada por fora (escolheu uma sugestão): tira o foco do campo.
  useEffect(() => {
    if (!searchActive) inputRef.current?.blur();
  }, [searchActive]);

  const backRef = useRef({ cancelSearch, onBack });
  useEffect(() => {
    backRef.current = { cancelSearch, onBack };
  });
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (live.current.searchActive) backRef.current.cancelSearch();
      else backRef.current.onBack();
      return true;
    });
    return () => sub.remove();
  }, []);

  // Alça: recolhido → metade; metade → recolhido; topo → metade.
  const onGrabberPress = () => onDetentChange(detent === 'collapsed' ? 'half' : detent === 'half' ? 'collapsed' : 'half');

  return (
    <View style={StyleSheet.absoluteFill} onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
      <MapExpandTransition
        origin={origin}
        originRadius={originRadius}
        target={({ width, height: h }) => ({ x: 0, y: 0, width, height: h })}
        ready={ready}
        closing={closing}
        onClosed={onClosed}
        onOpened={onOpened}
        progress={progress}
        backdropColor={Colors.background}
        map={<BlurTargetView ref={blurTarget} style={StyleSheet.absoluteFill}>{map}</BlurTargetView>}
      >
      <ExpandReveal progress={progress} range={[0.45, 1]} scale={0.6} style={[styles.backBtnSlot, { top: insets.top + 10 }]}>
        <TouchableOpacity
          style={[styles.backBtn, glassSurface(Colors, 22)]}
          onPress={onBack}
          activeOpacity={0.8}
          accessibilityLabel={t('mapFullscreen.back')}
        >
          <GlassBackdrop radius={22} tint={Colors.glass.sheetFill} blurTarget={blurTarget} />
          <Ionicons name="chevron-back" size={22} color={Colors.text} />
        </TouchableOpacity>
      </ExpandReveal>

      <ExpandReveal progress={progress} range={[0.2, 1]} translateY={260} style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {height > 0 && (
        <Animated.View
          style={[
            styles.sheet,
            glassSurface(Colors, SHEET_RADIUS),
            styles.sheetEdges,
            { top: insets.top + MAP_SHEET_TOP_GAP, height: sheetHeight + SHEET_OVERSCAN },
            sheetStyle,
          ]}
        >
          <GlassBackdrop radius={SHEET_RADIUS} tint={Colors.glass.sheetFill} blurTarget={blurTarget} gel={false} />
          <GestureDetector gesture={headerPan}>
            <View onLayout={(e) => setHeaderHeight(e.nativeEvent.layout.height)} style={styles.header}>
              <TouchableOpacity
                style={styles.grabberHit}
                onPress={onGrabberPress}
                accessibilityLabel={t('mapFullscreen.toggleSheet')}
                activeOpacity={1}
              >
                <View style={styles.grabber} />
              </TouchableOpacity>
              <View style={styles.searchRow}>
                <View style={styles.searchPill}>
                  <Ionicons name="search" size={17} color={Colors.textSecondary} />
                  <TextInput
                    ref={inputRef}
                    value={query}
                    onChangeText={onChangeQuery}
                    onFocus={() => {
                      onSearchActiveChange(true);
                      onDetentChange('full');
                    }}
                    onSubmitEditing={onSubmitQuery}
                    placeholder={placeholder}
                    placeholderTextColor={Colors.textTertiary}
                    style={styles.input}
                    returnKeyType="search"
                    accessibilityLabel={placeholder}
                  />
                  {!!query && (
                    <TouchableOpacity style={ROUND_ICON_HIT} onPress={() => onChangeQuery('')} hitSlop={8} accessibilityLabel={t('mapFullscreen.clear')}>
                      <Ionicons name="close-circle" size={17} color={Colors.textTertiary} />
                    </TouchableOpacity>
                  )}
                </View>
                {searchActive && (
                  <TouchableOpacity onPress={cancelSearch} hitSlop={6} style={styles.cancelBtn}>
                    <Text style={styles.cancelText}>{t('common.cancel')}</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </GestureDetector>

          <GestureDetector gesture={contentPan}>
            <View style={styles.content}>
              {/* ScrollView do gesture-handler, simultâneo com o arrasto: no
                  topo, com a lista no começo, a rolagem nativa (que no Android
                  intercepta o arrasto vertical mesmo sem ter pra onde ir) não
                  impede o dedo de descer o painel. */}
              <GestureScrollView
                simultaneousWith={contentPan}
                ref={scrollRef}
                style={styles.content}
                contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 4, paddingBottom: hidden + SHEET_OVERSCAN + insets.bottom + 20 }}
                // Fora do topo, o gesto na lista é do painel (abre/recolhe).
                scrollEnabled={full}
                onScroll={(e) => {
                  const top = e.nativeEvent.contentOffset.y <= 1;
                  if (top !== atTop) setAtTop(top);
                }}
                scrollEventThrottle={16}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                showsVerticalScrollIndicator={false}
              >
                {children}
              </GestureScrollView>
            </View>
          </GestureDetector>
        </Animated.View>
      )}
      </ExpandReveal>
      </MapExpandTransition>
    </View>
  );
}

// Peças pro conteúdo do painel, iguais na aba Mapa e no painel de bairros.

export function SheetSectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.sectionRow}>
      <Text style={styles.sectionTitle}>{children}</Text>
      {action}
    </View>
  );
}

export function SheetRow({
  icon,
  title,
  subtitle,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle?: string;
  onPress: () => void;
}) {
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  return (
    <TouchableOpacity style={styles.row} onPress={onPress} activeOpacity={0.7}>
      <View style={styles.rowIcon}>
        <Ionicons name={icon} size={16} color={Colors.textSecondary} />
      </View>
      <View style={styles.rowTexts}>
        <Text style={styles.rowTitle} numberOfLines={1}>{title}</Text>
        {!!subtitle && <Text style={styles.rowSubtitle} numberOfLines={1}>{subtitle}</Text>}
      </View>
    </TouchableOpacity>
  );
}

export function SheetEmpty({ children }: { children: ReactNode }) {
  const styles = useThemedStyles(makeStyles);
  return <Text style={styles.empty}>{children}</Text>;
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  backBtnSlot: { position: 'absolute', left: 14 },
  backBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  // Largura toda; os cantos de baixo ficam fora da tela (SHEET_OVERSCAN).
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderRadius: SHEET_RADIUS,
    overflow: 'hidden',
  },
  sheetEdges: { borderLeftWidth: 0, borderRightWidth: 0, borderBottomWidth: 0 },
  header: { paddingHorizontal: 14, paddingBottom: 10 },
  grabberHit: { alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 30 },
  grabber: { width: 38, height: 5, borderRadius: 3, backgroundColor: Colors.textTertiary + '80' },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  searchPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 44,
    borderRadius: 22,
    paddingHorizontal: 14,
    backgroundColor: Colors.text + '10',
  },
  input: {
    flex: 1,
    fontSize: 15,
    color: Colors.text,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null),
  },
  cancelBtn: { paddingVertical: 6 },
  cancelText: { fontSize: 15, fontWeight: '600', color: Colors.primary },
  content: { flex: 1 },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, marginBottom: 6 },
  sectionTitle: { fontSize: 13, fontWeight: '800', color: Colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.4 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  rowIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.text + '0D',
  },
  rowTexts: { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: 15, fontWeight: '600', color: Colors.text },
  rowSubtitle: { fontSize: 12.5, color: Colors.textTertiary, marginTop: 1 },
  empty: { fontSize: 14, color: Colors.textTertiary, textAlign: 'center', paddingVertical: 24, lineHeight: 20 },
});
