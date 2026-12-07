import type { Rng } from "../../domain/rng";
import type { Cadeia } from "../../domain/types";

/** Rendimento base em t por hectare de área de produção por ano, por cadeia (ordem de grandeza LUPA). */
export const RENDIMENTO_BASE_T_HA: Record<Cadeia, number> = {
  leite: 5, // leite, em t (~5.000 L/ha/ano em pasto manejado)
  // ovos: uma granja comercial de postura de ~20.000 aves ocupa cerca de 1 ha com a infraestrutura
  // e produz ~360 t de ovos por ano. Diluída na área de produção de uma UPA de poucas dezenas de
  // hectares, a ordem de grandeza é de uma ou poucas unidades de t/ha; 8 t/ha é conservador.
  ovos: 8,
  hortalicas: 25,
  cafe: 2.2,
  cana: 80,
  citros: 35,
  graos: 4,
  // corte: em PESO VIVO (0,3 t/ha em pastagem extensiva); o preço abaixo é por t de peso vivo.
  corte: 0.3,
};

/**
 * Preço médio por tonelada, em R$, na porteira, SP, meados da década de 2010. Valores INDICATIVOS
 * (ordem de grandeza de séries do IEA/CEPEA), não cotações. O valor por hectare resultante vai de
 * ~R$ 1,4 mil (corte) a ~R$ 36 mil (ovos). A comparação entre cadeias é feita em R$, e não em
 * toneladas, porque somar toneladas de produtos distintos não tem significado.
 */
export const PRECO_MEDIO_RS_POR_T: Record<Cadeia, number> = {
  leite: 1200, // ~R$ 1,20/L
  ovos: 4500,
  hortalicas: 1200,
  cafe: 7500, // ~R$ 450/saca de 60 kg
  cana: 85,
  citros: 490, // ~R$ 20/caixa de 40,8 kg
  graos: 800,
  // corte: peso vivo. Carcaça a ~R$ 140/@ (~R$ 9.300/t) x rendimento de carcaça de ~52%.
  corte: 4800,
};

/** Fração média da área total ocupada pela produção da cadeia. */
const FRACAO_PRODUCAO: Record<Cadeia, number> = {
  leite: 0.8,
  ovos: 0.25,
  hortalicas: 0.45,
  cafe: 0.75,
  cana: 0.85,
  citros: 0.8,
  graos: 0.85,
  corte: 0.9,
};

export interface AtributosLupa {
  areaProducaoHa: number;
  producaoTAno: number;
  nEquipamentos: number;
  /** Valor anual da produção, em R$: `producaoTAno` × preço médio da cadeia, com dispersão. */
  valorProducaoRS: number;
}

/**
 * Atributos LUPA de uma UPA a partir da área e da cadeia. A produção é proporcional à área de
 * produção, com ruído log-normal estreito; os equipamentos crescem com a área elevada a 0,6,
 * com dispersão log-normal larga (propriedades de mesma área diferem em mecanização).
 * Ordem fixa de sorteios (C-5): fração de produção, ruído de produção, ruído de equipamentos, ruído de preço.
 */
export function gerarAtributosLupa(areaTotalHa: number, cadeia: Cadeia, rng: Rng): AtributosLupa {
  const fracao = Math.min(0.98, Math.max(0.1, rng.normal(FRACAO_PRODUCAO[cadeia], 0.1)));
  const areaProducaoHa = Math.min(areaTotalHa, areaTotalHa * fracao);
  const producaoTAno = areaProducaoHa * RENDIMENTO_BASE_T_HA[cadeia] * rng.logNormal(0, 0.2);
  const nEquipamentos = Math.round(0.5 * areaTotalHa ** 0.6 * rng.logNormal(0, 0.5));
  const valorProducaoRS = producaoTAno * PRECO_MEDIO_RS_POR_T[cadeia] * rng.logNormal(0, 0.1);
  return { areaProducaoHa, producaoTAno, nEquipamentos, valorProducaoRS };
}
