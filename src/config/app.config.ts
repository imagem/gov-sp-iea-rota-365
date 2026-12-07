import type { ClasseSuperficie } from "../domain/types";

/** Seed padrão do cenário sintético; `?seed=` na URL a sobrescreve (C-5). */
export const SEED_PADRAO = 20260928;

/** Velocidade média por classe de superfície, em km/h (§3.7). Exibida na interface (FR-065). */
export const VELOCIDADE_KMH: Record<ClasseSuperficie, number> = {
  Pavimentada: 60,
  Cascalho: 40,
  Terra: 25,
};

/** Limites superiores, em minutos, das faixas de acessibilidade `0–15`, `15–30`, `30–45`, `45–60` (`>60` é a última). */
export const FAIXAS_ACESSO_MIN: readonly number[] = [15, 30, 45, 60];

/** Distância padrão à rota reconhecida, em metros, para considerar a UPA atendida (camada L5). */
export const LIMIAR_DIST_ROTA_M_PADRAO = 1000;

/** Velocidade a pé/moto no acesso do centroide da UPA até a via, em km/h (perna final do tempo até a sede). */
export const VELOCIDADE_ACESSO_KMH = 5;
