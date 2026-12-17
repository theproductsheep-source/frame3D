import type { Projeto, Vec } from './types.js';
import { dist, normalizar, sub } from './geom.js';
import { alturaEfetiva, espessuraEfetiva } from './project.js';

export interface Ambiente {
  id: string;
  nome: string;
  /** contorno pelos eixos das paredes (sentido anti-horário) */
  eixo: Vec[];
  /** contorno da face interna das paredes */
  interno: Vec[];
  /** área interna em m² */
  area: number;
  /** perímetro interno em m */
  perimetro: number;
  centro: Vec;
  /** pé-direito (mm) = menor altura entre as paredes que o cercam */
  altura: number;
  paredes: string[];
}

const TOL = 1;

function areaAssinada(pts: Vec[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

/** Interseção de duas retas (ponto+direção). null se paralelas. */
function intersecao(p1: Vec, d1: Vec, p2: Vec, d2: Vec): Vec | null {
  const den = d1.x * d2.y - d1.y * d2.x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((p2.x - p1.x) * d2.y - (p2.y - p1.y) * d2.x) / den;
  return { x: p1.x + d1.x * t, y: p1.y + d1.y * t };
}

/**
 * Detecta ambientes: ciclos fechados do grafo de paredes (com divisão nos encontros em T).
 * Descarta o contorno externo e pontas soltas.
 */
export function detectarAmbientes(p: Projeto): Ambiente[] {
  const nos: Vec[] = [];
  const noId = (pt: Vec): number => {
    let i = nos.findIndex((n) => dist(n, pt) <= TOL);
    if (i < 0) {
      nos.push({ x: pt.x, y: pt.y });
      i = nos.length - 1;
    }
    return i;
  };
  const chave = (u: number, v: number): string => (u < v ? u + '-' + v : v + '-' + u);
  const arestas = new Map<string, { u: number; v: number; w: string }>();
  for (const w of p.paredes) {
    const L = dist(w.a, w.b);
    const dir = normalizar(sub(w.b, w.a));
    const cortes = [{ s: 0, pt: w.a }, { s: L, pt: w.b }];
    for (const o of p.paredes) {
      if (o === w) continue;
      for (const pt of [o.a, o.b]) {
        const s = (pt.x - w.a.x) * dir.x + (pt.y - w.a.y) * dir.y;
        if (s > TOL && s < L - TOL) {
          const d = Math.abs((pt.x - w.a.x) * dir.y - (pt.y - w.a.y) * dir.x);
          if (d <= TOL) cortes.push({ s, pt });
        }
      }
    }
    cortes.sort((a, b) => a.s - b.s);
    for (let i = 0; i + 1 < cortes.length; i++) {
      const u = noId(cortes[i].pt), v = noId(cortes[i + 1].pt);
      if (u !== v && !arestas.has(chave(u, v))) arestas.set(chave(u, v), { u, v, w: w.id });
    }
  }
  // poda pontas soltas
  const viz = new Map<number, Set<number>>();
  for (const { u, v } of arestas.values()) {
    if (!viz.has(u)) viz.set(u, new Set());
    if (!viz.has(v)) viz.set(v, new Set());
    viz.get(u)!.add(v);
    viz.get(v)!.add(u);
  }
  let mudou = true;
  while (mudou) {
    mudou = false;
    for (const [n, s] of viz) {
      if (s.size < 2) {
        for (const o of s) viz.get(o)?.delete(n);
        viz.delete(n);
        mudou = true;
      }
    }
  }
  const ordenados = new Map<number, number[]>();
  for (const [n, s] of viz) {
    ordenados.set(n, [...s].sort((a, b) =>
      Math.atan2(nos[a].y - nos[n].y, nos[a].x - nos[n].x) - Math.atan2(nos[b].y - nos[n].y, nos[b].x - nos[n].x)));
  }
  const visitada = new Set<string>();
  const out: Ambiente[] = [];
  for (const [u0, lista] of ordenados) {
    for (const v0 of lista) {
      if (visitada.has(u0 + '>' + v0)) continue;
      const ciclo: number[] = [];
      let u = u0, v = v0, guarda = 0;
      while (!visitada.has(u + '>' + v) && guarda++ < 10000) {
        visitada.add(u + '>' + v);
        ciclo.push(u);
        const viz2 = ordenados.get(v)!;
        const i = viz2.indexOf(u);
        const prox = viz2[(i - 1 + viz2.length) % viz2.length];
        u = v;
        v = prox;
      }
      if (ciclo.length < 3) continue;
      const eixo = ciclo.map((n) => nos[n]);
      if (areaAssinada(eixo) <= 1) continue; // contorno externo ou degenerado
      // contorno interno: desloca cada aresta para dentro (esquerda) por meia espessura
      const ar = ciclo.map((n, i) => {
        const m = ciclo[(i + 1) % ciclo.length];
        const e = arestas.get(chave(n, m))!;
        const w = p.paredes.find((x) => x.id === e.w)!;
        const d = normalizar(sub(nos[m], nos[n]));
        const h = espessuraEfetiva(p, w) / 2;
        return { ponto: { x: nos[n].x - d.y * h, y: nos[n].y + d.x * h }, d, w };
      });
      const interno = ar.map((cur, i) => {
        const ant = ar[(i - 1 + ar.length) % ar.length];
        return intersecao(ant.ponto, ant.d, cur.ponto, cur.d) ?? cur.ponto;
      });
      const area = Math.max(0, areaAssinada(interno)) / 1e6;
      let perim = 0;
      for (let i = 0; i < interno.length; i++) perim += dist(interno[i], interno[(i + 1) % interno.length]);
      const centro = {
        x: interno.reduce((s, q) => s + q.x, 0) / interno.length,
        y: interno.reduce((s, q) => s + q.y, 0) / interno.length,
      };
      const ids = [...new Set(ar.map((x) => x.w.id))];
      out.push({
        id: [...ciclo].sort((a, b) => a - b).join('-'), nome: '', eixo, interno, area,
        perimetro: perim / 1000, centro,
        altura: Math.min(...ar.map((x) => alturaEfetiva(p, x.w))), paredes: ids,
      });
    }
  }
  out.sort((a, b) => b.centro.y - a.centro.y || a.centro.x - b.centro.x);
  out.forEach((a, i) => (a.nome = 'Ambiente ' + (i + 1)));
  return out;
}
