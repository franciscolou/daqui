// Rótulos em português dos enums do backend, num só lugar.

export const REPORT_STATUS_FILTERS = [
  { key: '', label: 'Todas' },
  { key: 'pending', label: 'Pendentes' },
  { key: 'reviewed', label: 'Revisadas' },
  { key: 'dismissed', label: 'Descartadas' },
];

export const REPORT_TYPE_FILTERS = [
  { key: '', label: 'Todos os tipos' },
  { key: 'post', label: 'Publicações' },
  { key: 'comment', label: 'Comentários' },
  { key: 'user', label: 'Perfis' },
  { key: 'ad', label: 'Anúncios' },
];

export const REPORT_STATUS_LABEL: Record<string, string> = {
  pending: 'Pendente',
  reviewed: 'Revisada',
  dismissed: 'Descartada',
};

export const REPORT_TARGET_LABEL: Record<string, string> = {
  post: 'Publicação',
  comment: 'Comentário',
  user: 'Perfil',
  ad: 'Anúncio',
};

export const REPORT_REASON_LABEL: Record<string, string> = {
  offensive: 'Ofensivo e/ou propaga ódio',
  wrong_category: 'Está na categoria errada',
  spam: 'É spam',
  harmful: 'É nocivo para a comunidade',
  fake: 'É uma conta falsa/fake',
  not_neighbor: 'Essa pessoa não é moradora desse bairro',
  harmful_person: 'Essa pessoa é nociva para a comunidade',
};

export const TICKET_STATUS_FILTERS = [
  { key: '', label: 'Todos' },
  { key: 'pending', label: 'Pendentes' },
  { key: 'answered', label: 'Respondidos' },
];

export const TICKET_STATUS_LABEL: Record<string, string> = {
  pending: 'Pendente',
  answered: 'Respondido',
};

export const CATEGORY_LABEL: Record<string, string> = {
  geral: 'Geral',
  aviso: 'Aviso',
  seguranca: 'Segurança',
  evento: 'Evento',
  recomendacao: 'Recomendação',
  venda: 'Venda',
  pets: 'Pets',
  ajuda: 'Ajuda',
  perdidos: 'Perdidos',
  enquete: 'Enquete',
};

// Filtros predefinidos da Auditoria, separados em dois grupos (ver Audit.tsx):
// i) gerenciamento do propósito da plataforma — contas/conteúdo do Daqui —
// e ii) contas da própria moderação (staff). Cada grupo tem seu próprio
// "Todos", que limpa somente as seleções daquela categoria.
export const AUDIT_ACTION_FILTERS_PLATFORM = [
  { key: '', label: 'Todos' },
  { key: 'review_delete', label: 'Exclusão de avaliação' },
  { key: 'report_resolve', label: 'Denúncia resolvida' },
  { key: 'report_dismiss', label: 'Denúncia descartada' },
  { key: 'report_delete', label: 'Exclusão de denúncia' },
  { key: 'post_delete', label: 'Exclusão de post' },
  { key: 'comment_delete', label: 'Exclusão de comentário' },
  { key: 'post_restore', label: 'Restauração de post' },
  { key: 'comment_restore', label: 'Restauração de comentário' },
  { key: 'user_suspend', label: 'Suspensão de conta' },
  { key: 'user_unsuspend', label: 'Reativação de conta' },
  { key: 'user_delete', label: 'Exclusão de conta' },
  { key: 'ticket_reply', label: 'Resposta de chamado' },
  { key: 'legal_update', label: 'Termos e privacidade' },
  { key: 'legal_request_create', label: 'Cadastro de solicitação legal' },
  { key: 'legal_request_update', label: 'Atualização de solicitação legal' },
  { key: 'legal_hold_set', label: 'Preservação legal' },
  { key: 'legal_hold_release', label: 'Fim de preservação legal' },
];

export const AUDIT_ACTION_FILTERS_STAFF = [
  { key: '', label: 'Todos' },
  { key: 'staff_invite', label: 'Convite de conta de staff' },
  { key: 'staff_invite_accepted', label: 'Ativação de conta de staff' },
  { key: 'staff_username_change', label: 'Troca de usuário de staff' },
  { key: 'staff_suspend', label: 'Suspensão de conta de staff' },
  { key: 'staff_unsuspend', label: 'Reativação de conta de staff' },
  { key: 'staff_delete', label: 'Exclusão de conta de staff' },
];

export const AUDIT_ACTION_FILTERS = [
  ...AUDIT_ACTION_FILTERS_PLATFORM,
  ...AUDIT_ACTION_FILTERS_STAFF,
];

export const AUDIT_ACTION_LABEL: Record<string, string> = Object.fromEntries(
  AUDIT_ACTION_FILTERS.filter((f) => f.key).map((f) => [f.key, f.label]),
);

