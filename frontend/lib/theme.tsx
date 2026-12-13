import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { Appearance } from 'react-native';
import { darkColors, lightColors, Palette } from '../constants/Colors';
import { getItem, setItem } from './storage';

type Mode = 'light' | 'dark';
export type MapMode = 'system' | 'light' | 'dark';

interface ThemeState {
  mode: Mode;
  colors: Palette;
  toggle: () => void;
  setMode: (mode: Mode) => void;
  mapMode: MapMode;
  setMapMode: (mode: MapMode) => void;
}

const ThemeContext = createContext<ThemeState | null>(null);
const THEME_KEY = 'daqui.theme';
const MAP_THEME_KEY = 'daqui.mapTheme';

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** `fixedMode`: tema imposto por quem está em volta (o painel de anúncios,
 *  que embute componentes do app com o tema dele). Nada é lido nem gravado no
 *  storage — app e painéis dividem a mesma origem, e o tema do painel não
 *  pode trocar a preferência do app — nem nas variáveis do <html>, que são do
 *  provider da raiz. */
export function ThemeProvider({ children, fixedMode }: { children: React.ReactNode; fixedMode?: Mode }) {
  const [storedMode, setModeState] = useState<Mode>(
    Appearance.getColorScheme() === 'dark' ? 'dark' : 'light',
  );
  const mode = fixedMode ?? storedMode;
  const [mapMode, setMapModeState] = useState<MapMode>('light');

  // Restaura a preferência salva
  useEffect(() => {
    if (fixedMode) return;
    getItem(THEME_KEY).then((v) => {
      if (v === 'light' || v === 'dark') setModeState(v);
    });
    getItem(MAP_THEME_KEY).then((v) => {
      if (v === 'system' || v === 'light' || v === 'dark') setMapModeState(v);
    });
    // fixedMode é fixo durante a vida do provider (decide quem o monta).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const persist = !fixedMode;
  const setMode = useCallback((m: Mode) => {
    setModeState(m);
    if (persist) setItem(THEME_KEY, m).catch(() => {});
  }, [persist]);

  const toggle = useCallback(() => {
    setModeState((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      if (persist) setItem(THEME_KEY, next).catch(() => {});
      return next;
    });
  }, [persist]);

  const setMapMode = useCallback((next: MapMode) => {
    setMapModeState(next);
    setItem(MAP_THEME_KEY, next).catch(() => {});
  }, []);

  const colors = mode === 'dark' ? darkColors : lightColors;

  // Tom do hover/pressed no web (globalStyles.web.ts lê essas custom
  // properties): a própria cor de texto do tema, em baixa opacidade — assim
  // escurece no claro e clareia no escuro automaticamente, sempre com o tom
  // certo da paleta em vez de um cinza neutro fixo que destoa do fundo
  // (ficava visivelmente "errado"/feio no escuro, por exemplo).
  useEffect(() => {
    if (typeof document === 'undefined' || fixedMode) return;
    const root = document.documentElement;
    root.style.setProperty('--hover-tint', hexToRgba(colors.text, mode === 'dark' ? 0.07 : 0.05));
    root.style.setProperty('--hover-tint-active', hexToRgba(colors.text, mode === 'dark' ? 0.13 : 0.09));
    root.style.setProperty('--hover-glass-highlight', colors.glass.hoverHighlight);
    root.style.setProperty('--hover-glass-echo', colors.glass.hoverEcho);
    root.style.setProperty('--hover-glass-edge', colors.glass.hoverEdge);
    root.style.setProperty('--hover-glass-sheen', colors.glass.hoverSheen);
  }, [colors, mode, fixedMode]);

  const value = useMemo<ThemeState>(
    () => ({ mode, colors, toggle, setMode, mapMode, setMapMode }),
    [mode, colors, toggle, setMode, mapMode, setMapMode],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/** Paleta ativa. Fora do provider, cai para o tema claro. */
export function useTheme(): Palette {
  const ctx = useContext(ThemeContext);
  return ctx ? ctx.colors : lightColors;
}

/** Modo atual + controles (toggle/setMode). */
export function useThemeMode(): ThemeState {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useThemeMode deve ser usado dentro de ThemeProvider');
  return ctx;
}

/** Cria estilos a partir da paleta ativa, memoizando por tema. */
export function useThemedStyles<T>(factory: (colors: Palette) => T): T {
  const colors = useTheme();
  return useMemo(() => factory(colors), [colors, factory]);
}
