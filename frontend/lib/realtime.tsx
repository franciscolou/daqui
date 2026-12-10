import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { RECONNECT_DELAY_MS, TYPING_INDICATOR_TTL_MS, TYPING_PING_INTERVAL_MS } from '../constants/config';
import { api, getRealtimeUrl, triggerForceLogout } from './api';
import { useAuth } from './auth';

interface TypingPayload {
  type: 'typing';
  typing_dm: number[];
  typing_groups: Record<string, number[]>;
}

interface RealtimeSyncPayload {
  type?: 'summary';
  unread_messages: number;
  unread_notifications: number;
  new_message_senders: number[];
  new_group_message_groups: number[];
  has_new_notification: boolean;
  // Leitura feita em outro dispositivo do mesmo usuário.
  notifications_read?: boolean;
  messages_read?: boolean;
  // Mensagem que eu mandei foi entregue/lida do outro lado (✓/✓✓).
  messages_status?: boolean;
  typing_dm: number[];
  typing_groups: Record<string, number[]>;
}

interface ForcedLogoutPayload {
  forced_logout: true;
  reason: string | null;
}

type MessageListener = (senderIds: string[], groupIds: string[]) => void;
type NotificationListener = () => void;
type ReadListener = () => void;

interface RealtimeState {
  unreadMessages: number;
  unreadNotifications: number;
  subscribeMessages: (cb: MessageListener) => () => void;
  subscribeNotifications: (cb: NotificationListener) => () => void;
  // Algo foi marcado como lido em outro dispositivo deste usuário — as telas
  // atualizam o estado de leitura local (badges já vêm no próprio resumo).
  subscribeNotificationsRead: (cb: ReadListener) => () => void;
  subscribeMessagesRead: (cb: ReadListener) => () => void;
  // Uma mensagem minha mudou de status (entregue/lida) — a conversa aberta
  // recarrega pra atualizar os indicadores.
  subscribeMessageStatus: (cb: ReadListener) => () => void;
  // Busca a contagem real no servidor — usado logo após abrir/atualizar uma
  // conversa (que já marca como lida no back) pra não esperar o próximo tick
  // do websocket (~2s) só pra sumir o indicador.
  refreshUnreadCounts: () => void;
  // "Digitando": quem está digitando pra mim agora numa DM (ids de usuário),
  // e por grupo (id do grupo → ids de quem está digitando nele).
  typingDmUserIds: Set<string>;
  typingGroupUserIds: (groupId: string) => string[];
  // Avisa o servidor que eu estou digitando (com debounce simples — só
  // reenvia se já fez um tempo desde o último aviso pra essa conversa).
  pingTyping: (target: { kind: 'dm' | 'group'; id: string }) => void;
}

const RealtimeContext = createContext<RealtimeState | null>(null);

