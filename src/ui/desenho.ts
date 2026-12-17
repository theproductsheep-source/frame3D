import type { Abertura, Linha, Parede, Projeto, Vec } from '../core/types.js';
import { comprimento, dist, fmtMm, mesmoPonto, normalizar, sub } from '../core/geom.js';
import { espessuraEfetiva } from '../core/project.js';
import { geomAbertura, rotuloAbertura } from '../core/aberturas.js';
import type { Ambiente } from '../core/ambientes.js';
import type { Peca } from '../core/estrutura.js';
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
  ambientes: Ambiente[];
  pecas: Peca[];
  fantasma: Abertura | null;
  retangulo: { a: Vec; b: Vec } | null;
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

function rotulo(ctx: CanvasRenderingContext2D, texto: string, x: number, y: number, cor = TINTA, fundo = true, tam = 12): void {
  ctx.font = '600 ' + tam + 'px Inter, "Segoe UI", system-ui, sans-serif';
  const w = ctx.measureText(texto).width;
  if (fundo) {
    ctx.fillStyle = 'rgba(245,246,248,.88)';
    ctx.fillRect(x - w / 2 - 3, y - tam / 2 - 3, w + 6, tam + 6);
  }
  ctx.fillStyle = cor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(texto, x, y);
}

function linhaTela(ctx: CanvasRenderingContext2D, vista: Vista, a: Vec, b: Vec): void {
  const sa = vista.paraTela(a), sb = vista.paraTela(b);
  ctx.beginPath();
  ctx.moveTo(sa.x, sa.y);
  ctx.lineTo(sb.x, sb.y);
  ctx.stroke();
}

