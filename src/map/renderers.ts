// Simbologia das rotas. Parte pura (faixas, larguras) separada da montagem do SDK para poder ser testada.
//
// A camada de rotas usa `rendererPrioridade` (cor por classe, espessura por score) sobre o campo `score`, que
// `map/sincronia.gravarScores` grava a partir de `computeScore`. O renderer provisório da fase anterior ao score foi removido.

import ClassBreaksRenderer from "@arcgis/core/renderers/ClassBreaksRenderer.js";
import { CLASSES_PRIORIDADE } from "../config/theme";

export const CAMPO_SCORE = "score";

export interface FaixaDeClasse {
  classe: string;
  min: number;
  max: number;
}

export const SCORE_MAXIMO = 100;

/** Faixas inteiras de exibição, da mais baixa para a mais alta: `max` é `min` da classe seguinte menos 1. */
export function faixasDeClasse(): FaixaDeClasse[] {
  const asc = [...CLASSES_PRIORIDADE].sort((a, b) => a.min - b.min);
  return asc.map((c, i) => {
    const seguinte = asc[i + 1];
    return { classe: c.nome, min: c.min, max: seguinte === undefined ? SCORE_MAXIMO : seguinte.min - 1 };
  });
}

/** Espessura da linha (px) por score. Crescente em todo o domínio (FR-010); cada classe alarga o traço. */
const PARADAS_LARGURA: readonly { value: number; size: number }[] = [
  { value: 0, size: 1 },
  { value: 40, size: 2.5 },
  { value: 60, size: 4 },
  { value: 80, size: 6 },
  { value: 100, size: 8 },
];

export function larguraPorScore(score: number): number {
  const p = PARADAS_LARGURA;
  const primeira = p[0]!;
  const ultima = p[p.length - 1]!;
  if (score <= primeira.value) return primeira.size;
  if (score >= ultima.value) return ultima.size;
  for (let i = 1; i < p.length; i++) {
    const b = p[i]!;
    if (score <= b.value) {
      const a = p[i - 1]!;
      return a.size + ((score - a.value) / (b.value - a.value)) * (b.size - a.size);
    }
  }
  return ultima.size;
}

/** Diferença mínima entre o fim de uma quebra e o início da seguinte: scores fracionários não caem em vão. */
const FOLGA = 1e-6;

/**
 * Cor por classe e espessura por score (FR-009, FR-010). O rótulo de cada quebra leva o nome da classe e a
 * faixa, de modo que a legenda nunca dependa só da cor (C-9). A classe de um score é `score >= min`, então
 * `maxValue` de cada quebra é o `min` da seguinte descontada uma folga.
 */
/**
 * Rótulo explícito de cada parada de espessura. Sem ele o SDK deriva faixas abertas nos extremos
 * (`> 100`, `< 0`), classes impossíveis num score de 0 a 100. Cada parada que abre uma classe leva o rótulo da
 * classe (o mesmo da legenda de cor); a última, o teto do domínio.
 */
function rotuloDaParada(value: number, faixas: FaixaDeClasse[]): string {
  const faixa = faixas.find((f) => f.min === value);
  return faixa === undefined ? String(value) : `${faixa.classe} (${faixa.min}–${faixa.max})`;
}

export function rendererPrioridade(): ClassBreaksRenderer {
  const faixas = faixasDeClasse();
  const asc = [...CLASSES_PRIORIDADE].sort((a, b) => a.min - b.min);
  const infos = asc.map((c, i) => {
    const faixa = faixas[i]!;
    const seguinte = asc[i + 1];
    return {
      minValue: c.min,
      maxValue: seguinte === undefined ? SCORE_MAXIMO : seguinte.min - FOLGA,
      label: `${faixa.classe} (${faixa.min}–${faixa.max})`,
      symbol: { type: "simple-line" as const, color: c.cor, width: 2, cap: "round" as const, join: "round" as const },
    };
  });
  return new ClassBreaksRenderer({
    field: CAMPO_SCORE,
    classBreakInfos: infos,
    defaultLabel: "Sem score calculado",
    defaultSymbol: { type: "simple-line", color: "#78909c", width: 1 },
    visualVariables: [
      {
        type: "size",
        field: CAMPO_SCORE,
        legendOptions: { title: "Espessura: score de prioridade" },
        stops: PARADAS_LARGURA.map((s) => ({ ...s, label: rotuloDaParada(s.value, faixas) })),
      },
    ],
  });
}
