import { Frozen } from '../../components/Frozen';
import {
  Animated,
  Easing,
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Palette } from '../../constants/Colors';
import {
  DESKTOP_BREAKPOINT,
  NEIGHBORHOOD_BOUNDARIES_CACHE_TTL_MS,
  NEIGHBORHOOD_LOADING_DOTS_MS,
  NEIGHBORHOOD_LOADING_PROGRESS_MAX,
  NEIGHBORHOOD_LOADING_PROGRESS_TAU_MS,
  NEIGHBORHOOD_BOUNDARIES_MAX_POLLS,
  NEIGHBORHOOD_BOUNDARIES_POLL_MS,
  NEIGHBORHOOD_MAP_CITY_ZOOM,
  NEIGHBORHOOD_MAP_FOCUS_ZOOM_OUT,
  NEIGHBORHOOD_MAP_MAX_CITIES,
  NEIGHBORHOOD_MAP_STATE_ZOOM,
  NEIGHBORHOOD_MAP_VIEW_DEBOUNCE_MS,
  NEIGHBORHOOD_MAP_ZOOM,
  NEIGHBORHOOD_MUNICIPALITIES_DETAIL_ZOOM,
  NEIGHBORHOOD_MUNICIPALITIES_FETCH_MARGIN,
  NEIGHBORHOOD_SEARCH_MIN_CHARS,
  MAP_RECENT_SEARCHES_MAX,
} from '../../constants/config';
import {
  api,
  BoundariesStatus,
  MunicipalityArea,
  NeighborhoodBoundaries,
  PlaceSearchResult,
  StateArea,
  NeighborhoodBoundary,
  NeighborhoodDetail,
  NeighborhoodsOverview,
  NeighborhoodSummary,
} from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useT } from '../../lib/i18n';
import { getDeviceCoordsIfGranted } from '../../lib/location';
import { bboxOfPolygons, putMapPlaceFocus } from '../../lib/mapPlaceFocus';
import { goBack } from '../../lib/navigation';
import { clearRecentList, getRecentList, pushRecent, RECENT_PLACE_SEARCHES_KEY } from '../../lib/storage';
import { foldText } from '../../lib/text';
import { activeLocale } from '../../lib/time';
import { useTheme, useThemedStyles } from '../../lib/theme';
import FeedLayout from '../../components/FeedLayout';
import LeafletMap from '../../components/LeafletMap';
import { GlassSegmented } from '../../components/GlassSegmented';
import { ListRowSkeleton, Skeleton, SkeletonGroup } from '../../components/Skeleton';
import type { MapArea, MapBounds, MapFlyTo, MapHighlight, MapSelectArea } from '../../components/leafletHtml';
import NeighborhoodAgenda from '../../components/NeighborhoodAgenda';
import PlaceSearch, { PLACE_KIND_ICONS, usePlaceSearch, usePlaceSubtitle } from '../../components/PlaceSearch';
import MapFullscreen, { SheetDetent, SheetEmpty, SheetRow, SheetSectionTitle } from '../../components/MapFullscreen';
import { measureRect, Rect } from '../../components/MapExpandTransition';
import Reanimated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';

// O mapa cobre todas as cidades do recorte:
// - Abaixo de NEIGHBORHOOD_MAP_STATE_ZOOM (país/região): os estados, com a
//   métrica somada da UF. Tocar num estado enquadra ele e abre os municípios
//   dele (mesmo esquema de foco das cidades, ver stateFocusRef).
// - Zoom distante: contornos dos municípios (malha do IBGE, servida do banco
//   do Daqui, sem provedor externo), coloridos pela métrica somada da cidade.
//   Tocar num município enquadra ele e abre os bairros dele.
// - A partir de NEIGHBORHOOD_MAP_CITY_ZOOM: as cidades mais perto do centro
//   (até NEIGHBORHOOD_MAP_MAX_CITIES) viram bairros; as demais seguem como
//   contorno de município.
// Os limites de bairro de uma cidade nova vêm do Overpass pelo servidor, numa
// fila única (uma cidade por vez) — enquanto isso a cidade aparece como
// município com "carregando bairros…" e o app pergunta de novo.

type Metric = 'posts' | 'events' | 'people';
type CityId = string;

const METRIC_ICONS: Record<Metric, keyof typeof Ionicons.glyphMap> = {
  posts: 'document-text-outline',
  events: 'calendar-outline',
  people: 'walk-outline',
};

type MetricSource = Pick<NeighborhoodSummary, 'postsTotal' | 'eventsActive' | 'presentNow'>;

function metricValue(s: MetricSource | undefined, metric: Metric): number {
  if (!s) return 0;
  if (metric === 'posts') return s.postsTotal;
  if (metric === 'events') return s.eventsActive;
  return s.presentNow;
}

// Cidade = código IBGE; sem ele (malha não importada no servidor), cidade+UF.
interface CityRef {
  id: CityId;
  code: number | null;
  city: string;
  state: string;
}

interface CityEntry extends CityRef {
  status: BoundariesStatus;
  list: NeighborhoodBoundary[];
  center: [number, number] | null;
}

type Selection =
  | { kind: 'neighborhood'; cityId: CityId; key: string; name: string; city: string; state: string }
  | { kind: 'city'; municipality: MunicipalityArea }
  | { kind: 'state'; state: StateArea };

type Bbox = [number, number, number, number];

// Cidade em foco (tocada no mapa ou escolhida na busca).
type FocusCity = Pick<MunicipalityArea, 'code' | 'name' | 'state' | 'bbox'>;

const cityIdOf = (code: number | null, city: string, state: string): CityId =>
  code != null ? String(code) : `${state}|${foldText(city)}`;
const neighborhoodAreaId = (cityId: CityId, key: string) => `n|${cityId}|${key}`;
const cityAreaId = (code: number) => `m|${code}`;
const stateAreaId = (uf: string) => `s|${uf}`;
const placeKey = (p: PlaceSearchResult) => `${p.kind}|${p.code ?? p.state}|${p.key}`;
const selectionAreaId = (s: Selection | null) =>
  !s ? null
    : s.kind === 'neighborhood' ? neighborhoodAreaId(s.cityId, s.key)
      : s.kind === 'state' ? stateAreaId(s.state.uf)
        : cityAreaId(s.municipality.code);
const isActive = (s: MetricSource & { residents: number }) => s.postsTotal > 0 || s.residents > 0 || s.presentNow > 0;

function intersects(b: Bbox, v: MapBounds): boolean {
  return b[0] <= v.east && b[2] >= v.west && b[1] <= v.north && b[3] >= v.south;
}

// Mesma ordem do servidor (daos/municipality.py::in_bbox): distância do
// centro do recorte até a caixa do município, depois até o rótulo dele.
function byProximity(list: MunicipalityArea[], v: MapBounds): MunicipalityArea[] {
  const cx = (v.west + v.east) / 2;
  const cy = (v.south + v.north) / 2;
  const score = (m: MunicipalityArea) => {
    const dx = Math.max(m.bbox[0] - cx, 0, cx - m.bbox[2]);
    const dy = Math.max(m.bbox[1] - cy, 0, cy - m.bbox[3]);
    return [dx * dx + dy * dy, (m.center[0] - cx) ** 2 + (m.center[1] - cy) ** 2];
  };
  return list
    .filter((m) => intersects(m.bbox, v))
    .map((m) => ({ m, s: score(m) }))
    .sort((a, b) => a.s[0] - b.s[0] || a.s[1] - b.s[1])
    .map((x) => x.m);
}

// Limites por cidade, na memória do app: são a parte cara (o servidor busca
// uma vez no Overpass e cacheia por meses); reabrir a tela não pergunta de novo.
const boundariesCache = new Map<CityId, { at: number; entry: CityEntry }>();

// As 27 UFs (contorno + estatísticas) — uma busca só; recarrega a cada foco.
let statesCache: StateArea[] | null = null;

function cachedCity(id: CityId): CityEntry | null {
  const cached = boundariesCache.get(id);
  return cached && Date.now() - cached.at < NEIGHBORHOOD_BOUNDARIES_CACHE_TTL_MS ? cached.entry : null;
}

// Municípios do último recorte buscado (com folga em volta): pans dentro dele
// não perguntam de novo. Estatísticas recarregam a cada foco da tela.
// `uf`: busca restrita ao estado aberto no zoom de país (null = todos).
let municipalitiesCache: { bbox: MapBounds; low: boolean; uf: string | null; truncated: boolean; list: MunicipalityArea[] } | null = null;

function cacheCovers(view: MapBounds, low: boolean, uf: string | null): MunicipalityArea[] | null {
  const c = municipalitiesCache;
  if (!c || c.truncated || (c.low && !low) || c.uf !== uf) return null;
  const inside = view.west >= c.bbox.west && view.east <= c.bbox.east && view.south >= c.bbox.south && view.north <= c.bbox.north;
  return inside ? c.list : null;
}

