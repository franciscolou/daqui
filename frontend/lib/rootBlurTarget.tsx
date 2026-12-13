// Android: o BlurView do expo-blur só desfoca o que está dentro de um
// `BlurTargetView` apontado por ele (sem isso é só um véu translúcido, e o
// vidro perde contraste com o que estiver atrás). O app inteiro fica dentro
// deste alvo (app/_layout.tsx), e o vidro que abre **fora** dele usa o alvo
// pra desfocar a tela de trás:
// - conteúdo de <Modal> (janela própria): `<ModalGlassScope>` em volta, e o
//   `GlassBackdrop` de dentro passa a desfocar o app;
// - o que fica montado ao lado do alvo (ex.: RateLimitBanner): `rootBlurTarget`.
// O vidro embutido na própria tela (dropdown, tooltip de gráfico...) NÃO pode
// usar este alvo — um BlurView dentro do próprio alvo entra em recursão no
// Dimezis —, então fica no véu (Colors.glass.fillNative). iOS desfoca sozinho
// e a web usa backdrop-filter: aqui é tudo no-op.
import { createContext, createRef, type ReactNode, type RefObject, useContext } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { BlurTargetView } from 'expo-blur';

// Ref de módulo (há uma raiz só): quem está fora da árvore do alvo também
// alcança, sem contexto.
export const rootBlurTarget: RefObject<View | null> = createRef<View>();

export function RootBlurTarget({ children }: { children: ReactNode }) {
  if (Platform.OS !== 'android') return <>{children}</>;
  return (
    <BlurTargetView ref={rootBlurTarget} style={styles.fill}>
      {children}
    </BlurTargetView>
  );
}

const ModalGlass = createContext(false);

export function ModalGlassScope({ children }: { children: ReactNode }) {
  return <ModalGlass.Provider value>{children}</ModalGlass.Provider>;
}

export function useInModalGlass(): boolean {
  return useContext(ModalGlass);
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
