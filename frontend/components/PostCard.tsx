import { View, Text, StyleSheet, TouchableOpacity, Image, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Palette } from '../constants/Colors';
import { DESKTOP_BREAKPOINT } from '../constants/config';
import { Post, CATEGORY_ICONS } from '../data/mock';
import { trackClick } from '../lib/analytics';
import { api } from '../lib/api';
import { Ad, adsApi } from '../lib/adsApi';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '../lib/auth';
import { useTheme, useThemedStyles } from '../lib/theme';
import { useT } from '../lib/i18n';
import { activeLocale } from '../lib/time';
import ActionMenu from './ActionMenu';
import BlockUserModal from './BlockUserModal';
import ConfirmModal from './ConfirmModal';
import HoverTime from './HoverTime';
import MentionText from './MentionText';
import PollBlock from './PollBlock';
import PostMediaGallery from './PostMediaGallery';
import PostStatusBanner from './PostStatusBanner';
import EventAttendance from './EventAttendance';
import EventPlaceCard from './EventPlaceCard';
import EventSchedule from './EventSchedule';
import { EventTypeBurst } from './EventTypeTags';
import { getPostStatus } from '../lib/postStatus';
import { useInViewPostImpression } from '../lib/postImpressions';
import { formatCompactNumber } from './charts/chartUtils';
import ReportModal from './ReportModal';
import ResidentBadge from './ResidentBadge';
import SharedCommentPreview from './SharedCommentPreview';
import SharedPostPreview from './SharedPostPreview';
import SharedAdPreview from './SharedAdPreview';
import { LikeHeart } from './LikeHeart';
import { postPath, profilePath } from '../lib/routes';

interface PostCardProps {
  post: Post;
  onPress?: () => void;
  // Chamado após excluir o post com sucesso (menu de ações, só no próprio post)
  // — quem renderiza a lista remove o item localmente.
  onDeleted?: (postId: string) => void;
  // Chamado após bloquear o autor pelo menu de ações — quem renderiza a lista
  // tira os posts dele. Sem isso, cai no `onDeleted` (some só este post).
  onAuthorBlocked?: (authorId: string) => void;
}

