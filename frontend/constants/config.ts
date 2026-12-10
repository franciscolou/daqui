// Parâmetros de comportamento do app (limites, TTLs, debounces, thresholds)
// centralizados aqui — equivalente do `core/config.py` do backend/ads-backend
// (ver CLAUDE.md). Cores/tokens de UI continuam em `constants/Colors.ts`.

import type { PostCategory } from '../data/mock';

// ── Layout responsivo ────────────────────────────────────────────────
// Largura mínima (px) a partir da qual o app troca pro layout desktop
// (sidebars fixas, sem tab bar) — ver WideLayout.tsx e uso em cada tela.
export const DESKTOP_BREAKPOINT = 900;
// Zoom padrão da web em dispositivos com mouse (1.1 = como o zoom 110% do
// navegador) — ver lib/webZoom.ts. 1 desliga.
export const WEB_DESKTOP_ZOOM: number = 1.1;

// ── Busca / autocomplete ─────────────────────────────────────────────
export const SEARCH_DEBOUNCE_MS = 300;
// Mínimo de caracteres antes do autocomplete de endereço disparar (ver
// LocationAutocompleteInput.tsx).
export const MIN_QUERY_LENGTH = 3;
// Debounce da checagem de disponibilidade de username/e-mail (ver
// lib/useAvailability.ts).
export const AVAILABILITY_DEBOUNCE_MS = 450;

// ── Anúncios: espaçamento/rotação em listas (ver lib/adSpacing.ts) ────
export interface AdGapConfig {
  minGap: number;
  maxGap: number;
}
// Feed e notificações: pelo menos 5 itens orgânicos entre anúncios.
export const FEED_AD_GAP: AdGapConfig = { minGap: 5, maxGap: 12 };
// Mensagens: intervalo mínimo maior — inbox costuma ser bem mais curto que o
// feed, então pede mais espaço antes de abrir a próxima oportunidade.
export const MESSAGES_AD_GAP: AdGapConfig = { minGap: 7, maxGap: 14 };

// Mesmo threshold usado pela indústria de ads (padrão MRC/IAB de "viewable
// impression"): pelo menos 50% do item visível por pelo menos 1s contínuo
// (ver lib/useAdImpression.ts).
export const AD_VIEWABILITY_CONFIG = { itemVisiblePercentThreshold: 50, minimumViewTime: 1000 };

// ── Impressões de post (ver lib/postImpressions.ts) ──────────────────
// Fração do card que precisa estar na tela, e por quanto tempo, pra contar
// como uma impressão (mesmo espírito do AD_VIEWABILITY_CONFIG acima).
export const POST_IMPRESSION_VISIBLE_RATIO = 0.5;
export const POST_IMPRESSION_DWELL_MS = 1000;
// Envio em lote: a cada N ms ou ao juntar N ids (o que vier primeiro). O
// tamanho máximo espelha POST_IMPRESSIONS_MAX_BATCH do backend.
export const POST_IMPRESSIONS_FLUSH_MS = 5000;
export const POST_IMPRESSIONS_BATCH_SIZE = 50;

// ── Realtime (ver lib/realtime.tsx) ──────────────────────────────────
export const RECONNECT_DELAY_MS = 3000;
// Quanto tempo o indicador "digitando" de outra pessoa sobrevive localmente
// sem um novo aviso do servidor. O servidor não manda nada quando alguém PARA
// de digitar (só quando digita de novo), então é este timer que apaga o
// balão — espelha o TYPING_TTL_SECONDS do backend (core/config.py).
export const TYPING_INDICATOR_TTL_MS = 4000;
// Intervalo mínimo entre dois avisos "estou digitando" pra mesma conversa —
// menor que o TTL acima, pra manter o indicador vivo enquanto digita.
export const TYPING_PING_INTERVAL_MS = 2000;

// ── Carregamento (ver components/Skeleton.tsx) ───────────────────────
// Meio ciclo do pulso dos blocos de skeleton (claro → escuro).
export const SKELETON_PULSE_MS = 850;

