// Diff por linha entre duas versões de um texto (usado no editor de termos
// e privacidade, screens/Settings.tsx). A unidade é a linha inteira: uma
// mudança de uma letra devolve o parágrafo todo, de quebra a quebra de linha,
// que é o pedaço que precisa ir para o tradutor. Várias mudanças na mesma
// linha viram um trecho só, e trechos separados apenas por linhas em branco
// são unidos, para nada aparecer duas vezes nem picado.

export interface DiffHunk {
  /** Índice, no texto antigo, da primeira linha substituída (ou do ponto de inserção). */
  oldStart: number;
  /** Linhas do texto antigo que saíram (vazio numa inserção pura). */
  oldLines: string[];
  /** Índice, no texto novo, da primeira linha do trecho. */
  newStart: number;
  /** Linhas do texto novo que entraram (vazio numa remoção pura). */
  newLines: string[];
}

export function splitLines(text: string): string[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  // Quebra final não é uma linha a comparar.
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

type Op = 'equal' | 'delete' | 'insert';

/** Sequência de operações pela maior subsequência comum (LCS) de linhas. */
function diffOps(a: string[], b: string[]): Op[] {
  const n = a.length;
  const m = b.length;
  // lcs[i][j] = tamanho da LCS de a[i..] e b[j..]
  const lcs: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push('equal');
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      ops.push('delete');
      i++;
    } else {
      ops.push('insert');
      j++;
    }
  }
  while (i++ < n) ops.push('delete');
  while (j++ < m) ops.push('insert');
  return ops;
}

const isBlank = (line: string) => line.trim() === '';

/** Tira linhas em branco das pontas, ajustando o início. */
function trimBlank(lines: string[], start: number): { lines: string[]; start: number } {
  let from = 0;
  let to = lines.length;
  while (from < to && isBlank(lines[from])) from++;
  while (to > from && isBlank(lines[to - 1])) to--;
  return { lines: lines.slice(from, to), start: start + from };
}

export function diffLines(oldText: string, newText: string): DiffHunk[] {
  const a = splitLines(oldText);
  const b = splitLines(newText);
  const ops = diffOps(a, b);

  // 1) Trechos brutos: cada sequência de operações diferentes de "equal".
  const raw: { i0: number; i1: number; j0: number; j1: number }[] = [];
  let i = 0;
  let j = 0;
  let k = 0;
  while (k < ops.length) {
    if (ops[k] === 'equal') {
      i++;
      j++;
      k++;
      continue;
    }
    const start = { i0: i, j0: j };
    while (k < ops.length && ops[k] !== 'equal') {
      if (ops[k] === 'delete') i++;
      else j++;
      k++;
    }
    raw.push({ ...start, i1: i, j1: j });
  }

  // 2) Une trechos separados só por linhas em branco (sobreposição/vizinhança).
  const merged: typeof raw = [];
  for (const h of raw) {
    const prev = merged[merged.length - 1];
    if (prev && b.slice(prev.j1, h.j0).every(isBlank)) {
      prev.i1 = h.i1;
      prev.j1 = h.j1;
    } else {
      merged.push({ ...h });
    }
  }

  // 3) Sem linhas em branco nas pontas; trecho que era só espaço some.
  const hunks: DiffHunk[] = [];
  for (const h of merged) {
    const oldPart = trimBlank(a.slice(h.i0, h.i1), h.i0);
    const newPart = trimBlank(b.slice(h.j0, h.j1), h.j0);
    if (!oldPart.lines.length && !newPart.lines.length) continue;
    hunks.push({
      oldStart: oldPart.lines.length ? oldPart.start : h.i0,
      oldLines: oldPart.lines,
      newStart: newPart.lines.length ? newPart.start : h.j0,
      newLines: newPart.lines,
    });
  }
  return hunks;
}

/** Mesma normalização do backend (schemas/legal.py): \n, sem espaço nas pontas, uma quebra final. */
export function normalizeText(text: string): string {
  const t = text.replace(/\r\n/g, '\n').trim();
  return t ? `${t}\n` : '';
}
