import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Palette } from '../../constants/Colors';
import { DESKTOP_BREAKPOINT } from '../../constants/config';
import { Post, PostCategory, User, postListKey } from '../../data/mock';
import { api } from '../../lib/api';
import { Ad, adsApi } from '../../lib/adsApi';
import { useAuth } from '../../lib/auth';
import { goBack } from '../../lib/navigation';
import { useTheme, useThemedStyles } from '../../lib/theme';
import PostCard from '../../components/PostCard';
import AdPostCard from '../../components/AdPostCard';
import FeedLayout from '../../components/FeedLayout';
import ProfileHeader from '../../components/ProfileHeader';
import ProfileCategoryFilter, { effectiveProfileCategory } from '../../components/ProfileCategoryFilter';
import ActionMenu from '../../components/ActionMenu';
import ReportModal from '../../components/ReportModal';
import BlockUserModal from '../../components/BlockUserModal';
import { useT } from '../../lib/i18n';
import { ProfileSkeleton } from '../../components/Skeleton';
import NotFoundScreen from '../+not-found';
import { parseHandle } from '../../lib/routes';

const normalizeSearch = (value: string) =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').trim();

// `/@username` — sem o `@` o segmento não é perfil (ver lib/routes.ts).
export default function ProfileRoute() {
  const { handle } = useLocalSearchParams<{ handle: string }>();
  const username = parseHandle(handle);
  return username ? <UserScreen username={username} /> : <NotFoundScreen />;
}

