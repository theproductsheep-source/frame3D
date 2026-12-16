import type { Linha, Parede, Projeto, Vec } from '../core/types.js';
import { FerramentaCadeia, type Previa } from '../core/ferramentas.js';
import { distPontoSegmento, fmtMm, lerMedida, snapGrade, snapPontos } from '../core/geom.js';
import {
  abrir, alturaEfetiva, comprimentoParede, converterLinhaEmParede, criarProjeto, espessuraEfetiva,
  Historico, perfilEfetivo, removerPorIds, serializar,
} from '../core/project.js';
import { PERFIS, guiaDoMontante, perfilPorId } from '../core/perfis.js';
import { Vista } from './vista.js';
import { desenhar } from './desenho.js';

type Ferr = 'selecionar' | 'parede' | 'linha';
const CHAVE = 'frame3d:rascunho';

const $ = <T extends HTMLElement>(id: string): T => {
  const e = document.getElementById(id);
  if (!e) throw new Error('Elemento ausente: ' + id);
  return e as T;
};

let projeto: Projeto = criarProjeto();
let historico = new Historico(projeto);
const vista = new Vista();
const selecionados = new Set<string>();
let ferr: Ferr = 'selecionar';
let cadeia: FerramentaCadeia | null = null;
let previa: Previa = null;
let cursor: Vec | null = null;
let snapAtual: Vec | null = null;
let buffer = '';
let panAtivo: { x: number; y: number } | null = null;
let espaco = false;
let sujo = false;

const tela = $<HTMLCanvasElement>('tela');
const ctx = tela.getContext('2d')!;

// ---------- utilidades ----------
function toast(msg: string): void {
  const t = $('aviso-toast');
  t.textContent = msg;
  t.hidden = false;
  window.clearTimeout((toast as unknown as { id?: number }).id);
  (toast as unknown as { id?: number }).id = window.setTimeout(() => (t.hidden = true), 2600);
}

function marcarSujo(): void {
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
  historico = new Historico(p);
  selecionados.clear();
  cadeia?.trocarProjeto(p);
  previa = null;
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

// ---------- tamanho / loop ----------
function ajustarTela(): void {
  const r = tela.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  tela.width = Math.round(r.width * dpr);
  tela.height = Math.round(r.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  vista.largura = r.width;
  vista.altura = r.height;
  redesenhar();
}

let pendente = false;
function redesenhar(): void {
  if (pendente) return;
  pendente = true;
  requestAnimationFrame(() => {
    pendente = false;
    desenhar(ctx, vista, {
      projeto, selecionados, previa, tipoPrevia: ferr === 'linha' ? 'linha' : 'parede', snap: snapAtual, cursor,
    });
    $('st-zoom').textContent = 'Zoom ' + Math.round((vista.zoom / 0.12) * 100) + '%';
  });
}

// ---------- ferramentas ----------
function ativarFerramenta(f: Ferr): void {
  ferr = f;
  document.querySelectorAll<HTMLButtonElement>('.ferr[data-ferr]').forEach((b) => b.classList.toggle('on', b.dataset.ferr === f));
  cadeia = f === 'parede' || f === 'linha' ? new FerramentaCadeia(projeto, f) : null;
  buffer = '';
  previa = null;
  snapAtual = null;
  atualizarBarra();
  tela.style.cursor = f === 'selecionar' ? 'default' : 'crosshair';
  redesenhar();
}

/** Pergunta o que fazer quando há um desenho em andamento; chama `depois` se o fluxo puder seguir. */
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
    toast(n + (n === 1 ? ' trecho criado' : ' trechos criados'));
  }
  atualizarBarra();
  redesenhar();
}

function atualizarBarra(): void {
  const ativa = !!cadeia && cadeia.ativa;
  $('barra-desenho').hidden = !ativa;
  $('comando').hidden = !ativa;
  if (ativa) {
    $('bd-titulo').textContent = ferr === 'parede' ? 'Desenhando parede' : 'Desenhando linha';
    $('cmd-rotulo').textContent = 'Comprimento do próximo trecho:';
    $('cmd-valor').textContent = buffer;
  }
}

