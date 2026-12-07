// Sobreposição do painel de clusters de porte (FR-073). Desenha as propriedades de cada cluster como pontos pequenos e o
// centroide como um disco com o número de UPAs. Camada de gráficos: nasce e morre com o painel, não é dado do cenário.
// As listas vêm do domínio (`agrupar`): o mapa desenha o que o painel calculou.

import Graphic from "@arcgis/core/Graphic.js";
import GraphicsLayer from "@arcgis/core/layers/GraphicsLayer.js";
import type MapView from "@arcgis/core/views/MapView.js";
import type { Ponto } from "../domain/types";

export const ID_CAMADA_CLUSTERS = "clusters-overlay";
export const TITULO_CAMADA_CLUSTERS = "Clusters de porte";

export interface DadosOverlayClusters {
  tipo: "grande" | "pequena";
  clusters: readonly { id: string; centroide: Ponto; nUpas: number; pontos: readonly Ponto[] }[];
}

const SR = { wkid: 4326 } as const;
// Cores fora da paleta de prioridade, da cor das UPAs e do magenta de "não atendida": verde-azulado para grandes, âmbar para pequenos.
const COR = {
  grande: { ponto: [0, 121, 107, 0.55] as number[], disco: [0, 121, 107, 0.95] as number[] },
  pequena: { ponto: [245, 124, 0, 0.5] as number[], disco: [230, 108, 0, 0.95] as number[] },
};
const BRANCO = [255, 255, 255, 1];

const camadas = new WeakMap<MapView, GraphicsLayer>();
function camadaDe(view: MapView): GraphicsLayer | undefined {
  const existente = camadas.get(view);
  if (existente !== undefined) return existente;
  const mapa = view.map;
  if (mapa === null || mapa === undefined) return undefined;
  const layer = new GraphicsLayer({ id: ID_CAMADA_CLUSTERS, title: TITULO_CAMADA_CLUSTERS, listMode: "hide" });
  mapa.add(layer);
  camadas.set(view, layer);
  return layer;
}

const ponto = ([x, y]: Ponto) => ({ type: "point" as const, x, y, spatialReference: SR });
/** Disco cresce com a contagem (raiz, para a área não explodir), preso a uma faixa legível. */
const raioDoDisco = (n: number): number => Math.max(16, Math.min(40, 10 + Math.sqrt(n) * 2));

/** Redesenha a sobreposição; `null` a esvazia. Sem mapa ainda, não faz nada (o chamador repete quando ele existir). */
export function atualizarOverlayClusters(view: MapView, dados: DadosOverlayClusters | null): void {
  const layer = camadaDe(view);
  if (layer === undefined) return;
  layer.removeAll();
  if (dados === null) return;
  const cor = COR[dados.tipo];
  const graficos: Graphic[] = [];
  for (const c of dados.clusters)
    for (const p of c.pontos)
      graficos.push(new Graphic({ geometry: ponto(p), symbol: { type: "simple-marker", style: "circle", size: 5, color: cor.ponto, outline: { color: [0, 0, 0, 0], width: 0 } }, attributes: { cluster: c.id } }));
  for (const c of dados.clusters) {
    const tamanho = raioDoDisco(c.nUpas);
    graficos.push(
      new Graphic({ geometry: ponto(c.centroide), symbol: { type: "simple-marker", style: "circle", size: tamanho, color: cor.disco, outline: { color: BRANCO, width: 2 } }, attributes: { cluster: c.id, nUpas: c.nUpas } }),
      new Graphic({ geometry: ponto(c.centroide), symbol: { type: "text", text: String(c.nUpas), color: BRANCO, font: { size: 11, weight: "bold" }, yoffset: -4 }, attributes: { cluster: c.id } }),
    );
  }
  layer.addMany(graficos);
}
