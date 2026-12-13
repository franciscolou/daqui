import { useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Pressable,
  TouchableOpacity,
  useWindowDimensions,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Palette } from '../constants/Colors';
import { DESKTOP_BREAKPOINT } from '../constants/config';
import { User } from '../data/mock';
import { useTheme, useThemedStyles } from '../lib/theme';
import { useT } from '../lib/i18n';
import { GlassBackdrop, glassSurface } from '../lib/glass';
import { profilePath } from '../lib/routes';
import LikersList from './LikersList';
import { ModalGlassScope } from '../lib/rootBlurTarget';

/**
 * "Curtidas": lista quem curtiu um post, com busca por nome/@username. Modal
 * no desktop; no mobile, abrir vira navegar pra tela cheia (app/likers/[postId].tsx),
 * mesmo esquema do ReportModal. Tocar num curtidor vai pro perfil dele.
 */
export default function LikersModal({
  visible,
  postId,
  onClose,
}: {
  visible: boolean;
  postId: string;
  onClose: () => void;
}) {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { width } = useWindowDimensions();
  const isWide = width >= DESKTOP_BREAKPOINT;

  useEffect(() => {
    if (!visible || isWide) return;
    router.push(`/likers/${postId}` as any);
    onClose();
  }, [visible, isWide, postId, onClose]);

  const goToProfile = (user: User) => {
    onClose();
    router.push(profilePath(user.username) as any);
  };

  return (
    <Modal visible={visible && isWide} transparent animationType="fade" onRequestClose={onClose}>
      <ModalGlassScope>
      <Pressable style={styles.overlay} onPress={onClose} tabIndex={-1}>
        <Pressable style={[styles.card, glassSurface(Colors, 20)]} onPress={() => {}} tabIndex={-1}>
          <GlassBackdrop radius={20} interactive={false} />
          <View style={styles.header}>
            <Text style={styles.headerTitle}>{t('likers.title')}</Text>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose} hitSlop={8}>
              <Ionicons name="close" size={22} color={Colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {visible && isWide && <LikersList postId={postId} onSelect={goToProfile} />}
        </Pressable>
      </Pressable>
      </ModalGlassScope>
      </Modal>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: Colors.scrim,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    maxHeight: '70%',
    borderRadius: 20,
    padding: 18,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  headerTitle: { fontSize: 18, fontWeight: '800', color: Colors.text },
  closeBtn: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
});
