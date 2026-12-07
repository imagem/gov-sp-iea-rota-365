// Sobreposição do painel de escoamento por cadeia (FR-053, FR-054, FR-057): as propriedades não atendidas, com
// simbologia própria (losango magenta, fora da paleta de prioridade e da cor das UPAs), e a sequência de coleta
// numerada sobre as rotas. É uma camada de gráficos: nasce e morre com a seleção de cadeia, e não é dado do cenário.
// A lista de ids vem do domínio (`naoAtendidas`, `sequenciaDeColeta`): o mapa desenha o que o painel calculou.

import Graphic from "@arcgis/core/Graphic.js";
import GraphicsLayer from "@arcgis/core/layers/GraphicsLayer.js";
import type MapView from "@arcgis/core/views/MapView.js";
import type { Ponto, SegmentoRota, Upa } from "../domain/types";

export const ID_CAMADA_CADEIAS = "cadeias-overlay";
export const TITULO_CAMADA_CADEIAS = "Escoamento: não atendidas e sequência de coleta";

export interface DadosOverlay {
  naoAtendidas: readonly Pick<Upa, "id" | "centroide">[];
  /** Na ordem de coleta: o primeiro recebe o número 1. */
  sequencia: readonly Pick<SegmentoRota, "id" | "paths">[];
}

const SR = { wkid: 4326 } as const;
const COR_NAO_ATENDIDA = [216, 27, 96, 0.95];
const COR_SEQUENCIA = [21, 101, 192, 0.85];

const camadas = new WeakMap<MapView, GraphicsLayer>();

function camadaDe(view: MapView): GraphicsLayer | undefined {
  const existente = camadas.get(view);
  if (existente !== undefined) return existente;
  const mapa = view.map;
  if (mapa === null || mapa === undefined) return undefined;
  const layer = new GraphicsLayer({ id: ID_CAMADA_CADEIAS, title: TITULO_CAMADA_CADEIAS, listMode: "hide" });
  mapa.add(layer); // no topo: é o que o gestor pediu para ver agora
  camadas.set(view, layer);
  return layer;
}

/** Ponto da trilha mais próximo do meio da rota, onde o número fica. */
export function pontoDoRotulo(paths: readonly (readonly Ponto[])[]): Ponto | null {
  let maior: readonly Ponto[] = [];
  for (const p of paths) if (p.length > maior.length) maior = p;
  return maior.length === 0 ? null : maior[Math.floor((maior.length - 1) / 2)]!;
}

const ponto = ([x, y]: Ponto) => ({ type: "point" as const, x, y, spatialReference: SR });

/** Redesenha a sobreposição; `null` a esvazia. Sem mapa ainda, não faz nada (o chamador repete quando ele existir). */
export function atualizarOverlayCadeias(view: MapView, dados: DadosOverlay | null): void {
  const layer = camadaDe(view);
  if (layer === undefined) return;
  layer.removeAll();
  if (dados === null) return;
  const graficos: Graphic[] = [];
  for (const s of dados.sequencia)
    graficos.push(
      new Graphic({
        geometry: { type: "polyline", paths: s.paths.map((p) => p.map(([x, y]) => [x, y])), spatialReference: SR },
        symbol: { type: "simple-line", color: COR_SEQUENCIA, width: 5 },
        attributes: { id: s.id },
      }),
    );
  for (const u of dados.naoAtendidas)
    graficos.push(
      new Graphic({
        geometry: ponto(u.centroide),
        symbol: { type: "simple-marker", style: "diamond", size: 10, color: COR_NAO_ATENDIDA, outline: { color: [255, 255, 255, 1], width: 1.2 } },
        attributes: { id: u.id },
      }),
    );
  dados.sequencia.forEach((s, i) => {
    const p = pontoDoRotulo(s.paths);
    if (p === null) return;
    graficos.push(
      new Graphic({
        geometry: ponto(p),
        symbol: { type: "simple-marker", style: "circle", size: 20, color: [255, 255, 255, 1], outline: { color: [13, 71, 161, 1], width: 2 } },
        attributes: { id: s.id, ordem: i + 1 },
      }),
      new Graphic({
        geometry: ponto(p),
        symbol: { type: "text", text: String(i + 1), color: [13, 71, 161, 1], font: { size: 10, weight: "bold" }, yoffset: -3.5 },
        attributes: { id: s.id, ordem: i + 1 },
      }),
    );
  });
  layer.addMany(graficos);
}
