// Resolve a origem de cada camada de forma independente: simulado por padrão, externo quando
// `VITE_LAYER_<CAMADA>` nomeia um portal item ou feature service válido (FR-126 a FR-128).
// Nunca lança por causa de origem externa: degrada só aquela camada para o simulado, com aviso.

import { prepararImoveis } from "../data/geo/base";
import type { CenarioServido } from "../domain/types";
import { carregarCamadaExterna, type DependenciasExterna } from "./externalProvider";
import { criarCamadaSimulada } from "./mockProvider";
import type { LayerKey, ResultadoCamada } from "./types";

export const chaveDeEnv = (key: LayerKey): string => `VITE_LAYER_${key.toUpperCase()}`;

function origemConfigurada(key: LayerKey): string {
  const valor = (import.meta.env as Record<string, unknown>)[chaveDeEnv(key)];
  return typeof valor === "string" ? valor.trim() : "";
}

export async function resolverCamada(
  key: LayerKey,
  cenario: CenarioServido,
  deps?: DependenciasExterna,
): Promise<ResultadoCamada> {
  const valor = origemConfigurada(key);
  if (valor === "") {
    if (key === "upas") await prepararImoveis();
    return { layer: criarCamadaSimulada(key, cenario), origem: "simulado" };
  }

  const r = await carregarCamadaExterna(key, valor, deps);
  if ("layer" in r) return { layer: r.layer, origem: "externo" };

  const aviso = `Camada "${key}": dado externo recusado (${r.motivo}); em uso o dado simulado.`;
  console.warn(`[IEA] ${aviso}`);
  if (key === "upas") await prepararImoveis();
  return { layer: criarCamadaSimulada(key, cenario), origem: "simulado", aviso };
}
