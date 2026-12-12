import { ReactNode, useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';
import { useReducedMotion } from '../lib/useReducedMotion';

// Transições de "aparecer/sumir" sem pulo de layout: a altura do bloco é
// animada junto com a opacidade, então o que está embaixo (e a rolagem da
// tela) acompanha suavemente em vez de saltar.

/**
 * Painel que abre crescendo do zero e fecha encolhendo, com fade. Fechado,
 * o conteúdo sai da árvore (só depois da animação). Aberto e assentado, a
 * altura volta a ser livre — o conteúdo pode mudar de tamanho à vontade.
 * `onOpening(altura)`: quando começa a abrir, já com a altura final medida.
 */
export function Collapsible({
  open,
  duration,
  onOpening,
  children,
}: {
  open: boolean;
  duration: number;
  onOpening?: (height: number) => void;
  children: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const [mounted, setMounted] = useState(open);
  const [settled, setSettled] = useState(open);
  const [prevOpen, setPrevOpen] = useState(open);
  // Estado derivado (sem efeito): abriu → monta; mudou → volta a animar.
  if (open !== prevOpen) {
    setPrevOpen(open);
    setSettled(false);
    if (open) setMounted(true);
  }
  const [height] = useState(() => new Animated.Value(0));
  const [opacity] = useState(() => new Animated.Value(open ? 1 : 0));
  const natural = useRef(0);
  const measured = useRef(false);
  const started = useRef(open);
  const firstRun = useRef(true);
  const callbacks = useRef({ onOpening });
  useEffect(() => {
    callbacks.current = { onOpening };
  });

  const run = (toOpen: boolean) => {
    started.current = true;
    const ms = reduceMotion ? 0 : duration;
    if (toOpen) callbacks.current.onOpening?.(natural.current);
    Animated.parallel([
      Animated.timing(height, {
        toValue: toOpen ? natural.current : 0,
        duration: ms,
        easing: toOpen ? Easing.out(Easing.cubic) : Easing.inOut(Easing.cubic),
        useNativeDriver: false,
      }),
      Animated.timing(opacity, {
        toValue: toOpen ? 1 : 0,
        duration: toOpen ? ms : ms * 0.7,
        easing: Easing.out(Easing.quad),
        useNativeDriver: false,
      }),
    ]).start(({ finished }) => {
      if (!finished) return;
      if (toOpen) {
        setSettled(true);
      } else {
        measured.current = false;
        setMounted(false);
      }
    });
  };

  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    if (!open) {
      run(false);
      return;
    }
    // Reabrindo no meio do fechamento (já medido): vai direto. Montagem
    // nova: espera a primeira medida (onLayout abaixo).
    if (measured.current) run(true);
    else started.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!mounted) return null;
  const animating = !settled;
  return (
    <Animated.View style={animating ? { height, opacity, overflow: 'hidden' } : undefined}>
      <Animated.View
        style={animating ? styles.measure : undefined}
        onLayout={(e) => {
          natural.current = e.nativeEvent.layout.height;
          measured.current = true;
          // Assentado, a altura animada acompanha a real — fechar parte dela.
          if (settled) height.setValue(natural.current);
          if (open && !started.current) run(true);
        }}
      >
        {children}
      </Animated.View>
    </Animated.View>
  );
}

/**
 * Troca de conteúdo em "fade": quando `swapKey` muda, o conteúdo atual some,
 * o novo entra no lugar e aparece — com a altura do bloco indo da antiga à
 * nova no mesmo movimento. Enquanto a chave não muda, `children` recebe o
 * valor ao vivo (atualizações pequenas, como distâncias, não piscam).
 * `enabled=false` troca na hora.
 */
export function FadeSwap<T>({
  swapKey,
  value,
  enabled,
  outMs,
  inMs,
  children,
}: {
  swapKey: string;
  value: T;
  enabled: boolean;
  outMs: number;
  inMs: number;
  children: (value: T) => ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const instant = !enabled || reduceMotion;
  const [shown, setShown] = useState({ key: swapKey, value });
  // 'out' = sumindo com o conteúdo antigo; 'in' = novo aparecendo.
  const [phase, setPhase] = useState<{ name: 'idle' | 'in'; n: number }>({ name: 'idle', n: 0 });
  if (instant && (shown.key !== swapKey || phase.name !== 'idle')) {
    setShown({ key: swapKey, value });
    setPhase((p) => ({ name: 'idle', n: p.n }));
  }
  const [opacity] = useState(() => new Animated.Value(1));
  const [height] = useState(() => new Animated.Value(0));
  const measured = useRef(0);
  const phaseRef = useRef<'idle' | 'out' | 'in'>('idle');
  const latest = useRef({ key: swapKey, value });
  useEffect(() => {
    latest.current = { key: swapKey, value };
  });

  const animateIn = () => {
    Animated.parallel([
      Animated.timing(height, {
        toValue: measured.current,
        duration: inMs,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }),
      Animated.timing(opacity, { toValue: 1, duration: inMs, easing: Easing.out(Easing.quad), useNativeDriver: false }),
    ]).start(({ finished }) => {
      if (!finished || phaseRef.current !== 'in') return;
      phaseRef.current = 'idle';
      setPhase((p) => ({ name: 'idle', n: p.n }));
    });
  };

  // Chave nova: some com o que está aí (a altura fica presa na de agora).
  useEffect(() => {
    if (instant) {
      opacity.setValue(1);
      phaseRef.current = 'idle';
      return;
    }
    if (swapKey === shown.key) return;
    phaseRef.current = 'out';
    Animated.timing(opacity, {
      toValue: 0,
      duration: outMs,
      easing: Easing.in(Easing.quad),
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (!finished) return; // outra troca chegou no meio — ela segue daqui
      phaseRef.current = 'in';
      setShown(latest.current);
      setPhase((p) => ({ name: 'in', n: p.n + 1 }));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [swapKey, instant]);

  // Novo conteúdo na tela: cresce/encolhe até a altura dele e aparece. O
  // onLayout abaixo corrige o alvo se a medida chegar depois deste quadro.
  useEffect(() => {
    if (phase.name !== 'in') return;
    const frame = requestAnimationFrame(animateIn);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const locked = !instant && (shown.key !== swapKey || phase.name !== 'idle');
  const display = shown.key === swapKey ? value : shown.value;
  return (
    <Animated.View style={locked ? { height, overflow: 'hidden' } : undefined}>
      <Animated.View
        style={[{ opacity }, locked && styles.measure]}
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          if (h === measured.current) return;
          measured.current = h;
          // Parado, a altura animada acompanha a real: a próxima troca já
          // prende o bloco na altura certa no primeiro quadro.
          if (phaseRef.current === 'idle') height.setValue(h);
          else if (phaseRef.current === 'in') animateIn();
        }}
      >
        {children(display)}
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // Mede a altura natural do conteúdo sem ser limitado pela altura animada.
  measure: { position: 'absolute', top: 0, left: 0, right: 0 },
});
