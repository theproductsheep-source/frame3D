import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lerMedida, ortogonal, snapGrade, distPontoSegmento, fmtMm, v } from '../src/core/geom.js';
import { abrir, adicionarParede, converterLinhaEmParede, criarProjeto, espessuraEfetiva, Historico, serializar, comprimentoParede } from '../src/core/project.js';
import { FerramentaCadeia } from '../src/core/ferramentas.js';
import { espessuraPadraoParede, guiaDoMontante } from '../src/core/perfis.js';

test('lerMedida aceita mm, cm e m, com vírgula', () => {
  assert.equal(lerMedida('4000'), 4000);
  assert.equal(lerMedida('4,5m'), 4500);
  assert.equal(lerMedida('250cm'), 2500);
  assert.equal(lerMedida(' 1200 mm '), 1200);
  assert.equal(lerMedida('abc'), null);
  assert.equal(lerMedida('-5'), null);
  assert.equal(lerMedida('0'), null);
});

test('ortogonal trava no eixo dominante; Shift libera', () => {
  assert.deepEqual(ortogonal(v(0, 0), v(100, 30), false), v(100, 0));
  assert.deepEqual(ortogonal(v(0, 0), v(20, -90), false), v(0, -90));
  assert.deepEqual(ortogonal(v(0, 0), v(100, 30), true), v(100, 30));
});

test('snap de grade e distância a segmento', () => {
  assert.deepEqual(snapGrade(v(1049, 551), 100), v(1000, 600));
  assert.equal(distPontoSegmento(v(50, 10), v(0, 0), v(100, 0)), 10);
  assert.equal(distPontoSegmento(v(-30, 40), v(0, 0), v(100, 0)), 50);
});

test('fmtMm usa vírgula decimal', () => {
  assert.equal(fmtMm(4000), '4000');
  assert.equal(fmtMm(12.5), '12,5');
});

test('espessura da parede = bitola + 30 (revestimento); guia = bitola + 2', () => {
  assert.equal(espessuraPadraoParede('ue90'), 120);
  assert.equal(espessuraPadraoParede('ue70'), 100);
  assert.equal(guiaDoMontante('ue90').alma, 92);
  const p = criarProjeto();
  const w = adicionarParede(p, v(0, 0), v(4000, 0))!;
  assert.equal(espessuraEfetiva(p, w), 120);
  assert.equal(comprimentoParede(w), 4000);
});

test('parede de comprimento zero é ignorada', () => {
  const p = criarProjeto();
  assert.equal(adicionarParede(p, v(5, 5), v(5, 5)), null);
  assert.equal(p.paredes.length, 0);
});

test('cadeia de paredes por cliques fecha no primeiro ponto', () => {
  const p = criarProjeto();
  const f = new FerramentaCadeia(p, 'parede');
  assert.equal(f.clicar(v(0, 0), false), 'iniciou');
  f.mover(v(4000, 30), false);
  assert.equal(f.clicar(v(4000, 30), false), 'trecho'); // ortogonal: vira (4000,0)
  f.mover(v(4000, 2500), false);
  assert.equal(f.clicar(v(4000, 2500), false), 'trecho');
  f.mover(v(0, 2500), false);
  assert.equal(f.clicar(v(0, 2500), false), 'trecho');
  f.mover(v(0, 0), false);
  assert.equal(f.clicar(v(0, 0), false), 'fechou');
  assert.equal(p.paredes.length, 4);
  assert.deepEqual(p.paredes[0].b, v(4000, 0));
  assert.equal(f.ativa, false);
});

test('medida digitada segue a direção do mouse, em ortogonal', () => {
  const p = criarProjeto();
  const f = new FerramentaCadeia(p, 'parede');
  f.clicar(v(0, 0), false);
  f.mover(v(900, 40), false);
  assert.ok(f.digitarMedida(4000));
  f.mover(v(4000, 800), false);
  assert.ok(f.digitarMedida(2500));
  assert.deepEqual(p.paredes[0].b, v(4000, 0));
  assert.deepEqual(p.paredes[1].b, v(4000, 2500));
  assert.equal(f.digitarMedida(-3), false);
});

test('Shift (livre) permite ângulo qualquer', () => {
  const p = criarProjeto();
  const f = new FerramentaCadeia(p, 'parede');
  f.clicar(v(0, 0), true);
  f.mover(v(300, 400), true);
  assert.ok(f.digitarMedida(1000));
  assert.ok(Math.abs(p.paredes[0].b.x - 600) < 1e-6);
  assert.ok(Math.abs(p.paredes[0].b.y - 800) < 1e-6);
});

test('finalizar mantém e descartar remove só os trechos da cadeia', () => {
  const p = criarProjeto();
  adicionarParede(p, v(-1000, -1000), v(-2000, -1000)); // anterior
  const f = new FerramentaCadeia(p, 'parede');
  f.clicar(v(0, 0), false);
  f.mover(v(1000, 0), false);
  f.clicar(v(1000, 0), false);
  assert.equal(f.quantidade, 1);
  assert.equal(f.descartar(), 1);
  assert.equal(p.paredes.length, 1);
  f.clicar(v(0, 0), false);
  f.mover(v(1000, 0), false);
  f.clicar(v(1000, 0), false);
  assert.equal(f.finalizar(), 1);
  assert.equal(p.paredes.length, 2);
  assert.equal(f.ativa, false);
});

test('ferramenta Linha não cria paredes; converter linha em parede', () => {
  const p = criarProjeto();
  const f = new FerramentaCadeia(p, 'linha');
  f.clicar(v(0, 0), false);
  f.mover(v(1000, 0), false);
  f.clicar(v(1000, 0), false);
  f.finalizar();
  assert.equal(p.paredes.length, 0);
  assert.equal(p.linhas.length, 1);
  const w = converterLinhaEmParede(p, p.linhas[0].id)!;
  assert.equal(p.linhas.length, 0);
  assert.equal(p.paredes.length, 1);
  assert.equal(comprimentoParede(w), 1000);
});

test('salvar e abrir devolve o mesmo projeto; rejeita arquivos inválidos', () => {
  const p = criarProjeto('Quarto');
  adicionarParede(p, v(0, 0), v(4000, 0));
  const q = abrir(serializar(p));
  assert.deepEqual(q, p);
  assert.throws(() => abrir('não é json'), /JSON/);
  assert.throws(() => abrir('{"formato":"outro"}'), /Frame 3D/);
  assert.throws(() => abrir(JSON.stringify({ ...p, versao: 9 })), /Versão/);
  assert.throws(() => abrir(JSON.stringify({ ...p, padrao: { ...p.padrao, perfil: 'xx' } })), /Perfil/);
});

test('histórico desfaz e refaz', () => {
  const p = criarProjeto();
  const h = new Historico(p);
  adicionarParede(p, v(0, 0), v(1000, 0));
  h.registrar(p);
  adicionarParede(p, v(1000, 0), v(1000, 1000));
  h.registrar(p);
  assert.equal(h.desfazer()!.paredes.length, 1);
  assert.equal(h.desfazer()!.paredes.length, 0);
  assert.equal(h.desfazer(), null);
  assert.equal(h.refazer()!.paredes.length, 1);
});
