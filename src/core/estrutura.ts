import type { Projeto, Vec } from './types.js';
import { mesmoPonto, normalizar, sub, distPontoSegmento } from './geom.js';
import { alturaEfetiva, comprimentoParede, espessuraEfetiva, perfilEfetivo } from './project.js';
import { guiaDoMontante, perfilPorId } from './perfis.js';
import { rotuloAbertura } from './aberturas.js';

/**
 * Geração automática da estrutura (montantes, guias, ombreiras, vergas, peitoris).
 * Regras PRESCRITIVAS e PROVISÓRIAS tiradas do manual (folhas 12–16) — ver REGRAS e a marca (*).
 * Pré-dimensionamento: não substitui projeto estrutural.
 */
export const REGRAS = {
  /** corte do montante = altura − 5 mm (assenta dentro das guias) */
  folgaMontante: 5,
  espessuraChapa: 0.95,
  /** altura da mesa da guia */
  alturaGuia: 38,
  /** largura da caixa da verga (2 × mesa do Ue) */
  larguraVerga: 80,
  /** barra comercial máxima (mm) */
  barraMax: 6000,
  /** parede acima deste comprimento pede contraventamento (*) */
  paredeLongaSemContraventamento: 6000,
  /** vão máximo da verga em caixa, por perfil (*) */
  vaoMaxVerga: { ue70: 1200, ue90: 1800, ue140: 2700, ue200: 3600 } as Record<string, number>,
};

export type TipoPeca =
  | 'montante' | 'encontro' | 'ombreira-montante' | 'ombreira-apoio'
  | 'guia-inferior' | 'guia-superior' | 'verga' | 'peitoril' | 'curto-superior' | 'curto-inferior';

export interface Peca {
  id: string;
  paredeId: string;
  tipo: TipoPeca;
  nome: string;
  /** nome do perfil, ex.: "Ue 90" ou "U 92×38" */
  perfil: string;
  comprimento: number;
  /** quantas peças físicas esta entrada representa (verga em caixa = 2) */
  mult: number;
  /** massa linear de UMA peça (kg/m) */
  kgm: number;
  /** caixa orientada: centro, direção ao longo da parede (ux,uy), dimensões ao longo, através e vertical */
  cx: number; cy: number; cz: number;
  ux: number; uy: number;
  lu: number; ln: number; lz: number;
  provisorio: boolean;
}

export interface Aviso {
  texto: string;
  paredeId?: string;
}

export interface Estrutura {
  pecas: Peca[];
  avisos: Aviso[];
  extensoes: Map<string, { a: number; b: number }>;
}

const num = (id: string): number => Number(id.replace(/\D/g, ''));
const cross = (a: Vec, b: Vec): number => a.x * b.y - a.y * b.x;
const dot = (a: Vec, b: Vec): number => a.x * b.x + a.y * b.y;

/** kg/m de um perfil laminado/dobrado: chapa 0,95 mm, aço 7850 kg/m³, −1,5 % de cantos. */
export function massaLinear(secao: 'Ue' | 'U', alma: number, mesa: number, enrijecedor: number): number {
  const perim = secao === 'Ue' ? alma + 2 * mesa + 2 * enrijecedor : alma + 2 * mesa;
  return REGRAS.espessuraChapa * perim * 7.85e-3 * 0.985;
}

/**
 * Quanto cada ponta de parede avança (+) ou recua (−) no encontro com outras paredes.
 * Cantos em L: a parede de menor id passa até a face externa; as outras recuam meia espessura da primeira.
 * Encontros em T: a parede que chega recua meia espessura da que passa.
 */
