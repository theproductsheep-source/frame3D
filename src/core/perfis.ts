/**
 * Biblioteca de perfis (F0). Valores com `provisorio: true` vêm do manual e
 * ainda precisam ser confirmados na ficha técnica do fabricante (marca (*)).
 */
export interface PerfilMontante {
  id: string;
  nome: string;
  /** alma do montante (mm) */
  bitola: number;
  mesa: number;
  enrijecedor: number;
  uso: string;
  provisorio: boolean;
}

export const PERFIS: PerfilMontante[] = [
  { id: 'ue70', nome: 'Ue 70', bitola: 70, mesa: 40, enrijecedor: 12, uso: 'Divisórias leves', provisorio: true },
  { id: 'ue90', nome: 'Ue 90', bitola: 90, mesa: 40, enrijecedor: 12, uso: 'Paredes estruturais', provisorio: false },
  { id: 'ue140', nome: 'Ue 140', bitola: 140, mesa: 40, enrijecedor: 12, uso: 'Laje / viga', provisorio: false },
  { id: 'ue200', nome: 'Ue 200', bitola: 200, mesa: 40, enrijecedor: 12, uso: 'Laje / viga', provisorio: false },
];

/** Revestimento somado nas duas faces (ex.: 15 + 15 mm). Editável no futuro. */
export const REVESTIMENTO_TOTAL = 30;
/** A guia tem a alma 2 mm maior que a bitola do montante (*) */
export const FOLGA_GUIA = 2;
export const MESA_GUIA = 38;

export function perfilPorId(id: string): PerfilMontante {
  const p = PERFIS.find((x) => x.id === id);
  if (!p) throw new Error('Perfil desconhecido: ' + id);
  return p;
}

export function espessuraPadraoParede(perfilId: string): number {
  return perfilPorId(perfilId).bitola + REVESTIMENTO_TOTAL;
}

export function guiaDoMontante(perfilId: string): { alma: number; mesa: number; provisorio: true } {
  return { alma: perfilPorId(perfilId).bitola + FOLGA_GUIA, mesa: MESA_GUIA, provisorio: true };
}