// Verbo usado na frase-resumo de cada ação, com e sem usuário afetado
// (algumas denúncias antigas podem não ter um usuário associado).
export const AUDIT_ACTION_VERB: Record<string, string> = {
  review_delete: 'excluiu a avaliação de',
  report_resolve: 'marcou como resolvida uma denúncia sobre',
  report_dismiss: 'descartou uma denúncia sobre',
  report_delete: 'excluiu uma denúncia sobre',
  post_delete: 'excluiu um post de',
  comment_delete: 'excluiu um comentário de',
  post_restore: 'restaurou um post de',
  comment_restore: 'restaurou um comentário de',
  user_suspend: 'suspendeu a conta de',
  user_unsuspend: 'reativou a conta de',
  user_delete: 'excluiu a conta de',
  ticket_reply: 'respondeu um chamado de',
  // Alvo é a própria conta recém-criada (quem ativa o convite é quem o
  // aceita) — o texto evita "ativou o convite de @fulano" repetindo @fulano.
  staff_invite_accepted: 'ativou o convite e criou a própria conta de staff:',
  staff_username_change: 'alterou o nome de usuário de',
  staff_suspend: 'suspendeu a conta de staff de',
  staff_unsuspend: 'reativou a conta de staff de',
  staff_delete: 'excluiu a conta de staff de',
  legal_hold_set: 'preservou por determinação legal um conteúdo de',
  legal_hold_release: 'encerrou a preservação legal de um conteúdo de',
};

export const AUDIT_ACTION_VERB_NO_TARGET: Record<string, string> = {
  review_delete: 'excluiu uma avaliação',
  report_resolve: 'marcou uma denúncia como resolvida',
  report_dismiss: 'descartou uma denúncia',
  report_delete: 'excluiu uma denúncia',
  post_delete: 'excluiu um post',
  comment_delete: 'excluiu um comentário',
  user_suspend: 'suspendeu uma conta',
  user_unsuspend: 'reativou uma conta',
  user_delete: 'excluiu uma conta',
  ticket_reply: 'respondeu um chamado',
  staff_invite: 'convidou uma nova conta de staff',
  staff_username_change: 'alterou o nome de usuário de uma conta de staff',
  staff_suspend: 'suspendeu uma conta de staff',
  staff_unsuspend: 'reativou uma conta de staff',
  staff_delete: 'excluiu uma conta de staff',
  legal_update: 'atualizou um documento legal',
  legal_request_create: 'cadastrou uma solicitação legal',
  legal_request_update: 'atualizou uma solicitação legal',
  legal_hold_set: 'preservou um conteúdo por determinação legal',
  legal_hold_release: 'encerrou a preservação legal de um conteúdo',
};

export const STAFF_RANK: Record<string, number> = {
  moderador: 1,
  administrador: 2,
  owner: 3,
};

export const STAFF_ROLE_LABEL: Record<string, string> = {
  moderador: 'Moderador',
  administrador: 'Administrador',
  owner: 'Owner',
};

// Opções do filtro de cargo na tela de Equipe — mesma ordem de STAFF_RANK,
// do mais alto pro mais baixo (Owner primeiro).
export const STAFF_ROLE_FILTERS = [
  { key: '', label: 'Todos' },
  { key: 'owner', label: 'Owner' },
  { key: 'administrador', label: 'Administrador' },
  { key: 'moderador', label: 'Moderador' },
];

// Chaves de rota normalizadas (ver frontend/lib/analytics.ts::normalizeScreen)
// — usado pela aba Analytics. Chave desconhecida cai no valor cru (ver
// screens/Analytics.tsx), então não precisa cobrir toda rota do app aqui.
export const SCREEN_LABEL: Record<string, string> = {
  '(tabs)/index': 'Feed',
  '(tabs)/search': 'Busca',
  '(tabs)/publish': 'Publicar',
  '(tabs)/notifications': 'Novidades',
  '(tabs)/messages': 'Mensagens',
  '(tabs)/map': 'Mapa',
  '(tabs)/profile': 'Perfil (próprio)',
  '[handle]/index': 'Perfil de usuário',
  '[handle]/post/[publicId]': 'Post',
  // Chaves de antes do perfil em /@username — ainda presentes no histórico.
  'user/[username]': 'Perfil de usuário',
  '[username]/post/[publicId]': 'Post',
  'ad/[id]': 'Anúncio',
  'poll/[id]': 'Enquete',
  'messages/[username]/index': 'Conversa',
  'messages/[username]/info': 'Info da conversa',
  'messages/[username]/media': 'Mídia da conversa',
  'groups/index': 'Grupos (descobrir)',
  'groups/new': 'Criar grupo',
  'groups/[publicId]/index': 'Chat do grupo',
  'groups/[publicId]/info': 'Info do grupo',
  'groups/[publicId]/media': 'Mídia do grupo',
  'neighbors/index': 'Vizinhos',
  'rate/index': 'Avaliar o app',
  'help/index': 'Ajuda',
  'forward/[postId]': 'Encaminhar post',
  'quote/[postId]': 'Citar post',
  'advertise/index': 'Anuncie conosco',
  'advertise/customize': 'Configurar anúncio',
  'advertise/checkout': 'Checkout de anúncio',
  'advertise/checkout/success': 'Anúncio confirmado',
  'advertise/dashboard/index': 'Meus anúncios',
  'advertise/dashboard/[token]': 'Painel de campanha',
  'advertise/dashboard/edit/[token]': 'Editar campanha',
  settings: 'Configurações',
  'legal/terms': 'Termos de uso',
  'legal/privacy': 'Privacidade',
};

