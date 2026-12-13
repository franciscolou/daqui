import { View, Text, StyleSheet, Image } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Palette } from '../constants/Colors';
import { CATEGORY_ICONS, PostCategory } from '../data/mock';
import { AppNotification } from '../lib/api';
import { useTheme, useThemedStyles } from '../lib/theme';
import { useT } from '../lib/i18n';
import { formatExactDateTime } from '../lib/time';

/**
 * Corpo da prévia de um post/comentário removido pela moderação, compartilhado
 * entre o modal (desktop, ver RemovedContentModal) e a tela cheia (mobile, ver
 * app/removed/[id].tsx). `onLeave` roda antes de sair pelo link dos termos.
 */
export default function RemovedContentView({
  notification,
  onLeave,
}: {
  notification: AppNotification;
  onLeave?: () => void;
}) {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const snapshot = notification.snapshot;
  const catColor = snapshot?.category ? Colors.category[snapshot.category as PostCategory] : undefined;

  if (!snapshot) return null;
  return (
      <View style={styles.body}>
        <View style={styles.metaRow}>
          {!!snapshot.category && (
            <View style={[styles.catTag, { backgroundColor: (catColor ?? Colors.primary) + '18' }]}>
              <Ionicons
                name={(CATEGORY_ICONS[snapshot.category as PostCategory] ?? 'chatbubbles') as any}
                size={11}
                color={catColor ?? Colors.primary}
              />
              <Text style={[styles.catText, { color: catColor ?? Colors.primary }]}>
                {t(`categories.${snapshot.category}`, { defaultValue: snapshot.category })}
              </Text>
            </View>
          )}
          <Text style={styles.date}>{formatExactDateTime(snapshot.createdAt)}</Text>
        </View>

        {!!snapshot.title && <Text style={styles.title}>{snapshot.title}</Text>}
        <Text style={styles.content}>{snapshot.content}</Text>

        {!!snapshot.imageUrl && (
          <Image source={{ uri: snapshot.imageUrl }} style={styles.image} resizeMode="cover" />
        )}

        {!!snapshot.location && (
          <View style={styles.locationRow}>
            <Ionicons name="location-outline" size={13} color={Colors.textTertiary} />
            <Text style={styles.locationText}>{snapshot.location}</Text>
          </View>
        )}

        <View style={styles.noticeBox}>
          <Ionicons name="information-circle-outline" size={15} color={Colors.textTertiary} />
          <Text style={styles.noticeText}>
            {t('removed.noticeBefore')}{' '}
            <Text style={styles.noticeLink} onPress={() => { onLeave?.(); router.push('/legal/terms'); }}>{t('auth.termsOfUse')}</Text>.
          </Text>
        </View>
      </View>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  body: { gap: 4 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  catTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  catText: { fontSize: 11, fontWeight: '700' },
  date: { fontSize: 12, color: Colors.textTertiary },
  title: { fontSize: 16, fontWeight: '800', color: Colors.text, marginBottom: 2 },
  content: { fontSize: 14, color: Colors.text, lineHeight: 20 },
  image: {
    width: '100%',
    height: 200,
    borderRadius: 14,
    marginTop: 10,
    backgroundColor: Colors.border,
  },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 10 },
  locationText: { fontSize: 12, color: Colors.textTertiary },
  noticeBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: Colors.borderLight,
    borderRadius: 12,
    padding: 12,
    marginTop: 16,
  },
  noticeText: { flex: 1, fontSize: 12, color: Colors.textSecondary, lineHeight: 17 },
  noticeLink: { textDecorationLine: 'underline' },
});
