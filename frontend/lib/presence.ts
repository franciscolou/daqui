// Presença ("quem está no bairro agora" no painel de bairros, alertas de
// post importante): com o app aberto em primeiro plano, a cada
// PRESENCE_REFRESH_MS reenvia a localização do aparelho — só se a permissão
// de localização já foi dada (nunca pede aqui).
//
// Pra não sobrecarregar a geocodificação (o Nominatim público aceita ~1
// requisição/s pro app inteiro): se o aparelho se mexeu menos que
// PRESENCE_MOVE_THRESHOLD_M desde o último envio completo, manda só um
// "continuo aqui" (`api.refreshPresence`, renova o horário sem geocodificar);
// senão, ou se o servidor disser que a presença venceu, manda a completa.
// O servidor ainda tenta resolver o bairro pelos polígonos que já tem antes
// de ir ao Nominatim (services/neighborhood.py::locate_neighborhood).
//
// Liga/desliga junto com push/analytics em lib/auth.tsx.
import { AppState, AppStateStatus, Platform } from 'react-native';
import { PRESENCE_MOVE_THRESHOLD_M, PRESENCE_REFRESH_MS } from '../constants/config';
import { api } from './api';
import { Coords, getDeviceCoordsIfGranted, haversineMeters } from './location';

let enabled = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let lastSentAt = 0; // último envio (completo ou "continuo aqui")
let lastFull: Coords | null = null; // ponto do último envio completo
let running = false;
let unsubscribe: (() => void) | null = null;

// Quem mandou uma presença completa por conta própria (feed, "Perto de mim")
// avisa aqui — o próximo ciclo compara com esse ponto e conta a partir dele.
export function rememberPresence(coords: Coords): void {
  lastFull = coords;
  lastSentAt = Date.now();
}

function isForeground(): boolean {
  if (Platform.OS === 'web') return typeof document === 'undefined' || document.visibilityState === 'visible';
  return AppState.currentState === 'active';
}

async function tick(): Promise<void> {
  if (!enabled || running || !isForeground()) return;
  running = true;
  try {
    const coords = await getDeviceCoordsIfGranted();
    if (!coords || !enabled) return;
    const stayed = lastFull != null && haversineMeters(lastFull, coords) < PRESENCE_MOVE_THRESHOLD_M;
    if (stayed && (await api.refreshPresence())) {
      lastSentAt = Date.now();
      return;
    }
    await api.reportPresence(coords.latitude, coords.longitude);
    rememberPresence(coords);
  } catch {
    // Best-effort: sem rede, bairro não resolvido etc. — tenta no próximo ciclo.
  } finally {
    running = false;
  }
}

function schedule(): void {
  clearTimeout(timer);
  if (!enabled) return;
  const wait = Math.max(0, lastSentAt + PRESENCE_REFRESH_MS - Date.now());
  timer = setTimeout(() => {
    void tick().finally(schedule);
  }, wait);
}

// Voltou pro primeiro plano: se já passou do intervalo, envia na hora.
function onForeground(): void {
  if (!enabled) return;
  if (Date.now() - lastSentAt >= PRESENCE_REFRESH_MS) void tick().finally(schedule);
  else schedule();
}

export function enablePresence(): void {
  if (enabled) return;
  enabled = true;
  if (Platform.OS === 'web') {
    if (typeof document !== 'undefined') {
      const onVisibility = () => { if (document.visibilityState === 'visible') onForeground(); };
      document.addEventListener('visibilitychange', onVisibility);
      unsubscribe = () => document.removeEventListener('visibilitychange', onVisibility);
    }
  } else {
    const sub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') onForeground();
    });
    unsubscribe = () => sub.remove();
  }
  onForeground();
}

export function disablePresence(): void {
  enabled = false;
  clearTimeout(timer);
  unsubscribe?.();
  unsubscribe = null;
  lastSentAt = 0;
  lastFull = null;
}
