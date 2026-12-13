import { useState } from 'react';
import { View, Text, StyleSheet, Modal, Pressable, TouchableOpacity, useWindowDimensions } from 'react-native';
import { DESKTOP_BREAKPOINT } from '../constants/config';
import { Ionicons } from '@expo/vector-icons';
import { Palette } from '../constants/Colors';
import { useTheme, useThemedStyles } from '../lib/theme';
import { useT } from '../lib/i18n';
import { GlassBackdrop, glassSurface } from '../lib/glass';
import { ModalGlassScope } from '../lib/rootBlurTarget';

// Selo exibido junto ao nome do autor em posts/comentários quando ele mora no
// bairro daquela publicação (bairro atual == bairro do post/comentário).
//
// `compact`: só a casinha, pra linha de nome/@ truncar menos — tocar nela
// abre um aviso pequeno dizendo de qual bairro ele é. Sem a prop, decide pela
// largura: compacto abaixo de DESKTOP_BREAKPOINT (post, comentários, feed).
export default function ResidentBadge({
  compact,
  neighborhood,
}: {
  compact?: boolean;
  neighborhood?: string;
}) {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [infoVisible, setInfoVisible] = useState(false);
  const { width } = useWindowDimensions();

  if (!(compact ?? width < DESKTOP_BREAKPOINT)) {
    return (
      <View style={styles.badge}>
        <Ionicons name="home" size={10} color={Colors.success} />
        <Text style={styles.badgeText}>{t('common.resident')}</Text>
      </View>
    );
  }

  return (
    <>
      <TouchableOpacity
        style={styles.iconBadge}
        onPress={() => setInfoVisible(true)}
        hitSlop={8}
        activeOpacity={0.7}
        accessibilityLabel={t('common.resident')}
      >
        <Ionicons name="home" size={11} color={Colors.success} />
      </TouchableOpacity>
      <Modal visible={infoVisible} transparent animationType="fade" onRequestClose={() => setInfoVisible(false)}>
      <ModalGlassScope>
        <Pressable style={styles.overlay} onPress={() => setInfoVisible(false)} tabIndex={-1}>
          <View style={[styles.infoCard, glassSurface(Colors, 16)]}>
            <GlassBackdrop radius={16} interactive={false} />
            <View style={styles.infoIcon}>
              <Ionicons name="home" size={16} color={Colors.success} />
            </View>
            <Text style={styles.infoText}>
              {neighborhood
                ? t('common.residentOf', { neighborhood })
                : t('common.residentHere')}
            </Text>
          </View>
        </Pressable>
        </ModalGlassScope>
      </Modal>
    </>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: Colors.success + '1A',
  },
  badgeText: { fontSize: 10, fontWeight: '700', color: Colors.success },
  iconBadge: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.success + '1A',
  },
  overlay: {
    flex: 1,
    backgroundColor: Colors.scrim,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  infoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    maxWidth: 340,
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  infoIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.success + '1A',
  },
  infoText: { flexShrink: 1, fontSize: 14, fontWeight: '600', color: Colors.text, lineHeight: 19 },
});
