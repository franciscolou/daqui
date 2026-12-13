// Gera o documento do mapa vetorial MapLibre. O mesmo HTML roda no iframe
// (web) e no WebView (Android/iOS), sem API key e com dados OpenStreetMap.

import {
  AD_ART_ROTATION_PERIOD_S,
  MAP_CLUSTER_RADIUS_PX,
  MAP_CLUSTER_MAX_ZOOM,
  MAP_ORBIT_DEGREES_PER_SECOND,
  MAP_PIN_APPEAR_FROM_SCALE,
  MAP_PIN_APPEAR_MS,
  MAP_PIN_GROW_MS,
  MAP_PIN_HOVER_SCALE,
  MAP_POPUP_GROW_MS,
  MAP_ORBIT_PITCH,
  MAP_ORBIT_RESET_MS,
  MIN_PIN_SCALE,
  NEIGHBORHOOD_MAP_ROAD_OPACITY,
  STACK_THRESHOLD,
} from '../constants/config';

export interface MapMarker {
  id: string;
  latitude: number;
  longitude: number;
  color: string;
  title: string;
  description?: string;
  authorName?: string;
  authorAvatar?: string;
  imageUrl?: string;
  createdAt?: string;
  maxAgeDays?: number;
  // Evento: bloco com ícones abaixo da descrição (local, dia, horário, +N
  // dias, tipos) — mesmas informações do EventPlaceCard do post. Textos já
  // formatados/traduzidos pelo app.
  event?: {
    accent: string;
    place?: string;
    day: string;
    time?: string;
    allDay?: boolean;
    moreDays?: string;
    types?: { name: string; color: string }[];
    going?: string; // "12 vão" — só quem confirmou "Vou"; ausente quando 0
  };
}

// Área desenhada como polígono (ex.: limites de bairro, ver app/neighborhoods).
// `intensity` (0–1) escala a opacidade do preenchimento — mapa de calor da
// métrica escolhida; `label` é a linha extra embaixo do nome. `kind: 'city'`
// = contorno de município (zoom distante): rótulo já aparece de longe e o
// contorno é mais fino. `kind: 'outline'` = só a linha do município por
// baixo das subdivisões dele (sem preenchimento, rótulo nem toque) — se elas
// não cobrem tudo, o limite da cidade continua visível. `kind: 'district'`
// = subdivisão grande (distrito): igual a um bairro, mas com rótulo já no
// zoom de município. `kind: 'state'` = estado inteiro (zoom de país), como
// um município, com rótulo desde o zoom mais distante.
export interface MapArea {
  id: string;
  kind?: 'state' | 'city' | 'outline' | 'district';
  name: string;
  polygons: number[][][][]; // MultiPolygon GeoJSON ([lng, lat])
  center: [number, number]; // [lng, lat], onde fica o rótulo
  bbox: [number, number, number, number]; // [west, south, east, north]
  color: string;
  intensity: number;
  label?: string;
}

// Destaque do lugar escolhido (painel de bairros: bairro/distrito/cidade/
// estado): contorno grosso com halo, por cima das áreas e abaixo dos
// rótulos — independe de qual área está desenhada (cidade aberta em bairros
// não tem mais o polígono dela entre as áreas; estado nem é área).
export interface MapHighlight {
  polygons: number[][][][]; // MultiPolygon GeoJSON ([lng, lat])
  color: string;
}

export interface LeafletHtmlOptions {
  center: { latitude: number; longitude: number };
  zoom?: number;
  markers?: MapMarker[];
  interactive?: boolean;
  focusId?: string;
  pickable?: boolean;
  pickedLocation?: { latitude: number; longitude: number } | null;
  appearance?: 'light' | 'dark';
  // Texto do rodapé do balão do pin (padrão: "Toque para ver o post →").
  cardHint?: string;
  areas?: MapArea[];
  selectedAreaId?: string | null;
  highlight?: MapHighlight | null;
  // Vias quase apagadas (cinza neutro, opacidade baixa) — pra telas em que o
  // protagonista são outras linhas por cima (contornos de bairro).
  mutedRoads?: boolean;
  // Câmera inicial além de centro/zoom — reabrir o mapa como estava (ex.:
  // trocar o tema remonta o mapa): inclinação, giro e se seguia em órbita.
  pitch?: number;
  bearing?: number;
  orbit?: boolean;
  // Toque duplo numa parte sem pin/pilha/círculo avisa o app (LeafletMap:
  // `onDoubleTap`) em vez de dar zoom — no celular, abre o mapa em tela cheia.
  doubleTap?: boolean;
  // Touch: o 1º toque no pin já seleciona (manda o id, sem balão) — a tela
  // cheia do celular mostra o post no painel de baixo, não num balão.
  tapSelects?: boolean;
  // Sem os botões de zoom (+/−) — tela cheia limpa do celular.
  hideControls?: boolean;
  // Os pins do HTML inicial já aparecem prontos, sem surgir crescendo — o
  // mapa da tela cheia, que entra no lugar do da página (já com os pins).
  stillPins?: boolean;
  // Cena decorativa (topo de "Anuncie no Daqui"): mapa recolorido em verde,
  // sem rótulos, prédios 3D, câmera balançando devagar, pin laranja preso ao
  // centro e câmera inclinada dando uma volta inteira, bem devagar — ver applyScene.
  scene?: MapScene | null;
}

export interface MapScene {
  // Desloca o centro (onde fica o pin) pra fora de onde vai o texto, em
  // fração da largura/altura do mapa.
  padLeft?: number;
  padBottom?: number;
  // Sem movimento (preferência de movimento reduzido).
  still?: boolean;
}

// Câmera atual, mandada a cada parada (e, em órbita, de tempos em tempos) —
// ver LeafletMap: prop `onCameraChange`.
export interface MapCamera {
  latitude: number;
  longitude: number;
  zoom: number;
  pitch: number;
  bearing: number;
  orbiting: boolean;
}

export interface MapBounds {
  south: number;
  north: number;
  west: number;
  east: number;
  // Zoom atual — usado pra reabrir o mapa no mesmo enquadramento ao alternar
  // entre a visão normal e a tela cheia (ver (tabs)/map.tsx).
  zoom?: number;
}

// Comando "voar até" (ver LeafletMap: prop `flyTo`). `nonce` muda a cada
// pedido, pra repetir o mesmo destino também disparar o movimento.
export interface MapFlyTo {
  latitude: number;
  longitude: number;
  zoom?: number;
  // Pin a destacar ao chegar (abre o balão dele) — pode ainda nem estar no
  // mapa: chega no próximo lote de pins, buscado pelo novo recorte.
  id?: string;
  // Chega inclinado e fica girando devagar em volta do pin até a seleção
  // acabar (prop `orbiting` do LeafletMap) ou o usuário rolar a roda.
  orbit?: boolean;
  // Enquadra esta caixa ([west, south, east, north]) em vez de voar pro
  // ponto — ex.: resultado da busca do painel de bairros.
  bbox?: [number, number, number, number];
  // Faixa de baixo coberta (px) — painel da tela cheia do celular: o pin
  // pousa no meio do que sobra visível, e a órbita gira em volta dele ali.
  bottomInset?: number;
  // Pula sem animar (o mapa da página, escondido sob a tela cheia, alcança
  // a câmera dela antes do caminho de volta).
  instant?: boolean;
  nonce: number;
}

// Comando "selecionar área" (ver LeafletMap: prop `selectArea`). `nonce`
// muda a cada pedido, pra repetir a mesma área também reenquadrar.
export interface MapSelectArea {
  id: string | null;
  fit?: boolean;
  nonce: number;
}

export const MAP_MESSAGE_TYPE = 'daqui-map';
export const SET_MARKERS_MESSAGE_TYPE = 'daqui-map-set-markers';
export const FLY_TO_MESSAGE_TYPE = 'daqui-map-fly-to';
export const SET_ORBIT_MESSAGE_TYPE = 'daqui-map-set-orbit';
// Fundo do mapa antes dos tiles (claro/escuro) — também o "mapa ainda vazio"
// da transição pra tela cheia (components/MapExpandTransition).
export const MAP_PAGE_BG = { light: '#EDF5EF', dark: '#0B1220' } as const;
export const SET_PINS_LOADING_MESSAGE_TYPE = 'daqui-map-set-pins-loading';
export const SET_AREAS_MESSAGE_TYPE = 'daqui-map-set-areas';
export const SELECT_AREA_MESSAGE_TYPE = 'daqui-map-select-area';
export const SET_HIGHLIGHT_MESSAGE_TYPE = 'daqui-map-set-highlight';
export const SET_APPEARANCE_MESSAGE_TYPE = 'daqui-map-set-appearance';

