// Sobreposição do painel de cobertura de serviços (FR-063, FR-064): cada propriedade do município escolhido, com a
// simbologia do painel (mesma tabela, `SIMBOLO_ACESSO`), e a sede urbana como ponto de partida. É uma camada de
// gráficos: nasce e morre com a escolha do município, e não é dado do cenário.

import Graphic from "@arcgis/core/Graphic.js";
import GraphicsLayer from "@arcgis/core/layers/GraphicsLayer.js";
import type MapView from "@arcgis/core/views/MapView.js";
import { SIMBOLO_ACESSO, type CategoriaAcesso } from "../config/acessoSimbologia";
import type { Ponto } from "../domain/types";

export const ID_CAMADA_ACESSO = "acesso-overlay";
export const TITULO_CAMADA_ACESSO = "Cobertura de serviços: tempo até a sede";

export interface DadosOverlayAcesso {
  sede: Ponto | null;
  upas: readonly { id: string; centroide: Ponto; categoria: CategoriaAcesso }[];
}

const SR = { wkid: 4326 } as const;
const camadas = new WeakMap<MapView, GraphicsLayer>();

function camadaDe(view: MapView): GraphicsLayer | undefined {
  const existente = camadas.get(view);
  if (existente !== undefined) return existente;
  const mapa = view.map;
  if (mapa === null || mapa === undefined) return undefined;
  const layer = new GraphicsLayer({ id: ID_CAMADA_ACESSO, title: TITULO_CAMADA_ACESSO, listMode: "hide" });
  mapa.add(layer);
  camadas.set(view, layer);
  return layer;
}

const ponto = ([x, y]: Ponto) => ({ type: "point" as const, x, y, spatialReference: SR });

/** Símbolo do mapa para uma categoria: cor e forma vêm da tabela compartilhada com a legenda. */
export function simboloDoMapa(categoria: CategoriaAcesso) {
  const { cor, forma } = SIMBOLO_ACESSO[categoria];
  const contorno = { color: forma === "cruz" ? [0, 0, 0, 1] : [255, 255, 255, 1], width: forma === "cruz" ? 2 : 1 };
  return {
    type: "simple-marker" as const,
    style: forma === "circulo" ? ("circle" as const) : forma === "quadrado" ? ("square" as const) : ("x" as const),
    size: forma === "cruz" ? 9 : 8,
    color: cor,
    outline: contorno,
  };
}

/** Redesenha a sobreposição; `null` a esvazia. Sem mapa ainda, não faz nada (o chamador repete quando ele existir). */
export function atualizarOverlayAcesso(view: MapView, dados: DadosOverlayAcesso | null): void {
  const layer = camadaDe(view);
  if (layer === undefined) return;
  layer.removeAll();
  if (dados === null) return;
  const graficos = dados.upas.map(
    (u) => new Graphic({ geometry: ponto(u.centroide), symbol: simboloDoMapa(u.categoria), attributes: { id: u.id, categoria: u.categoria } }),
  );
  if (dados.sede !== null)
    graficos.push(
      new Graphic({
        geometry: ponto(dados.sede),
        symbol: { type: "simple-marker", style: "diamond", size: 16, color: [255, 255, 255, 1], outline: { color: [13, 13, 13, 1], width: 2.5 } },
        attributes: { id: "sede" },
      }),
    );
  layer.addMany(graficos);
}
