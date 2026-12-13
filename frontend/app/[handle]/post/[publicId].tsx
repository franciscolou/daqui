import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  TextInput,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  ViewProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentType, type ReactElement } from 'react';
import { Palette } from '../../../constants/Colors';
import { CATEGORY_ICONS, Post } from '../../../data/mock';
import { getPostStatus } from '../../../lib/postStatus';
import { trackPostImpression } from '../../../lib/postImpressions';
import { useRateLimitCooldown } from '../../../lib/rateLimit';
import { api, Comment } from '../../../lib/api';
import { Ad, adsApi } from '../../../lib/adsApi';
import { formatExactDateTime } from '../../../lib/time';
import { useAuth } from '../../../lib/auth';
import { goBack } from '../../../lib/navigation';
import { useTheme, useThemedStyles } from '../../../lib/theme';
import { useT } from '../../../lib/i18n';

import WideLayout from '../../../components/WideLayout';
import PollBlock from '../../../components/PollBlock';
import ActionMenu from '../../../components/ActionMenu';
import ReportModal from '../../../components/ReportModal';
import BlockUserModal from '../../../components/BlockUserModal';
import ConfirmModal from '../../../components/ConfirmModal';
import PostStatusBanner from '../../../components/PostStatusBanner';
import EventAttendance from '../../../components/EventAttendance';
import EventPlaceCard from '../../../components/EventPlaceCard';
import EventSchedule from '../../../components/EventSchedule';
import { EventTypeBurst } from '../../../components/EventTypeTags';
import PostMediaGallery from '../../../components/PostMediaGallery';
import CommentRow from '../../../components/CommentRow';
import CommentComposer from '../../../components/CommentComposer';
import { usePostCommentThread } from '../../../lib/usePostCommentThread';
import ImageViewerModal from '../../../components/ImageViewerModal';
import ResidentBadge from '../../../components/ResidentBadge';
import SharedCommentPreview from '../../../components/SharedCommentPreview';
import SharedPostPreview from '../../../components/SharedPostPreview';
import SharedAdPreview from '../../../components/SharedAdPreview';
import MentionText from '../../../components/MentionText';
import LikersModal from '../../../components/LikersModal';
import { PostDetailSkeleton } from '../../../components/Skeleton';
import { LikeHeart } from '../../../components/LikeHeart';
import NotFoundScreen from '../../+not-found';
import { parseHandle, profilePath } from '../../../lib/routes';

// react-native-web repassa onMouseEnter/onMouseLeave pro elemento, mas os
// tipos de View (focados no nativo) não os declaram (mesmo padrão de HoverTime.tsx).
type WebViewProps = ViewProps & { onMouseEnter?: () => void; onMouseLeave?: () => void };
const HoverableView = View as unknown as ComponentType<WebViewProps>;

// `/@username/post/:publicId` — sem o `@` não é URL de post (lib/routes.ts).
export default function PostRoute() {
  const { handle } = useLocalSearchParams<{ handle: string }>();
  return parseHandle(handle) ? <PostDetailScreen /> : <NotFoundScreen />;
}

