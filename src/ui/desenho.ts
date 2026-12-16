import type { Linha, Parede, Projeto, Vec } from '../core/types.js';
import { comprimento, dist, fmtMm, mesmoPonto, normalizar, sub } from '../core/geom.js';
import { espessuraEfetiva } from '../core/project.js';
import type { Vista } from './vista.js';
import type { Previa } from '../core/ferramentas.js';

const AZUL = '#2f6fed';
const TINTA = '#1b1f27';

export interface EstadoDesenho {
  projeto: Projeto;
  selecionados: Set<string>;
  previa: Previa;
  tipoPrevia: 'parede' | 'linha';
  snap: Vec | null;
  cursor: Vec | null;
}

function quad(p: Projeto, w: Parede, todas: Parede[]): Vec[] {
  const t = espessuraEfetiva(p, w);
  let a = w.a, b = w.b;
  const d = normalizar(sub(b, a));
  const n = { x: -d.y, y: d.x };
  const ext = t / 2;
  const compartilha = (pt: Vec): boolean => todas.some((o) => o !== w && (mesmoPonto(o.a, pt) || mesmoPonto(o.b, pt)));
  if (compartilha(a)) a = { x: a.x - d.x * ext, y: a.y - d.y * ext };
  if (compartilha(b)) b = { x: b.x + d.x * ext, y: b.y + d.y * ext };
  const h = t / 2;
  return [
    { x: a.x + n.x * h, y: a.y + n.y * h },
    { x: b.x + n.x * h, y: b.y + n.y * h },
    { x: b.x - n.x * h, y: b.y - n.y * h },
    { x: a.x - n.x * h, y: a.y - n.y * h },
  ];
}

function caminho(ctx: CanvasRenderingContext2D, vista: Vista, pts: Vec[]): void {
  ctx.beginPath();
  pts.forEach((p, i) => {
    const s = vista.paraTela(p);
    if (i === 0) ctx.moveTo(s.x, s.y);
    else ctx.lineTo(s.x, s.y);
  });
  ctx.closePath();
}

function grade(ctx: CanvasRenderingContext2D, vista: Vista): void {
  const tl = vista.paraMundo({ x: 0, y: 0 });
  const br = vista.paraMundo({ x: vista.largura, y: vista.altura });
  const desenhar = (passo: number, cor: string): void => {
    if (passo * vista.zoom < 7) return;
    ctx.strokeStyle = cor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = Math.ceil(tl.x / passo) * passo; x <= br.x; x += passo) {
      const sx = Math.round(vista.paraTela({ x, y: 0 }).x) + 0.5;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, vista.altura);
    }
    for (let y = Math.ceil(br.y / passo) * passo; y <= tl.y; y += passo) {
      const sy = Math.round(vista.paraTela({ x: 0, y }).y) + 0.5;
      ctx.moveTo(0, sy);
      ctx.lineTo(vista.largura, sy);
    }
    ctx.stroke();
  };
  desenhar(100, '#eceef2');
  desenhar(1000, '#d9dde5');
}

function rotulo(ctx: CanvasRenderingContext2D, texto: string, x: number, y: number, cor = TINTA, fundo = true): void {
  ctx.font = '600 12px Inter, "Segoe UI", system-ui, sans-serif';
  const w = ctx.measureText(texto).width;
  if (fundo) {
    ctx.fillStyle = 'rgba(245,246,248,.88)';
    ctx.fillRect(x - w / 2 - 3, y - 9, w + 6, 18);
  }
  ctx.fillStyle = cor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(texto, x, y);
}

