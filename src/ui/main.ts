import type { Abertura, Linha, Parede, Projeto, Vec } from '../core/types.js';
import { FerramentaCadeia, type Previa } from '../core/ferramentas.js';
import { distPontoSegmento, fmtMm, lerMedida, snapGrade, snapPontos } from '../core/geom.js';
import {
  abrir, alturaEfetiva, comprimentoParede, converterLinhaEmParede, criarAmbienteRetangular, criarProjeto,
  espessuraEfetiva, Historico, removerPorIds, serializar,
} from '../core/project.js';
import { PERFIS, guiaDoMontante } from '../core/perfis.js';
import { cabe, criarAbertura, geomAbertura, localizarParede, posicaoAjustada, PADRAO_JANELA, PADRAO_PORTA, rotuloAbertura } from '../core/aberturas.js';
import { detectarAmbientes, type Ambiente } from '../core/ambientes.js';
import { gerarEstrutura, type Estrutura } from '../core/estrutura.js';
import { agruparPecas, paraCsv, totais } from '../core/lista.js';
import { Vista } from './vista.js';
import { desenhar } from './desenho.js';
import { Vista3D } from './vista3d.js';
import { htmlLista } from './lista.js';

type Ferr = 'selecionar' | 'parede' | 'linha' | 'ambiente' | 'porta' | 'janela';
type Aba = 'planta' | '3d' | 'lista';
const CHAVE = 'frame3d:rascunho';
const br = (n: number, d = 2): string => n.toFixed(d).replace('.', ',');

const $ = <T extends HTMLElement>(id: string): T => {
  const e = document.getElementById(id);
  if (!e) throw new Error('Elemento ausente: ' + id);
  return e as T;
};

let projeto: Projeto = criarProjeto();
let historico = new Historico(projeto);
const vista = new Vista();
const vista3d = new Vista3D();
const selecionados = new Set<string>();
let ferr: Ferr = 'selecionar';
let aba: Aba = 'planta';
let cadeia: FerramentaCadeia | null = null;
let previa: Previa = null;
let cursor: Vec | null = null;
let snapAtual: Vec | null = null;
let buffer = '';
let panAtivo: { x: number; y: number } | null = null;
let espaco = false;
let sujo = false;
let ambP1: Vec | null = null;
let fantasma: Abertura | null = null;
let conhecidas = new Set<string>();
let rev = 0;
let cache: { rev: number; amb: Ambiente[]; est: Estrutura } | null = null;

const tela = $<HTMLCanvasElement>('tela');
const ctx = tela.getContext('2d')!;
const tela3d = $<HTMLCanvasElement>('tela3d');
const ctx3d = tela3d.getContext('2d')!;

// ---------- derivados (ambientes + estrutura), recalculados só quando o projeto muda ----------
function derivados(): { amb: Ambiente[]; est: Estrutura } {
  if (!cache || cache.rev !== rev) cache = { rev, amb: detectarAmbientes(projeto), est: gerarEstrutura(projeto) };
  return cache;
}

// ---------- utilidades ----------
function toast(msg: string): void {
  const t = $('aviso-toast');
  t.textContent = msg;
  t.hidden = false;
  window.clearTimeout((toast as unknown as { id?: number }).id);
  (toast as unknown as { id?: number }).id = window.setTimeout(() => (t.hidden = true), 2600);
}

function marcarSujo(): void {
  rev++;
  sujo = true;
  $('salvo').textContent = 'Alterações não salvas';
  try {
    localStorage.setItem(CHAVE, serializar(projeto));
  } catch {
    /* sem armazenamento: ignora */
  }
}

function aposAlterar(): void {
  historico.registrar(projeto);
  marcarSujo();
  atualizarPainel();
  redesenhar();
}

function trocarProjeto(p: Projeto, enquadrar: boolean): void {
  projeto = p;
  rev++;
  historico = new Historico(p);
  selecionados.clear();
  cadeia?.trocarProjeto(p);
  previa = null;
  conhecidas = new Set(p.paredes.map((w) => w.id));
  $<HTMLInputElement>('nome').value = p.nome;
  if (enquadrar) enquadrarProjeto();
  atualizarPainel();
  redesenhar();
}

function enquadrarProjeto(): void {
  const pts: Vec[] = [];
  for (const o of [...projeto.paredes, ...projeto.linhas]) pts.push(o.a, o.b);
  if (pts.length) vista.enquadrar(pts);
  else {
    vista.centro = { x: 2000, y: 1250 };
    vista.zoom = 0.12;
  }
}

