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
  proximoId: number;
}
