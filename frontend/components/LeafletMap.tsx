import { useEffect, useMemo, useRef } from 'react';
import { StyleProp, ViewStyle, useWindowDimensions } from 'react-native';
import { DESKTOP_BREAKPOINT } from '../constants/config';
import { WebView } from 'react-native-webview';
import { useThemeMode } from '../lib/theme';
import {
  buildLeafletHtml,
  LeafletHtmlOptions,
  MapBounds,
  MapCamera,
  MapFlyTo,
  MapSelectArea,
  MAP_MESSAGE_TYPE,
} from './leafletHtml';

export interface LeafletMapProps extends LeafletHtmlOptions {
  // `fromCard`: veio do clique no balão do pin (não no pin em si) — a tela
  // cheia do mapa usa isso pra separar "selecionar" de "abrir o post".
  onSelectMarker?: (id: string, info: { fromCard: boolean }) => void;
  onPick?: (coords: { latitude: number; longitude: number }) => void;
  // Disparado a cada pan/zoom (e uma vez ao carregar) com a área realmente
  // visível — ver (tabs)/map.tsx, que rebusca posts/anúncios por esse recorte
  // em vez de por bairro.
  onBoundsChange?: (bounds: MapBounds) => void;
  // Câmera atual (centro, zoom, inclinação, giro, órbita) a cada parada.
  onCameraChange?: (camera: MapCamera) => void;
  // Disparado ao tocar num símbolo de "pilha" (vários pins colidindo no
  // mesmo lugar, ver STACK_THRESHOLD em leafletHtml.ts) — vem com os ids dos
  // posts agrupados ali, pra tela listar embaixo do mapa em vez de abrir um
  // post só.
  onSelectStack?: (ids: string[]) => void;
  // Move a câmera sem recriar o mapa (preserva pins/estado) — ver MapFlyTo.
  flyTo?: MapFlyTo | null;
  // Enquanto true, um `flyTo` com `orbit` deixa a câmera inclinada girando
  // em volta do pin; ao virar false (seleção desfeita) volta ao ortogonal.
  orbiting?: boolean;
  // Toque numa área (polígono de `areas`) — vem com o `id` dela.
  onSelectArea?: (id: string) => void;
  // Destaca uma área (e, com `fit`, enquadra ela) sem recriar o mapa.
  selectArea?: MapSelectArea | null;
  // Toque duplo fora de pin (só com a opção `doubleTap`).
  onDoubleTap?: () => void;
  // Primeira vez que o mapa termina de desenhar (estilo + tiles).
  onReady?: () => void;
  // Páginas de pins ainda chegando: os círculos com contagem só se refazem
  // quando vira false (ver leafletHtml.ts::clusterize).
  pinsLoading?: boolean;
  style?: StyleProp<ViewStyle>;
}