// ---------- tamanho / desenho ----------
function ajustarTela(): void {
  const r = $('palco').getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  tela.width = Math.round(r.width * dpr);
  tela.height = Math.round(r.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  vista.largura = r.width;
  vista.altura = r.height;
  const d3 = Math.min(dpr, 1.5);
  tela3d.width = Math.round(r.width * d3);
  tela3d.height = Math.round(r.height * d3);
  vista3d.largura = r.width;
  vista3d.altura = r.height;
  redesenhar();
}

let pendente = false;
function redesenhar(): void {
  if (pendente) return;
  pendente = true;
  requestAnimationFrame(() => {
    pendente = false;
    if (aba === 'lista') $('st-zoom').textContent = 'Lista de peças';
    if (aba === 'planta') {
      const d = derivados();
      let retangulo: { a: Vec; b: Vec } | null = null;
      if (ferr === 'ambiente' && ambP1 && (cursor || buffer)) retangulo = retanguloAtual();
      desenhar(ctx, vista, {
        projeto, selecionados, previa, tipoPrevia: ferr === 'linha' ? 'linha' : 'parede', snap: snapAtual, cursor,
        ambientes: d.amb, pecas: d.est.pecas, fantasma, retangulo,
      });
      $('st-zoom').textContent = 'Zoom ' + Math.round((vista.zoom / 0.12) * 100) + '%';
    } else if (aba === '3d') {
      const d = derivados();
      vista3d.desenhar(ctx3d, d.est.pecas, d.amb);
      $('st-zoom').textContent = '3D · ' + d.est.pecas.length + ' peças';
    }
  });
}

// ---------- abas ----------
function mudarAba(nova: Aba): void {
  if (nova === aba) return;
  resolverDesenhoAberto(() => {
    aba = nova;
    document.querySelectorAll<HTMLButtonElement>('.aba').forEach((b) => b.classList.toggle('on', b.dataset.aba === nova));
    tela.hidden = nova !== 'planta';
    tela3d.hidden = nova !== '3d';
    $('barra3d').hidden = nova !== '3d';
    $('lista').hidden = nova !== 'lista';
    document.body.classList.toggle('sem-ferr', nova !== 'planta');
    if (nova !== 'planta') {
      $('barra-desenho').hidden = true;
      $('comando').hidden = true;
    } else atualizarBarra();
    if (nova === '3d') {
      vista3d.enquadrar(derivados().est.pecas);
      if (projeto.paredes.length === 0) toast('Desenhe paredes na Planta para vê-las em 3D');
    }
    if (nova === 'lista') renderLista();
    redesenhar();
  });
}

function renderLista(): void {
  const d = derivados();
  $('lista').innerHTML = htmlLista(projeto, d.amb, d.est);
  const b = document.getElementById('btn-csv');
  if (b)
    b.addEventListener('click', () => baixar(paraCsv(agruparPecas(d.est.pecas)), (projeto.nome || 'projeto') + '-pecas.csv', 'text/csv;charset=utf-8'));
}

function baixar(texto: string, nome: string, tipo: string): void {
  const blob = new Blob(['\ufeff' + texto], { type: tipo });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nome.replace(/[^\p{L}\p{N}_.-]+/gu, '_');
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- ferramentas ----------
function ativarFerramenta(f: Ferr): void {
  ferr = f;
  document.querySelectorAll<HTMLButtonElement>('.ferr[data-ferr]').forEach((b) => b.classList.toggle('on', b.dataset.ferr === f));
  cadeia = f === 'parede' || f === 'linha' ? new FerramentaCadeia(projeto, f) : null;
  buffer = '';
  previa = null;
  snapAtual = null;
  ambP1 = null;
  fantasma = null;
  atualizarBarra();
  tela.style.cursor = f === 'selecionar' ? 'default' : 'crosshair';
  redesenhar();
}

function resolverDesenhoAberto(depois: () => void): void {
  if (!cadeia || cadeia.quantidade === 0) {
    cadeia?.finalizar();
    depois();
    return;
  }
  const fundo = $('modal-fundo');
  fundo.hidden = false;
  const fechar = (): void => {
    fundo.hidden = true;
  };
  $('m-continuar').onclick = () => fechar();
  $('m-finalizar').onclick = () => {
    fechar();
    finalizarCadeia();
    depois();
  };
  $('m-descartar').onclick = () => {
    fechar();
    cadeia?.descartar();
    previa = null;
    aposAlterar();
    atualizarBarra();
    depois();
  };
}

function finalizarCadeia(): void {
  if (!cadeia) return;
  const n = cadeia.finalizar();
  previa = null;
  buffer = '';
  if (n > 0) {
    aposAlterar();
    if (ferr === 'parede') perguntarMontante();
    else toast(n + (n === 1 ? ' trecho criado' : ' trechos criados'));
  }
  atualizarBarra();
  redesenhar();
}

function mostrarBuffer(): void {
  const i = $<HTMLInputElement>('cmd-input');
  if (i.value !== buffer) i.value = buffer;
}

function atualizarBarra(): void {
  if (aba !== 'planta') return;
  const emCadeia = !!cadeia && cadeia.ativa;
  const emAmb = ferr === 'ambiente' && !!ambP1;
  const ativa = emCadeia || emAmb;
  $('barra-desenho').hidden = !ativa;
  $('comando').hidden = !ativa;
  if (ativa) {
    $('bd-titulo').textContent = emAmb ? 'Desenhando ambiente' : ferr === 'parede' ? 'Desenhando parede' : 'Desenhando linha';
    $('bd-dica').textContent = emAmb ? 'Clique na quina oposta · ou digite 4000x2500 (medidas internas) · Esc cancela' : 'Enter finaliza · Esc cancela · digite a medida';
    $('cmd-rotulo').textContent = emAmb ? 'Medidas internas (larg x alt):' : 'Comprimento do próximo trecho:';
    mostrarBuffer();
    $<HTMLInputElement>('cmd-input').placeholder = emAmb ? 'Largura x altura, ex.: 4000x2500' : 'Comprimento, ex.: 2500';
  }
}

// ---------- ambiente retangular ----------
function dimDigitada(): { w: number; h: number } | null {
  const m = /^(.+?)\s*[xX×]\s*(.+)$/.exec(buffer);
  if (!m) return null;
  const w = lerMedida(m[1]), h = lerMedida(m[2]);
  return w && h ? { w, h } : null;
}

function retanguloAtual(): { a: Vec; b: Vec } {
  const a = ambP1!;
  const c = cursor ?? a;
  const sx = c.x >= a.x ? 1 : -1, sy = c.y >= a.y ? 1 : -1;
  const d = dimDigitada();
  if (d) return { a, b: { x: a.x + sx * d.w, y: a.y + sy * d.h } };
  return { a, b: c };
}

function confirmarAmbiente(): void {
  if (!ambP1) return;
  const { a, b } = retanguloAtual();
  const ws = criarAmbienteRetangular(projeto, a, b);
  if (ws.length === 0) {
    toast('Ambiente pequeno demais (mínimo 500 mm de cada lado)');
    return;
  }
  ambP1 = null;
  buffer = '';
  aposAlterar();
  atualizarBarra();
  perguntarMontante();
}

// ---------- diálogo "Qual montante?" ----------
let mmEscolhido = 'ue90';
function iconePerfil(): string {
  return '<svg viewBox="0 0 46 46"><path d="M34 8H14v30h20" fill="none" stroke="#2f6fed" stroke-width="3.2" stroke-linejoin="round"/><path d="M34 8v5M34 38v-5" stroke="#2f6fed" stroke-width="3.2"/></svg>';
}

function perguntarMontante(): void {
  const novas = projeto.paredes.filter((w) => !conhecidas.has(w.id));
  if (novas.length === 0) return;
  const ids = novas.map((w) => w.id);
  const salas = derivados().amb.filter((a) => a.paredes.every((id) => ids.includes(id)));
  const area = salas.reduce((s, a) => s + a.area, 0);
  $('mm-sub').textContent = novas.length + (novas.length === 1 ? ' parede' : ' paredes') +
    (salas.length ? ' · ' + salas.length + (salas.length === 1 ? ' ambiente' : ' ambientes') + ' · ' + br(area) + ' m²' : '') +
    '. A guia é escolhida automaticamente.';
  mmEscolhido = projeto.padrao.perfil;
  const cards = $('mm-cards');
  const desenharCards = (): void => {
    cards.innerHTML = PERFIS.map((p) => {
      const g = guiaDoMontante(p.id);
      return '<div class="card-perfil' + (p.id === mmEscolhido ? ' on' : '') + '" data-p="' + p.id + '">' + iconePerfil() +
        '<b>' + p.nome + (p.provisorio ? ' (*)' : '') + '</b><span>' + p.uso + '</span><span>Guia U ' + g.alma + '×' + g.mesa + ' (*)</span></div>';
    }).join('');
    cards.querySelectorAll<HTMLElement>('.card-perfil').forEach((c) =>
      c.addEventListener('click', () => {
        mmEscolhido = c.dataset.p!;
        desenharCards();
      }));
  };
  desenharCards();
  $<HTMLSelectElement>('mm-esp').value = String(projeto.padrao.espacamento);
  $<HTMLInputElement>('mm-altura').value = String(projeto.padrao.altura);
  $<HTMLInputElement>('mm-padrao').checked = true;
  const fundo = $('modal-montante');
  fundo.hidden = false;
  const fechar = (): void => {
    fundo.hidden = true;
    ids.forEach((id) => conhecidas.add(id));
    redesenhar();
  };
  $('mm-cancelar').onclick = fechar;
  $('mm-gerar').onclick = () => {
    const alt = Number($<HTMLInputElement>('mm-altura').value);
    const altura = alt >= 1500 && alt <= 6000 ? alt : projeto.padrao.altura;
    projeto.padrao.espacamento = Number($<HTMLSelectElement>('mm-esp').value) === 600 ? 600 : 400;
    if ($<HTMLInputElement>('mm-padrao').checked) {
      projeto.padrao.perfil = mmEscolhido;
      projeto.padrao.altura = altura;
      for (const w of novas) {
        w.perfil = null;
        w.altura = null;
      }
    } else {
      for (const w of novas) {
        w.perfil = mmEscolhido === projeto.padrao.perfil ? null : mmEscolhido;
        w.altura = altura === projeto.padrao.altura ? null : altura;
      }
    }
    fechar();
    aposAlterar();
    toast('Estrutura gerada: ' + derivados().est.pecas.length + ' peças');
  };
}

// ---------- ponteiro ----------
function pontosNotaveis(): Vec[] {
  const pts: Vec[] = [];
  for (const o of [...projeto.paredes, ...projeto.linhas]) pts.push(o.a, o.b);
  return pts;
}

function aplicarSnap(p: Vec, ativo: boolean): Vec {
  snapAtual = null;
  if (!ativo) return p;
  const tol = 12 / vista.zoom;
  const alvo = snapPontos(p, pontosNotaveis(), tol);
  if (alvo) {
    snapAtual = alvo;
    return alvo;
  }
  return snapGrade(p, 100);
}

function pegar(p: Vec): string | null {
  const tol = tolPx / vista.zoom;
  for (const ab of projeto.aberturas) {
    const g = geomAbertura(projeto, ab);
    if (g && distPontoSegmento(p, g.a, g.b) <= g.t / 2 + tol / 2) return ab.id;
  }
  let melhor: { id: string; d: number } | null = null;
  const teste = (o: Parede | Linha, folga: number): void => {
    const d = distPontoSegmento(p, o.a, o.b) - folga;
    if (d <= tol && (!melhor || d < melhor.d)) melhor = { id: o.id, d };
  };
  for (const w of projeto.paredes) teste(w, espessuraEfetiva(projeto, w) / 2);
  for (const l of projeto.linhas) teste(l, 0);
  return melhor ? (melhor as { id: string }).id : null;
}

/** Lado (+1 esquerda / −1 direita de a→b) que aponta para o miolo do desenho: a porta abre para dentro. */
function ladoInterno(paredeId: string, padrao: 1 | -1): 1 | -1 {
  const w = projeto.paredes.find((x) => x.id === paredeId);
  if (!w || projeto.paredes.length < 3) return padrao;
  const cx = projeto.paredes.reduce((a, q) => a + (q.a.x + q.b.x) / 2, 0) / projeto.paredes.length;
  const cy = projeto.paredes.reduce((a, q) => a + (q.a.y + q.b.y) / 2, 0) / projeto.paredes.length;
  const v = (w.b.x - w.a.x) * (cy - w.a.y) - (w.b.y - w.a.y) * (cx - w.a.x);
  return v === 0 ? padrao : v > 0 ? 1 : -1;
}

function atualizarFantasma(bruto: Vec): void {
  fantasma = null;
  if (ferr !== 'porta' && ferr !== 'janela') return;
  const loc = localizarParede(projeto, bruto, 14 / vista.zoom);
  if (!loc) return;
  const def = ferr === 'porta' ? PADRAO_PORTA : PADRAO_JANELA;
  const pos = posicaoAjustada(projeto, loc.paredeId, loc.s, def.largura);
  if (pos === null || !cabe(projeto, loc.paredeId, pos, def.largura)) return;
  fantasma = {
    id: 'fantasma', paredeId: loc.paredeId, tipo: ferr, pos, largura: def.largura, altura: def.altura,
    peitoril: def.peitoril, lado: ladoInterno(loc.paredeId, loc.lado), dobradica: 'fim',
  };
}

let tolPx = 9;

function pontoMundoXY(cx: number, cy: number): Vec {
  const r = tela.getBoundingClientRect();
  return vista.paraMundo({ x: cx - r.left, y: cy - r.top });
}

/** Ação principal de um clique/toque na planta, conforme a ferramenta ativa. */
function acaoClique(cx: number, cy: number, shift: boolean): void {
  const bruto = pontoMundoXY(cx, cy);
  const snapAtivo = $<HTMLInputElement>('st-snap').checked;
  if (ferr === 'selecionar') {
    const id = pegar(bruto);
    if (!shift) selecionados.clear();
    if (id) {
      if (shift && selecionados.has(id)) selecionados.delete(id);
      else selecionados.add(id);
    }
    atualizarPainel();
    redesenhar();
    return;
  }
  if (ferr === 'porta' || ferr === 'janela') {
    const loc = localizarParede(projeto, bruto, (tolPx + 5) / vista.zoom);
    if (!loc) {
      toast('Toque sobre uma parede');
      return;
    }
    const ab = criarAbertura(projeto, loc.paredeId, ferr, loc.s, ladoInterno(loc.paredeId, loc.lado));
    if (!ab) {
      toast('Não cabe aqui (parede curta ou já há outra abertura)');
      return;
    }
    selecionados.clear();
    selecionados.add(ab.id);
    fantasma = null;
    aposAlterar();
    toast((ab.tipo === 'porta' ? 'Porta ' : 'Janela ') + rotuloAbertura(projeto, ab) + ' criada — edite as medidas no painel');
    return;
  }
  if (ferr === 'ambiente') {
    const p = aplicarSnap(bruto, snapAtivo);
    if (!ambP1) {
      ambP1 = { ...p };
      atualizarBarra();
    } else {
      cursor = p;
      confirmarAmbiente();
    }
    redesenhar();
    return;
  }
  if (!cadeia) return;
  const p = aplicarSnap(bruto, snapAtivo);
  const r = cadeia.clicar(p, shift);
  buffer = '';
  mostrarBuffer();
  if (r === 'trecho' || r === 'fechou') {
    historico.registrar(projeto);
    marcarSujo();
    atualizarPainel();
  }
  if (r === 'fechou') {
    toast('Contorno fechado');
    if (ferr === 'parede') perguntarMontante();
  }
  previa = cadeia.mover(p, shift);
  atualizarBarra();
  redesenhar();
}

function moverPreview(cx: number, cy: number, shift: boolean): void {
  const bruto = pontoMundoXY(cx, cy);
  cursor = aplicarSnap(bruto, $<HTMLInputElement>('st-snap').checked);
  $('st-pos').textContent = 'x ' + fmtMm(Math.round(cursor.x)) + ' · y ' + fmtMm(Math.round(cursor.y));
  if (cadeia) previa = cadeia.mover(cursor, shift);
  atualizarFantasma(bruto);
  redesenhar();
}

// toques (celular/tablet): 1 dedo = toque/arrastar, 2 dedos = pinça (zoom) + mover a tela
const toquesPlanta = new Map<number, { x: number; y: number }>();
let toqueInfo: { x: number; y: number; moveu: boolean; multi: boolean } | null = null;
let pinca: { d: number; mx: number; my: number } | null = null;

function medidaPinca(m: Map<number, { x: number; y: number }>): { d: number; mx: number; my: number } {
  const [a, b] = [...m.values()];
  return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
}

tela.addEventListener('pointerdown', (e) => {
  tela.setPointerCapture(e.pointerId);
  if (e.pointerType === 'touch') {
    tolPx = 18;
    toquesPlanta.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (toquesPlanta.size === 2) {
      pinca = medidaPinca(toquesPlanta);
      if (toqueInfo) toqueInfo.multi = true;
    } else if (toquesPlanta.size === 1) {
      toqueInfo = { x: e.clientX, y: e.clientY, moveu: false, multi: false };
      if (ferr !== 'selecionar') moverPreview(e.clientX, e.clientY, false);
    }
    return;
  }
  tolPx = 9;
  if (e.button === 1 || (e.button === 0 && espaco)) {
    panAtivo = { x: e.clientX, y: e.clientY };
    tela.style.cursor = 'grabbing';
    return;
  }
  if (e.button !== 0) return;
  acaoClique(e.clientX, e.clientY, e.shiftKey);
});

tela.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch' && toquesPlanta.has(e.pointerId)) {
    const ant = toquesPlanta.get(e.pointerId)!;
    toquesPlanta.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (toquesPlanta.size >= 2 && pinca) {
      const n = medidaPinca(toquesPlanta);
      const r = tela.getBoundingClientRect();
      vista.zoomEm({ x: n.mx - r.left, y: n.my - r.top }, n.d / pinca.d);
      vista.mover(n.mx - pinca.mx, n.my - pinca.my);
      pinca = n;
      redesenhar();
      return;
    }
    if (toqueInfo && !toqueInfo.multi) {
      if (Math.hypot(e.clientX - toqueInfo.x, e.clientY - toqueInfo.y) > 10) toqueInfo.moveu = true;
      if (ferr === 'selecionar') {
        if (toqueInfo.moveu) {
          vista.mover(e.clientX - ant.x, e.clientY - ant.y);
          redesenhar();
        }
      } else {
        moverPreview(e.clientX, e.clientY, false);
      }
    }
    return;
  }
  if (panAtivo) {
    vista.mover(e.clientX - panAtivo.x, e.clientY - panAtivo.y);
    panAtivo = { x: e.clientX, y: e.clientY };
    redesenhar();
    return;
  }
  moverPreview(e.clientX, e.clientY, e.shiftKey);
});

