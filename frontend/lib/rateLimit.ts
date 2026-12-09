import { useEffect, useState } from 'react';

// Limites de uso do backend (HTTP 429, ver backend/app/core/rate_limit.py).
// O backend devolve `scope` (qual ação: publicar, comentar, mensagem, busca…)
// e `retry_after` (segundos). Aqui fica o "relógio" de cada escopo: o aviso
// global (components/RateLimitBanner.tsx) mostra a mensagem certa pra ação com
// uma barra que vai esvaziando (sem expor o tempo em si), e telas com botão de enviar usam
// `useRateLimitCooldown(scope)` pra desabilitar o botão até liberar.

export interface RateLimitInfo {
  scope: string;
  retryAfter: number; // segundos
  message: string; // mensagem já amigável vinda do backend (fallback)
}

export interface RateLimitEntry extends RateLimitInfo {
  startedAt: number; // epoch ms do bloqueio (início da barra do aviso)
  until: number; // epoch ms em que libera
}

type Listener = (latest: RateLimitEntry | null) => void;

const active = new Map<string, RateLimitEntry>();
let latest: RateLimitEntry | null = null;
const listeners = new Set<Listener>();

export function notifyRateLimited(info: RateLimitInfo) {
  const now = Date.now();
  const entry: RateLimitEntry = { ...info, startedAt: now, until: now + Math.max(1, info.retryAfter) * 1000 };
  active.set(info.scope, entry);
  latest = entry;
  listeners.forEach((cb) => cb(entry));
}

export function dismissRateLimitNotice() {
  latest = null;
  listeners.forEach((cb) => cb(null));
}

export function subscribeRateLimit(cb: Listener): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function latestRateLimit(): RateLimitEntry | null {
  return latest && latest.until > Date.now() ? latest : null;
}

/** Segundos restantes até `until`, atualizado a cada segundo (0 = liberado). */
export function useCountdown(until: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until || until <= Date.now()) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [until]);
  return until ? Math.max(0, Math.ceil((until - now) / 1000)) : 0;
}

/** Segundos que faltam pra liberar `scope` (0 = pode enviar). */
export function useRateLimitCooldown(scope: string): number {
  const [until, setUntil] = useState<number | null>(() => active.get(scope)?.until ?? null);
  useEffect(
    () =>
      subscribeRateLimit((entry) => {
        if (entry?.scope === scope) setUntil(entry.until);
      }),
    [scope],
  );
  return useCountdown(until);
}
