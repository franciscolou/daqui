import { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, TextInput, ActivityIndicator, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Palette } from '../constants/Colors';
import { EVENT_TYPE_NAME_MAX_LENGTH, MAP_RECENT_TYPE_SEARCHES_MAX } from '../constants/config';
import { CATEGORY_ICONS, MAP_CATEGORIES, PostCategory } from '../data/mock';
import { EventTypeOption } from '../lib/api';
import { useT } from '../lib/i18n';
import { getRecentEventTypeSearches, saveRecentEventTypeSearches } from '../lib/storage';
import { foldText } from '../lib/text';
import { useTheme, useThemedStyles } from '../lib/theme';
import { EventTypeOptionRow, useEventTypeSearch } from './EventTypeOptions';

/**
 * Filtro de categorias do modo "Tudo". Também faz o papel da antiga legenda:
 * cada chip carrega a cor do pin daquela categoria. `hidden` vazio = todas.
 */
export function MapCategoryFilter({
  hidden,
  onChange,
}: {
  hidden: PostCategory[];
  onChange: (hidden: PostCategory[]) => void;
}) {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const toggle = (c: PostCategory) =>
    onChange(hidden.includes(c) ? hidden.filter((h) => h !== c) : [...hidden, c]);
  // Botão direito (web) ou toque longo: só esta categoria fica marcada.
  const only = (c: PostCategory) => onChange(MAP_CATEGORIES.filter((x) => x !== c));

  return (
    <View style={styles.panel}>
      <View style={styles.panelHeader}>
        <Text style={styles.panelTitle}>{t('map.filter.categoriesTitle')}</Text>
        {hidden.length > 0 && (
          <TouchableOpacity style={styles.linkBtn} onPress={() => onChange([])}>
            <Text style={[styles.linkText, { color: Colors.primaryDark }]}>{t('map.filter.showAll')}</Text>
          </TouchableOpacity>
        )}
      </View>
      <View style={styles.chipWrap}>
        {MAP_CATEGORIES.map((c) => {
          const on = !hidden.includes(c);
          const color = Colors.category[c];
          return (
            <View
              key={c}
              // O TouchableOpacity não repassa onContextMenu ao DOM; a View sim.
              {...({
                onContextMenu: (e: { preventDefault: () => void }) => {
                  e.preventDefault();
                  only(c);
                },
              } as object)}
            >
            <TouchableOpacity
              style={[
                styles.chip,
                on ? { backgroundColor: color + '18', borderColor: color } : styles.chipOff,
              ]}
              onPress={() => toggle(c)}
              onLongPress={() => only(c)}
              activeOpacity={0.8}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
            >
              <Ionicons name={CATEGORY_ICONS[c] as any} size={14} color={on ? color : Colors.textTertiary} />
              <Text style={[styles.chipText, { color: on ? color : Colors.textTertiary }]}>
                {t(`categories.${c}`)}
              </Text>
            </TouchableOpacity>
            </View>
          );
        })}
      </View>
      <View style={styles.legendRow}>
        <View style={[styles.legendDot, { backgroundColor: Colors.error }]} />
        <Text style={styles.legendText}>{t('map.filter.importantLegend')}</Text>
      </View>
    </View>
  );
}

/**
 * Filtro do modo "Eventos": busca entre os tipos criados pelos usuários
 * (com a contagem de eventos ativos), multisseleção e buscas recentes.
 */
