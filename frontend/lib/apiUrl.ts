import { Platform } from 'react-native';

// Porta do Metro (`expo start --web`) e do uvicorn local em dev.
const METRO_PORT = '8081';
const DEV_BACKEND_PORT = '8000';

// Base da API quando EXPO_PUBLIC_API_URL não está definida. Na web, o app e a
// API dividem a mesma origem (BASE_URL/ e BASE_URL/api/v1 — deploy/Caddyfile
// em produção, o gateway do ./dev.sh em localhost:8080 em dev), então basta a
// origem da página. Exceção: aberto direto no Metro (:8081, sem o gateway), a
// origem não tem API — vai pro uvicorn no mesmo host. O nativo não tem origem:
// cai no uvicorn local, e o build de loja precisa de
// EXPO_PUBLIC_API_URL=<BASE_URL>/api/v1 (e o mesmo em EXPO_PUBLIC_ADS_API_URL).
function webDefault(): string | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.location?.origin) return null;
  const { protocol, hostname, port, origin } = window.location;
  if (__DEV__ && port === METRO_PORT) return `${protocol}//${hostname}:${DEV_BACKEND_PORT}/api/v1`;
  return `${origin}/api/v1`;
}

export const DEFAULT_API_URL = webDefault() ?? 'http://localhost:8000/api/v1';
