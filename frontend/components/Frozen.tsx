import { ReactNode, useRef } from 'react';

/**
 * Congela uma subárvore: enquanto `frozen`, devolve sempre o mesmo elemento
 * do último render solto — o React reconhece o mesmo objeto e nem desce
 * nela, por mais que o pai re-renderize. Usado pela página que fica embaixo
 * da tela cheia do mapa: ela não muda enquanto está coberta, e re-renderizá-la
 * a cada pin/lista novos roubava quadros da animação. Contexto (tema, idioma)
 * ainda chega a quem consome.
 */
export function Frozen({ frozen, children }: { frozen: boolean; children: ReactNode }) {
  const last = useRef(children);
  // eslint-disable-next-line react-hooks/refs
  if (!frozen) last.current = children;
  // eslint-disable-next-line react-hooks/refs
  return <>{last.current}</>;
}
