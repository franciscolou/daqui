// Cache em memória dos pins do mapa por recorte (ver app/(tabs)/map.tsx).
//
// Cada busca com `bounds` pede uma área com folga (MAP_PINS_PREFETCH_PADDING)
// em volta da visível; enquanto o usuário anda/dá zoom dentro dessa área, os
// pins saem daqui filtrados no cliente — sem nova requisição. Só vira cache
// a resposta que veio completa (abaixo do teto do servidor): uma área cortada
// no limite poderia esconder pins de um sub-recorte.

import {
  MAP_PINS_CACHE_TTL_MS,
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

export async function getMapPinsInBounds(
  query: Omit<MapPostsQuery, 'bounds' | 'near'>,
  bounds: Bounds,
): Promise<Post[]> {
  const filterKey = JSON.stringify(query);
  const now = Date.now();
  entries = entries.filter((e) => now - e.at < MAP_PINS_CACHE_TTL_MS);
  const hit = entries.find((e) => e.filterKey === filterKey && contains(e.area, bounds));
  if (hit) return hit.posts.filter((p) => inside(p, bounds));

  const area = pad(bounds);
  const posts = await api.getMapPosts({ ...query, bounds: area });
  // Área com folga bateu no teto: o corte pode ter levado pins do próprio
  // recorte visível — pede só ele, sem cachear.
  if (posts.length >= MAP_PINS_SERVER_LIMIT) return api.getMapPosts({ ...query, bounds });
  entries = [{ filterKey, area, posts, at: now }, ...entries].slice(0, MAX_ENTRIES);
  return posts.filter((p) => inside(p, bounds));
}

// Algo mudou do lado do servidor (ex.: acabou de publicar) — próxima busca vai à rede.
export function invalidateMapPins() {
  entries = [];
}
