import { useState } from 'react';
import { Linking, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Palette } from '../constants/Colors';
import { ExportFormat } from '../lib/adsApi';
import { useT } from '../lib/i18n';
import { useTheme, useThemedStyles } from '../lib/theme';
import ActionMenu from './ActionMenu';

/**
 * Pílula "Exportar" dos painéis do anunciante: escolhe CSV ou PDF e abre o
 * endpoint de exportação do backend (o arquivo vem com Content-Disposition de
 * download, então no navegador baixa direto e no celular abre no visualizador
 * do sistema — sem depender de libs de arquivo/compartilhamento no app).
 */
export default function AdExportButton({ urlFor }: { urlFor: (format: ExportFormat) => string }) {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [open, setOpen] = useState(false);

  const download = (format: ExportFormat) => {
    setOpen(false);
    Linking.openURL(urlFor(format)).catch(() => {});
  };

  return (
    <>
      <TouchableOpacity style={styles.pill} onPress={() => setOpen(true)} accessibilityRole="button">
        <Ionicons name="download-outline" size={14} color={Colors.primary} />
        <Text style={styles.pillText}>{t('ads.export.action')}</Text>
      </TouchableOpacity>
      <ActionMenu
        visible={open}
        onClose={() => setOpen(false)}
        options={[
          { key: 'csv', label: t('ads.export.csv'), icon: 'grid-outline', onPress: () => download('csv') },
          { key: 'pdf', label: t('ads.export.pdf'), icon: 'document-text-outline', onPress: () => download('pdf') },
        ]}
      />
    </>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: Colors.primaryFaint,
  },
  pillText: { fontSize: 12, fontWeight: '700', color: Colors.primary },
});
