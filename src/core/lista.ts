import type { Peca } from './estrutura.js';

export interface LinhaLista {
  nome: string;
  perfil: string;
  comprimento: number;
  qtd: number;
  kgPeca: number;
  massa: number;
  provisorio: boolean;
}

/** Agrupa peças iguais (nome + perfil + comprimento) e soma quantidade e massa. */
export function agruparPecas(pecas: Peca[]): LinhaLista[] {
  const m = new Map<string, LinhaLista>();
  for (const pc of pecas) {
    const k = pc.nome + '|' + pc.perfil + '|' + Math.round(pc.comprimento);
    const kg = (pc.comprimento / 1000) * pc.kgm * pc.mult;
    const l = m.get(k);
    if (l) {
      l.qtd += pc.mult;
      l.massa += kg;
    } else m.set(k, { nome: pc.nome.replace(/ \(caixa.*\)/, ' (caixa 2×)'), perfil: pc.perfil, comprimento: Math.round(pc.comprimento), qtd: pc.mult, kgPeca: kg / pc.mult, massa: kg, provisorio: pc.provisorio });
  }
  return [...m.values()].sort((a, b) => a.nome.localeCompare(b.nome) || b.comprimento - a.comprimento);
}

export interface Totais {
  pecas: number;
  metros: number;
  massa: number;
}

export function totais(pecas: Peca[]): Totais {
  let n = 0, m = 0, k = 0;
  for (const p of pecas) {
    n += p.mult;
    m += (p.comprimento / 1000) * p.mult;
    k += (p.comprimento / 1000) * p.kgm * p.mult;
  }
  return { pecas: n, metros: m, massa: k };
}

export function paraCsv(linhas: LinhaLista[]): string {
  const f = (n: number, d = 2): string => n.toFixed(d).replace('.', ',');
  const cab = 'Peça;Perfil;Comprimento (mm);Quantidade;Massa unitária (kg);Massa total (kg)';
  return [cab, ...linhas.map((l) => [l.nome, l.perfil, l.comprimento, l.qtd, f(l.kgPeca), f(l.massa)].join(';'))].join('\n');
}