function fimToque(e: PointerEvent, cancelado: boolean): void {
  if (e.pointerType !== 'touch') {
    if (panAtivo) {
      panAtivo = null;
      tela.style.cursor = ferr === 'selecionar' ? 'default' : 'crosshair';
    }
    return;
  }
  const ultimo = toquesPlanta.get(e.pointerId) ?? { x: e.clientX, y: e.clientY };
  toquesPlanta.delete(e.pointerId);
  if (toquesPlanta.size < 2) pinca = null;
  if (toquesPlanta.size === 0 && toqueInfo) {
    const t = toqueInfo;
    toqueInfo = null;
    if (!t.multi && !cancelado && (ferr !== 'selecionar' || !t.moveu)) acaoClique(ultimo.x, ultimo.y, false);
  }
}
tela.addEventListener('pointerup', (e) => fimToque(e, false));
tela.addEventListener('pointercancel', (e) => fimToque(e, true));

tela.addEventListener('dblclick', () => {
  if (cadeia && cadeia.ativa) finalizarCadeia();
});

tela.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const r = tela.getBoundingClientRect();
    vista.zoomEm({ x: e.clientX - r.left, y: e.clientY - r.top }, e.deltaY < 0 ? 1.15 : 1 / 1.15);
    redesenhar();
  },
  { passive: false },
);

