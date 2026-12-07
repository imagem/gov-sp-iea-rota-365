// Classificação fundiária pelo módulo fiscal (Lei 8.629/1993). Camada pura: sem SDK, sem DOM.

import type { ClasseFundiaria } from "./types";

/** Da menor para a maior, com o limite SUPERIOR de cada classe em módulos fiscais (inclusivo, exceto o minifúndio). */
export const CLASSES_FUNDIARIAS: readonly { classe: ClasseFundiaria; ate: number }[] = [
  { classe: "Minifúndio", ate: 1 },
  { classe: "Pequena propriedade", ate: 4 },
  { classe: "Média propriedade", ate: 15 },
  { classe: "Grande propriedade", ate: Number.POSITIVE_INFINITY },
];

/** Minifúndio: abaixo de 1 módulo. Pequena: de 1 a 4. Média: acima de 4 até 15. Grande: acima de 15. */
export function classeFundiaria(moduloFiscal: number): ClasseFundiaria {
  if (!(moduloFiscal >= 1)) return "Minifúndio";
  if (moduloFiscal <= 4) return "Pequena propriedade";
  if (moduloFiscal <= 15) return "Média propriedade";
  return "Grande propriedade";
}
