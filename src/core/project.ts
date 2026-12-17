import type { Linha, Parede, Projeto, Vec } from './types.js';
import { dist, mesmoPonto } from './geom.js';
import { espessuraPadraoParede, perfilPorId } from './perfis.js';

export function criarProjeto(nome = 'Sem título'): Projeto {
  return {
    formato: 'frame3d',
    versao: 1,
    nome,
    unidade: 'mm',
    padrao: { perfil: 'ue90', espacamento: 400, altura: 2700 },
    paredes: [],
    linhas: [],
    aberturas: [],
    proximoId: 1,
  };
}

function novoId(p: Projeto, prefixo: string): string {
  return prefixo + p.proximoId++;
}

/** Adiciona uma parede. Devolve null se o comprimento for zero. */
export function adicionarParede(p: Projeto, a: Vec, b: Vec): Parede | null {
  if (mesmoPonto(a, b)) return null;
  const w: Parede = {
    id: novoId(p, 'p'),
    a: { x: a.x, y: a.y },
    b: { x: b.x, y: b.y },
    perfil: null,
    altura: null,
    espessura: null,
  };
  p.paredes.push(w);
  return w;
}

export function adicionarLinha(p: Projeto, a: Vec, b: Vec): Linha | null {
  if (mesmoPonto(a, b)) return null;
  const l: Linha = { id: novoId(p, 'l'), a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } };
  p.linhas.push(l);
  return l;
}

export function removerPorIds(p: Projeto, ids: string[]): void {
  const s = new Set(ids);
  p.paredes = p.paredes.filter((w) => !s.has(w.id));
  p.linhas = p.linhas.filter((l) => !s.has(l.id));
  p.aberturas = p.aberturas.filter((a) => !s.has(a.id) && !s.has(a.paredeId));
}

export const perfilEfetivo = (p: Projeto, w: Parede): string => w.perfil ?? p.padrao.perfil;
export const alturaEfetiva = (p: Projeto, w: Parede): number => w.altura ?? p.padrao.altura;
export const espessuraEfetiva = (p: Projeto, w: Parede): number =>
  w.espessura ?? espessuraPadraoParede(perfilEfetivo(p, w));
export const comprimentoParede = (w: Parede): number => dist(w.a, w.b);

/** Converte uma linha comum em parede (a linha deixa de existir). */
export function converterLinhaEmParede(p: Projeto, linhaId: string): Parede | null {
  const l = p.linhas.find((x) => x.id === linhaId);
  if (!l) return null;
  removerPorIds(p, [linhaId]);
  return adicionarParede(p, l.a, l.b);
}

export function serializar(p: Projeto): string {
  return JSON.stringify(p, null, 2);
}

/** Lê e valida um arquivo .frame3d. Lança Error com mensagem em português se for inválido. */
export function abrir(texto: string): Projeto {
  let o: unknown;
  try {
    o = JSON.parse(texto);
  } catch {
    throw new Error('O arquivo não é um JSON válido.');
  }
  const p = o as Partial<Projeto>;
  if (!p || p.formato !== 'frame3d') throw new Error('Este arquivo não é um projeto do Frame 3D.');
  if (p.versao !== 1) throw new Error('Versão do arquivo não suportada: ' + String(p.versao));
  if (!Array.isArray(p.paredes) || !Array.isArray(p.linhas) || !p.padrao) throw new Error('Projeto incompleto.');
  if (!Array.isArray(p.aberturas)) p.aberturas = [];
  p.aberturas = p.aberturas.filter((a) => p.paredes!.some((w) => w.id === a.paredeId));
  perfilPorId(p.padrao.perfil); // lança se o perfil não existir
  const ponto = (q: Vec | undefined): boolean => !!q && Number.isFinite(q.x) && Number.isFinite(q.y);
  for (const w of [...p.paredes, ...p.linhas]) {
    if (!ponto(w.a) || !ponto(w.b)) throw new Error('Há uma parede ou linha com coordenadas inválidas.');
  }
  return p as Projeto;
}

/** Histórico simples para desfazer/refazer (instantâneos do projeto). */
export class Historico {
  private pilha: string[] = [];
  private pos = -1;
  constructor(inicial: Projeto) {
    this.registrar(inicial);
  }
  registrar(p: Projeto): void {
    const s = JSON.stringify(p);
    if (this.pilha[this.pos] === s) return;
    this.pilha = this.pilha.slice(0, this.pos + 1);
    this.pilha.push(s);
    this.pos = this.pilha.length - 1;
    if (this.pilha.length > 200) {
      this.pilha.shift();
      this.pos--;
    }
  }
  desfazer(): Projeto | null {
    if (this.pos <= 0) return null;
    this.pos--;
    return JSON.parse(this.pilha[this.pos]) as Projeto;
  }
  refazer(): Projeto | null {
    if (this.pos >= this.pilha.length - 1) return null;
    this.pos++;
    return JSON.parse(this.pilha[this.pos]) as Projeto;
  }
}

/**
 * Cria um ambiente retangular a partir de duas quinas do espaço INTERNO.
 * As paredes são colocadas por fora do retângulo (eixo a meia espessura), então a área
 * interna é exatamente a desenhada. Devolve as 4 paredes (vazio se for pequeno demais).
 */
export function criarAmbienteRetangular(p: Projeto, p1: Vec, p2: Vec): Parede[] {
  const x0 = Math.min(p1.x, p2.x), x1 = Math.max(p1.x, p2.x);
  const y0 = Math.min(p1.y, p2.y), y1 = Math.max(p1.y, p2.y);
  if (x1 - x0 < 500 || y1 - y0 < 500) return [];
  const h = espessuraPadraoParede(p.padrao.perfil) / 2;
  const A = { x: x0 - h, y: y0 - h }, B = { x: x1 + h, y: y0 - h };
  const C = { x: x1 + h, y: y1 + h }, D = { x: x0 - h, y: y1 + h };
  const out: Parede[] = [];
  for (const [a, b] of [[A, B], [B, C], [C, D], [D, A]] as [Vec, Vec][]) {
    const w = adicionarParede(p, a, b);
    if (w) out.push(w);
  }
  return out;
}