// ---------- 3D: girar, mover, zoom (mouse e toque) ----------
let arrasto3d: { x: number; y: number; mover: boolean } | null = null;
const toques3d = new Map<number, { x: number; y: number }>();
let pinca3d: { d: number; mx: number; my: number } | null = null;
tela3d.addEventListener('pointerdown', (e) => {
  tela3d.setPointerCapture(e.pointerId);
  if (e.pointerType === 'touch') {
    toques3d.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (toques3d.size === 2) pinca3d = medidaPinca(toques3d);
    else arrasto3d = { x: e.clientX, y: e.clientY, mover: false };
    return;
  }
  arrasto3d = { x: e.clientX, y: e.clientY, mover: e.shiftKey || e.button === 2 || e.button === 1 };
  tela3d.style.cursor = 'grabbing';
});
tela3d.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch' && toques3d.has(e.pointerId)) {
    const ant = toques3d.get(e.pointerId)!;
    toques3d.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (toques3d.size >= 2 && pinca3d) {
      const n = medidaPinca(toques3d);
      vista3d.aproximar(n.d / pinca3d.d);
      vista3d.mover(n.mx - pinca3d.mx, n.my - pinca3d.my);
      pinca3d = n;
    } else if (toques3d.size === 1 && arrasto3d) {
      vista3d.orbitar(e.clientX - ant.x, e.clientY - ant.y);
    }
    redesenhar();
    return;
  }
  if (!arrasto3d) return;
  const dx = e.clientX - arrasto3d.x, dy = e.clientY - arrasto3d.y;
  arrasto3d.x = e.clientX;
  arrasto3d.y = e.clientY;
  if (arrasto3d.mover) vista3d.mover(dx, dy);
  else vista3d.orbitar(dx, dy);
  redesenhar();
});
const fim3d = (e: PointerEvent): void => {
  toques3d.delete(e.pointerId);
  if (toques3d.size < 2) pinca3d = null;
  if (toques3d.size === 1) {
    const [r] = [...toques3d.values()];
    arrasto3d = { x: r.x, y: r.y, mover: false };
  } else if (toques3d.size === 0) arrasto3d = null;
  tela3d.style.cursor = 'grab';
};
tela3d.addEventListener('pointerup', fim3d);
tela3d.addEventListener('pointercancel', fim3d);
tela3d.addEventListener('contextmenu', (e) => e.preventDefault());
tela3d.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    vista3d.aproximar(e.deltaY < 0 ? 1.15 : 1 / 1.15);
    redesenhar();
  },
  { passive: false },
);
document.querySelectorAll<HTMLButtonElement>('[data-v3d]').forEach((b) =>
  b.addEventListener('click', () => {
    const v = b.dataset.v3d!;
    if (v === 'enquadrar') vista3d.enquadrar(derivados().est.pecas);
    else {
      vista3d.preset(v as 'iso' | 'topo' | 'frente' | 'lado');
      vista3d.enquadrar(derivados().est.pecas);
    }
    redesenhar();
  }));

