import { View, Text, StyleSheet, TouchableOpacity, TextInput } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Palette } from '../constants/Colors';
import { useT } from '../lib/i18n';
import { useTheme, useThemedStyles } from '../lib/theme';

export type MapMode = 'all' | 'events';

/** Cor de destaque do modo: verde da marca em "Tudo", roxo de Eventos em
 *  "Eventos" — é o que sinaliza a troca de contexto na barra, no filtro e na
 *  lista, sem precisar de rótulo extra. */
export function useMapAccent(mode: MapMode): string {
  const Colors = useTheme();
  return mode === 'events' ? Colors.category.evento : Colors.primaryDark;
}

/** Seletor exclusivo "Tudo" / "Eventos" do cabeçalho do mapa. */
export function MapModeSwitch({
  mode,
  onChange,
  stretch,
}: {
  mode: MapMode;
  onChange: (mode: MapMode) => void;
  // Ocupa a largura toda (celular / barra lateral da tela cheia).
  stretch?: boolean;
}) {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const items: { key: MapMode; label: string; icon: string }[] = [
    { key: 'all', label: t('map.mode.all'), icon: 'layers-outline' },
    { key: 'events', label: t('map.mode.events'), icon: 'calendar-outline' },
  ];
  return (
    <View style={[styles.switch, stretch && styles.switchStretch]} accessibilityRole="tablist">
      {items.map((item) => {
        const active = mode === item.key;
        const accent = item.key === 'events' ? Colors.category.evento : Colors.primaryDark;
        return (
          <TouchableOpacity
            key={item.key}
            style={[styles.option, stretch && styles.optionStretch, active && styles.optionActive]}
            onPress={() => onChange(item.key)}
            activeOpacity={0.85}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
          >
            <Ionicons name={item.icon as any} size={15} color={active ? accent : Colors.textTertiary} />
            <Text style={[styles.optionText, active && { color: accent }]}>{item.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export type MapListScope = 'all' | 'viewport';

/** Alcance da lista (e da busca), logo abaixo da busca: "Tudo" (posts com
 *  local em qualquer lugar, os mais perto primeiro) ou "No recorte do mapa"
 *  (só o que está visível agora — acompanha o arrastar/zoom). */
export function MapScopeSwitch({
  mode,
  scope,
  onChange,
  stretch,
}: {
  mode: MapMode;
  scope: MapListScope;
  onChange: (scope: MapListScope) => void;
  // Ocupa a largura toda (celular / barra lateral da tela cheia).
  stretch?: boolean;
}) {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const accent = useMapAccent(mode);
  const items: { key: MapListScope; label: string; icon: string }[] = [
    { key: 'all', label: t('map.scope.all'), icon: 'globe-outline' },
    { key: 'viewport', label: t('map.scope.viewport'), icon: 'scan-outline' },
  ];
  return (
    <View style={[styles.switch, stretch ? styles.switchStretch : styles.switchStart]} accessibilityRole="radiogroup" accessibilityLabel={t('map.scope.label')}>
      {items.map((item) => {
        const active = scope === item.key;
        return (
          <TouchableOpacity
            key={item.key}
            style={[styles.option, stretch && styles.optionStretch, styles.optionCompact, active && styles.optionActive]}
            onPress={() => onChange(item.key)}
            activeOpacity={0.85}
            accessibilityRole="radio"
            accessibilityState={{ checked: active }}
          >
            <Ionicons name={item.icon as any} size={14} color={active ? accent : Colors.textTertiary} />
            <Text style={[styles.optionText, styles.optionTextCompact, active && { color: accent }]} numberOfLines={1}>
              {item.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

/** Busca por palavra-chave + botão do filtro (com contador quando ativo). */
export function MapSearchBar({
  mode,
  value,
  onChangeText,
  filterOpen,
  onToggleFilter,
  filterCount,
}: {
  mode: MapMode;
  value: string;
  onChangeText: (v: string) => void;
  filterOpen: boolean;
  onToggleFilter: () => void;
  // Quantos filtros estão aplicados (0 = nenhum, sem selo).
  filterCount: number;
}) {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const accent = useMapAccent(mode);
  const highlighted = filterOpen || filterCount > 0;
  return (
    <View style={styles.searchRow}>
      <View style={styles.inputWrap}>
        <Ionicons name="search" size={17} color={Colors.textTertiary} />
        <TextInput
          style={styles.input}
          placeholder={mode === 'events' ? t('map.search.eventsPlaceholder') : t('map.search.placeholder')}
          placeholderTextColor={Colors.textTertiary}
          value={value}
          onChangeText={onChangeText}
          returnKeyType="search"
          maxLength={100}
          accessibilityLabel={t('map.search.label')}
        />
        {!!value && (
          <TouchableOpacity
            style={styles.clearBtn}
            onPress={() => onChangeText('')}
            accessibilityLabel={t('map.search.clear')}
          >
            <Ionicons name="close" size={14} color={Colors.textSecondary} />
          </TouchableOpacity>
        )}
      </View>
      <TouchableOpacity
        style={[
          styles.filterBtn,
          highlighted && { borderColor: accent, backgroundColor: accent + '14' },
        ]}
        onPress={onToggleFilter}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityState={{ expanded: filterOpen }}
        accessibilityLabel={mode === 'events' ? t('map.filter.eventsLabel') : t('map.filter.label')}
      >
        <Ionicons name="options-outline" size={20} color={highlighted ? accent : Colors.textSecondary} />
        {filterCount > 0 && (
          <View style={[styles.badge, { backgroundColor: accent }]}>
            <Text style={styles.badgeText}>{filterCount}</Text>
          </View>
        )}
      </TouchableOpacity>
    </View>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  switch: {
    flexDirection: 'row',
    gap: 2,
    padding: 3,
    borderRadius: 12,
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.borderLight,
  },
  switchStretch: { alignSelf: 'stretch' },
  switchStart: { alignSelf: 'flex-start' },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 9,
  },
  optionStretch: { flex: 1 },
  optionActive: { backgroundColor: Colors.surface, ...Colors.shadow.sm },
  optionText: { fontSize: 13, fontWeight: '700', color: Colors.textTertiary },
  optionCompact: { paddingVertical: 6 },
  optionTextCompact: { fontSize: 12.5, flexShrink: 1 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  inputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 46,
    backgroundColor: Colors.surface,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Colors.border,
    paddingLeft: 14,
    paddingRight: 8,
  },
  input: { flex: 1, minWidth: 0, height: '100%', fontSize: 15, color: Colors.text },
  clearBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.borderLight,
  },
  filterBtn: {
    width: 46,
    height: 46,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: -6,
    right: -6,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: Colors.surface,
  },
  badgeText: { fontSize: 10, fontWeight: '800', color: '#fff' },
});
