import { router, Tabs, usePathname } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, View, StyleSheet, TouchableOpacity, Pressable, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeyboardHeight } from '../../lib/keyboardInset';
import { useTabBarHidden } from '../../lib/immersive';
import { requestNewConversation, useTabFabHidden } from '../../lib/tabFab';
import { Palette } from '../../constants/Colors';
import { DESKTOP_BREAKPOINT } from '../../constants/config';
import { trackClick } from '../../lib/analytics';
import { useT } from '../../lib/i18n';
import { useRealtime } from '../../lib/realtime';
import { useScrollToTop } from '../../lib/scrollToTop';
import { useTheme, useThemedStyles } from '../../lib/theme';
import type { ComponentProps } from 'react';

type BottomTabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

// Ordem da barra inferior (mobile), da esquerda para a direita — o mapa no
// centro. 'perfil' fica de fora de propósito (acessível pelo avatar/menu), e
// "novo post" não é aba: é o botão redondo flutuante logo acima da barra, à
// direita (PublishFab, no TabsLayout).
const TAB_ITEMS = [
  { name: 'index', labelKey: 'nav.home', icon: 'home-outline', iconActive: 'home' },
  { name: 'search', labelKey: 'nav.search', icon: 'search-outline', iconActive: 'search' },
  { name: 'map', labelKey: 'nav.map', icon: 'map-outline', iconActive: 'map' },
  { name: 'notifications', labelKey: 'nav.notifications', icon: 'notifications-outline', iconActive: 'notifications' },
  { name: 'messages', labelKey: 'nav.messages', icon: 'chatbubbles-outline', iconActive: 'chatbubbles' },
] as const;

