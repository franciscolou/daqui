// Formatos de resposta do backend do Daqui usados pelo painel de moderação.

export interface UserRef {
  id: number;
  username: string;
  avatar_url?: string | null;
  neighborhood?: string | null;
}

export interface Attachment {
  url: string;
  type: 'image' | 'video';
}

export interface Review {
  id: number;
  rating: number;
  comment?: string | null;
  updated_at: string;
  author: UserRef;
}

export interface ReviewStats {
  total: number;
  average?: number | null;
}

export interface ReportPost {
  id: number;
  public_id: string;
  title?: string | null;
  content: string;
  author: UserRef;
}

export interface ReportComment {
  id: number;
  content: string;
  post_id: number;
  post_public_id?: string | null;
  post_author_username?: string | null;
  author: UserRef;
}

export interface ReportedAd {
  id: number;
  status: string;
  advertiser_name: string;
  advertiser_email: string;
  title: string;
  content: string;
  image_url?: string | null;
  video_url?: string | null;
  target_url: string;
  linked_user_id?: number | null;
}

export interface Report {
  id: number;
  status: string;
  reason: string;
  target_type: 'post' | 'comment' | 'user' | 'ad';
  comment?: string | null;
  created_at: string;
  reporter: UserRef;
  post?: ReportPost | null;
  comment_target?: ReportComment | null;
  reported_user?: UserRef | null;
  ad?: ReportedAd | null;
  attachments?: Attachment[] | null;
  target_removed?: boolean;
}

export interface CountStats {
  total: number;
  pending: number;
}

export interface Ticket {
  id: number;
  status: string;
  category: 'general' | 'appeal';
  appeal_outcome?: 'reversed' | 'upheld' | null;
  subject: string;
  message: string;
  response?: string | null;
  responded_at?: string | null;
  created_at: string;
  user: UserRef;
  attachments?: Attachment[] | null;
}

export interface AuditLog {
  id: number;
  action: string;
  detail?: string | null;
  created_at: string;
  moderator: UserRef;
  target_user?: UserRef | null;
}

export interface AdminUser extends UserRef {
  created_at: string;
  posts_count: number;
  interactions_count: number;
  is_suspended: boolean;
  suspended_until?: string | null;
  suspension_reason?: string | null;
}

export interface UserPost {
  id: number;
  public_id: string;
  author: UserRef;
  title?: string | null;
  content: string;
  category: string;
  created_at: string;
  likes_count: number;
  comments_count: number;
}

export interface UserComment {
  id: number;
  content: string;
  post_id: number;
  post_public_id?: string | null;
  post_author_username?: string | null;
  created_at: string;
}

export interface TrashItem {
  id: number;
  type: 'post' | 'comment';
  title?: string | null;
  content: string;
  created_at: string;
  deleted_at: string;
  expires_at: string;
  author: UserRef;
  deleted_by: UserRef;
  action_id?: number | null;
  reason?: string | null;
  origin?: string | null;
  legal_request_id?: number | null;
  legal_hold: boolean;
}

export interface StaffAccount {
  id: number;
  username: string;
  email: string;
  avatar_url?: string | null;
  staff_role: string;
  is_suspended: boolean;
  suspension_reason?: string | null;
  created_at: string;
}

export interface Me {
  id: number;
  username: string;
  email: string;
  avatar_url?: string | null;
  staff_role?: string | null;
  two_factor_enabled: boolean;
}

export interface DailyActiveUsers {
  date: string;
  count: number;
}

export interface ScreenTime {
  screen: string;
  avg_duration_seconds: number;
  views: number;
}

export interface ScreenExit {
  screen: string;
  exits: number;
}

export interface ClickStat {
  label: string;
  screen?: string | null;
  count: number;
}

export interface SearchStat {
  query: string;
  count: number;
}

export interface PlatformStat {
  platform: string;
  active_users: number;
}

export interface HourlyStat {
  hour: string;
  count: number;
}

export interface AnalyticsOverview {
  date_from: string;
  date_to: string;
  active_users: number;
  total_sessions: number;
  avg_session_duration_seconds: number;
  total_searches: number;
  total_clicks: number;
  new_users: number;
  returning_users: number;
  avg_screens_per_session: number;
  daily_active_users: DailyActiveUsers[];
  top_screens: ScreenTime[];
  top_exit_screens: ScreenExit[];
  top_clicks: ClickStat[];
  top_searches: SearchStat[];
  platform_breakdown: PlatformStat[];
  hourly_activity: HourlyStat[];
}

export interface TwofaSetup {
  secret: string;
  otpauth_url: string;
}

/** Termos de uso / política de privacidade (GET|PUT /admin/legal/{kind}). */
export type LegalKind = 'terms' | 'privacy';

export interface LegalAdminDoc {
  kind: LegalKind;
  content_pt: string;
  content_en: string;
  updated_at: string;
  /** Nulo enquanto vale o texto padrão (ninguém salvou ainda). */
  updated_by?: UserRef | null;
}

export type ModerationContentType = 'post' | 'comment';

/** Registro permanente de uma remoção (sem o conteúdo). */
export interface ModerationAction {
  id: number;
  content_type: ModerationContentType;
  content_id: number;
  author: UserRef;
  moderator: UserRef;
  reason: string;
  origin: string;
  legal_request_id?: number | null;
  legal_hold: boolean;
  removed_at: string;
  restored_at?: string | null;
  purged_at?: string | null;
}

export interface LegalRequest {
  id: number;
  kind: 'court_order' | 'extrajudicial_notice';
  subject: string;
  status: string;
  issuer: string;
  reference: string;
  received_on: string;
  description: string;
  response: string;
  resolved_on?: string | null;
  created_by: UserRef;
  created_at: string;
  updated_at: string;
  removals: number;
}

export interface TransparencyReport {
  start: string;
  end: string;
  reports: {
    total: number;
    by_target: Record<string, number>;
    by_reason: Record<string, number>;
    by_status: Record<string, number>;
  };
  removals: {
    total: number;
    by_content_type: Record<string, number>;
    by_reason: Record<string, number>;
    by_origin: Record<string, number>;
    restored: number;
    legal_holds: number;
  };
  accounts: { suspended: number; deleted: number };
  appeals: { received: number; reversed: number; upheld: number; pending: number };
  legal_requests: {
    total: number;
    by_kind: Record<string, number>;
    by_subject: Record<string, number>;
    by_status: Record<string, number>;
    removals: number;
  };
  ads: {
    campaigns: number;
    impressions: number;
    clicks: number;
    impressions_by_format: Record<string, number>;
    reports: number;
  };
}
