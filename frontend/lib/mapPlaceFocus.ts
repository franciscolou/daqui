// Passagem de um lugar (bairro/distrito/cidade) do painel de bairros pra tela
// do mapa — "Ver eventos em X". O contorno não cabe numa URL (uma cidade tem
// dezenas de KB), então fica aqui na memória e a rota leva só o id:
// `/(tabs)/map?place=<id>&mode=events`. Recarregar a página perde o lugar
// (a rota sozinha não basta) e o mapa abre normal — aceitável.

export interface MapPlaceFocus {
  id: string;
  name: string;
  polygons: number[][][][]; // MultiPolygon GeoJSON ([lng, lat])
  bbox: [number, number, number, number]; // [west, south, east, north]
}

const places = new Map<string, MapPlaceFocus>();
let seq = 0;

export function putMapPlaceFocus(place: Omit<MapPlaceFocus, 'id'>): string {
  const id = String(++seq);
  places.clear(); // só o último interessa
  places.set(id, { ...place, id });
  return id;
}

// Leitura sem consumir: a tela do mapa pode renderizar mais de uma vez
// (StrictMode) com o mesmo parâmetro.
export function getMapPlaceFocus(id: string | undefined): MapPlaceFocus | null {
  return (id && places.get(id)) || null;
}

export function bboxOfPolygons(polygons: number[][][][]): [number, number, number, number] {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  polygons.forEach((poly) => poly[0]?.forEach(([x, y]) => {
    if (x < w) w = x;
    if (x > e) e = x;
    if (y < s) s = y;
    if (y > n) n = y;
  }));
  return [w, s, e, n];
}
