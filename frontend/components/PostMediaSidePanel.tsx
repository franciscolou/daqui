import { useEffect, useRef, useState, type ReactElement } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Image, ScrollView, TextInput } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Palette } from '../constants/Colors';
import { Post } from '../data/mock';
import { api, Comment } from '../lib/api';
import { trackClick } from '../lib/analytics';
import { useAuth } from '../lib/auth';
import { useRateLimitCooldown } from '../lib/rateLimit';
import { useTheme, useThemedStyles } from '../lib/theme';
import { useT } from '../lib/i18n';
import { formatExactDateTime } from '../lib/time';
import { postPath, profilePath } from '../lib/routes';
import { usePostCommentThread } from '../lib/usePostCommentThread';
import CommentComposer from './CommentComposer';
import CommentRow from './CommentRow';
import ImageViewerModal from './ImageViewerModal';
import MentionText from './MentionText';
import ResidentBadge from './ResidentBadge';
import { LikeHeart } from './LikeHeart';
import { ListRowSkeleton } from './Skeleton';

/**
 * Painel à direita da foto em tela cheia no desktop (estilo Twitter): autor,
 * texto, data, curtir e a thread de comentários — rolável, com o campo de
 * comentar no rodapé. Busca o post de novo ao abrir (curtidas/contagens
 * frescas); `onLikeChange` devolve a curtida pro card de onde a foto abriu.
 */