// ── Liquid glass (ver lib/glassBackdrop.web.tsx) ─────────────────────
// Refração = deslocamento (px) do que está atrás (feDisplacementMap). Em
// repouso, ao surgir (começa forte e "assenta") e enquanto pressionado.
export const LIQUID_GLASS_REFRACTION = 30;
export const LIQUID_GLASS_REFRACTION_APPEAR = 90;
export const LIQUID_GLASS_REFRACTION_PRESS = 55;
// Largura máx. (px) da faixa de lente junto à borda — em card baixo vira
// quase a altura toda (até 45% do menor lado).
export const LIQUID_GLASS_BEZEL = 40;
// Lupa suave no miolo (fração do deslocamento máximo): o vidro "engorda" o
// que está atrás, além de dobrar na borda.
export const LIQUID_GLASS_MAGNIFY = 0.22;
// Ondulação líquida (turbulência, px): ao surgir assenta de forte a zero;
// um toque dá um "chacoalhão"; arrastar ondula conforme a velocidade.
export const LIQUID_GLASS_WOBBLE_APPEAR = 36;
export const LIQUID_GLASS_WOBBLE_PRESS = 14;
// Desfoque (px) antes da refração — vidro "líquido" é mais limpo que o fosco.
export const LIQUID_GLASS_BLUR = 4;
// Aberração cromática: o azul desloca esta fração a menos que o vermelho.
export const LIQUID_GLASS_DISPERSION = 0.12;
// Mola dos efeitos (rigidez/amortecimento): baixo amortecimento = "gel".
export const LIQUID_GLASS_SPRING_STIFFNESS = 320;
export const LIQUID_GLASS_SPRING_DAMPING = 16;
// Toque: cresce um pouco. Arrastar: segue o ponteiro e estica em cada eixo
// como elástico (assintótico — nunca passa do teto, por mais longe que vá;
// mesma resposta em card alto ou baixo, ver rubberBand()).
export const LIQUID_GLASS_PRESS_SCALE = 1.03;
export const LIQUID_GLASS_DRAG_MAX_PX = 10;
export const LIQUID_GLASS_DRAG_STRETCH = 0.06;
export const LIQUID_GLASS_DRAG_REF_PX = 140;
// Escala inicial ao surgir (mola até 1, com overshoot).
export const LIQUID_GLASS_APPEAR_SCALE = 0.9;
// Hover global de tudo que é clicável (lib/hoverGlass.web.ts): mesmo vidro,
// bem mais contido — por cima do próprio conteúdo (texto/ícone), então a
// lente fica numa faixa estreita da borda e a distorção é só transitória: ao
// entrar e ao tocar ela aparece e assenta em zero — parado em cima, o
// conteúdo fica nítido (refração permanente num avatar/ícone pequeno parece
// defeito, não vidro).
export const HOVER_GLASS_REFRACTION = 0;
export const HOVER_GLASS_REFRACTION_APPEAR = 14;
export const HOVER_GLASS_REFRACTION_PRESS = 8;
export const HOVER_GLASS_BEZEL = 6;
export const HOVER_GLASS_WOBBLE_APPEAR = 4;
export const HOVER_GLASS_WOBBLE_PRESS = 4;
// Sem aberração cromática: por cima de texto/foto, até uma franja pequena
// vira pontinhos coloridos que parecem defeito de renderização.
export const HOVER_GLASS_DISPERSION = 0;
// Toque: cresce no máx. este tanto (px no maior lado, teto de escala abaixo)
// — linha de lista larga quase não muda; botão de ícone "estufa" visível.
export const HOVER_GLASS_PRESS_GROW_PX = 4;
export const HOVER_GLASS_PRESS_MAX_SCALE = 1.06;
// Arrastar com o botão pressionado: segue o ponteiro até este teto (px).
export const HOVER_GLASS_DRAG_MAX_PX = 3;
// Saída do hover (fade do aro/reflexo), ms.
export const HOVER_GLASS_FADE_MS = 220;
// Switches líquidos (lib/liquidSlider.web.ts — GlassSegmented e
// GlassSwitch): o polegar desliza numa mola própria (um pouco de overshoot) e,
// enquanto anda ou está pressionado, "levanta" como lente de vidro POR CIMA
// das opções — cresce, refrata/amplia o que passa embaixo e estica com a
// velocidade; parado, volta a ser a pílula sólida.
export const LIQUID_SLIDER_SPRING_STIFFNESS = 420;
export const LIQUID_SLIDER_SPRING_DAMPING = 26;
// Lente com o polegar levantado: amplia por igual o que passa embaixo
// (fração — 0.1 ≈ 1,11×) e dobra um pouco (px) numa faixa estreita da borda.
export const LIQUID_SLIDER_MAGNIFY = 0.1;
export const LIQUID_SLIDER_EDGE_REFRACTION = 3;
export const LIQUID_SLIDER_BEZEL = 5;
// Ondulação (px, só na borda da lente) ao levantar.
export const LIQUID_SLIDER_WOBBLE = 3;
// Estica no eixo do movimento até este tanto (px; afina metade disso no
// outro eixo), atingido nesta velocidade (px/s).
export const LIQUID_SLIDER_STRETCH_PX = 10;
export const LIQUID_SLIDER_STRETCH_SPEED = 900;
// Arrastar: começa depois deste tanto (px — abaixo disso é clique) e passa
// das pontas no máx. este tanto, elástico.
export const LIQUID_SLIDER_DRAG_THRESHOLD_PX = 4;
export const LIQUID_SLIDER_OVERDRAG_PX = 6;

