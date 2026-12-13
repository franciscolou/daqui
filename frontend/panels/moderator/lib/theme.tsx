import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

// Tema claro/escuro do painel. Vive na div raiz do painel (não no <html>,
// que é do app: o painel é uma rota do app — app/admin/), junto da classe que
// escopa o CSS dele (styles.css só vale dentro de .daqui-panel-admin) e do
// `data-daqui-panel`, que tira o painel dos comportamentos globais da web
// do app (lib/globalStyles.web.ts, lib/horizontalScroll.web.ts).

export type ThemeMode = 'light' | 'dark';

const STORAGE_KEY = 'daqui-moderator-theme';

interface ThemeState {
  mode: ThemeMode;
  toggle: () => void;
}

const ThemeContext = createContext<ThemeState | null>(null);

function initialMode(): ThemeMode {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    /* storage bloqueado: segue o sistema */
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [mode, setMode] = useState<ThemeMode>(initialMode);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      /* modo privado/storage bloqueado: o tema só não persiste */
    }
  }, [mode]);

  const toggle = useCallback(() => setMode((m) => (m === 'dark' ? 'light' : 'dark')), []);
  const value = useMemo(() => ({ mode, toggle }), [mode, toggle]);

  return (
    <ThemeContext.Provider value={value}>
      <div className="daqui-panel daqui-panel-admin" data-daqui-panel="" data-theme={mode}>
        {children}
      </div>
    </ThemeContext.Provider>
  );
}

export function useThemeMode(): ThemeState {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useThemeMode precisa de um <ThemeProvider>.');
  return ctx;
}