// ---------- ponteiro ----------
function pontoMundo(e: PointerEvent): Vec {
  const r = tela.getBoundingClientRect();
  return vista.paraMundo({ x: e.clientX - r.left, y: e.clientY - r.top });
}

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
  const tol = 9 / vista.zoom;
  let melhor: { id: string; d: number } | null = null;
  const teste = (o: Parede | Linha, folga: number): void => {
    const d = distPontoSegmento(p, o.a, o.b) - folga;
    if (d <= tol && (!melhor || d < melhor.d)) melhor = { id: o.id, d };
  };
  for (const w of projeto.paredes) teste(w, espessuraEfetiva(projeto, w) / 2);
  for (const l of projeto.linhas) teste(l, 0);
  return melhor ? (melhor as { id: string }).id : null;
}

tela.addEventListener('pointerdown', (e) => {
  tela.setPointerCapture(e.pointerId);
  if (e.button === 1 || (e.button === 0 && espaco)) {
    panAtivo = { x: e.clientX, y: e.clientY };
    tela.style.cursor = 'grabbing';
    return;
  }
  if (e.button !== 0) return;
  const bruto = pontoMundo(e);
  const snapAtivo = $<HTMLInputElement>('st-snap').checked;
  if (ferr === 'selecionar') {
    const id = pegar(bruto);
    if (!e.shiftKey) selecionados.clear();
    if (id) {
      if (e.shiftKey && selecionados.has(id)) selecionados.delete(id);
      else selecionados.add(id);
    }
    atualizarPainel();
    redesenhar();
    return;
  }
  if (!cadeia) return;
  const p = aplicarSnap(bruto, snapAtivo);
  const r = cadeia.clicar(p, e.shiftKey);
  buffer = '';
  if (r === 'trecho' || r === 'fechou') {
    historico.registrar(projeto);
    marcarSujo();
    atualizarPainel();
  }
  if (r === 'fechou') toast('Contorno fechado');
  previa = cadeia.mover(p, e.shiftKey);
  atualizarBarra();
  redesenhar();
});

tela.addEventListener('pointermove', (e) => {
  if (panAtivo) {
    vista.mover(e.clientX - panAtivo.x, e.clientY - panAtivo.y);
    panAtivo = { x: e.clientX, y: e.clientY };
    redesenhar();
    return;
  }
  const bruto = pontoMundo(e);
  cursor = aplicarSnap(bruto, $<HTMLInputElement>('st-snap').checked);
  $('st-pos').textContent = 'x ' + fmtMm(Math.round(cursor.x)) + ' · y ' + fmtMm(Math.round(cursor.y));
  if (cadeia) previa = cadeia.mover(cursor, e.shiftKey);
  redesenhar();
});

tela.addEventListener('pointerup', () => {
  if (panAtivo) {
    panAtivo = null;
    tela.style.cursor = ferr === 'selecionar' ? 'default' : 'crosshair';
  }
});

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

// ---------- teclado ----------
function emCampo(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA');
}

