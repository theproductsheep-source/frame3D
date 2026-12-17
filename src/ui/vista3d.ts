import type { Peca, TipoPeca } from '../core/estrutura.js';
import type { Ambiente } from '../core/ambientes.js';

type V3 = [number, number, number];

const COR: Record<TipoPeca, V3> = {
  montante: [96, 140, 205],
  encontro: [70, 170, 150],
  'ombreira-montante': [229, 140, 60],
  'ombreira-apoio': [236, 170, 80],
  'guia-inferior': [75, 90, 120],
  'guia-superior': [75, 90, 120],
  verga: [190, 85, 85],
  peitoril: [150, 110, 190],
  'curto-superior': [130, 170, 225],
  'curto-inferior': [130, 170, 225],
};

/** Câmera ortográfica orbitável + rasterizador com z-buffer (sem dependências). */
export class Vista3D {
  yaw = (-50 * Math.PI) / 180;
  pitch = (32 * Math.PI) / 180;
  zoom = 0.1;
  alvo: V3 = [0, 0, 1000];
  panX = 0;
  panY = 0;
  largura = 800;
  altura = 600;
  private off = document.createElement('canvas');

  orbitar(dx: number, dy: number): void {
    this.yaw -= dx * 0.008;
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch + dy * 0.008));
  }
  mover(dx: number, dy: number): void {
    this.panX += dx;
    this.panY += dy;
  }
  aproximar(fator: number): void {
    this.zoom = Math.max(0.005, Math.min(2, this.zoom * fator));
  }
  preset(nome: 'iso' | 'topo' | 'frente' | 'lado'): void {
    const g = Math.PI / 180;
    if (nome === 'iso') [this.yaw, this.pitch] = [-50 * g, 32 * g];
    if (nome === 'topo') [this.yaw, this.pitch] = [-90 * g, 89 * g];
    if (nome === 'frente') [this.yaw, this.pitch] = [-90 * g, 0];
    if (nome === 'lado') [this.yaw, this.pitch] = [0, 0];
  }

  enquadrar(pecas: Peca[]): void {
    this.panX = this.panY = 0;
    if (pecas.length === 0) {
      this.alvo = [0, 0, 1000];
      this.zoom = 0.1;
      return;
    }
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z1 = 0;
    for (const p of pecas) {
      const r = Math.hypot(p.lu, p.ln) / 2;
      x0 = Math.min(x0, p.cx - r); x1 = Math.max(x1, p.cx + r);
      y0 = Math.min(y0, p.cy - r); y1 = Math.max(y1, p.cy + r);
      z1 = Math.max(z1, p.cz + p.lz / 2);
    }
    this.alvo = [(x0 + x1) / 2, (y0 + y1) / 2, z1 / 2];
    const diag = Math.hypot(x1 - x0, y1 - y0, z1);
    this.zoom = Math.min(this.largura, this.altura) / (diag * 0.8);
  }

  private base(): { r: V3; u: V3; c: V3 } {
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    return { r: [-sy, cy, 0], u: [-sp * cy, -sp * sy, cp], c: [cp * cy, cp * sy, sp] };
  }

  desenhar(ctx: CanvasRenderingContext2D, pecas: Peca[], ambientes: Ambiente[]): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const W = Math.max(2, Math.round(this.largura * dpr)), H = Math.max(2, Math.round(this.altura * dpr));
    const { r, u, c } = this.base();
    const k = this.zoom * dpr;
    const proj = (x: number, y: number, z: number): V3 => {
      const dx = x - this.alvo[0], dy = y - this.alvo[1], dz = z - this.alvo[2];
      return [
        W / 2 + this.panX * dpr + (dx * r[0] + dy * r[1] + dz * r[2]) * k,
        H / 2 + this.panY * dpr - (dx * u[0] + dy * u[1] + dz * u[2]) * k,
        dx * c[0] + dy * c[1] + dz * c[2],
      ];
    };
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.fillStyle = '#eef0f4';
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    // piso dos ambientes e grade
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#d9dde5';
    const desenhaGrade = (): void => {
      const passo = 1000, n = 30;
      ctx.beginPath();
      const cx = Math.round(this.alvo[0] / passo) * passo, cyy = Math.round(this.alvo[1] / passo) * passo;
      for (let i = -n; i <= n; i++) {
        const a = proj(cx + i * passo, cyy - n * passo, 0), b = proj(cx + i * passo, cyy + n * passo, 0);
        ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
        const a2 = proj(cx - n * passo, cyy + i * passo, 0), b2 = proj(cx + n * passo, cyy + i * passo, 0);
        ctx.moveTo(a2[0], a2[1]); ctx.lineTo(b2[0], b2[1]);
      }
      ctx.stroke();
    };
    desenhaGrade();
    ctx.fillStyle = 'rgba(47,111,237,0.10)';
    for (const a of ambientes) {
      ctx.beginPath();
      a.eixo.forEach((p, i) => {
        const s = proj(p.x, p.y, 0);
        if (i === 0) ctx.moveTo(s[0], s[1]);
        else ctx.lineTo(s[0], s[1]);
      });
      ctx.closePath();
      ctx.fill();
    }

    // z-buffer
    const zb = new Float32Array(W * H).fill(-1e30);
    const idb = new Int32Array(W * H).fill(-1);
    const px = new Uint8ClampedArray(W * H * 4);
    const L = (() => { const l: V3 = [0.35, -0.45, 0.82]; const n = Math.hypot(...l); return [l[0] / n, l[1] / n, l[2] / n] as V3; })();

    const tri = (a: V3, b: V3, d: V3, cor: V3, id: number): void => {
      const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], d[0]))), maxX = Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], d[0])));
      const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], d[1]))), maxY = Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], d[1])));
      const den = (b[1] - d[1]) * (a[0] - d[0]) + (d[0] - b[0]) * (a[1] - d[1]);
      if (Math.abs(den) < 1e-9) return;
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const fx = x + 0.5, fy = y + 0.5;
          const w0 = ((b[1] - d[1]) * (fx - d[0]) + (d[0] - b[0]) * (fy - d[1])) / den;
          const w1 = ((d[1] - a[1]) * (fx - d[0]) + (a[0] - d[0]) * (fy - d[1])) / den;
          const w2 = 1 - w0 - w1;
          if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
          const z = w0 * a[2] + w1 * b[2] + w2 * d[2];
          const i = y * W + x;
          if (z <= zb[i]) continue;
          zb[i] = z;
          idb[i] = id;
          px[i * 4] = cor[0]; px[i * 4 + 1] = cor[1]; px[i * 4 + 2] = cor[2]; px[i * 4 + 3] = 255;
        }
      }
    };

    pecas.forEach((p, id) => {
      const nU: V3 = [p.ux, p.uy, 0], nN: V3 = [-p.uy, p.ux, 0], nZ: V3 = [0, 0, 1];
      const hu = p.lu / 2, hn = p.ln / 2, hz = p.lz / 2;
      const corner = (su: number, sn: number, sz: number): V3 =>
        proj(p.cx + nU[0] * su * hu + nN[0] * sn * hn, p.cy + nU[1] * su * hu + nN[1] * sn * hn, p.cz + sz * hz);
      const co = [corner(-1, -1, -1), corner(1, -1, -1), corner(1, 1, -1), corner(-1, 1, -1),
        corner(-1, -1, 1), corner(1, -1, 1), corner(1, 1, 1), corner(-1, 1, 1)];
      const base = COR[p.tipo];
      // faces: [normal, vértices (anti-horário visto de fora)]
      const faces: [V3, number[]][] = [
        [nZ, [4, 5, 6, 7]], [[-nZ[0], -nZ[1], -1], [0, 3, 2, 1]],
        [nN, [3, 2, 6, 7]], [[-nN[0], -nN[1], 0], [0, 1, 5, 4]],
        [nU, [1, 2, 6, 5]], [[-nU[0], -nU[1], 0], [0, 4, 7, 3]],
      ];
      for (const [n, vs] of faces) {
        if (n[0] * c[0] + n[1] * c[1] + n[2] * c[2] <= 1e-6) continue;
        const sh = 0.45 + 0.55 * Math.max(0, n[0] * L[0] + n[1] * L[1] + n[2] * L[2]);
        const cor: V3 = [base[0] * sh, base[1] * sh, base[2] * sh];
        tri(co[vs[0]], co[vs[1]], co[vs[2]], cor, id);
        tri(co[vs[0]], co[vs[2]], co[vs[3]], cor, id);
      }
    });
    // contorno entre peças diferentes
    for (let y = 0; y < H - 1; y++) {
      for (let x = 0; x < W - 1; x++) {
        const i = y * W + x, a = idb[i];
        if (a < 0) continue;
        const bd = idb[i + 1], bb = idb[i + W];
        if ((bd !== a && bd !== -1 && zb[i] >= zb[i + 1]) || (bb !== a && bb !== -1 && zb[i] >= zb[i + W]) || bd === -1 || bb === -1) {
          px[i * 4] = px[i * 4] * 0.55; px[i * 4 + 1] = px[i * 4 + 1] * 0.55; px[i * 4 + 2] = px[i * 4 + 2] * 0.55;
        }
      }
    }
    this.off.width = W;
    this.off.height = H;
    this.off.getContext('2d')!.putImageData(new ImageData(px, W, H), 0, 0);
    ctx.drawImage(this.off, 0, 0, ctx.canvas.width, ctx.canvas.height);
  }
}
