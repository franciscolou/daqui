import { useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Palette } from '../constants/Colors';
import { Post } from '../data/mock';
import { formatEventDay, formatEventTimeRange, isPastEventDay, nextEventDate } from '../lib/events';
import { useT } from '../lib/i18n';
import { useTheme, useThemedStyles } from '../lib/theme';

type Variant = 'chip' | 'meta' | 'fact';

/**
 * Quando é o evento: [calendário] Qua, 16/12/2026  [relógio] 16:00–22:00  +1 dia.
 * O "+N dias" abre a lista de todos os dias logo abaixo (os já passados
 * ficam apagados), e fecha de novo no mesmo toque.
 *
 * Variantes: `chip` (fundo cinza, no card do feed e na tela do post),
 * `meta` (linha de metadado da lista do mapa) e `fact` (cartão da tela
 * cheia do mapa, tipografia maior).
 */
export default function EventSchedule({
  post,
  variant,
}: {
  post: Pick<Post, 'eventDates' | 'allDay' | 'eventTime' | 'eventEndTime'>;
  variant: Variant;
}) {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [expanded, setExpanded] = useState(false);
  const next = nextEventDate(post);
  if (!next) return null;

  const dates = post.eventDates ?? [];
  const extra = dates.length - 1;
  const time = post.allDay ? t('post.allDay') : formatEventTimeRange(post);
  const iconSize = variant === 'fact' ? 15 : variant === 'chip' ? 12 : 11;
  const textStyle = [styles.text, styles[`${variant}Text` as const]];
  const accent = Colors.category.evento;

  return (
    <View style={variant === 'chip' ? styles.chipWrap : undefined}>
      <View style={[styles.line, variant === 'chip' && styles.chip]}>
        <View style={styles.part}>
          <Ionicons name="calendar-outline" size={iconSize} color={accent} />
          <Text style={textStyle} numberOfLines={1}>{formatEventDay(next)}</Text>
        </View>
        {!!time && (
          <View style={styles.part}>
            <Ionicons name={post.allDay ? 'sunny-outline' : 'time-outline'} size={iconSize} color={accent} />
            <Text style={textStyle} numberOfLines={1}>{time}</Text>
          </View>
        )}
        {extra > 0 && (
          <Pressable
            onPress={() => setExpanded((v) => !v)}
            style={({ pressed }) => [styles.moreBtn, { backgroundColor: accent + '14' }, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            accessibilityLabel={expanded ? t('events.hideDays') : t('events.showDays', { count: dates.length })}
            hitSlop={6}
          >
            <Text style={[styles.moreText, { color: accent }]}>{t('map.result.moreDays', { count: extra })}</Text>
            <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={11} color={accent} />
          </Pressable>
        )}
      </View>

      {expanded && (
        <View style={[styles.days, variant === 'fact' && styles.daysFact]}>
          {dates.map((d) => {
            const past = isPastEventDay(d);
            const isNext = d === next;
            return (
              <View
                key={d}
                style={[
                  styles.day,
                  isNext ? { backgroundColor: accent + '1F', borderColor: accent } : styles.dayIdle,
                  past && styles.dayPast,
                ]}
              >
                <Text style={[styles.dayText, isNext && { color: accent }, past && styles.dayTextPast]}>
                  {formatEventDay(d)}
                </Text>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  chipWrap: { alignSelf: 'flex-start', maxWidth: '100%' },
  line: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 10, rowGap: 4 },
  chip: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: Colors.borderLight,
  },
  part: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  text: { flexShrink: 1 },
  chipText: { fontSize: 12, fontWeight: '600', color: Colors.textSecondary },
  metaText: { fontSize: 12, fontWeight: '600', color: Colors.textSecondary },
  factText: { fontSize: 13, fontWeight: '600', color: Colors.text },
  moreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingLeft: 6,
    paddingRight: 4,
    paddingVertical: 1,
    borderRadius: 999,
  },
  pressed: { opacity: 0.7 },
  moreText: { fontSize: 11, fontWeight: '800' },
  days: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 6 },
  daysFact: { marginTop: 8 },
  day: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, borderWidth: 1 },
  dayIdle: { backgroundColor: Colors.surface, borderColor: Colors.border },
  dayPast: { opacity: 0.5 },
  dayText: { fontSize: 11, fontWeight: '700', color: Colors.textSecondary },
  dayTextPast: { textDecorationLine: 'line-through' },
});