function PostDetailScreen() {
  const { t } = useT();
  // URL pública estilo Twitter: `/@{username}/post/{publicId}`. O
  // `username` é decorativo (não precisa bater com o autor real) — a busca
  // é sempre por `publicId`, o identificador opaco que não expõe a posição
  // sequencial do post (ver lib/api.ts::getPostByPublicId).
  // `comment=1`: veio do botão de comentar do card — foca o campo ao carregar.
  const { publicId, comment: focusComment } = useLocalSearchParams<{ handle: string; publicId: string; comment?: string }>();
  const { user } = useAuth();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);

  const [post, setPost] = useState<Post | null>(null);
  // Thread de comentários (topo + respostas sob demanda) — lib/usePostCommentThread.ts.
  const thread = usePostCommentThread(post?.id);
  const {
    comments,
    setComments,
    repliesByParent,
    setRepliesByParent,
    expanded,
    setExpanded,
    loadingReplies,
    replyingTo,
    setReplyingTo,
    reset: resetThread,
    updateComment,
    expandReplies,
    toggleCommentLike,
  } = thread;
  const [loading, setLoading] = useState(true);
  // Limite de comentários estourado (429): botão de enviar vira contagem.
  const commentCooldown = useRateLimitCooldown('comments.create');
  const [liked, setLiked] = useState(false);
  const [likesCount, setLikesCount] = useState(0);
  const [likesHovered, setLikesHovered] = useState(false);
  const [likersModalVisible, setLikersModalVisible] = useState(false);
  const [reposted, setReposted] = useState(false);
  const [sharesCount, setSharesCount] = useState(0);
  const [repostMenuVisible, setRepostMenuVisible] = useState(false);
  const [repostMenuComment, setRepostMenuComment] = useState<Comment | null>(null);
  const [commentMenu, setCommentMenu] = useState<Comment | null>(null);
  const [reportComment, setReportComment] = useState<Comment | null>(null);
  const [postMenuVisible, setPostMenuVisible] = useState(false);
  const [reportPostVisible, setReportPostVisible] = useState(false);
  const [blockAuthorVisible, setBlockAuthorVisible] = useState(false);
  const inputRef = useRef<TextInput>(null);
  const [viewerImage, setViewerImage] = useState<string | null>(null);
  // Confirmação de exclusão (post ou comentário) + estado de envio.
  const [confirmDeletePost, setConfirmDeletePost] = useState(false);
  const [confirmDeleteComment, setConfirmDeleteComment] = useState<Comment | null>(null);
  const [deleting, setDeleting] = useState(false);
  // Vendas "vendido" / Perdidos "encontrado" — alternativa a excluir (ver
  // ActionMenu do autor mais abaixo).
  const [confirmResolvePost, setConfirmResolvePost] = useState(false);
  const [resolving, setResolving] = useState(false);
  // Total de comentários (topo + respostas) — reflete o contador denormalizado do post.
  const [commentCount, setCommentCount] = useState(0);
  const [quotedAd, setQuotedAd] = useState<Ad | null>(null);
  // Tags do evento abertas: o cabeçalho sobe por cima do que vem abaixo.
  const [typesOpen, setTypesOpen] = useState(false);

  useEffect(() => {
    if (post?.quotedAdId == null) {
      setQuotedAd(null);
      return;
    }
    adsApi.getAdById(post.quotedAdId).then(setQuotedAd).catch(() => setQuotedAd(null));
  }, [post?.quotedAdId]);

  const load = useCallback(async () => {
    if (!publicId) return;
    try {
      // Resolve publicId → post (com id numérico interno) antes de buscar os
      // comentários, que ainda usam o id interno (ver lib/api.ts::listComments).
      const p = await api.getPostByPublicId(publicId);
      trackPostImpression(p.id);
      const c = await api.listComments(p.id);
      setPost(p);
      setLiked(p.liked);
      setLikesCount(p.likesCount);
      setReposted(!!p.reposted);
      setSharesCount(p.sharesCount);
      // Só comentários de topo; respostas vêm sob demanda. A recarga completa
      // da tela zera o estado das respostas expandidas.
      resetThread(c);
      setCommentCount(p.commentsCount);
    } catch {
      setPost(null);
    } finally {
      setLoading(false);
      // O campo só existe depois do render com o post carregado.
      if (focusComment) setTimeout(() => inputRef.current?.focus(), 80);
    }
  }, [publicId, focusComment, resetThread]);

  useEffect(() => {
    load();
  }, [load]);

  const toggleLike = async () => {
    if (!post) return;
    const prevLiked = liked;
    const prevCount = likesCount;
    setLiked(!prevLiked);
    setLikesCount(prevLiked ? prevCount - 1 : prevCount + 1);
    try {
      const updated = await api.toggleLike(post.id);
      setLiked(updated.liked);
      setLikesCount(updated.likesCount);
    } catch {
      setLiked(prevLiked);
      setLikesCount(prevCount);
    }
  };

  const toggleRepost = async () => {
    if (!post) return;
    const prevReposted = reposted;
    const prevCount = sharesCount;
    setReposted(!prevReposted);
    setSharesCount(prevReposted ? prevCount - 1 : prevCount + 1);
    try {
      const updated = await api.toggleRepost(post.id);
      setReposted(!!updated.reposted);
      setSharesCount(updated.sharesCount);
    } catch {
      setReposted(prevReposted);
      setSharesCount(prevCount);
    }
  };

  const quotePost = () => {
    if (!post) return;
    router.push(`/quote/${post.id}` as any);
  };

  const quoteComment = (comment: Comment) => {
    router.push(`/quote/${comment.postId}?commentId=${comment.id}` as any);
  };

  // Publica o comentário (ou a resposta) — chamado pelo CommentComposer, que
  // limpa o campo quando isto devolve true.
  const submit = async (content: string, imageUrl?: string): Promise<boolean> => {
    const created = await thread.submit(content, imageUrl);
    if (created) setCommentCount((n) => n + 1);
    return !!created;
  };

  const startReply = (comment: Comment) => {
    setReplyingTo(comment);
    inputRef.current?.focus();
  };

  const toggleCommentRepost = async (comment: Comment) => {
    const nextReposted = !comment.reposted;
    // Atualização otimista.
    updateComment(comment.id, (c) => ({
      ...c,
      reposted: nextReposted,
      repostsCount: c.repostsCount + (nextReposted ? 1 : -1),
    }));
    try {
      const updated = await api.toggleCommentRepost(comment.id);
      updateComment(comment.id, (c) => ({
        ...c,
        reposted: updated.reposted,
        repostsCount: updated.repostsCount,
      }));
    } catch {
      updateComment(comment.id, (c) => ({
        ...c,
        reposted: comment.reposted,
        repostsCount: comment.repostsCount,
      }));
    }
  };

  const isPostAuthor = !!post && post.author.id === user?.id;
  // Pode excluir um comentário: seu autor OU o autor do post (qualquer comentário).
  // Ser autor do comentário-pai não conta — só o autor do post remove respostas alheias.
  const canDeleteComment = (comment: Comment) =>
    comment.author.id === user?.id || isPostAuthor;

  // Ids da sub-árvore (comentário + respostas já carregadas) para remover do estado local.
  const collectSubtreeIds = (commentId: string): Set<string> => {
    const ids = new Set<string>([commentId]);
    for (const child of repliesByParent[commentId] ?? []) {
      for (const cid of collectSubtreeIds(child.id)) ids.add(cid);
    }
    return ids;
  };

  const doDeleteComment = async () => {
    const comment = confirmDeleteComment;
    if (!comment || deleting) return;
    setDeleting(true);
    try {
      await api.deleteComment(comment.id);
      const removed = collectSubtreeIds(comment.id);
      // Remove localmente (sem recarregar a tela toda).
      setComments((prev) => prev.filter((c) => !removed.has(c.id)));
      setRepliesByParent((prev) => {
        const next: Record<string, Comment[]> = {};
        for (const [key, arr] of Object.entries(prev)) {
          if (removed.has(key)) continue; // descarta o "balde" de respostas do nó removido
          next[key] = arr.filter((c) => !removed.has(c.id));
        }
        return next;
      });
      setExpanded((prev) => {
        const next = new Set(prev);
        for (const rid of removed) next.delete(rid);
        return next;
      });
      if (comment.parentId) {
        updateComment(comment.parentId, (c) => ({
          ...c,
          repliesCount: Math.max(0, c.repliesCount - 1),
        }));
      }
      setCommentCount((n) => Math.max(0, n - removed.size));
      setConfirmDeleteComment(null);
      // Reconcilia o total com o backend (cobre respostas não carregadas removidas em cascata).
      if (post) api.getPost(post.id).then((p) => setCommentCount(p.commentsCount)).catch(() => {});
    } catch {
      // mantém o modal aberto para nova tentativa
    } finally {
      setDeleting(false);
    }
  };

  const doDeletePost = async () => {
    if (!post || deleting) return;
    setDeleting(true);
    try {
      await api.deletePost(post.id);
      setConfirmDeletePost(false);
      goBack('/');
    } catch {
      // mantém o modal aberto para nova tentativa
    } finally {
      setDeleting(false);
    }
  };

  const doResolvePost = async () => {
    if (!post || resolving) return;
    setResolving(true);
    try {
      const updated = await api.resolvePost(post.id);
      setPost(updated);
      setConfirmResolvePost(false);
    } catch {
      // mantém o modal aberto para nova tentativa
    } finally {
      setResolving(false);
    }
  };

  // Renderiza um comentário e, se expandido, suas respostas (recursivo).
  const renderComment = (comment: Comment, depth: number): ReactElement => (
    <CommentRow
      key={comment.id}
      comment={comment}
      depth={depth}
      expanded={expanded.has(comment.id)}
      loadingReplies={loadingReplies.has(comment.id)}
      replies={(repliesByParent[comment.id] ?? []).map((r) => renderComment(r, depth + 1))}
      onToggleReplies={() => expandReplies(comment)}
      onLike={() => toggleCommentLike(comment)}
      onReply={() => startReply(comment)}
      onMenu={() => setCommentMenu(comment)}
      onViewImage={setViewerImage}
      extraActions={
        <>
          <TouchableOpacity
            style={styles.commentAction}
            onPress={() => setRepostMenuComment(comment)}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          >
            <Ionicons
              name="repeat-outline"
              size={15}
              color={comment.reposted ? Colors.primary : Colors.textTertiary}
            />
            {comment.repostsCount > 0 && (
              <Text style={[styles.commentActionText, comment.reposted && { color: Colors.primary }]}>
                {comment.repostsCount}
              </Text>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.commentAction}
            onPress={() => router.push(`/forward/${comment.postId}?commentId=${comment.id}` as any)}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          >
            <Ionicons name="arrow-redo-outline" size={15} color={Colors.textTertiary} />
          </TouchableOpacity>
        </>
      }
    />
  );

  const catColor = post ? Colors.category[post.category] ?? Colors.primary : Colors.primary;

  const header = post && (
    <View>
      <View style={styles.post}>
        {/* Faixa vermelha na esquerda, como no feed. */}
        {post.important && <View style={styles.importantBar} />}
        <View style={[styles.authorRow, typesOpen && { zIndex: 20 }]}>
          <TouchableOpacity
            onPress={() => router.push(profilePath(post.author.username) as any)}
            activeOpacity={0.8}
            focusable={false}
          >
            <Image source={{ uri: post.author.avatar }} style={styles.avatar} />
          </TouchableOpacity>
          <View style={styles.authorCol}>
            <View style={styles.authorNameRow}>
              <TouchableOpacity
                style={styles.authorNameLink}
                onPress={() => router.push(profilePath(post.author.username) as any)}
                activeOpacity={0.8}
                focusable={false}
              >
                <Text style={styles.authorName} numberOfLines={1}>{post.author.name}</Text>
                {!!post.author.username && (
                  <Text style={styles.authorUsername} numberOfLines={1}>@{post.author.username}</Text>
                )}
              </TouchableOpacity>
              {post.authorIsResident && <ResidentBadge neighborhood={post.neighborhood} />}
            </View>
            {/* Abaixo do nome, pra sobrar espaço pra nome e @: categoria,
                tipos do evento ("Tipo +N", os demais pulam pra fora no
                hover/toque longo — mesmo do feed) e "Importante". */}
            <View style={styles.catRow}>
              <View style={[styles.catTag, { backgroundColor: catColor + '18' }]}>
                <Ionicons name={CATEGORY_ICONS[post.category] as any} size={10} color={catColor} />
                <Text style={[styles.catText, { color: catColor }]}>
                  {t(`categories.${post.category}`)}
                </Text>
              </View>
              {post.category === 'evento' && !!post.eventTypes?.length && (
                <EventTypeBurst types={post.eventTypes} onOpenChange={setTypesOpen} compact />
              )}
              {post.important && (
                <View style={styles.importantTag}>
                  <Ionicons name="alert-circle" size={10} color={Colors.error} />
                  <Text style={styles.importantTagText}>{t('post.important')}</Text>
                </View>
              )}
            </View>
          </View>
          <TouchableOpacity
            style={styles.iconBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            onPress={() => setPostMenuVisible(true)}
          >
            <Ionicons name="ellipsis-horizontal" size={18} color={Colors.textTertiary} />
          </TouchableOpacity>
        </View>

        <PostStatusBanner status={getPostStatus(post)} />
        {post.title && <MentionText style={styles.title}>{post.title}</MentionText>}
        {!!post.content && <MentionText style={styles.body}>{post.content}</MentionText>}
        {/* Evento com local: local + dia + horário num bloco só (o mesmo do
            feed); sem local, só a agenda. */}
        {post.category === 'evento' && !!post.location ? (
          <View style={styles.eventSchedule}>
            <EventPlaceCard post={post} large />
          </View>
        ) : post.category === 'evento' && !!post.eventDates?.length ? (
          <View style={styles.eventSchedule}>
            <EventSchedule post={post} variant="fact" />
          </View>
        ) : null}
        <EventAttendance
          key={`${post.id}:${post.myAttendance}:${post.goingCount}:${post.interestedCount}`}
          post={post}
          onChange={setPost}
          spaced={!!post.media?.length}
        />
        {post.poll && (
          <PollBlock
            poll={post.poll}
            postId={post.id}
            onChange={(poll) => setPost((p) => (p ? { ...p, poll } : p))}
          />
        )}
        {!!post.media?.length && <PostMediaGallery media={post.media} />}

        {/* Citação (repost com comentário, estilo Twitter) */}
        {post.quotedComment ? (
          <SharedCommentPreview comment={post.quotedComment} />
        ) : post.quotedPost ? (
          <SharedPostPreview post={post.quotedPost} />
        ) : quotedAd ? (
          <SharedAdPreview ad={quotedAd} />
        ) : null}

        {(() => {
          const hasCoords = post.latitude != null && post.longitude != null;
          const label =
            [post.placeName, post.location].filter(Boolean).join(' · ') ||
            (hasCoords ? post.neighborhood : null);
          if (!label || (post.category === 'evento' && post.location)) return null;
          return (
            <TouchableOpacity
              style={styles.locationRow}
              activeOpacity={hasCoords ? 0.7 : 1}
              disabled={!hasCoords}
              onPress={() =>
                router.push(
                  `/(tabs)/map?focus=${post.id}&lat=${post.latitude}&lng=${post.longitude}` as any,
                )
              }
            >
              <Ionicons name="location" size={15} color={Colors.primary} />
              <Text style={styles.locationText} numberOfLines={2}>{label}</Text>
              {hasCoords && (
                <Ionicons name="chevron-forward" size={15} color={Colors.textTertiary} />
              )}
            </TouchableOpacity>
          );
        })()}

        <Text style={styles.exactTime}>{formatExactDateTime(post.createdAt)}</Text>

        <View style={styles.actions}>
          <View style={styles.likeGroup}>
            <TouchableOpacity style={styles.likeIconBtn} onPress={toggleLike} hitSlop={8}>
              <LikeHeart liked={liked} size={20} />
            </TouchableOpacity>
            {isPostAuthor ? (
              <HoverableView
                onMouseEnter={() => setLikesHovered(true)}
                onMouseLeave={() => setLikesHovered(false)}
              >
                <TouchableOpacity
                  style={styles.likeCountBtn}
                  onPress={() => likesCount > 0 && setLikersModalVisible(true)}
                  disabled={likesCount === 0}
                  activeOpacity={1}
                  hitSlop={4}
                  {...({ tabIndex: -1 } as any)}
                >
                  <Text
                    style={[
                      styles.actionCount,
                      liked && { color: Colors.error },
                      likesHovered && likesCount > 0 && styles.actionCountUnderline,
                    ]}
                  >
                    {likesCount}
                  </Text>
                </TouchableOpacity>
              </HoverableView>
            ) : (
              <Text style={[styles.actionCount, liked && { color: Colors.error }]}>{likesCount}</Text>
            )}
          </View>
          <TouchableOpacity
            style={styles.actionBtn}
            onPress={() => {
              setReplyingTo(null);
              inputRef.current?.focus();
            }}
          >
            <Ionicons name="chatbubble-outline" size={18} color={Colors.textTertiary} />
            <Text style={styles.actionCount}>{commentCount}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.actionBtn} onPress={() => setRepostMenuVisible(true)}>
            <Ionicons
              name="repeat-outline"
              size={19}
              color={reposted ? Colors.primary : Colors.textTertiary}
            />
            <Text style={[styles.actionCount, reposted && { color: Colors.primary }]}>
              {sharesCount}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.actionBtn}
            onPress={() => router.push(`/forward/${post.id}` as any)}
          >
            <Ionicons name="arrow-redo-outline" size={18} color={Colors.textTertiary} />
            <Text style={styles.actionCount}></Text>
          </TouchableOpacity>
        </View>
      </View>

      <Text style={styles.commentsTitle}>
        {t('postDetail.commentCount', { count: commentCount })}
      </Text>
    </View>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <WideLayout showMobileMenu={false}>
      <View style={styles.column}>
      <View style={styles.topBar}>
        <TouchableOpacity style={styles.topBarIconBtn} onPress={() => goBack('/')} hitSlop={10}>
          <Ionicons name="chevron-back" size={22} color={Colors.text} />
        </TouchableOpacity>
        <Text style={styles.topBarTitle}>{post?.poll ? t('postDetail.poll') : t('postDetail.post')}</Text>
        {post?.poll && post.author.id === user?.id ? (
          <TouchableOpacity style={styles.topBarIconBtn} onPress={() => router.push(`/poll/${post.id}` as any)} hitSlop={10}>
            <Ionicons name="create-outline" size={22} color={Colors.primary} />
          </TouchableOpacity>
        ) : (
          <View style={styles.topBarIconBtn} />
        )}
      </View>

      {loading ? (
        <PostDetailSkeleton />
      ) : !post ? (
        <View style={styles.center}>
          <Ionicons name="alert-circle-outline" size={32} color={Colors.textTertiary} />
          <Text style={styles.emptyText}>{t('postDetail.notFound')}</Text>
        </View>
      ) : (
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <FlatList
            data={comments}
            keyExtractor={(item) => item.id}
            ListHeaderComponent={header}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 16 }}
            ListEmptyComponent={
              <Text style={styles.noComments}>{t('postDetail.noComments')}</Text>
            }
            renderItem={({ item }) => renderComment(item, 0)}
          />

          <CommentComposer
            avatar={user?.avatar}
            inputRef={inputRef}
            replyingToName={replyingTo?.author.name}
            onCancelReply={() => setReplyingTo(null)}
            onSubmit={submit}
            cooldown={commentCooldown}
            cooldownLabel={t('rateLimit.cooldownButton')}
          />
        </KeyboardAvoidingView>
      )}
      </View>
      </WideLayout>

      <ActionMenu
        visible={!!commentMenu}
        onClose={() => setCommentMenu(null)}
        options={[
          ...(commentMenu && canDeleteComment(commentMenu)
            ? [{
                key: 'delete',
                label: t('postDetail.deleteComment'),
                icon: 'trash-outline' as const,
                destructive: true,
                onPress: () => setConfirmDeleteComment(commentMenu),
              }]
            : []),
          ...(commentMenu && commentMenu.author.id !== user?.id
            ? [{
                key: 'report',
                label: t('report.titles.comment'),
                icon: 'flag-outline' as const,
                destructive: true,
                onPress: () => setReportComment(commentMenu),
              }]
            : []),
        ]}
      />
      <ReportModal
        visible={!!reportComment}
        onClose={() => setReportComment(null)}
        targetType="comment"
        targetId={reportComment?.id ?? ''}
      />
      <ImageViewerModal
        visible={!!viewerImage}
        media={viewerImage ? [{ url: viewerImage, type: 'image' }] : []}
        onClose={() => setViewerImage(null)}
      />
      <ConfirmModal
        visible={!!confirmDeleteComment}
        title={t('postDetail.deleteCommentTitle')}
        message={t('postDetail.deleteCommentMessage')}
        confirmLabel={t('post.deleteConfirm')}
        destructive
        loading={deleting}
        onConfirm={doDeleteComment}
        onClose={() => setConfirmDeleteComment(null)}
      />

      <ActionMenu
        visible={!!repostMenuComment}
        onClose={() => setRepostMenuComment(null)}
        options={[
          {
            key: 'repost',
            label: repostMenuComment?.reposted ? t('post.undoRepost') : t('post.repost'),
            icon: 'repeat-outline',
            onPress: () => repostMenuComment && toggleCommentRepost(repostMenuComment),
          },
          {
            key: 'quote',
            label: 'Citar',
            icon: 'create-outline',
            onPress: () => repostMenuComment && quoteComment(repostMenuComment),
          },
        ]}
      />

      <ActionMenu
        visible={repostMenuVisible}
        onClose={() => setRepostMenuVisible(false)}
        options={[
          {
            key: 'repost',
            label: reposted ? 'Desfazer repost' : 'Repostar',
            icon: 'repeat-outline',
            onPress: toggleRepost,
          },
          {
            key: 'quote',
            label: 'Citar',
            icon: 'create-outline',
            onPress: quotePost,
          },
        ]}
      />

      <ActionMenu
        visible={postMenuVisible}
        onClose={() => setPostMenuVisible(false)}
        options={
          isPostAuthor
            ? [
                ...(post && (post.category === 'venda' || post.category === 'perdidos') && !post.resolvedStatus
                  ? [{
                      key: 'resolve',
                      label: t(post.category === 'venda' ? 'post.markSold' : 'post.markFound'),
                      icon: 'checkmark-circle-outline' as const,
                      onPress: () => setConfirmResolvePost(true),
                    }]
                  : []),
                {
                  key: 'delete',
                  label: t('post.delete'),
                  icon: 'trash-outline' as const,
                  destructive: true,
                  onPress: () => setConfirmDeletePost(true),
                },
              ]
            : [
                {
                  key: 'report',
                  label: t('report.titles.post'),
                  icon: 'flag-outline' as const,
                  destructive: true,
                  onPress: () => setReportPostVisible(true),
                },
                {
                  key: 'block',
                  label: t('block.menuBlock', { username: post?.author.username ?? '' }),
                  icon: 'ban-outline' as const,
                  destructive: true,
                  onPress: () => setBlockAuthorVisible(true),
                },
              ]
        }
      />
      <BlockUserModal
        user={post ? { id: post.author.id, name: post.author.name, isBlocked: false } : null}
        visible={blockAuthorVisible}
        onClose={() => setBlockAuthorVisible(false)}
        // Bloqueado, o post deixa de existir pra quem vê (404 no backend).
        onChange={(isBlocked) => isBlocked && goBack('/')}
      />
      <ReportModal
        visible={reportPostVisible}
        onClose={() => setReportPostVisible(false)}
        targetType="post"
        targetId={post?.id ?? ''}
      />
      <ConfirmModal
        visible={confirmDeletePost}
        title={t('post.deleteTitle')}
        message={t('post.deleteMessage')}
        confirmLabel={t('post.deleteConfirm')}
        destructive
        loading={deleting}
        onConfirm={doDeletePost}
        onClose={() => setConfirmDeletePost(false)}
      />
      <ConfirmModal
        visible={confirmResolvePost}
        title={t(post?.category === 'venda' ? 'post.resolveSoldTitle' : 'post.resolveFoundTitle')}
        message={t(post?.category === 'venda' ? 'post.resolveSoldMessage' : 'post.resolveFoundMessage')}
        confirmLabel={t('post.resolveConfirm')}
        loading={resolving}
        onConfirm={doResolvePost}
        onClose={() => setConfirmResolvePost(false)}
      />
      {post && (
        <LikersModal
          visible={likersModalVisible}
          postId={post.id}
          onClose={() => setLikersModalVisible(false)}
        />
      )}
    </SafeAreaView>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  column: { flex: 1, backgroundColor: Colors.surface },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  emptyText: { fontSize: 14, color: Colors.textSecondary },

  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  topBarTitle: { fontSize: 16, fontWeight: '700', color: Colors.text },
  topBarIconBtn: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },

  post: { paddingHorizontal: 16, paddingTop: 14 },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  authorCol: { flex: 1, minWidth: 0, gap: 5 },
  authorNameLink: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1, minWidth: 0 },
  catRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  importantBar: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
    backgroundColor: Colors.error,
    borderTopRightRadius: 2,
    borderBottomRightRadius: 2,
  },
  importantTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: Colors.error + '15',
  },
  importantTagText: { fontSize: 11, fontWeight: '700', color: Colors.error },
  avatar: { width: 44, height: 44, borderRadius: 22 },
  authorNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 },
  authorName: { fontSize: 15, fontWeight: '700', color: Colors.text, flexShrink: 1 },
  authorUsername: { fontSize: 13, color: Colors.textTertiary, fontWeight: '500', flexShrink: 1 },
  time: { fontSize: 12, color: Colors.textTertiary, marginTop: 1 },
  eventSchedule: { marginTop: 2, marginBottom: 14 },
  catTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  catText: { fontSize: 11, fontWeight: '700' },
  title: { fontSize: 17, fontWeight: '700', color: Colors.text, marginBottom: 6, letterSpacing: -0.2 },
  body: { fontSize: 15, color: Colors.text, lineHeight: 22, marginBottom: 12, fontWeight: "400" },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    maxWidth: '100%',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: Colors.primaryFaint,
    marginBottom: 12,
  },
  locationText: { fontSize: 13, color: Colors.primary, fontWeight: '600', flexShrink: 1 },
  exactTime: { fontSize: 12, color: Colors.textTertiary, marginBottom: 12 },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 20,
  },
  likeGroup: { flexDirection: 'row', alignItems: 'center' },
  // borderRadius aqui (não só num filho) é o que dá o hover redondo — ver globalStyles.web.ts.
  likeIconBtn: { padding: 6, borderRadius: 14 },
  // tabIndex={-1} no touchable tira ele da regra de hover global (ver globalStyles.web.ts):
  // aqui o feedback de hover é só o sublinhado (actionCountUnderline), sem tint de fundo.
  likeCountBtn: { paddingHorizontal: 4, paddingVertical: 6 },
  actionCount: { fontSize: 14, color: Colors.textTertiary, fontWeight: '600' },
  actionCountUnderline: { textDecorationLine: 'underline' },
  iconBtn: {
    padding: 6,
    borderRadius: 14,
  },

  commentsTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textSecondary,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: Colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.border,
  },
  noComments: {
    fontSize: 14,
    color: Colors.textTertiary,
    textAlign: 'center',
    paddingVertical: 32,
    backgroundColor: Colors.surface,
  },

  // borderRadius aqui (não só num filho) é o que dá o hover redondo — ver
  // nota em lib/globalStyles.web.ts sobre `div[tabindex="0"]::after`.
  commentAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 14,
  },
  commentActionText: { fontSize: 12, color: Colors.textTertiary, fontWeight: '600' },
});
