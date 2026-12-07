// Nomes dos seis fatores do score e a regra de normalização de cada um, em texto (FR-020, FR-021).
// As regras espelham `domain/scoring.ts`; os limiares que dependem do cenário (p95, p90) vêm do contexto de
// normalização, para o texto dizer o número que de fato satura o fator naquele cenário.

import { DECLIVIDADE_SATURACAO_PCT, type ContextoNormalizacao } from "../domain/scoring";
import type { IdFator } from "../domain/weights";

/** Título do painel de calibração (barra de ações e cabeçalho). */
export const TITULO_PESOS = "Calibração de pesos";

export const NOMES_FATORES: Record<IdFator, string> = {
  F1: "Propriedades atendidas",
  F2: "Produção escoada",
  F3: "Dependência exclusiva",
  F4: "Criticidade física",
  F5: "Conectividade a serviços",
  F6: "Retorno por quilômetro",
};

/**
 * O título de cada critério na calibração, em linguagem de gestor (2026-11-21). "F1 · Propriedades atendidas" com um
 * slider de 0 a 10 não dizia o que mexer nele muda; a pergunta diz o que o critério mede.
 */
export const PERGUNTA_DO_FATOR: Record<IdFator, string> = {
  F1: "Quantas propriedades usam a estrada",
  F2: "Quanto vale a produção que passa por ela",
  F3: "Propriedades sem outro caminho",
  F4: "Estrada frágil: terra e declive",
  F5: "Caminho até a sede do município",
  F6: "Retorno por quilômetro de obra",
};

/** O que sobe no ranking quando o critério pesa mais: o efeito, dito antes de a pessoa mexer. */
export const FRASE_DO_FATOR: Record<IdFator, string> = {
  F1: "Estradas usadas por mais propriedades sobem no ranking.",
  F2: "Estradas por onde escoa produção de mais valor sobem.",
  F3: "Estradas que, fechadas, deixam propriedades sem saída sobem.",
  F4: "Trechos de terra e de declive forte, que a chuva interrompe primeiro, sobem.",
  F5: "Trechos no trajeto das propriedades até a sede, onde estão serviços e comércio, sobem.",
  F6: "Trechos curtos que atendem muito sobem: rendem mais por quilômetro de obra.",
};

const numero = (n: number, casas = 0): string => n.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });

/** Valor em reais abreviado: R$ 1,2 mi / R$ 350 mil. */
export function reais(v: number): string {
  // Arredonda antes de escolher o degrau: 999.950 vira "R$ 1,0 mi", não "R$ 1.000 mil".
  if (Math.round(v / 1_000) >= 1_000) return `R$ ${numero(v / 1_000_000, 1)} mi`;
  if (v >= 1_000) return `R$ ${numero(v / 1_000)} mil`;
  return `R$ ${numero(v)}`;
}

/** Regra de normalização do fator, com os limiares do cenário quando ele já foi carregado. */
export function regraDeNormalizacao(id: IdFator, ctx: ContextoNormalizacao | null): string {
  switch (id) {
    case "F1":
      return ctx === null
        ? "0 UPA = 0 · saturado no p95 de UPAs por via do cenário = 1 · linear."
        : `0 UPA = 0 · ${numero(ctx.p95Upas, 0)} UPAs ou mais (p95 do cenário) = 1 · linear.`;
    case "F2":
      return ctx === null
        ? "R$ 0 = 0 · saturado no p95 do valor escoado = 1 · linear sobre log(1 + valor)."
        : `R$ 0 = 0 · ${reais(ctx.p95Producao)}/ano ou mais (p95 do cenário) = 1 · linear sobre log(1 + valor).`;
    case "F3":
      return "Fração das UPAs atendidas que não têm segundo caminho até a sede · já está entre 0 e 1, sem transformação.";
    case "F4":
      return `60% pela declividade (0% = 0 · ${DECLIVIDADE_SATURACAO_PCT}% ou mais = 1) e 40% pela superfície (terra = 1 · cascalho = 0,5 · pavimentada = 0). Terra com ${DECLIVIDADE_SATURACAO_PCT}% ou mais vale 1.`;
    case "F5":
      return ctx === null
        ? "0 = 0 · saturado no p90 de UPAs com o trecho no caminho até a sede = 1 · linear."
        : `0 = 0 · ${numero(ctx.p90Servico, 1)} UPAs ou mais (p90 do cenário) com o trecho no caminho até a sede = 1 · linear.`;
    case "F6":
      return "(UPAs atendidas normalizadas + valor escoado normalizado) por km de extensão · saturado no p95 do cenário = 1 · linear sobre log(1 + retorno).";
  }
}
