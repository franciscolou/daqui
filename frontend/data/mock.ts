// import type: só tipos, sem ciclo em tempo de execução (lib/api.ts importa
// `Post` daqui — ver SharedPost/SharedComment usados em Post.quotedPost/quotedComment).
import type { SharedComment, SharedPost } from '../lib/api';

export type PostCategory =
  | 'geral'
  | 'aviso'
  | 'seguranca'
  | 'evento'
  | 'recomendacao'
  | 'venda'
  | 'pets'
  | 'ajuda'
  | 'perdidos'
  | 'enquete';

export interface PollOption {
  id: string;
  text: string;
  votesCount: number;
}

export interface Poll {
  multiple: boolean;
  closesAt: string; // ISO
  closed: boolean;
  totalVotes: number;
  options: PollOption[];
  myVotes: string[]; // ids das opções em que o usuário votou
}

export interface User {
  id: string;
  username: string;      // identificador único (sem espaços)
  name: string;          // nome de exibição livre
  bio?: string;
  avatar: string;
  cover?: string;
  neighborhood: string;
  city?: string;
  state?: string;
  badge?: 'resident' | 'leader' | 'business';
  // Conta empresarial (marca): CNPJ, nunca "Morador", sem localização pública;
  // `neighborhood` vira o bairro de atuação opcional (vazio = feed "perto de mim").
  accountType?: 'personal' | 'business';
  cnpj?: string;              // só dígitos; só em /auth/me de conta empresarial
  verified: boolean;
  joinedAt: string;
  postsCount: number;
  interactionsCount: number;
  latitude?: number;          // coordenadas do usuário (só /auth/me e vizinhos do bairro)
  longitude?: number;
  locked?: boolean;           // perfil de outro bairro: só nome, @username, foto e nº de posts
  isBlocked?: boolean;        // quem vê bloqueou este usuário (ver api.blockUser)
  twoFactorEnabled?: boolean; // só presente em /auth/me (conta do próprio usuário)
  hasPassword?: boolean;      // false = conta via Google que nunca definiu senha própria; só em /auth/me
  hasAdCampaigns?: boolean;   // já contratou anúncio com este e-mail ("Meus anúncios" na sidebar); só em /auth/me
  pendingNotice?: string;     // aviso de moderação (post/comentário removido), só em /auth/me
  email?: string;             // só presente em /auth/me — usado p/ escopar "Meus anúncios" no ads-backend
  // Privacidade e preferências de notificação — só presentes em /auth/me (tela Configurações).
  showLocation?: boolean;
  searchable?: boolean;
  hideResidentBadge?: boolean;
  notifyLikes?: boolean;
  notifyComments?: boolean;
  notifyMessages?: boolean;
  notifyNeighborhoodAlerts?: boolean;
  // "Incluir redondezas": inclui bairros vizinhos no feed e torna o usuário
  // elegível a avisos de post importante desses bairros.
  includeNearby?: boolean;
}

export interface PostMedia {
  url: string;
  type: 'image' | 'video';
}

// Tipo de evento ("Esporte", "Shows"...) — tag criada pelos próprios usuários.
export interface EventTypeRef {
  id: number;
  name: string;
  color: string; // "#RRGGBB", sorteada pelo backend na criação do tipo
}

export type AttendanceStatus = 'interested' | 'going';

export interface Post {
  id: string;
  // Identificador de URL (estilo Twitter, opaco) — usado em /post/{username}/status/{publicId}
  // no lugar de `id` pra não expor a posição sequencial do post.
  publicId: string;
  author: User;
  authorIsResident?: boolean; // autor mora no bairro deste post (selo de Morador)
  category: PostCategory;
  title?: string;
  content: string;
  media?: PostMedia[];
  createdAt: string;
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  // Pessoas distintas que viram o post (ver lib/postImpressions.ts).
  impressionsCount?: number;
  // Presença em evento: "Vou" (going) e "Quero ir" (interested).
  goingCount?: number;
  interestedCount?: number;
  myAttendance?: AttendanceStatus | null;
  neighborhood: string;
  distance: string;
  latitude?: number;          // coordenadas do local do post (quando validado no bairro)
  longitude?: number;
  liked: boolean;
  reposted?: boolean;
  // Preenchidos quando este post é uma citação (repost com comentário, estilo
  // Twitter) — no máximo um dos três.
  quotedPost?: SharedPost;
  quotedComment?: SharedComment;
  // Id do anúncio citado (ads-backend, serviço separado) — sem preview
  // embutido; resolvido no client via adsApi.getAdById.
  quotedAdId?: number;
  // Preenchidos só na timeline do perfil, quando este item aparece porque o
  // dono do perfil deu repost simples (sem citação) neste post de outro
  // autor — banner "fulano repostou" estilo Twitter.
  repostedBy?: User;
  repostedAt?: string;
  important?: boolean;
  // Campos específicos por categoria (vindos de `details` no backend)
  eventDates?: string[];      // ISO YYYY-MM-DD, um ou mais dias (evento)
  allDay?: boolean;           // evento o dia inteiro
  eventTime?: string;         // "HH:MM" quando não é o dia inteiro
  eventEndTime?: string;      // "HH:MM" opcional — fim do evento
  eventTypes?: EventTypeRef[]; // tipos (tags dos usuários) — só eventos
  placeName?: string;         // recomendação: nome do local
  location?: string;          // texto livre (evento, recomendação, venda, perdidos)
  price?: number;             // venda: preço em R$
  priceNegotiable?: boolean;  // venda: "Negociável"
  productName?: string;       // venda: nome do produto (obrigatório)
  // venda: quem pode ver — "neighborhood" (default, mesma regra do resto do
  // feed) ou "public" (qualquer pessoa dentro do raio que ela escolher).
  saleVisibility?: 'neighborhood' | 'public';
  // venda "vendido" / perdidos "encontrado" — ação manual do autor (ver
  // lib/postStatus.ts::getPostStatus, que combina isso com o "expirado"
  // automático de enquete/evento pra decidir o aviso mostrado no post).
  resolvedStatus?: 'sold' | 'found';
  poll?: Poll;                // enquete
}

