// O painel é uma rota do app (BASE_URL/ads, ver app/ads/): a API e o app
// estão na mesma origem que ele (regra em lib/apiUrl.ts).
import { DEFAULT_API_URL as APP_API_URL } from '../../../lib/apiUrl';

const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:8080';

/** Base do backend do Daqui (rotas /ads-admin/*, login próprio do time de anúncios). */
export const DEFAULT_API_URL = APP_API_URL;

/** App Daqui — onde vive o painel do próprio anunciante. */
export const APP_URL = origin;