export default function NeighborhoodsScreen() {
  const { user } = useAuth();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { t } = useT();
  const { width } = useWindowDimensions();
  const isWide = width >= DESKTOP_BREAKPOINT;

  const userCity = user?.city;
  const userState = user?.state;
  const ownRef = useMemo<CityRef | null>(
    () => (userCity && userState ? { id: cityIdOf(null, userCity, userState), code: null, city: userCity, state: userState } : null),
    [userCity, userState],
  );

  // Cidades com limites conhecidos (prontos, pendentes ou indisponíveis).
  const [cities, setCities] = useState<Record<CityId, CityEntry>>({});
  // Estatísticas por bairro de cada cidade aberta.
  const [overviews, setOverviews] = useState<Record<CityId, NeighborhoodsOverview>>({});
  const [ownCityId, setOwnCityId] = useState<CityId | null>(null);
  const [ownStatus, setOwnStatus] = useState<BoundariesStatus>('pending');
  const [initialCamera, setInitialCamera] = useState<{ latitude: number; longitude: number } | null>(null);
  // Municípios buscados (com folga) e os que estão de fato no recorte.
  const [municipalities, setMunicipalities] = useState<MunicipalityArea[]>([]);
  const [inView, setInView] = useState<MunicipalityArea[]>([]);
  // Estados (zoom de país) e o que está aberto em municípios pelo toque.
  const [states, setStates] = useState<StateArea[]>(() => statesCache ?? []);
  const [focusedUf, setFocusedUf] = useState<string | null>(null);
  const [zoom, setZoom] = useState(NEIGHBORHOOD_MAP_ZOOM);
  // Cidades abertas em bairros agora (mais perto do centro primeiro).
  const [expanded, setExpanded] = useState<CityRef[]>([]);

  const [metric, setMetric] = useState<Metric>('posts');
  const [selection, setSelection] = useState<Selection | null>(null);
  const [detail, setDetail] = useState<NeighborhoodDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [selectArea, setSelectArea] = useState<MapSelectArea | null>(null);
  const [flyTo, setFlyTo] = useState<MapFlyTo | null>(null);
  // Estado escolhido na busca: só ganha destaque (não vira seleção/card).
  const [stateOutline, setStateOutline] = useState<{ uf: string; polygons: number[][][][] } | null>(null);
  const stateRequest = useRef(0);
  const [query, setQuery] = useState('');
  // Tela cheia no celular (toque duplo no mapa — components/MapFullscreen).
  // Camada por cima da página (o mapa da página segue montado embaixo), com a
  // transição de MapExpandTransition a partir do retângulo dele (`origin`).
  const [fs, setFs] = useState<{ origin: Rect | null; closing: boolean } | null>(null);
  const fullscreen = fs !== null;
  const [fsReady, setFsReady] = useState(false);
  const fsProgress = useSharedValue(0);
  const inlineMapRef = useRef<View>(null);
  // Ao fechar, o mapa da página pula (sem animar) pra onde o da tela cheia
  // ficou, embaixo da camada — o caminho de volta termina exatamente nele.
  const [inlineSync, setInlineSync] = useState<MapFlyTo | null>(null);
  const [sheetDetent, setSheetDetent] = useState<SheetDetent>('collapsed');
  const [sheetSearch, setSheetSearch] = useState(false);
  const [recentPlaces, setRecentPlaces] = useState<PlaceSearchResult[]>([]);
  // Câmera com que o mapa da tela cheia abre: a do mapa da página no momento.
  const [camera, setCamera] = useState<{ latitude: number; longitude: number; zoom: number } | null>(null);

  const scrollRef = useRef<ScrollView>(null);
  const detailRequest = useRef(0);
  const selectionRef = useRef<Selection | null>(null);
  const selectNonce = useRef(0);
  const mounted = useRef(true);
  // Estado das buscas de limites — só lido/escrito em callbacks.
  const statusRef = useRef(new Map<CityId, BoundariesStatus>());
  const pollingRef = useRef(new Set<CityId>());
  const pollsRef = useRef(new Map<CityId, number>());
  const wantedRef = useRef<CityRef[]>([]);
  const pollTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const overviewLoaded = useRef(new Set<CityId>());
  // Município aberto pelo toque: segue em bairros até o usuário afastar
  // além de `minZoom` (definido quando o enquadramento termina) ou sair dele.
  const focusRef = useRef<{ municipality: FocusCity; minZoom: number | null } | null>(null);
  // Mesmo esquema pro estado tocado no zoom de país: abre em municípios.
  const stateFocusRef = useRef<{ uf: string; bbox: Bbox; minZoom: number | null } | null>(null);
  const statesRequest = useRef(0);
  // Cidade escolhida na busca: vira a seleção (card do município) assim que
  // os municípios do recorte novo chegam — a busca não traz as estatísticas.
  const pendingCityPick = useRef<number | null>(null);
  // Onde o usuário está ([lng, lat]) — referência da busca ("mais perto de
  // mim primeiro"): GPS se a permissão já foi dada (sem pedir aqui), senão a
  // coordenada do cadastro; sem nenhuma, o centro do mapa.
  const userCoords = useRef<[number, number] | null>(null);
  const flyNonce = useRef(0);
  const viewTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastView = useRef<MapBounds | null>(null);
  const municipalitiesRequest = useRef(0);
  // Cidade do usuário já resolvida (com código, se o servidor tiver a malha).
  const ownCity = useRef<CityRef | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(pollTimer.current);
      clearTimeout(viewTimer.current);
    };
  }, []);

  const metricColor: Record<Metric, string> = {
    posts: Colors.category.geral,
    events: Colors.category.evento,
    people: Colors.primaryDark,
  };
  const accent = metricColor[metric];

  const openDetail = useCallback((sel: Extract<Selection, { kind: 'neighborhood' }>) => {
    stateRequest.current++;
    setStateOutline(null);
    selectionRef.current = sel;
    setSelection(sel);
    setDetailLoading(true);
    const req = ++detailRequest.current;
    api.getNeighborhoodDetail(sel.name, { city: sel.city, state: sel.state })
      .then((d) => { if (req === detailRequest.current) setDetail(d); })
      .catch(() => { if (req === detailRequest.current) setDetail(null); })
      .finally(() => { if (req === detailRequest.current) setDetailLoading(false); });
  }, []);

  // Estatísticas por bairro de uma cidade (só GROUP BY no servidor).
  const loadOverview = useCallback((ref: CityRef, force = false, onLoaded?: (o: NeighborhoodsOverview) => void) => {
    if (!force && overviewLoaded.current.has(ref.id)) return;
    overviewLoaded.current.add(ref.id);
    api.getNeighborhoodsOverview({ city: ref.city, state: ref.state })
      .then((o) => {
        if (!mounted.current) return;
        setOverviews((prev) => ({ ...prev, [ref.id]: o }));
        onLoaded?.(o);
      })
      .catch(() => overviewLoaded.current.delete(ref.id));
  }, []);

  // ── Limites por cidade: cache local → servidor; as "pending" são
  // perguntadas de novo enquanto seguem no recorte. Pedir e reagendar se
  // chamam um ao outro: o timer chega em `requestCities` por ref.
  const requestCitiesRef = useRef<(refs: CityRef[]) => void>(() => {});
  const schedulePoll = useCallback(() => {
    if (pollTimer.current) return;
    const pending = () => wantedRef.current.filter((r) => statusRef.current.get(r.id) === 'pending');
    if (!pending().length) return;
    pollTimer.current = setTimeout(() => {
      pollTimer.current = undefined;
      if (!mounted.current) return;
      // Só as que seguem no recorte; as outras continuam na fila do servidor
      // e voltam a ser perguntadas se o usuário voltar a elas.
      const wanted = new Set(wantedRef.current.map((r) => r.id));
      pollingRef.current.forEach((id) => { if (!wanted.has(id)) pollingRef.current.delete(id); });
      const refs = pending();
      if (refs.length) requestCitiesRef.current(refs);
    }, NEIGHBORHOOD_BOUNDARIES_POLL_MS);
  }, []);

  const requestCities = useCallback((refs: CityRef[]) => {
    const withCode = refs.filter((r) => r.code != null);
    const calls: Promise<NeighborhoodBoundaries[]>[] = [];
    if (withCode.length) calls.push(api.getNeighborhoodBoundaries({ codes: withCode.map((r) => r.code as number) }));
    refs.filter((r) => r.code == null).forEach((r) => calls.push(api.getNeighborhoodBoundaries({ city: r.city, state: r.state })));
    refs.forEach((r) => pollingRef.current.add(r.id));
    Promise.all(calls.map((c) => c.catch(() => [] as NeighborhoodBoundaries[])))
      .then((results) => {
        if (!mounted.current) return;
        const answered = new Set<CityId>();
        const entries: CityEntry[] = [];
        results.flat().forEach((b) => {
          // Pedido por cidade (sem código) responde com o código, se o
          // servidor tiver a malha: as duas chaves passam a valer.
          const asked = refs.find((r) => r.code === b.code || (r.code == null && r.city === b.city && r.state === b.state));
          const id = asked?.id ?? cityIdOf(b.code, b.city, b.state);
          answered.add(id);
          let status = b.status;
          if (status === 'pending') {
            const polls = (pollsRef.current.get(id) ?? 0) + 1;
            pollsRef.current.set(id, polls);
            // Desistiu de esperar o OSM: fica com os distritos, se vieram.
            if (polls >= NEIGHBORHOOD_BOUNDARIES_MAX_POLLS) status = b.neighborhoods.length ? 'ready' : 'unavailable';
          }
          const entry: CityEntry = {
            id, code: b.code, city: b.city, state: b.state, status, list: b.neighborhoods, center: b.center,
          };
          entries.push(entry);
          statusRef.current.set(id, status);
          if (status === 'ready') {
            boundariesCache.set(id, { at: Date.now(), entry });
            // Ficou pronta depois de esperar na fila: o overview pedido antes
            // dos polígonos não sabia quais bairros existem.
            if ((pollsRef.current.get(id) ?? 0) > 0) loadOverview(entry, true);
          }
          if (status !== 'pending') pollingRef.current.delete(id);
        });
        // Sem resposta (erro de rede): tenta de novo no próximo ciclo.
        refs.forEach((r) => { if (!answered.has(r.id)) statusRef.current.set(r.id, 'pending'); });
        if (entries.length) {
          setCities((prev) => {
            const next = { ...prev };
            entries.forEach((e) => { next[e.id] = e; });
            return next;
          });
        }
        schedulePoll();
      });
  }, [loadOverview, schedulePoll]);
  useEffect(() => { requestCitiesRef.current = requestCities; }, [requestCities]);

  // Garante limites + estatísticas das cidades abertas.
  const ensureCities = useCallback((refs: CityRef[]) => {
    const cachedEntries: CityEntry[] = [];
    const missing: CityRef[] = [];
    refs.forEach((r) => {
      const status = statusRef.current.get(r.id);
      if (status === 'ready' || status === 'unavailable') return;
      if (status === 'pending' && pollingRef.current.has(r.id)) return; // já no ciclo
      const cached = cachedCity(r.id);
      if (cached) {
        statusRef.current.set(r.id, 'ready');
        cachedEntries.push(cached);
      } else {
        statusRef.current.set(r.id, 'pending');
        missing.push(r);
      }
    });
    if (cachedEntries.length) {
      setCities((prev) => {
        const next = { ...prev };
        cachedEntries.forEach((e) => { next[e.id] = e; });
        return next;
      });
    }
    if (missing.length) requestCities(missing);
    refs.forEach((r) => loadOverview(r));
  }, [requestCities, loadOverview]);

  // Estados: uma busca só (`force` ao voltar pra tela, estatísticas frescas).
  const loadStates = useCallback((force: boolean) => {
    if (statesCache && !force) return;
    const req = ++statesRequest.current;
    api.getStates()
      .then((list) => {
        statesCache = list;
        if (mounted.current && req === statesRequest.current) setStates(list);
      })
      .catch(() => {});
  }, []);

  // ── Recorte do mapa: municípios em volta + quais cidades abrem em bairros.
  const applyView = useCallback((view: MapBounds, list: MunicipalityArea[]) => {
    const z = view.zoom ?? NEIGHBORHOOD_MAP_ZOOM;
    const near = byProximity(list, view);
    const focus = focusRef.current;
    // Recorte que é o fim do enquadramento de um toque: só a cidade tocada
    // entra na fila do servidor; as vizinhas, só se o usuário seguir no
    // zoom de bairros (próximo recorte).
    let justFocused = false;
    if (focus) {
      if (focus.minZoom == null) {
        focus.minZoom = z - NEIGHBORHOOD_MAP_FOCUS_ZOOM_OUT;
        justFocused = true;
      } else if (z < focus.minZoom || !intersects(focus.municipality.bbox, view)) focusRef.current = null;
    }
    const refs: CityRef[] = [];
    const add = (m: { code: number; name: string; state: string }) => {
      const id = String(m.code);
      if (!refs.some((r) => r.id === id)) refs.push({ id, code: m.code, city: m.name, state: m.state });
    };
    if (focusRef.current) add(focusRef.current.municipality);
    if (z >= NEIGHBORHOOD_MAP_CITY_ZOOM) {
      if (!justFocused) near.slice(0, NEIGHBORHOOD_MAP_MAX_CITIES).forEach(add);
      // Cidade com limites já em mãos abre sempre — não custa consulta nenhuma.
      near.forEach((m) => {
        const id = String(m.code);
        if (statusRef.current.get(id) === 'ready' || cachedCity(id)) add(m);
      });
      // Servidor sem a malha do IBGE: só a cidade do usuário, como antes.
      if (!list.length && ownRef) refs.push(ownRef);
    }
    wantedRef.current = refs;
    setMunicipalities(list);
    setInView(near);
    if (pendingCityPick.current != null) {
      const picked = list.find((m) => m.code === pendingCityPick.current);
      if (picked) {
        pendingCityPick.current = null;
        const sel: Selection = { kind: 'city', municipality: picked };
        stateRequest.current++;
        setStateOutline(null);
        selectionRef.current = sel;
        setSelection(sel);
        setSelectArea({ id: cityAreaId(picked.code), fit: false, nonce: ++selectNonce.current });
      }
    }
    setExpanded(refs);
    ensureCities(refs);
  }, [ensureCities, ownRef]);

  const handleView = useCallback((view: MapBounds) => {
    lastView.current = view;
    const z = view.zoom ?? NEIGHBORHOOD_MAP_ZOOM;
    setZoom(z);
    // Zoom de país: estados; o tocado abre em municípios até o usuário
    // afastar além do enquadramento dele (ou sair dele).
    let uf: string | null = null;
    if (z < NEIGHBORHOOD_MAP_STATE_ZOOM) {
      loadStates(false);
      const sf = stateFocusRef.current;
      if (sf) {
        if (sf.minZoom == null) sf.minZoom = z - NEIGHBORHOOD_MAP_FOCUS_ZOOM_OUT;
        else if (z < sf.minZoom || !intersects(sf.bbox, view)) stateFocusRef.current = null;
      }
      uf = stateFocusRef.current?.uf ?? null;
      setFocusedUf(uf);
      if (!uf) {
        applyView(view, []);
        return;
      }
    } else {
      stateFocusRef.current = null;
      setFocusedUf(null);
    }
    const low = z < NEIGHBORHOOD_MUNICIPALITIES_DETAIL_ZOOM;
    const cached = cacheCovers(view, low, uf);
    if (cached) {
      applyView(view, cached);
      return;
    }
    const w = view.east - view.west;
    const h = view.north - view.south;
    const m = NEIGHBORHOOD_MUNICIPALITIES_FETCH_MARGIN;
    const area = {
      west: Math.max(-180, view.west - w * m),
      east: Math.min(180, view.east + w * m),
      south: Math.max(-90, view.south - h * m),
      north: Math.min(90, view.north + h * m),
    };
    const req = ++municipalitiesRequest.current;
    api.getMunicipalities(area, z, uf ?? undefined)
      .then((r) => {
        if (!mounted.current || req !== municipalitiesRequest.current) return;
        municipalitiesCache = { bbox: area, low, uf, truncated: r.truncated, list: r.municipalities };
        applyView(lastView.current ?? view, r.municipalities);
      })
      .catch(() => {
        if (mounted.current && req === municipalitiesRequest.current) applyView(view, []);
      });
  }, [applyView, loadStates]);

  const onBoundsChange = useCallback((view: MapBounds) => {
    clearTimeout(viewTimer.current);
    viewTimer.current = setTimeout(() => handleView(view), NEIGHBORHOOD_MAP_VIEW_DEBOUNCE_MS);
  }, [handleView]);

  // ── Primeira carga: a cidade do usuário (limites + estatísticas). O mapa
  // abre no bairro dele, ou no município enquanto os bairros não chegam.
  const initialized = useRef(false);
  const initialize = useCallback(() => {
    if (initialized.current || !ownRef) return;
    initialized.current = true;
    if (user?.latitude != null && user?.longitude != null) userCoords.current = [user.longitude, user.latitude];
    getDeviceCoordsIfGranted().then((c) => {
      if (c) userCoords.current = [c.longitude, c.latitude];
    });
    const own = user?.neighborhood ? foldText(user.neighborhood) : null;
    const placeCamera = (entry: CityEntry) => {
      const b = entry.list.find((x) => x.key === own);
      const center = b?.center ?? entry.center;
      if (center) setInitialCamera((c) => c ?? { latitude: center[1], longitude: center[0] });
    };
    api.getNeighborhoodBoundaries({ city: ownRef.city, state: ownRef.state })
      .then(([b]) => {
        if (!mounted.current || !b) return;
        const id = cityIdOf(b.code, b.city, b.state);
        setOwnCityId(id);
        const entry: CityEntry = { id, code: b.code, city: b.city, state: b.state, status: b.status, list: b.neighborhoods, center: b.center };
        setOwnStatus(b.status);
        statusRef.current.set(id, b.status);
        setCities((prev) => ({ ...prev, [id]: entry }));
        if (b.status === 'ready') boundariesCache.set(id, { at: Date.now(), entry });
        const ref: CityRef = { id, code: b.code, city: b.city, state: b.state };
        ownCity.current = ref;
        // Primeira seleção: o bairro do usuário (ou o mais ativo da cidade dele).
        loadOverview(ref, false, (o) => {
          if (selectionRef.current) return;
          const initial = o.neighborhoods.find((n) => n.key === own) ?? o.neighborhoods[0];
          if (!initial) return;
          openDetail({ kind: 'neighborhood', cityId: id, key: initial.key, name: initial.name, city: o.city, state: o.state });
          setSelectArea({ id: neighborhoodAreaId(id, initial.key), fit: false, nonce: ++selectNonce.current });
        });
        if (b.status === 'pending') {
          // Até o mapa mandar o primeiro recorte, a cidade do usuário é a "em tela".
          if (!wantedRef.current.length) wantedRef.current = [ref];
          schedulePoll();
        }
        placeCamera(entry);
        // Sem centro nenhum (servidor sem a malha e bairros ainda chegando):
        // abre quando os bairros chegarem, ou na coordenada do cadastro.
        if (!b.center && b.status !== 'ready' && user?.latitude != null && user?.longitude != null) {
          const { latitude, longitude } = user;
          setInitialCamera((c) => c ?? { latitude, longitude });
        }
      })
      .catch(() => { if (mounted.current) setOwnStatus('unavailable'); });
  }, [ownRef, user, loadOverview, schedulePoll, openDetail]);

  useEffect(initialize, [initialize]);

  // Quando a cidade do usuário (sem centro conhecido) fica pronta, abre o mapa nela.
  const ownEntry = ownCityId ? cities[ownCityId] : undefined;
  if (!initialCamera && ownEntry?.status === 'ready') {
    const own = user?.neighborhood ? foldText(user.neighborhood) : null;
    const center = (ownEntry.list.find((x) => x.key === own) ?? ownEntry.list[0])?.center;
    if (center) setInitialCamera({ latitude: center[1], longitude: center[0] });
  }
  if (ownEntry && ownEntry.status !== ownStatus) setOwnStatus(ownEntry.status);

  const ownOverview = ownCityId ? overviews[ownCityId] : undefined;

  // Estatísticas: sempre frescas ao focar a tela (só GROUP BY no servidor).
  const firstFocus = useRef(true);
  useFocusEffect(useCallback(() => {
    if (firstFocus.current) {
      firstFocus.current = false;
      return;
    }
    municipalitiesCache = null;
    if (statesCache) loadStates(true);
    overviewLoaded.current.clear();
    wantedRef.current.forEach((r) => loadOverview(r, true));
    if (ownCity.current) loadOverview(ownCity.current, true);
    if (lastView.current) handleView(lastView.current);
  }, [loadOverview, handleView, loadStates]));

  const statsByCity = useMemo(() => {
    const out = new Map<CityId, Map<string, NeighborhoodSummary>>();
    Object.entries(overviews).forEach(([id, o]) => {
      const m = new Map<string, NeighborhoodSummary>();
      o.neighborhoods.forEach((n) => m.set(n.key, n));
      out.set(id, m);
    });
    return out;
  }, [overviews]);

  const metricLabel = useCallback(
    (value: number) => t(`neighborhoods.metricCount.${metric}`, { count: value }),
    [metric, t],
  );

  // Servidor sem a malha do IBGE (nenhum município no recorte; no zoom de
  // país, nenhum estado): cai no comportamento antigo, só a cidade do usuário.
  const noMesh = !municipalities.length && (zoom >= NEIGHBORHOOD_MAP_STATE_ZOOM || !states.length);

  // Áreas do mapa: bairros das cidades abertas (já com limites) + contorno
  // dos demais municípios. Mapa de calor: opacidade pela métrica, em raiz
  // quadrada (um lugar muito ativo não apaga os outros), normalizada à parte
  // entre bairros e entre municípios.
  const { areas, areaTargets } = useMemo(() => {
    const targets = new Map<string, Selection>();
    const out: MapArea[] = [];
    // Abre a cidade com subdivisões em mãos — inclusive "pending" que já veio
    // com os distritos do IBGE (o servidor ainda procura bairros no OSM).
    const open = expanded.map((r) => cities[r.id]).filter((c): c is CityEntry => !!c && c.status !== 'unavailable' && c.list.length > 0);
    // Servidor sem malha: a cidade do usuário segue visível mesmo fora do zoom
    // de bairros (no zoom de país, só se nem os estados vieram).
    if (noMesh && ownEntry?.status === 'ready' && !open.includes(ownEntry)) open.push(ownEntry);
    const openIds = new Set(open.map((c) => c.id));
    const pendingIds = new Set(expanded.filter((r) => cities[r.id]?.status === 'pending' || !cities[r.id]).map((r) => r.id));

    // Limite do município por baixo das subdivisões (só a linha): se elas não
    // cobrem a cidade toda, ela não "some" do mapa.
    municipalities.forEach((m) => {
      if (!openIds.has(String(m.code))) return;
      out.push({
        id: `o|${m.code}`, kind: 'outline', name: m.name, polygons: m.polygons, center: m.center, bbox: m.bbox,
        color: accent, intensity: 0,
      });
    });

    const nbMax = Math.max(1, ...open.flatMap((c) => c.list.map((b) => metricValue(statsByCity.get(c.id)?.get(b.key), metric))));
    open.forEach((c) => {
      c.list.forEach((b) => {
        const value = metricValue(statsByCity.get(c.id)?.get(b.key), metric);
        const id = neighborhoodAreaId(c.id, b.key);
        targets.set(id, { kind: 'neighborhood', cityId: c.id, key: b.key, name: b.name, city: c.city, state: c.state });
        out.push({
          id,
          kind: b.kind === 'district' ? 'district' : undefined,
          name: b.name,
          polygons: b.polygons,
          center: b.center,
          bbox: b.bbox,
          color: accent,
          intensity: Math.sqrt(value / nbMax),
          label: value > 0 ? metricLabel(value) : undefined,
        });
      });
    });

    const muns = municipalities.filter((m) => !openIds.has(String(m.code)));
    // (os contornos 'outline' acima vêm antes no array: ficam por baixo)
    const mMax = Math.max(1, ...muns.map((m) => metricValue(m.stats, metric)));
    muns.forEach((m) => {
      const value = metricValue(m.stats, metric);
      const id = cityAreaId(m.code);
      targets.set(id, { kind: 'city', municipality: m });
      out.push({
        id,
        kind: 'city',
        name: m.name,
        polygons: m.polygons,
        center: m.center,
        bbox: m.bbox,
        color: accent,
        intensity: Math.sqrt(value / mMax),
        label: pendingIds.has(String(m.code)) ? t('neighborhoods.cityLoadingLabel') : value > 0 ? metricLabel(value) : undefined,
      });
    });

    // Zoom de país: os estados — menos o aberto pelo toque, que aparece
    // pelos municípios dele (acima).
    if (zoom < NEIGHBORHOOD_MAP_STATE_ZOOM) {
      const sts = states.filter((st) => st.uf !== focusedUf);
      const sMax = Math.max(1, ...sts.map((st) => metricValue(st.stats, metric)));
      sts.forEach((st) => {
        const value = metricValue(st.stats, metric);
        const id = stateAreaId(st.uf);
        targets.set(id, { kind: 'state', state: st });
        out.push({
          id,
          kind: 'state',
          name: st.name,
          polygons: st.polygons,
          center: st.center,
          bbox: st.bbox,
          color: accent,
          intensity: Math.sqrt(value / sMax),
          label: value > 0 ? metricLabel(value) : undefined,
        });
      });
    }
    return { areas: out, areaTargets: targets };
  }, [expanded, cities, municipalities, ownEntry, statsByCity, metric, accent, metricLabel, t, zoom, states, focusedUf, noMesh]);

  // Contorno evidente do lugar escolhido (no mapa, na lista ou na busca) até
  // o usuário escolher outra coisa: estado pelo contorno da UF, cidade pelo
  // do município, bairro/distrito pelo polígono dele — que pode ainda não ter
  // chegado (busca antes da cidade carregar): aparece quando chegar.
  const highlight = useMemo<MapHighlight | null>(() => {
    if (stateOutline) return { polygons: stateOutline.polygons, color: accent };
    if (selection?.kind === 'city') return { polygons: selection.municipality.polygons, color: accent };
    if (selection?.kind === 'state') return { polygons: selection.state.polygons, color: accent };
    if (selection?.kind === 'neighborhood') {
      const b = cities[selection.cityId]?.list.find((x) => x.key === selection.key);
      return b ? { polygons: b.polygons, color: accent } : null;
    }
    return null;
  }, [stateOutline, selection, cities, accent]);

  // "Ver eventos em X": abre a aba do mapa no modo Eventos com o lugar
  // destacado (o contorno vai por lib/mapPlaceFocus.ts — não cabe na URL).
  // Usa o mesmo contorno do destaque daqui; sem ele (polígono ainda não
  // chegou), o botão não aparece.
  const seeEventsIn = (name: string) => {
    if (!highlight) return;
    const id = putMapPlaceFocus({ name, polygons: highlight.polygons, bbox: bboxOfPolygons(highlight.polygons) });
    router.push(`/(tabs)/map?place=${id}&mode=events` as any);
  };
  const seeEventsButton = (name: string) => highlight && (
    <TouchableOpacity
      style={[styles.seeEvents, !isWide && styles.seeEventsBelow]}
      activeOpacity={0.8}
      onPress={() => seeEventsIn(name)}
    >
      <Ionicons name="calendar-outline" size={16} color={Colors.category.evento} />
      <Text style={styles.seeEventsText} numberOfLines={1}>{t('neighborhoods.seeEvents', { place: name })}</Text>
      <Ionicons name="chevron-forward" size={15} color={Colors.category.evento} />
    </TouchableOpacity>
  );

  const selectNeighborhood = useCallback((sel: Extract<Selection, { kind: 'neighborhood' }>, fit: boolean) => {
    openDetail(sel);
    setSelectArea({ id: neighborhoodAreaId(sel.cityId, sel.key), fit, nonce: ++selectNonce.current });
    if (fit) scrollRef.current?.scrollTo({ y: 0, animated: true });
  }, [openDetail]);

  // Tocar num município: enquadra ele e abre os bairros dele (mesmo que o
  // enquadramento fique abaixo do zoom de bairros — ver focusRef).
  const focusMunicipality = useCallback((m: MunicipalityArea, fromList: boolean) => {
    clearTimeout(viewTimer.current); // o próximo recorte é o fim do enquadramento
    focusRef.current = { municipality: m, minZoom: null };
    stateRequest.current++;
    setStateOutline(null);
    const sel: Selection = { kind: 'city', municipality: m };
    selectionRef.current = sel;
    detailRequest.current++;
    setDetail(null);
    setDetailLoading(false);
    setSelection(sel);
    setSelectArea({ id: cityAreaId(m.code), fit: true, nonce: ++selectNonce.current });
    if (fromList) scrollRef.current?.scrollTo({ y: 0, animated: true });
  }, []);

  // Tocar num estado (zoom de país): enquadra ele e abre os municípios dele
  // — mesmo esquema do município acima (ver stateFocusRef).
  const focusState = useCallback((st: StateArea, fromList: boolean) => {
    clearTimeout(viewTimer.current); // o próximo recorte é o fim do enquadramento
    focusRef.current = null;
    stateFocusRef.current = { uf: st.uf, bbox: st.bbox, minZoom: null };
    stateRequest.current++;
    setStateOutline(null);
    const sel: Selection = { kind: 'state', state: st };
    selectionRef.current = sel;
    detailRequest.current++;
    setDetail(null);
    setDetailLoading(false);
    setSelection(sel);
    setSelectArea({ id: stateAreaId(st.uf), fit: true, nonce: ++selectNonce.current });
    if (fromList) scrollRef.current?.scrollTo({ y: 0, animated: true });
  }, []);

  // Resultado da busca: enquadra o lugar; cidade e subdivisão também abrem a
  // cidade em bairros/distritos (foco, como no toque) e já selecionam.
  const onPickPlace = useCallback((place: PlaceSearchResult) => {
    clearTimeout(viewTimer.current); // o próximo recorte é o fim do enquadramento
    pendingCityPick.current = null;
    // Estado já em mãos: vira a seleção (card) e abre em municípios, como o toque.
    const pickedState = place.kind === 'state' ? states.find((st) => st.uf === place.state) : undefined;
    if (pickedState) {
      focusState(pickedState, false);
      return;
    }
    const [w, so, e, n] = place.bbox;
    setFlyTo({ latitude: (so + n) / 2, longitude: (w + e) / 2, bbox: place.bbox, nonce: ++flyNonce.current });
    if (place.kind === 'state' || place.code == null) {
      focusRef.current = null;
      // Estado: sai a seleção anterior (o card some) e entra o contorno dele.
      selectionRef.current = null;
      detailRequest.current++;
      setSelection(null);
      setDetail(null);
      setSelectArea({ id: null, nonce: ++selectNonce.current });
      const req = ++stateRequest.current;
      api.getStateOutline(place.state)
        .then((s) => { if (req === stateRequest.current) setStateOutline({ uf: s.uf, polygons: s.polygons }); })
        .catch(() => {});
      return;
    }
    stateRequest.current++;
    setStateOutline(null);
    const city = place.city ?? place.name;
    focusRef.current = {
      municipality: { code: place.code, name: city, state: place.state, bbox: place.cityBbox ?? place.bbox },
      minZoom: null,
    };
    if (place.kind === 'city') {
      pendingCityPick.current = place.code;
      return;
    }
    const cityId = String(place.code);
    openDetail({ kind: 'neighborhood', cityId, key: place.key, name: place.name, city, state: place.state });
    // Destaca já: se a área ainda não está no mapa, o destaque vale quando
    // os limites da cidade chegarem (o mapa reaplica a seleção em daquiSetAreas).
    setSelectArea({ id: neighborhoodAreaId(cityId, place.key), fit: false, nonce: ++selectNonce.current });
  }, [openDetail, states, focusState]);

  const searchNear = useCallback((): [number, number] | undefined => {
    if (userCoords.current) return userCoords.current;
    const v = lastView.current;
    return v ? [(v.west + v.east) / 2, (v.south + v.north) / 2] : undefined;
  }, []);

  const onSelectArea = useCallback((id: string) => {
    const target = areaTargets.get(id);
    if (!target) return;
    if (target.kind === 'city') focusMunicipality(target.municipality, false);
    else if (target.kind === 'state') focusState(target.state, false);
    else selectNeighborhood(target, false);
  }, [areaTargets, focusMunicipality, focusState, selectNeighborhood]);

  // Lista: bairros das cidades abertas; sem nenhuma aberta (zoom distante),
  // os municípios do recorte.
  const rankingCities = useMemo(() => {
    const open = expanded.filter((r) => overviews[r.id]).map((r) => r.id);
    if (open.length) return open;
    // Servidor sem a malha: a cidade do usuário, como antes.
    return noMesh && ownCityId && overviews[ownCityId] ? [ownCityId] : [];
  }, [expanded, overviews, noMesh, ownCityId]);
  const neighborhoodMode = rankingCities.length > 0;
  const q = foldText(query);
  const neighborhoodRanking = useMemo(() => {
    return rankingCities
      .flatMap((cityId) => {
        const o = overviews[cityId];
        return o.neighborhoods.map((n) => ({ n, cityId, city: o.city, state: o.state }));
      })
      // Bairro sem post nem gente ainda fica de fora da lista (só no mapa),
      // como se ainda não tivesse chegado ao Daqui.
      .filter(({ n }) => isActive(n))
      .filter(({ n }) => !q || foldText(n.name).includes(q))
      .sort((a, b) => metricValue(b.n, metric) - metricValue(a.n, metric) || a.n.name.localeCompare(b.n.name));
  }, [rankingCities, overviews, q, metric]);
  // Zoom de país sem estado aberto: a lista é de estados.
  const stateMode = zoom < NEIGHBORHOOD_MAP_STATE_ZOOM && !focusedUf;
  const stateRanking = useMemo(() => {
    if (!stateMode) return [];
    return states
      .filter((st) => isActive(st.stats))
      .filter((st) => !q || foldText(st.name).includes(q) || foldText(st.uf) === q)
      .slice()
      .sort((a, b) => metricValue(b.stats, metric) - metricValue(a.stats, metric) || a.name.localeCompare(b.name));
  }, [stateMode, states, q, metric]);
  const cityRanking = useMemo(() => {
    if (neighborhoodMode) return [];
    return inView
      .filter((m) => isActive(m.stats))
      .filter((m) => !q || foldText(m.name).includes(q))
      .slice()
      .sort((a, b) => metricValue(b.stats, metric) - metricValue(a.stats, metric) || a.name.localeCompare(b.name));
  }, [neighborhoodMode, inView, q, metric]);
  const rankingValues = neighborhoodMode
    ? neighborhoodRanking.map((r) => metricValue(r.n, metric))
    : stateMode
      ? stateRanking.map((st) => metricValue(st.stats, metric))
      : cityRanking.map((m) => metricValue(m.stats, metric));
  const rankingMax = Math.max(1, ...rankingValues);
  const showCityInRow = rankingCities.length > 1;

  const selectedNeighborhood = selection?.kind === 'neighborhood' ? selection : null;
  const selectedStats = selectedNeighborhood
    ? detail?.stats ?? statsByCity.get(selectedNeighborhood.cityId)?.get(selectedNeighborhood.key)
    : undefined;
  const selectedCity = selection?.kind === 'city' ? selection.municipality : null;
  const selectedState = selection?.kind === 'state' ? selection.state : null;
  const selectedCityEntry = selectedCity ? cities[String(selectedCity.code)] : undefined;
  const selectedCityStatus = selectedCity ? selectedCityEntry?.status ?? 'pending' : null;
  // Cidade sem bairros no OSM mostra os distritos do IBGE no lugar.
  const isDistrictCity = (id: CityId) => cities[id]?.list[0]?.kind === 'district';
  const selectedIsDistrict = !!selectedNeighborhood && cities[selectedNeighborhood.cityId]?.list
    .find((b) => b.key === selectedNeighborhood.key)?.kind === 'district';
  const rankingIsDistricts = rankingCities.length > 0 && rankingCities.every(isDistrictCity);
  const selectedAreaId = selectionAreaId(selection);

  // ── Tela cheia no celular ──────────────────────────────────────────
  const placeSearch = usePlaceSearch(searchNear);
  const placeSubtitle = usePlaceSubtitle();
  // Lugar escolhido (no mapa, na lista ou na busca) com a tela cheia aberta:
  // o painel sobe até a metade com os detalhes (estado derivado no render).
  const [sheetSeenArea, setSheetSeenArea] = useState<string | null>(null);
  if (fullscreen && selectedAreaId !== sheetSeenArea) {
    setSheetSeenArea(selectedAreaId);
    if (selectedAreaId) {
      setSheetSearch(false);
      setSheetDetent('half');
    }
  }
  const viewCamera = () => {
    const v = lastView.current;
    return v ? { latitude: (v.south + v.north) / 2, longitude: (v.west + v.east) / 2, zoom: v.zoom ?? NEIGHBORHOOD_MAP_ZOOM } : null;
  };
  const openFullscreen = () => {
    if (fs) return;
    setCamera(viewCamera());
    setFlyTo(null); // o mapa novo não deve repetir um voo antigo
    setInlineSync(null);
    setFsReady(false);
    measureRect(inlineMapRef).then((origin) => setFs({ origin, closing: false }));
    setSheetSearch(false);
    // Abre limpo, só com a busca — mesmo com um lugar já escolhido (o bairro
    // do usuário vem selecionado): os detalhes aparecem ao puxar o painel.
    setSheetSeenArea(selectedAreaId);
    setSheetDetent('collapsed');
    getRecentList<PlaceSearchResult>(RECENT_PLACE_SEARCHES_KEY).then(setRecentPlaces);
  };
  const closeFullscreen = () => {
    if (!fs || fs.closing) return;
    const cam = viewCamera();
    if (cam) setInlineSync({ latitude: cam.latitude, longitude: cam.longitude, zoom: cam.zoom, instant: true, nonce: ++flyNonce.current });
    measureRect(inlineMapRef).then((origin) => setFs((f) => (f ? { origin: origin ?? f.origin, closing: true } : f)));
  };
  const onFsClosed = () => {
    setFs(null);
    setFlyTo(null);
  };
  const pageStyle = useAnimatedStyle(() => ({ transform: [{ scale: 1 - 0.05 * fsProgress.get() }] }));
  const clearSelection = () => {
    selectionRef.current = null;
    detailRequest.current++;
    stateRequest.current++;
    setSelection(null);
    setDetail(null);
    setStateOutline(null);
    setSelectArea({ id: null, nonce: ++selectNonce.current });
  };
  const pickFromSheet = (place: PlaceSearchResult) => {
    placeSearch.settle(place);
    pushRecent(RECENT_PLACE_SEARCHES_KEY, place, MAP_RECENT_SEARCHES_MAX, (a, b) => placeKey(a) === placeKey(b)).then(setRecentPlaces);
    setSheetSearch(false);
    onPickPlace(place);
    setSheetDetent('half');
  };

  // Aviso "Desenhando…" só pra cidade que ainda não tem NADA no mapa: a que
  // já veio com os distritos do IBGE (o servidor segue procurando bairros no
  // OSM, às vezes por minutos — fila única) aparece desenhada, e o aviso
  // parado em cima dela parecia travado.
  const pendingCity = expanded.find((r) => !cities[r.id] || (cities[r.id].status === 'pending' && !cities[r.id].list.length));
  const headerPlace = selectedNeighborhood
    ? { city: selectedNeighborhood.city, state: selectedNeighborhood.state }
    : selectedCity
      ? { city: selectedCity.name, state: selectedCity.state }
      : selectedState
        ? { city: selectedState.name, state: '' }
        : inView[0]
        ? { city: inView[0].name, state: inView[0].state }
        : user?.city ? { city: user.city, state: user.state ?? '' } : null;

  const metricItems: { key: Metric; label: string }[] = [
    { key: 'posts', label: t('neighborhoods.metric.posts') },
    { key: 'events', label: t('neighborhoods.metric.events') },
    { key: 'people', label: t('neighborhoods.metric.people') },
  ];

  const mapHeight = isWide ? 440 : 340;

  // Cards do lugar escolhido e a lista — na página e, no celular em tela
  // cheia, dentro do painel de baixo (MapFullscreen).
  // Na tela cheia do celular os cards ficam integrados ao painel (sem caixa).
  // `bare`: integrados ao painel da tela cheia (sem caixa própria).
  const renderSelectionCards = (bare: boolean) => {
    const cardStyle = bare ? styles.cardBare : styles.card;
    return (
    <>
      {selectedState && (
        <View style={cardStyle}>
          <View style={styles.cardHeader}>
            <View style={[styles.cardIcon, { backgroundColor: accent + '1F' }]}>
              <Ionicons name="map" size={18} color={accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{selectedState.name}</Text>
              <Text style={styles.cardSubtitleMuted}>{t('neighborhoods.stateKind')} - {selectedState.uf}</Text>
            </View>
            {isWide && seeEventsButton(selectedState.name)}
          </View>
          {/* Mobile: embaixo do nome — lado a lado, o título quebrava em duas linhas. */}
          {!isWide && seeEventsButton(selectedState.name)}
          <View style={styles.figures}>
            <Figure
              value={selectedState.stats.presentNow}
              label={t('neighborhoods.statsState.presentNow', { count: selectedState.stats.presentNow })}
              live
            />
            <View style={styles.figureRule} />
            <Figure
              value={selectedState.stats.postsTotal}
              label={t('neighborhoods.stats.postsTotal', { count: selectedState.stats.postsTotal })}
            />
            <View style={styles.figureRule} />
            <Figure
              value={selectedState.stats.residents}
              label={t('neighborhoods.stats.residents', { count: selectedState.stats.residents })}
            />
          </View>
          <Text style={[styles.muted, styles.cardHint]}>{t('neighborhoods.stateHint')}</Text>
        </View>
      )}

      {selectedCity && (
        <View style={cardStyle}>
          <View style={styles.cardHeader}>
            <View style={[styles.cardIcon, { backgroundColor: accent + '1F' }]}>
              <Ionicons name="business" size={18} color={accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{selectedCity.name}</Text>
              <Text style={styles.cardSubtitleMuted}>{t('neighborhoods.cityKind')} - {selectedCity.state}</Text>
            </View>
            {isWide && seeEventsButton(selectedCity.name)}
          </View>
          {/* Mobile: embaixo do nome — lado a lado, o título quebrava em duas linhas. */}
          {!isWide && seeEventsButton(selectedCity.name)}
          <View style={styles.figures}>
            <Figure
              value={selectedCity.stats.presentNow}
              label={t('neighborhoods.statsCity.presentNow', { count: selectedCity.stats.presentNow })}
              live
            />
            <View style={styles.figureRule} />
            <Figure
              value={selectedCity.stats.postsTotal}
              label={t('neighborhoods.stats.postsTotal', { count: selectedCity.stats.postsTotal })}
            />
            <View style={styles.figureRule} />
            <Figure
              value={selectedCity.stats.residents}
              label={t('neighborhoods.stats.residents', { count: selectedCity.stats.residents })}
            />
          </View>
          <Text style={[styles.muted, styles.cardHint]}>
            {selectedCity && isDistrictCity(String(selectedCity.code))
              ? t('neighborhoods.cityHintDistricts')
              : selectedCityStatus === 'ready'
              ? t('neighborhoods.cityHintReady')
              : selectedCityStatus === 'unavailable'
                ? t('neighborhoods.cityHintUnavailable')
                : t('neighborhoods.cityHintPending')}
          </Text>
        </View>
      )}

      {selectedNeighborhood && (
        <View style={cardStyle}>
          {selectedStats ? (
            <>
              <View style={styles.cardHeader}>
                <View style={[styles.cardIcon, { backgroundColor: accent + '1F' }]}>
                  <Ionicons name="location" size={18} color={accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>{selectedStats.name}</Text>
                  {selectedNeighborhood.cityId === ownCityId && foldText(user?.neighborhood ?? '') === selectedStats.key ? (
                    <Text style={styles.cardSubtitle}>{t('neighborhoods.yours')}</Text>
                  ) : (
                    <Text style={styles.cardSubtitleMuted}>
                      {selectedIsDistrict ? `${t('neighborhoods.districtKind')} | ` : ''}
                      {selectedNeighborhood.city}, {selectedNeighborhood.state}
                    </Text>
                  )}
                </View>
                {isWide && seeEventsButton(selectedStats.name)}
              </View>
              {/* Mobile: embaixo do nome — lado a lado, o título quebrava em duas linhas. */}
              {!isWide && seeEventsButton(selectedStats.name)}

              <View style={styles.figures}>
                <Figure
                  value={selectedStats.presentNow}
                  label={t('neighborhoods.stats.presentNow', { count: selectedStats.presentNow })}
                  live
                />
                <View style={styles.figureRule} />
                <Figure
                  value={selectedStats.postsTotal}
                  label={t('neighborhoods.stats.postsTotal', { count: selectedStats.postsTotal })}
                />
                <View style={styles.figureRule} />
                <Figure
                  value={selectedStats.residents}
                  label={t('neighborhoods.stats.residents', { count: selectedStats.residents })}
                />
              </View>

              <View style={styles.section}>
                <View style={styles.sectionHead}>
                  <Text style={styles.sectionTitle}>{t('neighborhoods.agendaTitle')}</Text>
                  {!!detail?.agenda.length && <Text style={styles.sectionHint}>{t('neighborhoods.agendaHint')}</Text>}
                </View>
                {detailLoading && !detail ? (
                  <SkeletonGroup style={{ gap: 10 }}>
                    <Skeleton height={52} radius={10} />
                    <Skeleton height={52} radius={10} />
                  </SkeletonGroup>
                ) : detail && detail.stats.key === selectedNeighborhood.key ? (
                  detail.agenda.length === 0 ? (
                    <Text style={styles.muted}>{t('neighborhoods.noEvents')}</Text>
                  ) : (
                    <NeighborhoodAgenda events={detail.agenda} />
                  )
                ) : null}
              </View>
            </>
          ) : (
            <ListRowSkeleton count={2} />
          )}
        </View>
      )}
    </>
    );
  };

  const rankingSection = (
    <>
      <View style={[styles.rankingHeader, !isWide && styles.rankingHeaderStacked]}>
        <Text style={[styles.rankingTitle, !isWide && styles.rankingTitleStacked]}>
          {stateMode
            ? t('neighborhoods.stateRankingTitle')
            : !neighborhoodMode
            ? t('neighborhoods.cityRankingTitle')
            : rankingIsDistricts ? t('neighborhoods.districtsRankingTitle') : t('neighborhoods.rankingTitle')}
        </Text>
        <View style={styles.searchBox}>
          <Ionicons name="search" size={15} color={Colors.textTertiary} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={stateMode
              ? t('neighborhoods.stateSearchPlaceholder')
              : !neighborhoodMode
              ? t('neighborhoods.citySearchPlaceholder')
              : rankingIsDistricts ? t('neighborhoods.districtSearchPlaceholder') : t('neighborhoods.searchPlaceholder')}
            placeholderTextColor={Colors.textTertiary}
            style={styles.searchInput}
          />
        </View>
      </View>

      {neighborhoodMode ? (
        neighborhoodRanking.length === 0 ? (
          <Text style={[styles.muted, { textAlign: 'center', paddingVertical: 24 }]}>
            {rankingIsDistricts ? t('neighborhoods.districtsEmpty') : t('neighborhoods.empty')}
          </Text>
        ) : (
          <View style={styles.rankingList}>
            {neighborhoodRanking.map(({ n, cityId, city, state }, i) => {
              const value = metricValue(n, metric);
              const active = selectedAreaId === neighborhoodAreaId(cityId, n.key);
              return (
                <RankRow
                  key={`${cityId}|${n.key}`}
                  position={i + 1}
                  name={n.name}
                  subtitle={showCityInRow ? city : undefined}
                  hidden={!n.hasBoundary && cities[cityId]?.status === 'ready'}
                  value={value}
                  max={rankingMax}
                  active={active}
                  accent={accent}
                  onPress={() => selectNeighborhood({ kind: 'neighborhood', cityId, key: n.key, name: n.name, city, state }, true)}
                />
              );
            })}
          </View>
        )
      ) : !initialCamera && !ownOverview ? (
        <ListRowSkeleton count={6} />
      ) : stateMode ? (
        stateRanking.length === 0 ? (
          <Text style={[styles.muted, { textAlign: 'center', paddingVertical: 24 }]}>{t('neighborhoods.stateEmpty')}</Text>
        ) : (
          <View style={styles.rankingList}>
            {stateRanking.map((st, i) => (
              <RankRow
                key={st.uf}
                position={i + 1}
                name={st.name}
                subtitle={st.uf}
                value={metricValue(st.stats, metric)}
                max={rankingMax}
                active={selectedAreaId === stateAreaId(st.uf)}
                accent={accent}
                onPress={() => focusState(st, true)}
              />
            ))}
          </View>
        )
      ) : cityRanking.length === 0 ? (
        <Text style={[styles.muted, { textAlign: 'center', paddingVertical: 24 }]}>{t('neighborhoods.cityEmpty')}</Text>
      ) : (
        <View style={styles.rankingList}>
          {cityRanking.map((m, i) => (
            <RankRow
              key={m.code}
              position={i + 1}
              name={m.name}
              subtitle={m.state}
              value={metricValue(m.stats, metric)}
              max={rankingMax}
              active={selectedAreaId === cityAreaId(m.code)}
              accent={accent}
              onPress={() => focusMunicipality(m, true)}
            />
          ))}
        </View>
      )}
    </>
  );

  const metricSwitch = (
    <GlassSegmented
      value={metric}
      onChange={setMetric}
      radius={10}
      accessibilityRole="radiogroup"
      accessibilityLabel={t('neighborhoods.metric.label')}
      trackStyle={styles.switch}
      optionStyle={styles.switchOption}
      thumbStyle={styles.switchThumb}
      items={metricItems.map((item) => ({
        key: item.key,
        render: (active) => (
          <>
            <Ionicons name={METRIC_ICONS[item.key]} size={15} color={active ? metricColor[item.key] : Colors.textTertiary} />
            <Text style={[styles.switchText, active && { color: metricColor[item.key] }]} numberOfLines={1}>
              {item.label}
            </Text>
          </>
        ),
      }))}
    />
  );

  // O mesmo mapa nas duas visões: o da tela cheia abre na câmera de onde o
  // usuário estava (`camera`); o da página fica parado embaixo dela e só
  // recebe o pulo do fechamento (`inlineSync`). No celular, toque duplo ou o
  // botão do canto abrem a tela cheia, e nenhum dos dois tem os botões de
  // zoom (a pinça faz isso).
  const renderMap = (inFs: boolean) => initialCamera && (
    <LeafletMap
      center={inFs && camera ? camera : initialCamera}
      zoom={inFs && camera ? camera.zoom : NEIGHBORHOOD_MAP_ZOOM}
      mutedRoads
      areas={areas}
      selectedAreaId={selectedAreaId}
      selectArea={selectArea}
      onSelectArea={onSelectArea}
      onBoundsChange={onBoundsChange}
      onReady={inFs ? () => setFsReady(true) : undefined}
      flyTo={inFs || !fullscreen ? flyTo : inlineSync}
      highlight={highlight}
      doubleTap={!isWide && !inFs}
      onDoubleTap={openFullscreen}
      hideControls={inFs || !isWide}
      style={StyleSheet.absoluteFill}
    />
  );

  let overlay: ReactNode = null;
  if (fs && !isWide) {
    const term = placeSearch.text.trim();
    let content;
    if (sheetSearch && term.length < NEIGHBORHOOD_SEARCH_MIN_CHARS) {
      content = (
        <>
          <SheetSectionTitle
            action={recentPlaces.length > 0 && (
              <TouchableOpacity
                onPress={() => {
                  clearRecentList(RECENT_PLACE_SEARCHES_KEY);
                  setRecentPlaces([]);
                }}
                hitSlop={8}
              >
                <Text style={styles.sheetLink}>{t('mapFullscreen.clearRecents')}</Text>
              </TouchableOpacity>
            )}
          >
            {t('mapFullscreen.recents')}
          </SheetSectionTitle>
          {recentPlaces.length === 0 ? (
            <SheetEmpty>{t('mapFullscreen.noRecentPlaces')}</SheetEmpty>
          ) : (
            recentPlaces.map((p) => (
              <SheetRow key={placeKey(p)} icon="time-outline" title={p.name} subtitle={placeSubtitle(p)} onPress={() => pickFromSheet(p)} />
            ))
          )}
        </>
      );
    } else if (sheetSearch) {
      content = !placeSearch.searched ? (
        <ActivityIndicator style={styles.sheetSpinner} color={accent} />
      ) : placeSearch.results.length === 0 ? (
        <SheetEmpty>{t('neighborhoods.placeSearchEmpty')}</SheetEmpty>
      ) : (
        placeSearch.results.map((p) => (
          <SheetRow key={placeKey(p)} icon={PLACE_KIND_ICONS[p.kind]} title={p.name} subtitle={placeSubtitle(p)} onPress={() => pickFromSheet(p)} />
        ))
      );
    } else if (selection) {
      content = (
        <View style={styles.sheetDetail}>
          <TouchableOpacity
            style={styles.sheetClose}
            onPress={() => {
              clearSelection();
              setSheetDetent('collapsed');
            }}
            hitSlop={8}
            accessibilityLabel={t('mapFullscreen.closeDetail')}
          >
            <Ionicons name="close" size={18} color={Colors.textSecondary} />
          </TouchableOpacity>
          {renderSelectionCards(true)}
        </View>
      );
    } else {
      content = (
        <View style={styles.sheetDetail}>
          {metricSwitch}
          {rankingSection}
        </View>
      );
    }
    overlay = (
      <MapFullscreen
        map={renderMap(true)}
        onBack={closeFullscreen}
        origin={fs.origin}
        originRadius={16}
        ready={fsReady}
        closing={fs.closing}
        onClosed={onFsClosed}
        progress={fsProgress}
        detent={sheetDetent}
        onDetentChange={setSheetDetent}
        restingDetent={selection ? 'half' : 'collapsed'}
        query={placeSearch.text}
        onChangeQuery={placeSearch.onChange}
        onSubmitQuery={() => { if (placeSearch.results[0]) pickFromSheet(placeSearch.results[0]); }}
        placeholder={t('neighborhoods.placeSearchPlaceholder')}
        searchActive={sheetSearch}
        onSearchActiveChange={setSheetSearch}
      >
        {content}
      </MapFullscreen>
    );
  }

  return (
    <View style={styles.flex}>
    <Reanimated.View style={[styles.flex, pageStyle]}>
    {/* Coberta pela tela cheia, a página fica parada: ver components/Frozen. */}
    <Frozen frozen={!!fs && !fs.closing}>
    <FeedLayout showMobileMenu={false} hideRightSidebar>
      <View style={styles.header}>
        <TouchableOpacity style={styles.iconBtn} onPress={() => goBack('/')}>
          <Ionicons name="chevron-back" size={22} color={Colors.text} />
        </TouchableOpacity>
        <View style={styles.headerText}>
          <Text style={styles.headerTitle}>{t('neighborhoods.title')}</Text>
          {!!headerPlace && (
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              {headerPlace.city}{headerPlace.state ? `, ${headerPlace.state}` : ''}
            </Text>
          )}
        </View>
      </View>

      <ScrollView ref={scrollRef} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {initialCamera && <PlaceSearch near={searchNear} onPick={onPickPlace} />}
        {metricSwitch}

        <View ref={inlineMapRef} style={[styles.mapWrap, { height: mapHeight }]}>
          {initialCamera ? (
            renderMap(false)
          ) : (
            <View style={styles.mapPlaceholder}>
              <Ionicons
                name={ownStatus === 'pending' ? 'map-outline' : 'cloud-offline-outline'}
                size={34}
                color={Colors.textTertiary}
              />
              <Text style={styles.mapPlaceholderTitle}>
                {ownStatus === 'pending' ? t('neighborhoods.mapLoading') : t('neighborhoods.mapUnavailable')}
              </Text>
              <Text style={styles.mapPlaceholderDesc}>
                {ownStatus === 'pending' ? t('neighborhoods.mapLoadingDesc') : t('neighborhoods.mapUnavailableDesc')}
              </Text>
            </View>
          )}
          {initialCamera && pendingCity ? (
            // `key`: cada cidade começa a própria barra do zero.
            <CityLoadingNotice key={pendingCity.id} city={pendingCity.city} color={accent} />
          ) : null}
          {initialCamera && (
            <View style={styles.legend} pointerEvents="none">
              <Text style={styles.legendText}>{t('neighborhoods.legendLess')}</Text>
              <View style={styles.legendBar}>
                {[0.08, 0.2, 0.32, 0.44, 0.56].map((o) => (
                  <View key={o} style={[styles.legendStep, { backgroundColor: accent, opacity: o + 0.15 }]} />
                ))}
              </View>
              <Text style={styles.legendText}>{t('neighborhoods.legendMore')}</Text>
            </View>
          )}
          {/* Celular: tela cheia no canto dos antigos botões de zoom. */}
          {initialCamera && !isWide && (
            <TouchableOpacity style={styles.mapCornerBtn} onPress={openFullscreen} accessibilityLabel={t('mapFullscreen.enter')}>
              <Ionicons name="expand-outline" size={18} color={Colors.text} />
            </TouchableOpacity>
          )}
        </View>

        {renderSelectionCards(false)}

        {rankingSection}
        <Text style={styles.footnote}>{t('neighborhoods.footnote')}</Text>
      </ScrollView>
    </FeedLayout>
    </Frozen>
    </Reanimated.View>
    {overlay}
    </View>
  );
}

function RankRow({
  position, name, subtitle, hidden, value, max, active, accent, onPress,
}: {
  position: number;
  name: string;
  subtitle?: string;
  hidden?: boolean;
  value: number;
  max: number;
  active: boolean;
  accent: string;
  onPress: () => void;
}) {
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  return (
    <TouchableOpacity
      style={[styles.rankRow, active && { borderColor: accent, backgroundColor: accent + '12' }]}
      activeOpacity={0.85}
      onPress={onPress}
    >
      <Text style={styles.rankPos}>{position}</Text>
      <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
        <View style={styles.rankNameRow}>
          <Text style={styles.rankName} numberOfLines={1}>{name}</Text>
          {!!subtitle && <Text style={styles.rankSubtitle} numberOfLines={1}>{subtitle}</Text>}
          {hidden && <Ionicons name="eye-off-outline" size={13} color={Colors.textTertiary} />}
        </View>
        <View style={styles.rankBarTrack}>
          <View style={[styles.rankBar, { width: `${(value / max) * 100}%`, backgroundColor: accent }]} />
        </View>
      </View>
      <Text style={[styles.rankValue, { color: value ? accent : Colors.textTertiary }]}>{value}</Text>
    </TouchableOpacity>
  );
}

// Número em destaque + rótulo, sem caixa — três lado a lado, separados por
// um fio. `live` põe o pontinho verde de "agora".
// "Desenhando os bairros de X" com reticências que se redesenham e uma
// barra no rodapé. O servidor não diz quanto falta (a consulta ao Overpass é
// uma só, de duração imprevisível): a barra é uma estimativa que corre rápido
// no começo e vai desacelerando sem nunca chegar ao fim — some quando a
// cidade chega.
function CityLoadingNotice({ city, color }: { city: string; color: string }) {
  const styles = useThemedStyles(makeStyles);
  const Colors = useTheme();
  const { t } = useT();
  const [dots, setDots] = useState(1);
  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const timer = setInterval(() => setDots((d) => (d % 3) + 1), NEIGHBORHOOD_LOADING_DOTS_MS);
    // Easing.out(exp) é 1 - 2^(-10·t/D) = 1 - e^(-t/τ) com D = 10·ln2·τ.
    const anim = Animated.timing(progress, {
      toValue: NEIGHBORHOOD_LOADING_PROGRESS_MAX,
      duration: NEIGHBORHOOD_LOADING_PROGRESS_TAU_MS * 10 * Math.LN2,
      easing: Easing.out(Easing.exp),
      useNativeDriver: false,
    });
    anim.start();
    return () => {
      clearInterval(timer);
      anim.stop();
    };
  }, [progress]);
  const width = progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
  return (
    <View style={[styles.mapNotice, styles.mapNoticeLoading]} pointerEvents="none">
      <Ionicons name="map-outline" size={14} color={Colors.textSecondary} />
      <Text style={styles.mapNoticeText} numberOfLines={1}>
        {t('neighborhoods.cityLoading', { city })}
      </Text>
      <Text style={[styles.mapNoticeText, styles.mapNoticeDots]}>{'.'.repeat(dots)}</Text>
      <View style={styles.mapNoticeTrack}>
        <Animated.View style={[styles.mapNoticeBar, { width, backgroundColor: color }]} />
      </View>
    </View>
  );
}