document.addEventListener('keydown', (e) => {
  if (!$('modal-fundo').hidden) return;
  if (e.code === 'Space' && !emCampo(e)) {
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
    const p = e.shiftKey ? historico.refazer() : historico.desfazer();
    if (p) restaurar(p);
    return;
  }
  if (ctrl && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    const p = historico.refazer();
    if (p) restaurar(p);
    return;
  }
  const emDesenho = !!cadeia && cadeia.ativa;
  if (emDesenho) {
    if (/^[0-9.,]$/.test(e.key) || (/^[mcMC]$/.test(e.key) && buffer.length > 0) || (e.key.toLowerCase() === 'm' && buffer.length > 0)) {
      buffer += e.key;
      $('cmd-valor').textContent = buffer;
      e.preventDefault();
      return;
    }
    if (e.key === 'Backspace') {
      buffer = buffer.slice(0, -1);
      $('cmd-valor').textContent = buffer;
      e.preventDefault();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (buffer) {
        const m = lerMedida(buffer);
        if (m === null || !cadeia!.digitarMedida(m)) toast('Medida inválida');
        else {
          historico.registrar(projeto);
          marcarSujo();
          atualizarPainel();
        }
        buffer = '';
        if (cursor) previa = cadeia!.mover(cursor, e.shiftKey);
        atualizarBarra();
        redesenhar();
      } else finalizarCadeia();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (buffer) {
        buffer = '';
        atualizarBarra();
      } else resolverDesenhoAberto(() => ativarFerramenta('selecionar'));
      return;
    }
    return;
  }
  const atalhos: Record<string, Ferr> = { v: 'selecionar', w: 'parede', l: 'linha' };
  const f = atalhos[e.key.toLowerCase()];
  if (f && !ctrl) {
    ativarFerramenta(f);
    return;
  }
  if (e.key === 'Escape') {
    selecionados.clear();
    atualizarPainel();
    redesenhar();
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && selecionados.size) {
    removerPorIds(projeto, [...selecionados]);
    selecionados.clear();
    aposAlterar();
  }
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
  marcarSujo();
  atualizarPainel();
  atualizarBarra();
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
$('bd-finalizar').addEventListener('click', () => finalizarCadeia());

function salvarArquivo(): void {
  projeto.nome = $<HTMLInputElement>('nome').value.trim() || 'Sem título';
  const blob = new Blob([serializar(projeto)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = projeto.nome.replace(/[^\p{L}\p{N}_-]+/gu, '_') + '.frame3d';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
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

function atualizarPainel(): void {
  selPerfil.value = projeto.padrao.perfil;
  $<HTMLSelectElement>('pad-esp').value = String(projeto.padrao.espacamento);
  $<HTMLInputElement>('pad-altura').value = String(projeto.padrao.altura);
  const g = guiaDoMontante(projeto.padrao.perfil);
  $('pad-guia').textContent = 'U ' + g.alma + ' × ' + g.mesa + ' (automática) (*)';
  const total = projeto.paredes.reduce((s, w) => s + comprimentoParede(w), 0);
  $('info-paredes').textContent = String(projeto.paredes.length);
  $('info-comp').textContent = fmtMm(total / 1000) + ' m';
  $('info-linhas').textContent = String(projeto.linhas.length);

  const sec = $('sec-selecao');
  const ids = [...selecionados];
  const ws = projeto.paredes.filter((w) => selecionados.has(w.id));
  const ls = projeto.linhas.filter((l) => selecionados.has(l.id));
  if (ids.length === 0) {
    sec.innerHTML = '<h3>Seleção</h3><p class="vazio">Nada selecionado. Use a ferramenta Parede (W) para desenhar ou clique em um elemento.</p>';
  } else if (ws.length === 1 && ls.length === 0) {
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
  } else if (ls.length === 1 && ws.length === 0) {
    sec.innerHTML = '<h3>Linha auxiliar</h3><div class="linha-info"><span>Comprimento</span><b>' + fmtMm(Math.hypot(ls[0].b.x - ls[0].a.x, ls[0].b.y - ls[0].a.y)) + ' mm</b></div><button id="sel-conv" class="botao" style="width:100%;margin-top:8px">Converter em parede</button>';
    $('sel-conv').addEventListener('click', () => {
      converterLinhaEmParede(projeto, ls[0].id);
      selecionados.clear();
      aposAlterar();
    });
  } else {
    sec.innerHTML = '<h3>Seleção</h3><div class="linha-info"><span>Elementos</span><b>' + ids.length + '</b></div><p class="vazio">Delete remove os selecionados.</p>';
  }

  // avisos (F0: apenas medidas provisórias em uso)
  const av: string[] = [];
  const usados = new Set<string>(projeto.paredes.map((w) => perfilEfetivo(projeto, w)));
  if (projeto.paredes.length) usados.add(projeto.padrao.perfil);
  for (const id of usados) if (perfilPorId(id).provisorio) av.push('(*) Medida provisória em uso: ' + perfilPorId(id).nome + '.');
  if (projeto.paredes.length) av.push('(*) Medida provisória em uso: guia (alma = bitola + 2 mm, mesa 38 mm).');
  $('avisos').innerHTML = av.length ? av.map((t) => '<div class="aviso">' + t + '</div>').join('') : '<p class="vazio">Sem avisos.</p>';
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
  if (sujo && projeto.paredes.length + projeto.linhas.length > 0) {
    e.preventDefault();
  }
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
$<HTMLInputElement>('nome').value = projeto.nome;
atualizarPainel();
ajustarTela();
enquadrarProjeto();
ativarFerramenta('selecionar');
redesenhar();
(window as unknown as { frame3d: unknown }).frame3d = { get projeto() { return projeto; } };