export function extensoes(p: Projeto): { ext: Map<string, { a: number; b: number }>; encontros: Map<string, number[]> } {
  const ext = new Map<string, { a: number; b: number }>();
  const encontros = new Map<string, number[]>();
  for (const w of p.paredes) ext.set(w.id, { a: 0, b: 0 });
  for (const w of p.paredes) {
    for (const fim of ['a', 'b'] as const) {
      const P = w[fim];
      const dw = normalizar(fim === 'a' ? sub(w.b, w.a) : sub(w.a, w.b));
      const grupo: { o: typeof w; d: Vec }[] = [];
      let espT = 0;
      let through: typeof w | null = null;
      for (const o of p.paredes) {
        if (o === w) continue;
        if (mesmoPonto(o.a, P)) grupo.push({ o, d: normalizar(sub(o.b, o.a)) });
        else if (mesmoPonto(o.b, P)) grupo.push({ o, d: normalizar(sub(o.a, o.b)) });
        else if (distPontoSegmento(P, o.a, o.b) <= 0.5) {
          if (espessuraEfetiva(p, o) / 2 > espT) {
            espT = espessuraEfetiva(p, o) / 2;
            through = o;
          }
        }
      }
      let e = 0;
      const oposto = (d1: Vec, d2: Vec): boolean => Math.abs(cross(d1, d2)) < 1e-3 && dot(d1, d2) < 0;
      if (espT > 0 && through) {
        e = -espT;
        const dir = normalizar(sub(through.b, through.a));
        const s = (P.x - through.a.x) * dir.x + (P.y - through.a.y) * dir.y;
        const lista = encontros.get(through.id) ?? [];
        if (!lista.some((x) => Math.abs(x - s) < 1)) lista.push(s);
        encontros.set(through.id, lista);
      } else if (grupo.length > 0) {
        if (grupo.some((g) => oposto(dw, g.d))) e = 0; // continuação em linha reta
        else {
          const pares: typeof w[] = [];
          for (let i = 0; i < grupo.length; i++)
            for (let j = i + 1; j < grupo.length; j++) if (oposto(grupo[i].d, grupo[j].d)) pares.push(grupo[i].o, grupo[j].o);
          if (pares.length > 0) e = -Math.max(...pares.map((o) => espessuraEfetiva(p, o))) / 2;
          else {
            const todos = [w, ...grupo.map((g) => g.o)];
            const vencedor = todos.reduce((m, o) => (num(o.id) < num(m.id) ? o : m));
            e = vencedor === w ? Math.max(...grupo.map((g) => espessuraEfetiva(p, g.o))) / 2 : -espessuraEfetiva(p, vencedor) / 2;
          }
        }
      }
      ext.get(w.id)![fim] = e;
    }
  }
  return { ext, encontros };
}