// ---------- teclado ----------
function emCampo(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA');
}

function modalAberto(): boolean {
  return !$('modal-fundo').hidden || !$('modal-montante').hidden;
}

/** Enter: confirma a medida digitada ou finaliza o desenho (também usado pelo botão e pelo campo de medida). */
function enterComando(shift: boolean): void {
  const ehAmb = ferr === 'ambiente';
  if (ehAmb) {
    if (!ambP1) return;
    if (buffer && !dimDigitada()) toast('Use o formato 4000x2500');
    else confirmarAmbiente();
    return;
  }
  if (!cadeia || !cadeia.ativa) return;
  if (buffer) {
    const m = lerMedida(buffer);
    if (m === null || !cadeia.digitarMedida(m)) toast('Medida inválida');
    else {
      historico.registrar(projeto);
      marcarSujo();
      atualizarPainel();
    }
    buffer = '';
    mostrarBuffer();
    if (cursor) previa = cadeia.mover(cursor, shift);
    atualizarBarra();
    redesenhar();
  } else finalizarCadeia();
}

/** Esc: limpa a medida, ou cancela o ambiente, ou pergunta Continuar/Descartar/Finalizar. */
function cancelarDesenho(): void {
  if (buffer) {
    buffer = '';
    mostrarBuffer();
    atualizarBarra();
    redesenhar();
  } else if (ferr === 'ambiente') {
    ambP1 = null;
    atualizarBarra();
    redesenhar();
  } else if (cadeia && cadeia.ativa) resolverDesenhoAberto(() => ativarFerramenta('selecionar'));
  else if (ferr !== 'selecionar') ativarFerramenta('selecionar');
}

