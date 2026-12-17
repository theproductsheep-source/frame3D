import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abrir, adicionarParede, criarAmbienteRetangular, criarProjeto, removerPorIds, serializar } from '../src/core/project.js';
import { detectarAmbientes } from '../src/core/ambientes.js';
import { gerarEstrutura } from '../src/core/estrutura.js';
import { cabe, criarAbertura, localizarParede } from '../src/core/aberturas.js';
import { agruparPecas, totais } from '../src/core/lista.js';

const contar = (pecas: { tipo: string; mult: number }[], tipo: string): number =>
  pecas.filter((p) => p.tipo === tipo).reduce((s, p) => s + p.mult, 0);

test('ambiente retangular de 4000x2500 internos tem exatamente 10 m²', () => {
  const p = criarProjeto();
  const ws = criarAmbienteRetangular(p, { x: 0, y: 0 }, { x: 4000, y: 2500 });
  assert.equal(ws.length, 4);
  const amb = detectarAmbientes(p);
  assert.equal(amb.length, 1);
  assert.ok(Math.abs(amb[0].area - 10) < 1e-6, 'área ' + amb[0].area);
  assert.ok(Math.abs(amb[0].perimetro - 13) < 1e-6);
  assert.equal(amb[0].altura, 2700);
});

test('ambiente pequeno demais não é criado', () => {
  const p = criarProjeto();
  assert.equal(criarAmbienteRetangular(p, { x: 0, y: 0 }, { x: 300, y: 3000 }).length, 0);
});

test('parede aberta não forma ambiente; dois cômodos com parede em T formam dois', () => {
  const p = criarProjeto();
  adicionarParede(p, { x: 0, y: 0 }, { x: 4000, y: 0 });
  adicionarParede(p, { x: 4000, y: 0 }, { x: 4000, y: 3000 });
  assert.equal(detectarAmbientes(p).length, 0);
  adicionarParede(p, { x: 4000, y: 3000 }, { x: 0, y: 3000 });
  adicionarParede(p, { x: 0, y: 3000 }, { x: 0, y: 0 });
  assert.equal(detectarAmbientes(p).length, 1);
  adicionarParede(p, { x: 2000, y: 0 }, { x: 2000, y: 3000 }); // divisória em T nas duas pontas
  const amb = detectarAmbientes(p);
  assert.equal(amb.length, 2);
  assert.ok(amb[0].area > 0 && amb[1].area > 0);
});

test('painel isolado 2400x2700 @400: 7 montantes de 2695, 2 guias, ~32,8 kg', () => {
  const p = criarProjeto();
  adicionarParede(p, { x: 0, y: 0 }, { x: 2400, y: 0 });
  const e = gerarEstrutura(p);
  assert.equal(contar(e.pecas, 'montante'), 7);
  assert.equal(e.pecas.filter((x) => x.tipo === 'montante').every((x) => x.comprimento === 2695), true);
  assert.equal(contar(e.pecas, 'guia-inferior') + contar(e.pecas, 'guia-superior'), 2);
  const t = totais(e.pecas);
  assert.ok(Math.abs(t.massa - 32.8) < 0.6, 'massa ' + t.massa);
});

test('cantos: a parede que passa avança e a outra recua meia espessura', () => {
  const p = criarProjeto();
  const ws = criarAmbienteRetangular(p, { x: 0, y: 0 }, { x: 4000, y: 2500 });
  const e = gerarEstrutura(p);
  const ext = e.extensoes.get(ws[0].id)!; // primeira parede: avança nas duas pontas? só onde é a de menor id
  assert.equal(ext.a, 60); // sobre a última (D→A)
  assert.equal(ext.b, 60); // sobre a segunda (B→C)
  const seg = e.extensoes.get(ws[1].id)!;
  assert.equal(seg.a, -60);
  assert.equal(seg.b, 60);
});

