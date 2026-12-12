import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Palette } from '../constants/Colors';
import { CATEGORIES, CATEGORY_ICONS, Post, PostCategory } from '../data/mock';
import { useT } from '../lib/i18n';
import { useTheme, useThemedStyles } from '../lib/theme';

/**
 * Filtro efetivo: some sozinho quando a categoria escolhida deixa de existir
 * (último post dela apagado), em vez de deixar a timeline filtrada sem um
 * chip visível pra voltar.
 */
export function effectiveProfileCategory(posts: Post[], selected: PostCategory | null) {
  return selected && posts.some((p) => p.category === selected) ? selected : null;
}

/**
 * Chips de categoria da timeline de um perfil. Só lista as categorias em que
 * a pessoa já publicou (com a contagem), na ordem de `CATEGORIES` — em todo
 * perfil com post, mesmo com uma categoria só. `selected` null = todas.
 */
export default function ProfileCategoryFilter({
  posts,
  selected,
  onChange,
}: {
  posts: Post[];
  selected: PostCategory | null;
  onChange: (category: PostCategory | null) => void;
}) {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);

  const counts = useMemo(() => {
    const map = new Map<PostCategory, number>();
    for (const p of posts) map.set(p.category, (map.get(p.category) ?? 0) + 1);
    return map;
  }, [posts]);
  const active = effectiveProfileCategory(posts, selected);

  const categories = CATEGORIES.map((c) => c.key).filter(
    (key): key is PostCategory => key !== 'todos' && counts.has(key as PostCategory),
  );
  if (categories.length === 0) return null;

  const chip = (key: PostCategory | null, label: string, icon: string, count: number) => {
    const on = active === key;
    const color = key ? Colors.category[key] : Colors.primary;
    return (
      <TouchableOpacity
        key={key ?? 'todos'}
        style={[styles.chip, on ? { backgroundColor: color + '18', borderColor: color } : styles.chipOff]}
        onPress={() => onChange(key)}
        activeOpacity={0.8}
        accessibilityRole="radio"
        accessibilityState={{ selected: on }}
      >
        <Ionicons name={icon as any} size={14} color={on ? color : Colors.textTertiary} />
        <Text style={[styles.chipText, { color: on ? color : Colors.textSecondary }]}>{label}</Text>
        <Text style={[styles.chipCount, { color: on ? color : Colors.textTertiary }]}>{count}</Text>
      </TouchableOpacity>
    );
  };

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
      accessibilityRole="radiogroup"
    >
      {chip(null, t('categories.todos'), 'apps', posts.length)}
      {categories.map((c) => chip(c, t(`categories.${c}`), CATEGORY_ICONS[c], counts.get(c) ?? 0))}
    </ScrollView>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  row: { gap: 8, paddingHorizontal: 16, paddingBottom: 12 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 18,
    borderWidth: 1,
  },
  chipOff: { backgroundColor: Colors.surface, borderColor: Colors.border },
  chipText: { fontSize: 13, fontWeight: '600' },
  chipCount: { fontSize: 12, fontWeight: '700' },
});
