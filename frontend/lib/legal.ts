// Termos de uso e política de privacidade. O texto vive no backend
// (GET /legal/{doc}, editável pelo Owner no painel de moderação) numa marcação
// simples, interpretada aqui — mesma regra descrita em
// backend/app/models/legal.py:
//   "## Título"  → começa uma seção
//   "- item"     → item de lista (linhas seguidas viram uma lista só)
//   "| a | b |"  → linha de tabela (linhas seguidas viram uma tabela só; a
//                  primeira é o cabeçalho; separador "|---|" é ignorado)
//   outra linha  → parágrafo (uma linha por parágrafo)
// O que vem antes do primeiro título é a introdução.

export type LegalDoc = 'terms' | 'privacy';

export type LegalBlock =
  | { type: 'p'; text: string }
  | { type: 'ul'; items: string[] }
  | { type: 'table'; header: string[]; rows: string[][] };

export interface LegalSection {
  title: string;
  blocks: LegalBlock[];
}

export interface ParsedLegal {
  intro: LegalBlock[];
  sections: LegalSection[];
}

export function parseLegal(markup: string): ParsedLegal {
  const intro: LegalBlock[] = [];
  const sections: LegalSection[] = [];
  let blocks = intro;
  let list: string[] | null = null;
  let table: Extract<LegalBlock, { type: 'table' }> | null = null;

  for (const raw of markup.replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) {
      list = null;
      table = null;
      continue;
    }
    if (line.startsWith('|')) {
      list = null;
      const cells = line.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
      if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
      if (!table) {
        table = { type: 'table', header: cells, rows: [] };
        blocks.push(table);
      } else {
        table.rows.push(cells);
      }
      continue;
    }
    table = null;
    if (line.startsWith('## ')) {
      const section: LegalSection = { title: line.slice(3).trim(), blocks: [] };
      sections.push(section);
      blocks = section.blocks;
      list = null;
    } else if (line.startsWith('- ')) {
      if (!list) {
        list = [];
        blocks.push({ type: 'ul', items: list });
      }
      list.push(line.slice(2).trim());
    } else {
      blocks.push({ type: 'p', text: line });
      list = null;
    }
  }
  return { intro, sections };
}
