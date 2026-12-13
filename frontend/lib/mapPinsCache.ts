// Cache em memória dos pins do mapa por recorte (ver app/(tabs)/map.tsx).
//
// Cada busca com `bounds` pede uma área com folga (MAP_PINS_PREFETCH_PADDING)
// em volta da visível; enquanto o usuário anda/dá zoom dentro dessa área, os
// pins saem daqui filtrados no cliente — sem nova requisição. Só vira cache
// a resposta que veio completa (abaixo do teto do servidor): uma área cortada
// no limite poderia esconder pins de um sub-recorte.
//
// A área nova vem em páginas de MAP_PINS_PAGE_SIZE (mais novos primeiro):
// `onPage` recebe o acumulado a cada página, pro mapa ir pintando enquanto o
// resto chega, em vez de ficar parado até o último pin.
//
// Devolve duas listas: `visible` (só o recorte, pra lista abaixo do mapa) e
// `loaded` (tudo que já veio da área com folga, pros pins). O mapa desenha a
// `loaded` de propósito: ela não muda a cada pan dentro da área, então os pins
// e círculos não são re-mandados, e um pin que entra na tela já estava lá.

import {
  MAP_PINS_CACHE_TTL_MS,
  MAP_PINS_PAGE_SIZE,
  MAP_PINS_PREFETCH_PADDING,
  MAP_PINS_SERVER_LIMIT,
} from '../constants/config';
import { api, type MapPostsQuery } from './api';
import type { Post } from '../data/mock';

type Bounds = NonNullable<MapPostsQuery['bounds']>;

interface Entry {
  filterKey: string;
  area: Bounds;
  posts: Post[];
  at: number;
}

const MAX_ENTRIES = 12;
let entries: Entry[] = [];
// Últimos pins entregues por filtro (acerto de cache ou páginas chegando):
// seguram o mapa enquanto um recorte novo espera a vez de ir à rede, em vez
// de os pins sumirem e voltarem.
const lastShown = new Map<string, Post[]>();

const contains = (outer: Bounds, inner: Bounds) =>
  inner.minLat >= outer.minLat &&
  inner.maxLat <= outer.maxLat &&
  inner.minLng >= outer.minLng &&
  inner.maxLng <= outer.maxLng;

const inside = (p: Post, b: Bounds) =>
  p.latitude != null &&
  p.longitude != null &&
  p.latitude >= b.minLat &&
  p.latitude <= b.maxLat &&
  p.longitude >= b.minLng &&
  p.longitude <= b.maxLng;

const pad = (b: Bounds): Bounds => {
  const dLat = (b.maxLat - b.minLat) * MAP_PINS_PREFETCH_PADDING;
  const dLng = (b.maxLng - b.minLng) * MAP_PINS_PREFETCH_PADDING;
  return {
    minLat: Math.max(-90, b.minLat - dLat),
    maxLat: Math.min(90, b.maxLat + dLat),
    minLng: Math.max(-180, b.minLng - dLng),
    maxLng: Math.min(180, b.maxLng + dLng),
  };
};

export interface MapPins {
  visible: Post[];
  loaded: Post[];
}

interface PagedOptions {
  // Acumulado depois de cada página.
  onPage?: (pins: MapPins) => void;
  // O mapa já pediu outro recorte: para de buscar páginas deste.
  stale?: () => boolean;
}

// Busca `area` página a página até acabar ou bater no teto do servidor.
async function fetchPages(
  query: Omit<MapPostsQuery, 'bounds' | 'near'>,
  area: Bounds,
  onPage: (page: Post[]) => void,
  stale: () => boolean,
): Promise<{ posts: Post[]; complete: boolean; capped: boolean }> {
  const posts: Post[] = [];
  for (let offset = 0; offset < MAP_PINS_SERVER_LIMIT; offset += MAP_PINS_PAGE_SIZE) {
    const limit = Math.min(MAP_PINS_PAGE_SIZE, MAP_PINS_SERVER_LIMIT - offset);
    const page = await api.getMapPosts({ ...query, bounds: area, offset, limit });
    if (stale()) return { posts, complete: false, capped: false };
    posts.push(...page);
    onPage(page);
    if (page.length < limit) return { posts, complete: true, capped: false };
  }
  return { posts, complete: false, capped: true };
}

// Só o cache, sem rede: o recorte já está numa área buscada? (O mapa usa
// pra aplicar na hora o que não precisa esperar — ver MAP_PINS_FETCH_SETTLE_MS.)
export function peekMapPins(query: Omit<MapPostsQuery, 'bounds' | 'near'>, bounds: Bounds): MapPins | null {
  const filterKey = JSON.stringify(query);
  const now = Date.now();
  entries = entries.filter((e) => now - e.at < MAP_PINS_CACHE_TTL_MS);
  const hit = entries.find((e) => e.filterKey === filterKey && contains(e.area, bounds));
  if (!hit) return null;
  lastShown.set(filterKey, hit.posts);
  return { visible: hit.posts.filter((p) => inside(p, bounds)), loaded: hit.posts };
}

export function lastMapPins(query: Omit<MapPostsQuery, 'bounds' | 'near'>): Post[] | null {
  return lastShown.get(JSON.stringify(query)) ?? null;
}

export async function getMapPinsInBounds(
  query: Omit<MapPostsQuery, 'bounds' | 'near'>,
  bounds: Bounds,
  { onPage, stale = () => false }: PagedOptions = {},
): Promise<MapPins> {
  const filterKey = JSON.stringify(query);
  const now = Date.now();
  const hit = peekMapPins(query, bounds);
  if (hit) return hit;

  // Acumulado, sem repetir (as duas buscas abaixo se sobrepõem, e um post
  // novo no meio da paginação desloca o `offset`).
  const loaded = new Map<string, Post>();
  const result = (): MapPins => {
    const all = [...loaded.values()];
    return { visible: all.filter((p) => inside(p, bounds)), loaded: all };
  };
  const collect = (page: Post[]) => {
    for (const p of page) loaded.set(p.id, p);
    lastShown.set(filterKey, [...loaded.values()]);
    onPage?.(result());
  };

  const area = pad(bounds);
  const padded = await fetchPages(query, area, collect, stale);
  if (padded.complete) entries = [{ filterKey, area, posts: padded.posts, at: now }, ...entries].slice(0, MAX_ENTRIES);
  // Área com folga bateu no teto: o corte pode ter levado pins do próprio
  // recorte visível — pede só ele, sem cachear.
  else if (padded.capped) await fetchPages(query, bounds, collect, stale);
  return result();
}

// Algo mudou do lado do servidor (ex.: acabou de publicar) — próxima busca vai à rede.
export function invalidateMapPins() {
  entries = [];
}
