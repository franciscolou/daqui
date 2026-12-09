import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Palette } from '../constants/Colors';
import { Post } from '../data/mock';
import EventSchedule from './EventSchedule';
import { useTheme, useThemedStyles } from '../lib/theme';

/**
 * "Onde e quando" de um evento num bloco só: o local em destaque (é o que a
 * pessoa procura pra ir) e, logo abaixo e menores, o dia e o horário — com o
 * "+N dias" do `EventSchedule` abrindo os demais dias ali dentro. Tocar no
 * bloco leva ao pin no mapa (quando o post tem coordenadas). Usado no
 * `PostCard` (feed) e na tela do post; sem local, quem chama mostra só o
 * `EventSchedule`.
 */
export default function EventPlaceCard({ post, large }: { post: Post; large?: boolean }) {
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const accent = Colors.category.evento;
  const hasCoords = post.latitude != null && post.longitude != null;
  const place = [post.placeName, post.location].filter(Boolean).join(' · ');

  return (
    <TouchableOpacity
      style={[styles.card, large && styles.cardLarge, { backgroundColor: accent + '0D', borderColor: accent + '2E' }]}
      activeOpacity={hasCoords ? 0.8 : 1}
      disabled={!hasCoords}
      accessibilityRole={hasCoords ? 'link' : undefined}
      onPress={() =>
        router.push(`/(tabs)/map?focus=${post.id}&lat=${post.latitude}&lng=${post.longitude}` as any)
      }
    >
      <View style={[styles.iconBox, large && styles.iconBoxLarge, { backgroundColor: accent + '1F' }]}>
        <Ionicons name="location" size={large ? 22 : 20} color={accent} />
      </View>
      <View style={styles.texts}>
        <Text style={[styles.place, large && styles.placeLarge]} numberOfLines={2}>
          {place}
        </Text>
        <EventSchedule post={post} variant="meta" />
      </View>
      {hasCoords && <Ionicons name="chevron-forward" size={16} color={Colors.textTertiary} />}
    </TouchableOpacity>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    alignSelf: 'stretch',
    paddingVertical: 12,
    paddingLeft: 12,
    paddingRight: 10,
    borderRadius: 14,
    borderWidth: 1,
  },
  cardLarge: { paddingVertical: 14, paddingLeft: 14 },
  iconBox: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  iconBoxLarge: { width: 44, height: 44 },
  texts: { flex: 1, minWidth: 0, gap: 4 },
  place: { fontSize: 15, fontWeight: '700', color: Colors.text, letterSpacing: -0.2, lineHeight: 20 },
  placeLarge: { fontSize: 16, lineHeight: 21 },
});
