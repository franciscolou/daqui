// Passagem da notificação de conteúdo removido (aba Novidades) pra tela cheia
// da prévia no mobile (app/removed/[id].tsx) — mesmo esquema de
// lib/mapPlaceFocus.ts: a cópia do conteúdo não vai na URL (era o texto de um
// post removido), só o id. Recarregar a página perde a prévia e a tela avisa.
import type { AppNotification } from './api';

let current: AppNotification | null = null;

export function putRemovedContentPreview(notification: AppNotification) {
  current = notification;
}

export function getRemovedContentPreview(id: string | undefined): AppNotification | null {
  return current && String(current.id) === id ? current : null;
}
