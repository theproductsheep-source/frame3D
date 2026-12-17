import type { Projeto } from '../core/types.js';
import type { Ambiente } from '../core/ambientes.js';
import type { Estrutura } from '../core/estrutura.js';
import { agruparPecas, totais } from '../core/lista.js';
import { rotuloAbertura } from '../core/aberturas.js';
import { fmtMm } from '../core/geom.js';

const br = (n: number, d = 2): string => n.toFixed(d).replace('.', ',');

/** Tela "Lista": ambientes, aberturas e lista de peças com massa. */
export function htmlLista(p: Projeto, amb: Ambiente[], est: Estrutura): string {
  if (p.paredes.length === 0) {
    return '<h2>Lista de peças</h2><p class="vazio">Desenhe paredes na aba Planta para ver ambientes, aberturas e a lista de peças.</p>';
  }
  const linhas = agruparPecas(est.pecas);
  const t = totais(est.pecas);
  const areaTotal = amb.reduce((s, a) => s + a.area, 0);
  let h = '<div class="topo-lista"><h2>Resumo</h2><button id="btn-csv" class="botao pequeno">Baixar CSV das peças</button></div>';
  h += '<table><tbody>' +
    '<tr><td>Paredes</td><td class="n">' + p.paredes.length + '</td></tr>' +
    '<tr><td>Ambientes · área interna</td><td class="n">' + amb.length + ' · ' + br(areaTotal) + ' m²</td></tr>' +
    '<tr><td>Peças · comprimento linear</td><td class="n">' + t.pecas + ' · ' + br(t.metros, 1) + ' m</td></tr>' +
    '<tr><td>Massa de aço (sem parafusos)</td><td class="n">' + br(t.massa, 1) + ' kg' +
    (areaTotal > 0 ? ' · ' + br(t.massa / areaTotal, 1) + ' kg/m² de piso' : '') + '</td></tr></tbody></table>';
  if (amb.length) {
    h += '<h2>Ambientes</h2><table><thead><tr><th>Nome</th><th class="n">Área (m²)</th><th class="n">Perímetro (m)</th><th class="n">Pé-direito (mm)</th><th class="n">Paredes</th></tr></thead><tbody>' +
      amb.map((a) => '<tr><td>' + a.nome + '</td><td class="n">' + br(a.area) + '</td><td class="n">' + br(a.perimetro) + '</td><td class="n">' + fmtMm(a.altura) + '</td><td class="n">' + a.paredes.length + '</td></tr>').join('') +
      '</tbody></table>';
  }
  if (p.aberturas.length) {
    h += '<h2>Aberturas</h2><table><thead><tr><th>Item</th><th>Tipo</th><th class="n">Largura</th><th class="n">Altura</th><th class="n">Peitoril</th><th class="n">Posição na parede</th></tr></thead><tbody>' +
      p.aberturas.map((a) => '<tr><td>' + rotuloAbertura(p, a) + '</td><td>' + (a.tipo === 'porta' ? 'Porta' : 'Janela') + '</td><td class="n">' + a.largura + '</td><td class="n">' + a.altura + '</td><td class="n">' + (a.tipo === 'janela' ? a.peitoril : '–') + '</td><td class="n">' + fmtMm(a.pos) + ' mm</td></tr>').join('') +
      '</tbody></table>';
  }
  h += '<h2>Peças</h2><table><thead><tr><th>Peça</th><th>Perfil</th><th class="n">Comprimento (mm)</th><th class="n">Qtd</th><th class="n">kg / peça</th><th class="n">Massa (kg)</th></tr></thead><tbody>' +
    linhas.map((l) => '<tr><td>' + l.nome + (l.provisorio ? ' <span class="prov">(*)</span>' : '') + '</td><td>' + l.perfil + '</td><td class="n">' + l.comprimento + '</td><td class="n">' + l.qtd + '</td><td class="n">' + br(l.kgPeca) + '</td><td class="n">' + br(l.massa) + '</td></tr>').join('') +
    '</tbody><tfoot><tr><td colspan="3">Total</td><td class="n">' + t.pecas + '</td><td></td><td class="n">' + br(t.massa) + '</td></tr></tfoot></table>';
  h += '<p class="vazio">(*) Valores provisórios — confirme na ficha técnica do fabricante. Pré-dimensionamento: não substitui projeto estrutural nem ART.</p>';
  return h;
}
