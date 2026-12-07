// Camada de REFERÊNCIA com os limites municipais oficiais do IBGE (API de malhas v3, congelada em
// src/data/geo/limites-ibge-sjrp.json). Desde que `montarMunicipios()` passou a ler este mesmo arquivo, o contorno
// aqui COINCIDE com o da camada analítica — antes ele a contradizia, porque a análise corria sobre as células
// Voronoi (D-006). A camada permanece por ser o contorno declaradamente oficial, que o gestor liga para conferir a
// proveniência. Dado estático, versionado e same-origin: nenhuma requisição de rede (C-3).

import Graphic from "@arcgis/core/Graphic.js";
import FeatureLayer from "@arcgis/core/layers/FeatureLayer.js";
import type { Ponto } from "../../domain/types";
import { fecharEmSentidoHorario } from "../../providers/mockProvider";
import limitesJson from "../../data/geo/limites-ibge-sjrp.json";

export const ID_CAMADA_LIMITES = "limites-ibge";
export const TITULO_LIMITES = "Limites oficiais (IBGE)";

interface FeatureLimite {
  properties: { nome: string; codIbge: string };
  geometry: { type: "Polygon"; coordinates: Ponto[][] };
}
const COLECAO = limitesJson as unknown as { features: readonly FeatureLimite[] };

const SR = { wkid: 4326 } as const;
const CAMPO_OBJECTID = "OBJECTID";

/** FeatureLayer client-side com os 24 limites oficiais, contorno tracejado e sem preenchimento. */
export function criarCamadaLimitesIbge(colecao: { features: readonly FeatureLimite[] } = COLECAO): FeatureLayer {
  const fontes = colecao.features.map(
    (f, i) =>
      new Graphic({
        geometry: { type: "polygon" as const, rings: f.geometry.coordinates.map(fecharEmSentidoHorario), spatialReference: SR },
        attributes: { [CAMPO_OBJECTID]: i + 1, nome: f.properties.nome, codIbge: f.properties.codIbge },
      }),
  );
  const layer = new FeatureLayer({
    id: ID_CAMADA_LIMITES,
    title: TITULO_LIMITES,
    source: fontes,
    objectIdField: CAMPO_OBJECTID,
    geometryType: "polygon",
    spatialReference: SR,
    fields: [
      { name: CAMPO_OBJECTID, alias: CAMPO_OBJECTID, type: "oid" },
      { name: "nome", alias: "Município", type: "string" },
      { name: "codIbge", alias: "Código IBGE", type: "string" },
    ],
  });
  // Contorno tracejado, sem preenchimento: lê-se como linha de referência oficial sobre a camada analítica, cujo
  // contorno é hoje o MESMO (ver o cabeçalho deste arquivo). Rótulo próprio na legenda.
  layer.renderer = {
    type: "simple",
    label: "Limite oficial (IBGE)",
    symbol: {
      type: "simple-fill",
      color: [0, 0, 0, 0],
      outline: { color: [93, 64, 55, 0.95], width: 1.4, style: "dash" },
    },
  };
  return layer;
}
