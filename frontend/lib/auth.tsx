import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { router } from 'expo-router';
import InfoModal from '../components/InfoModal';
import { api, loadToken, setForceLogoutHandler, setToken, GoogleAuthResult, LoginResult } from './api';
import { disableAnalytics, enableAnalytics } from './analytics';
import { disablePresence, enablePresence } from './presence';
import { resetPostImpressions } from './postImpressions';
import { registerPushToken, unregisterPushToken } from './push';
import { User } from '../data/mock';

interface AuthState {
  user: User | null;
  loading: boolean;
  signedIn: boolean;
  // Retorna { status: 'ok' } quando a sessão foi criada, { status: '2fa' }
  // quando falta o código do segundo fator, ou { status: 'verify' } quando o
  // e-mail ainda não foi confirmado (os dois últimos completam com o ticket
  // devolvido, via verifyLogin2fa ou verifyEmailCode).
  login: (email: string, password: string) => Promise<LoginResult>;
  verifyLogin2fa: (ticket: string, code: string) => Promise<void>;
  // Cadastro não loga direto: devolve o ticket da verificação de e-mail
  // pendente (completar com verifyEmailCode).
  signup: (payload: {
    name: string;
    username: string;
    email: string;
    password: string;
    accountType?: 'personal' | 'business';
    cnpj?: string;
  }) => Promise<string>;
  verifyEmailCode: (ticket: string, code: string) => Promise<void>;
  resendVerification: (ticket: string) => Promise<string>;
  // "Entrar com Google": 'ok' já loga (mesmo efeito de login/verifyEmailCode);
  // 'needs_username' devolve o ticket que completa em completeGoogleSignup.
  loginWithGoogle: (idToken: string) => Promise<GoogleAuthResult>;
  completeGoogleSignup: (ticket: string, username: string, name: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [sessionEndedMessage, setSessionEndedMessage] = useState<string | null>(null);
  const forceLoggingOut = useRef(false);

  const showPendingNotice = useCallback((u: User) => {
    if (u.pendingNotice) setNoticeMessage(u.pendingNotice);
  }, []);

  // Sessão suspensa: o backend responde 423 em qualquer chamada autenticada.
  // Encerra a sessão na hora, com aviso, e volta para a mesma tela de welcome
  // de quem nunca entrou (não a tela de login).
  useEffect(() => {
    setForceLogoutHandler((message) => {
      if (forceLoggingOut.current) return;
      forceLoggingOut.current = true;
      setToken(null);
      setUser(null);
      setSessionEndedMessage(message);
      router.replace('/(auth)/welcome');
      setTimeout(() => {
        forceLoggingOut.current = false;
      }, 2000);
    });
    return () => setForceLogoutHandler(null);
  }, []);

  // Restaura sessão a partir do token salvo
  useEffect(() => {
    (async () => {
      const token = await loadToken();
      if (token) {
        try {
          const u = await api.me();
          setUser(u);
          showPendingNotice(u);
        } catch {
          await setToken(null);
        }
      }
      setLoading(false);
    })();
  }, [showPendingNotice]);

  const login = useCallback(async (email: string, password: string) => {
    const result = await api.login(email, password);
    if (result.status === 'ok') {
      await setToken(result.token);
      const u = await api.me();
      setUser(u);
      showPendingNotice(u);
    }
    return result;
  }, [showPendingNotice]);

  const verifyLogin2fa = useCallback(async (ticket: string, code: string) => {
    const token = await api.loginVerify2fa(ticket, code);
    await setToken(token);
    const u = await api.me();
    setUser(u);
    showPendingNotice(u);
  }, [showPendingNotice]);

  const signup = useCallback(
    async (payload: {
      name: string;
      username: string;
      email: string;
      password: string;
      accountType?: 'personal' | 'business';
      cnpj?: string;
    }) => {
      return api.signup(payload);
    },
    [],
  );

  const verifyEmailCode = useCallback(async (ticket: string, code: string) => {
    const token = await api.verifyEmailCode(ticket, code);
    await setToken(token);
    const u = await api.me();
    setUser(u);
    showPendingNotice(u);
  }, [showPendingNotice]);

  const resendVerification = useCallback(async (ticket: string) => {
    return api.resendVerification(ticket);
  }, []);

  const loginWithGoogle = useCallback(async (idToken: string): Promise<GoogleAuthResult> => {
    const result = await api.googleAuth(idToken);
    if (result.status === 'ok') {
      await setToken(result.token);
      const u = await api.me();
      setUser(u);
      showPendingNotice(u);
    }
    return result;
  }, [showPendingNotice]);

  const completeGoogleSignup = useCallback(async (ticket: string, username: string, name: string) => {
    const token = await api.completeGoogleSignup(ticket, username, name);
    await setToken(token);
    const u = await api.me();
    setUser(u);
    showPendingNotice(u);
  }, [showPendingNotice]);

  // Registra o push token do dispositivo e liga o tracking de uso sempre que
  // uma sessão fica ativa — cobre login, verificação de 2FA/e-mail e
  // restauração de sessão no boot num único lugar, em vez de repetir a
  // chamada nos 3 fluxos.
  useEffect(() => {
    if (user) {
      registerPushToken();
      enableAnalytics();
      // Conta empresarial não tem presença ("quem está no bairro agora"):
      // o backend nem grava, então o ciclo periódico seria geocodificação à toa.
      if (user.accountType === 'business') disablePresence();
      else enablePresence();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const logout = useCallback(async () => {
    await unregisterPushToken();
    disableAnalytics();
    disablePresence();
    resetPostImpressions();
    try {
      await api.logout();
    } catch {
      // Best-effort: se o token já expirou ou a rede falhou, ainda assim
      // seguimos com o logout local — a sessão vai parar de aparecer como
      // ativa sozinha quando o token expirar (ver list_active_for_user).
    }
    await setToken(null);
    setUser(null);
  }, []);

  const refresh = useCallback(async () => {
    setUser(await api.me());
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      user,
      loading,
      signedIn: !!user,
      login,
      verifyLogin2fa,
      signup,
      verifyEmailCode,
      resendVerification,
      loginWithGoogle,
      completeGoogleSignup,
      logout,
      refresh,
    }),
    [
      user, loading, login, verifyLogin2fa, signup, verifyEmailCode, resendVerification,
      loginWithGoogle, completeGoogleSignup, logout, refresh,
    ],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      <InfoModal
        visible={!!noticeMessage}
        variant="info"
        title="Aviso da moderação"
        message={noticeMessage ?? ''}
        onClose={() => setNoticeMessage(null)}
      />
      <InfoModal
        visible={!!sessionEndedMessage}
        variant="danger"
        title="Sessão encerrada"
        message={sessionEndedMessage ?? ''}
        onClose={() => setSessionEndedMessage(null)}
      />
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve ser usado dentro de AuthProvider');
  return ctx;
}