export default function PostCard({ post, onPress, onDeleted, onAuthorBlocked }: PostCardProps) {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { user } = useAuth();
  const [liked, setLiked] = useState(post.liked);
  const [likesCount, setLikesCount] = useState(post.likesCount);
  const [reposted, setReposted] = useState(!!post.reposted);
  const [sharesCount, setSharesCount] = useState(post.sharesCount);
  const [busy, setBusy] = useState(false);
  const [repostBusy, setRepostBusy] = useState(false);
  const [menuVisible, setMenuVisible] = useState(false);
  const [repostMenuVisible, setRepostMenuVisible] = useState(false);
  const [reportVisible, setReportVisible] = useState(false);
  const [blockVisible, setBlockVisible] = useState(false);
  const [confirmDeleteVisible, setConfirmDeleteVisible] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const catColor = Colors.category[post.category] ?? Colors.primary;
  const isOwnPost = !!user && user.id === post.author.id;
  const [quotedAd, setQuotedAd] = useState<Ad | null>(null);
  const cardRef = useRef<View>(null);
  useInViewPostImpression(cardRef, post.id);
  // Mobile: só nome e tags ficam ao lado do avatar; do título pra baixo o
  // conteúdo usa a largura toda (o recuo da coluna do avatar custava ~60px).
  const { width } = useWindowDimensions();
  const isWide = width >= DESKTOP_BREAKPOINT;

  useEffect(() => {
    if (post.quotedAdId == null) {
      setQuotedAd(null);
      return;
    }
    adsApi.getAdById(post.quotedAdId).then(setQuotedAd).catch(() => setQuotedAd(null));
  }, [post.quotedAdId]);

  const openPost = () => router.push(postPath(post.author.username, post.publicId) as any);
  // Comentar abre o post já com o campo de comentário em foco.
  const openComments = () => router.push(`${postPath(post.author.username, post.publicId)}?comment=1` as any);
  // Tags do evento abertas: a linha sobe por cima do título/texto abaixo
  // (que vêm depois no DOM e pintariam por cima das tags que descem).
  const [typesOpen, setTypesOpen] = useState(false);

  const toggleLike = async () => {
    if (busy) return;
    // Atualização otimista, com rollback em caso de erro
    const prevLiked = liked;
    const prevCount = likesCount;
    trackClick(prevLiked ? 'unlike_post' : 'like_post');
    setLiked(!prevLiked);
    setLikesCount(prevLiked ? prevCount - 1 : prevCount + 1);
    setBusy(true);
    try {
      const updated = await api.toggleLike(post.id);
      setLiked(updated.liked);
      setLikesCount(updated.likesCount);
    } catch {
      setLiked(prevLiked);
      setLikesCount(prevCount);
    } finally {
      setBusy(false);
    }
  };

  const toggleRepost = async () => {
    if (repostBusy) return;
    const prevReposted = reposted;
    const prevCount = sharesCount;
    trackClick(prevReposted ? 'unrepost_post' : 'repost_post');
    setReposted(!prevReposted);
    setSharesCount(prevReposted ? prevCount - 1 : prevCount + 1);
    setRepostBusy(true);
    try {
      const updated = await api.toggleRepost(post.id);
      setReposted(!!updated.reposted);
      setSharesCount(updated.sharesCount);
    } catch {
      setReposted(prevReposted);
      setSharesCount(prevCount);
    } finally {
      setRepostBusy(false);
    }
  };

  const quote = () => router.push(`/quote/${post.id}` as any);

  // Numa timeline com repost simples (banner "fulano repostou"), o cartão
  // inteiro — inclusive avatar/nome do autor original — leva ao detalhe do
  // post; só o nome de quem repostou (no banner) leva ao perfil dele.
  const goToAuthorOrPost = () => {
    if (post.repostedBy) {
      (onPress ?? openPost)();
    } else {
      router.push(profilePath(post.author.username) as any);
    }
  };

  const doDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      await api.deletePost(post.id);
      setConfirmDeleteVisible(false);
      onDeleted?.(post.id);
    } catch {
      // mantém o modal aberto para nova tentativa
    } finally {
      setDeleting(false);
    }
  };

  // Do título pra baixo — ao lado do avatar no desktop, embaixo dele no mobile.
  const body = (
    <>
      {/* Expirado / Vendido / Encontrado */}
      <PostStatusBanner status={getPostStatus(post)} />

      {/* Title */}
      {post.title && (
        <MentionText style={styles.title}>{post.title}</MentionText>
      )}

      {/* Body — mensagem passou a ser opcional em Vendas (ver publish.tsx) */}
      {!!post.content && (
        <MentionText style={styles.body} numberOfLines={4}>{post.content}</MentionText>
      )}

      {/* Enquete */}
      {post.poll && <PollBlock poll={post.poll} postId={post.id} />}

      {/* Campos específicos por categoria */}
      <PostDetails post={post} styles={styles} Colors={Colors} />

      {/* Presença ("Quero ir" / "Vou") */}
      <EventAttendance
        key={`${post.id}:${post.myAttendance}:${post.goingCount}:${post.interestedCount}`}
        post={post}
        spaced={!!post.media?.length}
      />

      {/* Fotos */}
      {!!post.media?.length && (
        <PostMediaGallery
          media={post.media}
          post={post}
          onLikeChange={(nextLiked, nextCount) => {
            setLiked(nextLiked);
            setLikesCount(nextCount);
          }}
        />
      )}

      {/* Citação (repost com comentário, estilo Twitter) */}
      {post.quotedComment ? (
        <SharedCommentPreview comment={post.quotedComment} />
      ) : post.quotedPost ? (
        <SharedPostPreview post={post.quotedPost} />
      ) : quotedAd ? (
        <SharedAdPreview ad={quotedAd} />
      ) : null}

      {/* Actions */}
      <View style={styles.actions}>
        <TouchableOpacity style={styles.actionBtn} onPress={toggleLike}>
          <LikeHeart liked={liked} size={18} />
          <Text style={[styles.actionCount, liked && { color: Colors.error }]}>
            {likesCount}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.actionBtn} onPress={openComments}>
          <Ionicons name="chatbubble-outline" size={17} color={Colors.textTertiary} />
          <Text style={styles.actionCount}>{post.commentsCount}</Text>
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
        </TouchableOpacity>

        <View
          style={styles.impressions}
          accessibilityLabel={t('post.impressions', { count: post.impressionsCount ?? 0 })}
        >
          <Ionicons name="eye-outline" size={16} color={Colors.textTertiary} />
          <Text style={styles.actionCount}>{formatCompactNumber(post.impressionsCount ?? 0)}</Text>
        </View>
      </View>
    </>
  );

  return (
    <>
    <TouchableOpacity ref={cardRef} style={styles.row} onPress={onPress ?? openPost} activeOpacity={0.92} focusable={false}>
      {/* Important bar on the left edge */}
      {post.important && <View style={styles.importantBar} />}

      {/* Banner "fulano repostou" (estilo Twitter) — só aparece na timeline
          do perfil, quando este item veio de um repost simples alheio. */}
      {!!post.repostedBy && (
        <TouchableOpacity
          style={styles.repostBanner}
          onPress={() => router.push(profilePath(post.repostedBy!.username) as any)}
          activeOpacity={0.7}
          focusable={false}
        >
          <Ionicons name="repeat" size={13} color={Colors.textTertiary} />
          <Text style={styles.repostBannerText} numberOfLines={1}>
            {user && post.repostedBy.id === user.id
              ? t('post.repostedByYou')
              : t('post.repostedBy', { name: post.repostedBy.name })}
          </Text>
        </TouchableOpacity>
      )}

      <View style={[styles.contentRow, typesOpen && styles.raised]}>
      {/* Left col: avatar */}
      <TouchableOpacity style={styles.leftCol} onPress={goToAuthorOrPost} activeOpacity={0.8} focusable={false}>
        <View style={styles.avatarWrapper}>
          <Image source={{ uri: post.author.avatar }} style={styles.avatar} />
        </View>
      </TouchableOpacity>

      {/* Right col: everything else */}
      <View style={styles.rightCol}>
        {/* Author + meta row */}
        <View style={styles.topRow}>
          <View style={styles.authorMeta}>
            <TouchableOpacity onPress={goToAuthorOrPost} activeOpacity={0.7} focusable={false}>
              <Text style={styles.authorName} numberOfLines={1}>{post.author.name}</Text>
            </TouchableOpacity>
            {!!post.author.username && (
              <Text style={styles.authorUsername} numberOfLines={1}>@{post.author.username}</Text>
            )}
            {post.authorIsResident && <ResidentBadge compact={!isWide} neighborhood={post.neighborhood} />}
            <Text style={styles.dot}>·</Text>
            <HoverTime iso={post.createdAt} style={styles.time} />
            {!!post.distance && (
              <>
                <Text style={styles.dot}>·</Text>
                <Ionicons name="navigate-outline" size={11} color={Colors.textTertiary} />
                <Text style={styles.dist}>{post.distance}</Text>
              </>
            )}
          </View>
          <TouchableOpacity
            style={styles.iconBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            onPress={() => setMenuVisible(true)}
          >
            <Ionicons name="ellipsis-horizontal" size={18} color={Colors.textTertiary} />
          </TouchableOpacity>
        </View>

        {/* Category + important */}
        <View style={[styles.tagRow, typesOpen && styles.raised]}>
          <View style={[styles.catTag, { backgroundColor: catColor + '18' }]}>
            <Ionicons name={CATEGORY_ICONS[post.category] as any} size={10} color={catColor} />
            <Text style={[styles.catText, { color: catColor }]}>
              {t(`categories.${post.category}`)}
            </Text>
          </View>
          {/* Tipos do evento na mesma linha: "Tipo +N", com os demais
              pulando pra fora no hover/toque longo (mesmo do mapa). */}
          {post.category === 'evento' && !!post.eventTypes?.length && (
            <EventTypeBurst types={post.eventTypes} onPress={onPress ?? openPost} onOpenChange={setTypesOpen} compact />
          )}
          {post.important && (
            <View style={styles.importantTag}>
              <Ionicons name="alert-circle" size={10} color={Colors.error} />
              <Text style={styles.importantTagText}>{t('post.important')}</Text>
            </View>
          )}
        </View>

        {isWide && body}
      </View>
      </View>
      {!isWide && body}
    </TouchableOpacity>

    <ActionMenu
      visible={menuVisible}
      onClose={() => setMenuVisible(false)}
      options={
        isOwnPost
          ? [
              {
                key: 'delete',
                label: t('post.delete'),
                icon: 'trash-outline',
                destructive: true,
                onPress: () => setConfirmDeleteVisible(true),
              },
            ]
          : [
              {
                key: 'report',
                label: t('report.titles.post'),
                icon: 'flag-outline',
                destructive: true,
                onPress: () => setReportVisible(true),
              },
              {
                key: 'block',
                label: t('block.menuBlock', { username: post.author.username }),
                icon: 'ban-outline',
                destructive: true,
                onPress: () => setBlockVisible(true),
              },
            ]
      }
    />
    <BlockUserModal
      user={{ id: post.author.id, name: post.author.name, isBlocked: false }}
      visible={blockVisible}
      onClose={() => setBlockVisible(false)}
      onChange={(isBlocked) => {
        if (!isBlocked) return;
        if (onAuthorBlocked) onAuthorBlocked(post.author.id);
        else onDeleted?.(post.id);
      }}
    />
    <ActionMenu
      visible={repostMenuVisible}
      onClose={() => setRepostMenuVisible(false)}
      options={[
        {
          key: 'repost',
          label: reposted ? t('post.undoRepost') : t('post.repost'),
          icon: 'repeat-outline',
          onPress: toggleRepost,
        },
        {
          key: 'quote',
          label: t('post.quote'),
          icon: 'create-outline',
          onPress: quote,
        },
      ]}
    />
    <ReportModal
      visible={reportVisible}
      onClose={() => setReportVisible(false)}
      targetType="post"
      targetId={post.id}
    />
    <ConfirmModal
      visible={confirmDeleteVisible}
      title={t('post.deleteTitle')}
      message={t('post.deleteMessage')}
      confirmLabel={t('post.deleteConfirm')}
      destructive
      loading={deleting}
      onConfirm={doDelete}
      onClose={() => setConfirmDeleteVisible(false)}
    />
    </>
  );
}

