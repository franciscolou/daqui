import { ReactNode, useEffect, useState } from 'react';
import { Keyboard, Platform, View } from 'react-native';

/**
 * Altura do teclado no Android (0 com ele fechado; sempre 0 em iOS/web).
 *
 * Por que existe: o Expo SDK 56 liga o edge-to-edge no Android, e com ele o
 * `adjustResize` da janela não encolhe mais a tela quando o teclado abre — os
 * campos perto do rodapé ficavam escondidos atrás dele. O `keyboardDidShow`
 * do RN já desconta a barra de navegação do sistema (ime − systemBars), que
 * as telas cobrem com o próprio `insets.bottom`.
 */
export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const show = Keyboard.addListener('keyboardDidShow', (e) => setHeight(e.endCoordinates.height));
    const hide = Keyboard.addListener('keyboardDidHide', () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
}

/**
 * Envolve o app inteiro (app/_layout.tsx) e, no Android, recua o rodapé pela
 * altura do teclado — o que o `adjustResize` fazia antes do edge-to-edge. Toda
 * tela encolhe junto, e o ScrollView nativo do Android rola sozinho até o
 * campo focado ao mudar de altura (ScrollView.onSizeChanged), então nenhuma
 * tela precisa de KeyboardAvoidingView próprio no Android (os que existem são
 * `behavior` só em iOS e não somam com este). Não alcança `<Modal>`, que é
 * outra janela.
 */
export function KeyboardInset({ children }: { children: ReactNode }) {
  const height = useKeyboardHeight();
  return <View style={{ flex: 1, paddingBottom: height }}>{children}</View>;
}