// ── Curtir (components/LikeHeart.tsx) ────────────────────────────────
// Ao curtir, o coração dá uma volta em profundidade (eixo vertical, como uma
// moeda) com um leve "pulo" e só no fim fica vermelho.
export const LIKE_SPIN_MS = 560;

// ── Feed ──────────────────────────────────────────────────────────────
export const FEED_PAGE_SIZE = 20;

// Vida útil (em dias) do pin de cada categoria no mapa: passado esse prazo o
// pin já encolheu quase ao máximo (ver map.tsx e o decaimento em
// leafletHtml.ts). Categorias fora daqui — como "evento", que já tem vida
// própria marcada pelas `event_dates` — ficam sempre no tamanho normal.
export const CATEGORY_LIFESPAN_DAYS: Partial<Record<PostCategory, number>> = {
  recomendacao: 30,
  venda: 60,
  perdidos: 15,
  seguranca: 15,
};
// Nunca encolhe abaixo de 45% do tamanho normal — perto disso o pin vira
// um pontinho difícil de ver/tocar, então a "quase expiração" já basta
// pra sinalizar (não precisa chegar a quase sumir).
export const MIN_PIN_SCALE = 0.45;
// Acima desse número de pins colididos, o cluster vira símbolo de pilha em
// vez de leque (ver leafletHtml.ts).
export const STACK_THRESHOLD = 6;

