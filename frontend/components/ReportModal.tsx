import { useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  Pressable,
  useWindowDimensions,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Palette } from '../constants/Colors';
import { DESKTOP_BREAKPOINT } from '../constants/config';
import { useTheme, useThemedStyles } from '../lib/theme';
import { ReportTargetType } from '../lib/api';
import ReportForm from './ReportForm';
import { useT } from '../lib/i18n';
import { GlassBackdrop, glassSurface } from '../lib/glass';
import { ModalGlassScope } from '../lib/rootBlurTarget';
import { ROUND_ICON_HIT } from '../lib/iconHit';

interface ReportModalProps {
  visible: boolean;
  onClose: () => void;
  targetType: ReportTargetType;
  targetId: string;
}

/**
 * Denúncia: modal no desktop; no mobile, abrir vira navegar pra tela cheia
 * (app/report/index.tsx) — no celular o modal tomava quase a tela toda e
 * sobrava pouco fundo, sem razão pra ser modal. Quem usa não muda nada: segue
 * controlando `visible`, e no mobile o `onClose` é chamado logo ao navegar.
 */
export default function ReportModal({ visible, onClose, targetType, targetId }: ReportModalProps) {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { width } = useWindowDimensions();
  const isWide = width >= DESKTOP_BREAKPOINT;

  useEffect(() => {
    if (!visible || isWide) return;
    router.push({ pathname: '/report', params: { type: targetType, id: targetId } });
    onClose();
  }, [visible, isWide, targetType, targetId, onClose]);

  return (
    <Modal visible={visible && isWide} transparent animationType="fade" onRequestClose={onClose}>
      <ModalGlassScope>
      <Pressable style={styles.overlay} onPress={onClose} tabIndex={-1}>
        <Pressable style={[styles.card, glassSurface(Colors, 20)]} onPress={() => {}} tabIndex={-1}>
          <GlassBackdrop radius={20} interactive={false} />
          <View style={styles.header}>
            <Text style={styles.headerTitle}>{t(`report.titles.${targetType}`)}</Text>
            <TouchableOpacity style={ROUND_ICON_HIT} onPress={onClose} hitSlop={8}>
              <Ionicons name="close" size={22} color={Colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ReportForm targetType={targetType} targetId={targetId} onDone={onClose} />
        </Pressable>
      </Pressable>
      </ModalGlassScope>
      </Modal>
  );
}

const makeStyles = (Colors: Palette) =>
  StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: Colors.scrim,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 24,
    },
    card: {
      width: '100%',
      maxWidth: 440,
      maxHeight: '85%',
      borderRadius: 20,
      padding: 18,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 4,
    },
    headerTitle: { fontSize: 18, fontWeight: '800', color: Colors.text },
  });
