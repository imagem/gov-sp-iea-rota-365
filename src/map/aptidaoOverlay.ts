// Sobreposição do painel de aptidão e risco (FR-080, FR-086). Desenha as propriedades da seleção (faixa × cultura,
// estreitada por célula da matriz ou barra do histograma) coloridas por aptidão. Camada de gráficos: nasce e morre
// com a seleção. As classes vêm do domínio (classificarAptidao); o mapa só desenha o que o painel calculou.
// FR-088: nenhuma amostragem de elevação aqui — os atributos já vieram do cenário.

import Graphic from "@arcgis/core/Graphic.js";
import GraphicsLayer from "@arcgis/core/layers/GraphicsLayer.js";
import type MapView from "@arcgis/core/views/MapView.js";
import type { Ponto } from "../domain/types";
import type { Aptidao } from "../domain/aptidao";

export const ID_CAMADA_APTIDAO = "aptidao-overlay";
export const TITULO_CAMADA_APTIDAO = "Aptidão (seleção)";

export interface DadosOverlayAptidao {
  upas: readonly { id: string; centroide: Ponto; aptidao: Aptidao }[];
}

const SR = { wkid: 4326 } as const;
// Verde (apta) → âmbar (marginal) → vermelho (inapta). Fora da paleta de prioridade das rotas.
const COR: Record<Aptidao, number[]> = {
  Apta: [46, 125, 50, 0.9],
  Marginal: [245, 171, 53, 0.9],
  Inapta: [198, 40, 40, 0.9],
};
const BRANCO = [255, 255, 255, 0.9];
/** C-9: forma E cor. A mesma forma marca a matriz e a tabela do painel (`.iea-aptidao__marca`). */
const FORMA: Record<Aptidao, "circle" | "diamond" | "square"> = { Apta: "circle", Marginal: "diamond", Inapta: "square" };

/** O símbolo de cada aptidão. Exportado para o teste travar que as três não se distinguem só pela cor. */
export function simboloDaAptidao(a: Aptidao) {
  return { type: "simple-marker" as const, style: FORMA[a], size: 6, color: COR[a], outline: { color: BRANCO, width: 0.5 } };
}

const camadas = new WeakMap<MapView, GraphicsLayer>();
function camadaDe(view: MapView): GraphicsLayer | undefined {
  const existente = camadas.get(view);
  if (existente !== undefined) return existente;
  const mapa = view.map;
  if (mapa === null || mapa === undefined) return undefined;
  const layer = new GraphicsLayer({ id: ID_CAMADA_APTIDAO, title: TITULO_CAMADA_APTIDAO, listMode: "hide" });
  mapa.add(layer);
  camadas.set(view, layer);
  return layer;
}

const ponto = ([x, y]: Ponto) => ({ type: "point" as const, x, y, spatialReference: SR });

/** Redesenha a sobreposição; `null` a esvazia. Sem mapa ainda, não faz nada (o chamador repete quando ele existir). */
export function atualizarOverlayAptidao(view: MapView, dados: DadosOverlayAptidao | null): void {
  const layer = camadaDe(view);
  if (layer === undefined) return;
  layer.removeAll();
  if (dados === null) return;
  layer.addMany(
    dados.upas.map(
      (u) =>
        new Graphic({
          geometry: ponto(u.centroide),
          symbol: simboloDaAptidao(u.aptidao),
          attributes: { id: u.id, aptidao: u.aptidao },
        }),
    ),
  );
}