// ── Mapa: busca, filtros e tela cheia (ver app/(tabs)/map.tsx) ────────
// Altura do mapa na visão normal (o resto da tela é busca + resultados).
export const MAP_HEIGHT_MOBILE = 400;
export const MAP_HEIGHT_WIDE = 540;
// Largura da barra lateral na tela cheia (só desktop).
export const MAP_FULLSCREEN_SIDEBAR_WIDTH = 392;
// Zoom ao focar um resultado da busca no mapa.
export const MAP_FOCUS_ZOOM = 17;
// Quantas buscas recentes de tipo de evento ficam guardadas no filtro.
export const MAP_RECENT_TYPE_SEARCHES_MAX = 6;
// Itens da lista "nesta área" abaixo do mapa (os pins não têm esse teto).
export const MAP_LIST_LIMIT = 40;
// Altura de uma linha compacta da lista do mapa — ponto de partida da
// animação do post que se expande no lugar dele (tela cheia).
export const MAP_RESULT_ROW_HEIGHT = 74;
export const MAP_DETAIL_EXPAND_MS = 280;
// Rolagem repassada da faixa à direita do mapa (desktop): fração da
// distância restante percorrida a cada quadro (maior = mais seco).
export const MAP_WHEEL_SMOOTHING = 0.18;
// Cache dos pins do recorte (ver lib/mapPinsCache.ts): cada busca pede uma
// área maior que a visível (esta fração da largura/altura a mais de cada
// lado), e pans/zooms que caem dentro dela são servidos da memória por até
// MAP_PINS_CACHE_TTL_MS, sem nova requisição.
export const MAP_PINS_PREFETCH_PADDING = 0.5;
export const MAP_PINS_CACHE_TTL_MS = 60_000;
// Espelho de MAP_BOUNDS_LIMIT (backend/app/core/config.py): resposta com
// esse tanto de pins pode ter sido cortada, então a área não vira cache.
export const MAP_PINS_SERVER_LIMIT = 300;
// Bairro do centro do mapa (subtítulo): casas decimais da chave do cache
// local (3 ≈ 110 m) e espera depois do pan antes de resolver.
export const MAP_NEIGHBORHOOD_CACHE_PRECISION = 3;
export const MAP_NEIGHBORHOOD_RESOLVE_DELAY_MS = 600;
// Câmera "em órbita" ao selecionar um post na tela cheia (ver
// components/leafletHtml.ts::startOrbit): inclinação (graus, máx. 60 no
// MapLibre), giro lento contínuo enquanto o pin segue selecionado, e quanto
// dura a volta à visão ortogonal (rolar a roda ou desmarcar).
export const MAP_ORBIT_PITCH = 55;
export const MAP_ORBIT_DEGREES_PER_SECOND = 2.5;
export const MAP_ORBIT_RESET_MS = 700;
// Pin sob o mouse (ou tocado): cresce até este tamanho (1 = normal; pins
// encolhidos por idade também chegam aqui) numa animação curta, em vez de
// pular de tamanho.
export const MAP_PIN_HOVER_SCALE = 1.12;
export const MAP_PIN_GROW_MS = 180;
// Balão do pin: surge crescendo a partir da cauda, rápido (ms).
export const MAP_POPUP_GROW_MS = 150;

// ── Eventos (ver components/EventTypeSelect.tsx) ─────────────────────
// Mesmos limites de backend/app/core/config.py (EVENT_TYPE_*).
export const EVENT_TYPE_NAME_MAX_LENGTH = 30;
export const EVENT_TYPES_MAX_PER_EVENT = 5;
// Paleta das tags de tipo — espelho de backend/app/core/config.py
// (EVENT_TYPE_COLORS), MESMA ordem: a cor real vem gravada do backend; isto
// só serve pra prever a cor de uma tag nova no formulário, antes de existir.
export const EVENT_TYPE_COLORS = [
  '#8B5CF6', '#EC4899', '#F97316', '#0EA5E9', '#0D9488', '#16A34A',
  '#D97706', '#6366F1', '#C026D3', '#0891B2', '#65A30D',
];
// Atraso entre cada tag "pulando" pra fora do "+N" (ver components/EventTypeBurst.tsx).
export const EVENT_TYPE_BURST_STAGGER_MS = 45;
// Segurar o dedo por quanto tempo abre as tags no celular.
export const EVENT_TYPE_BURST_LONG_PRESS_MS = 350;

// ── Avaliação do app (ver lib/useRateForm.ts) ────────────────────────
export const RATE_COMMENT_MAX_LENGTH = 1000;

// ── Denúncias (ver components/ReportModal.tsx) ───────────────────────
// Diferente de RATE_COMMENT_MAX_LENGTH acima — regra própria, não é a mesma.
export const REPORT_COMMENT_MAX_LENGTH = 3000;

// ── Enquetes (ver components/PollEditor.tsx) ─────────────────────────
export const MAX_POLL_OPTIONS = 10;

// ── Publicação (ver app/(tabs)/publish.tsx) ──────────────────────────
export const MAX_POST_MEDIA = 10;

// ── Comentários (ver app/post/[id].tsx) ──────────────────────────────
// Além dessa profundidade, não indenta mais (evita "escada" infinita).
export const MAX_COMMENT_INDENT_DEPTH = 4;

// ── Ajuda / chamados de suporte (ver app/help/index.tsx) ─────────────
export const MAX_TICKET_SUBJECT = 120;
export const MAX_TICKET_MESSAGE = 2000;