export function EventTypeFilter({
  selected,
  onChange,
}: {
  selected: EventTypeOption[];
  onChange: (selected: EventTypeOption[]) => void;
}) {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const accent = Colors.category.evento;
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState<string[]>([]);
  const { options, loading } = useEventTypeSearch(query, true);
  const selectedIds = useMemo(() => new Set(selected.map((s) => s.id)), [selected]);

  useEffect(() => {
    getRecentEventTypeSearches().then(setRecent);
  }, []);

  const rememberQuery = (raw: string) => {
    const term = raw.replace(/\s+/g, ' ').trim();
    if (!term) return;
    const next = [term, ...recent.filter((r) => foldText(r) !== foldText(term))].slice(
      0,
      MAP_RECENT_TYPE_SEARCHES_MAX,
    );
    setRecent(next);
    saveRecentEventTypeSearches(next);
  };

  const forgetQuery = (term: string) => {
    const next = recent.filter((r) => r !== term);
    setRecent(next);
    saveRecentEventTypeSearches(next);
  };

  const toggle = (option: EventTypeOption) => {
    if (selectedIds.has(option.id)) {
      onChange(selected.filter((s) => s.id !== option.id));
      return;
    }
    // Só guarda a busca quando ela levou a uma escolha — termo digitado e
    // abandonado não polui as recentes.
    if (query.trim()) rememberQuery(query);
    onChange([...selected, option]);
  };

  const showRecent = !query.trim() && recent.length > 0;

  return (
    <View style={styles.panel}>
      <View style={styles.panelHeader}>
        <Text style={styles.panelTitle}>{t('map.filter.typesTitle')}</Text>
        {selected.length > 0 && (
          <TouchableOpacity style={styles.linkBtn} onPress={() => onChange([])}>
            <Text style={[styles.linkText, { color: accent }]}>{t('map.filter.clear')}</Text>
          </TouchableOpacity>
        )}
      </View>

      {selected.length > 0 && (
        <View style={styles.chipWrap}>
          {selected.map((s) => (
            <View key={s.id} style={[styles.selectedChip, { backgroundColor: s.color + '1F' }]}>
              <Text style={[styles.selectedChipText, { color: s.color }]} numberOfLines={1}>{s.name}</Text>
              <TouchableOpacity
                style={styles.chipRemove}
                onPress={() => toggle(s)}
                hitSlop={6}
                accessibilityLabel={t('eventTypes.remove', { name: s.name })}
              >
                <Ionicons name="close" size={12} color={s.color} />
              </TouchableOpacity>
            </View>
          ))}
        </View>
      )}

      <View style={styles.searchBox}>
        <View style={styles.searchRow}>
          <Ionicons name="search" size={16} color={Colors.textTertiary} />
          <TextInput
            style={styles.searchInput}
            placeholder={t('map.filter.typesSearchPlaceholder')}
            placeholderTextColor={Colors.textTertiary}
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => rememberQuery(query)}
            maxLength={EVENT_TYPE_NAME_MAX_LENGTH}
            returnKeyType="search"
          />
          {loading && <ActivityIndicator size="small" color={accent} />}
          {!!query && !loading && (
            <TouchableOpacity
              style={styles.clearBtn}
              onPress={() => setQuery('')}
              accessibilityLabel={t('map.search.clear')}
            >
              <Ionicons name="close" size={13} color={Colors.textSecondary} />
            </TouchableOpacity>
          )}
        </View>

        {showRecent && (
          <View style={styles.recentBlock}>
            <Text style={styles.subTitle}>{t('map.filter.recentSearches')}</Text>
            <View style={styles.chipWrap}>
              {recent.map((term) => (
                <View key={term} style={styles.recentChip}>
                  <TouchableOpacity
                    style={styles.recentChipMain}
                    onPress={() => setQuery(term)}
                    accessibilityLabel={t('map.filter.searchAgain', { term })}
                  >
                    <Ionicons name="time-outline" size={13} color={Colors.textTertiary} />
                    <Text style={styles.recentChipText} numberOfLines={1}>{term}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.chipRemove}
                    onPress={() => forgetQuery(term)}
                    hitSlop={6}
                    accessibilityLabel={t('map.filter.forgetSearch', { term })}
                  >
                    <Ionicons name="close" size={12} color={Colors.textTertiary} />
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          </View>
        )}

        <ScrollView
          nativeID="daqui-thin-scroll-event-type-filter"
          style={styles.optionList}
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
        >
          {!query.trim() && options.length > 0 && (
            <Text style={[styles.subTitle, styles.subTitleList]}>{t('map.filter.popularTypes')}</Text>
          )}
          {options.map((o) => (
            <EventTypeOptionRow
              key={o.id}
              name={o.name}
              color={o.color}
              activeCount={o.activeCount}
              selected={selectedIds.has(o.id)}
              onPress={() => toggle(o)}
            />
          ))}
          {!loading && options.length === 0 && (
            <Text style={styles.empty}>
              {query.trim() ? t('eventTypes.noResults') : t('map.filter.noTypes')}
            </Text>
          )}
        </ScrollView>
      </View>
    </View>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  panel: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    padding: 14,
    gap: 12,
    ...Colors.shadow.sm,
  },
  panelHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 24 },
  panelTitle: { fontSize: 14, fontWeight: '800', color: Colors.text },
  linkBtn: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, marginRight: -8 },
  linkText: { fontSize: 13, fontWeight: '700' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  chipOff: { backgroundColor: Colors.surface, borderColor: Colors.border, borderStyle: 'dashed' },
  chipText: { fontSize: 13, fontWeight: '700' },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { fontSize: 12, color: Colors.textTertiary, fontWeight: '500' },
  selectedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingLeft: 10,
    paddingRight: 4,
    paddingVertical: 4,
    borderRadius: 999,
    maxWidth: '100%',
  },
  selectedChipText: { fontSize: 13, fontWeight: '700', flexShrink: 1 },
  chipRemove: { width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  searchBox: {
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Colors.border,
    overflow: 'hidden',
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  searchInput: { flex: 1, minWidth: 0, paddingVertical: 10, fontSize: 14, color: Colors.text },
  clearBtn: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.borderLight,
  },
  recentBlock: {
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  subTitle: { fontSize: 12, fontWeight: '700', color: Colors.textTertiary },
  subTitleList: { paddingHorizontal: 14, paddingTop: 12, paddingBottom: 2 },
  recentChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 4,
    borderRadius: 999,
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    maxWidth: '100%',
  },
  recentChipMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingLeft: 10,
    paddingRight: 4,
    paddingVertical: 5,
    borderRadius: 999,
    flexShrink: 1,
  },
  recentChipText: { fontSize: 13, fontWeight: '600', color: Colors.textSecondary, flexShrink: 1 },
  optionList: { maxHeight: 264, paddingBottom: 4 },
  empty: { fontSize: 13, color: Colors.textTertiary, paddingHorizontal: 14, paddingVertical: 16, textAlign: 'center' },
});
