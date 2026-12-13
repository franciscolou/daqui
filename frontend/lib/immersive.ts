// Tela que ocupa o aparelho inteiro por cima da navegação (ex.: o mapa em
// tela cheia no celular, components/MapFullscreen): enquanto alguma estiver
// montada, a tab bar de baixo some — ver CustomTabBar em app/(tabs)/_layout.tsx.
import { useEffect, useSyncExternalStore } from 'react';

let count = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function useImmersive(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    count++;
    emit();
    return () => {
      count--;
      emit();
    };
  }, [active]);
}

export function useTabBarHidden(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => count > 0,
    () => false,
  );
}