// ── Visualizador de mídia (ver components/ImageViewerModal.tsx) ──────
// Distância (px) de swipe pra trocar/fechar a mídia em tela cheia.
export const IMAGE_VIEWER_SWIPE_THRESHOLD = 50;

// ── Onboarding (ver app/(auth)/welcome.tsx) ──────────────────────────
// Abaixo desse total de contas, expor o número exato faria a rede parecer
// vazia — troca por uma mensagem de "comunidade em formação".
export const ESTABLISHED_COMMUNITY_THRESHOLD = 500;

// ── Analytics de uso (ver lib/analytics.ts) ──────────────────────────
// Intervalo de flush do buffer de eventos (telas, cliques, buscas) pro
// backend — além disso, um flush também é forçado ao ir pra background.
export const ANALYTICS_FLUSH_INTERVAL_MS = 20000;

// ── Chat (ver components/ChatView.tsx) ───────────────────────────────
export const CHAT_INPUT_MIN_HEIGHT = 40;
export const CHAT_INPUT_LINE_HEIGHT = 18;
// 10 linhas de texto + padding vertical do input (10 em cima, 10 embaixo)
export const CHAT_INPUT_MAX_HEIGHT = CHAT_INPUT_LINE_HEIGHT * 10 + 20;
// Janela (ms) pra um segundo toque contar como duplo-toque-pra-reagir.
export const CHAT_DOUBLE_TAP_MS = 400;

// ── Vendas (ver app/(tabs)/publish.tsx, app/(tabs)/index.tsx,
// components/SaleRadiusModal.tsx, components/SaleGridCard.tsx) ──────────
export const SALE_MIN_PHOTOS = 1;
export const SALE_PRODUCT_NAME_MAX_LENGTH = 120;
// Slider de alcance do modal de raio (SaleRadiusModal) — de 1 até este máximo.
export const SALE_RADIUS_MIN_KM = 1;
export const SALE_RADIUS_MAX_KM = 100;
// Posição inicial do slider ao abrir o modal — nada é aplicado de fato até o
// usuário confirmar (o padrão do feed continua sendo só o bairro).
export const SALE_DEFAULT_RADIUS_KM = 5;

// ── Anúncios: configurador de duração/desconto (ver
// app/advertise/customize.tsx) — espelham constantes homônimas em
// `ads-backend/app/core/config.py` (ver services/ad_pricing.py); mantidas
// em sincronia manualmente, não importadas (serviços/linguagens separados).
export const AD_COMBO_DISCOUNT_PCT = 15;
export const AD_DURATION_PRESETS = [7, 15, 30, 90];
// Duração máxima de uma campanha: 720 dias (2 anos) — mesmo limite validado
// em `QuoteRequest`/`CampaignCreateBase` no ads-backend.
export const AD_MAX_DURATION_DAYS = 720;
// Escala não-linear do slider de duração: dá espaço proporcional pros
// presets mais comuns (7/15/30/90 dias) em vez de espremê-los nos primeiros
// ~12% de uma escala linear até 720 dias. Cada ponto é [posição 0-1, dias].
export const AD_DURATION_SCALE: [number, number][] = [
  [0, 1],
  [0.22, 7],
  [0.42, 15],
  [0.62, 30],
  [0.82, 90],
  [1, AD_MAX_DURATION_DAYS],
];
// Pontos do gráfico de desconto (espelha `DURATION_DISCOUNT_ANCHORS` em
// `ads-backend/app/services/ad_pricing.py`) — só ilustrativo, não afeta o
// preço de verdade (esse sempre vem da cotação do backend).
export const AD_DISCOUNT_CHART_POINTS: { days: number; pct: number }[] = [
  { days: 1, pct: 0 },
  { days: 30, pct: 5 },
  { days: 90, pct: 15 },
  { days: 180, pct: 22 },
  { days: 365, pct: 30 },
  { days: 720, pct: 40 },
];

// ─── Menus de contexto (components/ActionMenu.tsx) ─────────────────────────
// Abrem colados no botão que os originou; duração do "aparecer".
export const ACTION_MENU_APPEAR_MS = 140;
export const ACTION_MENU_GAP = 6;
