import type { Abertura, Parede, Projeto, Vec } from './types.js';
import { distPontoSegmento, normalizar, sub } from './geom.js';
import { comprimentoParede, espessuraEfetiva } from './project.js';

export const PADRAO_PORTA = { largura: 800, altura: 2100, peitoril: 0 };
export const PADRAO_JANELA = { largura: 1200, altura: 1200, peitoril: 1100 };

export interface GeomAbertura {
  w: Parede;
  L: number;
  dir: Vec;
  /** normal à esquerda de a→b */
  n: Vec;
  a: Vec;
  b: Vec;
  centro: Vec;
  t: number;
}

export function geomAbertura(p: Projeto, ab: Abertura): GeomAbertura | null {
  const w = p.paredes.find((x) => x.id === ab.paredeId);
  if (!w) return null;
  const dir = normalizar(sub(w.b, w.a));
  const pt = (s: number): Vec => ({ x: w.a.x + dir.x * s, y: w.a.y + dir.y * s });
  return {
    w, L: comprimentoParede(w), dir, n: { x: -dir.y, y: dir.x },
    a: pt(ab.pos), b: pt(ab.pos + ab.largura), centro: pt(ab.pos + ab.largura / 2), t: espessuraEfetiva(p, w),
  };
}

/** Rótulo P1, P2… / J1, J2… pela ordem de criação. */
export function rotuloAbertura(p: Projeto, ab: Abertura): string {
  const mesmas = p.aberturas.filter((a) => a.tipo === ab.tipo);
  return (ab.tipo === 'porta' ? 'P' : 'J') + (mesmas.indexOf(ab) + 1);
}

/** Cabe sem sair da parede nem sobrepor outra abertura? */
export function cabe(p: Projeto, paredeId: string, pos: number, largura: number, ignorar?: string): boolean {
  const w = p.paredes.find((x) => x.id === paredeId);
  if (!w) return false;
  if (pos < -0.01 || pos + largura > comprimentoParede(w) + 0.01) return false;
  return !p.aberturas.some((o) => o.paredeId === paredeId && o.id !== ignorar && o.pos < pos + largura && pos < o.pos + o.largura);
}

/** Parede mais próxima do ponto (dentro de `tol` mm da face) e posição do ponto ao longo dela. */
export function localizarParede(p: Projeto, ponto: Vec, tol: number): { paredeId: string; s: number; lado: 1 | -1 } | null {
  let melhor: { paredeId: string; s: number; lado: 1 | -1; d: number } | null = null;
  for (const w of p.paredes) {
    const d = distPontoSegmento(ponto, w.a, w.b) - espessuraEfetiva(p, w) / 2;
    if (d > tol) continue;
    if (melhor && d >= melhor.d) continue;
    const dir = normalizar(sub(w.b, w.a));
    const s = (ponto.x - w.a.x) * dir.x + (ponto.y - w.a.y) * dir.y;
    const lado = (dir.x * (ponto.y - w.a.y) - dir.y * (ponto.x - w.a.x)) >= 0 ? 1 : -1;
    melhor = { paredeId: w.id, s, lado, d };
  }
  return melhor ? { paredeId: melhor.paredeId, s: melhor.s, lado: melhor.lado } : null;
}

/** Posição (início do vão) para uma abertura de `largura` centrada em `centro`, ajustada à parede. */
export function posicaoAjustada(p: Projeto, paredeId: string, centro: number, largura: number): number | null {
  const w = p.paredes.find((x) => x.id === paredeId);
  if (!w) return null;
  const L = comprimentoParede(w);
  if (L < largura) return null;
  const pos = Math.round((centro - largura / 2) / 10) * 10;
  return Math.min(Math.max(pos, 0), Math.floor((L - largura) / 10) * 10);
}

export function criarAbertura(p: Projeto, paredeId: string, tipo: 'porta' | 'janela', centro: number, lado: 1 | -1): Abertura | null {
  const def = tipo === 'porta' ? PADRAO_PORTA : PADRAO_JANELA;
  const pos = posicaoAjustada(p, paredeId, centro, def.largura);
  if (pos === null || !cabe(p, paredeId, pos, def.largura)) return null;
  const ab: Abertura = {
    id: 'a' + p.proximoId++, paredeId, tipo, pos, largura: def.largura, altura: def.altura,
    peitoril: def.peitoril, lado, dobradica: 'fim',
  };
  p.aberturas.push(ab);
  return ab;
}
