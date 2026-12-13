// Cores de marca — iguais nos dois temas
const brand = {
  primary: '#22C55E',
  primaryDark: '#16A34A',
  primaryDeep: '#15803D',

  accent: '#F97316',
  indigo: '#6366F1',

  success: '#10B981',
  warning: '#F59E0B',
  error: '#EF4444',
  info: '#3B82F6',
  // ✓✓ "lida" (ver ChatView::MessageStatusIcon): sobre o balão verde da
  // própria mensagem precisa de um azul claro pra contrastar.
  readReceipt: '#3B82F6',
  readReceiptOnBubble: '#7DD3FC',

  gradient: {
    primary: ['#22C55E', '#16A34A'] as const,
    warm: ['#F97316', '#EF4444'] as const,
    cool: ['#6366F1', '#3B82F6'] as const,
    hero: ['#16A34A', '#22C55E', '#4ADE80'] as const,
    dark: ['#0F172A', '#1E293B'] as const,
  },

  category: {
    geral: '#6366F1',
    aviso: '#EF4444',
    seguranca: '#F97316',
    evento: '#8B5CF6',
    recomendacao: '#22C55E',
    venda: '#F59E0B',
    pets: '#EC4899',
    ajuda: '#3B82F6',
    perdidos: '#14B8A6',
    enquete: '#0EA5E9',
  },
};

export const lightColors = {
  ...brand,
  primaryLight: '#DCFCE7',
  primaryFaint: '#F0FDF4',
  accentLight: '#FFF7ED',
  indigoLight: '#EEF2FF',

  background: '#F8FAFC',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  // Blocos de carregamento (components/Skeleton.tsx).
  skeleton: '#E2E8F0',
  border: '#CBD5E1',
  borderLight: '#DCE3EC',

  // Destaque de alerta/urgente (pastéis no claro, tingido no escuro)
  dangerSurface: '#FFF1F0',
  dangerSurfaceStrong: '#FFE4E1',
  dangerBorder: '#FECACA',
  dangerBorderStrong: '#FCA5A5',
  dangerIconBg: '#FEE2E2',
  dangerTitle: '#B91C1C',
  dangerBody: '#7F1D1D',

  text: '#0F172A',
  textSecondary: '#475569',
  textTertiary: '#64748B',
  textInverse: '#FFFFFF',

  // Nome de quem mandou a mensagem no chat de grupo — uma cor fixa por
  // pessoa, sorteada pelo id (ver components/ChatView.tsx::senderColor).
  chatSenderNames: [
    '#DC2626', '#EA580C', '#B45309', '#15803D', '#0F766E', '#0369A1',
    '#4F46E5', '#7C3AED', '#C026D3', '#DB2777', '#65A30D', '#0891B2',
  ],

  // Material "liquid glass" de popovers, menus, tooltips e diálogos animados
  // (ver lib/glass.tsx): fundo translúcido + desfoque do que está atrás,
  // aro claro e um brilho na borda de cima, como vidro curvo.
  glass: {
    // Véu forte o bastante pra cor do que está atrás (pin vermelho, foto)
    // não competir com o conteúdo do popover — o vidro fica no desfoque e na
    // refração da borda.
    fill: 'rgba(255,255,255,0.62)',
    // Nativo sem backdrop-filter na View: o BlurView faz o desfoque e este
    // tom vai por cima, mais leve.
    fillNative: 'rgba(255,255,255,0.70)',
    border: 'rgba(255,255,255,0.75)',
    edge: 'rgba(15,23,42,0.08)',
    highlight: 'rgba(255,255,255,0.95)',
    sheen: ['rgba(255,255,255,0.55)', 'rgba(255,255,255,0.08)', 'rgba(255,255,255,0)'] as readonly [string, string, string],
    shadow: '0px 18px 40px rgba(15,23,42,0.16), 0px 2px 8px rgba(15,23,42,0.08)',
    blurTint: 'light' as 'light' | 'dark',
    // Hover global (lib/hoverGlass.web.ts): fio de luz no aro do lado do
    // cursor + eco oposto, contorno fino e um véu de brilho na diagonal.
    hoverHighlight: 'rgba(255,255,255,1)',
    hoverEcho: 'rgba(255,255,255,0.55)',
    hoverEdge: 'rgba(15,23,42,0.07)',
    hoverSheen: 'rgba(255,255,255,0.32)',
    // Lente do polegar dos switches líquidos (lib/liquidSlider.web.ts): quase
    // transparente — o que dá o vidro é a refração, um véu forte lavaria o
    // rótulo ampliado embaixo.
    lensTint: 'rgba(255,255,255,0.12)',
    // Diálogos (GlassBackdrop interactive={false}): vidro fosco, quase
    // opaco — sobre o fundo escurecido a lente/brilho lavavam o card.
    dialogFill: 'rgba(255,255,255,0.95)',
    // Painel grande em cima do mapa (components/MapFullscreen): ainda vidro
    // (refração/desfoque por baixo), mas com véu forte o bastante pra ler
    // texto comprido e pra cor vir do tema do app, não do mapa — neutro no
    // claro, o azul-marinho do fundo no escuro.
    sheetFill: 'rgba(244,246,249,0.90)',
  },

  // Escurecimento atrás de todo modal/diálogo (o mesmo nos dois temas — é o
  // do modal de avaliação, que ficou de padrão). Use sempre este, nunca um
  // rgba solto, senão cada modal escurece de um jeito.
  scrim: 'rgba(2,6,23,0.78)',

  shadow: {
    sm: { boxShadow: '0px 1px 4px rgba(0,0,0,0.06)' },
    md: { boxShadow: '0px 4px 12px rgba(0,0,0,0.08)' },
    lg: { boxShadow: '0px 8px 24px rgba(0,0,0,0.12)' },
  },
};