export function desenhar(ctx: CanvasRenderingContext2D, vista: Vista, est: EstadoDesenho): void {
  ctx.clearRect(0, 0, vista.largura, vista.altura);
  ctx.fillStyle = '#f5f6f8';
  ctx.fillRect(0, 0, vista.largura, vista.altura);
  grade(ctx, vista);

  // origem
  const o = vista.paraTela({ x: 0, y: 0 });
  ctx.strokeStyle = '#c3c8d3';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(o.x - 7, o.y);
  ctx.lineTo(o.x + 7, o.y);
  ctx.moveTo(o.x, o.y - 7);
  ctx.lineTo(o.x, o.y + 7);
  ctx.stroke();

  const { projeto: p, selecionados: sel } = est;

  // linhas auxiliares
  const linha = (l: Linha): void => {
    const a = vista.paraTela(l.a), b = vista.paraTela(l.b);
    ctx.strokeStyle = sel.has(l.id) ? AZUL : '#8a93a6';
    ctx.lineWidth = sel.has(l.id) ? 2 : 1.2;
    ctx.setLineDash([8, 5]);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.setLineDash([]);
  };
  p.linhas.forEach(linha);

  // paredes: 1) contorno escuro, 2) preenchimento claro (une os cantos sem linhas internas)
  const quads = p.paredes.map((w) => ({ w, q: quad(p, w, p.paredes) }));
  for (const { w, q } of quads) {
    caminho(ctx, vista, q);
    ctx.lineJoin = 'miter';
    ctx.lineWidth = 3;
    ctx.strokeStyle = sel.has(w.id) ? AZUL : TINTA;
    ctx.fillStyle = sel.has(w.id) ? AZUL : TINTA;
    ctx.fill();
    ctx.stroke();
  }
  for (const { w, q } of quads) {
    caminho(ctx, vista, q);
    ctx.fillStyle = sel.has(w.id) ? '#dbe7ff' : '#dcdfe5';
    ctx.fill();
  }
  // eixo
  ctx.setLineDash([10, 4, 2, 4]);
  ctx.strokeStyle = '#9aa3b5';
  ctx.lineWidth = 1;
  for (const w of p.paredes) {
    const a = vista.paraTela(w.a), b = vista.paraTela(w.b);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  // cotas de comprimento
  for (const w of p.paredes) {
    const a = vista.paraTela(w.a), b = vista.paraTela(w.b);
    const comp = dist(w.a, w.b);
    if (comp * vista.zoom < 50) continue;
    const t = espessuraEfetiva(p, w);
    const d = normalizar(sub(w.b, w.a));
    let n = { x: -d.y, y: d.x };
    // cota para fora do mapa: lado oposto ao centro do desenho
    if (p.paredes.length > 1) {
      const cx = p.paredes.reduce((s, q) => s + (q.a.x + q.b.x) / 2, 0) / p.paredes.length;
      const cy = p.paredes.reduce((s, q) => s + (q.a.y + q.b.y) / 2, 0) / p.paredes.length;
      const mx = (w.a.x + w.b.x) / 2, my = (w.a.y + w.b.y) / 2;
      if ((mx - cx) * n.x + (my - cy) * n.y < 0) n = { x: -n.x, y: -n.y };
    }
    const off = t / 2 * vista.zoom + 16;
    rotulo(ctx, fmtMm(comp), (a.x + b.x) / 2 + n.x * off, (a.y + b.y) / 2 - n.y * off);
  }

  // prévia
  if (est.previa) {
    const a = vista.paraTela(est.previa.de), b = vista.paraTela(est.previa.ate);
    ctx.strokeStyle = AZUL;
    ctx.lineWidth = est.tipoPrevia === 'parede' ? 3 : 1.5;
    ctx.setLineDash([9, 5]);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.setLineDash([]);
    const c = comprimento(sub(est.previa.ate, est.previa.de));
    if (c > 1) rotulo(ctx, fmtMm(c), (a.x + b.x) / 2, (a.y + b.y) / 2 - 18, AZUL);
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = AZUL;
    ctx.lineWidth = 2;
    for (const s of [a, b]) {
      ctx.beginPath();
      ctx.rect(s.x - 4, s.y - 4, 8, 8);
      ctx.fill();
      ctx.stroke();
    }
  }

  // alças da seleção
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = AZUL;
  ctx.lineWidth = 2;
  for (const o2 of [...p.paredes, ...p.linhas]) {
    if (!sel.has(o2.id)) continue;
    for (const pt of [o2.a, o2.b]) {
      const s = vista.paraTela(pt);
      ctx.beginPath();
      ctx.rect(s.x - 4, s.y - 4, 8, 8);
      ctx.fill();
      ctx.stroke();
    }
  }

  // marcador de snap
  if (est.snap) {
    const s = vista.paraTela(est.snap);
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(s.x, s.y, 7, 0, Math.PI * 2);
    ctx.stroke();
  }
}
