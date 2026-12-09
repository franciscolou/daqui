// Sugestão de bairros via geocoders públicos do OpenStreetMap (Photon pra
// busca por texto, Nominatim pro resto e de fallback — ver `photonSearch`) —
// mesma fonte já usada pelo mapa e pelo painel de ads-admin, sem chave nem
// dependência do backend. Não há lista fixa de bairros no app (são texto
// livre nos modelos), então a busca vem direto do geocoder.
//
// Diferente da versão do ads-admin, aqui:
//  - cada sugestão traz também cidade e país (fica mais fácil distinguir
//    dois bairros de mesmo nome), e
//  - os resultados são ordenados por proximidade de onde o usuário está
//    (quando temos as coordenadas do dispositivo), pra não sugerir primeiro
//    um lugar longe.

import { activeLocale } from './time';

import { Coords, haversineMeters } from './location';

export interface NeighborhoodSuggestion {
  // `name` é o que vira chip / é salvo na campanha — precisa bater com o
  // `neighborhood` do usuário no backend (match por igualdade de nome).
  name: string;
  city: string;
  country: string;
  // ISO 3166-1 alpha-2 em minúsculas (ex.: "br") — usado pra barrar bairros
  // fora do Brasil na seleção por mapa (`reverseNeighborhood`/`reverseCity`
  // não aceitam `countrycodes` como a busca por texto aceita).
  countryCode: string;
  // Rótulo exibido no dropdown: "Bairro · Cidade · País".
  label: string;
  latitude: number;
  longitude: number;
}

interface NominatimItem {
  lat: string;
  lon: string;
  display_name?: string;
  address?: Record<string, string>;
}

function extractName(item: NominatimItem): string {
  const a = item.address || {};
  return (
    a.suburb ||
    a.neighbourhood ||
    a.quarter ||
    a.city_district ||
    a.town ||
    (item.display_name || '').split(',')[0] ||
    ''
  ).trim();
}

function extractCity(item: NominatimItem): string {
  const a = item.address || {};
  return (a.city || a.town || a.municipality || a.city_district || a.state || '').trim();
}

function extractCountryCode(item: NominatimItem): string {
  return (item.address?.country_code || '').trim().toLowerCase();
}

// Photon (komoot) — mesmos dados do OpenStreetMap, mas feito pra autocomplete:
// casa por prefixo ("Botaf" → Botafogo), coisa que o Nominatim não faz (ele só
// acha o termo completo, então boa parte do que o usuário digita no meio do
// caminho voltava vazio e o dropdown nem aparecia). É a fonte principal das
// buscas por texto; o Nominatim fica de fallback se o Photon falhar/vier vazio.
// `bbox` cobre o Brasil e o filtro por `countrycode` corta o que vaza dos
// países vizinhos (Photon não tem `countrycodes` como o Nominatim).
const PHOTON_BRAZIL_BBOX = '-74.1,-33.8,-34.7,5.3';

interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: {
    name?: string;
    type?: string;
    city?: string;
    county?: string;
    district?: string;
    state?: string;
    country?: string;
    countrycode?: string;
  };
}

async function photonSearch(q: string, layers: string[], coords?: Coords | null): Promise<PhotonFeature[]> {
  // Photon só traduz pra de/en/fr; o resto usa o nome local (português no Brasil).
  const lang = activeLocale().startsWith('en') ? 'en' : 'default';
  let url =
    `https://photon.komoot.io/api/?limit=15&lang=${lang}&bbox=${PHOTON_BRAZIL_BBOX}` +
    layers.map((l) => `&layer=${l}`).join('') +
    `&q=${encodeURIComponent(q)}`;
  if (coords) url += `&lat=${coords.latitude}&lon=${coords.longitude}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`photon ${res.status}`);
  const data: { features?: PhotonFeature[] } = await res.json();
  return (data.features || []).filter(
    (f) => (f.properties.countrycode || '').toLowerCase() === 'br' && !!f.properties.name,
  );
}

async function nominatimSearch(q: string): Promise<NominatimItem[]> {
  const url =
    'https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=10&countrycodes=br&q=' +
    encodeURIComponent(q);
  const res = await fetch(url, { headers: { 'Accept-Language': activeLocale() } });
  if (!res.ok) return [];
  return res.json();
}

function sortByDistance<T extends { latitude: number; longitude: number }>(items: T[], coords?: Coords | null): T[] {
  if (!coords) return items;
  return [...items].sort(
    (a, b) =>
      haversineMeters(coords, { latitude: a.latitude, longitude: a.longitude }) -
      haversineMeters(coords, { latitude: b.latitude, longitude: b.longitude }),
  );
}

/**
 * Busca bairros que casem com `query`. Quando `coords` é informado, ordena
 * por distância crescente até o usuário. Deduplica por nome+cidade.
 */
export async function searchNeighborhoods(
  query: string,
  coords?: Coords | null,
): Promise<NeighborhoodSuggestion[]> {
  const q = query.trim();
  if (q.length < 2) return [];

  const seen = new Set<string>();
  const out: NeighborhoodSuggestion[] = [];
  const push = (s: Omit<NeighborhoodSuggestion, 'label'>) => {
    const dedupeKey = `${s.name.toLowerCase()}|${s.city.toLowerCase()}`;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    out.push({ ...s, label: [s.name, s.city, s.country].filter(Boolean).join(' · ') });
  };

  try {
    for (const f of await photonSearch(q, ['district', 'locality'], coords)) {
      const p = f.properties;
      push({
        name: p.name!.trim(),
        city: (p.city || p.county || p.state || '').trim(),
        country: (p.country || '').trim(),
        countryCode: (p.countrycode || '').toLowerCase(),
        latitude: f.geometry.coordinates[1],
        longitude: f.geometry.coordinates[0],
      });
    }
  } catch {
    // cai pro Nominatim abaixo
  }

  if (out.length === 0) {
    try {
      for (const item of await nominatimSearch(q)) {
        const name = extractName(item);
        if (!name) continue;
        push({
          name,
          city: extractCity(item),
          country: (item.address?.country || '').trim(),
          countryCode: extractCountryCode(item),
          latitude: parseFloat(item.lat),
          longitude: parseFloat(item.lon),
        });
      }
    } catch {
      return [];
    }
  }

  return sortByDistance(out, coords).slice(0, 6);
}

/**
 * Bairro de um ponto do mapa, também via Nominatim puro (`/reverse`) — é o
 * lado "clicar no mapa" da seleção de bairros, par de `searchNeighborhoods`.
 * Aqui não precisamos da precisão do geocoder pago: o que sai daqui é o NOME
 * do bairro (um chip de segmentação), não um endereço com número.
 * Devolve `null` quando o ponto não tem bairro identificável (mar, rodovia...).
 */
export async function reverseNeighborhood(
  latitude: number,
  longitude: number,
): Promise<NeighborhoodSuggestion | null> {
  try {
    const url =
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=16&lat=${latitude}&lon=${longitude}`;
    const res = await fetch(url, { headers: { 'Accept-Language': activeLocale() } });
    if (!res.ok) return null;
    const item: NominatimItem = await res.json();
    const name = extractName(item);
    if (!name) return null;
    const city = extractCity(item);
    const country = (item.address?.country || '').trim();
    return {
      name,
      city,
      country,
      countryCode: extractCountryCode(item),
      label: [name, city, country].filter(Boolean).join(' · '),
      latitude,
      longitude,
    };
  } catch {
    return null;
  }
}