// Nativo (Android/iOS): renderiza o mapa Leaflet dentro de um WebView.
export default function LeafletMap({
  onSelectMarker,
  onPick,
  onBoundsChange,
  onCameraChange,
  onSelectStack,
  flyTo,
  orbiting,
  onSelectArea,
  selectArea,
  onDoubleTap,
  onReady,
  pinsLoading,
  style,
  ...options
}: LeafletMapProps) {
  const { mode, mapMode } = useThemeMode();
  const appearance = mapMode === 'system' ? mode : mapMode;
  const webviewRef = useRef<WebView>(null);
  // `markers` NÃO entra nas deps do html — ver comentário abaixo do useMemo.
  // As opções abaixo são enumeradas de propósito: mudanças nos pins usam a
  // ponte JS e não podem recriar o WebView (isso perderia pan e zoom).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  // Celular: sem os botões de zoom (+/−) em mapa nenhum — a pinça faz isso.
  const { width } = useWindowDimensions();
  const hideControls = options.hideControls ?? width < DESKTOP_BREAKPOINT;
  const html = useMemo(() => buildLeafletHtml({ ...options, appearance, hideControls }), [
    options.center.latitude,
    options.center.longitude,
    options.zoom,
    options.interactive,
    options.focusId,
    options.pickable,
    options.pickedLocation?.latitude,
    options.pickedLocation?.longitude,
    options.cardHint,
    options.mutedRoads,
    options.pitch,
    options.bearing,
    options.orbit,
    options.doubleTap,
    options.tapSelects,
    hideControls,
    options.stillPins,
    // Cena: objeto novo a cada render recriaria o mapa — compara pelo conteúdo.
    JSON.stringify(options.scene ?? null),
  ]);

  // Tema claro/escuro: trocado dentro do mapa (daquiSetAppearance em
  // leafletHtml.ts), sem recriar a página — por isso `appearance` não entra
  // nas deps do html acima (o html só lê o tema atual quando é recriado por
  // outro motivo).
  const isFirstAppearance = useRef(true);
  useEffect(() => {
    if (isFirstAppearance.current) {
      isFirstAppearance.current = false;
      return;
    }
    webviewRef.current?.injectJavaScript(
      `window.daquiSetAppearance && window.daquiSetAppearance(${JSON.stringify(appearance)}); true;`,
    );
  }, [appearance]);

  // Atualiza os pins sem recarregar o WebView (ver SET_MARKERS_MESSAGE_TYPE em
  // leafletHtml.ts) — necessário porque agora `markers` muda a cada pan/zoom
  // (bounding box novo, ver (tabs)/map.tsx); recarregar a página a cada vez
  // resetaria a posição em que o usuário deixou o mapa. Pula a primeira
  // chamada: o load inicial já usa `options.markers` (embutido no `html`).
  // Compara por referência e só então pelo conteúdo: serializar centenas de
  // pins a cada render da tela pesava (e a tela re-renderiza bastante).
  const sentMarkers = useRef(options.markers);
  const sentMarkersJson = useRef<string | null>(null);
  const markers = options.markers;
  useEffect(() => {
    if (markers === sentMarkers.current) return;
    sentMarkersJson.current ??= JSON.stringify(sentMarkers.current ?? []);
    sentMarkers.current = markers;
    const json = JSON.stringify(markers ?? []);
    if (json === sentMarkersJson.current) return;
    sentMarkersJson.current = json;
    webviewRef.current?.injectJavaScript(`window.daquiSetMarkers && window.daquiSetMarkers(${json}); true;`);
  }, [markers]);

  useEffect(() => {
    if (!flyTo) return;
    webviewRef.current?.injectJavaScript(
      `window.daquiFlyTo && window.daquiFlyTo(${JSON.stringify(flyTo)}); true;`,
    );
  }, [flyTo]);

  // Áreas: mesma ideia dos pins (ponte JS, sem recarregar). Compara por
  // referência — quem passa `areas` memoiza (o payload pode ter centenas de KB).
  const isFirstAreas = useRef(true);
  useEffect(() => {
    if (isFirstAreas.current) {
      isFirstAreas.current = false;
      return;
    }
    webviewRef.current?.injectJavaScript(
      `window.daquiSetAreas && window.daquiSetAreas(${JSON.stringify(options.areas ?? [])}); true;`,
    );
  }, [options.areas]);

  // Destaque: mesma ponte (compara por referência — quem passa memoiza).
  const isFirstHighlight = useRef(true);
  useEffect(() => {
    if (isFirstHighlight.current) {
      isFirstHighlight.current = false;
      return;
    }
    webviewRef.current?.injectJavaScript(
      `window.daquiSetHighlight && window.daquiSetHighlight(${JSON.stringify(options.highlight ?? null)}); true;`,
    );
  }, [options.highlight]);

  useEffect(() => {
    if (!selectArea) return;
    webviewRef.current?.injectJavaScript(
      `window.daquiSelectArea && window.daquiSelectArea(${JSON.stringify(selectArea.id)}, ${!!selectArea.fit}); true;`,
    );
  }, [selectArea]);

  useEffect(() => {
    webviewRef.current?.injectJavaScript(
      `window.daquiSetPinsLoading && window.daquiSetPinsLoading(${pinsLoading ? 'true' : 'false'}); true;`,
    );
  }, [pinsLoading]);

  const wasOrbiting = useRef(false);
  useEffect(() => {
    if (wasOrbiting.current && !orbiting) {
      webviewRef.current?.injectJavaScript('window.daquiSetOrbit && window.daquiSetOrbit(false); true;');
    }
    wasOrbiting.current = !!orbiting;
  }, [orbiting]);

  return (
    <WebView
      ref={webviewRef}
      androidLayerType="hardware"
      originWhitelist={['*']}
      source={{ html }}
      style={style}
      scrollEnabled={false}
      // Android: o mapa fica dentro do ScrollView da tela, que roubava o
      // arrasto vertical (rolava a página em vez de mover o mapa). Com isto o
      // WebView pede pro pai não interceptar o toque (RNCWebView.onTouchEvent
      // → requestDisallowInterceptTouchEvent). Mapa estático deixa a página rolar.
      nestedScrollEnabled={options.interactive !== false}
      onMessage={(event) => {
        try {
          const data = JSON.parse(event.nativeEvent.data);
          if (data?.type !== MAP_MESSAGE_TYPE) return;
          if (data.ready) onReady?.();
          else if (data.doubleTap) onDoubleTap?.();
          else if (data.areaId) onSelectArea?.(String(data.areaId));
          else if (data.camera) onCameraChange?.(data.camera);
          else if (data.bounds) onBoundsChange?.(data.bounds);
          else if (data.stackIds) onSelectStack?.(data.stackIds.map(String));
          else if (data.id) onSelectMarker?.(String(data.id), { fromCard: !!data.card });
          else if (data.latitude != null && data.longitude != null) {
            onPick?.({ latitude: data.latitude, longitude: data.longitude });
          }
        } catch {
          /* ignora mensagens desconhecidas */
        }
      }}
    />
  );
}
