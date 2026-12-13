import { useEffect } from 'react';
import { setWebZoomSuspended } from './webZoom';

// Painéis internos — moderação (app/admin) e anúncios (app/ads) — são rotas
// do app, só na web. O código deles vive em panels/ e é carregado sob demanda
// pela rota (React.lazy): quem nunca abre /admin nem /ads não baixa nada
// deles. Login é do próprio painel (staff do Daqui / AdAdmin), não do app.

const PANEL_PREFIXES = ['/admin', '/ads'];

export function isPanelPath(pathname: string): boolean {
  return PANEL_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Enquanto um painel está aberto, a página volta ao zoom de 100% em que ele
 *  foi desenhado (ver lib/webZoom.ts) e a aba leva o nome dele. */
export function usePanelPage(title: string): void {
  useEffect(() => {
    setWebZoomSuspended(true);
    const previousTitle = document.title;
    document.title = title;
    return () => {
      setWebZoomSuspended(false);
      document.title = previousTitle;
    };
  }, [title]);
}
