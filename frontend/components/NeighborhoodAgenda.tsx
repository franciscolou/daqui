import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { Animated, Easing, LayoutChangeEvent, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Palette } from '../constants/Colors';
import {
  NEIGHBORHOOD_AGENDA_COLUMN_MIN_WIDTH,
  NEIGHBORHOOD_AGENDA_HORIZON_DAYS,
  NEIGHBORHOOD_AGENDA_MAX_COLUMNS,
  NEIGHBORHOOD_AGENDA_MIN_COLUMNS,
  NEIGHBORHOOD_AGENDA_SLIDE_MS,
  NEIGHBORHOOD_AGENDA_SWIPE_PX,
} from '../constants/config';
import type { NeighborhoodEvent } from '../lib/api';
import { useT } from '../lib/i18n';
import { activeLocale } from '../lib/time';
import { useTheme, useThemedStyles } from '../lib/theme';
import { postPath } from '../lib/routes';

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const addDays = (d: Date, n: number) => {
  const out = new Date(d);
  out.setDate(out.getDate() + n);
  return out;
};

const short = (d: Date, opts: Intl.DateTimeFormatOptions) =>
  d.toLocaleDateString(activeLocale(), opts).replace(/\.$/, '');

// Agenda do bairro em formato de calendário: uma coluna por dia (estilo
// Google Agenda/Teams), quantas couberem na largura. Com 7 colunas a janela
// é a semana (domingo a sábado, dias já passados apagados); com menos, começa
// em hoje. Setas/arraste trocam de janela, "Hoje" volta. Quais eventos entram
// em cada dia — os com mais confirmados — é decidido no backend (`dates`).
export default function NeighborhoodAgenda({ events }: { events: NeighborhoodEvent[] }) {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [cols, setCols] = useState(0);
  const [page, setPage] = useState(0);
  const [slide] = useState(() => new Animated.Value(0));
  const touch = useRef<{ x: number; y: number } | null>(null);

  const today = useMemo(() => {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    return d;
  }, []);
  const todayIso = iso(today);

  const byDay = useMemo(() => {
    const map = new Map<string, NeighborhoodEvent[]>();
    events.forEach((ev) =>
      ev.dates.forEach((d) => {
        const list = map.get(d);
        if (list) list.push(ev);
        else map.set(d, [ev]);
      }),
    );
    const startTime = (ev: NeighborhoodEvent) => (ev.allDay ? '' : ev.eventTime ?? '99');
    map.forEach((list) => list.sort((a, b) => startTime(a).localeCompare(startTime(b)) || b.goingCount - a.goingCount));
    return map;
  }, [events]);

  const onLayout = (e: LayoutChangeEvent) => {
    const n = Math.max(
      NEIGHBORHOOD_AGENDA_MIN_COLUMNS,
      Math.min(NEIGHBORHOOD_AGENDA_MAX_COLUMNS, Math.floor(e.nativeEvent.layout.width / NEIGHBORHOOD_AGENDA_COLUMN_MIN_WIDTH)),
    );
    if (n !== cols) {
      setCols(n);
      setPage(0);
    }
  };

  const weekMode = cols === 7;
  const base = weekMode ? -today.getDay() : 0;
  const startOffset = base + page * cols;
  const days = cols ? Array.from({ length: cols }, (_, i) => addDays(today, startOffset + i)) : [];
  const lastPage = cols ? Math.floor((NEIGHBORHOOD_AGENDA_HORIZON_DAYS - base) / cols) : 0;

  const go = (next: number) => {
    const target = Math.max(0, Math.min(lastPage, next));
    if (target === page) return;
    const dir = target > page ? 1 : -1;
    setPage(target);
    slide.setValue(dir);
    Animated.timing(slide, {
      toValue: 0,
      duration: NEIGHBORHOOD_AGENDA_SLIDE_MS,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  };

  const windowEmpty = days.every((d) => !byDay.has(iso(d)));
  const windowEndIso = days.length ? iso(days[days.length - 1]) : todayIso;
  const nextEventIso = windowEmpty
    ? [...byDay.keys()].filter((d) => d > windowEndIso).sort()[0]
    : undefined;
  const jumpTo = (dayIso: string) => {
    const diff = Math.round((new Date(`${dayIso}T12:00:00`).getTime() - today.getTime()) / 86_400_000);
    go(Math.floor((diff - base) / cols));
  };

  const rangeLabel = (() => {
    if (!days.length) return '';
    const first = days[0];
    const last = days[days.length - 1];
    const sameMonth = first.getMonth() === last.getMonth();
    return sameMonth
      ? `${first.getDate()}–${last.getDate()} ${short(last, { month: 'short' })}`
      : `${first.getDate()} ${short(first, { month: 'short' })} – ${last.getDate()} ${short(last, { month: 'short' })}`;
  })();

  const timeOf = (ev: NeighborhoodEvent) =>
    ev.allDay ? t('neighborhoods.allDay') : ev.eventTime ? (ev.eventEndTime ? `${ev.eventTime}–${ev.eventEndTime}` : ev.eventTime) : null;

  return (
    <View style={styles.wrap} onLayout={onLayout}>
      {cols > 0 && (
        <>
          <View style={styles.toolbar}>
            <Text style={styles.range}>{rangeLabel}</Text>
            <TouchableOpacity
              style={[styles.todayBtn, page === 0 && styles.disabled]}
              disabled={page === 0}
              onPress={() => go(0)}
              activeOpacity={0.7}
            >
              <Text style={styles.todayBtnText}>{t('neighborhoods.today')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.navBtn, page === 0 && styles.disabled]}
              disabled={page === 0}
              onPress={() => go(page - 1)}
              accessibilityLabel={t('neighborhoods.agendaPrev')}
              activeOpacity={0.7}
            >
              <Ionicons name="chevron-back" size={17} color={Colors.text} />
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.navBtn, page >= lastPage && styles.disabled]}
              disabled={page >= lastPage}
              onPress={() => go(page + 1)}
              accessibilityLabel={t('neighborhoods.agendaNext')}
              activeOpacity={0.7}
            >
              <Ionicons name="chevron-forward" size={17} color={Colors.text} />
            </TouchableOpacity>
          </View>

          <Animated.View
            style={[
              styles.grid,
              {
                opacity: slide.interpolate({ inputRange: [-1, 0, 1], outputRange: [0.2, 1, 0.2] }),
                transform: [{ translateX: slide.interpolate({ inputRange: [-1, 1], outputRange: [-24, 24] }) }],
              },
            ]}
            onTouchStart={(e) => {
              touch.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
            }}
            onTouchEnd={(e) => {
              const start = touch.current;
              touch.current = null;
              if (!start) return;
              const dx = e.nativeEvent.pageX - start.x;
              const dy = e.nativeEvent.pageY - start.y;
              if (Math.abs(dx) > NEIGHBORHOOD_AGENDA_SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 1.5) go(page + (dx < 0 ? 1 : -1));
            }}
          >
            {days.map((d, i) => {
              const dayIso = iso(d);
              const isToday = dayIso === todayIso;
              const isPast = dayIso < todayIso;
              const showMonth = i === 0 || d.getDate() === 1;
              const list = byDay.get(dayIso) ?? [];
              return (
                <View
                  key={dayIso}
                  style={[styles.column, i > 0 && styles.columnRule, isToday && styles.columnToday, isPast && styles.columnPast]}
                >
                  <View style={styles.dayHead}>
                    <Text style={[styles.weekday, isToday && styles.weekdayToday]} numberOfLines={1}>
                      {short(d, { weekday: 'short' }).toLocaleUpperCase(activeLocale())}
                    </Text>
                    <View style={[styles.dayNumWrap, isToday && styles.dayNumWrapToday]}>
                      <Text style={[styles.dayNum, isToday && styles.dayNumToday]}>{d.getDate()}</Text>
                    </View>
                    <Text style={styles.month} numberOfLines={1}>
                      {showMonth ? short(d, { month: 'short' }) : '\u00A0'}
                    </Text>
                  </View>
                  <View style={styles.dayBody}>
                    {list.map((ev) => {
                      const color = ev.eventTypes[0]?.color ?? Colors.category.evento;
                      const time = timeOf(ev);
                      return (
                        <TouchableOpacity
                          key={ev.publicId}
                          style={[styles.event, { backgroundColor: color + '1F', borderLeftColor: color }]}
                          activeOpacity={0.7}
                          onPress={() => router.push(postPath(ev.authorUsername, ev.publicId) as any)}
                        >
                          {!!time && (
                            <Text style={[styles.eventTime, { color }]} numberOfLines={1}>
                              {time}
                            </Text>
                          )}
                          <Text style={styles.eventTitle} numberOfLines={3}>
                            {ev.title}
                          </Text>
                          {ev.goingCount > 0 && (
                            <View style={styles.eventGoing}>
                              <Ionicons name="checkmark-circle" size={11} color={color} />
                              <Text style={styles.eventGoingText}>{ev.goingCount.toLocaleString(activeLocale())}</Text>
                            </View>
                          )}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              );
            })}
          </Animated.View>

          {windowEmpty && (
            <View style={styles.emptyRow}>
              <Text style={styles.emptyText}>{t('neighborhoods.agendaEmptyRange')}</Text>
              {!!nextEventIso && (
                <TouchableOpacity style={styles.jumpBtn} onPress={() => jumpTo(nextEventIso)} activeOpacity={0.7}>
                  <Text style={styles.jumpText}>
                    {t('neighborhoods.agendaJumpNext', {
                      date: short(new Date(`${nextEventIso}T12:00:00`), { weekday: 'short', day: 'numeric', month: 'short' }),
                    })}
                  </Text>
                  <Ionicons name="arrow-forward" size={13} color={Colors.category.evento} />
                </TouchableOpacity>
              )}
            </View>
          )}
        </>
      )}
    </View>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  wrap: { gap: 8 },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  range: { flex: 1, fontSize: 13.5, fontWeight: '700', color: Colors.textSecondary },
  todayBtn: {
    paddingHorizontal: 11,
    height: 28,
    justifyContent: 'center',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.borderLight,
  },
  todayBtnText: { fontSize: 12.5, fontWeight: '700', color: Colors.text },
  navBtn: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.35 },
  grid: {
    flexDirection: 'row',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    overflow: 'hidden',
  },
  column: { flex: 1, minWidth: 0, minHeight: 150 },
  columnRule: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: Colors.borderLight },
  columnToday: { backgroundColor: Colors.category.evento + '0F' },
  columnPast: { opacity: 0.45 },
  dayHead: {
    alignItems: 'center',
    paddingTop: 8,
    paddingBottom: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.borderLight,
  },
  weekday: { fontSize: 10.5, fontWeight: '800', color: Colors.textTertiary, letterSpacing: 0.6 },
  weekdayToday: { color: Colors.category.evento },
  dayNumWrap: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  dayNumWrapToday: { backgroundColor: Colors.category.evento },
  dayNum: { fontSize: 18, fontWeight: '800', color: Colors.text },
  dayNumToday: { color: '#FFFFFF' },
  month: { fontSize: 10.5, color: Colors.textTertiary, marginTop: 1 },
  dayBody: { padding: 4, gap: 4 },
  event: {
    borderRadius: 6,
    borderLeftWidth: 3,
    paddingVertical: 5,
    paddingHorizontal: 6,
    gap: 1,
  },
  eventTime: { fontSize: 10.5, fontWeight: '800' },
  eventTitle: { fontSize: 12, fontWeight: '700', color: Colors.text, lineHeight: 15 },
  eventGoing: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 2 },
  eventGoingText: { fontSize: 10.5, fontWeight: '700', color: Colors.textSecondary },
  emptyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
  emptyText: { fontSize: 12.5, color: Colors.textTertiary },
  jumpBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 8, paddingVertical: 4 },
  jumpText: { fontSize: 12.5, fontWeight: '700', color: Colors.category.evento },
});