/** Desenha porta/janela na planta: vão aberto na parede, folha e arco da porta, vidro da janela. */
function desenharAbertura(ctx: CanvasRenderingContext2D, vista: Vista, p: Projeto, ab: Abertura, cor: string, alpha: number, etiqueta: boolean): void {
  const g = geomAbertura(p, ab);
  if (!g) return;
  const h = g.t / 2;
  const off = (q: Vec, k: number): Vec => ({ x: q.x + g.n.x * k, y: q.y + g.n.y * k });
  ctx.save();
  ctx.globalAlpha = alpha;
  caminho(ctx, vista, [off(g.a, h + 1), off(g.b, h + 1), off(g.b, -h - 1), off(g.a, -h - 1)]);
  ctx.fillStyle = '#fafbfc';
  ctx.fill();
  ctx.strokeStyle = cor;
  ctx.lineWidth = 2.5;
  linhaTela(ctx, vista, off(g.a, h), off(g.a, -h));
  linhaTela(ctx, vista, off(g.b, h), off(g.b, -h));
  ctx.lineWidth = 1.4;
  if (ab.tipo === 'janela') {
    for (const k of [h * 0.55, 0, -h * 0.55]) linhaTela(ctx, vista, off(g.a, k), off(g.b, k));
  } else {
    linhaTela(ctx, vista, off(g.a, h), off(g.b, h));
    linhaTela(ctx, vista, off(g.a, -h), off(g.b, -h));
    const hinge = ab.dobradica === 'inicio' ? g.a : g.b;
    const livre = ab.dobradica === 'inicio' ? g.b : g.a;
    const e = normalizar(sub(livre, hinge));
    const nn = { x: g.n.x * ab.lado, y: g.n.y * ab.lado };
    const W = ab.largura;
    const ponta = { x: hinge.x + nn.x * W, y: hinge.y + nn.y * W };
    ctx.lineWidth = 2;
    linhaTela(ctx, vista, hinge, ponta);
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    for (let i = 0; i <= 16; i++) {
      const th = (i / 16) * (Math.PI / 2);
      const q = { x: hinge.x + (e.x * Math.cos(th) + nn.x * Math.sin(th)) * W, y: hinge.y + (e.y * Math.cos(th) + nn.y * Math.sin(th)) * W };
      const s = vista.paraTela(q);
      if (i === 0) ctx.moveTo(s.x, s.y);
      else ctx.lineTo(s.x, s.y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
  if (etiqueta && ab.largura * vista.zoom > 30) {
    const s = vista.paraTela(off(g.centro, (-h - 160) * 1));
    const lado = vista.paraTela(off(g.centro, h + 160));
    // etiqueta do lado oposto ao da porta
    const pt = ab.lado === 1 ? s : lado;
    rotulo(ctx, rotuloAbertura(p, ab), pt.x, pt.y, cor, false, 11);
  }
}

export function desenhar(ctx: CanvasRenderingContext2D, vista: Vista, est: EstadoDesenho): void {
  ctx.clearRect(0, 0, vista.largura, vista.altura);
  ctx.fillStyle = '#f5f6f8';
  ctx.fillRect(0, 0, vista.largura, vista.altura);
  grade(ctx, vista);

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

  // ambientes (piso)
  for (const a of est.ambientes) {
    caminho(ctx, vista, a.interno);
    ctx.fillStyle = 'rgba(47,111,237,0.07)';
    ctx.fill();
  }

  // linhas auxiliares
  const linha = (l: Linha): void => {
    ctx.strokeStyle = sel.has(l.id) ? AZUL : '#8a93a6';
    ctx.lineWidth = sel.has(l.id) ? 2 : 1.2;
    ctx.setLineDash([8, 5]);
    linhaTela(ctx, vista, l.a, l.b);
    ctx.setLineDash([]);
  };
  p.linhas.forEach(linha);

  // paredes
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
  // estrutura (montantes cortados na altura de 1,2 m)
  if (vista.zoom >= 0.05) {
    ctx.fillStyle = '#4b5563';
    for (const pc of est.pecas) {
      if (!(pc.tipo === 'montante' || pc.tipo === 'encontro' || pc.tipo === 'ombreira-montante' || pc.tipo === 'ombreira-apoio')) continue;
      const u = { x: pc.ux, y: pc.uy }, n = { x: -pc.uy, y: pc.ux };
      const hu = pc.lu / 2, hn = pc.ln / 2;
      caminho(ctx, vista, [
        { x: pc.cx - u.x * hu - n.x * hn, y: pc.cy - u.y * hu - n.y * hn },
        { x: pc.cx + u.x * hu - n.x * hn, y: pc.cy + u.y * hu - n.y * hn },
        { x: pc.cx + u.x * hu + n.x * hn, y: pc.cy + u.y * hu + n.y * hn },
        { x: pc.cx - u.x * hu + n.x * hn, y: pc.cy - u.y * hu + n.y * hn },
      ]);
      ctx.fill();
    }
  }
  // aberturas
  for (const ab of p.aberturas) desenharAbertura(ctx, vista, p, ab, sel.has(ab.id) ? AZUL : '#0f766e', 1, true);
  if (est.fantasma) desenharAbertura(ctx, vista, p, est.fantasma, AZUL, 0.75, false);

  // eixos
  ctx.setLineDash([10, 4, 2, 4]);
  ctx.strokeStyle = '#9aa3b5';
  ctx.lineWidth = 1;
  for (const w of p.paredes) linhaTela(ctx, vista, w.a, w.b);
  ctx.setLineDash([]);

  // cotas
  const cx = p.paredes.length ? p.paredes.reduce((s, q) => s + (q.a.x + q.b.x) / 2, 0) / p.paredes.length : 0;
  const cy = p.paredes.length ? p.paredes.reduce((s, q) => s + (q.a.y + q.b.y) / 2, 0) / p.paredes.length : 0;
  for (const w of p.paredes) {
    const comp = dist(w.a, w.b);
    if (comp * vista.zoom < 50) continue;
    const t = espessuraEfetiva(p, w);
    const d = normalizar(sub(w.b, w.a));
    let n = { x: -d.y, y: d.x };
    const mx = (w.a.x + w.b.x) / 2, my = (w.a.y + w.b.y) / 2;
    if (p.paredes.length > 1 && (mx - cx) * n.x + (my - cy) * n.y < 0) n = { x: -n.x, y: -n.y };
    const off = (t / 2) * vista.zoom + 16;
    const a = vista.paraTela(w.a), b = vista.paraTela(w.b);
    rotulo(ctx, fmtMm(comp), (a.x + b.x) / 2 + n.x * off, (a.y + b.y) / 2 - n.y * off);
    const ops = p.aberturas.filter((x) => x.paredeId === w.id).sort((x, y) => x.pos - y.pos);
    if (ops.length && vista.zoom >= 0.04) {
      const off2 = off + 22;
      const pts = [0];
      for (const ab of ops) pts.push(ab.pos, ab.pos + ab.largura);
      pts.push(comp);
      const pw = (s: number): Vec => ({ x: w.a.x + d.x * s, y: w.a.y + d.y * s });
      const dsl = (q: Vec): Vec => {
        const s = vista.paraTela(q);
        return { x: s.x + n.x * off2, y: s.y - n.y * off2 };
      };
      ctx.strokeStyle = '#6b7280';
      ctx.lineWidth = 1;
      const ini = dsl(pw(0)), fim = dsl(pw(comp));
      ctx.beginPath();
      ctx.moveTo(ini.x, ini.y);
      ctx.lineTo(fim.x, fim.y);
      for (const s of pts) {
        const q = dsl(pw(s));
        ctx.moveTo(q.x - n.x * 5 - n.x * 0, q.y + n.y * 5);
        ctx.lineTo(q.x + n.x * 5, q.y - n.y * 5);
      }
      ctx.stroke();
      for (let i = 0; i + 1 < pts.length; i++) {
        const seg = pts[i + 1] - pts[i];
        if (seg < 1 || seg * vista.zoom < 26) continue;
        const m = dsl(pw((pts[i] + pts[i + 1]) / 2));
        rotulo(ctx, fmtMm(Math.round(seg)), m.x + n.x * 10, m.y - n.y * 10, '#374151', true, 11);
      }
    }
  }

  // nomes e áreas dos ambientes
  if (vista.zoom >= 0.03) {
    for (const a of est.ambientes) {
      const s = vista.paraTela(a.centro);
      rotulo(ctx, a.nome, s.x, s.y - 9, '#1f3d8a', false, 13);
      rotulo(ctx, a.area.toFixed(2).replace('.', ',') + ' m²', s.x, s.y + 9, '#1f3d8a', false, 12);
    }
  }

  // prévia de parede/linha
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
  // prévia de ambiente retangular
  if (est.retangulo) {
    const { a, b } = est.retangulo;
    caminho(ctx, vista, [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }]);
    ctx.fillStyle = 'rgba(47,111,237,0.10)';
    ctx.fill();
    ctx.strokeStyle = AZUL;
    ctx.lineWidth = 2;
    ctx.setLineDash([9, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
    const sa = vista.paraTela(a), sb = vista.paraTela(b);
    const w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
    rotulo(ctx, fmtMm(Math.round(w)), (sa.x + sb.x) / 2, Math.min(sa.y, sb.y) - 14, AZUL);
    rotulo(ctx, fmtMm(Math.round(h)), Math.max(sa.x, sb.x) + 28, (sa.y + sb.y) / 2, AZUL);
    rotulo(ctx, ((w * h) / 1e6).toFixed(2).replace('.', ',') + ' m²', (sa.x + sb.x) / 2, (sa.y + sb.y) / 2, AZUL, false, 14);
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

  if (est.snap) {
    const s = vista.paraTela(est.snap);
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(s.x, s.y, 7, 0, Math.PI * 2);
    ctx.stroke();
  }
}
