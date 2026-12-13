import { useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Platform, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Palette } from '../constants/Colors';
import { NEIGHBORHOOD_SEARCH_MIN_CHARS, SEARCH_DEBOUNCE_MS } from '../constants/config';
import { api, PlaceKind, PlaceSearchResult } from '../lib/api';
import { GlassBackdrop, glassSurface } from '../lib/glass';
import { useT } from '../lib/i18n';
import { useTheme, useThemedStyles } from '../lib/theme';
import { ROUND_ICON_HIT } from '../lib/iconHit';

export const PLACE_KIND_ICONS: Record<PlaceKind, keyof typeof Ionicons.glyphMap> = {
  state: 'flag-outline',
  city: 'business-outline',
  neighborhood: 'location-outline',
  district: 'map-outline',
  subdistrict: 'grid-outline',
};

interface PlaceSearchProps {
  // Ponto de referência ([lng, lat]; a localização do usuário) — os
  // resultados vêm do mais perto pro mais longe.
  near?: () => [number, number] | undefined;
  onPick: (place: PlaceSearchResult) => void;
}

// Estado da busca de lugares (texto, debounce, resultados) — usado pela caixa
// com dropdown abaixo e pelo painel do mapa em tela cheia no celular
// (app/neighborhoods), que mostra os resultados dentro dele.
export function usePlaceSearch(near?: () => [number, number] | undefined) {
  const [text, setText] = useState('');
  const [results, setResults] = useState<PlaceSearchResult[]>([]);
  const [open, setOpen] = useState(false);
  const [searched, setSearched] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const seq = useRef(0);

  const onChange = (value: string) => {
    setText(value);
    clearTimeout(timer.current);
    const term = value.trim();
    const id = ++seq.current;
    if (term.length < NEIGHBORHOOD_SEARCH_MIN_CHARS) {
      setResults([]);
      setSearched(false);
      setOpen(false);
      return;
    }
    timer.current = setTimeout(() => {
      api.searchPlaces(term, near?.())
        .then((r) => {
          if (id !== seq.current) return;
          setResults(r);
          setSearched(true);
          setOpen(true);
        })
        .catch(() => {
          if (id !== seq.current) return;
          setResults([]);
          setSearched(true);
          setOpen(true);
        });
    }, SEARCH_DEBOUNCE_MS);
  };

  // Escolheu um resultado: o texto vira o nome dele e a lista fecha.
  const settle = (place: PlaceSearchResult) => {
    seq.current++;
    clearTimeout(timer.current);
    setText(place.name);
    setOpen(false);
  };

  const clear = () => {
    seq.current++;
    clearTimeout(timer.current);
    setText('');
    setResults([]);
    setSearched(false);
    setOpen(false);
  };

  return { text, onChange, results, searched, open, setOpen, settle, clear };
}

// "Bairro · Rio de Janeiro, RJ" — tipo do lugar e onde fica.
export function usePlaceSubtitle() {
  const { t } = useT();
  return (p: PlaceSearchResult) => {
    const kind = t(`neighborhoods.placeKind.${p.kind}`);
    if (p.kind === 'state') return kind;
    if (p.kind === 'city') return `${kind} · ${p.state}`;
    return `${kind} · ${p.city}, ${p.state}`;
  };
}

// Busca do painel de bairros: estados, cidades e tudo do nível de bairro
// (bairros, distritos, subdistritos), em qualquer lugar do país — só o banco
// do servidor (GET /neighborhoods/search), nenhum provedor externo. Escolher
// um resultado entrega o lugar pra tela, que enquadra/seleciona no mapa.
export default function PlaceSearch({ near, onPick }: PlaceSearchProps) {
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { t } = useT();
  const { text, onChange, results, searched, open, setOpen, settle, clear } = usePlaceSearch(near);
  const subtitle = usePlaceSubtitle();

  const pick = (place: PlaceSearchResult) => {
    settle(place);
    onPick(place);
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.inputRow}>
        <Ionicons name="search" size={17} color={Colors.textTertiary} />
        <TextInput
          value={text}
          onChangeText={onChange}
          onFocus={() => { if (results.length || searched) setOpen(true); }}
          onSubmitEditing={() => { if (results[0]) pick(results[0]); }}
          onKeyPress={(e) => { if (e.nativeEvent.key === 'Escape') setOpen(false); }}
          placeholder={t('neighborhoods.placeSearchPlaceholder')}
          placeholderTextColor={Colors.textTertiary}
          style={styles.input}
          returnKeyType="search"
          accessibilityLabel={t('neighborhoods.placeSearchPlaceholder')}
        />
        {!!text && (
          <TouchableOpacity style={ROUND_ICON_HIT} onPress={clear} hitSlop={8} accessibilityLabel={t('neighborhoods.placeSearchClear')}>
            <Ionicons name="close-circle" size={17} color={Colors.textTertiary} />
          </TouchableOpacity>
        )}
      </View>

      {open && (
        <View style={[styles.dropdown, glassSurface(Colors, 14)]}>
          {/* Vidro fosco (quase opaco), como nos diálogos: a lista fica por
              cima do mapa e precisa ser lida sem o mapa vazando por trás. */}
          <GlassBackdrop radius={14} interactive={false} />
          {results.length === 0 ? (
            <Text style={styles.empty}>{t('neighborhoods.placeSearchEmpty')}</Text>
          ) : (
            <ScrollView style={styles.list} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
            {results.map((p, i) => (
              <TouchableOpacity
                key={`${p.kind}|${p.code ?? p.state}|${p.key}|${i}`}
                style={[styles.row, i === results.length - 1 && styles.rowLast]}
                activeOpacity={0.7}
                onPress={() => pick(p)}
              >
                <View style={styles.rowIcon}>
                  <Ionicons name={PLACE_KIND_ICONS[p.kind]} size={15} color={Colors.primaryDark} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.rowName} numberOfLines={1}>{p.name}</Text>
                  <Text style={styles.rowMeta} numberOfLines={1}>{subtitle(p)}</Text>
                </View>
              </TouchableOpacity>
            ))}
            </ScrollView>
          )}
        </View>
      )}
    </View>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  // zIndex: o dropdown abre por cima do mapa logo abaixo.
  wrap: { zIndex: 20 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    paddingHorizontal: 12,
    height: 42,
  },
  input: {
    flex: 1,
    fontSize: 14,
    color: Colors.text,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null),
  },
  dropdown: {
    position: 'absolute',
    top: 48,
    left: 0,
    right: 0,
    borderRadius: 14,
    overflow: 'hidden',
  },
  list: { maxHeight: 360 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  rowLast: { borderBottomWidth: 0 },
  rowIcon: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary + '1A',
  },
  rowName: { fontSize: 14, fontWeight: '700', color: Colors.text },
  rowMeta: { fontSize: 12, color: Colors.textTertiary, marginTop: 1 },
  empty: { fontSize: 13, color: Colors.textTertiary, padding: 14, textAlign: 'center' },
});
