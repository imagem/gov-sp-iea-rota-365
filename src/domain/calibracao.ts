// A calibração de pesos em linguagem de gestor (2026-11-21).
//
// O peso cru, de 0 a 10, não diz nada a quem o mexe: "F1 = 8" é um número sem unidade. O que diz é a palavra
// ("Muito"), a fatia da nota que o critério passa a ocupar ("21% da nota") e o efeito no ranking — quem subiu,
// quem desceu e por que o primeiro colocado está lá. Funções puras, sem DOM; o painel só as desenha.

import { NOMES_FATORES } from "../config/fatores";
import { alocarPorMaiorResto } from "./scoring";
import type { Contribuicao } from "./types";
import { IDS_FATORES, type IdFator, type PesoSet } from "./weights";

export type NivelPeso = "Não conta" | "Pouco" | "Médio" | "Muito" | "Decisivo";

/** O peso em uma palavra: 0 não conta; 1–3 pouco; 4–6 médio; 7–8 muito; 9–10 decisivo. */
export function nivelDoPeso(peso: number): NivelPeso {
  if (!(peso > 0)) return "Não conta";
  if (peso <= 3) return "Pouco";
  if (peso <= 6) return "Médio";
  if (peso <= 8) return "Muito";
  return "Decisivo";
}

/**
 * Quanto da nota cada critério ocupa, em porcentagens inteiras que somam exatamente 100 (maior resto, a mesma
 * alocação da ficha do trecho). É o significado concreto de um peso: a nota é a média ponderada dos critérios.
 */
export function participacoes(pesos: PesoSet): Record<IdFator, number> {
  const validos = IDS_FATORES.map((id) => (Number.isFinite(pesos[id]) && pesos[id] > 0 ? pesos[id] : 0));
  const soma = validos.reduce((a, x) => a + x, 0);
  const pct = soma > 0 ? alocarPorMaiorResto(validos.map((p) => (100 * p) / soma), 100) : validos.map(() => 0);
  return Object.fromEntries(IDS_FATORES.map((id, i) => [id, pct[i] ?? 0])) as Record<IdFator, number>;
}

/**
 * Quantas posições cada item subiu (positivo) ou desceu (negativo) entre a lista de referência e a atual.
 * Quem não está na referência fica `null`: sem posição anterior, não há variação a mostrar.
 */
export function variacaoDePosicao(atual: readonly { id: string }[], referencia: readonly { id: string }[]): Map<string, number | null> {
  const antes = new Map(referencia.map((s, i) => [s.id, i]));
  return new Map(
    atual.map((s, i) => {
      const a = antes.get(s.id);
      return [s.id, a === undefined ? null : a - i];
    }),
  );
}

const POR_EXTENSO = ["nenhum", "um", "dois", "três", "quatro", "cinco", "seis"];

/** Por que o trecho tem a nota que tem: os três critérios que mais somam, e o resto junto. */
export function explicarLider(score: number, contribuicoes: readonly Contribuicao[]): string {
  const comPontos = contribuicoes.filter((c) => c.pontos > 0).sort((a, b) => b.pontos - a.pontos || (a.id < b.id ? -1 : 1));
  const nome = (id: string): string => NOMES_FATORES[id as IdFator] ?? id;
  const principais = comPontos.slice(0, 3).map((c) => `${c.pontos} de ${nome(c.id)}`);
  const lista = principais.length > 1 ? `${principais.slice(0, -1).join(", ")} e ${principais.at(-1)}` : (principais[0] ?? "nenhum critério");
  let frase = `Soma ${score} pontos: ${lista}.`;
  const resto = comPontos.slice(3);
  const somaResto = resto.reduce((a, c) => a + c.pontos, 0);
  if (somaResto > 0) {
    frase += resto.length === 1 ? ` O outro critério soma ${somaResto}.` : ` Os outros ${POR_EXTENSO[resto.length] ?? resto.length} critérios somam ${somaResto}.`;
  }
  return frase;
}