// Plataformas reportadas por lib/analytics.ts (Platform.OS do frontend).
export const PLATFORM_LABEL: Record<string, string> = {
  web: 'Web',
  ios: 'iOS',
  android: 'Android',
};

export const PLATFORM_FILTERS = [
  { key: '', label: 'Todas' },
  { key: 'web', label: 'Web' },
  { key: 'ios', label: 'iOS' },
  { key: 'android', label: 'Android' },
];

// Rótulos de cliques rastreados (ver frontend/lib/analytics.ts::trackClick,
// call sites em PostCard/publish/comentários/mensagens/grupos/tab bar).
export const CLICK_LABEL: Record<string, string> = {
  like_post: 'Curtir post',
  unlike_post: 'Descurtir post',
  repost_post: 'Repostar',
  unrepost_post: 'Desfazer repost',
  comment_post: 'Comentar',
  reply_comment: 'Responder comentário',
  publish_post: 'Publicar post',
  send_message: 'Enviar mensagem',
  send_group_message: 'Enviar mensagem (grupo)',
  join_group: 'Entrar em grupo',
  tab_index: 'Aba Feed',
  tab_search: 'Aba Busca',
  tab_publish: 'Aba Publicar',
  tab_notifications: 'Aba Novidades',
  tab_messages: 'Aba Mensagens',
};

export function statusTone(status: string): 'green' | 'amber' | 'red' | 'neutral' {
  if (status === 'pending') return 'amber';
  if (status === 'reviewed' || status === 'answered' || status === 'approved') return 'green';
  if (status === 'dismissed' || status === 'rejected') return 'red';
  return 'neutral';
}

// ── Registro de moderação e transparência ─────────────────────────────
// Motivos padronizados de remoção (espelham a seção 5 dos termos de uso e
// models/moderation.py::ModerationReason no backend).
export const MODERATION_REASON_LABEL: Record<string, string> = {
  illegal: 'Conteúdo ilegal',
  hate: 'Discriminação, ódio ou incitação à violência',
  harassment: 'Ofensa, difamação ou assédio',
  scam: 'Golpe ou fraude',
  spam: 'Spam',
  privacy: 'Privacidade ou imagem de terceiros',
  impersonation: 'Falsa identidade',
  malware: 'Vírus ou programa malicioso',
  wrong_category: 'Categoria errada',
  other: 'Outro motivo',
};

export const MODERATION_ORIGIN_LABEL: Record<string, string> = {
  report: 'Denúncia',
  proactive: 'Iniciativa da moderação',
  court_order: 'Ordem judicial',
  extrajudicial_notice: 'Notificação extrajudicial',
};

/** Motivo de remoção sugerido a partir do motivo da denúncia. */
export const REASON_FROM_REPORT: Record<string, string> = {
  offensive: 'harassment',
  spam: 'spam',
  harmful: 'hate',
  wrong_category: 'wrong_category',
};

export const LEGAL_REQUEST_KIND_LABEL: Record<string, string> = {
  court_order: 'Ordem judicial',
  extrajudicial_notice: 'Notificação extrajudicial',
};

export const LEGAL_REQUEST_SUBJECT_LABEL: Record<string, string> = {
  removal: 'Remoção de conteúdo',
  data_disclosure: 'Fornecimento de dados',
  preservation: 'Preservação de conteúdo ou dados',
  other: 'Outro pedido',
};

export const LEGAL_REQUEST_STATUS_LABEL: Record<string, string> = {
  pending: 'Pendente',
  complied: 'Cumprida',
  partially_complied: 'Cumprida em parte',
  contested: 'Contestada',
  rejected: 'Não atendida',
};

export const APPEAL_OUTCOME_LABEL: Record<string, string> = {
  reversed: 'Aceito (medida revertida)',
  upheld: 'Negado (medida mantida)',
};