export const darkColors: typeof lightColors = {
  ...brand,
  primaryLight: 'rgba(34,197,94,0.30)',
  primaryFaint: 'rgba(34,197,94,0.14)',
  accentLight: 'rgba(249,115,22,0.16)',
  indigoLight: 'rgba(99,102,241,0.18)',

  background: '#0B1220',
  surface: '#111A2E',
  surfaceElevated: '#1B2740',
  skeleton: '#1F2B44',
  border: '#243049',
  borderLight: '#1A2336',

  // Destaque de alerta/urgente adaptado ao escuro (vermelho tingido, legível)
  dangerSurface: 'rgba(239,68,68,0.12)',
  dangerSurfaceStrong: 'rgba(239,68,68,0.20)',
  dangerBorder: 'rgba(239,68,68,0.35)',
  dangerBorderStrong: 'rgba(239,68,68,0.55)',
  dangerIconBg: 'rgba(239,68,68,0.22)',
  dangerTitle: '#FCA5A5',
  dangerBody: '#FCA5A5',

  text: '#F1F5F9',
  textSecondary: '#9FB0C3',
  textTertiary: '#8697AD',
  textInverse: '#0B1220',

  chatSenderNames: [
    '#F87171', '#FB923C', '#FBBF24', '#4ADE80', '#2DD4BF', '#38BDF8',
    '#818CF8', '#A78BFA', '#E879F9', '#F472B6', '#A3E635', '#22D3EE',
  ],

  glass: {
    fill: 'rgba(22,32,54,0.70)',
    fillNative: 'rgba(22,32,54,0.74)',
    border: 'rgba(255,255,255,0.16)',
    edge: 'rgba(0,0,0,0.35)',
    highlight: 'rgba(255,255,255,0.22)',
    sheen: ['rgba(255,255,255,0.14)', 'rgba(255,255,255,0.03)', 'rgba(255,255,255,0)'] as readonly [string, string, string],
    shadow: '0px 18px 44px rgba(0,0,0,0.55), 0px 2px 8px rgba(0,0,0,0.35)',
    blurTint: 'dark' as 'light' | 'dark',
    hoverHighlight: 'rgba(255,255,255,0.34)',
    hoverEcho: 'rgba(255,255,255,0.12)',
    hoverEdge: 'rgba(255,255,255,0.06)',
    hoverSheen: 'rgba(255,255,255,0.06)',
    lensTint: 'rgba(255,255,255,0.05)',
    dialogFill: 'rgba(17,26,46,0.95)',
    sheetFill: 'rgba(11,18,32,0.88)',
  },

  scrim: 'rgba(2,6,23,0.78)',

  shadow: {
    sm: { boxShadow: '0px 1px 4px rgba(0,0,0,0.40)' },
    md: { boxShadow: '0px 4px 12px rgba(0,0,0,0.50)' },
    lg: { boxShadow: '0px 8px 24px rgba(0,0,0,0.60)' },
  },
};

export type Palette = typeof lightColors;

// Compatibilidade: telas ainda não migradas usam o tema claro.
export const Colors = lightColors;
