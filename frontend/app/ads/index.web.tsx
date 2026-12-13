import { lazy, Suspense } from 'react';
import { usePanelPage } from '../../lib/panelRoute';

// Painel carregado sob demanda: fica num pedaço próprio do bundle, baixado só
// por quem abre esta rota (ver lib/panelRoute.ts).
const AdsPanel = lazy(() => import('../../panels/ads'));

export default function AdsPanelRoute() {
  usePanelPage('Anúncios | Daqui');
  return (
    <Suspense fallback={null}>
      <AdsPanel />
    </Suspense>
  );
}
