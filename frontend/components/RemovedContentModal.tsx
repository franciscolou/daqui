import { useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Pressable,
  TouchableOpacity,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Palette } from '../constants/Colors';
import { DESKTOP_BREAKPOINT } from '../constants/config';
import { AppNotification } from '../lib/api';
import { useTheme, useThemedStyles } from '../lib/theme';
import { useT } from '../lib/i18n';
import { GlassBackdrop, glassSurface } from '../lib/glass';
import { putRemovedContentPreview } from '../lib/removedContentPreview';
import RemovedContentView from './RemovedContentView';
import { ModalGlassScope } from '../lib/rootBlurTarget';

/**
 * Mostra o que era um post/comentário removido pela moderação (não existe mais
 * no app). Modal no desktop; no mobile, abrir vira navegar pra tela cheia
 * (app/removed/[id].tsx), mesmo esquema do ReportModal.
 */
export default function RemovedContentModal({
  notification,
  onClose,
}: {
  notification: AppNotification | null;
  onClose: () => void;
}) {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { width } = useWindowDimensions();
  const isWide = width >= DESKTOP_BREAKPOINT;
  const isPost = notification?.type === 'post_removed';

  useEffect(() => {
    if (!notification || isWide) return;
    putRemovedContentPreview(notification);
    router.push(`/removed/${notification.id}` as any);
    onClose();
  }, [notification, isWide, onClose]);

  return (
    <Modal visible={!!notification && isWide} transparent animationType="fade" onRequestClose={onClose}>
      <ModalGlassScope>
      <Pressable style={styles.overlay} onPress={onClose} tabIndex={-1}>
        <Pressable style={[styles.card, glassSurface(Colors, 20)]} onPress={() => {}} tabIndex={-1}>
          <GlassBackdrop radius={20} interactive={false} />
          <View style={styles.header}>
            <Text style={styles.headerTitle}>{isPost ? t('removed.post') : t('removed.comment')}</Text>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose} hitSlop={8}>
              <Ionicons name="close" size={22} color={Colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {notification && (
            <ScrollView showsVerticalScrollIndicator={false}>
              <RemovedContentView notification={notification} onLeave={onClose} />
            </ScrollView>
          )}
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
    maxWidth: 460,
    maxHeight: '85%',
    borderRadius: 20,
    padding: 18,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  headerTitle: { fontSize: 18, fontWeight: '800', color: Colors.text },
  closeBtn: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
});
