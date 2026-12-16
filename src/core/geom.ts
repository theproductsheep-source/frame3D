import type { Vec } from './types.js';

export const v = (x: number, y: number): Vec => ({ x, y });
export const sub = (a: Vec, b: Vec): Vec => v(a.x - b.x, a.y - b.y);
export const add = (a: Vec, b: Vec): Vec => v(a.x + b.x, a.y + b.y);
export const mul = (a: Vec, k: number): Vec => v(a.x * k, a.y * k);
export const comprimento = (a: Vec): number => Math.hypot(a.x, a.y);
export const dist = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
export const mesmoPonto = (a: Vec, b: Vec, tol = 0.5): boolean => dist(a, b) <= tol;

export function normalizar(a: Vec): Vec {
  const l = comprimento(a);
  return l === 0 ? v(0, 0) : v(a.x / l, a.y / l);
}

/** Arredonda ao passo da grade. */
export function snapGrade(p: Vec, passo: number): Vec {
  return v(Math.round(p.x / passo) * passo, Math.round(p.y / passo) * passo);
}

/**
 * Trava o segmento from→to no eixo dominante (horizontal ou vertical).
 * Com `livre` verdadeiro devolve o ponto sem alteração.
 */
export function ortogonal(from: Vec, to: Vec, livre: boolean): Vec {
  if (livre) return to;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  return Math.abs(dx) >= Math.abs(dy) ? v(to.x, from.y) : v(from.x, to.y);
}

/** Ponto de `candidatos` mais próximo de p dentro da tolerância, ou null. */
export function snapPontos(p: Vec, candidatos: Vec[], tol: number): Vec | null {
  let melhor: Vec | null = null;
  let d = tol;
  for (const c of candidatos) {
    const dc = dist(p, c);
    if (dc <= d) {
      d = dc;
      melhor = c;
    }
  }
  return melhor;
}

/** Interpreta uma medida digitada. Aceita "4000", "4000mm", "400cm", "4m", "4,5m". Devolve mm ou null. */
export function lerMedida(texto: string): number | null {
  const t = texto.trim().toLowerCase().replace(',', '.').replace(/\s+/g, '');
  const m = /^(\d+(?:\.\d+)?)(mm|cm|m)?$/.exec(t);
  if (!m) return null;
  const valor = parseFloat(m[1]);
  const un = m[2] ?? 'mm';
  const mm = un === 'm' ? valor * 1000 : un === 'cm' ? valor * 10 : valor;
  return mm > 0 ? Math.round(mm * 100) / 100 : null;
}

/** Distância de um ponto a um segmento. */
export function distPontoSegmento(p: Vec, a: Vec, b: Vec): number {
  const ab = sub(b, a);
  const l2 = ab.x * ab.x + ab.y * ab.y;
  if (l2 === 0) return dist(p, a);
  let t = ((p.x - a.x) * ab.x + (p.y - a.y) * ab.y) / l2;
  t = Math.max(0, Math.min(1, t));
  return dist(p, v(a.x + ab.x * t, a.y + ab.y * t));
}

/** Formata mm com vírgula decimal: 4000 → "4000", 12.5 → "12,5". */
export function fmtMm(n: number): string {
  const r = Math.round(n * 10) / 10;
  return Number.isInteger(r) ? String(r) : String(r).replace('.', ',');
}
