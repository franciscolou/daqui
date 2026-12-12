export function fmtDate(iso?: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('pt-BR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

/** Data sem horário ("2026-12-11", vinda de um campo `date` do backend), sem
 * passar por fuso: `new Date("2026-12-11")` é meia-noite UTC e cairia no dia
 * anterior no Brasil. */
export function fmtDay(day?: string | null): string {
  if (!day) return '—';
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function truncate(s: string | null | undefined, n: number): string {
  if (!s) return '';
  return s.length > n ? `${s.slice(0, n)}…` : s;
}

export const FALLBACK_AVATAR = 'https://i.pravatar.cc/150?img=12';

// Caminhos do app principal (espelham as rotas de frontend/app). Post é
// `/{username}/post/{publicId}` — o id sequencial não é mais exposto na URL.
export function appPostPath(username: string | null | undefined, publicId: string | null | undefined): string | null {
  if (!username || !publicId) return null;
  return `/${encodeURIComponent(username)}/post/${encodeURIComponent(publicId)}`;
}

export function appUserPath(username: string): string {
  return `/user/${encodeURIComponent(username)}`;
}
