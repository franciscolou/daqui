import { EVENT_TYPE_COLORS } from '../constants/config';
import { Post } from '../data/mock';
import { foldText, stableHash } from './text';
import { activeLocale } from './time';

// Formatação de eventos compartilhada entre o card do post (PostCard), a
// tela do post, o mapa (lista, cartão da tela cheia e balão do pin).

/** "Qua, 16/12/2026" — dia da semana abreviado, sem ponto, inicial maiúscula. */
export function formatEventDay(iso: string): string {
  const date = new Date(`${iso}T12:00:00`);
  const weekday = date
    .toLocaleDateString(activeLocale(), { weekday: 'short' })
    .replace(/\.$/, '');
  const day = date.toLocaleDateString(activeLocale(), { day: '2-digit', month: '2-digit', year: 'numeric' });
  return `${weekday.charAt(0).toLocaleUpperCase(activeLocale())}${weekday.slice(1)}, ${day}`;
}

/** "19:00–22:00", "19:00" ou null (dia inteiro/sem horário — quem chama decide o rótulo). */
export function formatEventTimeRange(post: Pick<Post, 'allDay' | 'eventTime' | 'eventEndTime'>): string | null {
  if (post.allDay || !post.eventTime) return null;
  return post.eventEndTime ? `${post.eventTime}–${post.eventEndTime}` : post.eventTime;
}

const todayIso = () => new Date().toISOString().slice(0, 10);

/** Próximo dia do evento a partir de hoje (ou o último, se já passou). */
export function nextEventDate(post: Pick<Post, 'eventDates'>): string | null {
  const dates = post.eventDates ?? [];
  if (!dates.length) return null;
  const today = todayIso();
  return dates.find((d) => d >= today) ?? dates[dates.length - 1];
}

/** Dia que já passou (pra apagar visualmente na lista de dias do evento). */
export function isPastEventDay(iso: string): boolean {
  return iso < todayIso();
}

/** Texto corrido pra onde não dá pra usar ícones (balão do pin no mapa):
 *  "Qua, 16/12/2026, 16:00–22:00 (+1 dia)". */
export function eventWhenText(
  post: Pick<Post, 'eventDates' | 'allDay' | 'eventTime' | 'eventEndTime'>,
  labels: { allDay: string; moreDays: (count: number) => string },
): string | null {
  const next = nextEventDate(post);
  if (!next) return null;
  const range = post.allDay ? labels.allDay : formatEventTimeRange(post);
  const extra = (post.eventDates?.length ?? 1) - 1;
  return `${formatEventDay(next)}${range ? `, ${range}` : ''}${extra > 0 ? ` (${labels.moreDays(extra)})` : ''}`;
}

/** Cor prevista de uma tag de tipo pelo nome — mesmo hash/paleta que o
 *  backend usa ao criar (services/event_type.py::color_for_key). Só pra tag
 *  ainda não criada; tipos existentes já trazem `color` gravada. */
export function eventTypeColor(name: string): string {
  return EVENT_TYPE_COLORS[stableHash(foldText(name)) % EVENT_TYPE_COLORS.length];
}
