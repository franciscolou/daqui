import { useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Palette } from '../constants/Colors';
import { EVENT_TYPE_NAME_MAX_LENGTH, EVENT_TYPES_MAX_PER_EVENT } from '../constants/config';
import { useT } from '../lib/i18n';
import { eventTypeColor } from '../lib/events';
import { foldText } from '../lib/text';
import { useTheme, useThemedStyles } from '../lib/theme';
import { EventTypeOptionRow, useEventTypeSearch, useOutsideClick } from './EventTypeOptions';

// Mesma normalização de exibição do backend (services/event_type.py::_display_name).
function displayName(raw: string): string {
  const name = raw.replace(/\s+/g, ' ').trim();
  return name.charAt(0).toLocaleUpperCase('pt-BR') + name.slice(1);
}

/**
 * Dropdown com busca e multisseleção dos tipos de evento (tags criadas pelos
 * usuários). Lista os tipos existentes com a contagem de eventos ativos e,
 * quando o termo digitado não existe ainda, oferece criá-lo na hora — o tipo
 * novo passa a existir pra todo mundo quando o evento é publicado.
 * O valor é a lista de NOMES (tipos novos ainda não têm id).
 */
export default function EventTypeSelect({
  value,
  onChange,
}: {
  value: string[];
  onChange: (names: string[]) => void;
}) {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const accent = Colors.category.evento;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef<View>(null);
  const { options, loading } = useEventTypeSearch(query, open);

  const close = () => {
    setOpen(false);
    setQuery('');
  };
  useOutsideClick(wrapRef, open, close);

  // Cor de cada chip escolhido: a gravada, se o tipo já veio da busca; a
  // prevista pelo mesmo hash do backend, se é uma tag nova (ainda sem id).
  const [colorByKey, setColorByKey] = useState<Record<string, string>>({});
  const colorOf = (name: string) => colorByKey[foldText(name)] ?? eventTypeColor(name);

  const selectedKeys = useMemo(() => new Set(value.map(foldText)), [value]);
  const atMax = value.length >= EVENT_TYPES_MAX_PER_EVENT;
  const trimmed = query.trim();
  const canCreate =
    !!trimmed &&
    !options.some((o) => foldText(o.name) === foldText(trimmed)) &&
    !selectedKeys.has(foldText(trimmed));

  const toggle = (name: string, color?: string) => {
    const key = foldText(name);
    if (selectedKeys.has(key)) onChange(value.filter((v) => foldText(v) !== key));
    else if (!atMax) {
      setColorByKey((m) => ({ ...m, [key]: color ?? eventTypeColor(name) }));
      onChange([...value, name]);
    }
  };


  const create = () => {
    if (!canCreate || atMax) return;
    onChange([...value, displayName(trimmed)]);
    setQuery('');
  };

  // Enter: cria o termo se ele ainda não existe, senão marca/desmarca o
  // primeiro resultado. Esc fecha. (Só web — no nativo é o teclado virtual.)
  const handleKeyPress = (e: any) => {
    const key = e?.nativeEvent?.key;
    if (key === 'Escape') close();
  };
  const handleSubmit = () => {
    if (canCreate) create();
    else if (options[0]) toggle(options[0].name, options[0].color);
  };

  return (
    <View ref={wrapRef} style={styles.wrap}>
      <TouchableOpacity
        style={[styles.trigger, open && { borderColor: accent }]}
        onPress={() => (open ? close() : setOpen(true))}
        activeOpacity={0.85}
        accessibilityRole="combobox"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={t('eventTypes.label')}
      >
        <View style={styles.triggerBody}>
          {value.length === 0 ? (
            <Text style={styles.placeholder} numberOfLines={1}>{t('eventTypes.placeholder')}</Text>
          ) : (
            value.map((name) => (
              <View key={name} style={[styles.chip, { backgroundColor: colorOf(name) + '1F' }]}>
                <Text style={[styles.chipText, { color: colorOf(name) }]} numberOfLines={1}>{name}</Text>
                <TouchableOpacity
                  style={styles.chipRemove}
                  onPress={() => toggle(name)}
                  hitSlop={6}
                  accessibilityLabel={t('eventTypes.remove', { name })}
                >
                  <Ionicons name="close" size={12} color={colorOf(name)} />
                </TouchableOpacity>
              </View>
            ))
          )}
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={Colors.textTertiary} />
      </TouchableOpacity>

      {open && (
        <View style={styles.panel}>
          <View style={styles.searchRow}>
            <Ionicons name="search" size={16} color={Colors.textTertiary} />
            <TextInput
              style={styles.searchInput}
              placeholder={t('eventTypes.searchPlaceholder')}
              placeholderTextColor={Colors.textTertiary}
              value={query}
              onChangeText={setQuery}
              onKeyPress={handleKeyPress}
              onSubmitEditing={handleSubmit}
              autoFocus
              maxLength={EVENT_TYPE_NAME_MAX_LENGTH}
              returnKeyType="done"
            />
            {loading && <ActivityIndicator size="small" color={accent} />}
          </View>

          <ScrollView
            nativeID="daqui-thin-scroll-event-type-select"
            style={styles.list}
            keyboardShouldPersistTaps="handled"
            nestedScrollEnabled
          >
            {canCreate && (
              <TouchableOpacity
                style={[styles.createRow, atMax && styles.disabled]}
                onPress={create}
                disabled={atMax}
                activeOpacity={0.7}
              >
                <View style={[styles.createIcon, { backgroundColor: eventTypeColor(trimmed) + '1F' }]}>
                  <Ionicons name="add" size={15} color={eventTypeColor(trimmed)} />
                </View>
                <Text style={styles.createText} numberOfLines={1}>
                  {t('eventTypes.create')}{' '}
                  <Text style={[styles.createName, { color: eventTypeColor(trimmed) }]}>{displayName(trimmed)}</Text>
                </Text>
              </TouchableOpacity>
            )}
            {options.map((o) => {
              const selected = selectedKeys.has(foldText(o.name));
              return (
                <EventTypeOptionRow
                  key={o.id}
                  name={o.name}
                  color={o.color}
                  activeCount={o.activeCount}
                  selected={selected}
                  disabled={!selected && atMax}
                  onPress={() => toggle(o.name, o.color)}
                />
              );
            })}
            {!loading && options.length === 0 && !canCreate && (
              <Text style={styles.empty}>
                {trimmed ? t('eventTypes.noResults') : t('eventTypes.empty')}
              </Text>
            )}
          </ScrollView>

          <View style={styles.footer}>
            <Text style={[styles.footerText, atMax && { color: accent }]}>
              {t('eventTypes.limit', { count: value.length, max: EVENT_TYPES_MAX_PER_EVENT })}
            </Text>
            {Platform.OS !== 'web' && (
              <TouchableOpacity style={styles.doneBtn} onPress={close} activeOpacity={0.8}>
                <Text style={[styles.doneText, { color: accent }]}>{t('eventTypes.done')}</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}
    </View>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  wrap: { position: 'relative', zIndex: 40 },
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    backgroundColor: Colors.surface,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Colors.border,
    paddingLeft: 10,
    paddingRight: 12,
    paddingVertical: 7,
  },
  triggerBody: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, minWidth: 0 },
  placeholder: { fontSize: 15, color: Colors.textTertiary, paddingHorizontal: 4 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingLeft: 10,
    paddingRight: 4,
    paddingVertical: 4,
    borderRadius: 999,
    maxWidth: '100%',
  },
  chipText: { fontSize: 13, fontWeight: '700', flexShrink: 1 },
  chipRemove: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  panel: {
    position: 'absolute',
    top: '100%',
    left: 0,
    right: 0,
    marginTop: 6,
    backgroundColor: Colors.surfaceElevated,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Colors.border,
    overflow: 'hidden',
    ...Colors.shadow.lg,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  searchInput: { flex: 1, paddingVertical: 11, fontSize: 14, color: Colors.text },
  list: { maxHeight: 248 },
  createRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  createIcon: { width: 20, height: 20, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  createText: { flex: 1, fontSize: 14, fontWeight: '600', color: Colors.textSecondary },
  createName: { fontWeight: '800' },
  disabled: { opacity: 0.45 },
  empty: { fontSize: 13, color: Colors.textTertiary, paddingHorizontal: 14, paddingVertical: 16, textAlign: 'center' },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
    backgroundColor: Colors.background,
  },
  footerText: { fontSize: 12, fontWeight: '600', color: Colors.textTertiary },
  doneBtn: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  doneText: { fontSize: 13, fontWeight: '800' },
});