export function gerarEstrutura(p: Projeto): Estrutura {
  const { ext, encontros } = extensoes(p);
  const pecas: Peca[] = [];
  const avisos: Aviso[] = [];
  let cont = 0;
  let usaProvisorio = false;

  p.paredes.forEach((w, iw) => {
    const rot = 'Parede ' + (iw + 1);
    const L = comprimentoParede(w);
    const e = ext.get(w.id)!;
    const s0 = -e.a, s1 = L + e.b;
    const dir = normalizar(sub(w.b, w.a));
    const perfil = perfilPorId(perfilEfetivo(p, w));
    const guia = guiaDoMontante(perfil.id);
    const H = alturaEfetiva(p, w);
    const esp = p.padrao.espacamento;
    const mesa = perfil.mesa, bit = perfil.bitola;
    const kgUe = massaLinear('Ue', bit, mesa, perfil.enrijecedor);
    const kgU = massaLinear('U', guia.alma, guia.mesa, 0);
    const nomeGuia = 'U ' + guia.alma + '×' + guia.mesa;
    const ops = p.aberturas.filter((a) => a.paredeId === w.id).sort((a, b) => a.pos - b.pos);
    if (perfil.provisorio) usaProvisorio = true;
    usaProvisorio = true; // a guia é sempre provisória (*)

    const caixa = (tipo: TipoPeca, nome: string, perfilNome: string, kgm: number, comp: number, mult: number,
      s: number, zc: number, lu: number, ln: number, lz: number, prov = false): void => {
      pecas.push({
        id: w.id + '#' + ++cont, paredeId: w.id, tipo, nome, perfil: perfilNome, comprimento: Math.round(comp * 10) / 10, mult, kgm,
        cx: w.a.x + dir.x * s, cy: w.a.y + dir.y * s, cz: zc, ux: dir.x, uy: dir.y, lu, ln, lz, provisorio: prov,
      });
    };
    const usados: number[] = [];
    const vertical = (tipo: TipoPeca, nome: string, s: number, z0: number, z1: number): void => {
      if (z1 - z0 < 50) return;
      if (s - mesa / 2 < s0 - 0.5 || s + mesa / 2 > s1 + 0.5) return;
      if (usados.some((u) => Math.abs(u - s) < mesa - 2) && (tipo === 'montante' || tipo === 'encontro')) return;
      usados.push(s);
      caixa(tipo, nome, perfil.nome, kgUe, z1 - z0, 1, s, (z0 + z1) / 2, mesa, bit, z1 - z0, perfil.provisorio);
    };

    // 1) ombreiras e vergas das aberturas
    const zonas: [number, number][] = [];
    let encostada = false;
    for (const ab of ops) {
      const topo = ab.tipo === 'porta' ? ab.altura : ab.peitoril + ab.altura;
      const a0 = ab.pos, a1 = ab.pos + ab.largura;
      zonas.push([a0 - 2 * mesa, a1 + 2 * mesa]);
      const lados: [number, number][] = [[a0 - mesa / 2, -1], [a1 + mesa / 2, 1]];
      for (const [sj, sgn] of lados) {
        const antes = pecas.length;
        vertical('ombreira-apoio', 'Ombreira (montante de apoio)', sj, REGRAS.folgaMontante / 2, topo);
        vertical('ombreira-montante', 'Ombreira (montante externo)', sj + sgn * mesa, REGRAS.folgaMontante / 2, H - REGRAS.folgaMontante / 2);
        if (pecas.length - antes < 2) encostada = true;
      }
      const vergaZ = topo + bit / 2;
      caixa('verga', 'Verga (caixa 2× ' + perfil.nome + ')', perfil.nome, kgUe, ab.largura + 2 * mesa, 2,
        ab.pos + ab.largura / 2, vergaZ, ab.largura + 2 * mesa, REGRAS.larguraVerga, bit, perfil.provisorio);
      if (topo + bit > H - REGRAS.folgaMontante)
        avisos.push({ texto: rotuloAbertura(p, ab) + ' (' + rot + '): abertura alta demais — a verga não cabe sob a guia superior.', paredeId: w.id });
      const limite = REGRAS.vaoMaxVerga[perfil.id] ?? 1800;
      if (ab.largura > limite)
        avisos.push({ texto: rotuloAbertura(p, ab) + ' (' + rot + '): vão de ' + ab.largura + ' mm acima do limite da verga (' + limite + ' mm) (*).', paredeId: w.id });
      if (ab.pos < 200 || ab.pos + ab.largura > L - 200)
        avisos.push({ texto: rotuloAbertura(p, ab) + ' (' + rot + '): abertura a menos de 200 mm do canto da parede.', paredeId: w.id });
      if (ab.tipo === 'janela') {
        caixa('peitoril', 'Peitoril (guia)', nomeGuia, kgU, ab.largura, 1, ab.pos + ab.largura / 2, ab.peitoril - REGRAS.alturaGuia / 2,
          ab.largura, guia.alma, REGRAS.alturaGuia, true);
      }
    }
    for (let i = 0; i < ops.length; i++)
      for (let j = i + 1; j < ops.length; j++)
        if (ops[j].pos - (ops[i].pos + ops[i].largura) < 2 * (2 * mesa) + 2)
          avisos.push({ texto: rotuloAbertura(p, ops[i]) + ' e ' + rotuloAbertura(p, ops[j]) + ' (' + rot + '): aberturas muito próximas — ombreiras se sobrepõem.', paredeId: w.id });
    if (encostada) avisos.push({ texto: rot + ': abertura encostada na ponta — ombreira incompleta.', paredeId: w.id });

    // 2) montantes das pontas, encontros em T e grade de espaçamento
    vertical('montante', 'Montante', s0 + mesa / 2, REGRAS.folgaMontante / 2, H - REGRAS.folgaMontante / 2);
    vertical('montante', 'Montante', s1 - mesa / 2, REGRAS.folgaMontante / 2, H - REGRAS.folgaMontante / 2);
    for (const s of encontros.get(w.id) ?? [])
      vertical('encontro', 'Montante de encontro (T)', s, REGRAS.folgaMontante / 2, H - REGRAS.folgaMontante / 2);
    const nz = (s: number): boolean => !zonas.some(([z0, z1]) => s + mesa / 2 > z0 && s - mesa / 2 < z1);
    const grade: number[] = [];
    for (let k = 1; s0 + k * esp < s1 - mesa; k++) grade.push(s0 + k * esp);
    for (const s of grade) if (nz(s)) vertical('montante', 'Montante', s, REGRAS.folgaMontante / 2, H - REGRAS.folgaMontante / 2);

    // 3) montantes curtos acima da verga e abaixo do peitoril
    for (const ab of ops) {
      const topo = ab.tipo === 'porta' ? ab.altura : ab.peitoril + ab.altura;
      for (const s of grade) {
        if (s - mesa / 2 < ab.pos || s + mesa / 2 > ab.pos + ab.largura) continue;
        vertical('curto-superior', 'Montante curto (sobre a verga)', s, topo + bit, H - REGRAS.folgaMontante / 2);
        if (ab.tipo === 'janela') vertical('curto-inferior', 'Montante curto (sob o peitoril)', s, REGRAS.folgaMontante / 2, ab.peitoril - REGRAS.alturaGuia);
      }
    }

    // 4) guias (a inferior é interrompida nas portas)
    const trechos: [number, number][] = [];
    let cur = s0;
    for (const ab of ops.filter((a) => a.tipo === 'porta')) {
      if (ab.pos > cur) trechos.push([cur, ab.pos]);
      cur = Math.max(cur, ab.pos + ab.largura);
    }
    if (s1 > cur) trechos.push([cur, s1]);
    for (const [a, b] of trechos)
      if (b - a > 10) caixa('guia-inferior', 'Guia inferior', nomeGuia, kgU, b - a, 1, (a + b) / 2, REGRAS.alturaGuia / 2, b - a, guia.alma, REGRAS.alturaGuia, true);
    caixa('guia-superior', 'Guia superior', nomeGuia, kgU, s1 - s0, 1, (s0 + s1) / 2, H - REGRAS.alturaGuia / 2, s1 - s0, guia.alma, REGRAS.alturaGuia, true);

    if (s1 - s0 > REGRAS.barraMax)
      avisos.push({ texto: rot + ': guia de ' + Math.round(s1 - s0) + ' mm passa da barra comercial de ' + REGRAS.barraMax + ' mm — prever emenda.', paredeId: w.id });
    if (L > REGRAS.paredeLongaSemContraventamento)
      avisos.push({ texto: rot + ': parede longa (' + Math.round(L) + ' mm) sem contraventamento modelado (*).', paredeId: w.id });
    if (perfil.id === 'ue140' || perfil.id === 'ue200')
      avisos.push({ texto: rot + ': ' + perfil.nome + ' é perfil de laje/viga, não de parede.', paredeId: w.id });
    if (perfil.id === 'ue70')
      avisos.push({ texto: rot + ': Ue 70 é para divisórias leves (*) — confirme o uso.', paredeId: w.id });
  });
  for (const ab of p.aberturas) if (!p.paredes.some((w) => w.id === ab.paredeId)) avisos.push({ texto: 'Abertura sem parede.' });
  if (usaProvisorio && p.paredes.length > 0)
    avisos.push({ texto: '(*) Valores provisórios em uso: guia (alma = bitola + 2 mm, mesa 38 mm), vergas e ombreiras.' });
  return { pecas, avisos, extensoes: ext };
}

