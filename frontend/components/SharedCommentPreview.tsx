import { View, Text, StyleSheet, TouchableOpacity, Image } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Palette } from '../constants/Colors';
import { SharedComment } from '../lib/api';
import { useTheme, useThemedStyles } from '../lib/theme';
import HoverTime from './HoverTime';
import { useT } from '../lib/i18n';
import MentionText from './MentionText';
import { postPath } from '../lib/routes';

interface Props {
  comment: SharedComment;
  // Quando true, apenas exibe (sem navegar) — usado na tela de encaminhar.
  static?: boolean;
}

// Prévia de um comentário compartilhado numa conversa (leva ao post de origem).
export default function SharedCommentPreview({ comment, static: isStatic }: Props) {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  // Post pai já apagado (raro): sem `postPublicId`/`postAuthorUsername` não
  // há link válido pra montar — a prévia cai pro card estático.
  const canOpen = !!comment.postAuthorUsername && !!comment.postPublicId;

  const body = (
    <>
      <View style={styles.tagRow}>
        <Ionicons name="chatbubble-ellipses-outline" size={12} color={Colors.textTertiary} />
        <Text style={styles.tagText}>{t('shared.comment')}</Text>
      </View>
      <View style={styles.authorRow}>
        <Image source={{ uri: comment.author.avatar }} style={styles.avatar} />
        <Text style={styles.authorName} numberOfLines={1}>{comment.author.name}</Text>
        {!!comment.author.username && (
          <Text style={styles.authorUsername} numberOfLines={1}>@{comment.author.username}</Text>
        )}
        <Text style={styles.dot}>·</Text>
        <HoverTime iso={comment.createdAt} style={styles.time} />
      </View>

      {!!comment.content && <MentionText style={styles.body} numberOfLines={4}>{comment.content}</MentionText>}

      {!isStatic && canOpen && (
        <View style={styles.footer}>
          <Ionicons name="open-outline" size={12} color={Colors.textTertiary} />
          <Text style={styles.footerText}>{t('shared.viewInPost')}</Text>
        </View>
      )}
    </>
  );

  if (isStatic || !canOpen) return <View style={styles.card}>{body}</View>;

  return (
    <TouchableOpacity
      style={styles.card}
      activeOpacity={0.85}
      onPress={() => router.push(postPath(comment.postAuthorUsername!, comment.postPublicId!) as any)}
    >
      {body}
    </TouchableOpacity>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 14,
    padding: 10,
    gap: 4,
    minWidth: 220,
  },
  tagRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  tagText: {
    fontSize: 10,
    fontWeight: '800',
    color: Colors.textTertiary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  avatar: { width: 20, height: 20, borderRadius: 10, backgroundColor: Colors.border },
  authorName: { fontSize: 13, fontWeight: '700', color: Colors.text, flexShrink: 1 },
  authorUsername: { fontSize: 12, color: Colors.textTertiary, fontWeight: '500', flexShrink: 1 },
  dot: { fontSize: 12, color: Colors.textTertiary },
  time: { fontSize: 12, color: Colors.textTertiary },
  body: { fontSize: 13, color: Colors.textSecondary, lineHeight: 18 },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  footerText: { fontSize: 12, color: Colors.textTertiary, fontWeight: '600' },
});
