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
import { PRESENCE_MOVE_THRESHOLD_M, PRESENCE_REFRESH_MS, PRESENCE_RETRY_MS } from '../constants/config';
import { api, ApiError } from './api';
import { Coords, getDeviceCoordsIfGranted, haversineMeters } from './location';

let enabled = false;
let timer: ReturnType<typeof setTimeout> | undefined;
// Quando tentar de novo. Todo ciclo que chega a rodar empurra isto pra
// frente — sucesso pro próximo intervalo, falha pra PRESENCE_RETRY_MS —,
// então nunca reagenda pra "agora" (antes, falha não mexia no relógio e o
// heartbeat batia sem parar, até em 429).
let nextAt = 0;
let lastFull: Coords | null = null; // ponto do último envio completo
let running = false;
let unsubscribe: (() => void) | null = null;

// Quem mandou uma presença completa por conta própria (feed, "Perto de mim")
// avisa aqui — o próximo ciclo compara com esse ponto e conta a partir dele.
export function rememberPresence(coords: Coords): void {
  lastFull = coords;
  nextAt = Date.now() + PRESENCE_REFRESH_MS;
}

function isForeground(): boolean {
  if (Platform.OS === 'web') return typeof document === 'undefined' || document.visibilityState === 'visible';
  return AppState.currentState === 'active';
}

// Um ciclo. Só quem de fato roda reagenda: chamado com outro ciclo em
// andamento ou com o app em segundo plano, não faz nada (o que está rodando
// reagenda ao terminar; a volta pro primeiro plano chama `onForeground`).
async function tick(): Promise<void> {
  if (!enabled || running || !isForeground()) return;
  running = true;
  try {
    const coords = await getDeviceCoordsIfGranted();
    if (!enabled) return;
    if (!coords) {
      // Sem permissão: nada a enviar; confere de novo no próximo intervalo.
      nextAt = Date.now() + PRESENCE_REFRESH_MS;
      return;
    }
    const stayed = lastFull != null && haversineMeters(lastFull, coords) < PRESENCE_MOVE_THRESHOLD_M;
    if (stayed && (await api.refreshPresence())) {
      nextAt = Date.now() + PRESENCE_REFRESH_MS;
      return;
    }
    await api.reportPresence(coords.latitude, coords.longitude);
    rememberPresence(coords);
  } catch (e) {
    // Best-effort: sem rede, bairro não resolvido, limite estourado — espera
    // e tenta de novo (o 429 já mostra o aviso de limite; não insiste antes).
    nextAt = Date.now() + (e instanceof ApiError && e.status === 429 ? PRESENCE_REFRESH_MS : PRESENCE_RETRY_MS);
  } finally {
    running = false;
    schedule();
  }
}

function schedule(): void {
  clearTimeout(timer);
  if (!enabled || !isForeground()) return;
  timer = setTimeout(() => void tick(), Math.max(0, nextAt - Date.now()));
}

// Voltou pro primeiro plano: se já passou da hora, envia agora.
function onForeground(): void {
  if (!enabled || running) return;
  if (Date.now() >= nextAt) void tick();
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
  nextAt = 0;
  lastFull = null;
}