function desfazer(): void {
  const p = historico.desfazer();
  if (p) restaurar(p);
  else toast('Nada para desfazer');
}
function refazer(): void {
  const p = historico.refazer();
  if (p) restaurar(p);
  else toast('Nada para refazer');
}
function apagarSelecao(): void {
  if (selecionados.size === 0) {
    toast('Toque em uma parede, porta ou janela com Selecionar e depois em Apagar');
    return;
  }
  removerPorIds(projeto, [...selecionados]);
  selecionados.clear();
  aposAlterar();
}

document.addEventListener('keydown', (e) => {
  if (!$('modal-montante').hidden) {
    if (e.key === 'Escape') $('mm-cancelar').click();
    else if (e.key === 'Enter' && !emCampo(e)) $('mm-gerar').click();
    return;
  }
  if (modalAberto()) return;
  if ((e.target as HTMLElement | null)?.id === 'cmd-input') {
    if (e.key === 'Enter') {
      e.preventDefault();
      enterComando(e.shiftKey);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      (e.target as HTMLInputElement).blur();
      cancelarDesenho();
    }
    return;
  }
  if (e.code === 'Space' && !emCampo(e) && aba === 'planta') {
    espaco = true;
    tela.style.cursor = 'grab';
    e.preventDefault();
    return;
  }
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && e.key.toLowerCase() === 's') {
    e.preventDefault();
    salvarArquivo();
    return;
  }
  if (emCampo(e)) return;
  if (ctrl && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (e.shiftKey) refazer();
    else desfazer();
    return;
  }
  if (ctrl && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    refazer();
    return;
  }
  if (aba !== 'planta') return;
  const emDesenho = (!!cadeia && cadeia.ativa) || (ferr === 'ambiente' && !!ambP1);
  if (emDesenho) {
    const ehAmb = ferr === 'ambiente';
    if (/^[0-9.,]$/.test(e.key) || (/^[mcMC]$/.test(e.key) && buffer.length > 0) || (ehAmb && /^[xX×]$/.test(e.key) && buffer.length > 0)) {
      buffer += e.key;
      mostrarBuffer();
      redesenhar();
      e.preventDefault();
      return;
    }
    if (e.key === 'Backspace') {
      buffer = buffer.slice(0, -1);
      mostrarBuffer();
      redesenhar();
      e.preventDefault();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      enterComando(e.shiftKey);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      cancelarDesenho();
      return;
    }
    return;
  }
  const atalhos: Record<string, Ferr> = { v: 'selecionar', w: 'parede', l: 'linha', a: 'ambiente', d: 'porta', j: 'janela' };
  const f = atalhos[e.key.toLowerCase()];
  if (f && !ctrl) {
    ativarFerramenta(f);
    return;
  }
  if (e.key === 'Escape') {
    if (ferr !== 'selecionar') ativarFerramenta('selecionar');
    selecionados.clear();
    atualizarPainel();
    redesenhar();
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && selecionados.size) apagarSelecao();
  if (e.key.toLowerCase() === 'f') {
    enquadrarProjeto();
    redesenhar();
  }
});
document.addEventListener('keyup', (e) => {
  if (e.code === 'Space') {
    espaco = false;
    tela.style.cursor = ferr === 'selecionar' ? 'default' : 'crosshair';
  }
});

function restaurar(p: Projeto): void {
  projeto = p;
  selecionados.clear();
  cadeia?.trocarProjeto(p);
  previa = null;
  p.paredes.forEach((w) => conhecidas.add(w.id));
  marcarSujo();
  atualizarPainel();
  atualizarBarra();
  if (aba === 'lista') renderLista();
  redesenhar();
}

// ---------- barra superior ----------
document.querySelectorAll<HTMLButtonElement>('.ferr[data-ferr]').forEach((b) =>
  b.addEventListener('click', () => {
    const alvo = b.dataset.ferr as Ferr;
    if (alvo === ferr) return;
    resolverDesenhoAberto(() => ativarFerramenta(alvo));
  }),
);
document.querySelectorAll<HTMLButtonElement>('.aba[data-aba]').forEach((b) => b.addEventListener('click', () => mudarAba(b.dataset.aba as Aba)));
$('btn-desfazer').addEventListener('click', desfazer);
$('btn-refazer').addEventListener('click', refazer);
$('btn-apagar').addEventListener('click', apagarSelecao);
$('btn-painel').addEventListener('click', () => document.body.classList.toggle('painel-aberto'));
$('bd-cancelar').addEventListener('click', cancelarDesenho);
$('cmd-ok').addEventListener('click', () => enterComando(false));
$<HTMLInputElement>('cmd-input').addEventListener('input', () => {
  buffer = $<HTMLInputElement>('cmd-input').value;
  redesenhar();
});
$('bd-finalizar').addEventListener('click', () => {
  if (ferr === 'ambiente') confirmarAmbiente();
  else finalizarCadeia();
});