export default function PostMediaSidePanel({
  post: initialPost,
  onLikeChange,
}: {
  post: Post;
  onLikeChange?: (liked: boolean, likesCount: number) => void;
}) {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { user } = useAuth();
  const [post, setPost] = useState(initialPost);
  const [commentCount, setCommentCount] = useState(initialPost.commentsCount);
  const [loadingComments, setLoadingComments] = useState(true);
  const commentCooldown = useRateLimitCooldown('comments.create');
  const inputRef = useRef<TextInput>(null);
  // Foto de um comentário: abre num visualizador por cima deste.
  const [viewerImage, setViewerImage] = useState<string | null>(null);
  const thread = usePostCommentThread(post.id);
  const { reset } = thread;

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api.getPost(initialPost.id).catch(() => null),
      api.listComments(initialPost.id).catch(() => [] as Comment[]),
    ]).then(([fresh, comments]) => {
      if (cancelled) return;
      if (fresh) {
        setPost(fresh);
        setCommentCount(fresh.commentsCount);
      }
      reset(comments);
      setLoadingComments(false);
    });
    return () => {
      cancelled = true;
    };
  }, [initialPost.id, reset]);

  const toggleLike = async () => {
    const prev = post;
    trackClick(prev.liked ? 'unlike_post' : 'like_post');
    const optimistic = { ...prev, liked: !prev.liked, likesCount: prev.likesCount + (prev.liked ? -1 : 1) };
    setPost(optimistic);
    onLikeChange?.(optimistic.liked, optimistic.likesCount);
    try {
      const updated = await api.toggleLike(prev.id);
      setPost((p) => ({ ...p, liked: updated.liked, likesCount: updated.likesCount }));
      onLikeChange?.(updated.liked, updated.likesCount);
    } catch {
      setPost(prev);
      onLikeChange?.(prev.liked, prev.likesCount);
    }
  };

  const submit = async (content: string, imageUrl?: string) => {
    const created = await thread.submit(content, imageUrl);
    if (created) setCommentCount((n) => n + 1);
    return !!created;
  };

  const startReply = (comment: Comment) => {
    thread.setReplyingTo(comment);
    inputRef.current?.focus();
  };

  const renderComment = (comment: Comment, depth: number): ReactElement => (
    <CommentRow
      key={comment.id}
      comment={comment}
      depth={depth}
      expanded={thread.expanded.has(comment.id)}
      loadingReplies={thread.loadingReplies.has(comment.id)}
      replies={(thread.repliesByParent[comment.id] ?? []).map((r) => renderComment(r, depth + 1))}
      onToggleReplies={() => thread.expandReplies(comment)}
      onLike={() => thread.toggleCommentLike(comment)}
      onReply={() => startReply(comment)}
      onViewImage={setViewerImage}
    />
  );

  return (
    <View style={styles.panel}>
      <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.post}>
          <TouchableOpacity
            style={styles.authorRow}
            onPress={() => router.push(profilePath(post.author.username) as any)}
            activeOpacity={0.8}
          >
            <Image source={{ uri: post.author.avatar }} style={styles.avatar} />
            <View style={styles.authorMeta}>
              <View style={styles.authorNameRow}>
                <Text style={styles.authorName} numberOfLines={1}>{post.author.name}</Text>
                {post.authorIsResident && <ResidentBadge neighborhood={post.neighborhood} />}
              </View>
              {!!post.author.username && (
                <Text style={styles.authorUsername} numberOfLines={1}>@{post.author.username}</Text>
              )}
            </View>
          </TouchableOpacity>

          {!!post.title && <MentionText style={styles.title}>{post.title}</MentionText>}
          {!!post.content && <MentionText style={styles.body}>{post.content}</MentionText>}

          <Text style={styles.date}>
            {formatExactDateTime(post.createdAt)} · {t('post.impressions', { count: post.impressionsCount ?? 0 })}
          </Text>

          <View style={styles.actionsDivider} />
          <View style={styles.actions}>
            <TouchableOpacity style={styles.actionBtn} onPress={toggleLike}>
              <LikeHeart liked={post.liked} size={18} />
              <Text style={[styles.actionCount, post.liked && { color: Colors.error }]}>{post.likesCount}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.actionBtn} onPress={() => inputRef.current?.focus()}>
              <Ionicons name="chatbubble-outline" size={17} color={Colors.textTertiary} />
              <Text style={styles.actionCount}>{commentCount}</Text>
            </TouchableOpacity>
            <View style={styles.actionBtn}>
              <Ionicons name="repeat-outline" size={19} color={post.reposted ? Colors.primary : Colors.textTertiary} />
              <Text style={[styles.actionCount, post.reposted && { color: Colors.primary }]}>{post.sharesCount}</Text>
            </View>
            <TouchableOpacity
              style={[styles.actionBtn, styles.openPost]}
              onPress={() => router.push(postPath(post.author.username, post.publicId) as any)}
              accessibilityLabel={t('notifications.openPost')}
            >
              <Ionicons name="open-outline" size={17} color={Colors.textTertiary} />
            </TouchableOpacity>
          </View>
        </View>

        <Text style={styles.commentsTitle}>{t('postDetail.commentCount', { count: commentCount })}</Text>
        {loadingComments ? (
          <ListRowSkeleton count={4} />
        ) : thread.comments.length === 0 ? (
          <Text style={styles.noComments}>{t('postDetail.noComments')}</Text>
        ) : (
          thread.comments.map((c) => renderComment(c, 0))
        )}
      </ScrollView>

      <CommentComposer
        avatar={user?.avatar}
        inputRef={inputRef}
        replyingToName={thread.replyingTo?.author.name}
        onCancelReply={() => thread.setReplyingTo(null)}
        onSubmit={submit}
        cooldown={commentCooldown}
        cooldownLabel={t('rateLimit.cooldownButton')}
      />
      <ImageViewerModal
        visible={!!viewerImage}
        media={viewerImage ? [{ url: viewerImage, type: 'image' }] : []}
        onClose={() => setViewerImage(null)}
      />
    </View>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  panel: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: Colors.border,
  },
  scroll: { flex: 1 },
  post: { paddingHorizontal: 16, paddingTop: 16 },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12, alignSelf: 'flex-start', borderRadius: 12 },
  avatar: { width: 40, height: 40, borderRadius: 20 },
  authorMeta: { flexShrink: 1, minWidth: 0 },
  authorNameRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  authorName: { fontSize: 15, fontWeight: '700', color: Colors.text, flexShrink: 1 },
  authorUsername: { fontSize: 13, color: Colors.textTertiary, fontWeight: '500' },
  title: { fontSize: 16, fontWeight: '700', color: Colors.text, marginBottom: 4, letterSpacing: -0.2, lineHeight: 21 },
  body: { fontSize: 15, color: Colors.text, lineHeight: 21, marginBottom: 10 },
  date: { fontSize: 13, color: Colors.textTertiary, marginBottom: 6 },
  actionsDivider: { height: StyleSheet.hairlineWidth, backgroundColor: Colors.border },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: -8,
    paddingVertical: 4,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 20,
    marginRight: 4,
  },
  openPost: { marginLeft: 'auto', marginRight: 0 },
  actionCount: { fontSize: 13, color: Colors.textTertiary, fontWeight: '500' },
  commentsTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textSecondary,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.border,
  },
  noComments: {
    fontSize: 14,
    color: Colors.textTertiary,
    textAlign: 'center',
    paddingVertical: 32,
  },
});
