import { lazy, Suspense } from 'react';
import { usePanelPage } from '../../lib/panelRoute';

// Painel carregado sob demanda: fica num pedaço próprio do bundle, baixado só
// por quem abre esta rota (ver lib/panelRoute.ts).
const ModeratorPanel = lazy(() => import('../../panels/moderator'));

export default function ModeratorPanelRoute() {
  usePanelPage('Moderação | Daqui');
  return (
    <Suspense fallback={null}>
      <ModeratorPanel />
    </Suspense>
  );
}