function salvarArquivo(): void {
  projeto.nome = $<HTMLInputElement>('nome').value.trim() || 'Sem título';
  baixar(serializar(projeto), projeto.nome + '.frame3d', 'application/json');
  sujo = false;
  $('salvo').textContent = 'Salvo';
  toast('Arquivo salvo');
}
$('btn-salvar').addEventListener('click', salvarArquivo);
$('btn-abrir').addEventListener('click', () => $<HTMLInputElement>('arquivo').click());
$<HTMLInputElement>('arquivo').addEventListener('change', async (e) => {
  const input = e.target as HTMLInputElement;
  const f = input.files?.[0];
  if (!f) return;
  try {
    trocarProjeto(abrir(await f.text()), true);
    sujo = false;
    $('salvo').textContent = 'Aberto';
    toast('Projeto aberto: ' + f.name);
    if (aba === 'lista') renderLista();
  } catch (err) {
    toast((err as Error).message);
  }
  input.value = '';
});
$<HTMLInputElement>('nome').addEventListener('input', () => {
  projeto.nome = $<HTMLInputElement>('nome').value;
  marcarSujo();
});

// ---------- painel ----------
const selPerfil = $<HTMLSelectElement>('pad-perfil');
PERFIS.forEach((p) => selPerfil.add(new Option(p.nome + ' × ' + p.mesa + ' × ' + p.enrijecedor + (p.provisorio ? ' (*)' : ''), p.id)));

function opcoesPerfil(atual: string | null, comPadrao: boolean): string {
  const o = comPadrao ? ['<option value=""' + (atual === null ? ' selected' : '') + '>Padrão do projeto</option>'] : [];
  for (const p of PERFIS) o.push('<option value="' + p.id + '"' + (atual === p.id ? ' selected' : '') + '>' + p.nome + (p.provisorio ? ' (*)' : '') + '</option>');
  return o.join('');
}

function painelAbertura(sec: HTMLElement, ab: Abertura): void {
  const w = projeto.paredes.find((x) => x.id === ab.paredeId);
  const porta = ab.tipo === 'porta';
  sec.innerHTML =
    '<h3>' + (porta ? 'Porta ' : 'Janela ') + rotuloAbertura(projeto, ab) + '</h3>' +
    '<label class="linha-campo">Largura <span class="unid"><input id="ab-larg" type="number" min="300" max="3000" step="10" value="' + ab.largura + '"> mm</span></label>' +
    '<label class="linha-campo">Altura <span class="unid"><input id="ab-alt" type="number" min="300" max="2700" step="10" value="' + ab.altura + '"> mm</span></label>' +
    (porta ? '' : '<label class="linha-campo">Peitoril <span class="unid"><input id="ab-peit" type="number" min="0" max="2000" step="10" value="' + ab.peitoril + '"> mm</span></label>') +
    '<label class="linha-campo">Distância do início <span class="unid"><input id="ab-pos" type="number" min="0" step="10" value="' + Math.round(ab.pos) + '"> mm</span></label>' +
    '<div class="linha-info"><span>Parede</span><b>' + (w ? fmtMm(comprimentoParede(w)) + ' mm' : '–') + '</b></div>' +
    (porta
      ? '<label class="linha-campo">Dobradiça <select id="ab-dob"><option value="inicio"' + (ab.dobradica === 'inicio' ? ' selected' : '') + '>No início</option><option value="fim"' + (ab.dobradica === 'fim' ? ' selected' : '') + '>No fim</option></select></label>' +
        '<label class="linha-campo">Abre para <select id="ab-lado"><option value="1"' + (ab.lado === 1 ? ' selected' : '') + '>Esquerda da parede</option><option value="-1"' + (ab.lado === -1 ? ' selected' : '') + '>Direita da parede</option></select></label>'
      : '');
  const num = (id: string): number => Number($<HTMLInputElement>(id).value);
  const aplicar = (): void => {
    const nova = { largura: num('ab-larg'), altura: num('ab-alt'), pos: num('ab-pos'), peitoril: porta ? 0 : num('ab-peit') };
    if (!(nova.largura >= 300 && nova.altura >= 300 && nova.pos >= 0 && nova.peitoril >= 0)) {
      toast('Valores inválidos');
      painelAbertura(sec, ab);
      return;
    }
    if (!cabe(projeto, ab.paredeId, nova.pos, nova.largura, ab.id)) {
      toast('Não cabe: sai da parede ou encosta em outra abertura');
      painelAbertura(sec, ab);
      return;
    }
    Object.assign(ab, nova);
    if (porta) {
      ab.dobradica = $<HTMLSelectElement>('ab-dob').value === 'inicio' ? 'inicio' : 'fim';
      ab.lado = $<HTMLSelectElement>('ab-lado').value === '1' ? 1 : -1;
    }
    aposAlterar();
  };
  sec.querySelectorAll('input,select').forEach((el) => el.addEventListener('change', aplicar));
}

