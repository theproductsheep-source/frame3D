export interface Vec {
  x: number;
  y: number;
}

/** Parede = eixo (a→b) com perfil, altura e espessura. null = usar o padrão do projeto. */
export interface Parede {
  id: string;
  a: Vec;
  b: Vec;
  perfil: string | null;
  altura: number | null;
  espessura: number | null;
}

/** Linha comum (guia/rascunho). Não gera estrutura. */
export interface Linha {
  id: string;
  a: Vec;
  b: Vec;
}

/** Porta ou janela numa parede. `pos` = distância do início do eixo da parede (a→b) até o início do vão. */
export interface Abertura {
  id: string;
  paredeId: string;
  tipo: 'porta' | 'janela';
  pos: number;
  largura: number;
  altura: number;
  /** altura do peitoril (0 para porta) */
  peitoril: number;
  /** lado para onde a porta abre: +1 = esquerda de a→b, -1 = direita */
  lado: 1 | -1;
  /** dobradiça no início (a) ou no fim (b) do vão */
  dobradica: 'inicio' | 'fim';
}

export interface PadraoProjeto {
  perfil: string;
  espacamento: 400 | 600;
  altura: number;
}

export interface Projeto {
  formato: 'frame3d';
  versao: 1;
  nome: string;
  unidade: 'mm';
  padrao: PadraoProjeto;
  paredes: Parede[];
  linhas: Linha[];
  aberturas: Abertura[];
  proximoId: number;
}
