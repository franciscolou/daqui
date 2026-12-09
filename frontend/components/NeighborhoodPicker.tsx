import { View, Text, StyleSheet, TextInput, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { Palette } from '../constants/Colors';
import { SEARCH_DEBOUNCE_MS } from '../constants/config';
import { useTheme, useThemedStyles } from '../lib/theme';
import { useT } from '../lib/i18n';
import { searchNeighborhoods, NeighborhoodSuggestion } from '../lib/geocode';
import { Coords, getDeviceCoords } from '../lib/location';
import MapPickButton from './MapPickButton';
import NeighborhoodMapPickerModal from './NeighborhoodMapPickerModal';

// Seletor de bairros com autocomplete (typeahead) — substitui o antigo campo
// "bairros separados por vírgula". Enquanto o anunciante digita, sugestões vão
// aparecendo (nome · cidade · país), ordenadas por proximidade de onde ele
// está. "Enter" confirma a primeira sugestão; um texto que não bate com
// nenhuma sugestão ainda pode ser adicionado (chip "não verificado").
//
// Quem não sabe o nome do bairro pode escolher no mapa: o botão abre o
// NeighborhoodMapPickerModal, que adiciona bairros por etapas (toca no ponto →
// confirma → toca no próximo). As duas vias usam Nominatim puro — o resultado
// aqui é o NOME do bairro (chip de segmentação), não um endereço com número,
// então não precisa da precisão do geocoder pago que o app usa nos pins.

interface NeighborhoodPickerProps {
  value: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  // Limite opcional (ex.: `max_neighborhoods` do plano). Ao atingir, o campo
  // de digitação some e mostramos o aviso de limite.
  max?: number | null;
}

export default function NeighborhoodPicker({ value, onChange, placeholder, max }: NeighborhoodPickerProps) {
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { t } = useT();

  const [mapOpen, setMapOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<NeighborhoodSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [coords, setCoords] = useState<Coords | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);

  // Coordenadas do dispositivo (best-effort, silencioso) só pra ordenar as
  // sugestões por proximidade — se o usuário negar, seguimos sem ordenação.
  useEffect(() => {
    getDeviceCoords().then(setCoords).catch(() => {});
  }, []);

  const atMax = max != null && value.length >= max;

  const addChip = (name: string) => {
    const norm = name.trim();
    if (!norm) return;
    if (value.some((v) => v.toLowerCase() === norm.toLowerCase())) return;
    if (max != null && value.length >= max) return;
    onChange([...value, norm]);
    setQuery('');
    setSuggestions([]);
  };

  const removeChip = (idx: number) => onChange(value.filter((_, i) => i !== idx));

  const runSearch = (q: string) => {
    if (q.trim().length < 2) {
      setSuggestions([]);
      setLoading(false);
      return;
    }
    const id = ++seq.current;
    setLoading(true);
    searchNeighborhoods(q, coords)
      .then((r) => { if (id === seq.current) setSuggestions(r); })
      .catch(() => { if (id === seq.current) setSuggestions([]); })
      .finally(() => { if (id === seq.current) setLoading(false); });
  };

  const onChangeQuery = (v: string) => {
    setQuery(v);
    // Liga o "buscando" já no debounce, pra a linha de carregamento aparecer
    // assim que o termo fica válido, sem esperar o timer.
    if (v.trim().length >= 2) setLoading(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => runSearch(v), SEARCH_DEBOUNCE_MS);
  };

  // Enter confirma a primeira sugestão (se houver); senão adiciona o texto
  // digitado como bairro "não verificado". Vírgula tem o mesmo efeito.
  const onSubmit = () => {
    if (suggestions.length > 0) addChip(suggestions[0].name);
    else if (query.trim()) addChip(query);
  };

  const trimmedQuery = query.trim();
  const showDropdown = !atMax && trimmedQuery.length >= 2;
  const showUseTyped = !suggestions.some((s) => s.name.toLowerCase() === trimmedQuery.toLowerCase());

  return (
    <View style={styles.wrap}>
      {value.length > 0 && (
        <View style={styles.chipList}>
          {value.map((name, idx) => (
            <View key={`${name}-${idx}`} style={styles.chip}>
              <Text style={styles.chipText} numberOfLines={1}>{name}</Text>
              <TouchableOpacity style={styles.chipRemoveBtn} onPress={() => removeChip(idx)} hitSlop={8}>
                <Ionicons name="close" size={14} color={Colors.primary} />
              </TouchableOpacity>
            </View>
          ))}
        </View>
      )}

      {atMax ? (
        <Text style={styles.limitText}>
          {t(max === 1 ? 'location.neighborhoodPicker.limit' : 'location.neighborhoodPicker.limitPlural', { count: max })}
        </Text>
      ) : (
        <View style={styles.inputRow}>
          <Ionicons name="search" size={16} color={Colors.textTertiary} />
          <TextInput
            style={styles.input}
            value={query}
            onChangeText={onChangeQuery}
            onSubmitEditing={onSubmit}
            onKeyPress={(e) => {
              if (e.nativeEvent.key === ',') { e.preventDefault?.(); onSubmit(); }
            }}
            placeholder={placeholder || t('location.neighborhoodPicker.placeholder')}
            placeholderTextColor={Colors.textTertiary}
            autoCapitalize="words"
            autoCorrect={false}
            returnKeyType="done"
          />
          {loading && <ActivityIndicator size="small" color={Colors.primary} />}
          <MapPickButton onPress={() => setMapOpen(true)} label={t('location.mapPickButton.label')} />
        </View>
      )}

      {/* Dropdown sempre visível com termo de 2+ letras — mesmo sem sugestão do
          geocoder, a linha "Usar “X”" confirma que o texto foi reconhecido e
          permite adicioná-lo assim mesmo (chip "não verificado"). */}
      {showDropdown && (
        <View style={styles.suggestions}>
          {suggestions.map((s, i) => (
            <TouchableOpacity
              key={`${s.label}-${i}`}
              style={[styles.suggestionRow, i === 0 && styles.suggestionRowFirst]}
              activeOpacity={0.7}
              onPress={() => addChip(s.name)}
            >
              <Ionicons name="location-outline" size={15} color={Colors.textTertiary} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.suggestionName} numberOfLines={1}>{s.name}</Text>
                {!!(s.city || s.country) && (
                  <Text style={styles.suggestionMeta} numberOfLines={1}>
                    {[s.city, s.country].filter(Boolean).join(' · ')}
                  </Text>
                )}
              </View>
            </TouchableOpacity>
          ))}
          {loading && suggestions.length === 0 && (
            <View style={[styles.suggestionRow, styles.suggestionRowFirst]}>
              <ActivityIndicator size="small" color={Colors.textTertiary} />
              <Text style={styles.suggestionMeta}>{t('location.neighborhoodPicker.searching')}</Text>
            </View>
          )}
          {showUseTyped && (
            <TouchableOpacity
              style={[styles.suggestionRow, suggestions.length === 0 && !loading && styles.suggestionRowFirst]}
              activeOpacity={0.7}
              onPress={() => addChip(query)}
            >
              <Ionicons name="add-circle-outline" size={15} color={Colors.primary} />
              <Text style={[styles.suggestionName, { color: Colors.primary, flex: 1 }]} numberOfLines={1}>
                {t('location.neighborhoodPicker.useTyped', { query: query.trim() })}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      <NeighborhoodMapPickerModal
        visible={mapOpen}
        onClose={() => setMapOpen(false)}
        value={value}
        onChange={onChange}
        max={max}
        // Centra onde o usuário está, quando ele permitiu a localização —
        // senão o modal cai no seu centro padrão.
        initialCenter={coords ?? undefined}
      />
    </View>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  wrap: { gap: 8 },
  chipList: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chipRemoveBtn: { borderRadius: 999 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
    paddingLeft: 12,
    paddingRight: 8,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: Colors.primaryFaint,
    borderWidth: 1,
    borderColor: Colors.primary,
  },
  chipText: { fontSize: 13, fontWeight: '700', color: Colors.primary, flexShrink: 1 },

  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    backgroundColor: Colors.surface,
  },
  input: {
    flex: 1,
    paddingVertical: 11,
    fontSize: 14,
    color: Colors.text,
    outlineStyle: 'none',
  } as any,

  limitText: { fontSize: 12, fontWeight: '600', color: Colors.textTertiary },

  suggestions: {
    borderWidth: 1,
    borderColor: Colors.borderLight,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: Colors.surface,
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.borderLight,
  },
  suggestionRowFirst: { borderTopWidth: 0 },
  suggestionName: { fontSize: 14, fontWeight: '600', color: Colors.text },
  suggestionMeta: { fontSize: 12, color: Colors.textTertiary, marginTop: 1 },
});
