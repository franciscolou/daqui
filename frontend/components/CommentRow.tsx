import { ReactNode } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Image, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Palette } from '../constants/Colors';
import { COMMENT_REPLIES_EXPAND_MS, MAX_COMMENT_INDENT_DEPTH } from '../constants/config';
import { useTheme, useThemedStyles } from '../lib/theme';
import { useT } from '../lib/i18n';
import { profilePath } from '../lib/routes';
import HoverTime from './HoverTime';
import MentionText from './MentionText';
import ResidentBadge from './ResidentBadge';
import { LikeHeart } from './LikeHeart';
import { Collapsible } from './SmoothPresence';

// O que a linha precisa de um comentário — cobre o `Comment` de post e o
// `AdComment` de anúncio (mesma UI nas duas telas).
export interface CommentRowData {
  author: { name: string; username: string; avatar: string } | null;
  authorIsResident?: boolean;
  createdAt: string;
  content: string;
  imageUrl?: string;
  liked: boolean;
  likesCount: number;
  repliesCount: number;
}

/**
 * Um comentário da thread (post ou anúncio): avatar, nome, texto/foto, ações
 * (curtir, responder + `extraActions`) e o botão de ver respostas. As
 * respostas (`replies`, já renderizadas por quem usa — recursivo) abrem
 * crescendo dentro da caixa da thread, em vez de surgirem de uma vez.
 */