function CustomTabBar({
  state,
  navigation,
  onTabChange,
  onHeight,
}: BottomTabBarProps & { onTabChange: () => void; onHeight: (height: number) => void }) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { unreadMessages, unreadNotifications } = useRealtime();
  const { trigger } = useScrollToTop();
  const { t } = useT();
  const keyboardHeight = useKeyboardHeight();
  const immersive = useTabBarHidden();

  // Teclado aberto (Android): a barra subiria junto com o recuo do
  // KeyboardInset e roubaria espaço do campo — some até ele fechar. Tela
  // imersiva (mapa em tela cheia, lib/immersive.ts) também esconde.
  if (width >= DESKTOP_BREAKPOINT || keyboardHeight > 0 || immersive) return null;

  const activeName = state.routes[state.index]?.name;

  const go = (name: string) => {
    const route = state.routes.find((r: { name: string; key: string }) => r.name === name);
    if (!route) return;
    const event = navigation.emit({
      type: 'tabPress',
      target: route.key,
      canPreventDefault: true,
    });
    if (event.defaultPrevented) return;
    if (activeName !== name) {
      trackClick(`tab_${name}`);
      onTabChange();
      navigation.navigate(name);
    } else {
      trigger(name);
    }
  };

  return (
    <View
      style={[styles.tabBarContainer, { paddingBottom: 10 + insets.bottom }]}
      onLayout={(e) => onHeight(e.nativeEvent.layout.height)}
    >
      <View style={styles.tabBar}>
        {/* tabIndex={-1} (via cast — RNW aceita, o tipo do RN não declara) tira os
            botões desta barra da regra de hover global (lib/globalStyles.web.ts
            aplica hover a todo div[tabindex="0"]); o hover redondo por item abaixo
            é local (`hovered` do Pressable). */}
        {TAB_ITEMS.map((tabItem) => {
          const isFocused = activeName === tabItem.name;

          const showDot =
            (tabItem.name === 'messages' && unreadMessages > 0) ||
            (tabItem.name === 'notifications' && unreadNotifications > 0);
          const label = tabItem.labelKey ? t(tabItem.labelKey) : '';

          return (
            <Pressable
              key={tabItem.name}
              onPress={() => go(tabItem.name)}
              style={styles.tabItem}
              accessibilityRole="button"
              accessibilityLabel={label}
              {...({ tabIndex: -1 } as any)}
            >
              {({ hovered }: { hovered?: boolean }) => (
                <View style={[styles.tabIconWrapper, hovered && styles.tabIconWrapperHover]}>
                  <Ionicons
                    name={(isFocused ? tabItem.iconActive : tabItem.icon) as any}
                    size={24}
                    color={isFocused ? Colors.primary : Colors.textTertiary}
                  />
                  {showDot && <View style={styles.tabDot} />}
                </View>
              )}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default function TabsLayout() {
  const { width } = useWindowDimensions();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [animateTabChange, setAnimateTabChange] = useState(false);
  const enableTabAnimation = useCallback(() => setAnimateTabChange(true), []);
  const disableTabAnimation = useCallback(() => setAnimateTabChange(false), []);
  const isMobile = width < DESKTOP_BREAKPOINT;
  // "Novo post" flutua logo acima da barra (que ele não cobre): precisa da
  // altura dela, e some quando ela some (teclado, tela imersiva) e na
  // própria tela de publicar.
  const [barHeight, setBarHeight] = useState(0);
  const pathname = usePathname();
  const keyboardHeight = useKeyboardHeight();
  const immersive = useTabBarHidden();
  const fabHidden = useTabFabHidden();
  // Só nas telas principais da barra; em Mensagens vira "nova conversa".
  const fabScreen = FAB_SCREENS.includes(pathname);
  const showFab = isMobile && barHeight > 0 && keyboardHeight === 0 && !immersive && !fabHidden && fabScreen;

  return (
    <View style={[styles.navigatorBackground, { backgroundColor: Colors.surface }]}>
      <Tabs
        tabBar={(props) => <CustomTabBar {...props} onTabChange={enableTabAnimation} onHeight={setBarHeight} />}
        screenListeners={{ transitionEnd: disableTabAnimation }}
        screenOptions={{
          headerShown: false,
          // Expo Router's shift preset uses the tab order to choose the most
          // natural side: forward tabs enter from the right, reverse tabs from
          // the left. It also moves/fades the outgoing scene in the opposite
          // direction. Keep it exclusive to mobile bottom-bar selections.
          animation: isMobile && animateTabChange ? 'shift' : 'none',
          transitionSpec: isMobile && animateTabChange
            ? { animation: 'timing', config: { duration: 170 } }
            : { animation: 'timing', config: { duration: 0 } },
        }}
      >
        <Tabs.Screen name="index" />
        <Tabs.Screen name="search" />
        <Tabs.Screen name="map" />
        <Tabs.Screen name="notifications" />
        <Tabs.Screen name="messages" />
        <Tabs.Screen name="publish" options={{ href: null }} />
        <Tabs.Screen name="profile" options={{ href: null }} />
      </Tabs>
      {showFab && <PublishFab bottom={barHeight + 14} chat={pathname === '/messages'} />}
    </View>
  );
}

// Rotas das abas da barra inferior em que o botão flutuante aparece.
const FAB_SCREENS = ['/', '/search', '/map', '/notifications', '/messages'];

// Botão redondo com o gradiente da marca, à direita, logo acima da barra
// inferior (mobile): "novo post" nas abas, "nova conversa" em Mensagens — o
// "+" gira e some enquanto o balão com o "+" no canto surge (e vice-versa).
function PublishFab({ bottom, chat }: { bottom: number; chat: boolean }) {
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { t } = useT();
  const morph = useRef(new Animated.Value(chat ? 1 : 0)).current;
  useEffect(() => {
    Animated.spring(morph, { toValue: chat ? 1 : 0, useNativeDriver: true, speed: 18, bounciness: 6 }).start();
  }, [chat, morph]);
  const postStyle = {
    opacity: morph.interpolate({ inputRange: [0, 0.5], outputRange: [1, 0], extrapolate: 'clamp' }),
    transform: [
      { rotate: morph.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '90deg'] }) },
      { scale: morph.interpolate({ inputRange: [0, 1], outputRange: [1, 0.4] }) },
    ],
  };
  const chatStyle = {
    opacity: morph.interpolate({ inputRange: [0.5, 1], outputRange: [0, 1], extrapolate: 'clamp' }),
    transform: [
      { rotate: morph.interpolate({ inputRange: [0, 1], outputRange: ['-90deg', '0deg'] }) },
      { scale: morph.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) },
    ],
  };
  return (
    <TouchableOpacity
      style={[styles.fab, { bottom }]}
      onPress={() => {
        if (chat) {
          trackClick('fab_new_conversation');
          requestNewConversation();
          return;
        }
        trackClick('tab_publish');
        router.navigate('/publish');
      }}
      activeOpacity={0.85}
      accessibilityLabel={chat ? t('messages.newConversation') : t('nav.newPost')}
      {...({ tabIndex: -1 } as any)}
    >
      <LinearGradient colors={Colors.gradient.primary} style={styles.fabInner} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>
        <Animated.View style={[styles.fabIcon, postStyle]}>
          <Ionicons name="add" size={26} color="#fff" />
        </Animated.View>
        <Animated.View style={[styles.fabIcon, chatStyle]}>
          <View>
            <Ionicons name="chatbubble" size={21} color="#fff" />
            <View style={[styles.fabBadge, { borderColor: Colors.primaryDark }]}>
              <Ionicons name="add" size={11} color={Colors.primary} />
            </View>
          </View>
        </Animated.View>
      </LinearGradient>
    </TouchableOpacity>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  navigatorBackground: {
    flex: 1,
  },
  tabBarContainer: {
    backgroundColor: Colors.surface,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingTop: 10,
    ...Colors.shadow.lg,
  },
  tabBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 4,
  },
  tabIconWrapper: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  tabIconWrapperHover: {
    backgroundColor: Colors.borderLight,
  },
  tabDot: {
    position: 'absolute',
    top: 4,
    right: 6,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.error,
    borderWidth: 1.5,
    borderColor: Colors.surface,
  },
  fab: {
    position: 'absolute',
    right: 16,
    width: 50,
    height: 50,
    borderRadius: 25,
    ...Colors.shadow.lg,
  },
  fabInner: {
    flex: 1,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fabIcon: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  // "+" no canto de baixo do balão.
  fabBadge: {
    position: 'absolute',
    right: -6,
    bottom: -4,
    width: 15,
    height: 15,
    borderRadius: 8,
    borderWidth: 1.5,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