export interface CitySuggestion {
  // `name` é o que vira chip / é salvo na campanha — precisa bater com o
  // `city` do usuário no backend (match por igualdade de nome, case-insensitive).
  name: string;
  state: string;
  country: string;
  // Ver `NeighborhoodSuggestion.countryCode` — mesmo propósito.
  countryCode: string;
  // Rótulo exibido no dropdown: "Cidade · Estado · País".
  label: string;
  latitude: number;
  longitude: number;
}

function extractState(item: NominatimItem): string {
  return (item.address?.state || '').trim();
}

/**
 * Busca cidades que casem com `query` (usado pelos escopos "cidade toda" e
 * "várias cidades" da segmentação de anúncios — ver CityPicker). Mesma fonte
 * e mesmo espírito de `searchNeighborhoods`, extraindo o nível de cidade em
 * vez de bairro. Deduplica por nome+estado.
 */
export async function searchCities(
  query: string,
  coords?: Coords | null,
): Promise<CitySuggestion[]> {
  const q = query.trim();
  if (q.length < 2) return [];

  const seen = new Set<string>();
  const out: CitySuggestion[] = [];
  const push = (s: Omit<CitySuggestion, 'label'>) => {
    const dedupeKey = `${s.name.toLowerCase()}|${s.state.toLowerCase()}`;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    out.push({ ...s, label: [s.name, s.state, s.country].filter(Boolean).join(' · ') });
  };

  try {
    for (const f of await photonSearch(q, ['city'], coords)) {
      const p = f.properties;
      push({
        name: p.name!.trim(),
        state: (p.state || '').trim(),
        country: (p.country || '').trim(),
        countryCode: (p.countrycode || '').toLowerCase(),
        latitude: f.geometry.coordinates[1],
        longitude: f.geometry.coordinates[0],
      });
    }
  } catch {
    // cai pro Nominatim abaixo
  }

  if (out.length === 0) {
    try {
      for (const item of await nominatimSearch(q)) {
        const name = extractCity(item);
        if (!name) continue;
        push({
          name,
          state: extractState(item),
          country: (item.address?.country || '').trim(),
          countryCode: extractCountryCode(item),
          latitude: parseFloat(item.lat),
          longitude: parseFloat(item.lon),
        });
      }
    } catch {
      return [];
    }
  }

  return sortByDistance(out, coords).slice(0, 6);
}

/**
 * Cidade de um ponto do mapa, via Nominatim `/reverse` — lado "clicar no
 * mapa" da seleção de cidades, par de `searchCities`. `zoom=10` pede o nível
 * de detalhe de cidade (par de `zoom=16`/bairro em `reverseNeighborhood`).
 * Devolve `null` quando o ponto não tem cidade identificável (mar, zona rural
 * sem município próximo...).
 */
export async function reverseCity(
  latitude: number,
  longitude: number,
): Promise<CitySuggestion | null> {
  try {
    const url =
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=10&lat=${latitude}&lon=${longitude}`;
    const res = await fetch(url, { headers: { 'Accept-Language': activeLocale() } });
    if (!res.ok) return null;
    const item: NominatimItem = await res.json();
    const name = extractCity(item);
    if (!name) return null;
    const state = extractState(item);
    const country = (item.address?.country || '').trim();
    return {
      name,
      state,
      country,
      countryCode: extractCountryCode(item),
      label: [name, state, country].filter(Boolean).join(' · '),
      latitude,
      longitude,
    };
  } catch {
    return null;
  }
}