export function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const { signedIn } = useAuth();
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [typingDmUserIds, setTypingDmUserIds] = useState<Set<string>>(new Set());
  const [typingGroups, setTypingGroups] = useState<Record<string, string[]>>({});
  const messageListeners = useRef(new Set<MessageListener>());
  const notificationListeners = useRef(new Set<NotificationListener>());
  const notificationsReadListeners = useRef(new Set<ReadListener>());
  const messagesReadListeners = useRef(new Set<ReadListener>());
  const messageStatusListeners = useRef(new Set<ReadListener>());
  const lastTypingPingRef = useRef(new Map<string, number>());
  // "Digitando" com expiração local: chave `dm:<userId>` ou `g:<groupId>:<userId>`
  // → instante em que o balão some se nenhum aviso novo chegar.
  const typingExpiryRef = useRef(new Map<string, number>());
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Recalcula o estado exposto a partir do mapa de expiração, descartando o
  // que venceu, e agenda o próximo recálculo pra quando o próximo vencer.
  const publishTyping = useCallback(() => {
    const now = Date.now();
    const dm = new Set<string>();
    const groups: Record<string, string[]> = {};
    let next = Infinity;
    for (const [key, expiresAt] of typingExpiryRef.current) {
      if (expiresAt <= now) {
        typingExpiryRef.current.delete(key);
        continue;
      }
      next = Math.min(next, expiresAt);
      const parts = key.split(':');
      if (parts[0] === 'dm') dm.add(parts[1]);
      else (groups[parts[1]] ??= []).push(parts[2]);
    }
    setTypingDmUserIds(dm);
    setTypingGroups(groups);
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current =
      next === Infinity ? null : setTimeout(publishTyping, next - now);
  }, []);

  // Cada frame do servidor é a foto atual de quem está digitando: renova a
  // expiração de quem aparece e remove quem sumiu.
  const applyTyping = useCallback(
    (typingDm: number[], typingGroupsIn: Record<string, number[]>) => {
      const expiresAt = Date.now() + TYPING_INDICATOR_TTL_MS;
      const next = new Map<string, number>();
      for (const id of typingDm) next.set(`dm:${id}`, expiresAt);
      for (const [gid, ids] of Object.entries(typingGroupsIn)) {
        for (const id of ids) next.set(`g:${gid}:${id}`, expiresAt);
      }
      typingExpiryRef.current = next;
      publishTyping();
    },
    [publishTyping],
  );

  const refreshUnreadCounts = useCallback(() => {
    if (!signedIn) return;
    api.getUnreadMessagesCount().then(setUnreadMessages).catch(() => {});
    api.getUnreadNotificationsCount().then(setUnreadNotifications).catch(() => {});
  }, [signedIn]);

  useEffect(() => {
    if (!signedIn) {
      setUnreadMessages(0);
      setUnreadNotifications(0);
      applyTyping([], {});
      return;
    }

    let stopped = false;
    let socket: WebSocket | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    refreshUnreadCounts();

    const connect = () => {
      if (stopped) return;
      const url = getRealtimeUrl();
      if (!url) return;

      socket = new WebSocket(url);

      socket.onmessage = (event) => {
        let data: RealtimeSyncPayload | TypingPayload | ForcedLogoutPayload;
        try {
          data = JSON.parse(event.data);
        } catch {
          return;
        }
        if ('forced_logout' in data) {
          triggerForceLogout(
            data.reason ?? 'Sua conta foi suspensa. Entre em contato com o suporte para mais informações.',
          );
          socket?.close();
          return;
        }
        // Frame leve (só "digitando", sem tocar no banco do servidor) — não
        // traz contadores, então não mexe neles.
        if (data.type === 'typing') {
          applyTyping(data.typing_dm ?? [], data.typing_groups ?? {});
          return;
        }
        setUnreadMessages(data.unread_messages ?? 0);
        setUnreadNotifications(data.unread_notifications ?? 0);
        applyTyping(data.typing_dm ?? [], data.typing_groups ?? {});
        if (data.notifications_read) notificationsReadListeners.current.forEach((cb) => cb());
        if (data.messages_read) messagesReadListeners.current.forEach((cb) => cb());
        if (data.messages_status) messageStatusListeners.current.forEach((cb) => cb());

        if (data.new_message_senders?.length || data.new_group_message_groups?.length) {
          const senderIds = (data.new_message_senders ?? []).map(String);
          const groupIds = (data.new_group_message_groups ?? []).map(String);
          messageListeners.current.forEach((cb) => cb(senderIds, groupIds));
        }
        if (data.has_new_notification) {
          notificationListeners.current.forEach((cb) => cb());
        }
      };

      socket.onclose = () => {
        if (!stopped) retryTimer = setTimeout(connect, RECONNECT_DELAY_MS);
      };
      socket.onerror = () => socket?.close();
    };

    connect();

    return () => {
      stopped = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      socket?.close();
    };
  }, [signedIn, refreshUnreadCounts, applyTyping]);

  const subscribeMessages = useCallback((cb: MessageListener) => {
    messageListeners.current.add(cb);
    return () => messageListeners.current.delete(cb);
  }, []);

  const subscribeNotifications = useCallback((cb: NotificationListener) => {
    notificationListeners.current.add(cb);
    return () => notificationListeners.current.delete(cb);
  }, []);

  const subscribeNotificationsRead = useCallback((cb: ReadListener) => {
    notificationsReadListeners.current.add(cb);
    return () => notificationsReadListeners.current.delete(cb);
  }, []);

  const subscribeMessagesRead = useCallback((cb: ReadListener) => {
    messagesReadListeners.current.add(cb);
    return () => messagesReadListeners.current.delete(cb);
  }, []);

  const subscribeMessageStatus = useCallback((cb: ReadListener) => {
    messageStatusListeners.current.add(cb);
    return () => messageStatusListeners.current.delete(cb);
  }, []);

  const typingGroupUserIds = useCallback(
    (groupId: string) => typingGroups[groupId] ?? [],
    [typingGroups],
  );

  // Debounce simples: só reenvia o aviso pra mesma conversa a cada
  // TYPING_PING_INTERVAL_MS (menor que o TTL — reavisar antes disso mantém o
  // indicador "vivo" enquanto o usuário continua digitando, sem virar um POST
  // por tecla).
  const pingTyping = useCallback((target: { kind: 'dm' | 'group'; id: string }) => {
    const key = `${target.kind}:${target.id}`;
    const now = Date.now();
    const last = lastTypingPingRef.current.get(key) ?? 0;
    if (now - last < TYPING_PING_INTERVAL_MS) return;
    lastTypingPingRef.current.set(key, now);
    api.pingTyping(target.kind, target.id).catch(() => {});
  }, []);

  const value = useMemo<RealtimeState>(
    () => ({
      unreadMessages,
      unreadNotifications,
      subscribeMessages,
      subscribeNotifications,
      subscribeNotificationsRead,
      subscribeMessagesRead,
      subscribeMessageStatus,
      refreshUnreadCounts,
      typingDmUserIds,
      typingGroupUserIds,
      pingTyping,
    }),
    [
      unreadMessages,
      unreadNotifications,
      subscribeMessages,
      subscribeNotifications,
      subscribeNotificationsRead,
      subscribeMessagesRead,
      subscribeMessageStatus,
      refreshUnreadCounts,
      typingDmUserIds,
      typingGroupUserIds,
      pingTyping,
    ],
  );

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export function useRealtime(): RealtimeState {
  const ctx = useContext(RealtimeContext);
  if (!ctx) throw new Error('useRealtime deve ser usado dentro de RealtimeProvider');
  return ctx;
}