function UserScreen({ username }: { username: string }) {
  const { t } = useT();
  const { width } = useWindowDimensions();
  const isWide = width >= DESKTOP_BREAKPOINT;
  const { user: me } = useAuth();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);

  const [user, setUser] = useState<User | null>(null);
  const [userPosts, setUserPosts] = useState<Post[]>([]);
  // Posts de campanhas de anúncio expiradas vinculadas a esta conta — depois
  // de expirar, deixam de ser impulsionadas e "assentam" na timeline como
  // post normal (ver AdPostCard `sponsored={false}` abaixo).
  const [linkedAds, setLinkedAds] = useState<Ad[]>([]);
  const [loading, setLoading] = useState(true);
  const [menuVisible, setMenuVisible] = useState(false);
  const [reportVisible, setReportVisible] = useState(false);
  const [blockVisible, setBlockVisible] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [category, setCategory] = useState<PostCategory | null>(null);

  const isMe = !!me && me.username === username;

  const handlePostDeleted = useCallback((postId: string) => {
    setUserPosts((prev) => prev.filter((p) => p.id !== postId));
  }, []);
  // Bloqueou pelo "..." de um post: se é o dono do perfil, a timeline vira o
  // aviso de bloqueio; se é o autor de um repost, só os posts dele somem.
  const handleAuthorBlocked = useCallback((authorId: string) => {
    setUser((u) => (u && u.id === authorId ? { ...u, isBlocked: true } : u));
    setUserPosts((prev) => prev.filter((p) => p.author.id !== authorId));
  }, []);

  const timelineItems = useMemo(() => {
    const items: {
      key: string;
      date: string;
      searchText: string;
      category: PostCategory | null;
      node: React.ReactNode;
    }[] = [
      ...userPosts.map((post) => ({
        key: postListKey(post),
        date: post.createdAt,
        searchText: [post.title, post.content, post.location, post.category].filter(Boolean).join(' '),
        category: post.category,
        node: <PostCard key={postListKey(post)} post={post} onDeleted={handlePostDeleted} onAuthorBlocked={handleAuthorBlocked} />,
      })),
      ...linkedAds.map((ad) => ({
        key: `ad-${ad.id}`,
        date: ad.createdAt ?? '',
        searchText: [ad.title, ad.content].filter(Boolean).join(' '),
        // Anúncio assentado não tem categoria: só aparece em "Todos".
        category: null,
        node: (
          <AdPostCard
            key={`ad-${ad.id}`}
            ad={ad}
            viewerId={me?.id}
            viewerUserId={me?.id}
            sponsored={false}
          />
        ),
      })),
    ];
    return items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [userPosts, linkedAds, me?.id, handlePostDeleted, handleAuthorBlocked]);

  const activeCategory = effectiveProfileCategory(userPosts, category);

  const visibleTimelineItems = useMemo(() => {
    const query = normalizeSearch(searchQuery);
    return timelineItems.filter(
      (item) =>
        (!activeCategory || item.category === activeCategory) &&
        (!query || normalizeSearch(item.searchText).includes(query)),
    );
  }, [timelineItems, searchQuery, activeCategory]);

  const load = useCallback(async () => {
    if (!username) return;
    setLoading(true);
    try {
      // Resolve username → usuário (com id numérico interno) antes de buscar
      // os posts/anúncios vinculados, que ainda usam o id interno.
      const u = await api.getUserByUsername(username);
      const [posts, ads] = await Promise.all([
        api.getUserPosts(u.id).catch(() => [] as Post[]),
        adsApi.getLinkedPosts(u.id, me?.id).catch(() => [] as Ad[]),
      ]);
      setUser(u);
      setUserPosts(posts);
      setLinkedAds(ads);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [username, me?.id]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return (
      <FeedLayout showMobileMenu={isMe}>
        <ProfileSkeleton />
      </FeedLayout>
    );
  }

  if (!user) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <View style={styles.notFound}>
          <Ionicons name="person-outline" size={48} color={Colors.textTertiary} />
          <Text style={styles.notFoundText}>{t('profile.userNotFound')}</Text>
          <TouchableOpacity onPress={() => goBack('/')} style={styles.backBtnCenter}>
            <Text style={styles.backBtnCenterText}>{t('common.back')}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const content = (
    <>
      <ProfileHeader
        user={user}
        isWide={isWide}
        onBack={() => goBack('/')}
        onMenu={!isMe ? () => setMenuVisible(true) : undefined}
        onSearchChange={!user.locked && !user.isBlocked ? setSearchQuery : undefined}
        actions={
          !user.locked && !user.isBlocked ? (
            isMe ? (
              <TouchableOpacity
                style={[styles.actionBtn, styles.actionBtnEdit]}
                onPress={() => router.push('/settings' as any)}
                activeOpacity={0.85}
              >
                <Ionicons name="settings-outline" size={16} color={Colors.text} />
                <Text style={styles.actionBtnEditText}>{t('profile.edit')}</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={[styles.actionBtn, styles.actionBtnPrimary]}
                activeOpacity={0.85}
                onPress={() => router.push(`/messages/${user.username}` as any)}
              >
                <Ionicons name="chatbubble-outline" size={16} color="#fff" />
                <Text style={styles.actionBtnPrimaryText}>{t('profile.sendMessage')}</Text>
              </TouchableOpacity>
            )
          ) : undefined
        }
      />

      {user.isBlocked ? (
        /* Bloqueado por quem vê: nada da timeline, só o aviso + desfazer. */
        <View style={styles.lockedCard}>
          <View style={styles.lockedIcon}>
            <Ionicons name="ban-outline" size={24} color={Colors.textSecondary} />
          </View>
          <Text style={styles.lockedTitle}>{t('block.profileTitle')}</Text>
          <Text style={styles.lockedDesc}>{t('block.profileDesc', { name: user.name })}</Text>
          <TouchableOpacity
            style={[styles.lockedMessageBtn, { marginTop: 16 }]}
            activeOpacity={0.85}
            onPress={() => setBlockVisible(true)}
          >
            <Text style={styles.lockedMessageBtnText}>{t('block.unblock')}</Text>
          </TouchableOpacity>
        </View>
      ) : user.locked ? (
        /* Perfil bloqueado: de outro bairro. Só nome, @username, foto e nº de
           posts — mas ainda é possível iniciar uma conversa. */
        <View style={styles.lockedCard}>
          <View style={styles.lockedIcon}>
            <Ionicons name="lock-closed" size={24} color={Colors.textSecondary} />
          </View>
          <Text style={styles.lockedTitle}>{t('profile.lockedTitle')}</Text>
          <Text style={styles.lockedDesc}>
            {t('profile.lockedDesc')}
          </Text>
          <br/>
          {!isMe && (
            <TouchableOpacity
              style={styles.lockedMessageBtn}
              activeOpacity={0.85}
              onPress={() => router.push(`/messages/${user.username}` as any)}
            >
              <Ionicons name="chatbubble-outline" size={16} color="#fff" />
              <Text style={styles.lockedMessageBtnText}>{t('profile.sendMessage')}</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : (
        <>
          {/* Posts — timeline */}
          <View style={styles.timelineSection}>
            <Text style={styles.timelineTitle}>
              {isMe ? t('profile.myPosts') : t('profile.posts')}
            </Text>
            <ProfileCategoryFilter posts={userPosts} selected={activeCategory} onChange={setCategory} />
            {visibleTimelineItems.length === 0 ? (
              <View style={styles.noPosts}>
                <Ionicons
                  name={searchQuery || activeCategory ? 'search-outline' : 'document-text-outline'}
                  size={32}
                  color={Colors.textTertiary}
                />
                <Text style={styles.noPostsText}>
                  {searchQuery || activeCategory ? t('profile.noSearchResults') : t('profile.noPosts')}
                </Text>
              </View>
            ) : (
              visibleTimelineItems.map((item) => item.node)
            )}
          </View>
        </>
      )}

      <View style={{ height: 24 }} />
    </>
  );

  return (
    <>
      <FeedLayout showMobileMenu={isMe}>
        <ScrollView
          contentContainerStyle={{ paddingBottom: 24 }}
          showsVerticalScrollIndicator={false}
        >
          {content}
        </ScrollView>
      </FeedLayout>

      <ActionMenu
        visible={menuVisible}
        onClose={() => setMenuVisible(false)}
        options={[
          {
            key: 'block',
            label: t(user.isBlocked ? 'block.menuUnblock' : 'block.menuBlock', { username: user.username }),
            icon: user.isBlocked ? 'checkmark-circle-outline' : 'ban-outline',
            destructive: !user.isBlocked,
            onPress: () => setBlockVisible(true),
          },
          {
            key: 'report',
            label: t('report.titles.user'),
            icon: 'flag-outline',
            destructive: true,
            onPress: () => setReportVisible(true),
          },
        ]}
      />
      <BlockUserModal
        user={user}
        visible={blockVisible}
        onClose={() => setBlockVisible(false)}
        // Bloqueado: a timeline some (ramo isBlocked acima). Desbloqueado: o
        // backend volta a entregar os posts — busca de novo, sem skeleton.
        onChange={(isBlocked) => {
          setUser((u) => (u ? { ...u, isBlocked } : u));
          if (!isBlocked) api.getUserPosts(user.id).then(setUserPosts).catch(() => {});
        }}
      />
      <ReportModal
        visible={reportVisible}
        onClose={() => setReportVisible(false)}
        targetType="user"
        targetId={user.id}
      />
    </>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },

  notFound: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  notFoundText: { fontSize: 16, color: Colors.textSecondary },
  backBtnCenter: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    backgroundColor: Colors.primaryFaint,
    borderRadius: 10,
  },
  backBtnCenterText: { color: Colors.primary, fontWeight: '700' },

  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 20,
    ...Colors.shadow.sm,
  },
  actionBtnPrimary: {
    backgroundColor: Colors.primary,
  },
  actionBtnPrimaryText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  actionBtnEdit: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  actionBtnEditText: { color: Colors.text, fontWeight: '700', fontSize: 15 },


  timelineSection: {
    marginTop: 20,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
  },
  timelineTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: Colors.text,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 10,
  },
  noPosts: { alignItems: 'center', gap: 8, paddingVertical: 32 },
  noPostsText: { fontSize: 14, color: Colors.textTertiary },

  lockedCard: {
    alignItems: 'center',
    marginHorizontal: 16,
    marginTop: 20,
    paddingVertical: 28,
    paddingHorizontal: 20,
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    ...Colors.shadow.sm,
  },
  lockedIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  lockedTitle: { fontSize: 17, fontWeight: '800', color: Colors.text, marginBottom: 6 },
  lockedDesc: {
    fontSize: 14,
    color: Colors.textSecondary,
    textAlign: 'center',
    lineHeight: 21,
  },
  lockedMessageBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    alignSelf: 'stretch',
    margin: "auto",
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 14,
    backgroundColor: Colors.primary,
    width: '35%'
  },
  lockedMessageBtnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
});
