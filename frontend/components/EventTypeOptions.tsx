import { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Palette } from '../constants/Colors';
import { SEARCH_DEBOUNCE_MS } from '../constants/config';
import { api, EventTypeOption } from '../lib/api';
import { useT } from '../lib/i18n';
import { useThemedStyles } from '../lib/theme';

// Peças compartilhadas entre o dropdown do formulário de evento
// (EventTypeSelect) e o filtro de tipos do mapa (EventTypeFilter): a busca
// com debounce e a linha de opção com checkbox + contagem de eventos ativos.

/** Busca tipos de evento com debounce; `enabled=false` não dispara nada
 *  (dropdown fechado). Query vazia devolve os tipos mais usados. */
export function useEventTypeSearch(query: string, enabled: boolean) {
  // Resultado guardado junto do termo que o gerou: "carregando" é só "o
  // resultado em mãos é de outro termo" — derivado, sem setState no effect.
  const [result, setResult] = useState<{ query: string | null; options: EventTypeOption[] }>({
    query: null,
    options: [],
  });

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      api
        .searchEventTypes(query)
        .then((options) => { if (!cancelled) setResult({ query, options }); })
        .catch(() => { if (!cancelled) setResult({ query, options: [] }); });
    }, query.trim() ? SEARCH_DEBOUNCE_MS : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, enabled]);

  return { options: result.options, loading: enabled && result.query !== query };
}

/** Fecha algo ao clicar fora de `ref` (só web — no nativo não existe
 *  "clique fora" sem um overlay, então quem usa oferece um botão de fechar). */
export function useOutsideClick(ref: React.RefObject<View | null>, active: boolean, onOutside: () => void) {
  const handlerRef = useRef(onOutside);
  useEffect(() => {
    handlerRef.current = onOutside;
  });
  useEffect(() => {
    if (!active || Platform.OS !== 'web' || typeof document === 'undefined') return;
    const listener = (e: MouseEvent) => {
      const node = ref.current as unknown as HTMLElement | null;
      if (node && !node.contains(e.target as Node)) handlerRef.current();
    };
    document.addEventListener('mousedown', listener);
    return () => document.removeEventListener('mousedown', listener);
  }, [active, ref]);
}

export function EventTypeOptionRow({
  name,
  color,
  activeCount,
  selected,
  disabled,
  onPress,
}: {
  name: string;
  // Cor gravada do tipo — pinta o check marcado, o ponto e a contagem.
  color: string;
  activeCount: number;
  selected: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { t } = useT();
  const styles = useThemedStyles(makeStyles);
  const accent = color;
  return (
    <TouchableOpacity
      style={[styles.row, disabled && styles.rowDisabled]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.7}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected, disabled }}
    >
      <View style={[styles.check, selected && { backgroundColor: accent, borderColor: accent }]}>
        {selected && <Ionicons name="checkmark" size={13} color="#fff" />}
      </View>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text style={[styles.name, selected && styles.nameSelected]} numberOfLines={1}>
        {name}
      </Text>
      <Text style={[styles.count, activeCount > 0 && { color: accent }]}>
        {activeCount > 0 ? t('eventTypes.activeCount', { count: activeCount }) : t('eventTypes.noActive')}
      </Text>
    </TouchableOpacity>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  // Linha full-width de lista: canto reto de propósito (ver nota de hover em
  // lib/globalStyles.web.ts — só botões "soltos" precisam de borderRadius).
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  rowDisabled: { opacity: 0.45 },
  check: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: { width: 8, height: 8, borderRadius: 4, marginLeft: 2, marginRight: -4 },
  name: { flex: 1, fontSize: 14, fontWeight: '600', color: Colors.text },
  nameSelected: { fontWeight: '700' },
  count: { fontSize: 12, fontWeight: '600', color: Colors.textTertiary },
});