// Chave de lista estável para um item de post: o mesmo `Post.id` pode
// aparecer duas vezes no feed/timeline (o post em si + um repost dele por
// outra pessoa, estilo Twitter — ver reposted_by/reposted_at), então usar só
// `post.id` como key colide. Combina com quem/quando repostou quando houver.
export function postListKey(post: Post): string {
  return post.repostedBy ? `${post.id}-repost-${post.repostedBy.id}-${post.repostedAt}` : post.id;
}

export interface Message {
  id: string;
  user: User;
  lastMessage: string;
  time: string;
  unread: number;
  online: boolean;
}

export interface Notification {
  id: string;
  type: 'like' | 'comment' | 'mention' | 'alert' | 'event' | 'welcome';
  user?: User;
  content: string;
  time: string;
  read: boolean;
  postId?: string;
}

export const CURRENT_USER: User = {
  id: 'u0',
  username: 'francisco',
  name: 'Francisco Gardenberg',
  avatar: 'https://i.pravatar.cc/150?img=68',
  neighborhood: 'Vila Madalena',
  badge: 'leader',
  verified: true,
  joinedAt: 'Março 2024',
  postsCount: 47,
  interactionsCount: 23,
};

export const USERS: User[] = [
  {
    id: 'u1',
    username: 'anapaula',
    name: 'Ana Paula Lima',
    avatar: 'https://i.pravatar.cc/150?img=47',
    neighborhood: 'Vila Madalena',
    badge: 'leader',
    verified: true,
    joinedAt: 'Jan 2023',
    postsCount: 134,
    interactionsCount: 89,
  },
  {
    id: 'u2',
    username: 'carlosmendes',
    name: 'Carlos Mendes',
    avatar: 'https://i.pravatar.cc/150?img=52',
    neighborhood: 'Pinheiros',
    badge: 'resident',
    verified: true,
    joinedAt: 'Mar 2023',
    postsCount: 28,
    interactionsCount: 14,
  },
  {
    id: 'u3',
    username: 'beatriz',
    name: 'Beatriz Santos',
    avatar: 'https://i.pravatar.cc/150?img=44',
    neighborhood: 'Vila Madalena',
    badge: 'business',
    verified: true,
    joinedAt: 'Jun 2022',
    postsCount: 256,
    interactionsCount: 41,
  },
  {
    id: 'u4',
    username: 'roberto',
    name: 'Roberto Alves',
    avatar: 'https://i.pravatar.cc/150?img=57',
    neighborhood: 'Jardins',
    badge: 'resident',
    verified: false,
    joinedAt: 'Ago 2023',
    postsCount: 12,
    interactionsCount: 7,
  },
  {
    id: 'u5',
    username: 'mariana',
    name: 'Mariana Costa',
    avatar: 'https://i.pravatar.cc/150?img=25',
    neighborhood: 'Vila Madalena',
    badge: 'resident',
    verified: true,
    joinedAt: 'Fev 2024',
    postsCount: 8,
    interactionsCount: 3,
  },
  {
    id: 'u6',
    username: 'thiago',
    name: 'Thiago Ferreira',
    avatar: 'https://i.pravatar.cc/150?img=61',
    neighborhood: 'Perdizes',
    badge: 'resident',
    verified: true,
    joinedAt: 'Nov 2022',
    postsCount: 55,
    interactionsCount: 32,
  },
];

