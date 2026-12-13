// Botão redondo flutuante das abas (PublishFab, app/(tabs)/_layout.tsx): na
// aba Mensagens ele vira "nova conversa" — o toque chega à tela por aqui
// (`onNewConversationRequest`), já que o botão vive no layout, não nela. E
// uma tela pode escondê-lo enquanto mostra algo por cima (`useHideTabFab`:
// a conversa aberta no celular, cujo campo de texto ele cobriria).
import { useEffect, useSyncExternalStore } from 'react';

let hidden = 0;
const hideListeners = new Set<() => void>();
const emitHide = () => hideListeners.forEach((l) => l());

export function useHideTabFab(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    hidden++;
    emitHide();
    return () => {
      hidden--;
      emitHide();
    };
  }, [active]);
}

export function useTabFabHidden(): boolean {
  return useSyncExternalStore(
    (l) => {
      hideListeners.add(l);
      return () => hideListeners.delete(l);
    },
    () => hidden > 0,
    () => false,
  );
}

const newConversationListeners = new Set<() => void>();

export function requestNewConversation(): void {
  newConversationListeners.forEach((l) => l());
}

export function onNewConversationRequest(listener: () => void): () => void {
  newConversationListeners.add(listener);
  return () => {
    newConversationListeners.delete(listener);
  };
}
