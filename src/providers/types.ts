// Contratos da camada de origem plugável (FR-126 a FR-133).

import type FeatureLayer from "@arcgis/core/layers/FeatureLayer.js";

export const CHAVES_DE_CAMADA = ["municipios", "upas", "rotas", "sedes", "lupa"] as const;

export type LayerKey = (typeof CHAVES_DE_CAMADA)[number];

/** `simulado` = gerado no cliente a partir do cenário; `externo` = serviço ou item de portal configurado. */
export type OrigemCamada = "simulado" | "externo";

export interface ResultadoCamada {
  layer: FeatureLayer;
  origem: OrigemCamada;
  /** Presente quando uma origem externa foi configurada e recusada: motivo da degradação para o mock. */
  aviso?: string;
}

/** Geometria esperada de cada camada: origem externa com outra geometria é recusada. */
export const GEOMETRIA_POR_CAMADA: Record<LayerKey, "polygon" | "polyline" | "point"> = {
  municipios: "polygon",
  upas: "polygon",
  rotas: "polyline",
  sedes: "point",
  lupa: "point",
};