export function buildLeafletHtml(opts: LeafletHtmlOptions): string {
  const {
    center,
    zoom = 15,
    markers = [],
    interactive = true,
    focusId = null,
    pickable = false,
    pickedLocation = null,
    appearance = 'light',
    cardHint = 'Toque para ver o post →',
    areas = [],
    selectedAreaId = null,
    highlight = null,
    mutedRoads = false,
    pitch = 0,
    bearing = 0,
    orbit = false,
    doubleTap = false,
    tapSelects = false,
    hideControls = false,
    stillPins = false,
    scene = null,
  } = opts;
  const data = JSON.stringify({
    center: [center.longitude, center.latitude],
    zoom,
    markers,
    interactive,
    focusId,
    pickable,
    pickedLocation,
    appearance,
    cardHint,
    areas,
    selectedAreaId,
    highlight,
    mutedRoads,
    pitch,
    bearing,
    orbit,
    doubleTap,
    tapSelects,
    hideControls,
    stillPins,
    scene,
  });

  return `<!DOCTYPE html>
<html data-theme="${appearance}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/maplibre-gl@5.6.0/dist/maplibre-gl.css" />
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400;12..96,600;12..96,700;12..96,800&display=swap" />
<style>
  :root {
    --surface: #FFFFFF;
    --text: #0F172A;
    --muted: #475569;
    --border: #DCE7DF;
    --green: #15803D;
    --shadow: rgba(15,23,42,.16);
    /* "Liquid glass" do balão — mesmos valores de constants/Colors.ts (glass). */
    --glass-fill: rgba(255,255,255,.58);
    --glass-border: rgba(255,255,255,.75);
    --glass-highlight: rgba(255,255,255,.95);
    --glass-sheen: rgba(255,255,255,.55);
    /* Contorno da cauda: o aro branco do balão some sobre o mapa claro (o
       balão se destaca pela sombra, que a cauda recortada não tem). */
    --glass-tip-edge: rgba(15,23,42,.22);
    --glass-tip-fill: rgba(250,252,251,.94);
    --page-bg: ${MAP_PAGE_BG.light};
    --ctrl-icon-filter: none;
    --attrib-bg: rgba(255,255,255,.88);
  }
  /* Tema escuro: trocado no lugar (data-theme no <html>, ver daquiSetAppearance). */
  :root[data-theme="dark"] {
    --surface: #111A2E;
    --text: #F1F5F9;
    --muted: #9FB0C3;
    --border: #2D3B55;
    --green: #4ADE80;
    --shadow: rgba(0,0,0,.48);
    --glass-fill: rgba(22,32,54,.56);
    --glass-border: rgba(255,255,255,.16);
    --glass-highlight: rgba(255,255,255,.22);
    --glass-sheen: rgba(255,255,255,.14);
    --glass-tip-edge: rgba(255,255,255,.28);
    --glass-tip-fill: rgba(24,34,56,.94);
    --page-bg: ${MAP_PAGE_BG.dark};
    --ctrl-icon-filter: invert(1) brightness(1.35);
    --attrib-bg: rgba(11,18,32,.86);
  }
  html, body, #map { height: 100%; width: 100%; margin: 0; background: var(--page-bg); font-family: "Bricolage Grotesque", system-ui, sans-serif; }
  .maplibregl-popup { z-index: 5; }
  .maplibregl-popup-content {
    position: relative; padding: 0; width: 224px; cursor: pointer; overflow: hidden;
    border: 1px solid var(--glass-border); border-radius: 16px;
    background: var(--glass-fill);
    -webkit-backdrop-filter: blur(18px) saturate(180%); backdrop-filter: blur(18px) saturate(180%);
    box-shadow: 0 18px 40px var(--shadow), inset 0 1px 0 var(--glass-highlight);
  }
  /* Reflexo diagonal do vidro, por cima da foto e do texto. */
  .maplibregl-popup-content::after {
    content: ''; position: absolute; inset: 0; pointer-events: none; border-radius: inherit;
    background: linear-gradient(140deg, var(--glass-sheen) 0%, transparent 45%);
  }
  /* Brilho especular que segue o cursor (--gx/--gy, ver showPinPopup) e
     "gel" ao pressionar: cresce e volta com overshoot. */
  .maplibregl-popup-content::before {
    content: ''; position: absolute; inset: 0; pointer-events: none; border-radius: inherit; z-index: 1;
    opacity: 0; transition: opacity .25s ease; mix-blend-mode: soft-light;
    background: radial-gradient(160px circle at var(--gx, 50%) var(--gy, 0%), rgba(255,255,255,.8), transparent 70%);
  }
  .maplibregl-popup-content:hover::before { opacity: 1; }
  .maplibregl-popup-content { transition: scale .45s cubic-bezier(.34,1.56,.64,1); }
  .maplibregl-popup-content:active { scale: 1.035 .985; transition-duration: .12s; }
  /* Arrastando o mapa por cima do balão (toque, ver dragPopupPansMap): sem o gel. */
  .daqui-pop-dragging .maplibregl-popup-content { scale: 1; }
  /* Fechar: só o ícone num círculo discreto, sem hover (o brilho/gel do
     balão não passam pra ele). */
  .daqui-pop-close {
    position: absolute; top: 7px; right: 7px; z-index: 3; width: 22px; height: 22px; padding: 0;
    border: none; border-radius: 50%; cursor: pointer; display: flex; align-items: center; justify-content: center;
    background: rgba(15,23,42,.38); color: #fff; -webkit-tap-highlight-color: transparent;
  }
  .daqui-pop-close svg { width: 12px; height: 12px; display: block; }
  .daqui-pop-noimg .daqui-card-title { padding-right: 22px; }
  /* Surge crescendo de dentro do pin (transform-origin = cabeça do pin, ver
     placePopup), rápido. A escala fica num miolo (.daqui-pop-body: conteúdo +
     cauda), não no container: o "scale" do container compõe com o translate
     que o MapLibre põe nele e escalava também a posição — o balão vinha
     voando do canto do mapa. Sem opacidade: opacity/filter num ancestral
     vira a "raiz" do backdrop-filter e o vidro deixaria de desfocar o mapa. */
  .daqui-pop-body { position: relative; }
  .daqui-pop-body.daqui-pop { animation: daqui-grow ${MAP_POPUP_GROW_MS}ms cubic-bezier(.2,.9,.35,1.12); }
  @keyframes daqui-grow {
    from { scale: .04; }
    to { scale: 1; }
  }
  @media (prefers-reduced-motion: reduce) { .daqui-pop-body.daqui-pop { animation: none; } }
  /* A seta do MapLibre é um triângulo de borda sólida e não acompanha o
     balão deslocado pra caber na tela — a cauda é nossa (.daqui-tip, ver
     placePopup): um triângulo SVG desenhado apontando pra esquerda e girado
     pro lado certo em volta do centro da base. Sem backdrop-filter (com o
     recorte/rotação ele não pintava): cor quase opaca do vidro, contorno só
     nos dois lados de fora, e a base entra 1px no balão pra cobrir o aro. */
  .maplibregl-popup-tip { display: none; }
  .daqui-tip { position: absolute; width: 13px; height: 22px; pointer-events: none; transform-origin: 12px 11px; }
  .daqui-tip svg { display: block; overflow: visible; }
  .daqui-tip-right { rotate: 180deg; }
  .daqui-tip-top { rotate: 90deg; }
  .daqui-tip-bottom { rotate: -90deg; }
  .daqui-card-img { width: 100%; height: 104px; object-fit: cover; display: block; background: var(--border); }
  .daqui-card-body { padding: 12px 14px; }
  .daqui-card-title { font-size: 14px; font-weight: 700; color: var(--text); line-height: 1.3; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .daqui-card-desc { font-size: 12px; color: var(--muted); margin-top: 4px; line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .daqui-card-author { display: flex; align-items: center; gap: 6px; margin-top: 9px; }
  .daqui-card-avatar { width: 20px; height: 20px; border-radius: 50%; object-fit: cover; background: var(--border); }
  .daqui-card-name { font-size: 12px; font-weight: 600; color: var(--muted); }
  /* Bloco do evento (mesmas informações/ícones do EventPlaceCard do post). */
  .daqui-ev { margin-top: 10px; padding: 9px 10px; border-radius: 12px; border: 1px solid; display: flex; flex-direction: column; gap: 6px; }
  .daqui-ev-place { display: flex; align-items: flex-start; gap: 6px; font-size: 12.5px; font-weight: 700; color: var(--text); line-height: 1.3; }
  .daqui-ev-place span { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .daqui-ev-when { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; font-size: 11.5px; font-weight: 600; color: var(--muted); }
  .daqui-ev-part { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
  .daqui-ev-more { font-size: 11px; font-weight: 700; padding: 1px 6px; border-radius: 8px; }
  .daqui-ev-types { display: flex; flex-wrap: wrap; gap: 4px; }
  .daqui-ev-type { font-size: 10.5px; font-weight: 700; padding: 2px 7px; border-radius: 8px; }
  .daqui-ico { width: 13px; height: 13px; flex-shrink: 0; }
  .daqui-ev-place .daqui-ico { width: 14px; height: 14px; margin-top: 1px; }
  .daqui-card-hint { font-size: 11px; font-weight: 700; color: var(--green); margin-top: 9px; display: flex; align-items: center; gap: 3px; }
  .maplibregl-ctrl-group { background: var(--surface); border: 1px solid var(--border); box-shadow: 0 2px 8px var(--shadow); }
  .maplibregl-ctrl-group button + button { border-top-color: var(--border); }
  .maplibregl-ctrl button .maplibregl-ctrl-icon { filter: var(--ctrl-icon-filter); }
  .maplibregl-ctrl-attrib { background: var(--attrib-bg) !important; color: var(--muted); }
  /* Cena decorativa: créditos discretos, em branco translúcido, no topo. */
  .daqui-scene .maplibregl-ctrl-attrib { background: transparent !important; font-size: 9px; }
  .daqui-scene .maplibregl-ctrl-attrib, .daqui-scene .maplibregl-ctrl-attrib a { color: rgba(255,255,255,0.45) !important; }
  .maplibregl-ctrl-attrib a { color: var(--green); }
  /* O compacto do MapLibre é um <details> nativo: uma vez tocado ele fica aberto pra sempre
     (nada fecha sozinho), cobrindo o mapa com o texto todo. Troca pra hover/foco: some assim
     que o mouse sai ou o foco muda, sempre volta a ser só o ícone "i". */
  .maplibregl-ctrl-attrib.maplibregl-compact .maplibregl-ctrl-attrib-inner { display: none !important; }
  .maplibregl-ctrl-attrib.maplibregl-compact:hover .maplibregl-ctrl-attrib-inner,
  .maplibregl-ctrl-attrib.maplibregl-compact:focus-within .maplibregl-ctrl-attrib-inner { display: block !important; }
  .daqui-pick-pin { width: 24px; height: 24px; border-radius: 50% 50% 50% 0; transform: rotate(-45deg); background: #16A34A; border: 3px solid #fff; box-shadow: 0 3px 8px rgba(0,0,0,.35); }
</style>
</head>
<body>
<div id="map"></div>
<script src="https://cdn.jsdelivr.net/npm/maplibre-gl@5.6.0/dist/maplibre-gl.js"></script>
<script src="https://cdn.jsdelivr.net/npm/supercluster@8.0.1/dist/supercluster.min.js"></script>
<script>
  var CFG = ${data};
  var markerById = {};
  var hoverPopup = null;
  var pickMarker = null;
  // Pin "ativo": tem o balão aberto e fica no tamanho normal (ignora o
  // encolhimento por idade) — no mouse é o pin em hover, no touch é o pin
  // tocado (ver IS_TOUCH mais abaixo).
  var activePinId = null;
  // Pointer grosso (dedo) = trata como touch: mostra o balão ao tocar em vez
  // de ao passar o mouse, e só navega num segundo toque (no pin ou no balão).
  var IS_TOUCH = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);

  function post(payload) {
    payload.type = '${MAP_MESSAGE_TYPE}';
    var msg = JSON.stringify(payload);
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(msg);
    else if (window.parent) window.parent.postMessage(msg, '*');
  }
  function sendBounds() {
    // Girando em órbita o recorte muda a cada quadro, mas é o mesmo lugar —
    // manda uma vez só quando a câmera para (ver stopOrbit).
    postCamera();
    if (orbitFrame) return;
    var b = map.getBounds();
    post({ bounds: { south: b.getSouth(), north: b.getNorth(), west: b.getWest(), east: b.getEast(), zoom: map.getZoom() } });
  }
  function postCamera() {
    var c = map.getCenter();
    post({ camera: {
      latitude: c.lat, longitude: c.lng, zoom: map.getZoom(),
      pitch: map.getPitch(), bearing: map.getBearing(), orbiting: !!orbitFrame,
    } });
  }
  // Nunca encolhe abaixo de MIN_PIN_SCALE do tamanho normal (ver
  // constants/config.ts) — perto disso o pin vira um pontinho difícil de
  // ver/tocar, então a "quase expiração" já basta pra sinalizar (não
  // precisa chegar a quase sumir).
  var MIN_PIN_SCALE = ${MIN_PIN_SCALE};
  // Pin ativo cresce até MAP_PIN_HOVER_SCALE; o que deixa de ser ativo volta
  // ao tamanho dele. icon-size é layout (não anima por transição), então a
  // animação é nossa: um tween curto que re-manda o source a cada quadro
  // (ver animatePin) — pinAnim guarda os que estão no meio do caminho.
  var PIN_HOVER_SCALE = ${MAP_PIN_HOVER_SCALE};
  var pinAnim = {};
  // Um laço de animação só pra tudo que re-manda o source a cada quadro
  // (pin crescendo no hover, entrada dos pins novos):
  // um setData por quadro, não um por animação.
  var animFrame = null;
  function animating() {
    return Object.keys(pinAnim).length || Object.keys(appearAnim).length;
  }
  function scheduleAnim() {
    if (!animFrame && animating()) animFrame = requestAnimationFrame(animTick);
  }
  function animTick() {
    var now = performance.now();
    Object.keys(pinAnim).forEach(function (id) {
      if (now - pinAnim[id].start >= ${MAP_PIN_GROW_MS}) delete pinAnim[id];
    });
    var source = map.getSource('daqui-markers');
    if (source) source.setData(geojson(CFG.markers));
    // A entrada é limpa depois de desenhar o último quadro (valor final).
    Object.keys(appearAnim).forEach(function (id) { if (now - appearAnim[id] >= ${MAP_PIN_APPEAR_MS}) delete appearAnim[id]; });
    animFrame = null;
    scheduleAnim();
  }

  // Entrada: pin que o mapa nunca tinha recebido surge crescendo, com fade.
  // Só os que chegam de fato (página nova, filtro) — pin que já estava aqui e
  // só estava dentro de um círculo, ou fora da tela, não anima de novo.
  var seenIds = {};
  var appearAnim = {};  // id do pin → início
  function markAppearing(markers) {
    var now = performance.now();
    var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    (markers || []).forEach(function (m) {
      var id = String(m.id);
      if (seenIds[id]) return;
      seenIds[id] = true;
      if (!reduce) appearAnim[id] = now;
    });
    scheduleAnim();
  }
  // 0 → 1 (ease-out) durante a entrada; 1 fora dela.
  function appearOf(id) {
    var start = appearAnim[id];
    if (start === undefined) return 1;
    var t = Math.min(1, (performance.now() - start) / ${MAP_PIN_APPEAR_MS});
    return 1 - Math.pow(1 - t, 3);
  }
  function appearScale(a) { return ${MAP_PIN_APPEAR_FROM_SCALE} + (1 - ${MAP_PIN_APPEAR_FROM_SCALE}) * a; }
  function targetPinScale(m) {
    return String(m.id) === activePinId ? PIN_HOVER_SCALE : pinScale(m);
  }
  function shownPinScale(m) {
    var a = pinAnim[String(m.id)];
    if (!a) return targetPinScale(m);
    var t = Math.min(1, (performance.now() - a.start) / ${MAP_PIN_GROW_MS});
    var eased = 1 - Math.pow(1 - t, 3);
    return a.from + (a.to - a.from) * eased;
  }
  function animatePin(id, wasActive) {
    var m = markerById[id]; if (!m) return;
    var from = pinAnim[id] ? shownPinScale(m) : (wasActive ? PIN_HOVER_SCALE : pinScale(m));
    var to = targetPinScale(m);
    if (Math.abs(from - to) < 0.001 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { delete pinAnim[id]; return; }
    pinAnim[id] = { from: from, to: to, start: performance.now() };
    scheduleAnim();
  }
  function pinScale(m) {
    if (!m.maxAgeDays || !m.createdAt) return 1;
    var age = (Date.now() - new Date(m.createdAt).getTime()) / 86400000;
    var ratio = Math.min(1, Math.max(0, age / m.maxAgeDays));
    return 1 - (1 - MIN_PIN_SCALE) * ratio;
  }

  // Pins muito próximos (mesmo endereço/POI, por exemplo) colidiriam e
  // ficariam ilegíveis. Agrupa por proximidade geográfica (algoritmo simples:
  // O(n²), de sobra pra dezenas/poucas centenas de pins por viewport) e
  // decide como representar cada grupo — ver features() abaixo.
  var NEARBY_METERS = 12; // abaixo disso, dois pins "colidem"
  var FAN_METERS = 6; // raio do leque quando poucos pins colidem
  var STACK_THRESHOLD = ${STACK_THRESHOLD}; // acima disso, vira símbolo de pilha em vez de leque (ver constants/config.ts)
  function metersToDegrees(meters, lat) {
    return {
      lat: meters / 111320,
      lng: meters / (111320 * Math.cos((lat * Math.PI) / 180) || 1),
    };
  }
  function groupMarkers(markers) {
    var groups = [];
    var used = new Array(markers.length).fill(false);
    for (var i = 0; i < markers.length; i++) {
      if (used[i]) continue;
      var group = [markers[i]];
      used[i] = true;
      var deg = metersToDegrees(NEARBY_METERS, markers[i].latitude);
      for (var j = i + 1; j < markers.length; j++) {
        if (used[j]) continue;
        if (Math.abs(markers[j].latitude - markers[i].latitude) <= deg.lat &&
            Math.abs(markers[j].longitude - markers[i].longitude) <= deg.lng) {
          group.push(markers[j]);
          used[j] = true;
        }
      }
      groups.push(group);
    }
    return groups;
  }
  function groupCentroid(group) {
    var lat = 0, lng = 0;
    group.forEach(function (m) { lat += m.latitude; lng += m.longitude; });
    return { latitude: lat / group.length, longitude: lng / group.length };
  }

  function features(markers) {
    markerById = {};
    var out = [];
    groupMarkers(markers || []).forEach(function (group) {
      group.forEach(function (m) { markerById[String(m.id)] = m; });
      // Grupo grande demais pro leque de pins individuais couber: vira um
      // símbolo de "pilha" só — ao tocar, a tela do mapa lista os posts
      // agrupados em vez de abrir um deles direto (ver daqui-stacks abaixo).
      if (group.length > STACK_THRESHOLD) {
        var centroid = groupCentroid(group);
        var ids = group.map(function (m) { return String(m.id); });
        // Entrada: a pilha só "surge" se todos os pins dela são novos.
        var stackFade = Math.max.apply(null, ids.map(appearOf));
        out.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [centroid.longitude, centroid.latitude] },
          properties: {
            kind: 'stack', id: 'stack-' + ids.join('-'), color: group[0].color,
            count: group.length, ids: JSON.stringify(ids),
            fade: stackFade, grow: appearScale(stackFade),
          },
        });
        return;
      }
      // Poucos pins colidindo: espalha num pequeno leque ao redor do centro
      // do grupo (offset geográfico — na direção "disponível" de cada um,
      // repartida em ângulos iguais). Cada um continua um pin individual
      // normal, só a coordenada de desenho muda.
      var fanDeg = group.length > 1 ? metersToDegrees(FAN_METERS, group[0].latitude) : null;
      group.forEach(function (m, idx) {
        var lat = m.latitude, lng = m.longitude;
        if (fanDeg) {
          var angle = (2 * Math.PI * idx) / group.length;
          lat += Math.sin(angle) * fanDeg.lat;
          lng += Math.cos(angle) * fanDeg.lng;
        }
        // Enquanto ativo (hover no mouse, ou tocado no touch), ignora o
        // encolhimento por idade — mesmo efeito do :hover do pin em CSS na
        // versão Leaflet antiga. icon-size é layout (não paint), então
        // feature-state não é uma opção aqui (só funciona em paint
        // properties); a saída mais simples é recalcular o scale desse
        // marker e re-mandar pro source via setData (ver setActivePin).
        var a = appearOf(String(m.id));
        var scale = shownPinScale(m) * appearScale(a);
        out.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [lng, lat] },
          properties: { kind: 'pin', id: String(m.id), color: m.color, scale: scale, fade: a },
        });
      });
    });
    return out;
  }
  function geojson(markers) {
    return { type: 'FeatureCollection', features: clusterize(features(markers || [])) };
  }

  // ── Círculos com contagem ─────────────────────────────────────────────
  // O supercluster — o mesmo algoritmo do cluster nativo do MapLibre
  // (agrupa por proximidade, hierárquico: cada círculo de um zoom é a soma dos
  // do zoom de cima, e sabe em que zoom se abre). Chamado direto em vez de
  // pelo source com cluster: true porque o hover/entrada dos pins re-manda o
  // source a cada quadro, e o nativo reagruparia a cada um. Assim o índice só
  // é refeito quando o conjunto de pins muda E a carga terminou
  // (CFG.pinsLoading, ver daquiSetPinsLoading): com as páginas chegando, os
  // círculos ficam como estavam e os pins novos que cairiam em círculo
  // esperam — os círculos mudam uma vez só, já com o número final. Acima de
  // CLUSTER_MAX_ZOOM, só pins (chegando página a página, como sempre).
  var CLUSTER_RADIUS = ${MAP_CLUSTER_RADIUS_PX};
  var CLUSTER_MAX_ZOOM = ${MAP_CLUSTER_MAX_ZOOM};
  var clusterIndex = null;     // Supercluster montado
  var clusterIndexKey = null;  // conjunto de pins com que foi montado
  var clusterIndexed = {};     // id → true dos pins dentro do índice
  var clusterState = { key: null, zoom: null, out: null, memberOf: {} };
  function clusterZoom() {
    if (typeof map === 'undefined' || !map) return null;
    var z = Math.floor(map.getZoom());
    return z > CLUSTER_MAX_ZOOM ? null : z;
  }
  function weightOf(f) { return f.properties.kind === 'stack' ? f.properties.count : 1; }
  function featsKey(feats) {
    return feats.map(function (f) { var c = f.geometry.coordinates; return f.properties.id + '@' + c[0] + ',' + c[1]; }).join(';');
  }
  function rebuildClusterIndex(feats, key) {
    if (typeof Supercluster === 'undefined') { clusterIndex = null; return; }
    clusterIndex = new Supercluster({
      radius: CLUSTER_RADIUS, maxZoom: CLUSTER_MAX_ZOOM, minPoints: 2, extent: 512,
      map: function (p) { return { w: p.w }; },
      reduce: function (acc, p) { acc.w += p.w; },
    });
    clusterIndex.load(feats.map(function (f) {
      return { type: 'Feature', geometry: f.geometry, properties: { id: f.properties.id, w: weightOf(f) } };
    }));
    clusterIndexKey = key;
    clusterIndexed = {};
    feats.forEach(function (f) { clusterIndexed[f.properties.id] = true; });
    clusterState.key = null;
  }
  function abbreviate(n) { return n >= 1000 ? (Math.round(n / 100) / 10) + 'k' : String(n); }
  function clusterize(feats) {
    var z = clusterZoom();
    if (z === null) { clusterState = { key: null, zoom: null, out: null, memberOf: {} }; return feats; }
    var key = featsKey(feats);
    // Conjunto novo: refaz o índice — só fora de carga (ou se ainda não há
    // nenhum: o mapa abriu já no zoom de círculos).
    if (key !== clusterIndexKey && (!CFG.pinsLoading || !clusterIndex)) rebuildClusterIndex(feats, key);
    if (!clusterIndex) return feats;
    // Círculos deste zoom (cache: o laço de animação chama isto a cada quadro).
    if (clusterState.key !== clusterIndexKey || clusterState.zoom !== z) {
      var memberOf = {};
      var out = [];
      clusterIndex.getClusters([-180, -85, 180, 85], z).forEach(function (c) {
        var p = c.properties;
        if (!p.cluster) return;
        var id = 'c' + p.cluster_id;
        clusterIndex.getLeaves(p.cluster_id, Infinity).forEach(function (l) { memberOf[l.properties.id] = id; });
        out.push({
          type: 'Feature',
          geometry: c.geometry,
          properties: {
            kind: 'cluster', id: id, count: p.w, label: abbreviate(p.w), fade: 1, grow: 1,
            expand: Math.min(clusterIndex.getClusterExpansionZoom(p.cluster_id), CLUSTER_MAX_ZOOM + 1),
          },
        });
      });
      clusterState = { key: clusterIndexKey, zoom: z, out: out, memberOf: memberOf };
    }
    // Pins soltos: os do índice que não estão em círculo, com o estado atual
    // (hover/entrada); os que chegaram durante a carga esperam o fim dela.
    var loose = feats.filter(function (f) {
      var id = f.properties.id;
      return clusterIndexed[id] && !clusterState.memberOf[id];
    });
    return loose.concat(clusterState.out);
  }
  function addText(parent, className, text) {
    var el = document.createElement('div');
    el.className = className;
    el.textContent = text || '';
    parent.appendChild(el);
  }
  // Ícones (traço/forma dos Ionicons usados no app: location, calendar-outline,
  // time-outline, sunny-outline), desenhados à mão — o mapa é HTML puro.
  var ICONS = {
    place: '<path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" fill="currentColor"/>',
    day: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3.5 9.5h17M8 3v4M16 3v4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    time: '<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 7.5V12l3 2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    going: '<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8.2 12.3l2.6 2.6 5-5.3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    allDay: '<circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  };
  function icon(name, color) {
    var span = document.createElement('span');
    span.style.display = 'inline-flex';
    span.style.color = color;
    span.innerHTML = '<svg class="daqui-ico" viewBox="0 0 24 24" aria-hidden="true">' + ICONS[name] + '</svg>';
    return span.firstChild;
  }
  function part(iconName, color, text) {
    var el = document.createElement('span'); el.className = 'daqui-ev-part';
    var svg = icon(iconName, color); svg.style.color = color; el.appendChild(svg);
    var label = document.createElement('span'); label.textContent = text; el.appendChild(label);
    return el;
  }
  // Mesma ordem do post: local em destaque, depois dia/horário (+N dias) e
  // os tipos do evento.
  function buildEventBlock(ev) {
    var box = document.createElement('div'); box.className = 'daqui-ev';
    box.style.background = ev.accent + '14'; box.style.borderColor = ev.accent + '33';
    if (ev.place) {
      var place = document.createElement('div'); place.className = 'daqui-ev-place';
      var pin = icon('place', ev.accent); pin.style.color = ev.accent; place.appendChild(pin);
      var placeText = document.createElement('span'); placeText.textContent = ev.place; place.appendChild(placeText);
      box.appendChild(place);
    }
    var when = document.createElement('div'); when.className = 'daqui-ev-when';
    when.appendChild(part('day', ev.accent, ev.day));
    if (ev.time) when.appendChild(part(ev.allDay ? 'allDay' : 'time', ev.accent, ev.time));
    if (ev.moreDays) {
      var more = document.createElement('span'); more.className = 'daqui-ev-more';
      more.textContent = ev.moreDays; more.style.color = ev.accent; more.style.background = ev.accent + '1F';
      when.appendChild(more);
    }
    box.appendChild(when);
    if (ev.going) when.appendChild(part('going', ev.accent, ev.going));
    if (ev.types && ev.types.length) {
      var types = document.createElement('div'); types.className = 'daqui-ev-types';
      ev.types.forEach(function (t) {
        var tag = document.createElement('span'); tag.className = 'daqui-ev-type';
        tag.textContent = t.name; tag.style.color = t.color; tag.style.background = t.color + '1F';
        types.appendChild(tag);
      });
      box.appendChild(types);
    }
    return box;
  }
  function buildCard(m) {
    var card = document.createElement('div');
    if (m.imageUrl) {
      var image = document.createElement('img');
      image.className = 'daqui-card-img'; image.src = m.imageUrl; card.appendChild(image);
    }
    var body = document.createElement('div'); body.className = 'daqui-card-body';
    addText(body, 'daqui-card-title', m.title);
    if (m.description) addText(body, 'daqui-card-desc', m.description);
    if (m.event) body.appendChild(buildEventBlock(m.event));
    if (m.authorName) {
      var author = document.createElement('div'); author.className = 'daqui-card-author';
      if (m.authorAvatar) {
        var avatar = document.createElement('img'); avatar.className = 'daqui-card-avatar'; avatar.src = m.authorAvatar; author.appendChild(avatar);
      }
      var name = document.createElement('span'); name.className = 'daqui-card-name'; name.textContent = m.authorName; author.appendChild(name); body.appendChild(author);
    }
    addText(body, 'daqui-card-hint', CFG.cardHint);
    card.appendChild(body);
    return card;
  }

  // Pin em formato de gota (clássico de mapa) por cor de categoria: MapLibre
  // não desenha essa forma via paint property (só o Leaflet fazia isso com
  // CSS/border-radius), então geramos um ícone SVG por cor sob demanda e
  // registramos com map.addImage — o symbol layer referencia pelo nome.
  var iconPromises = {};
  var iconImages = {};
  function loadSvgIcon(name, svg) {
    if (iconPromises[name]) return iconPromises[name];
    var img = new Image();
    var promise = new Promise(function (resolve) {
      img.onload = function () {
        iconImages[name] = img;
        if (!map.hasImage(name)) map.addImage(name, img, { pixelRatio: 2 });
        resolve(name);
      };
    });
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    iconPromises[name] = promise;
    return promise;
  }
  // Estilo recarregado do zero (troca de tema sem diff) perde as imagens.
  function restoreIcons() {
    Object.keys(iconImages).forEach(function (name) {
      if (!map.hasImage(name)) map.addImage(name, iconImages[name], { pixelRatio: 2 });
    });
  }
  function pinIconNameFor(color) { return 'pin-' + String(color).replace('#', ''); }
  function ensurePinIcon(color) {
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="64" viewBox="0 0 384 512">' +
      '<path d="M215.7 499.2C267 435 384 279.4 384 192C384 86 298 0 192 0S0 86 0 192c0 87.4 117 243 168.3 307.2c12.3 15.3 35.1 15.3 47.4 0z" fill="' + color + '" stroke="#fff" stroke-width="18"/>' +
      '<circle cx="192" cy="190" r="72" fill="rgba(255,255,255,0.92)"/>' +
      '</svg>';
    return loadSvgIcon(pinIconNameFor(color), svg);
  }
  // Símbolo de "pilha": forma de crachá arredondado (bem diferente da gota
  // do pin e do círculo do cluster) pra sinalizar "vários pins aqui" — o
  // número por cima é um symbol layer de texto à parte (ver daqui-stack-count),
  // do mesmo jeito que o contador do cluster, então não precisa de um ícone
  // por combinação de cor+contagem.
  function stackIconNameFor(color) { return 'stack-' + String(color).replace('#', ''); }
  function ensureStackIcon(color) {
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56" viewBox="0 0 56 56">' +
      '<rect x="5" y="5" width="46" height="46" rx="15" fill="' + color + '" stroke="#fff" stroke-width="3.5"/>' +
      '</svg>';
    return loadSvgIcon(stackIconNameFor(color), svg);
  }
  function ensureIconsFor(markers) {
    var seen = {};
    markers.forEach(function (m) { seen[m.color] = true; });
    Object.keys(seen).forEach(function (color) {
      ensurePinIcon(color);
      ensureStackIcon(color);
    });
  }

  function styleUrl(appearance) {
    return appearance === 'dark'
      ? 'https://tiles.openfreemap.org/styles/dark'
      : 'https://tiles.openfreemap.org/styles/liberty';
  }
  var map = new maplibregl.Map({
    container: 'map',
    // A cena parte sempre do estilo claro (o que tem os prédios 3D).
    style: styleUrl(CFG.scene ? 'light' : CFG.appearance),
    center: CFG.center,
    zoom: CFG.zoom,
    pitch: CFG.pitch,
    bearing: CFG.bearing,
    interactive: CFG.interactive,
    // No touch, tocar duas vezes NO MESMO pin é o gesto que confirma e
    // navega (ver addMarkerLayers). Isso colide com o double-tap-to-zoom
    // padrão do MapLibre: com ele ligado, o segundo toque é interpretado
    // como parte de um double-click e o evento 'click' do 2º toque nunca
    // chega nos handlers por pin — desligar aqui evita essa disputa.
    // Com doubleTap, o toque duplo é do app (tela cheia), nem no mouse dá zoom.
    doubleClickZoom: !IS_TOUCH && !CFG.doubleTap,
    attributionControl: false,
    // A cena (topo de "Anuncie no Daqui") vai bem mais inclinada que o mapa normal.
    maxPitch: CFG.scene ? 80 : 60,
  });
  if (CFG.scene) {
    // A cena não é interativa, mas os créditos do mapa (OSM/OpenMapTiles)
    // ficam visíveis, por extenso, no canto de cima.
    document.body.classList.add('daqui-scene');
    map.addControl(new maplibregl.AttributionControl({ compact: false }), 'top-right');
  }
  if (CFG.interactive) {
    // Miniaturas não-interativas (ex.: card do RightSidebar) embrulham o mapa
    // com pointerEvents:none no RN — o ícone nunca seria clicável/hoverável
    // mesmo existindo, então nem adiciona o controle aqui.
    map.addControl(new maplibregl.AttributionControl({ compact: true }));
    if (!CFG.hideControls) map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  }

  // ── Cena decorativa (CFG.scene, topo de "Anuncie no Daqui") ─────────────
  // Recolore o estilo claro (que tem os prédios 3D) num bairro verde-escuro
  // sem rótulos, com os prédios entre o branco e o verde; prende o pin
  // laranja no centro; e gira a câmera devagar, uma volta inteira.
  var SCENE = {
    ground: '#0C3D22', park: '#12502F', water: '#0A3330',
    road: '#3B8F5E', building: '#BFDDCA',
  };
  function applyScene() {
    var layers = map.getStyle().layers || [];
    var firstExtrusion = null;
    layers.forEach(function (layer) {
      var key = (layer.id + ' ' + (layer['source-layer'] || '')).toLowerCase();
      try {
        if (layer.type === 'symbol') { map.setLayoutProperty(layer.id, 'visibility', 'none'); return; }
        if (layer.type === 'background') { map.setPaintProperty(layer.id, 'background-color', SCENE.ground); return; }
        if (layer.type === 'fill-extrusion') {
          if (!firstExtrusion) firstExtrusion = layer.id;
          map.setPaintProperty(layer.id, 'fill-extrusion-color', SCENE.building);
          map.setPaintProperty(layer.id, 'fill-extrusion-opacity', 0.95);
          return;
        }
        if (layer.type === 'fill') {
          if (/building/.test(key)) { map.setLayoutProperty(layer.id, 'visibility', 'none'); return; }
          var color = /water|ocean|lake|river/.test(key) ? SCENE.water
            : /park|grass|wood|forest|landcover|pitch|cemetery/.test(key) ? SCENE.park
            : SCENE.ground;
          map.setPaintProperty(layer.id, 'fill-color', color);
          map.setPaintProperty(layer.id, 'fill-opacity', 1);
          try { map.setPaintProperty(layer.id, 'fill-outline-color', color); } catch (_) {}
          return;
        }
        if (layer.type === 'line') {
          if (/boundary|admin|rail|ferry|aeroway|water|river/.test(key)) { map.setLayoutProperty(layer.id, 'visibility', 'none'); return; }
          map.setPaintProperty(layer.id, 'line-color', SCENE.road);
          map.setPaintProperty(layer.id, 'line-opacity', /casing/.test(key) ? 0 : /minor|service|path|track/.test(key) ? 0.35 : 0.6);
          return;
        }
        if (layer.type === 'raster' || layer.type === 'hillshade') map.setLayoutProperty(layer.id, 'visibility', 'none');
      } catch (_) {}
    });
    // Estilo sem prédios 3D: cria a camada a partir dos contornos.
    if (!firstExtrusion) {
      var vector = Object.keys(map.getStyle().sources).find(function (id) { return map.getStyle().sources[id].type === 'vector'; });
      if (vector) {
        map.addLayer({
          id: 'daqui-scene-buildings', type: 'fill-extrusion', source: vector, 'source-layer': 'building', minzoom: 13,
          paint: {
            'fill-extrusion-color': SCENE.building, 'fill-extrusion-opacity': 0.95,
            'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8],
            'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          },
        });
        firstExtrusion = 'daqui-scene-buildings';
      }
    }
    // Bem inclinada, aparece o horizonte: o céu/névoa no mesmo verde do chão.
    try { map.setSky({ 'sky-color': SCENE.ground, 'horizon-color': SCENE.ground, 'fog-color': SCENE.ground, 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.4 }); } catch (_) {}
    try { map.setLight({ anchor: 'viewport', color: '#ffffff', intensity: 0.4, position: [1.4, 200, 35] }); } catch (_) {}

    var scene = CFG.scene || {};
    var padding = {
      top: 0, right: 0,
      left: Math.round((scene.padLeft || 0) * window.innerWidth),
      bottom: Math.round((scene.padBottom || 0) * window.innerHeight),
    };
    map.jumpTo({ padding: padding });

    var el = document.createElement('div');
    el.className = 'daqui-scene-pin';
    el.innerHTML = '<svg width="58" height="76" viewBox="-20 -46 40 50" aria-hidden="true">' +
      '<path d="M0 0 C -4 -10 -16 -19 -16 -31 A 16 16 0 1 1 16 -31 C 16 -19 4 -10 0 0 Z" fill="#F97316"/>' +
      '<circle cx="0" cy="-31" r="6.5" fill="#FFFFFF"/></svg>';
    // subpixelPositioning: com a câmera girando, o marcador arredondado pro
    // pixel inteiro "tremia" (±1px a cada quadro) — pior com zoom na página.
    new maplibregl.Marker({ element: el, anchor: 'bottom', subpixelPositioning: true }).setLngLat(CFG.center).addTo(map);

    if (scene.still) return;
    // Volta inteira, bem devagar: o giro depende só do tempo (não acumula
    // erro entre quadros).
    var base = map.getBearing();
    var start = performance.now();
    function tick(now) {
      map.setBearing(base + (((now - start) / 1000) * 360) / ${AD_ART_ROTATION_PERIOD_S});
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  function recolorStyle() {
    var dark = CFG.appearance === 'dark';
    // Prédio, terreno, relevo e via no escuro são todos neutros (cinza puro,
    // R≈G≈B) — o que separa um do outro é só o tom/intensidade, nunca matiz
    // (nada de azul/verde tingindo). Terreno e relevo ficam próximos entre
    // si de propósito (relevo é só "isso aqui não é navegável", não precisa
    // se destacar como uma categoria totalmente à parte). Água/parque ficam
    // de fora dessa regra — continuam com cor própria.
    var colors = {
      motorway: dark ? '#82878E' : '#15803D',
      primary: dark ? '#696E75' : '#16A34A',
      secondary: dark ? '#50545B' : '#22C55E',
      water: dark ? '#1C333D' : '#9EDFD8',
      waterLine: dark ? '#3A5866' : '#55BFB6',
      park: dark ? '#163D2B' : '#D5F5DE',
      // "relief" (usado só em registerReliefProtocol, que roda fora deste
      // escopo) mantém a mesma família neutra: rgb(35,37,39) ≈ #232527.
      ground: '#15161A',
      building: '#32353A',
      buildingLine: '#4C5057',
      textBright: '#F7F7F8',
      textMuted: '#BABEC4',
    };
    (map.getStyle().layers || []).forEach(function (layer) {
      var key = (layer.id + ' ' + (layer['source-layer'] || '')).toLowerCase();
      try {
        if (layer.type === 'background') map.setPaintProperty(layer.id, 'background-color', dark ? colors.ground : '#F4F8F5');
        if (layer.type === 'fill' && /water|ocean|lake|river/.test(key)) map.setPaintProperty(layer.id, 'fill-color', colors.water);
        if (layer.type === 'line' && /water|river|stream|canal/.test(key)) map.setPaintProperty(layer.id, 'line-color', colors.waterLine);
        if (layer.type === 'fill' && /park|grass|wood|forest|landcover/.test(key)) map.setPaintProperty(layer.id, 'fill-color', colors.park);
        if (dark && layer.type === 'fill' && /landuse_residential|aeroway|pier/.test(key)) map.setPaintProperty(layer.id, 'fill-color', colors.ground);
        if (dark && layer.type === 'fill' && /building/.test(key)) {
          map.setPaintProperty(layer.id, 'fill-color', colors.building);
          map.setPaintProperty(layer.id, 'fill-outline-color', colors.buildingLine);
        }
        // Labels do estilo "dark" vieram com texto cinza-escuro sobre fundo
        // escuro (mesma paleta do tema claro, só que "invertida" ao pé da
        // letra) — quase ilegível. Clareia todo texto; nomes de cidade/país
        // (mais importantes na hierarquia visual) ficam num branco mais puro,
        // o resto (bairro/rua/água) num claro mais discreto.
        if (dark && layer.type === 'symbol' && layer.layout && layer.layout['text-field']) {
          var prominent = /place_(city|country_major)/.test(key);
          map.setPaintProperty(layer.id, 'text-color', prominent ? colors.textBright : colors.textMuted);
          map.setPaintProperty(layer.id, 'text-halo-color', 'rgba(0,0,0,0.75)');
        }
        // line-opacity bem abaixo de 1: a cor cheia (principalmente a de via
        // principal, mais saturada) competia com o nome da rua escrito por
        // cima, poluindo o mapa e prejudicando a leitura do label. 0.75/0.8
        // ainda ficou forte demais — cortado bem mais.
        // Com zoom out, a malha de vias de hierarquia superior fica densa
        // (muitos trechos de rodovia/via principal próximos uns dos outros)
        // e a opacidade fixa acima soma visualmente até parecer um bloco
        // verde sólido cobrindo o mapa. Interpola por zoom: bem apagado no
        // nível país/cidade, sobe pro valor já calibrado a partir do nível
        // de bairro (onde a densidade de linhas é baixa o suficiente pra
        // não acumular).
        if (layer.type === 'line' && /motorway|freeway|trunk/.test(key)) {
          map.setPaintProperty(layer.id, 'line-color', colors.motorway);
          map.setPaintProperty(layer.id, 'line-opacity', [
            'interpolate', ['linear'], ['zoom'],
            5, 0.12,
            10, 0.22,
            13, 0.45,
          ]);
        } else if (layer.type === 'line' && /primary/.test(key)) {
          map.setPaintProperty(layer.id, 'line-color', colors.primary);
          map.setPaintProperty(layer.id, 'line-opacity', [
            'interpolate', ['linear'], ['zoom'],
            5, 0.12,
            10, 0.22,
            13, 0.45,
          ]);
        } else if (layer.type === 'line' && /secondary|tertiary/.test(key)) {
          map.setPaintProperty(layer.id, 'line-color', colors.secondary);
          map.setPaintProperty(layer.id, 'line-opacity', [
            'interpolate', ['linear'], ['zoom'],
            5, 0.15,
            10, 0.28,
            13, 0.55,
          ]);
        }
      } catch (_) {}
    });
    if (CFG.mutedRoads) muteRoads(dark);
  }

  // Toda linha de via (source-layer "transportation": rodovia, rua, ponte,
  // túnel, trilho, contorno/casing) vira um cinza neutro bem apagado, e o
  // casing some — o verde das vias competia com o contorno dos bairros.
  function muteRoads(dark) {
    (map.getStyle().layers || []).forEach(function (layer) {
      if (layer.type !== 'line') return;
      var key = (layer.id + ' ' + (layer['source-layer'] || '')).toLowerCase();
      if (!/transportation|road|highway|bridge|tunnel|street|path|rail/.test(key)) return;
      if (/water|boundary|admin/.test(key)) return;
      try {
        map.setPaintProperty(layer.id, 'line-color', dark ? '#5B616B' : '#A3AAB4');
        map.setPaintProperty(layer.id, 'line-opacity', /casing/.test(key) ? 0 : ${NEIGHBORHOOD_MAP_ROAD_OPACITY});
      } catch (_) {}
    });
  }

  // O hillshade da Esri é uma imagem contínua em tons de cinza (plano
  // ~244/255 "iluminado", relevo de verdade cai bem abaixo disso) — dava pra
  // reescalar esse degradê via raster-contrast/opacity, mas nunca virava
  // uma mancha DE VERDADE unicolor (sempre sobrava textura/gradiente de
  // sombra, e forçar contraste alto lava o mapa inteiro, já visto antes).
  // Pra virar flat sem gradiente, binariza pixel a pixel num protocolo
  // customizado: abaixo do limiar vira 100% uma cor sólida só, acima vira
  // 100% transparente — sem meio-termo, então "não navegável" vira um
  // recorte de cor única em vez de sombra.
  var RELIEF_THRESHOLD = 200;
  var reliefRegistered = false;
  function registerReliefProtocol() {
    if (reliefRegistered) return;
    reliefRegistered = true;
    maplibregl.addProtocol('daqui-relief', function (params) {
      var url = params.url.replace(
        'daqui-relief://',
        'https://services.arcgisonline.com/arcgis/rest/services/Elevation/World_Hillshade/MapServer/tile/',
      );
      // Cor do tema claro sempre — o escuro escurece na pintura da camada
      // (reliefPaint), então trocar de tema não reprocessa nenhum tile.
      var fill = [216, 222, 218];
      return fetch(url)
        .then(function (resp) { return resp.blob(); })
        .then(function (blob) { return createImageBitmap(blob); })
        .then(function (bitmap) {
          var canvas = document.createElement('canvas');
          canvas.width = bitmap.width; canvas.height = bitmap.height;
          var ctx = canvas.getContext('2d');
          ctx.drawImage(bitmap, 0, 0);
          var img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          var d = img.data;
          for (var i = 0; i < d.length; i += 4) {
            if (d[i] < RELIEF_THRESHOLD) {
              d[i] = fill[0]; d[i + 1] = fill[1]; d[i + 2] = fill[2]; d[i + 3] = 255;
            } else {
              d[i + 3] = 0;
            }
          }
          ctx.putImageData(img, 0, 0);
          return createImageBitmap(canvas);
        })
        .then(function (out) { return { data: out }; });
    });
  }

  function addRelief() {
    registerReliefProtocol();
    var firstLine = (map.getStyle().layers || []).find(function (layer) { return layer.type === 'line'; });
    map.addSource('daqui-relief', {
      type: 'raster',
      tiles: ['daqui-relief://{z}/{y}/{x}'],
      tileSize: 256,
      maxzoom: 16,
      attribution: 'Relief &copy; <a href="https://www.esri.com/">Esri</a>',
    });
    // Opacidade abaixo de 1: a cor já é sólida (sem gradiente) pixel a
    // pixel, isso só suaviza o quanto essa mancha compete com o resto do
    // mapa — continua "unicolor", só não 100% opaco.
    map.addLayer({
      id: 'daqui-relief',
      type: 'raster',
      source: 'daqui-relief',
      paint: reliefPaint(CFG.appearance === 'dark'),
    }, firstLine && firstLine.id);
  }
  // Escuro: brightness-max ≈ 37/222 leva o cinza claro do tile a rgb(36,37,36)
  // — a mesma família neutra do terreno escuro (ver recolorStyle).
  function reliefPaint(dark) {
    return { 'raster-opacity': 0.65, 'raster-brightness-max': dark ? 0.167 : 1 };
  }

  // Onde o balão abre: ao lado do pin (do lado com mais espaço primeiro),
  // senão acima ou abaixo — o primeiro que couber INTEIRO no mapa; se nenhum
  // couber, o que mostra mais. No eixo de lado ele ainda escorrega pra caber
  // (ex.: pin no canto de cima: o balão desce), e a cauda continua apontando
  // pro pin. Medido depois de montado (a altura depende do conteúdo).
  var POPUP_MARGIN = 10;
  var TIP_OUT = 11;      // quanto a cauda sai do balão
  var TIP_INSET = 22;    // cauda nunca entra na curva dos cantos (raio 16 + meia cauda)
  function placePopup(popup, lngLat, scale) {
    var el = popup.getElement();
    var body = el.querySelector('.daqui-pop-body') || el;
    var content = el.querySelector('.maplibregl-popup-content');
    var w = content.offsetWidth, h = content.offsetHeight;
    var cw = map.getCanvas().clientWidth, ch = map.getCanvas().clientHeight;
    var p = map.project(lngLat);
    // Gota de 24×32 ancorada embaixo; a cabeça (círculo) fica ~20px acima da
    // ponta. A cauda aponta pra cabeça.
    var headY = p.y - 20 * scale, halfW = 12 * scale, topY = p.y - 32 * scale;
    var clamp = function (v, lo, hi) { return hi < lo ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v)); };
    var visible = function (l, t) {
      var x = Math.max(0, Math.min(l + w, cw - POPUP_MARGIN) - Math.max(l, POPUP_MARGIN));
      var y = Math.max(0, Math.min(t + h, ch - POPUP_MARGIN) - Math.max(t, POPUP_MARGIN));
      return (x * y) / (w * h);
    };
    var side = function (dir) {
      var left = dir === 'left' ? p.x + halfW + 4 + TIP_OUT : p.x - halfW - 4 - TIP_OUT - w;
      var top = clamp(headY - h / 2, POPUP_MARGIN, ch - POPUP_MARGIN - h);
      return { dir: dir, left: left, top: top, tipX: dir === 'left' ? 0 : w, tipY: clamp(headY - top, TIP_INSET, h - TIP_INSET) };
    };
    var vertical = function (dir) {
      var top = dir === 'top' ? p.y + 4 + TIP_OUT : topY - 4 - TIP_OUT - h;
      var left = clamp(p.x - w / 2, POPUP_MARGIN, cw - POPUP_MARGIN - w);
      return { dir: dir, left: left, top: top, tipX: clamp(p.x - left, TIP_INSET, w - TIP_INSET), tipY: dir === 'top' ? 0 : h };
    };
    // dir = lado do balão onde fica a cauda.
    var first = p.x > cw / 2 ? 'right' : 'left';
    var options = [side(first), side(first === 'left' ? 'right' : 'left'), vertical('bottom'), vertical('top')];
    var best = options[0], bestScore = -1;
    for (var i = 0; i < options.length; i++) {
      var score = visible(options[i].left, options[i].top);
      if (score > bestScore + 0.001) { best = options[i]; bestScore = score; }
      if (score >= 0.999) break;
    }
    // Ancorado pelo canto de cima-esquerdo (ver showPinPopup): o offset é a
    // posição exata do balão.
    popup.setOffset([best.left - p.x, best.top - p.y]);
    var tip = body.querySelector('.daqui-tip');
    if (!tip) {
      tip = document.createElement('div');
      // Apontando pra esquerda, base em x=12 (1px dentro do balão), ponta
      // arredondada em x=1; contorno só nos lados de fora.
      tip.innerHTML = '<svg width="13" height="22" viewBox="0 0 13 22" aria-hidden="true">' +
        '<path d="M12 0 L2.4 9.4 Q1 11 2.4 12.6 L12 22 Z" fill="var(--glass-tip-fill)"/>' +
        '<path d="M11.5 0.5 L2.4 9.4 Q1 11 2.4 12.6 L11.5 21.5" fill="none" stroke="var(--glass-tip-edge)" stroke-width="1"/></svg>';
      body.appendChild(tip);
    }
    tip.className = 'daqui-tip daqui-tip-' + best.dir;
    // Centro da base (12, 11 no SVG) 1px pra dentro da borda do balão.
    var inset = { left: [1, 0], right: [-1, 0], top: [0, 1], bottom: [0, -1] }[best.dir];
    tip.style.left = (best.tipX + inset[0] - 12) + 'px';
    tip.style.top = (best.tipY + inset[1] - 11) + 'px';
    // Cresce a partir da cabeça do pin (fora do balão, nas coordenadas dele).
    body.style.transformOrigin = (p.x - best.left) + 'px ' + (headY - best.top) + 'px';
  }
  function setActivePin(id) {
    if (activePinId === id) return;
    var previous = activePinId;
    activePinId = id;
    if (previous) animatePin(previous, true);
    if (id) animatePin(id, false);
    if (map.getSource('daqui-markers')) map.getSource('daqui-markers').setData(geojson(CFG.markers));
  }
  var hoverPopupId = null;  // pin dono do balão aberto
  function hidePinPopup() {
    if (hoverPopup) { hoverPopup.remove(); hoverPopup = null; }
    hoverPopupId = null;
  }
  // O balão vive num elemento à parte do pin (fora do canvas), então sair do
  // pin em direção ao balão já dispara mouseleave do pin antes do cursor
  // chegar lá — sem isso, nunca dava tempo de tocar no balão com o mouse.
  // Um pequeno atraso cancelável (mesmo truque de "hover intent" de qualquer
  // menu com submenu) resolve: só fecha de verdade se o cursor não aparecer
  // nem no pin nem no balão dentro da folga.
  var hideTimer = null;
  function cancelHidePopup() {
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
  }
  function scheduleHidePopup() {
    cancelHidePopup();
    hideTimer = setTimeout(function () { setActivePin(null); hidePinPopup(); }, 150);
  }
  // Toque: o balão fica fora do canvas, então arrastar o dedo por cima dele
  // não chegava ao mapa. Um dedo que anda mais que o limiar passa a mover o
  // mapa (o balão vai junto, preso ao pin), com inércia ao soltar; o toque
  // parado continua sendo o clique do balão. Dois dedos: nada (o balão some
  // no próximo toque fora dele).
  var POPUP_DRAG_SLOP = 6;
  function dragPopupPansMap(el) {
    if (!IS_TOUCH) return;
    var start = null, last = null, dragging = false, samples = [];
    el.addEventListener('touchstart', function (ev) {
      if (ev.touches.length !== 1) { start = null; return; }
      var t = ev.touches[0];
      start = last = { x: t.clientX, y: t.clientY };
      dragging = false;
      samples = [{ x: t.clientX, y: t.clientY, t: performance.now() }];
      map.stop();
    }, { passive: true });
    el.addEventListener('touchmove', function (ev) {
      if (!start || ev.touches.length !== 1) return;
      var t = ev.touches[0];
      if (!dragging) {
        if (Math.hypot(t.clientX - start.x, t.clientY - start.y) < POPUP_DRAG_SLOP) return;
        dragging = true;
        el.classList.add('daqui-pop-dragging');
      }
      ev.preventDefault();
      map.panBy([last.x - t.clientX, last.y - t.clientY], { duration: 0 });
      last = { x: t.clientX, y: t.clientY };
      samples.push({ x: t.clientX, y: t.clientY, t: performance.now() });
      if (samples.length > 5) samples.shift();
    }, { passive: false });
    var end = function (ev) {
      if (!start) return;
      start = null;
      if (!dragging) return;
      dragging = false;
      el.classList.remove('daqui-pop-dragging');
      // Sem o clique sintético do fim do toque (abriria o post).
      if (ev.cancelable) ev.preventDefault();
      var a = samples[0], b = samples[samples.length - 1], now = performance.now();
      var dt = b.t - a.t;
      if (dt <= 0 || now - b.t > 80) return;
      var vx = (b.x - a.x) / dt, vy = (b.y - a.y) / dt;
      if (Math.hypot(vx, vy) < 0.25) return;
      map.panBy([-vx * 240, -vy * 240], { duration: 650, easing: function (k) { return 1 - Math.pow(1 - k, 3); } });
    };
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
  }
  function showPinPopup(id, coordinates) {
    var marker = markerById[id]; if (!marker) return;
    hidePinPopup();
    var card = buildCard(marker);
    // Tocar/clicar no balão também navega pro post — vale tanto no touch
    // (onde é a única forma de confirmar, já que o 1º toque só abre o balão)
    // quanto no mouse (atalho a mais, sem contradizer o clique direto no pin).
    card.addEventListener('click', function () { post({ id: id, card: true }); });
    card.addEventListener('pointermove', function (ev) {
      var host = card.closest('.maplibregl-popup-content') || card;
      var r = host.getBoundingClientRect();
      host.style.setProperty('--gx', (ev.clientX - r.left) + 'px');
      host.style.setProperty('--gy', (ev.clientY - r.top) + 'px');
    });
    if (!IS_TOUCH) {
      card.addEventListener('mouseenter', cancelHidePopup);
      card.addEventListener('mouseleave', scheduleHidePopup);
    }
    var close = document.createElement('button');
    close.type = 'button';
    close.className = 'daqui-pop-close';
    close.setAttribute('aria-label', CFG.closeLabel || 'Fechar');
    close.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>';
    // Sem o clique chegar ao card (que abriria o post).
    close.addEventListener('pointerdown', function (ev) { ev.stopPropagation(); });
    close.addEventListener('click', function (ev) {
      ev.stopPropagation();
      cancelHidePopup();
      setActivePin(null);
      hidePinPopup();
    });
    card.appendChild(close);
    // Sem foto, o X fica ao lado do título: o título abre espaço pra ele.
    if (!marker.imageUrl) card.classList.add('daqui-pop-noimg');
    hoverPopup = new maplibregl.Popup({
      closeButton: false, closeOnClick: false, anchor: 'top-left', maxWidth: 'none',
    }).setLngLat(coordinates).setDOMContent(card).addTo(map);
    dragPopupPansMap(hoverPopup.getElement());
    // Miolo que leva a animação (ver .daqui-pop-body no CSS). O MapLibre
    // guarda a referência do conteúdo, então movê-lo de pai não atrapalha.
    var popEl = hoverPopup.getElement();
    var body = document.createElement('div');
    body.className = 'daqui-pop-body';
    popEl.insertBefore(body, popEl.firstChild);
    body.appendChild(popEl.querySelector('.maplibregl-popup-content'));
    placePopup(hoverPopup, coordinates, id === activePinId ? PIN_HOVER_SCALE : pinScale(marker));
    body.classList.add('daqui-pop');
    hoverPopupId = id;
  }

  function clusterColor(dark) { return dark ? '#16A34A' : '#22C55E'; }
  function addMarkerLayers() {
    ensureIconsFor(CFG.markers);
    if (CFG.stillPins) (CFG.markers || []).forEach(function (m) { seenIds[String(m.id)] = true; });
    else markAppearing(CFG.markers);
    map.addSource('daqui-markers', {
      // Círculos com contagem montados por nós (ver clusterize), não pelo
      // cluster do MapLibre.
      type: 'geojson', data: geojson(CFG.markers),
    });
    // Mudou o zoom inteiro: os círculos são outros (ver clusterize).
    map.on('zoom', function () {
      if (clusterZoom() === clusterState.zoom) return;
      map.getSource('daqui-markers').setData(geojson(CFG.markers));
    });
    var IS_CLUSTER = ['==', ['get', 'kind'], 'cluster'];
    map.addLayer({ id: 'daqui-clusters', type: 'circle', source: 'daqui-markers', filter: IS_CLUSTER, paint: {
      'circle-color': clusterColor(CFG.appearance === 'dark'),
      'circle-radius': ['*', ['step', ['get', 'count'], 18, 20, 22, 100, 27], ['get', 'grow']],
      'circle-opacity': ['get', 'fade'], 'circle-stroke-opacity': ['get', 'fade'],
      'circle-stroke-width': 3, 'circle-stroke-color': '#FFFFFF',
    }});
    // text-font precisa ser explícito: o padrão do MapLibre não existe nas
    // fontes servidas pelo OpenFreeMap, o que travava o carregamento dos
    // glyphs e deixava clusters E pins invisíveis (nada do source renderiza
    // enquanto um symbol layer fica esperando uma fonte que nunca chega).
    map.addLayer({ id: 'daqui-cluster-count', type: 'symbol', source: 'daqui-markers', filter: IS_CLUSTER, layout: {
      'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 12,
      'text-allow-overlap': true, 'text-ignore-placement': true,
    }, paint: { 'text-color': '#FFFFFF', 'text-opacity': ['get', 'fade'] }});
    map.addLayer({ id: 'daqui-pins', type: 'symbol', source: 'daqui-markers', filter: ['==', ['get', 'kind'], 'pin'], layout: {
      'icon-image': ['concat', 'pin-', ['slice', ['get', 'color'], 1]],
      'icon-size': ['get', 'scale'],
      'icon-anchor': 'bottom',
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
    }, paint: { 'icon-opacity': ['get', 'fade'] }});
    // "Pilha": vários pins colidindo no mesmo lugar (ver STACK_THRESHOLD em
    // features()) — crachá arredondado (não gota, não círculo) com o total.
    map.addLayer({ id: 'daqui-stacks', type: 'symbol', source: 'daqui-markers', filter: ['==', ['get', 'kind'], 'stack'], layout: {
      'icon-image': ['concat', 'stack-', ['slice', ['get', 'color'], 1]],
      'icon-size': ['get', 'grow'],
      'icon-anchor': 'center',
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
    }, paint: { 'icon-opacity': ['get', 'fade'] }});
    map.addLayer({ id: 'daqui-stack-count', type: 'symbol', source: 'daqui-markers', filter: ['==', ['get', 'kind'], 'stack'], layout: {
      'text-field': ['get', 'count'], 'text-font': ['Noto Sans Bold'], 'text-size': 13,
      'text-allow-overlap': true, 'text-ignore-placement': true,
    }, paint: { 'text-color': '#FFFFFF', 'text-opacity': ['get', 'fade'] }});

    // Clica no cluster: em vez de só pular pro "próximo zoom onde ele se
    // separa" (podia deixar pins de fora se estivessem espalhados), ajusta a
    // câmera pra caber todos os pins dele (caixa guardada em clusterize).
    map.on('click', 'daqui-clusters', function (e) {
      var feature = e.features && e.features[0]; if (!feature) return;
      // Zoom em que o círculo se abre (supercluster), centrado nele.
      map.easeTo({ center: feature.geometry.coordinates, zoom: Number(feature.properties.expand) || map.getZoom() + 2, duration: 500 });
    });
    // Clica na pilha: não dá pra abrir um post só (são vários no mesmo
    // lugar) — manda a lista de ids pro app mostrar embaixo do mapa.
    map.on('click', 'daqui-stacks', function (e) {
      var feature = e.features && e.features[0]; if (!feature) return;
      var ids; try { ids = JSON.parse(feature.properties.ids || '[]'); } catch (_) { ids = []; }
      post({ stackIds: ids });
    });
    map.on('mouseenter', 'daqui-stacks', function () { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', 'daqui-stacks', function () { map.getCanvas().style.cursor = ''; });
    map.on('mouseenter', 'daqui-clusters', function () { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', 'daqui-clusters', function () { map.getCanvas().style.cursor = ''; });

    if (IS_TOUCH) {
      // Touch: 1º toque no pin abre o balão (não navega ainda); tocar de
      // novo no MESMO pin (ou no balão) navega; tocar fora fecha o balão
      // (ver o map.on('click') geral, mais abaixo).
      map.on('click', 'daqui-pins', function (e) {
        var feature = e.features && e.features[0]; if (!feature) return;
        var id = String(feature.properties.id);
        if (CFG.tapSelects) { setActivePin(id); post({ id: id }); return; }
        if (activePinId === id) { post({ id: id }); return; }
        setActivePin(id);
        showPinPopup(id, feature.geometry.coordinates);
      });
    } else {
      map.on('mouseenter', 'daqui-pins', function (e) {
        map.getCanvas().style.cursor = 'pointer';
        cancelHidePopup();
        var feature = e.features && e.features[0]; if (!feature) return;
        var id = String(feature.properties.id);
        setActivePin(id);
        // O pin crescendo no hover re-manda o source a cada quadro, e nesse
        // meio-tempo o MapLibre às vezes "perde" a feature sob o cursor —
        // dispara mouseleave + mouseenter de novo no mesmo pin. Sem isto, o
        // balão era recriado (e a animação de surgir repetia) a cada vez.
        if (hoverPopup && hoverPopupId === id) return;
        showPinPopup(id, feature.geometry.coordinates);
      });
      map.on('mouseleave', 'daqui-pins', function () {
        map.getCanvas().style.cursor = '';
        scheduleHidePopup();
      });
      map.on('click', 'daqui-pins', function (e) {
        var feature = e.features && e.features[0]; if (feature) post({ id: String(feature.properties.id) });
      });
    }
  }

  // ── Áreas (polígonos): preenchimento com opacidade pela intensidade,
  // contorno, rótulo no centro. Hover/seleção por feature-state.
  var hoveredAreaId = null;
  var selectedAreaId = CFG.selectedAreaId ? String(CFG.selectedAreaId) : null;
  function areaFeatures(areas) {
    return {
      type: 'FeatureCollection',
      features: (areas || []).map(function (a) {
        return { type: 'Feature', properties: { id: String(a.id), color: a.color, intensity: a.intensity || 0, kind: a.kind || 'area' },
          geometry: { type: 'MultiPolygon', coordinates: a.polygons } };
      }),
    };
  }
  function areaLabels(areas) {
    return {
      type: 'FeatureCollection',
      features: (areas || []).map(function (a) {
        return { type: 'Feature', properties: { id: String(a.id), name: a.name, label: a.label || '', kind: a.kind || 'area' },
          geometry: { type: 'Point', coordinates: a.center } };
      }),
    };
  }
  function areaById(id) {
    return (CFG.areas || []).find(function (a) { return String(a.id) === String(id); });
  }
  function setAreaState(id, key, on) {
    if (id === null || !map.getSource('daqui-areas')) return;
    var st = {}; st[key] = on;
    map.setFeatureState({ source: 'daqui-areas', id: String(id) }, st);
  }
  function highlightHaloColor(dark) { return dark ? 'rgba(11,18,32,.85)' : 'rgba(255,255,255,.95)'; }
  function areaLabelPaint(dark) {
    return {
      'text-color': dark ? '#F1F5F9' : '#0F172A',
      'text-halo-color': dark ? 'rgba(11,18,32,.9)' : 'rgba(255,255,255,.92)', 'text-halo-width': 1.6,
    };
  }
  function addAreaLayers() {
    var dark = CFG.appearance === 'dark';
    var firstSymbol = (map.getStyle().layers || []).find(function (layer) { return layer.type === 'symbol'; });
    var before = firstSymbol ? firstSymbol.id : undefined;
    map.addSource('daqui-areas', { type: 'geojson', data: areaFeatures(CFG.areas), promoteId: 'id' });
    map.addSource('daqui-area-labels', { type: 'geojson', data: areaLabels(CFG.areas) });
    map.addLayer({ id: 'daqui-areas-fill', type: 'fill', source: 'daqui-areas', paint: {
      'fill-color': ['get', 'color'],
      'fill-opacity': ['case',
        ['==', ['get', 'kind'], 'outline'], 0,
        ['boolean', ['feature-state', 'selected'], false], ['+', 0.3, ['*', 0.35, ['get', 'intensity']]],
        ['boolean', ['feature-state', 'hover'], false], ['+', 0.18, ['*', 0.4, ['get', 'intensity']]],
        ['+', 0.05, ['*', 0.45, ['get', 'intensity']]]],
      'fill-opacity-transition': { duration: 180 },
    }}, before);
    // Contorno por cima de TUDO do estilo (inclusive prédios 3D e nomes de
    // rua) — é a informação principal deste mapa; só os rótulos dos bairros
    // e os pins vêm depois.
    map.addLayer({ id: 'daqui-areas-line', type: 'line', source: 'daqui-areas', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: {
      'line-color': ['get', 'color'],
      'line-opacity': ['case', ['==', ['get', 'kind'], 'outline'], 0.5,
        ['boolean', ['feature-state', 'selected'], false], 1, 0.7],
      'line-width': ['case', ['==', ['get', 'kind'], 'outline'], 1.8,
        ['boolean', ['feature-state', 'selected'], false], 3,
        ['boolean', ['feature-state', 'hover'], false], 2,
        ['in', ['get', 'kind'], ['literal', ['city', 'state']]], 0.8, 1.1],
    }});
    // Destaque do lugar escolhido: halo largo + linha da cor da métrica.
    map.addSource('daqui-highlight', { type: 'geojson', data: highlightData(CFG.highlight) });
    map.addLayer({ id: 'daqui-highlight-halo', type: 'line', source: 'daqui-highlight', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: {
      'line-color': highlightHaloColor(dark), 'line-width': 8,
    }});
    map.addLayer({ id: 'daqui-highlight-line', type: 'line', source: 'daqui-highlight', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: {
      'line-color': ['get', 'color'], 'line-width': 3.6,
    }});
    var labelText = ['format', ['get', 'name'], { 'font-scale': 1 }, '\\n', {}, ['get', 'label'], { 'font-scale': 0.82, 'text-font': ['literal', ['Noto Sans Regular']] }];
    var labelPaint = areaLabelPaint(dark);
    map.addLayer({ id: 'daqui-areas-label', type: 'symbol', source: 'daqui-area-labels', minzoom: 11,
      filter: ['==', ['get', 'kind'], 'area'], layout: {
      'text-field': labelText,
      'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 11, 10.5, 15, 14],
      'text-max-width': 8, 'text-padding': 4,
    }, paint: labelPaint });
    // Municípios: rótulo desde o zoom de estado (a colisão de símbolos do
    // MapLibre já esconde os que não cabem).
    map.addLayer({ id: 'daqui-areas-city-label', type: 'symbol', source: 'daqui-area-labels', minzoom: 5,
      filter: ['in', ['get', 'kind'], ['literal', ['city', 'district']]], layout: {
      'text-field': labelText,
      'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 5, 9.5, 11, 13],
      'text-max-width': 7, 'text-padding': 6,
    }, paint: labelPaint });
    // Estados só existem no zoom de país: rótulo de qualquer distância.
    map.addLayer({ id: 'daqui-areas-state-label', type: 'symbol', source: 'daqui-area-labels',
      filter: ['==', ['get', 'kind'], 'state'], layout: {
      'text-field': labelText,
      'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 3, 9.5, 6, 12],
      'text-max-width': 7, 'text-padding': 4,
    }, paint: labelPaint });
    if (selectedAreaId) setAreaState(selectedAreaId, 'selected', true);
    if (!CFG.interactive) return;
    // Contorno de município (kind outline) fica por baixo das subdivisões e
    // não reage a mouse nem toque.
    function touchable(e) {
      return (e.features || []).find(function (f) { return f.properties.kind !== 'outline'; });
    }
    map.on('mousemove', 'daqui-areas-fill', function (e) {
      var f = touchable(e);
      if (!f) {
        setAreaState(hoveredAreaId, 'hover', false); hoveredAreaId = null;
        map.getCanvas().style.cursor = ''; return;
      }
      var id = String(f.properties.id);
      if (id === hoveredAreaId) return;
      setAreaState(hoveredAreaId, 'hover', false);
      hoveredAreaId = id;
      setAreaState(id, 'hover', true);
      map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', 'daqui-areas-fill', function () {
      setAreaState(hoveredAreaId, 'hover', false);
      hoveredAreaId = null;
      map.getCanvas().style.cursor = '';
    });
    map.on('click', 'daqui-areas-fill', function (e) {
      // Pin por cima de uma área: o clique é do pin.
      if (map.getLayer('daqui-pins') && map.queryRenderedFeatures(e.point, { layers: ['daqui-pins', 'daqui-stacks', 'daqui-clusters'] }).length) return;
      var f = touchable(e); if (f) post({ areaId: String(f.properties.id) });
    });
  }
  window.daquiSetAreas = function (areas) {
    CFG.areas = areas || [];
    var src = map.getSource('daqui-areas');
    if (!src) return;
    src.setData(areaFeatures(CFG.areas));
    map.getSource('daqui-area-labels').setData(areaLabels(CFG.areas));
    // setData zera os feature-states — reaplica.
    if (selectedAreaId) setAreaState(selectedAreaId, 'selected', true);
    if (hoveredAreaId) setAreaState(hoveredAreaId, 'hover', true);
  };
  // Seleciona (destaca) a área e, com fit, enquadra o bairro inteiro.
  function highlightData(h) {
    return { type: 'FeatureCollection', features: h && h.polygons && h.polygons.length ? [{
      type: 'Feature', properties: { color: h.color }, geometry: { type: 'MultiPolygon', coordinates: h.polygons },
    }] : [] };
  }
  window.daquiSetHighlight = function (h) {
    CFG.highlight = h || null;
    var src = map.getSource('daqui-highlight');
    if (src) src.setData(highlightData(CFG.highlight));
  };
  window.daquiSelectArea = function (id, fit) {
    setAreaState(selectedAreaId, 'selected', false);
    selectedAreaId = id ? String(id) : null;
    setAreaState(selectedAreaId, 'selected', true);
    var area = selectedAreaId && areaById(selectedAreaId);
    if (fit && area) {
      map.fitBounds([[area.bbox[0], area.bbox[1]], [area.bbox[2], area.bbox[3]]], { padding: 48, maxZoom: 16, duration: 900, essential: true });
    }
  };

  function placePicked(lng, lat, notify) {
    if (!pickMarker) {
      var element = document.createElement('div'); element.className = 'daqui-pick-pin';
      pickMarker = new maplibregl.Marker({ element: element, draggable: true, anchor: 'bottom' }).setLngLat([lng, lat]).addTo(map);
      pickMarker.on('dragend', function () { var p = pickMarker.getLngLat(); post({ latitude: p.lat, longitude: p.lng }); });
    } else pickMarker.setLngLat([lng, lat]);
    if (notify) post({ latitude: lat, longitude: lng });
  }

  map.on('load', function () {
    // O outro tema já fica baixado pra troca ser imediata (ver daquiSetAppearance).
    if (CFG.interactive) fetchStyle(CFG.appearance === 'dark' ? 'light' : 'dark').catch(function () {});
    if (CFG.scene) applyScene();
    else {
      recolorStyle();
      addRelief();
    }
    addAreaLayers();
    // Já marca o pin de foco como ativo (tamanho normal) antes do source
    // nascer, senão ele apareceria encolhido por idade num primeiro frame.
    // markerById só é populado dentro de addMarkerLayers → geojson →
    // features(), então nesse ponto ainda não dá pra confirmar que o id
    // existe de fato — inofensivo se não existir (activePinId só compara).
    if (CFG.focusId) activePinId = String(CFG.focusId);
    addMarkerLayers();
    if (CFG.pickable && CFG.pickedLocation) placePicked(CFG.pickedLocation.longitude, CFG.pickedLocation.latitude, false);
    if (CFG.focusId && markerById[String(CFG.focusId)]) {
      var focused = markerById[String(CFG.focusId)];
      map.easeTo({ center: [focused.longitude, focused.latitude], zoom: Math.max(map.getZoom(), 17) });
      showPinPopup(String(CFG.focusId), [focused.longitude, focused.latitude]);
    }
    sendBounds();
  });
  map.on('moveend', sendBounds);
  // Primeira vez que o mapa fica parado com tudo desenhado (estilo + tiles do
  // recorte): a transição pra tela cheia só começa aí (LeafletMap: onReady) —
  // o 'load' chega antes dos tiles e a janela crescia mostrando o fundo vazio.
  map.once('idle', function () { post({ ready: true }); });
  // Toque duplo (dois cliques perto, em pouco tempo) fora de pin/pilha/círculo.
  var lastTap = null;
  function pinLayersAt(point) {
    var layers = ['daqui-pins', 'daqui-clusters', 'daqui-stacks'].filter(function (l) { return map.getLayer(l); });
    return layers.length ? map.queryRenderedFeatures(point, { layers: layers }) : [];
  }
  map.on('click', function (e) {
    if (CFG.doubleTap && !pinLayersAt(e.point).length) {
      var now = Date.now();
      if (lastTap && now - lastTap.t < 350 && Math.abs(e.point.x - lastTap.x) < 40 && Math.abs(e.point.y - lastTap.y) < 40) {
        lastTap = null;
        post({ doubleTap: true });
        return;
      }
      lastTap = { t: now, x: e.point.x, y: e.point.y };
    }
    if (CFG.pickable) {
      var hits = map.queryRenderedFeatures(e.point, { layers: ['daqui-pins', 'daqui-clusters', 'daqui-stacks'] });
      if (!hits.length) placePicked(e.lngLat.lng, e.lngLat.lat, true);
      return;
    }
    // Touch: tocar fora do pin ativo (e fora do próprio balão, que não faz
    // parte do canvas e por isso nunca dispara esse clique) fecha o balão.
    if (IS_TOUCH && activePinId !== null) {
      var pinHits = map.queryRenderedFeatures(e.point, { layers: ['daqui-pins'] });
      if (!pinHits.length) { activePinId = null; map.getSource('daqui-markers').setData(geojson(CFG.markers)); hidePinPopup(); }
    }
  });

  // Pin pedido por daquiFlyTo que talvez ainda não esteja no mapa — o
  // balão abre assim que ele aparecer (já presente ou no próximo lote).
  var pendingFocusId = null;
  function tryPendingFocus() {
    if (!pendingFocusId || !markerById[pendingFocusId]) return;
    var m = markerById[pendingFocusId];
    pendingFocusId = null;
    activePinId = null;
    setActivePin(String(m.id));
    // tapSelects (tela cheia do celular): o post aparece no painel do app,
    // o balão por cima do mapa seria repetido.
    if (!CFG.tapSelects) showPinPopup(String(m.id), [m.longitude, m.latitude]);
  }
  // Carga de pins em andamento (páginas chegando): os círculos esperam o fim
  // (ver clusterize). Ao terminar, redesenha já com o índice novo.
  window.daquiSetPinsLoading = function (loading) {
    if (CFG.pinsLoading === !!loading) return;
    CFG.pinsLoading = !!loading;
    var source = map.getSource('daqui-markers');
    if (!loading && source) source.setData(geojson(CFG.markers));
  };
  window.daquiSetMarkers = function (markers) {
    CFG.markers = markers || [];
    ensureIconsFor(CFG.markers);
    markAppearing(CFG.markers);
    var source = map.getSource('daqui-markers');
    if (source) source.setData(geojson(CFG.markers));
    tryPendingFocus();
  };
  // ── Órbita: visão oblíqua girando devagar em volta do pin selecionado ──
  // Loop próprio por requestAnimationFrame (não um easeTo de 360°): fica
  // trivial parar no primeiro toque/arrasto sem a animação "terminar" e
  // disparar um moveend no meio. Arrastar só para o giro (continua
  // inclinado); rolar a roda volta pra visão ortogonal.
  var orbitFrame = null;
  var orbitLast = 0;
  var oblique = false;      // inclinado por nós (não pelo usuário)
  var resetting = false;    // voltando pro ortogonal — segura a roda até acabar
  var resetTimer = null;
  var orbitTarget = null;   // nonce do flyTo em órbita ainda chegando
  var orbitPosted = 0;
  function orbitTick(now) {
    if (orbitLast) map.setBearing(map.getBearing() + ((now - orbitLast) / 1000) * ${MAP_ORBIT_DEGREES_PER_SECOND});
    orbitLast = now;
    orbitFrame = requestAnimationFrame(orbitTick);
    // Sem moveend durante o giro: a câmera vai de tempos em tempos.
    if (now - orbitPosted > 400) { orbitPosted = now; postCamera(); }
  }
  function startOrbit() {
    if (orbitFrame) return;
    orbitLast = 0;
    orbitFrame = requestAnimationFrame(orbitTick);
  }
  function stopOrbit() {
    orbitTarget = null;
    if (!orbitFrame) return;
    cancelAnimationFrame(orbitFrame);
    orbitFrame = null;
    sendBounds();
  }
  // Confere que chegou reto: se algo cortou a volta no meio (resto de
  // inércia da roda, um voo anterior ainda terminando), refaz até chegar —
  // só então devolve o zoom da roda.
  function finishReset() {
    if (map.getPitch() > 0.5 || Math.abs(map.getBearing()) > 0.5) {
      map.easeTo({ pitch: 0, bearing: 0, duration: 250, essential: true });
      resetTimer = setTimeout(finishReset, 330);
      return;
    }
    resetting = false;
    map.scrollZoom.enable();
  }
  function resetOrbit() {
    stopOrbit();
    if (!oblique) return;
    oblique = false;
    resetting = true;
    // No próximo quadro: chamado de dentro do evento de roda, o próprio
    // gerenciador de gestos do MapLibre cancelaria a animação na hora.
    // Segura a roda pelo tempo da animação (não até o próximo 'moveend': com
    // a roda girando sem parar, um moveend qualquer liberava cedo e o zoom da
    // rolada seguinte interrompia a volta no meio, deixando o mapa inclinado).
    // O zoom da roda fica desligado nesse meio-tempo: mesmo com
    // preventDefault no evento, o zoom com inércia do MapLibre ainda mexia na
    // câmera e cortava o fim da volta.
    map.scrollZoom.disable();
    requestAnimationFrame(function () {
      map.easeTo({ pitch: 0, bearing: 0, duration: ${MAP_ORBIT_RESET_MS}, essential: true });
      clearTimeout(resetTimer);
      resetTimer = setTimeout(finishReset, ${MAP_ORBIT_RESET_MS} + 80);
    });
  }
  if (CFG.interactive) {
    map.on('mousedown', stopOrbit);
    map.on('touchstart', stopOrbit);
    map.on('wheel', function (e) {
      if (!oblique && !resetting) return;
      // Esta rolada só desfaz a inclinação; o zoom volta na próxima.
      e.preventDefault();
      if (!resetting) resetOrbit();
    });
  }
  // Reaberto em órbita (ver LeafletHtmlOptions.orbit): já inclinado pelo
  // CFG; volta a girar assim que o mapa carrega.
  if (CFG.orbit) {
    oblique = true;
    map.once('load', startOrbit);
  }
  window.daquiSetOrbit = function (on) {
    if (!on) resetOrbit();
  };

  window.daquiFlyTo = function (target) {
    if (!target) return;
    pendingFocusId = target.id != null ? String(target.id) : null;
    hidePinPopup();
    stopOrbit();
    resetting = false;
    clearTimeout(resetTimer);
    map.scrollZoom.enable();
    if (target.instant) {
      oblique = false;
      map.jumpTo({ center: [target.longitude, target.latitude], zoom: target.zoom || map.getZoom(), pitch: 0, bearing: 0 });
      return;
    }
    if (target.bbox) {
      oblique = false;
      map.fitBounds([[target.bbox[0], target.bbox[1]], [target.bbox[2], target.bbox[3]]],
        { padding: 48, maxZoom: 15, pitch: 0, bearing: 0, duration: 1100, essential: true });
      return;
    }
    var camera = {
      center: [target.longitude, target.latitude],
      zoom: Math.max(map.getZoom(), target.zoom || 16),
      speed: 1.4,
      essential: true,
      padding: { top: 0, left: 0, right: 0, bottom: target.bottomInset || 0 },
    };
    if (target.orbit) {
      oblique = true;
      orbitTarget = target.nonce;
      camera.pitch = ${MAP_ORBIT_PITCH};
      camera.bearing = map.getBearing() - 25;
      camera.curve = 1.2;
    } else if (oblique) {
      oblique = false;
      camera.pitch = 0;
      camera.bearing = 0;
    }
    map.flyTo(camera);
    map.once('moveend', function () {
      tryPendingFocus();
      // Só começa a girar se ninguém interrompeu o voo (arrastar/outro pin).
      if (target.orbit && orbitTarget === target.nonce) startOrbit();
    });
  };
  // ── Tema claro/escuro trocado no lugar ──────────────────────────────
  // Recriar o iframe recarregava MapLibre, estilo, todos os tiles e o relevo
  // (processado pixel a pixel na thread principal) — lento e travando. Os
  // dois estilos do OpenFreeMap têm as mesmas fontes, sprite e glyphs, então
  // setStyle com diff só troca a pintura das camadas: tiles, ícones e câmera
  // ficam. As camadas nossas (daqui-*) atravessam a troca pelo transformStyle.
  var styleJson = {};
  function fetchStyle(appearance) {
    if (!styleJson[appearance]) {
      styleJson[appearance] = fetch(styleUrl(appearance)).then(function (r) { return r.json(); })
        .catch(function (err) { delete styleJson[appearance]; throw err; });
    }
    return styleJson[appearance];
  }
  function keepOurLayers(prev, next) {
    if (!prev) return next;
    var sources = Object.assign({}, next.sources);
    Object.keys(prev.sources || {}).forEach(function (id) {
      if (id.indexOf('daqui-') === 0) sources[id] = prev.sources[id];
    });
    var layers = next.layers.slice();
    function indexOfFirst(type) {
      for (var i = 0; i < layers.length; i++) if (layers[i].type === type && layers[i].id.indexOf('daqui-') !== 0) return i;
      return layers.length;
    }
    (prev.layers || []).forEach(function (layer) {
      if (layer.id.indexOf('daqui-') !== 0) return;
      // Mesmas posições de addRelief/addAreaLayers; o resto vai por cima, na ordem.
      if (layer.id === 'daqui-relief') layers.splice(indexOfFirst('line'), 0, layer);
      else if (layer.id === 'daqui-areas-fill') layers.splice(indexOfFirst('symbol'), 0, layer);
      else layers.push(layer);
    });
    return Object.assign({}, next, { sources: sources, layers: layers });
  }
  function applyAppearanceExtras() {
    var dark = CFG.appearance === 'dark';
    restoreIcons();
    recolorStyle();
    function paint(id, prop, value) { if (map.getLayer(id)) map.setPaintProperty(id, prop, value); }
    var relief = reliefPaint(dark);
    Object.keys(relief).forEach(function (k) { paint('daqui-relief', k, relief[k]); });
    paint('daqui-clusters', 'circle-color', clusterColor(dark));
    paint('daqui-highlight-halo', 'line-color', highlightHaloColor(dark));
    var label = areaLabelPaint(dark);
    Object.keys(label).forEach(function (k) {
      paint('daqui-areas-label', k, label[k]);
      paint('daqui-areas-city-label', k, label[k]);
      paint('daqui-areas-state-label', k, label[k]);
    });
    // Sem diff (fallback) as fontes geojson renascem sem feature-state.
    if (selectedAreaId) setAreaState(selectedAreaId, 'selected', true);
    if (hoveredAreaId) setAreaState(hoveredAreaId, 'hover', true);
  }
  var appearanceSeq = 0;
  window.daquiSetAppearance = function (appearance) {
    // A cena tem as próprias cores (não segue o tema).
    if (CFG.scene || !appearance || appearance === CFG.appearance) return;
    var seq = ++appearanceSeq;
    fetchStyle(appearance).then(function (json) {
      if (seq !== appearanceSeq) return; // trocou de novo antes de chegar
      CFG.appearance = appearance;
      document.documentElement.setAttribute('data-theme', appearance);
      // Diff aplicado = mesmo objeto Style, já pronto; se o MapLibre cair no
      // recarregamento completo, o Style é novo e só fica pronto no style.load.
      var before = map.style;
      map.setStyle(JSON.parse(JSON.stringify(json)), { diff: true, transformStyle: keepOurLayers });
      if (map.style === before) applyAppearanceExtras();
      else map.once('style.load', applyAppearanceExtras);
    }).catch(function () {});
  };

  window.addEventListener('message', function (e) {
    try {
      var message = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
      if (message && message.type === '${SET_MARKERS_MESSAGE_TYPE}' && message.markers) window.daquiSetMarkers(message.markers);
      if (message && message.type === '${FLY_TO_MESSAGE_TYPE}' && message.target) window.daquiFlyTo(message.target);
      if (message && message.type === '${SET_ORBIT_MESSAGE_TYPE}') window.daquiSetOrbit(!!message.on);
      if (message && message.type === '${SET_AREAS_MESSAGE_TYPE}') window.daquiSetAreas(message.areas);
      if (message && message.type === '${SELECT_AREA_MESSAGE_TYPE}') window.daquiSelectArea(message.id, !!message.fit);
      if (message && message.type === '${SET_HIGHLIGHT_MESSAGE_TYPE}') window.daquiSetHighlight(message.highlight);
      if (message && message.type === '${SET_APPEARANCE_MESSAGE_TYPE}') window.daquiSetAppearance(message.appearance);
      if (message && message.type === '${SET_PINS_LOADING_MESSAGE_TYPE}') window.daquiSetPinsLoading(!!message.loading);
    } catch (_) {}
  });
</script>
</body>
</html>`;
}
