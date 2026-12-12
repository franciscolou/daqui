import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Linking,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Palette } from '../../constants/Colors';
import {
  CATEGORY_LIFESPAN_DAYS,
  DESKTOP_BREAKPOINT as WIDE,
  MAP_FOCUS_ZOOM,
  MAP_PLACE_FIT_ASSUMED_SIZE,
  MAP_FULLSCREEN_SIDEBAR_WIDTH,
  MAP_HEIGHT_MOBILE,
  MAP_HEIGHT_WIDE,
  MAP_FILTER_PANEL_MS,
  MAP_LIST_LIMIT,
  MAP_LIST_SWAP_IN_MS,
  MAP_LIST_SWAP_OUT_MS,
  MAP_WHEEL_SMOOTHING,
  SEARCH_DEBOUNCE_MS,
  MAP_NEIGHBORHOOD_CACHE_PRECISION,
  MAP_NEIGHBORHOOD_RESOLVE_DELAY_MS,
} from '../../constants/config';
import { MAP_CATEGORIES, Post, PostCategory } from '../../data/mock';
import { api, EventTypeOption, MapPostsQuery, NeighborhoodStats } from '../../lib/api';
import { adsApi, Ad } from '../../lib/adsApi';
import { getMapPinsInBounds } from '../../lib/mapPinsCache';
import { getMapPlaceFocus, MapPlaceFocus } from '../../lib/mapPlaceFocus';
import { getOrCreateAdViewerId } from '../../lib/storage';
import { useAuth } from '../../lib/auth';
import { formatEventDay, formatEventTimeRange, nextEventDate } from '../../lib/events';
import { haversineMeters } from '../../lib/location';
import { useRegisterScrollToTop } from '../../lib/scrollToTop';
import { foldText } from '../../lib/text';
import { useT } from '../../lib/i18n';
import { useTheme, useThemeMode, useThemedStyles } from '../../lib/theme';
import { GlassSwitch } from '../../components/GlassSwitch';
import LeafletMap from '../../components/LeafletMap';
import FeedLayout from '../../components/FeedLayout';
import MobileMenu from '../../components/MobileMenu';
import { MapBounds, MapFlyTo, MapMarker } from '../../components/leafletHtml';
import {
  MapListScope,
  MapMode,
  MapModeSwitch,
  MapScopeSwitch,
  MapSearchBar,
  useMapAccent,
} from '../../components/MapToolbar';
import { EventTypeFilter, MapCategoryFilter } from '../../components/MapFilters';
import { ExpandInPlace, MapPlaceDetail, MapResultRow, postPinColor } from '../../components/MapResults';
import { Collapsible, FadeSwap } from '../../components/SmoothPresence';

// Fallback quando o usuário não tem localização própria (sem "meu bairro" e
// sem GPS resolvido) — o mapa não exige isso pra abrir. Centro aproximado de
// São Paulo.
const DEFAULT_CENTER = { latitude: -23.5505, longitude: -46.6333 };

type Coords = { latitude: number; longitude: number };

// Bairro do centro do mapa por ponto arredondado — vive o app inteiro
// (bairro de um ponto não muda).
const viewportNeighborhoodCache = new Map<string, string>();

const boundsCenter = (b: MapBounds): Coords => ({
  latitude: (b.south + b.north) / 2,
  longitude: (b.west + b.east) / 2,
});

const bboxCenter = (b: [number, number, number, number]): Coords => ({
  latitude: (b[1] + b[3]) / 2,
  longitude: (b[0] + b[2]) / 2,
});

// Zoom (aproximado) que enquadra a caixa num mapa do tamanho típico desta
// tela — só pra abrir a aba já no lugar; o `fitBounds` exato vem depois.
function zoomForBbox(b: [number, number, number, number]): number {
  const { width, height } = MAP_PLACE_FIT_ASSUMED_SIZE;
  const lng = Math.max(b[2] - b[0], 1e-4);
  const lat = Math.max(b[3] - b[1], 1e-4);
  // Latitude: graus ~ graus de longitude nas latitudes do Brasil (Mercator
  // estica pouco até ~30°S), com uma folga de 10%.
  const z = Math.min(Math.log2((width * 360) / (512 * lng)), Math.log2((height * 360) / (512 * lat * 1.1)));
  return Math.max(3, Math.min(16, z - 0.3));
}

