// O painel é uma rota do app (BASE_URL/admin, ver app/admin/): a API e o app
// estão na mesma origem que ele (regra em lib/apiUrl.ts).
import { DEFAULT_API_URL as APP_API_URL } from '../../../lib/apiUrl';

const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:8080';

/** Backend do Daqui — as rotas /admin/* são restritas a staff. */
export const DEFAULT_API_URL = APP_API_URL;

/** App Daqui — usado nos links "ver no app" (post, perfil). */
export const DEFAULT_APP_URL = origin;