function atualizarPainel(): void {
  selPerfil.value = projeto.padrao.perfil;
  $<HTMLSelectElement>('pad-esp').value = String(projeto.padrao.espacamento);
  $<HTMLInputElement>('pad-altura').value = String(projeto.padrao.altura);
  const g = guiaDoMontante(projeto.padrao.perfil);
  $('pad-guia').textContent = 'U ' + g.alma + ' × ' + g.mesa + ' (automática) (*)';
  const d = derivados();
  const total = projeto.paredes.reduce((s, w) => s + comprimentoParede(w), 0);
  $('info-paredes').textContent = String(projeto.paredes.length);
  $('info-comp').textContent = fmtMm(total / 1000) + ' m';
  $('info-linhas').textContent = String(projeto.linhas.length);
  $('info-aberturas').textContent = String(projeto.aberturas.length);
  const t = totais(d.est.pecas);
  $('info-pecas').textContent = d.est.pecas.length ? t.pecas + ' · ' + br(t.massa, 1) + ' kg' : '–';
  $('amb-lista').innerHTML = d.amb.length
    ? d.amb.map((a) => '<div class="amb-item"><span>' + a.nome + '</span><b>' + br(a.area) + ' m² · ' + br(a.perimetro, 1) + ' m</b></div>').join('') +
      '<div class="vazio">Pé-direito: ' + fmtMm(Math.min(...d.amb.map((a) => a.altura))) + ' mm</div>'
    : '<p class="vazio">Feche um contorno de paredes (ou use Ambiente) para ver área e perímetro.</p>';

  const sec = $('sec-selecao');
  const ids = [...selecionados];
  const ws = projeto.paredes.filter((w) => selecionados.has(w.id));
  const ls = projeto.linhas.filter((l) => selecionados.has(l.id));
  const abs = projeto.aberturas.filter((a) => selecionados.has(a.id));
  if (ids.length === 0) {
    sec.innerHTML = '<h3>Seleção</h3><p class="vazio">Nada selecionado. W parede · A ambiente · D porta · J janela · L linha.</p>';
  } else if (abs.length === 1 && ids.length === 1) {
    painelAbertura(sec, abs[0]);
  } else if (ws.length === 1 && ids.length === 1) {
    const w = ws[0];
    sec.innerHTML =
      '<h3>Parede</h3>' +
      '<div class="linha-info"><span>Comprimento</span><b>' + fmtMm(comprimentoParede(w)) + ' mm</b></div>' +
      '<div class="linha-info"><span>Espessura</span><b>' + fmtMm(espessuraEfetiva(projeto, w)) + ' mm</b></div>' +
      '<div class="linha-info"><span>Altura</span><b>' + fmtMm(alturaEfetiva(projeto, w)) + ' mm</b></div>' +
      '<label class="linha-campo">Perfil <select id="sel-perfil">' + opcoesPerfil(w.perfil, true) + '</select></label>';
    $<HTMLSelectElement>('sel-perfil').addEventListener('change', (ev) => {
      const val = (ev.target as HTMLSelectElement).value;
      w.perfil = val === '' ? null : val;
      aposAlterar();
    });
  } else if (ls.length === 1 && ids.length === 1) {
    sec.innerHTML = '<h3>Linha auxiliar</h3><div class="linha-info"><span>Comprimento</span><b>' + fmtMm(Math.hypot(ls[0].b.x - ls[0].a.x, ls[0].b.y - ls[0].a.y)) + ' mm</b></div><button id="sel-conv" class="botao" style="width:100%;margin-top:8px">Converter em parede</button>';
    $('sel-conv').addEventListener('click', () => {
      converterLinhaEmParede(projeto, ls[0].id);
      selecionados.clear();
      aposAlterar();
    });
  } else {
    sec.innerHTML = '<h3>Seleção</h3><div class="linha-info"><span>Elementos</span><b>' + ids.length + '</b></div><p class="vazio">Delete remove os selecionados.</p>';
  }

  const av = d.est.avisos;
  $('avisos').innerHTML = av.length
    ? av.slice(0, 8).map((a) => '<div class="aviso">' + a.texto + '</div>').join('') + (av.length > 8 ? '<p class="vazio">… e mais ' + (av.length - 8) + ' avisos.</p>' : '')
    : '<p class="vazio">Sem avisos.</p>';
}

selPerfil.addEventListener('change', () => {
  projeto.padrao.perfil = selPerfil.value;
  aposAlterar();
});
$<HTMLSelectElement>('pad-esp').addEventListener('change', (e) => {
  projeto.padrao.espacamento = Number((e.target as HTMLSelectElement).value) === 600 ? 600 : 400;
  aposAlterar();
});
$<HTMLInputElement>('pad-altura').addEventListener('change', (e) => {
  const n = Number((e.target as HTMLInputElement).value);
  if (n >= 1500 && n <= 6000) projeto.padrao.altura = n;
  aposAlterar();
});
$<HTMLInputElement>('st-snap').addEventListener('change', () => {
  snapAtual = null;
  redesenhar();
});

window.addEventListener('beforeunload', (e) => {
  if (sujo && projeto.paredes.length + projeto.linhas.length > 0) e.preventDefault();
});
window.addEventListener('resize', ajustarTela);

// ---------- início ----------
try {
  const guardado = localStorage.getItem(CHAVE);
  if (guardado) projeto = abrir(guardado);
} catch {
  projeto = criarProjeto();
}
historico = new Historico(projeto);
conhecidas = new Set(projeto.paredes.map((w) => w.id));
$<HTMLInputElement>('nome').value = projeto.nome;
atualizarPainel();
ajustarTela();
enquadrarProjeto();
ativarFerramenta('selecionar');
redesenhar();
(window as unknown as { frame3d: unknown }).frame3d = {
  get projeto() { return projeto; },
  get derivados() { return derivados(); },
  vista3d,
};
