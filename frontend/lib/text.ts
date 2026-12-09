// Forma "dobrada" de um texto pra comparar sem acento/caixa — mesma regra de
// backend/app/core/text.py::fold (minúsculas, sem acento, espaços colapsados),
// então "Música", "musica" e " MÚSICA " casam do mesmo jeito nos dois lados.
export function foldText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLocaleLowerCase('pt-BR')
    .replace(/\s+/g, ' ')
    .trim();
}

// FNV-1a 32 bits sobre os bytes UTF-8 — mesmo algoritmo de
// backend/app/core/text.py::stable_hash (os dois lados precisam bater).
export function stableHash(value: string): number {
  let h = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(value)) {
    h ^= byte;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}
