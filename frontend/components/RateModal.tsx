import { View, Text, StyleSheet, TouchableOpacity, Modal, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useEffect } from 'react';
import { Palette } from '../constants/Colors';
import { useTheme, useThemedStyles } from '../lib/theme';
import { useRateForm } from '../lib/useRateForm';
import RateForm from './RateForm';
import { useT } from '../lib/i18n';
import { GlassBackdrop, glassSurface } from '../lib/glass';
import { ModalGlassScope } from '../lib/rootBlurTarget';

/** Só usado no desktop — no mobile, "Avaliar o Daqui" abre uma tela cheia (ver app/rate/index.tsx). */
export default function RateModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const form = useRateForm();
  const { load } = form;

  useEffect(() => {
    if (visible) load();
  }, [visible, load]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <ModalGlassScope>
      <Pressable style={styles.overlay} onPress={onClose} tabIndex={-1}>
        <Pressable style={[styles.card, glassSurface(Colors, 20)]} onPress={() => {}} tabIndex={-1}>
          {/* Formulário: o card não reage ao mouse (sem reflexo/gel a cada clique). */}
          <GlassBackdrop radius={20} interactive={false} />
          <View style={styles.header}>
            <Text style={styles.headerTitle}>{t('nav.rateApp')}</Text>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose} hitSlop={8}>
              <Ionicons name="close" size={22} color={Colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <RateForm form={form} compact />
        </Pressable>
      </Pressable>
      </ModalGlassScope>
      </Modal>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  overlay: {
    flex: 1,
    // Fundo bem escuro (+ blur na web) pra o card se destacar do conteúdo
    // atrás — com 45% ele se misturava com a página, sobretudo no tema escuro.
    backgroundColor: Colors.scrim,
    backdropFilter: 'blur(3px)',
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
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  headerTitle: { fontSize: 18, fontWeight: '800', color: Colors.text },
  closeBtn: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
});
