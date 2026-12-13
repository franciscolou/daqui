import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { Palette } from '../../constants/Colors';
import { goBack } from '../../lib/navigation';
import { useTheme, useThemedStyles } from '../../lib/theme';
import { profilePath } from '../../lib/routes';
import FeedLayout from '../../components/FeedLayout';
import LikersList from '../../components/LikersList';
import { useT } from '../../lib/i18n';

/** Tela cheia só usada no mobile — no desktop, "Curtidas" abre como modal (ver LikersModal). */
export default function LikersScreen() {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { postId } = useLocalSearchParams<{ postId: string }>();

  return (
    <FeedLayout showMobileMenu={false}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.iconBtn} onPress={() => goBack('/')}>
          <Ionicons name="chevron-back" size={22} color={Colors.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1}>{t('likers.title')}</Text>
        <View style={styles.iconBtn} />
      </View>

      <View style={styles.body}>
        {!!postId && (
          <LikersList
            postId={postId}
            onSelect={(user) => router.push(profilePath(user.username) as any)}
            fill
          />
        )}
      </View>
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
  body: { flex: 1, paddingHorizontal: 12, paddingTop: 12 },
});