function Figure({ value, label, live }: { value: number; label: string; live?: boolean }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.figure}>
      <View style={styles.figureValueRow}>
        {live && <View style={styles.liveDot} />}
        <Text style={styles.figureValue}>{value.toLocaleString(activeLocale())}</Text>
      </View>
      <Text style={styles.figureLabel} numberOfLines={2}>{label}</Text>
    </View>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  // Painel da tela cheia no celular (MapFullscreen).
  sheetLink: { fontSize: 13, fontWeight: '700', color: Colors.primary },
  sheetSpinner: { marginVertical: 24 },
  sheetDetail: { gap: 12, paddingTop: 6 },
  sheetClose: {
    alignSelf: 'flex-end',
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.text + '10',
    marginBottom: -4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
  },
  iconBtn: { width: 38, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  headerText: { flex: 1 },
  headerTitle: { fontSize: 17, fontWeight: '800', color: Colors.text },
  headerSubtitle: { fontSize: 12, color: Colors.textTertiary, marginTop: 1 },
  content: { padding: 14, gap: 14, paddingBottom: 40 },

  switch: {
    flexDirection: 'row',
    backgroundColor: Colors.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    padding: 3,
  },
  switchOption: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 8,
  },
  switchThumb: { backgroundColor: Colors.background, borderRadius: 8, ...Colors.shadow.sm },
  switchText: { fontSize: 13, fontWeight: '700', color: Colors.textTertiary },

  flex: { flex: 1 },
  mapCornerBtn: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    ...Colors.shadow.md,
  },
  mapWrap: {
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Colors.borderLight,
    backgroundColor: Colors.surface,
  },
  mapPlaceholder: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24 },
  mapPlaceholderTitle: { fontSize: 15, fontWeight: '700', color: Colors.text, textAlign: 'center' },
  mapPlaceholderDesc: { fontSize: 13, color: Colors.textTertiary, textAlign: 'center', maxWidth: 320, lineHeight: 18 },
  legend: {
    position: 'absolute',
    left: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    ...Colors.shadow.sm,
  },
  legendText: { fontSize: 11, fontWeight: '600', color: Colors.textTertiary },
  mapNotice: {
    position: 'absolute',
    top: 10,
    alignSelf: 'center',
    maxWidth: '86%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    ...Colors.shadow.sm,
  },
  mapNoticeText: { fontSize: 12, fontWeight: '600', color: Colors.textSecondary, flexShrink: 1 },
  mapNoticeLoading: { overflow: 'hidden', paddingBottom: 9, borderRadius: 12 },
  mapNoticeDots: { width: 14 },
  mapNoticeTrack: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: Colors.borderLight },
  mapNoticeBar: { height: '100%', borderRadius: 2 },
  legendBar: { flexDirection: 'row', gap: 2 },
  legendStep: { width: 14, height: 8, borderRadius: 2 },

  cardBare: { gap: 12 },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    padding: 14,
    gap: 12,
    ...Colors.shadow.sm,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardIcon: { width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { fontSize: 20, fontWeight: '800', color: Colors.text, letterSpacing: -0.3 },
  cardSubtitle: { fontSize: 12, fontWeight: '600', color: Colors.primaryDark, marginTop: 1 },
  cardSubtitleMuted: { fontSize: 12, fontWeight: '600', color: Colors.textTertiary, marginTop: 1 },
  // Desktop: no cabeçalho do card, à direita do nome (mesma altura).
  seeEvents: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: Colors.category.evento + '14',
    borderWidth: 1,
    borderColor: Colors.category.evento + '33',
    maxWidth: '55%',
  },
  seeEventsBelow: { maxWidth: '100%', alignSelf: 'flex-start' },
  seeEventsText: { fontSize: 13.5, fontWeight: '700', color: Colors.category.evento, flexShrink: 1 },
  cardHint: { borderTopWidth: 1, borderTopColor: Colors.borderLight, paddingTop: 10 },
  figures: {
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingVertical: 4,
  },
  figure: { flex: 1, minWidth: 0, gap: 2, paddingHorizontal: 4 },
  figureRule: { width: 1, backgroundColor: Colors.borderLight, marginHorizontal: 10 },
  figureValueRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  figureValue: { fontSize: 26, fontWeight: '800', color: Colors.text, letterSpacing: -0.5 },
  figureLabel: { fontSize: 12.5, color: Colors.textTertiary, lineHeight: 16 },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: Colors.primary },
  section: { gap: 6, borderTopWidth: 1, borderTopColor: Colors.borderLight, paddingTop: 12 },
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: Colors.text },
  sectionHint: { fontSize: 12, color: Colors.textTertiary },
  muted: { fontSize: 13, color: Colors.textTertiary },
  rankingHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 4 },
  // Mobile: título em cima e busca embaixo, na largura toda — lado a lado o
  // título quebrava em duas linhas.
  rankingHeaderStacked: { flexDirection: 'column', alignItems: 'stretch', flexWrap: 'nowrap' },
  rankingTitleStacked: { flex: 0 },
  rankingTitle: { fontSize: 16, fontWeight: '800', color: Colors.text, flex: 1, minWidth: 120 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    paddingHorizontal: 10,
    height: 36,
    minWidth: 180,
  },
  searchInput: { flex: 1, fontSize: 13, color: Colors.text, outlineStyle: 'none' } as any,
  rankingList: { gap: 6 },
  rankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    backgroundColor: Colors.surface,
  },
  rankPos: { width: 22, fontSize: 13, fontWeight: '800', color: Colors.textTertiary, textAlign: 'center' },
  rankNameRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  rankName: { fontSize: 14, fontWeight: '700', color: Colors.text, flexShrink: 1 },
  rankSubtitle: { fontSize: 12, fontWeight: '600', color: Colors.textTertiary, flexShrink: 0 },
  rankBarTrack: { height: 4, borderRadius: 2, backgroundColor: Colors.borderLight, overflow: 'hidden' },
  rankBar: { height: 4, borderRadius: 2 },
  rankValue: { fontSize: 15, fontWeight: '800', minWidth: 28, textAlign: 'right' },
  footnote: { fontSize: 11, color: Colors.textTertiary, lineHeight: 16, textAlign: 'center', marginTop: 6 },
});