export const POSTS: Post[] = [
  {
    id: 'p1',
    publicId: 'p1',
    author: USERS[0],
    category: 'aviso',
    title: 'Atenção: Obra na Rua Harmonia',
    content:
      'Pessoal, a prefeitura vai iniciar obras na Rua Harmonia amanhã às 8h. Previsão de 15 dias. Trânsito na rua será desviado pela Aspicuelta. Fiquem atentos! 🚧',
    createdAt: '2m atrás',
    likesCount: 47,
    commentsCount: 12,
    sharesCount: 8,
    neighborhood: 'Vila Madalena',
    distance: '200m',
    liked: false,
    important: false,
  },
  {
    id: 'p2',
    publicId: 'p2',
    author: USERS[2],
    category: 'recomendacao',
    title: 'Padaria incrível na Vila Madalena!',
    content:
      'Descobri a Padaria Levain na Rua Fradique Coutinho. O croissant de manteiga é de outro nível 🥐 Atendimento nota 10, aberta desde as 7h. Recomendo demais para o café da manhã!',
    media: [{ url: 'https://images.unsplash.com/photo-1555507036-ab1f4038808a?w=600', type: 'image' }],
    createdAt: '45m atrás',
    likesCount: 89,
    commentsCount: 23,
    sharesCount: 15,
    neighborhood: 'Vila Madalena',
    distance: '350m',
    liked: true,
  },
  {
    id: 'p3',
    publicId: 'p3',
    author: USERS[1],
    category: 'seguranca',
    title: 'Cuidado com golpe do WhatsApp',
    content:
      'ATENÇÃO: Estão circulando mensagens se passando pela síndica do Cond. Vista Verde pedindo dados bancários. Não responda! Já avisei a síndica real e ela está ciente. Compartilhem com os vizinhos! 🚨',
    createdAt: '1h atrás',
    likesCount: 156,
    commentsCount: 34,
    sharesCount: 67,
    neighborhood: 'Vila Madalena',
    distance: '180m',
    liked: false,
    important: true,
  },
  {
    id: 'p4',
    publicId: 'p4',
    author: USERS[4],
    category: 'pets',
    title: 'Cachorro desaparecido 😢',
    content:
      'Meu Golden Retriever, Thor, desapareceu ontem perto do Parque Villa-Lobos. Ele usa coleira azul e tem uma mancha branca no focinho. Quem viu por favor me chama! Recompensa de R$500 💛',
    media: [{ url: 'https://images.unsplash.com/photo-1587300003388-59208cc962cb?w=600', type: 'image' }],
    createdAt: '2h atrás',
    likesCount: 203,
    commentsCount: 41,
    sharesCount: 98,
    neighborhood: 'Pinheiros',
    distance: '1.2km',
    liked: true,
    important: true,
  },
  {
    id: 'p5',
    publicId: 'p5',
    author: USERS[5],
    category: 'evento',
    title: 'Festa Junina da Rua Wisard',
    content:
      'Convite oficial para a nossa tradicional Festa Junina! 🎪\n📅 Sábado, 15/06 a partir das 16h\n📍 Rua Wisard, 305\n\nForró ao vivo, comidas típicas, quadrilha e muito mais! Entrada com 1kg de alimento não perecível. Vem arrastar o pé com a gente!',
    createdAt: '3h atrás',
    likesCount: 312,
    commentsCount: 87,
    sharesCount: 143,
    neighborhood: 'Vila Madalena',
    distance: '400m',
    liked: false,
  },
  {
    id: 'p6',
    publicId: 'p6',
    author: USERS[3],
    category: 'venda',
    title: 'Sofá 3 lugares — R$ 800',
    content:
      'Vendo sofá 3 lugares, cor cinza, em ótimo estado. Só saio por mudança. Mede 2,10m. Retirada por conta do comprador. WhatsApp no direct! 🛋️',
    media: [{ url: 'https://images.unsplash.com/photo-1555041469-a586c61ea9bc?w=600', type: 'image' }],
    createdAt: '4h atrás',
    likesCount: 28,
    commentsCount: 9,
    sharesCount: 3,
    neighborhood: 'Jardins',
    distance: '2.1km',
    liked: false,
  },
  {
    id: 'p7',
    publicId: 'p7',
    author: USERS[0],
    category: 'ajuda',
    title: 'Alguém tem escada de 3 metros?',
    content:
      'Oi vizinhos! Preciso trocar uma lâmpada no teto de 3 metros de altura e não tenho escada. Alguém pode emprestar por 30 minutos? Devolvo lavada! 😅',
    createdAt: '5h atrás',
    likesCount: 15,
    commentsCount: 6,
    sharesCount: 1,
    neighborhood: 'Vila Madalena',
    distance: '280m',
    liked: false,
  },
  {
    id: 'p8',
    publicId: 'p8',
    author: USERS[2],
    category: 'geral',
    title: 'Pôr do sol incrível hoje!',
    content:
      'Não tinha como não compartilhar — o pôr do sol da semana mais lindo que já vi por aqui! Tirei lá da minha varanda. A Vila Madalena é incrível 🌅',
    media: [{ url: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=600', type: 'image' }],
    createdAt: '6h atrás',
    likesCount: 445,
    commentsCount: 52,
    sharesCount: 87,
    neighborhood: 'Vila Madalena',
    distance: '320m',
    liked: true,
  },
];

export const MESSAGES: Message[] = [
  {
    id: 'm1',
    user: USERS[0],
    lastMessage: 'Obrigada pela dica da padaria! Já fui lá 😍',
    time: '2m',
    unread: 3,
    online: true,
  },
  {
    id: 'm2',
    user: USERS[5],
    lastMessage: 'Você tem interesse na escada? Posso trazer hoje à tarde',
    time: '15m',
    unread: 1,
    online: true,
  },
  {
    id: 'm3',
    user: USERS[1],
    lastMessage: 'Vou passar lá pra ver o sofá amanhã, pode ser?',
    time: '1h',
    unread: 0,
    online: false,
  },
  {
    id: 'm4',
    user: USERS[2],
    lastMessage: 'A festa junina vai ser incrível! Já confirmei presença',
    time: '2h',
    unread: 0,
    online: false,
  },
  {
    id: 'm5',
    user: USERS[3],
    lastMessage: 'Oi! Você conseguiu encontrar o Thor? 🙏',
    time: '3h',
    unread: 0,
    online: true,
  },
  {
    id: 'm6',
    user: USERS[4],
    lastMessage: 'Sim! O Thor apareceu, estava na casa da vizinha do 203',
    time: '5h',
    unread: 0,
    online: false,
  },
];

export const NOTIFICATIONS: Notification[] = [
  {
    id: 'n1',
    type: 'like',
    user: USERS[0],
    content: 'Ana Paula Lima curtiu sua postagem sobre a festa junina',
    time: '5m',
    read: false,
    postId: 'p5',
  },
  {
    id: 'n2',
    type: 'comment',
    user: USERS[1],
    content: 'Carlos Mendes comentou: "Boa dica! Vou lá essa semana"',
    time: '20m',
    read: false,
    postId: 'p2',
  },
  {
    id: 'n3',
    type: 'alert',
    content: 'Novo aviso de segurança na sua vizinhança',
    time: '1h',
    read: false,
    postId: 'p3',
  },
  {
    id: 'n4',
    type: 'event',
    user: USERS[5],
    content: 'Thiago Ferreira vai ao evento Festa Junina da Rua Wisard',
    time: '2h',
    read: true,
    postId: 'p5',
  },
  {
    id: 'n5',
    type: 'like',
    user: USERS[2],
    content: 'Beatriz Santos e outras 12 pessoas curtiram seu post',
    time: '3h',
    read: true,
    postId: 'p7',
  },
];

export const CATEGORIES = [
  { key: 'todos', label: 'Todos', icon: 'home' },
  { key: 'geral', label: 'Geral', icon: 'chatbubbles' },
  { key: 'aviso', label: 'Avisos', icon: 'megaphone' },
  { key: 'seguranca', label: 'Segurança', icon: 'shield-checkmark' },
  { key: 'evento', label: 'Eventos', icon: 'calendar' },
  { key: 'recomendacao', label: 'Recomendações', icon: 'star' },
  { key: 'venda', label: 'Vendas', icon: 'pricetag' },
  { key: 'pets', label: 'Pets', icon: 'paw' },
  { key: 'ajuda', label: 'Ajuda', icon: 'hand-left' },
  { key: 'perdidos', label: 'Perdidos', icon: 'search' },
  { key: 'enquete', label: 'Enquetes', icon: 'stats-chart' },
] as const;

export const CATEGORY_LABELS: Record<PostCategory, string> = {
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

// Categorias que podem aparecer como pin no mapa — e por isso as do filtro
// de lá. Todas menos Enquete (sem local): hoje só alguns formulários pedem
// local, mas posts mais antigos de outras categorias também têm coordenadas.
export const MAP_CATEGORIES: PostCategory[] = [
  'evento', 'recomendacao', 'venda', 'perdidos', 'seguranca', 'aviso', 'geral', 'pets', 'ajuda',
];

export const CATEGORY_ICONS: Record<PostCategory, string> = {
  geral: 'chatbubbles',
  aviso: 'megaphone',
  seguranca: 'shield-checkmark',
  evento: 'calendar',
  recomendacao: 'star',
  venda: 'pricetag',
  pets: 'paw',
  ajuda: 'hand-left',
  perdidos: 'search',
  enquete: 'stats-chart',
};

