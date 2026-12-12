import { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Palette } from '../constants/Colors';
import { api } from '../lib/api';
import { LegalBlock, LegalDoc, ParsedLegal, parseLegal } from '../lib/legal';
import { goBack } from '../lib/navigation';
import { useTheme, useThemedStyles } from '../lib/theme';
import { useLanguage, useT } from '../lib/i18n';
import { formatDate } from '../lib/time';
import { Skeleton, SkeletonGroup } from './Skeleton';

export type { LegalDoc };

const DOCS: LegalDoc[] = ['terms', 'privacy'];

interface Loaded {
  key: string;
  doc: ParsedLegal;
  updatedAt: string;
}

export default function LegalPage({ doc }: { doc: LegalDoc }) {
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { t } = useT();
  const { language } = useLanguage();
  const { width } = useWindowDimensions();
  const isWide = width >= 700;

  // O texto vem do servidor (editável pelo Owner no painel de moderação).
  // `key` amarra a resposta ao documento/idioma pedido, pra uma troca rápida
  // não mostrar o texto anterior.
  const key = `${doc}:${language}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);

  const load = useCallback(() => {
    setFailedKey(null);
    api.getLegalDocument(doc, language).then(
      (r) => setLoaded({ key, doc: parseLegal(r.content), updatedAt: r.updatedAt }),
      () => setFailedKey(key),
    );
  }, [doc, language, key]);

  useEffect(load, [load]);

  const current = loaded?.key === key ? loaded : null;
  const title = t(`legal.docs.${doc}`);

  const renderBlock = (block: LegalBlock, i: number, introStyle = false) =>
    block.type === 'p' ? (
      <Text key={i} style={introStyle ? styles.intro : styles.paragraph}>{block.text}</Text>
    ) : block.type === 'table' ? (
      <View key={i} style={styles.table}>
        {[block.header, ...block.rows].map((cells, r) => (
          <View key={r} style={[styles.tableRow, r === 0 && styles.tableHeadRow]}>
            {cells.map((cell, c) => (
              <Text
                key={c}
                style={[
                  styles.tableCell,
                  c === 0 ? styles.tableFirstCell : styles.tableNumCell,
                  r === 0 && styles.tableHeadCell,
                ]}
              >
                {cell}
              </Text>
            ))}
          </View>
        ))}
      </View>
    ) : (
      <View key={i} style={styles.bulletList}>
        {block.items.map((item, j) => (
          <View key={j} style={styles.bulletRow}>
            <Text style={styles.bulletDash}>–</Text>
            <Text style={styles.bulletText}>{item}</Text>
          </View>
        ))}
      </View>
    );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.iconBtn} onPress={() => goBack('/')}>
          <Ionicons name="chevron-back" size={20} color={Colors.textSecondary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t('legal.title')}</Text>
        <View style={styles.iconBtn} />
      </View>

      <View style={styles.switcher}>
        {DOCS.map((d, i) => {
          const active = d === doc;
          return (
            <View key={d} style={styles.switcherItemRow}>
              <TouchableOpacity focusable={false} onPress={() => !active && router.replace(`/legal/${d}` as any)}>
                <Text style={[styles.switcherText, active && styles.switcherTextActive]}>
                  {t(`legal.docs.${d}`)}
                </Text>
              </TouchableOpacity>
              {i < DOCS.length - 1 && <Text style={styles.switcherSep}>·</Text>}
            </View>
          );
        })}
      </View>

      <ScrollView contentContainerStyle={styles.scrollBody} showsVerticalScrollIndicator={false}>
        <View style={[styles.page, isWide && styles.pageWide]}>
          <Text style={styles.kicker}>{t('legal.kicker')}</Text>
          <Text style={styles.docTitle}>{title}</Text>
          {current ? (
            <Text style={styles.updatedAt}>{t('legal.updatedAt', { date: formatDate(current.updatedAt) })}</Text>
          ) : (
            <Skeleton width={180} height={13} />
          )}

          <View style={styles.hr} />

          {current ? (
            <>
              {current.doc.intro.map((block, i) => renderBlock(block, i, true))}
              {current.doc.sections.map((section, sectionIndex) => (
                <View key={sectionIndex} style={styles.section}>
                  <Text style={styles.sectionTitle}>{section.title}</Text>
                  {section.blocks.map((block, i) => renderBlock(block, i))}
                </View>
              ))}
            </>
          ) : failedKey === key ? (
            <View style={styles.errorBox}>
              <Text style={styles.paragraph}>{t('legal.loadError')}</Text>
              <TouchableOpacity style={styles.retryBtn} onPress={load}>
                <Text style={styles.retryText}>{t('common.retry')}</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <SkeletonGroup style={styles.skeleton}>
              <Skeleton height={14} />
              <Skeleton height={14} width="85%" />
              <Skeleton height={17} width="45%" style={styles.skeletonTitle} />
              <Skeleton height={14} />
              <Skeleton height={14} />
              <Skeleton height={14} width="70%" />
              <Skeleton height={17} width="50%" style={styles.skeletonTitle} />
              <Skeleton height={14} />
              <Skeleton height={14} width="80%" />
            </SkeletonGroup>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.borderLight },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  iconBtn: { width: 36, height: 36, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  headerTitle: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textTertiary,
    textAlign: 'center',
    textTransform: 'uppercase',
    letterSpacing: 1,
  },

  switcher: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 12,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  switcherItemRow: { flexDirection: 'row', alignItems: 'center' },
  switcherText: { fontSize: 13, fontWeight: '600', color: Colors.textTertiary, paddingHorizontal: 10 },
  switcherTextActive: { color: Colors.text, textDecorationLine: 'underline' },
  switcherSep: { fontSize: 13, color: Colors.textTertiary },

  scrollBody: { paddingVertical: 28, paddingHorizontal: 16, alignItems: 'center' },

  page: {
    width: '100%',
    maxWidth: 720,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 3,
    paddingVertical: 32,
    paddingHorizontal: 24,
  },
  pageWide: { paddingVertical: 56, paddingHorizontal: 64 },

  kicker: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.textTertiary,
    letterSpacing: 1.5,
    marginBottom: 14,
  },
  docTitle: {
    fontSize: 30,
    fontWeight: '700',
    color: Colors.text,
    marginBottom: 8,
    letterSpacing: 0.2,
  },
  updatedAt: {
    fontSize: 13,
    fontStyle: 'italic',
    color: Colors.textTertiary,
  },
  hr: { height: 1, backgroundColor: Colors.border, marginTop: 24, marginBottom: 24 },

  intro: {
    fontSize: 15,
    color: Colors.text,
    lineHeight: 24,
    marginBottom: 8,
  },

  section: { marginTop: 28 },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: Colors.text,
    marginBottom: 10,
  },
  paragraph: {
    fontSize: 14.5,
    color: Colors.textSecondary,
    lineHeight: 23,
    marginBottom: 10,
  },

  table: {
    marginTop: 2,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    borderRadius: 10,
    overflow: 'hidden',
  },
  tableRow: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: Colors.borderLight },
  tableHeadRow: { borderTopWidth: 0, backgroundColor: Colors.surface },
  tableCell: { fontSize: 13.5, color: Colors.textSecondary, lineHeight: 20, paddingVertical: 8, paddingHorizontal: 10 },
  tableFirstCell: { flex: 1 },
  tableNumCell: { width: 96, textAlign: 'right', fontVariant: ['tabular-nums'] },
  tableHeadCell: { fontWeight: '700', color: Colors.text },

  bulletList: { marginBottom: 10, marginTop: 2 },
  bulletRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginBottom: 6 },
  bulletDash: { fontSize: 14.5, color: Colors.textTertiary, lineHeight: 23 },
  bulletText: { flex: 1, fontSize: 14.5, color: Colors.textSecondary, lineHeight: 23 },

  skeleton: { gap: 10 },
  skeletonTitle: { marginTop: 18 },
  errorBox: { alignItems: 'flex-start', gap: 6 },
  retryBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  retryText: { fontSize: 13.5, fontWeight: '600', color: Colors.text },
});
