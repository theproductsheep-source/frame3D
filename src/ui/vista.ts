import type { Vec } from '../core/types.js';

/** Câmera 2D: converte entre milímetros do mundo (y para cima) e pixels da tela. */
export class Vista {
  centro: Vec = { x: 2000, y: 1250 };
  zoom = 0.12; // pixels por mm
  largura = 800;
  altura = 600;

  paraTela(p: Vec): Vec {
    return {
      x: (p.x - this.centro.x) * this.zoom + this.largura / 2,
      y: this.altura / 2 - (p.y - this.centro.y) * this.zoom,
    };
  }

  paraMundo(s: Vec): Vec {
    return {
      x: (s.x - this.largura / 2) / this.zoom + this.centro.x,
      y: (this.altura / 2 - s.y) / this.zoom + this.centro.y,
    };
  }

  /** Aproxima/afasta mantendo o ponto da tela sob o cursor. */
  zoomEm(s: Vec, fator: number): void {
    const antes = this.paraMundo(s);
    this.zoom = Math.min(2, Math.max(0.01, this.zoom * fator));
    const depois = this.paraMundo(s);
    this.centro.x += antes.x - depois.x;
    this.centro.y += antes.y - depois.y;
  }

  mover(dxTela: number, dyTela: number): void {
    this.centro.x -= dxTela / this.zoom;
    this.centro.y += dyTela / this.zoom;
  }

  enquadrar(pontos: Vec[], margemPx = 90): void {
    if (pontos.length === 0) return;
    const xs = pontos.map((p) => p.x);
    const ys = pontos.map((p) => p.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const w = Math.max(maxX - minX, 500), h = Math.max(maxY - minY, 500);
    this.centro = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
    this.zoom = Math.min(2, Math.min((this.largura - 2 * margemPx) / w, (this.altura - 2 * margemPx) / h));
  }
}
