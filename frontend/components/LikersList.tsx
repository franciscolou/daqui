import { View, Text, StyleSheet, Image, TouchableOpacity, TextInput, FlatList } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import { Palette } from '../constants/Colors';
import { User } from '../data/mock';
import { api } from '../lib/api';
import { useTheme, useThemedStyles } from '../lib/theme';
import { useT } from '../lib/i18n';
import { ListRowSkeleton } from './Skeleton';

/**
 * Busca + lista de quem curtiu um post, compartilhada entre o modal (desktop,
 * ver LikersModal) e a tela cheia (mobile, ver app/likers/[postId].tsx).
 * Carrega ao montar — quem quer recarregar remonta (`key`).
 */
export default function LikersList({
  postId,
  onSelect,
  fill,
}: {
  postId: string;
  onSelect: (user: User) => void;
  // Tela cheia: a lista ocupa o espaço que sobra (no modal ela só cresce até o card).
  fill?: boolean;
}) {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [likers, setLikers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  useEffect(() => {
    api
      .getPostLikers(postId)
      .then(setLikers)
      .catch(() => setLikers([]))
      .finally(() => setLoading(false));
  }, [postId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return likers;
    return likers.filter(
      (u) => u.name.toLowerCase().includes(q) || u.username.toLowerCase().includes(q),
    );
  }, [likers, search]);

  return (
    <>
      <View style={styles.searchBar}>
        <Ionicons name="search-outline" size={16} color={Colors.textTertiary} />
        <TextInput
          style={styles.searchInput}
          placeholder={t('common.search')}
          placeholderTextColor={Colors.textTertiary}
          value={search}
          onChangeText={setSearch}
        />
      </View>

      {loading ? (
        <ListRowSkeleton count={5} />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(u) => u.id}
          keyboardShouldPersistTaps="handled"
          style={fill ? styles.listFill : styles.list}
          ListEmptyComponent={
            <Text style={styles.empty}>
              {search ? t('likers.notFound') : t('likers.empty')}
            </Text>
          }
          renderItem={({ item }) => (
            <TouchableOpacity
              style={styles.row}
              activeOpacity={0.7}
              onPress={() => onSelect(item)}
            >
              <Image source={{ uri: item.avatar }} style={styles.avatar} />
              <View style={styles.rowInfo}>
                <Text style={styles.rowName} numberOfLines={1}>{item.name}</Text>
                <Text style={styles.rowSub} numberOfLines={1}>@{item.username}</Text>
              </View>
            </TouchableOpacity>
          )}
        />
      )}
    </>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.background,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 40,
    marginBottom: 8,
  },
  searchInput: { flex: 1, fontSize: 14, color: Colors.text, outlineStyle: 'none' } as any,
  list: { flexGrow: 0 },
  listFill: { flex: 1 },
  empty: { fontSize: 14, color: Colors.textTertiary, textAlign: 'center', paddingVertical: 24 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 12,
  },
  avatar: { width: 42, height: 42, borderRadius: 14, backgroundColor: Colors.border },
  rowInfo: { flex: 1, minWidth: 0 },
  rowName: { fontSize: 14, fontWeight: '700', color: Colors.text },
  rowSub: { fontSize: 12, color: Colors.textTertiary, marginTop: 1 },
});