export default function CommentRow({
  comment,
  depth,
  expanded,
  loadingReplies,
  replies,
  onToggleReplies,
  onLike,
  onReply,
  onMenu,
  onViewImage,
  extraActions,
}: {
  comment: CommentRowData;
  depth: number;
  expanded: boolean;
  loadingReplies: boolean;
  replies: ReactNode[];
  onToggleReplies: () => void;
  onLike: () => void;
  onReply: () => void;
  // Sem `onMenu`, o "..." não aparece.
  onMenu?: () => void;
  onViewImage: (url: string) => void;
  extraActions?: ReactNode;
}) {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const indent = Math.min(depth, MAX_COMMENT_INDENT_DEPTH) * 22;
  const author = comment.author;
  const openAuthor = () => author && router.push(profilePath(author.username) as any);

  return (
    <View style={[styles.subtree, depth === 0 && styles.thread]}>
      {expanded && replies.length > 0 && (
        <View style={[styles.threadLine, { left: 32 + indent }]} />
      )}
      <View style={[styles.comment, { paddingLeft: 16 + indent }]}>
        <TouchableOpacity style={styles.avatarBtn} onPress={openAuthor}>
          {author ? (
            <Image source={{ uri: author.avatar }} style={styles.avatar} />
          ) : (
            <View style={[styles.avatar, styles.avatarFallback]} />
          )}
        </TouchableOpacity>
        <View style={styles.main}>
          <View style={styles.bubble}>
            <View style={styles.head}>
              <TouchableOpacity onPress={openAuthor} activeOpacity={0.7} focusable={false}>
                <Text style={styles.author} numberOfLines={1}>{author?.name ?? t('postDetail.unknownAuthor')}</Text>
              </TouchableOpacity>
              {!!author?.username && (
                <Text style={styles.username} numberOfLines={1}>@{author.username}</Text>
              )}
              {comment.authorIsResident && <ResidentBadge />}
              <HoverTime iso={comment.createdAt} style={styles.time} />
              {onMenu && (
                <TouchableOpacity
                  style={styles.menuBtn}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  onPress={onMenu}
                >
                  <Ionicons name="ellipsis-horizontal" size={15} color={Colors.textTertiary} />
                </TouchableOpacity>
              )}
            </View>
            {!!comment.content && <MentionText style={styles.text}>{comment.content}</MentionText>}
            {!!comment.imageUrl && (
              <TouchableOpacity
                onPress={() => onViewImage(comment.imageUrl!)}
                activeOpacity={0.9}
                style={styles.imageWrap}
              >
                <Image source={{ uri: comment.imageUrl }} style={styles.image} resizeMode="cover" />
              </TouchableOpacity>
            )}
          </View>
          {/* Ações do comentário — como num post: curtir, responder (+ extras) */}
          <View style={styles.actions}>
            <TouchableOpacity
              style={styles.action}
              onPress={onLike}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            >
              <LikeHeart liked={comment.liked} size={15} />
              {comment.likesCount > 0 && (
                <Text style={[styles.actionText, comment.liked && { color: Colors.error }]}>
                  {comment.likesCount}
                </Text>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.action}
              onPress={onReply}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            >
              <Ionicons name="chatbubble-outline" size={14} color={Colors.textTertiary} />
              <Text style={styles.actionText}>{t('postDetail.reply')}</Text>
            </TouchableOpacity>
            {extraActions}
          </View>
          {/* Respostas colapsadas: só carregam do backend ao clicar */}
          {comment.repliesCount > 0 && (
            <TouchableOpacity
              style={styles.repliesToggle}
              onPress={onToggleReplies}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            >
              {loadingReplies ? (
                <ActivityIndicator size="small" color={Colors.primary} />
              ) : (
                <>
                  <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={14} color={Colors.primary} />
                  <Text style={styles.repliesToggleText}>
                    {expanded
                      ? t('postDetail.hideReplies')
                      : t('postDetail.viewReplies', { count: comment.repliesCount })}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          )}
        </View>
      </View>
      <Collapsible open={expanded && replies.length > 0} duration={COMMENT_REPLIES_EXPAND_MS}>
        {replies}
      </Collapsible>
    </View>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  subtree: { position: 'relative' },
  thread: {
    backgroundColor: Colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
  },
  comment: {
    flexDirection: 'row',
    gap: 10,
    paddingRight: 16,
    paddingVertical: 12,
    position: 'relative',
  },
  // Linha vertical à esquerda das respostas, reforçando a hierarquia da thread.
  threadLine: {
    position: 'absolute',
    top: 46,
    bottom: 18,
    width: 2,
    backgroundColor: Colors.border,
    borderRadius: 1,
  },
  // borderRadius aqui (não só na Image filha) é o que evita o hover vazar
  // quadrado por fora do avatar redondo — mesma lógica do `action`.
  // alignSelf: sem isso o TouchableOpacity esticava pra altura inteira da
  // linha (alignItems padrão da row é "stretch"), então o círculo virava uma
  // cápsula alta (34 de largura por ~100+ de altura) em vez de um círculo.
  avatarBtn: { borderRadius: 17, alignSelf: 'flex-start' },
  avatar: { width: 34, height: 34, borderRadius: 17 },
  avatarFallback: { backgroundColor: Colors.borderLight },
  main: { flex: 1, minWidth: 0 },
  bubble: { paddingTop: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 },
  author: { fontSize: 13, fontWeight: '700', color: Colors.text, flexShrink: 1 },
  username: { fontSize: 12, color: Colors.textTertiary, fontWeight: '500', flexShrink: 1 },
  time: { fontSize: 11, color: Colors.textTertiary },
  text: { fontSize: 14, color: Colors.textSecondary, lineHeight: 19 },
  imageWrap: { marginTop: 8, alignSelf: 'flex-start' },
  image: { width: 160, height: 160, borderRadius: 12, backgroundColor: Colors.border },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: -8,
    paddingTop: 6,
  },
  // Empurra os "..." para o fim do espaço horizontal do comentário.
  menuBtn: { marginLeft: 'auto', padding: 6, borderRadius: 14 },
  // borderRadius aqui (não só num filho) é o que dá o hover redondo — ver
  // nota em lib/globalStyles.web.ts sobre `div[tabindex="0"]::after`.
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 14,
  },
  actionText: { fontSize: 12, color: Colors.textTertiary, fontWeight: '600' },
  repliesToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    paddingVertical: 6,
    paddingLeft: 4,
    minHeight: 26,
  },
  repliesToggleText: { fontSize: 12, color: Colors.primary, fontWeight: '700' },
});