test('abertura: remove montantes do vão, cria ombreiras, verga e peitoril', () => {
  const p = criarProjeto();
  adicionarParede(p, { x: 0, y: 0 }, { x: 3000, y: 0 });
  const antes = gerarEstrutura(p);
  const j = criarAbertura(p, p.paredes[0].id, 'janela', 1500, 1)!;
  assert.ok(j);
  const e = gerarEstrutura(p);
  assert.equal(contar(e.pecas, 'verga'), 2); // caixa = 2 perfis
  assert.equal(e.pecas.filter((x) => x.tipo === 'peitoril').length, 1);
  assert.equal(contar(e.pecas, 'ombreira-apoio'), 2);
  assert.equal(contar(e.pecas, 'ombreira-montante'), 2);
  assert.ok(contar(e.pecas, 'curto-superior') >= 1 && contar(e.pecas, 'curto-inferior') >= 1);
  // nenhum montante comum dentro de [pos-80, pos+largura+80]
  for (const m of e.pecas.filter((x) => x.tipo === 'montante')) {
    assert.ok(m.cx < j.pos - 60 || m.cx > j.pos + j.largura + 60, 'montante em ' + m.cx);
  }
  assert.ok(contar(e.pecas, 'montante') < contar(antes.pecas, 'montante'));
});

test('porta interrompe a guia inferior', () => {
  const p = criarProjeto();
  adicionarParede(p, { x: 0, y: 0 }, { x: 3000, y: 0 });
  criarAbertura(p, p.paredes[0].id, 'porta', 1500, 1);
  const e = gerarEstrutura(p);
  assert.equal(contar(e.pecas, 'guia-inferior'), 2);
  assert.equal(contar(e.pecas, 'guia-superior'), 1);
  assert.equal(contar(e.pecas, 'peitoril'), 0);
});

test('aberturas não se sobrepõem e respeitam a parede', () => {
  const p = criarProjeto();
  adicionarParede(p, { x: 0, y: 0 }, { x: 3000, y: 0 });
  const id = p.paredes[0].id;
  assert.ok(criarAbertura(p, id, 'porta', 1000, 1));
  assert.equal(criarAbertura(p, id, 'porta', 1000, 1), null);
  assert.ok(cabe(p, id, 1800, 800));
  assert.equal(cabe(p, id, 2500, 800), false);
  const ab = criarAbertura(p, id, 'janela', 2900, 1)!; // encosta no fim (ajustada)
  assert.equal(ab.pos + ab.largura <= 3000, true);
  assert.ok(localizarParede(p, { x: 500, y: 20 }, 50));
  assert.equal(localizarParede(p, { x: 500, y: 900 }, 50), null);
});

test('quarto de 10 m² com porta e janela: lista de peças e avisos coerentes', () => {
  const p = criarProjeto();
  const ws = criarAmbienteRetangular(p, { x: 0, y: 0 }, { x: 4000, y: 2500 });
  criarAbertura(p, ws[2].id, 'porta', 1000, -1);
  criarAbertura(p, ws[0].id, 'janela', 2000, 1);
  const e = gerarEstrutura(p);
  const lista = agruparPecas(e.pecas);
  const t = totais(e.pecas);
  assert.ok(lista.length >= 6);
  assert.ok(t.massa > 80 && t.massa < 250, 'massa ' + t.massa);
  assert.ok(e.avisos.some((a) => a.texto.includes('(*)')));
  assert.equal(detectarAmbientes(p).length, 1);
});

test('excluir parede remove suas aberturas; salvar/abrir preserva aberturas e aceita arquivo antigo', () => {
  const p = criarProjeto();
  adicionarParede(p, { x: 0, y: 0 }, { x: 3000, y: 0 });
  criarAbertura(p, p.paredes[0].id, 'janela', 1500, 1);
  const q = abrir(serializar(p));
  assert.equal(q.aberturas.length, 1);
  const antigo = JSON.parse(serializar(p)) as Record<string, unknown>;
  delete antigo['aberturas'];
  assert.equal(abrir(JSON.stringify(antigo)).aberturas.length, 0);
  removerPorIds(p, [p.paredes[0].id]);
  assert.equal(p.aberturas.length, 0);
});

test('encontro em T recua a parede que chega e cria montante de encontro', () => {
  const p = criarProjeto();
  const a = adicionarParede(p, { x: 0, y: 0 }, { x: 4000, y: 0 })!;
  const b = adicionarParede(p, { x: 2000, y: 0 }, { x: 2000, y: 3000 })!;
  const e = gerarEstrutura(p);
  assert.equal(e.extensoes.get(b.id)!.a, -60);
  assert.equal(e.pecas.filter((x) => x.paredeId === a.id && x.tipo === 'encontro').length, 1);
});
