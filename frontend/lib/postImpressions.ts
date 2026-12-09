import { useCallback, useEffect, useRef, type RefObject } from 'react';
import type { ViewToken } from 'react-native';
import {
  POST_IMPRESSION_DWELL_MS,
  POST_IMPRESSION_VISIBLE_RATIO,
  POST_IMPRESSIONS_BATCH_SIZE,
  POST_IMPRESSIONS_FLUSH_MS,
} from '../constants/config';
import { api } from './api';

// Impressões de post (contador com ícone de olho no PostCard). Uma impressão
// = o post ficou de fato visível na tela (não só montado/carregado). O
// backend já deduplica por (post, usuário) — ver daos/post.py::
// record_impressions — então o dedup aqui é só pra não mandar o mesmo id duas
// vezes na mesma sessão do app. Os ids são acumulados e enviados em lote.

const seen = new Set<string>();
let queue: string[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

function flush() {
  if (timer) clearTimeout(timer);
  timer = null;
  const ids = queue;
  queue = [];
  if (!ids.length) return;
  api.recordPostImpressions(ids).catch(() => {
    // Falhou (offline etc.): libera os ids pra tentar de novo numa próxima vez.
    ids.forEach((id) => seen.delete(id));
  });
}

export function trackPostImpression(postId: string | undefined | null) {
  if (!postId || seen.has(postId)) return;
  seen.add(postId);
  queue.push(postId);
  if (queue.length >= POST_IMPRESSIONS_BATCH_SIZE) flush();
  else if (!timer) timer = setTimeout(flush, POST_IMPRESSIONS_FLUSH_MS);
}

/** Logout: descarta o que ainda não foi enviado (era de outra conta). */
export function resetPostImpressions() {
  if (timer) clearTimeout(timer);
  timer = null;
  queue = [];
  seen.clear();
}

/** Visibilidade numa FlatList (nativo e web) — mesmo padrão de
 * lib/useAdImpression.ts. */
export function usePostImpressionTracking<T>(extractPostId: (item: T) => string | null | undefined) {
  const extractRef = useRef(extractPostId);
  useEffect(() => {
    extractRef.current = extractPostId;
  });
  const onViewableItemsChanged = useCallback(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    for (const v of viewableItems) trackPostImpression(extractRef.current(v.item as T));
  }, []);
  return onViewableItemsChanged;
}

export const POST_VIEWABILITY_CONFIG = {
  itemVisiblePercentThreshold: POST_IMPRESSION_VISIBLE_RATIO * 100,
  minimumViewTime: POST_IMPRESSION_DWELL_MS,
};

/** Web: conta a impressão quando o próprio card fica visível (cobre listas
 * em ScrollView — perfil, busca — além do feed). No nativo é no-op: lá quem
 * conta é a viewability da FlatList (`usePostImpressionTracking`). */
export function useInViewPostImpression(ref: RefObject<unknown>, postId: string) {
  useEffect(() => {
    const node = ref.current;
    if (typeof IntersectionObserver === 'undefined' || !(node instanceof Element)) return;
    let dwell: ReturnType<typeof setTimeout> | null = null;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          dwell ??= setTimeout(() => {
            trackPostImpression(postId);
            observer.disconnect();
          }, POST_IMPRESSION_DWELL_MS);
        } else if (dwell) {
          clearTimeout(dwell);
          dwell = null;
        }
      },
      { threshold: POST_IMPRESSION_VISIBLE_RATIO },
    );
    observer.observe(node);
    return () => {
      if (dwell) clearTimeout(dwell);
      observer.disconnect();
    };
  }, [ref, postId]);
}