function formatPrice(price: number): string {
  return price.toLocaleString(activeLocale(), { style: 'currency', currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function PostDetails({
  post,
  styles,
  Colors,
}: {
  post: Post;
  styles: ReturnType<typeof makeStyles>;
  Colors: Palette;
}) {
  const { t } = useT();
  const chips: ReactNode[] = [];

  if (post.category === 'venda') {
    if (post.productName) {
      chips.push(
        <View key="product" style={styles.detailChip}>
          <Ionicons name="cube-outline" size={12} color={Colors.primary} />
          <Text style={styles.detailChipText}>{post.productName}</Text>
        </View>,
      );
    }
    const priceLabel = post.priceNegotiable
      ? t('publish.sale.negotiable')
      : typeof post.price === 'number'
      ? formatPrice(post.price)
      : null;
    if (priceLabel) {
      chips.push(
        <View key="price" style={styles.priceChip}>
          <Ionicons name="pricetag" size={12} color={Colors.primary} />
          <Text style={styles.priceChipText}>{priceLabel}</Text>
        </View>,
      );
    }
  }

  if (post.category === 'recomendacao' && post.placeName) {
    chips.push(
      <View key="place" style={styles.detailChip}>
        <Ionicons name="storefront-outline" size={12} color={Colors.primary} />
        <Text style={styles.detailChipText}>{post.placeName}</Text>
      </View>,
    );
  }

  // Evento com local: local + dia + horário viram um bloco só (abaixo).
  const eventPlace = post.category === 'evento' && !!post.location;

  if (post.location && !eventPlace) {
    const hasCoords = post.latitude != null && post.longitude != null;
    chips.push(
      <TouchableOpacity
        key="loc"
        style={styles.detailChip}
        disabled={!hasCoords}
        activeOpacity={0.7}
        onPress={() =>
          router.push(
            `/(tabs)/map?focus=${post.id}&lat=${post.latitude}&lng=${post.longitude}` as any,
          )
        }
      >
        <Ionicons name="location-outline" size={12} color={Colors.textTertiary} />
        <Text style={styles.detailChipText}>{post.location}</Text>
      </TouchableOpacity>,
    );
  }

  // Evento: a agenda ganha uma linha própria (o "+N dias" expande a lista
  // de dias logo abaixo dela, sem desalinhar os chips vizinhos) — junto do
  // local, num bloco só, quando há local.
  const schedule = eventPlace ? (
    <View style={styles.eventPlaceRow}>
      <EventPlaceCard post={post} />
    </View>
  ) : post.category === 'evento' && post.eventDates?.length ? (
      <View style={styles.scheduleRow}>
        <EventSchedule post={post} variant="chip" />
      </View>
    ) : null;
  if (!schedule && chips.length === 0) return null;
  return (
    <>
      {schedule}
      {chips.length > 0 && <View style={styles.detailsRow}>{chips}</View>}
    </>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  row: {
    backgroundColor: Colors.surface,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 2,
    // 1 e não hairlineWidth: no Android de alta densidade o hairline vira
    // ~0,3dp e a divisão entre posts quase some (na web os dois dão 1px).
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    position: 'relative',
  },
  contentRow: { flexDirection: 'row' },
  repostBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginLeft: 60,
    marginBottom: 6,
  },
  repostBannerText: { fontSize: 12, color: Colors.textTertiary, fontWeight: '700' },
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

  /* Left column */
  leftCol: {
    width: 48,
    marginRight: 12,
    alignItems: 'center',
    // Sem isto, o item é esticado na vertical pelo contentRow e transforma
    // toda a faixa à esquerda do conteúdo em um link invisível para o perfil.
    alignSelf: 'flex-start',
  },
  avatarWrapper: { position: 'relative' },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },

  /* Right column */
  rightCol: { flex: 1, minWidth: 0 },

  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  authorMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flex: 1,
    minWidth: 0,
    flexWrap: 'nowrap',
  },
  authorName: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.text,
    flexShrink: 1,
  },
  authorUsername: { fontSize: 13, color: Colors.textTertiary, fontWeight: '500', flexShrink: 1 },
  dot: { fontSize: 13, color: Colors.textTertiary },
  time: { fontSize: 13, color: Colors.textTertiary },
  dist: { fontSize: 13, color: Colors.textTertiary },

  tagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  catTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  catText: { fontSize: 11, fontWeight: '700' },
  importantTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: Colors.error + '15',
  },
  importantTagText: { fontSize: 11, fontWeight: '700', color: Colors.error },

  title: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.text,
    marginBottom: 4,
    letterSpacing: -0.2,
    lineHeight: 20,
  },
  body: {
    fontSize: 14,
    color: Colors.text,
    lineHeight: 20,
    marginBottom: 10,
  },

  scheduleRow: { marginBottom: 12 },
  eventPlaceRow: { marginBottom: 10 },
  detailsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
  },
  detailChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: Colors.borderLight,
    maxWidth: '100%',
  },
  detailChipText: {
    fontSize: 12,
    color: Colors.textSecondary,
    fontWeight: '600',
    flexShrink: 1,
  },
  priceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: Colors.primaryFaint,
  },
  priceChipText: {
    fontSize: 13,
    color: Colors.primary,
    fontWeight: '800',
  },

  raised: { zIndex: 20 },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
    marginLeft: -6,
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
  impressions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 6,
    marginLeft: 'auto',
  },
  actionCount: {
    fontSize: 13,
    color: Colors.textTertiary,
    fontWeight: '500',
  },
  iconBtn: {
    padding: 6,
    borderRadius: 14,
  },
});
