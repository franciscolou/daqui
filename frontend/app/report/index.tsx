import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import { Palette } from '../../constants/Colors';
import { goBack } from '../../lib/navigation';
import { useTheme, useThemedStyles } from '../../lib/theme';
import { ReportTargetType } from '../../lib/api';
import FeedLayout from '../../components/FeedLayout';
import ReportForm from '../../components/ReportForm';
import { useT } from '../../lib/i18n';

const TARGET_TYPES: ReportTargetType[] = ['post', 'comment', 'user', 'ad'];

/** Tela cheia só usada no mobile — no desktop, a denúncia abre como modal (ver ReportModal). */
export default function ReportScreen() {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const params = useLocalSearchParams<{ type?: string; id?: string }>();
  const targetType = TARGET_TYPES.find((type) => type === params.type);
  const targetId = params.id;
  const close = () => goBack('/');

  return (
    <FeedLayout showMobileMenu={false}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.iconBtn} onPress={close}>
          <Ionicons name="chevron-back" size={22} color={Colors.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {t(`report.titles.${targetType ?? 'post'}`)}
        </Text>
        <View style={styles.iconBtn} />
      </View>

      {targetType && targetId ? (
        <View style={styles.body}>
          <ReportForm targetType={targetType} targetId={targetId} onDone={close} />
        </View>
      ) : (
        <Text style={styles.invalid}>{t('report.error')}</Text>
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
  body: { flex: 1, paddingHorizontal: 18, paddingBottom: 18 },
  invalid: { padding: 24, fontSize: 14, color: Colors.textSecondary, textAlign: 'center' },
});
