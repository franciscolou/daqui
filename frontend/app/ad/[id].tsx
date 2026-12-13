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
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { Palette } from '../../constants/Colors';
import { User } from '../../data/mock';
import { api } from '../../lib/api';
import { Ad, AdComment, adsApi } from '../../lib/adsApi';
import { useAuth } from '../../lib/auth';
import { goBack } from '../../lib/navigation';
import { useTheme, useThemedStyles } from '../../lib/theme';
import { useT } from '../../lib/i18n';
import WideLayout from '../../components/WideLayout';
import CommentRow from '../../components/CommentRow';
import CommentComposer from '../../components/CommentComposer';
import ImageViewerModal from '../../components/ImageViewerModal';
import ActionMenu from '../../components/ActionMenu';
import ConfirmModal from '../../components/ConfirmModal';
import ReportModal from '../../components/ReportModal';
import VerifiedBadge from '../../components/VerifiedBadge';
import VideoPlayer from '../../components/VideoPlayer';
import { PostDetailSkeleton } from '../../components/Skeleton';
import { LikeHeart } from '../../components/LikeHeart';
import { profilePath } from '../../lib/routes';

export default function AdDetailScreen() {
  const { t } = useT();
  const { id, creativeId } = useLocalSearchParams<{ id: string; creativeId?: string }>();
  const { user } = useAuth();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const viewerUserId = user ? Number(user.id) : undefined;

  const [ad, setAd] = useState<Ad | null>(null);
  const [linkedUser, setLinkedUser] = useState<User | null>(null);
  const [comments, setComments] = useState<AdComment[]>([]);
  const [loading, setLoading] = useState(true);
  // Mesmo esquema da tela de post: respostas carregadas sob demanda por
  // comentário + quais estão expandidas/carregando.
  const [repliesByParent, setRepliesByParent] = useState<Record<number, AdComment[]>>({});
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [loadingReplies, setLoadingReplies] = useState<Set<number>>(new Set());
  const [replyingTo, setReplyingTo] = useState<AdComment | null>(null);
  const [commentMenu, setCommentMenu] = useState<AdComment | null>(null);
  const [viewerImage, setViewerImage] = useState<string | null>(null);
  const [liked, setLiked] = useState(false);
  const [likesCount, setLikesCount] = useState(0);
  const [reposted, setReposted] = useState(false);
  const [repostsCount, setRepostsCount] = useState(0);
  const [confirmDeleteComment, setConfirmDeleteComment] = useState<AdComment | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [repostMenuVisible, setRepostMenuVisible] = useState(false);
  const [menuVisible, setMenuVisible] = useState(false);
  const [reportVisible, setReportVisible] = useState(false);
  const inputRef = useRef<TextInput>(null);

  const campaignId = id ? Number(id) : undefined;
  const parsedCreativeId = creativeId ? Number(creativeId) : undefined;

  const load = useCallback(async () => {
    if (!campaignId) return;
    try {
      const [a, c] = await Promise.all([
        adsApi.getAdById(campaignId, { creativeId: parsedCreativeId }),
        adsApi.listAdComments(campaignId),
      ]);
      setAd(a);
      setLiked(a.liked);
      setLikesCount(a.likesCount);
      setReposted(a.reposted);
      setRepostsCount(a.repostsCount);
      setComments(c);
      if (a.linkedUserId) {
        api.getUser(String(a.linkedUserId)).then(setLinkedUser).catch(() => setLinkedUser(null));
      } else {
        setLinkedUser(null);
      }
      setRepliesByParent({});
      setExpanded(new Set());
    } catch {
      setAd(null);
    } finally {
      setLoading(false);
    }
  }, [campaignId, parsedCreativeId]);

  useEffect(() => {
    load();
  }, [load]);

  const toggleLike = async () => {
    if (!ad || !campaignId || viewerUserId == null) return;
    const prevLiked = liked;
    const prevCount = likesCount;
    setLiked(!prevLiked);
    setLikesCount(prevLiked ? prevCount - 1 : prevCount + 1);
    try {
      const updated = await adsApi.toggleAdLike(campaignId, {
        creativeId: ad.creativeId,
      });
      setLiked(updated.liked);
      setLikesCount(updated.likesCount);
    } catch {
      setLiked(prevLiked);
      setLikesCount(prevCount);
    }
  };

  const toggleRepost = async () => {
    if (!ad || !campaignId || viewerUserId == null) return;
    const prevReposted = reposted;
    const prevCount = repostsCount;
    setReposted(!prevReposted);
    setRepostsCount(prevReposted ? prevCount - 1 : prevCount + 1);
    try {
      const updated = await adsApi.toggleAdRepost(campaignId, {
        creativeId: ad.creativeId,
      });
      setReposted(updated.reposted);
      setRepostsCount(updated.repostsCount);
    } catch {
      setReposted(prevReposted);
      setRepostsCount(prevCount);
    }
  };

  const openMedia = () => {
    if (!ad) return;
    adsApi.trackAdClick(ad.id, { viewerId: undefined, creativeId: ad.creativeId, format: 'post' });
    Linking.openURL(ad.targetUrl);
  };

  // Atualiza um comentário onde quer que ele esteja (topo ou respostas).
  const updateComment = (commentId: number, updater: (c: AdComment) => AdComment) => {
    setComments((prev) => prev.map((c) => (c.id === commentId ? updater(c) : c)));
    setRepliesByParent((prev) => {
      const next: Record<number, AdComment[]> = {};
      for (const [key, arr] of Object.entries(prev)) {
        next[Number(key)] = arr.map((c) => (c.id === commentId ? updater(c) : c));
      }
      return next;
    });
  };

  const submit = async (content: string, imageUrl?: string): Promise<boolean> => {
    if (!campaignId || viewerUserId == null) return false;
    try {
      const created = await adsApi.addAdComment(campaignId, {
        content,
        parentId: replyingTo?.id,
        imageUrl,
      });
      setAd((prev) => (prev ? { ...prev, commentsCount: prev.commentsCount + 1 } : prev));
      if (created.parentId != null) {
        const parentId = created.parentId;
        // Conta a nova resposta no pai e abre a thread com ela.
        updateComment(parentId, (c) => ({ ...c, repliesCount: c.repliesCount + 1 }));
        const alreadyLoaded = !!repliesByParent[parentId];
        if (alreadyLoaded) {
          setRepliesByParent((prev) => ({ ...prev, [parentId]: [...prev[parentId], created] }));
        }
        setExpanded((prev) => new Set(prev).add(parentId));
        if (!alreadyLoaded) {
          adsApi
            .listAdComments(campaignId, { parentId })
            .then((replies) => setRepliesByParent((prev) => ({ ...prev, [parentId]: replies })))
            .catch(() => {});
        }
      } else {
        setComments((prev) => [created, ...prev]);
      }
      setReplyingTo(null);
      return true;
    } catch {
      return false;
    }
  };

  const startReply = (comment: AdComment) => {
    setReplyingTo(comment);
    inputRef.current?.focus();
  };

  // Carrega/oculta as respostas. Só busca do backend no primeiro clique.
  const expandReplies = async (comment: AdComment) => {
    if (!campaignId) return;
    if (expanded.has(comment.id)) {
      setExpanded((prev) => {
        const next = new Set(prev);
        next.delete(comment.id);
        return next;
      });
      return;
    }
    if (repliesByParent[comment.id]) {
      setExpanded((prev) => new Set(prev).add(comment.id));
      return;
    }
    setLoadingReplies((prev) => new Set(prev).add(comment.id));
    try {
      const replies = await adsApi.listAdComments(campaignId, { parentId: comment.id });
      setRepliesByParent((prev) => ({ ...prev, [comment.id]: replies }));
      setExpanded((prev) => new Set(prev).add(comment.id));
    } catch {
      // silencioso — o botão continua disponível para nova tentativa
    } finally {
      setLoadingReplies((prev) => {
        const next = new Set(prev);
        next.delete(comment.id);
        return next;
      });
    }
  };

  const toggleCommentLike = async (comment: AdComment) => {
    if (!campaignId || viewerUserId == null) return;
    const nextLiked = !comment.liked;
    updateComment(comment.id, (c) => ({ ...c, liked: nextLiked, likesCount: c.likesCount + (nextLiked ? 1 : -1) }));
    try {
      const updated = await adsApi.toggleAdCommentLike(campaignId, comment.id);
      updateComment(comment.id, (c) => ({ ...c, liked: updated.liked, likesCount: updated.likesCount }));
    } catch {
      updateComment(comment.id, (c) => ({ ...c, liked: comment.liked, likesCount: comment.likesCount }));
    }
  };

  // Ids da sub-árvore (comentário + respostas já carregadas).
  const collectSubtreeIds = (commentId: number): Set<number> => {
    const ids = new Set<number>([commentId]);
    for (const child of repliesByParent[commentId] ?? []) {
      for (const cid of collectSubtreeIds(child.id)) ids.add(cid);
    }
    return ids;
  };

  const doDeleteComment = async () => {
    const comment = confirmDeleteComment;
    if (!comment || deleting || !campaignId || viewerUserId == null) return;
    setDeleting(true);
    try {
      await adsApi.deleteAdComment(campaignId, comment.id);
      const removed = collectSubtreeIds(comment.id);
      setComments((prev) => prev.filter((c) => !removed.has(c.id)));
      setRepliesByParent((prev) => {
        const next: Record<number, AdComment[]> = {};
        for (const [key, arr] of Object.entries(prev)) {
          if (removed.has(Number(key))) continue;
          next[Number(key)] = arr.filter((c) => !removed.has(c.id));
        }
        return next;
      });
      if (comment.parentId != null) {
        updateComment(comment.parentId, (c) => ({ ...c, repliesCount: Math.max(0, c.repliesCount - 1) }));
      }
      setConfirmDeleteComment(null);
      // Reconcilia o total com o backend (respostas não carregadas saem em cascata).
      adsApi
        .getAdById(campaignId, { creativeId: parsedCreativeId })
        .then((a) => setAd((prev) => (prev ? { ...prev, commentsCount: a.commentsCount } : prev)))
        .catch(() => {});
    } catch {
      // mantém o modal aberto para nova tentativa
    } finally {
      setDeleting(false);
    }
  };

  const mediaUrl = ad?.videoUrl || ad?.imageUrl;
  const mediaType: 'image' | 'video' = ad?.videoUrl ? 'video' : 'image';

  // Mesma linha de comentário da tela de post (components/CommentRow.tsx).
  const renderComment = (comment: AdComment, depth: number): ReactElement => (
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
      onMenu={viewerUserId === comment.userId ? () => setCommentMenu(comment) : undefined}
      onViewImage={setViewerImage}
    />
  );

  const header = ad && (
    <View>
      <View style={styles.adBlock}>
        {linkedUser ? (
          <View style={styles.headerRow}>
            <TouchableOpacity
              style={styles.headerRowLeft}
              onPress={() => router.push(profilePath(linkedUser.username) as any)}
              activeOpacity={0.8}
            >
              <Image source={{ uri: linkedUser.avatar }} style={styles.avatar} />
              <View style={styles.headerMeta}>
                <Text style={styles.authorName} numberOfLines={1}>{linkedUser.name}</Text>
                {!!linkedUser.username && (
                  <Text style={styles.authorUsername} numberOfLines={1}>@{linkedUser.username}</Text>
                )}
                {linkedUser.verified && <VerifiedBadge size={13} />}
                <Text style={styles.dot}>·</Text>
                <Text style={styles.sponsoredText}>{t('ads.sponsored')}</Text>
              </View>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.tagRow}>
            <View style={styles.adTag}>
              <Ionicons name="megaphone-outline" size={11} color={Colors.accent} />
              <Text style={styles.adTagText}>{t('ads.ad')}</Text>
            </View>
          </View>
        )}

        <Text style={styles.title}>{ad.title}</Text>
        <Text style={styles.body}>{ad.content}</Text>

        {!!mediaUrl && (
          <TouchableOpacity activeOpacity={0.9} onPress={openMedia}>
            {mediaType === 'video' ? (
              <VideoPlayer uri={mediaUrl} style={styles.image} />
            ) : (
              <Image source={{ uri: mediaUrl }} style={styles.image} />
            )}
          </TouchableOpacity>
        )}

        <TouchableOpacity style={styles.ctaRow} onPress={openMedia}>
          <Text style={styles.ctaText}>{ad.ctaLabel || t('ads.learnMore')}</Text>
          <Ionicons name="arrow-forward" size={14} color={Colors.primary} />
        </TouchableOpacity>

        <View style={styles.actions}>
          <TouchableOpacity style={styles.actionBtn} onPress={toggleLike} hitSlop={8}>
            <LikeHeart liked={liked} size={20} />
            <Text style={[styles.actionCount, liked && { color: Colors.error }]}>{likesCount}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.actionBtn} onPress={() => inputRef.current?.focus()}>
            <Ionicons name="chatbubble-outline" size={18} color={Colors.textTertiary} />
            <Text style={styles.actionCount}>{ad.commentsCount}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.actionBtn} onPress={() => setRepostMenuVisible(true)}>
            <Ionicons
              name="repeat-outline"
              size={19}
              color={reposted ? Colors.primary : Colors.textTertiary}
            />
            <Text style={[styles.actionCount, reposted && { color: Colors.primary }]}>
              {repostsCount}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.actionBtn}
            onPress={() => router.push(`/forward/${ad.id}?kind=ad` as any)}
          >
            <Ionicons name="arrow-redo-outline" size={18} color={Colors.textTertiary} />
          </TouchableOpacity>
        </View>
      </View>

      <Text style={styles.commentsTitle}>
        {t('postDetail.commentCount', { count: ad.commentsCount })}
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
            <Text style={styles.topBarTitle}>{t('ads.ad')}</Text>
            <TouchableOpacity
              style={styles.topBarIconBtn}
              onPress={() => setMenuVisible(true)}
              hitSlop={10}
            >
              <Ionicons name="ellipsis-horizontal" size={20} color={Colors.text} />
            </TouchableOpacity>
          </View>

          {loading ? (
            <PostDetailSkeleton />
          ) : !ad ? (
            <View style={styles.center}>
              <Ionicons name="alert-circle-outline" size={32} color={Colors.textTertiary} />
              <Text style={styles.emptyText}>Anúncio não encontrado.</Text>
            </View>
          ) : (
            <KeyboardAvoidingView
              style={{ flex: 1 }}
              behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
              <FlatList
                data={comments}
                keyExtractor={(item) => String(item.id)}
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
                replyingToName={replyingTo?.author?.name}
                onCancelReply={() => setReplyingTo(null)}
                onSubmit={submit}
              />
            </KeyboardAvoidingView>
          )}
        </View>
      </WideLayout>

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
            onPress: () => ad && router.push(`/quote/${ad.id}?kind=ad` as any),
          },
        ]}
      />

      <ActionMenu
        visible={menuVisible}
        onClose={() => setMenuVisible(false)}
        options={[
          {
            key: 'report',
            label: t('report.titles.ad'),
            icon: 'flag-outline',
            destructive: true,
            onPress: () => setReportVisible(true),
          },
        ]}
      />
      <ReportModal
        visible={reportVisible}
        onClose={() => setReportVisible(false)}
        targetType="ad"
        targetId={campaignId ? String(campaignId) : ''}
      />

      <ActionMenu
        visible={!!commentMenu}
        onClose={() => setCommentMenu(null)}
        options={[
          {
            key: 'delete',
            label: t('postDetail.deleteComment'),
            icon: 'trash-outline',
            destructive: true,
            onPress: () => commentMenu && setConfirmDeleteComment(commentMenu),
          },
        ]}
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

  adBlock: { paddingHorizontal: 16, paddingTop: 14 },
  tagRow: { flexDirection: 'row', marginBottom: 10 },
  adTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: Colors.accentLight,
  },
  adTagText: { fontSize: 11, fontWeight: '700', color: Colors.accent },

  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  headerRowLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 },
  avatar: { width: 44, height: 44, borderRadius: 22 },
  headerMeta: { flexDirection: 'row', alignItems: 'center', gap: 4, flex: 1, minWidth: 0, flexWrap: 'wrap' },
  authorName: { fontSize: 15, fontWeight: '700', color: Colors.text, flexShrink: 1 },
  authorUsername: { fontSize: 13, color: Colors.textTertiary, fontWeight: '500', flexShrink: 1 },
  dot: { fontSize: 13, color: Colors.textTertiary },
  sponsoredText: { fontSize: 12, color: Colors.textTertiary, fontWeight: '600' },

  title: { fontSize: 17, fontWeight: '700', color: Colors.text, marginBottom: 6, letterSpacing: -0.2 },
  body: { fontSize: 15, color: Colors.text, lineHeight: 22, marginBottom: 12 },
  image: { width: '100%', height: 240, borderRadius: 12, marginBottom: 12, backgroundColor: Colors.borderLight },
  ctaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 12, alignSelf: 'flex-start' },
  ctaText: { fontSize: 14, fontWeight: '700', color: Colors.primary },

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
  actionCount: { fontSize: 14, color: Colors.textTertiary, fontWeight: '600' },
  iconBtn: { padding: 6, borderRadius: 14 },

  commentsTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textSecondary,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: Colors.background,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.border,
  },
  noComments: {
    fontSize: 14,
    color: Colors.textTertiary,
    textAlign: 'center',
    paddingVertical: 32,
  },

});