export default function MapScreen() {
  const Colors = useTheme();
  const { mode: appMode, mapMode, setMapMode } = useThemeMode();
  const mapDark = (mapMode === 'system' ? appMode : mapMode) === 'dark';
  const styles = useThemedStyles(makeStyles);
  const { t } = useT();
  const { user } = useAuth();
  // `place` + `mode=events`: "Ver eventos em X" do painel de bairros — o
  // lugar (com o contorno) vem por lib/mapPlaceFocus.ts, a rota só traz o id.
  const params = useLocalSearchParams<{ focus?: string; lat?: string; lng?: string; place?: string; mode?: string }>();
  const { width } = useWindowDimensions();
  const isWide = width >= WIDE;
  // Bloco de evento do balão do pin (local, dia, horário, tipos) — mesmas
  // informações e ícones do EventPlaceCard/EventSchedule do post, montadas
  // em HTML puro dentro do mapa (ver leafletHtml.ts::buildCard).
  const eventInfo = useCallback(
    (p: Post): MapMarker['event'] => {
      const next = nextEventDate(p);
      if (!next) return undefined;
      const extra = (p.eventDates?.length ?? 1) - 1;
      return {
        accent: Colors.category.evento,
        place: [p.placeName, p.location].filter(Boolean).join(' · ') || undefined,
        day: formatEventDay(next),
        time: p.allDay ? t('post.allDay') : formatEventTimeRange(p) ?? undefined,
        allDay: !!p.allDay,
        moreDays: extra > 0 ? t('map.result.moreDays', { count: extra }) : undefined,
        types: p.eventTypes?.map((x) => ({ name: x.name, color: x.color })),
        going: p.goingCount ? t('post.attendance.goingCount', { count: p.goingCount }) : undefined,
      };
    },
    [t, Colors],
  );

  // ── Enquadramento ──────────────────────────────────────────────────
  const focusCoords = useMemo(() => {
    const lat = Number(params.lat);
    const lng = Number(params.lng);
    return Number.isFinite(lat) && Number.isFinite(lng) ? { latitude: lat, longitude: lng } : null;
  }, [params.lat, params.lng]);

  const userLatitude = user?.latitude;
  const userLongitude = user?.longitude;
  const userCoords = useMemo<Coords | null>(
    () =>
      userLatitude != null && userLongitude != null
        ? { latitude: userLatitude, longitude: userLongitude }
        : null,
    [userLatitude, userLongitude],
  );

  // Foco vindo de outra tela > localização do usuário > centro padrão. Fica
  // num estado (não num memo) porque a tela cheia remonta o mapa: ao alternar,
  // o enquadramento passa a ser o último que o usuário deixou (ver
  // toggleFullscreen) — e nunca muda com o pan em si, senão o mapa "puxaria"
  // de volta a cada novo lote de pins.
  const [view, setView] = useState<{
    center: { latitude: number; longitude: number };
    zoom: number;
    focusId?: string;
    // Só ao trocar o tema do mapa (ver toggleMapDark): reabre inclinado/girando.
    pitch?: number;
    bearing?: number;
    orbit?: boolean;
  }>(() => {
    // Abriu já com um lugar: começa enquadrado nele (o `flyTo` não chega a
    // um mapa que ainda está carregando).
    const place = getMapPlaceFocus(params.place);
    if (place) return { center: bboxCenter(place.bbox), zoom: zoomForBbox(place.bbox) };
    return {
      center: focusCoords ?? userCoords ?? DEFAULT_CENTER,
      zoom: focusCoords ? MAP_FOCUS_ZOOM : 15,
      focusId: params.focus as string | undefined,
    };
  });
  // Usuário carregou depois do primeiro render (sessão restaurada): centra nele.
  const viewTouched = useRef(false);
  useEffect(() => {
    if (!viewTouched.current && !focusCoords && !params.place && userCoords) {
      setView((v) => ({ ...v, center: userCoords }));
    }
  }, [focusCoords, userCoords, params.place]);

  const [bounds, setBounds] = useState<MapBounds | null>(null);
  const handleBoundsChange = useCallback((b: MapBounds) => setBounds(b), []);
  const [flyTo, setFlyTo] = useState<MapFlyTo | null>(null);
  const flySeq = useRef(0);
  // `orbit`: tela cheia — chega inclinado e gira devagar enquanto o post
  // segue selecionado (ver leafletHtml.ts::startOrbit).
  const flyToPost = useCallback((p: Post, orbit = false) => {
    if (p.latitude == null || p.longitude == null) return;
    setFlyTo({ latitude: p.latitude, longitude: p.longitude, id: p.id, zoom: MAP_FOCUS_ZOOM, orbit, nonce: ++flySeq.current });
  }, []);

  // ── Modo, busca e filtros ──────────────────────────────────────────
  const [mode, setMode] = useState<MapMode>(() => (getMapPlaceFocus(params.place) && params.mode === 'events' ? 'events' : 'all'));
  const accent = useMapAccent(mode);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);
  const [filterOpen, setFilterOpen] = useState(false);
  // Conteúdo do painel de filtro: o do modo de quando ele estava aberto —
  // trocar de modo fecha o painel, e ele encolhe com o filtro antigo dentro.
  const [filterPanelMode, setFilterPanelMode] = useState<MapMode>(mode);
  if (filterOpen && filterPanelMode !== mode) setFilterPanelMode(mode);
  // Alcance da lista: "Tudo" (global, mais perto primeiro) ou só o recorte visível.
  // Chegando de "Ver eventos em X" (painel de bairros), começa no recorte:
  // a lista é a do lugar enquadrado, não a de perto do usuário.
  const [scope, setScope] = useState<MapListScope>(() => (getMapPlaceFocus(params.place) ? 'viewport' : 'all'));
  // Lugar vindo do painel de bairros (ver "Lugar vindo do painel" abaixo).
  const [placeFocus, setPlaceFocus] = useState<MapPlaceFocus | null>(() => getMapPlaceFocus(params.place));
  const [hiddenCategories, setHiddenCategories] = useState<PostCategory[]>([]);
  const [typeFilter, setTypeFilter] = useState<EventTypeOption[]>([]);

  const changeMode = (next: MapMode) => {
    if (next === mode) return;
    setMode(next);
    // O painel de filtro troca de conteúdo com o modo — fecha pra não abrir
    // "do nada" um filtro diferente do que o usuário tinha aberto.
    setFilterOpen(false);
    setSelectedStackIds(null);
    setSelectedId(null);
    setClosingId(null);
  };

  // Categorias cujo NOME casa com o termo ("venda" → Vendas) — resolvido
  // aqui porque o backend não conhece os rótulos traduzidos.
  const matchCategories = useMemo(() => {
    if (!debouncedQuery || mode === 'events') return [];
    const term = foldText(debouncedQuery);
    return MAP_CATEGORIES.filter((c) => foldText(t(`categories.${c}`)).includes(term));
  }, [debouncedQuery, mode, t]);

  const filterQuery = useMemo<MapPostsQuery>(
    () =>
      mode === 'events'
        ? { eventsOnly: true, eventTypeIds: typeFilter.map((x) => x.id) }
        : {
            categories: hiddenCategories.length
              ? MAP_CATEGORIES.filter((c) => !hiddenCategories.includes(c))
              : undefined,
          },
    [mode, typeFilter, hiddenCategories],
  );
  const nothingSelected = mode === 'all' && hiddenCategories.length === MAP_CATEGORIES.length;
  // Selo do botão de filtro: quantos filtros estão aplicados (tipos
  // escolhidos / categorias ocultas) — nada quando o mapa mostra tudo.
  const filterCount = mode === 'events' ? typeFilter.length : hiddenCategories.length;

  // ── Pins (recorte visível) ─────────────────────────────────────────
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const boundsSeq = useRef(0);
  useEffect(() => {
    if (!bounds) return;
    if (nothingSelected) return;
    const seq = ++boundsSeq.current;
    // Pans dentro da área já buscada saem do cache (lib/mapPinsCache.ts).
    getMapPinsInBounds(
      { ...filterQuery, query: debouncedQuery, matchCategories },
      { minLat: bounds.south, maxLat: bounds.north, minLng: bounds.west, maxLng: bounds.east },
    )
      .then((r) => { if (seq === boundsSeq.current) setPosts(r); })
      .catch(() => {})
      .finally(() => { if (seq === boundsSeq.current) setLoading(false); });
  }, [bounds, filterQuery, debouncedQuery, matchCategories, nothingSelected]);

  // ── Lista global ("Tudo"): posts com local em qualquer lugar (com ou sem
  // termo), ordenados pela distância ao centro do mapa NO MOMENTO da busca
  // (não refaz a cada pan, senão a lista "pularia" enquanto o usuário anda).
  // Em "No recorte do mapa" a lista é a dos próprios pins, que já vêm
  // filtrados pelo termo.
  const globalList = scope === 'all' && !nothingSelected;
  const nearReady = !!bounds || !!userCoords;
  // Com um lugar em foco, "mais perto" é a partir dele (o recorte ainda pode
  // estar voando até lá quando a busca sai).
  const placeAnchor = useMemo(() => (placeFocus ? bboxCenter(placeFocus.bbox) : null), [placeFocus]);
  const searchKey = `${debouncedQuery}|${JSON.stringify(filterQuery)}|${matchCategories.join(',')}|${nearReady}|${placeFocus?.id ?? ''}`;
  const [searchState, setSearchState] = useState<{ key: string; posts: Post[] }>({ key: '', posts: [] });
  const boundsRef = useRef(bounds);
  useEffect(() => {
    boundsRef.current = bounds;
  }, [bounds]);
  useEffect(() => {
    if (!globalList) return;
    const near = placeAnchor ?? (boundsRef.current ? boundsCenter(boundsRef.current) : userCoords ?? undefined);
    if (!debouncedQuery && !near) return;
    let cancelled = false;
    api
      .getMapPosts({ ...filterQuery, query: debouncedQuery, matchCategories, near })
      .then((r) => { if (!cancelled) setSearchState({ key: searchKey, posts: r }); })
      .catch(() => { if (!cancelled) setSearchState({ key: searchKey, posts: [] }); });
    return () => {
      cancelled = true;
    };
  }, [searchKey, globalList, debouncedQuery, filterQuery, matchCategories, userCoords, placeAnchor]);
  // Enquanto a lista nova não chega, mantém a anterior (com o indicador no
  // título) em vez de piscar vazia a cada tecla.
  const searching = globalList && (nearReady || !!debouncedQuery) && searchState.key !== searchKey;
  const globalResults = useMemo(
    () => (globalList ? searchState.posts : []),
    [globalList, searchState.posts],
  );

  // ── Bairro do centro do mapa (subtítulo) ───────────────────────────
  const [viewportNeighborhood, setViewportNeighborhood] = useState<string | null>(null);
  useEffect(() => {
    if (!bounds) return;
    const c = boundsCenter(bounds);
    // Mesmo ponto (arredondado) já resolvido nesta sessão: sem requisição.
    const key = `${c.latitude.toFixed(MAP_NEIGHBORHOOD_CACHE_PRECISION)},${c.longitude.toFixed(MAP_NEIGHBORHOOD_CACHE_PRECISION)}`;
    const known = viewportNeighborhoodCache.get(key);
    if (known) {
      setViewportNeighborhood(known);
      return;
    }
    const timer = setTimeout(() => {
      api
        .resolveNeighborhood(c.latitude, c.longitude)
        .then((r) => {
          viewportNeighborhoodCache.set(key, r.neighborhood);
          setViewportNeighborhood(r.neighborhood);
        })
        // Ponto sem bairro resolvível (ex.: sobre água) — mantém o último.
        .catch(() => {});
    }, MAP_NEIGHBORHOOD_RESOLVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [bounds]);

  const [stats, setStats] = useState<NeighborhoodStats | null>(null);
  useEffect(() => {
    api.getNeighborhoodStats().then(setStats).catch(() => setStats(null));
  }, []);

  // ── Anúncios do formato "mapa" ─────────────────────────────────────
  // Pool por cidade; o que vira marker é filtrado por `bounds` no cliente.
  // Aparecem SEMPRE — em qualquer modo, busca ou filtro: o pin patrocinado
  // não é um resultado da busca, é um espaço contratado no mapa.
  const [adCandidates, setAdCandidates] = useState<Ad[]>([]);
  const [adViewerId, setAdViewerId] = useState<string | undefined>(undefined);
  useEffect(() => {
    getOrCreateAdViewerId().then(setAdViewerId);
  }, []);
  useEffect(() => {
    adsApi
      .getAds('map', {
        city: user?.city,
        engagement: (user?.interactionsCount ?? 0) >= 5 ? 'active' : undefined,
        viewerId: adViewerId,
        limit: 50,
      })
      .then(setAdCandidates)
      .catch(() => setAdCandidates([]));
  }, [user?.city, user?.interactionsCount, adViewerId]);

  const adsInBounds = useMemo(() => {
    if (!bounds) return [];
    return adCandidates.filter(
      (a) =>
        a.latitude != null &&
        a.longitude != null &&
        a.latitude >= bounds.south &&
        a.latitude <= bounds.north &&
        a.longitude >= bounds.west &&
        a.longitude <= bounds.east,
    );
  }, [adCandidates, bounds]);

  // Impressão real: anúncio dentro da área visível por ≥ 1s contínuo (mesmo
  // padrão de viewability do feed — ver lib/useAdImpression.ts).
  const trackedAdIdsRef = useRef<Set<number>>(new Set());
  const dwellTimersRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());
  useEffect(() => {
    const inBoundsIds = new Set(adsInBounds.map((a) => a.id));
    dwellTimersRef.current.forEach((timer, id) => {
      if (!inBoundsIds.has(id)) {
        clearTimeout(timer);
        dwellTimersRef.current.delete(id);
      }
    });
    for (const ad of adsInBounds) {
      if (trackedAdIdsRef.current.has(ad.id) || dwellTimersRef.current.has(ad.id)) continue;
      const timer = setTimeout(() => {
        dwellTimersRef.current.delete(ad.id);
        trackedAdIdsRef.current.add(ad.id);
        adsApi.trackAdImpression(ad.id, {
          viewerId: adViewerId,
          creativeId: ad.creativeId,
          format: 'map',
          neighborhood: user?.neighborhood,
        });
      }, 1000);
      dwellTimersRef.current.set(ad.id, timer);
    }
  }, [adsInBounds, adViewerId, user?.neighborhood]);
  useEffect(
    () => () => {
      dwellTimersRef.current.forEach((timer) => clearTimeout(timer));
    },
    [],
  );

  // ── Markers ────────────────────────────────────────────────────────
  const located = useMemo(
    () => (nothingSelected ? [] : posts.filter((p) => p.latitude != null && p.longitude != null)),
    [posts, nothingSelected],
  );

  const markers = useMemo(() => {
    const list: MapMarker[] = located.map((p) => ({
      id: p.id,
      latitude: p.latitude as number,
      longitude: p.longitude as number,
      color: postPinColor(p, Colors),
      title: p.title || p.content.slice(0, 60),
      description: p.content,
      // Evento: o balão ganha o bloco de local/dia/horário/tipos abaixo da
      // descrição.
      event: p.category === 'evento' ? eventInfo(p) : undefined,
      authorName: p.author.name,
      authorAvatar: p.author.avatar,
      imageUrl: p.media?.find((m) => m.type === 'image')?.url,
      createdAt: p.createdAt,
      maxAgeDays: CATEGORY_LIFESPAN_DAYS[p.category],
    }));
    for (const ad of adsInBounds) {
      list.push({
        id: `ad-${ad.id}`,
        latitude: ad.latitude as number,
        longitude: ad.longitude as number,
        color: Colors.accent,
        title: ad.title,
        description: ad.content,
        authorName: t('map.sponsoredAuthor'),
        imageUrl: ad.imageUrl,
      });
    }
    return list;
  }, [located, Colors, adsInBounds, t, eventInfo]);

  // ── Lista abaixo do mapa ───────────────────────────────────────────
  const distanceFrom = userCoords ?? (bounds ? boundsCenter(bounds) : null);
  const withDistance = useCallback(
    (list: Post[]) =>
      list.map((post) => ({
        post,
        meters:
          userCoords && post.latitude != null && post.longitude != null
            ? haversineMeters(userCoords, { latitude: post.latitude, longitude: post.longitude })
            : null,
      })),
    [userCoords],
  );

  // Tocar numa "pilha" de pins (vários no mesmo ponto) lista só eles aqui.
  const [selectedStackIds, setSelectedStackIds] = useState<string[] | null>(null);

  const listItems = useMemo(() => {
    if (selectedStackIds) {
      const ids = new Set(selectedStackIds);
      return withDistance(located.filter((p) => ids.has(p.id)));
    }
    const items = withDistance(globalList ? globalResults : located);
    // A lista global já vem do backend ordenada pela distância ao ponto da
    // busca — reordenar pelo centro ATUAL a faria pular a cada pan.
    const ref = globalList ? null : distanceFrom;
    const dist = (p: Post) =>
      ref ? haversineMeters(ref, { latitude: p.latitude!, longitude: p.longitude! }) : 0;
    if (mode === 'events') {
      // Próximos primeiro; no mesmo dia, o mais perto (sort é estável).
      items.sort(
        (a, b) =>
          (nextEventDate(a.post) ?? '').localeCompare(nextEventDate(b.post) ?? '') ||
          dist(a.post) - dist(b.post),
      );
    } else if (ref) {
      items.sort((a, b) => dist(a.post) - dist(b.post));
    }
    return items;
  }, [selectedStackIds, globalList, globalResults, located, withDistance, distanceFrom, mode]);

  // ── Tela cheia (só desktop) ────────────────────────────────────────
  const [fullscreen, setFullscreen] = useState(false);
  const isFullscreen = fullscreen && isWide;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // O que estava aberto encolhe de volta (animado) enquanto o novo se abre.
  const [closingId, setClosingId] = useState<string | null>(null);

  // ── Lugar vindo do painel de bairros ("Ver eventos em X") ──────────
  // Destacado no mapa até o usuário fechar o chip. A aba do mapa pode já
  // estar montada (abas não desmontam): o parâmetro novo é tratado durante o
  // render (estado derivado), sem efeito.
  const [handledPlace, setHandledPlace] = useState(params.place);
  if (params.place !== handledPlace) {
    setHandledPlace(params.place);
    const place = getMapPlaceFocus(params.place);
    if (place) {
      setPlaceFocus(place);
      setFlyTo({ ...bboxCenter(place.bbox), bbox: place.bbox, nonce: -Number(place.id) });
      setSelectedStackIds(null);
      setSelectedId(null);
      setClosingId(null);
      setScope('viewport');
      if (params.mode === 'events') {
        setMode('events');
        setFilterOpen(false);
      }
    }
  }
  const placeHighlight = useMemo(
    () => (placeFocus ? { polygons: placeFocus.polygons, color: Colors.category.evento } : null),
    [placeFocus, Colors],
  );
  const placeChip = placeFocus && (
    <View style={styles.placeChipRow} pointerEvents="box-none">
    <View style={styles.placeChip}>
      <Ionicons name="calendar" size={14} color={Colors.category.evento} />
      <Text style={styles.placeChipText} numberOfLines={1}>{t('map.placeChip', { place: placeFocus.name })}</Text>
      <TouchableOpacity onPress={() => setPlaceFocus(null)} hitSlop={8} accessibilityLabel={t('map.placeChipClear')}>
        <Ionicons name="close" size={16} color={Colors.textSecondary} />
      </TouchableOpacity>
    </View>
    </View>
  );
  const selectPost = (id: string | null) => {
    if (selectedId && selectedId !== id) setClosingId(selectedId);
    else if (id === closingId) setClosingId(null);
    setSelectedId(id);
  };

  // O post escolhido se expande NO LUGAR dele na lista — então ele precisa
  // estar na lista: se passou do teto, entra no fim; se nem é resultado (pin
  // da área com uma busca ativa), entra no topo.
  const visibleItems = useMemo(() => {
    const head = listItems.slice(0, MAP_LIST_LIMIT);
    if (!isFullscreen || !selectedId || head.some((i) => i.post.id === selectedId)) return head;
    const inList = listItems.find((i) => i.post.id === selectedId);
    if (inList) return [...head, inList];
    const pin = located.find((p) => p.id === selectedId);
    return pin ? [...withDistance([pin]), ...head] : head;
  }, [listItems, isFullscreen, selectedId, located, withDistance]);
  const hiddenItemsCount = Math.max(0, listItems.length - MAP_LIST_LIMIT);

  const inView = scope === 'viewport';
  const listTitle = selectedStackIds
    ? t('map.stackTitle', { count: selectedStackIds.length })
    : debouncedQuery
    ? t(inView ? 'map.list.resultsInView' : 'map.list.results', { query: debouncedQuery })
    : mode === 'events'
    ? t(inView ? 'map.list.upcomingEvents' : 'map.list.upcomingEventsAll')
    : t(inView ? 'map.list.inThisArea' : 'map.list.nearest');

  const emptyText = nothingSelected
    ? t('map.list.noCategories')
    : debouncedQuery
    ? inView
      ? t('map.list.noResultsInView')
      : mode === 'events'
      ? t('map.list.noEventResults')
      : t('map.list.noResults')
    : mode === 'events'
    ? typeFilter.length
      ? t(inView ? 'map.list.noEventsOfType' : 'map.list.noEventsOfTypeAnywhere')
      : t(inView ? 'map.list.noEvents' : 'map.list.noEventsAnywhere')
    : t(inView ? 'map.list.noPostsInView' : 'map.noLocatedPosts');
  // "No recorte do mapa": a lista troca em fade quando o recorte traz outros
  // posts (FadeSwap). A chave é o conjunto da lista — o post escolhido que
  // entra nela sem ser resultado (tela cheia) não dispara troca.
  const listSwapKey = `${listItems.slice(0, MAP_LIST_LIMIT).map((i) => i.post.id).join(',')}|${listItems.length ? '' : emptyText}`;

  // Ao escolher (pelo pin ou pela lista), rola a barra lateral até o item
  // expandido — o pin pode ser de um item bem lá embaixo.
  // De novo quando termina de se abrir, pra caber inteiro.
  const rowRefs = useRef(new Map<string, View | null>());
  const scrollRowIntoView = (id: string) => {
    const node = rowRefs.current.get(id) as unknown as HTMLElement | null | undefined;
    node?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  };
  useEffect(() => {
    if (!isFullscreen || !selectedId) return;
    const node = rowRefs.current.get(selectedId) as unknown as HTMLElement | null | undefined;
    node?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, [isFullscreen, selectedId]);

  const toggleFullscreen = () => {
    // Reabre o mapa exatamente onde o usuário estava (o mapa é remontado
    // num layout novo). Sem focusId: o foco vindo de outra tela já foi usado.
    viewTouched.current = true;
    if (bounds) {
      setView({ center: boundsCenter(bounds), zoom: bounds.zoom ?? 15, focusId: undefined });
    }
    setFlyTo(null);
    setFullscreen((v) => !v);
    if (fullscreen) setSelectedId(null);
    setClosingId(null);
  };

  // O tema do mapa troca dentro dele (LeafletMap manda pro iframe, sem
  // remontar — câmera, pins e órbita ficam). Grava a mesma preferência de
  // Configurações → Aparência → Tema do mapa.
  const toggleMapDark = (dark: boolean) => setMapMode(dark ? 'dark' : 'light');
  const darkSwitch = (
    <View style={styles.mapThemeFab}>
      <GlassSwitch
        size="sm"
        value={mapDark}
        onValueChange={toggleMapDark}
        icon={{
          on: <Ionicons name="moon" size={11} color="#FFFFFF" />,
          off: <Ionicons name="moon-outline" size={11} color={Colors.textSecondary} />,
        }}
        accessibilityLabel={t('map.darkMode')}
      />
    </View>
  );

  // Esc sai da tela cheia (web).
  useEffect(() => {
    if (!isFullscreen || Platform.OS !== 'web' || typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (selectedId) selectPost(null);
      else toggleFullscreen();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFullscreen, selectedId, bounds]);

  const openPost = (p: Post) => router.push(`/${p.author.username}/post/${p.publicId}` as any);

  const scrollRef = useRef<ScrollView>(null);
  useRegisterScrollToTop('map', () => {
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  });

  const handleSelectMarker = (id: string, opts?: { fromCard?: boolean }) => {
    const clickedAd = adsInBounds.find((a) => `ad-${a.id}` === id);
    if (clickedAd) {
      adsApi.trackAdClick(clickedAd.id, { viewerId: adViewerId, creativeId: clickedAd.creativeId, format: 'map' });
      Linking.openURL(clickedAd.targetUrl);
      return;
    }
    const clickedPost = located.find((p) => p.id === id);
    if (!clickedPost) return;
    // Tela cheia: o pin só abre o post na barra lateral (expandido no lugar
    // dele na lista, com rotas); o "Ver post completo" do balão leva à tela
    // do post. Visão normal: os dois abrem o post direto, como antes.
    if (isFullscreen && !opts?.fromCard) {
      selectPost(clickedPost.id);
      flyToPost(clickedPost, true);
    } else openPost(clickedPost);
  };

  // O painel de filtro abre abaixo da busca, que costuma estar no pé da tela
  // (o mapa ocupa o topo) — rola até a busca pra ele aparecer. Celular:
  // sempre. Desktop: só se menos da metade dele estiver à vista. Mede o
  // painel quando ele começa a abrir (Collapsible já mede a altura final).
  const toolbarY = useRef(0);
  const filterPanelTop = useRef(0);
  const scrollY = useRef(0);
  const viewportH = useRef(0);
  const revealPending = useRef(false);
  const toggleFilter = () => {
    const opening = !filterOpen;
    setFilterOpen(opening);
    revealPending.current = opening && !isFullscreen;
  };
  const onFilterPanelOpening = (height: number) => {
    if (!revealPending.current) return;
    revealPending.current = false;
    const top = toolbarY.current + filterPanelTop.current;
    const visible =
      Math.min(top + height, scrollY.current + viewportH.current) - Math.max(top, scrollY.current);
    if (isWide && height > 0 && visible / height >= 0.5) return;
    scrollRef.current?.scrollTo({ y: Math.max(0, toolbarY.current - 12), animated: true });
  };

  // Desktop: a coluna do mapa não vai até a borda da janela — a roda do
  // mouse na faixa vazia à direita dela não rolava nada. Repassa pra lista,
  // com uma rolagem suave própria (scrollTop direto dá saltos secos, e
  // scrollBy smooth reinicia a cada evento, perdendo distância): acumula um
  // alvo e aproxima dele a cada quadro.
  useEffect(() => {
    if (Platform.OS !== 'web' || !isWide || isFullscreen || typeof window === 'undefined') return;
    let target = 0;
    let pos = 0;
    let frame = 0;
    const step = (node: HTMLElement) => {
      // Rolou por outro meio no meio da animação (barra, teclado, roda em
      // cima da lista): desiste e deixa o navegador mandar.
      if (Math.abs(node.scrollTop - pos) > 2) {
        frame = 0;
        return;
      }
      const diff = target - pos;
      if (Math.abs(diff) < 0.5) {
        node.scrollTop = target;
        frame = 0;
        return;
      }
      pos += diff * MAP_WHEEL_SMOOTHING;
      node.scrollTop = pos;
      frame = requestAnimationFrame(() => step(node));
    };
    const onWheel = (e: WheelEvent) => {
      const node = (scrollRef.current as any)?.getScrollableNode?.() as HTMLElement | undefined;
      if (!node) return;
      const rect = node.getBoundingClientRect();
      if (e.clientX <= rect.right || e.clientY < rect.top || e.clientY > rect.bottom) return;
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? rect.height : 1;
      if (!frame) target = pos = node.scrollTop;
      const max = node.scrollHeight - node.clientHeight;
      target = Math.min(max, Math.max(0, target + e.deltaY * unit));
      if (!frame) frame = requestAnimationFrame(() => step(node));
    };
    window.addEventListener('wheel', onWheel, { passive: true });
    return () => {
      window.removeEventListener('wheel', onWheel);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [isWide, isFullscreen]);

  const neighborhoodLabel = viewportNeighborhood || user?.neighborhood || t('map.neighborhoodNotSet');

  // ── Blocos compartilhados entre as duas visões ─────────────────────
  const toolbar = (
    <View style={styles.toolbar}>
      <View
        style={styles.toolbarMain}
        onLayout={(e) => {
          filterPanelTop.current = e.nativeEvent.layout.height;
        }}
      >
      <MapSearchBar
        mode={mode}
        value={query}
        onChangeText={(v) => {
          setQuery(v);
          setSelectedStackIds(null);
        }}
        filterOpen={filterOpen}
        onToggleFilter={toggleFilter}
        filterCount={filterCount}
      />
      <MapScopeSwitch
        mode={mode}
        scope={scope}
        stretch={!isWide || isFullscreen}
        onChange={(next) => {
          setScope(next);
          setSelectedStackIds(null);
        }}
      />
      </View>
      <Collapsible open={filterOpen} duration={MAP_FILTER_PANEL_MS} onOpening={onFilterPanelOpening}>
        <View style={styles.filterPanel}>
          {filterPanelMode === 'events' ? (
            <EventTypeFilter selected={typeFilter} onChange={setTypeFilter} />
          ) : (
            <MapCategoryFilter hidden={hiddenCategories} onChange={setHiddenCategories} />
          )}
        </View>
      </Collapsible>
    </View>
  );

  const resultsSection = (
    <View style={styles.listSection}>
      <View style={styles.listHeader}>
        <View style={styles.listHeaderText}>
          <Text style={styles.listTitle} numberOfLines={1}>{listTitle}</Text>
          {!searching && listItems.length > 0 && (
            <Text style={styles.listCount}>
              {t(mode === 'events' ? 'map.list.countEvents' : 'map.list.count', { count: listItems.length })}
            </Text>
          )}
        </View>
        {searching && <ActivityIndicator size="small" color={accent} />}
        {selectedStackIds && (
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => setSelectedStackIds(null)}
            accessibilityLabel={t('map.backToNearby')}
          >
            <Ionicons name="close" size={18} color={Colors.textSecondary} />
          </TouchableOpacity>
        )}
      </View>

      <FadeSwap
        swapKey={listSwapKey}
        value={{ visibleItems, listCount: listItems.length, hiddenItemsCount, emptyText }}
        enabled={inView}
        outMs={MAP_LIST_SWAP_OUT_MS}
        inMs={MAP_LIST_SWAP_IN_MS}
      >
      {({ visibleItems, listCount, hiddenItemsCount, emptyText }) => !searching && listCount === 0 ? (
        <View style={styles.emptyBox}>
          <Ionicons
            name={mode === 'events' ? 'calendar-clear-outline' : debouncedQuery ? 'search-outline' : 'map-outline'}
            size={28}
            color={Colors.textTertiary}
          />
          <Text style={styles.emptyText}>{emptyText}</Text>
        </View>
      ) : (
        <View style={styles.list}>
          {visibleItems.map(({ post, meters }) =>
            isFullscreen && (post.id === selectedId || post.id === closingId) ? (
              <View
                key={post.id}
                ref={(node) => {
                  rowRefs.current.set(post.id, node);
                }}
              >
                <ExpandInPlace
                  open={post.id === selectedId}
                  onOpened={() => scrollRowIntoView(post.id)}
                  onClosed={() => setClosingId((c) => (c === post.id ? null : c))}
                >
                  <MapPlaceDetail
                    post={post}
                    meters={meters}
                    onClose={() => selectPost(null)}
                    onOpen={() => openPost(post)}
                  />
                </ExpandInPlace>
              </View>
            ) : (
            <MapResultRow
              key={post.id}
              post={post}
              meters={meters}
              mode={mode}
              compact={!isWide || isFullscreen}
              onPress={() => {
                if (isFullscreen) {
                  selectPost(post.id);
                  flyToPost(post, true);
                } else openPost(post);
              }}
              onLocate={
                isFullscreen
                  ? undefined
                  : () => {
                      flyToPost(post);
                      scrollRef.current?.scrollTo({ y: 0, animated: true });
                    }
              }
            />
            ),
          )}
          {hiddenItemsCount > 0 && (
            <Text style={styles.moreHint}>{t(globalList && !selectedStackIds ? 'map.list.moreResults' : 'map.list.moreOnMap', { count: hiddenItemsCount })}</Text>
          )}
        </View>
      )}
      </FadeSwap>
    </View>
  );

  const map = (style: object) => (
    <LeafletMap
      center={view.center}
      zoom={view.zoom}
      pitch={view.pitch}
      bearing={view.bearing}
      orbit={view.orbit}
      markers={markers}
      focusId={view.focusId}
      flyTo={flyTo}
      highlight={placeHighlight}
      orbiting={isFullscreen && !!selectedId}
      cardHint={t('map.pinOpenPost')}
      onBoundsChange={handleBoundsChange}
      onSelectStack={(ids) => {
        setSelectedStackIds(ids);
        setSelectedId(null);
    setClosingId(null);
      }}
      onSelectMarker={handleSelectMarker}
      style={style}
    />
  );

  // ── Tela cheia ─────────────────────────────────────────────────────
  if (isFullscreen) {
    return (
      <SafeAreaView style={styles.fsContainer} edges={['top']}>
        <View style={[styles.fsSidebar, { width: MAP_FULLSCREEN_SIDEBAR_WIDTH }]}>
          <View style={styles.fsHeader}>
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={toggleFullscreen}
              accessibilityLabel={t('map.fullscreen.exit')}
            >
              <Ionicons name="arrow-back" size={20} color={Colors.text} />
            </TouchableOpacity>
            <View style={styles.headerTexts}>
              <Text style={styles.headerTitle}>{t('map.title')}</Text>
              <View style={styles.headerSub}>
                <Ionicons name="location" size={14} color={Colors.primary} />
                <Text style={styles.headerSubText} numberOfLines={1}>{neighborhoodLabel}</Text>
              </View>
            </View>
          </View>
          <View style={styles.fsControls}>
            <MapModeSwitch mode={mode} onChange={changeMode} stretch />
          </View>
          <ScrollView style={styles.flex} contentContainerStyle={styles.fsScroll} keyboardShouldPersistTaps="handled">
            <View style={styles.fsToolbar}>{toolbar}</View>
            {resultsSection}
          </ScrollView>
        </View>

        <View style={styles.fsMapArea}>
          {map(styles.map)}
          {loading && !nothingSelected && (
            <View style={styles.mapLoading}>
              <ActivityIndicator color={Colors.primary} size="large" />
            </View>
          )}
          <View style={styles.fsMapActions}>
            {userCoords && (
              <TouchableOpacity
                style={styles.mapFab}
                onPress={() =>
                  setFlyTo({ ...userCoords, zoom: 16, nonce: ++flySeq.current })
                }
                accessibilityLabel={t('map.fullscreen.myLocation')}
              >
                <Ionicons name="navigate" size={18} color={Colors.text} />
              </TouchableOpacity>
            )}
            <TouchableOpacity style={styles.mapFabWide} onPress={toggleFullscreen}>
              <Ionicons name="contract-outline" size={18} color={Colors.text} />
              <Text style={styles.mapFabText}>{t('map.fullscreen.exitShort')}</Text>
            </TouchableOpacity>
            {darkSwitch}
          </View>
          {placeChip}
        </View>
      </SafeAreaView>
    );
  }

  // ── Visão normal ───────────────────────────────────────────────────
  return (
    <FeedLayout showMobileMenu={false} hideRightSidebar>
      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={32}
        onScroll={(e) => {
          scrollY.current = e.nativeEvent.contentOffset.y;
        }}
        onLayout={(e) => {
          viewportH.current = e.nativeEvent.layout.height;
        }}
      >
        <View style={styles.header}>
          <View style={styles.headerTop}>
            <View style={styles.headerTexts}>
              <Text style={styles.headerTitle}>{t('map.title')}</Text>
              <View style={styles.headerSub}>
                <Ionicons name="location" size={14} color={Colors.primary} />
                <Text style={styles.headerSubText} numberOfLines={1}>{neighborhoodLabel}</Text>
              </View>
            </View>
            {isWide ? <MapModeSwitch mode={mode} onChange={changeMode} /> : <MobileMenu inline />}
          </View>
          {!isWide && (
            <View style={styles.headerSwitchRow}>
              <MapModeSwitch mode={mode} onChange={changeMode} stretch />
            </View>
          )}
        </View>

        <View style={[styles.mapWrapper, { height: isWide ? MAP_HEIGHT_WIDE : MAP_HEIGHT_MOBILE }]}>
          {map(styles.map)}
          {loading && !nothingSelected && (
            <View style={styles.mapLoading}>
              <ActivityIndicator color={Colors.primary} size="large" />
            </View>
          )}
          <View style={styles.mapActions}>
            {isWide && (
              <TouchableOpacity style={styles.mapFabWide} onPress={toggleFullscreen}>
                <Ionicons name="expand-outline" size={17} color={Colors.text} />
                <Text style={styles.mapFabText}>{t('map.fullscreen.enter')}</Text>
              </TouchableOpacity>
            )}
            {darkSwitch}
          </View>
          {placeChip}
        </View>

        <View
          style={styles.normalToolbar}
          onLayout={(e) => {
            toolbarY.current = e.nativeEvent.layout.y;
          }}
        >
          {toolbar}
        </View>
        {resultsSection}

        {mode === 'all' && (
          <View style={styles.heatCard}>
            <LinearGradient colors={Colors.gradient.primary} style={styles.heatGradient}>
              <View style={styles.heatContent}>
                <View>
                  <Text style={styles.heatTitle}>{t('map.activityTitle')}</Text>
                  <Text style={styles.heatDesc}>
                    {stats ? t('map.activityStats', { posts: stats.posts, neighbors: stats.neighbors }) : '—'}
                  </Text>
                </View>
                <View style={styles.heatIcon}>
                  <Ionicons name="pulse" size={26} color="rgba(255,255,255,0.9)" />
                </View>
              </View>
            </LinearGradient>
          </View>
        )}

        <View style={{ height: 24 }} />
      </ScrollView>
    </FeedLayout>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  flex: { flex: 1 },
  header: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 12,
    backgroundColor: Colors.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  headerTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  headerSwitchRow: { marginTop: 12 },
  headerTexts: { flex: 1, minWidth: 0 },
  headerTitle: { fontSize: 22, fontWeight: '800', color: Colors.text, letterSpacing: -0.5 },
  headerSub: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  headerSubText: { fontSize: 13, color: Colors.textSecondary, flexShrink: 1 },
  mapWrapper: {
    margin: 16,
    marginBottom: 0,
    borderRadius: 20,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: Colors.surface,
    ...Colors.shadow.md,
  },
  map: { flex: 1, width: '100%', height: '100%' },
  mapLoading: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surface + 'A3',
    pointerEvents: 'none',
  },
  // Canto superior esquerdo: o direito já tem os controles de zoom do MapLibre.
  mapActions: { position: 'absolute', top: 12, left: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  mapFab: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    ...Colors.shadow.md,
  },
  mapFabWide: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    ...Colors.shadow.md,
  },
  mapFabText: { fontSize: 13, fontWeight: '700', color: Colors.text },
  // "Eventos em X": lugar destacado vindo do painel de bairros — no topo, ao
  // centro (os cantos de cima já têm o switch de tema e o zoom).
  placeChipRow: { position: 'absolute', top: 12, left: 0, right: 0, alignItems: 'center' },
  placeChip: {
    maxWidth: '60%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 10,
    paddingRight: 8,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    ...Colors.shadow.md,
  },
  placeChipText: { fontSize: 13, fontWeight: '700', color: Colors.text, flexShrink: 1 },
  mapThemeFab: {
    padding: 5,
    borderRadius: 999,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    ...Colors.shadow.md,
  },
  normalToolbar: { paddingHorizontal: 16, paddingTop: 16 },
  toolbar: {},
  toolbarMain: { gap: 10 },
  filterPanel: { paddingTop: 10 },
  listSection: { paddingTop: 20, paddingBottom: 8 },
  listHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    marginBottom: 12,
    minHeight: 28,
  },
  listHeaderText: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  listTitle: { fontSize: 17, fontWeight: '700', color: Colors.text, flexShrink: 1 },
  listCount: { fontSize: 13, fontWeight: '600', color: Colors.textTertiary },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: { paddingHorizontal: 16, gap: 10 },
  moreHint: { fontSize: 12, color: Colors.textTertiary, textAlign: 'center', paddingTop: 6 },
  emptyBox: { alignItems: 'center', gap: 8, paddingVertical: 28, paddingHorizontal: 24 },
  emptyText: { fontSize: 13, color: Colors.textTertiary, textAlign: 'center', lineHeight: 19, maxWidth: 360 },
  heatCard: { margin: 16, marginTop: 12, borderRadius: 16, overflow: 'hidden', ...Colors.shadow.md },
  heatGradient: { borderRadius: 16 },
  heatContent: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 20 },
  heatTitle: { fontSize: 16, fontWeight: '700', color: '#fff' },
  heatDesc: { fontSize: 13, color: 'rgba(255,255,255,0.75)', marginTop: 4 },
  heatIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Tela cheia
  fsContainer: { flex: 1, flexDirection: 'row', backgroundColor: Colors.background },
  fsSidebar: {
    backgroundColor: Colors.background,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: Colors.border,
  },
  fsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingTop: 14,
    paddingBottom: 12,
    backgroundColor: Colors.surface,
  },
  fsControls: {
    paddingHorizontal: 16,
    paddingBottom: 14,
    backgroundColor: Colors.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  fsScroll: { paddingTop: 16, paddingBottom: 24 },
  fsToolbar: { paddingHorizontal: 16 },
  fsMapArea: { flex: 1, position: 'relative' },
  fsMapActions: { position: 'absolute', top: 16, left: 16, flexDirection: 'row', alignItems: 'center', gap: 8 },
});
