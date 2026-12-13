import { View, Text, StyleSheet, TouchableOpacity, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import { Palette } from '../../constants/Colors';
import { goBack } from '../../lib/navigation';
import { getRemovedContentPreview } from '../../lib/removedContentPreview';
import { useTheme, useThemedStyles } from '../../lib/theme';
import FeedLayout from '../../components/FeedLayout';
import RemovedContentView from '../../components/RemovedContentView';
import { useT } from '../../lib/i18n';

/** Tela cheia só usada no mobile — no desktop, a prévia abre como modal (ver RemovedContentModal). */
export default function RemovedContentScreen() {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { id } = useLocalSearchParams<{ id: string }>();
  const notification = getRemovedContentPreview(id);
  const isPost = notification?.type !== 'comment_removed';

  return (
    <FeedLayout showMobileMenu={false}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.iconBtn} onPress={() => goBack('/(tabs)/notifications')}>
          <Ionicons name="chevron-back" size={22} color={Colors.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {isPost ? t('removed.post') : t('removed.comment')}
        </Text>
        <View style={styles.iconBtn} />
      </View>

      {notification ? (
        <ScrollView contentContainerStyle={styles.body}>
          <RemovedContentView notification={notification} />
        </ScrollView>
      ) : (
        <Text style={styles.unavailable}>{t('removed.unavailable')}</Text>
      )}
    </FeedLayout>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
  },
  iconBtn: { width: 38, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, fontSize: 17, fontWeight: '800', color: Colors.text },
  body: { padding: 18 },
  unavailable: { padding: 24, fontSize: 14, color: Colors.textSecondary, textAlign: 'center' },
});
