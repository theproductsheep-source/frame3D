import type { Projeto, Vec } from './types.js';
import { dist, mesmoPonto, normalizar, ortogonal, sub, add, mul } from './geom.js';
import { adicionarLinha, adicionarParede, removerPorIds } from './project.js';

export type Previa = { de: Vec; ate: Vec } | null;

/**
 * Ferramenta de desenho em cadeia (Parede ou Linha).
 * Máquina de estados pura, testável sem interface:
 *  - clicar define o ponto inicial; cada novo clique cria um trecho e continua a cadeia;
 *  - digitar uma medida cria um trecho com esse comprimento na direção do mouse;
 *  - clicar de volta no primeiro ponto fecha a cadeia e termina;
 *  - finalizar() mantém o que foi desenhado; descartar() remove o trecho desta cadeia.
 */
export class FerramentaCadeia {
  private inicio: Vec | null = null;
  private primeiro: Vec | null = null;
  private ids: string[] = [];
  private cursor: Vec | null = null;
  private livre = false;

  constructor(
    private projeto: Projeto,
    readonly tipo: 'parede' | 'linha',
  ) {}

  get ativa(): boolean {
    return this.inicio !== null;
  }
  get quantidade(): number {
    return this.ids.length;
  }
  get ponto(): Vec | null {
    return this.inicio;
  }

  /** O projeto pode ser substituído (abrir arquivo, desfazer): a cadeia em curso é abandonada. */
  trocarProjeto(p: Projeto): void {
    this.projeto = p;
    this.reiniciar();
  }

  private reiniciar(): void {
    this.inicio = null;
    this.primeiro = null;
    this.ids = [];
  }

  private fim(alvo: Vec): Vec {
    return this.inicio ? ortogonal(this.inicio, alvo, this.livre) : alvo;
  }

  mover(p: Vec, livre: boolean): Previa {
    this.cursor = p;
    this.livre = livre;
    return this.inicio ? { de: this.inicio, ate: this.fim(p) } : null;
  }

  private criar(a: Vec, b: Vec): boolean {
    const o = this.tipo === 'parede' ? adicionarParede(this.projeto, a, b) : adicionarLinha(this.projeto, a, b);
    if (!o) return false;
    this.ids.push(o.id);
    return true;
  }

  /** Retorna 'iniciou' | 'trecho' | 'fechou' | 'ignorado'. */
  clicar(p: Vec, livre: boolean): 'iniciou' | 'trecho' | 'fechou' | 'ignorado' {
    this.livre = livre;
    if (!this.inicio) {
      this.inicio = { ...p };
      this.primeiro = { ...p };
      return 'iniciou';
    }
    const b = this.fim(p);
    if (!this.criar(this.inicio, b)) return 'ignorado';
    if (this.primeiro && this.ids.length > 1 && mesmoPonto(b, this.primeiro)) {
      this.reiniciar();
      return 'fechou';
    }
    this.inicio = { ...b };
    return 'trecho';
  }

  /** Cria um trecho com `medida` mm na direção atual do mouse. */
  digitarMedida(medida: number): boolean {
    if (!this.inicio || !this.cursor || !(medida > 0)) return false;
    const alvo = this.fim(this.cursor);
    let dir = normalizar(sub(alvo, this.inicio));
    if (dir.x === 0 && dir.y === 0) dir = { x: 1, y: 0 };
    const b = add(this.inicio, mul(dir, medida));
    if (!this.criar(this.inicio, b)) return false;
    this.inicio = { ...b };
    if (this.primeiro && this.ids.length > 1 && dist(b, this.primeiro) < 0.5) this.reiniciar();
    return true;
  }

  /** Termina a cadeia mantendo os trechos. */
  finalizar(): number {
    const n = this.ids.length;
    this.reiniciar();
    return n;
  }

  /** Termina a cadeia apagando os trechos criados nela. */
  descartar(): number {
    const n = this.ids.length;
    removerPorIds(this.projeto, this.ids);
    this.reiniciar();
    return n;
  }
}
