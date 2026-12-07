// Sobreposição do Panorama: a mancha de valor em HEXÁGONOS (o SDK só agrega em geohash, que é retângulo) e, quando a
// pessoa escolhe uma classe de prioridade, os trechos dessa classe. É a única camada que o Panorama deixa à mostra
// (ver `contextoDaPagina`). Mesma divisão das outras sobreposições: o painel calcula, o mapa desenha.
//
// A cor segue o TEMA: a rampa escura (claro = mais) some sobre o Mapa claro de ruas, então a camada redesenha com a
// rampa clara quando o tema troca. Fica ABAIXO dos limites municipais, para o contorno ciano continuar legível.

import Graphic from "@arcgis/core/Graphic.js";
import GraphicsLayer from "@arcgis/core/layers/GraphicsLayer.js";
import type MapView from "@arcgis/core/views/MapView.js";
import { faixaDoValor } from "../config/theme";
import type { Ponto } from "../domain/types";
import { aoSincronizarTema, temaEfetivo, type TemaEfetivo } from "../ui/common/Tema";
import { store } from "../state/store";

export const ID_CAMADA_PANORAMA = "panorama-overlay";
export const TITULO_CAMADA_PANORAMA = "Panorama: valor por hexágono";

export interface HexagonoNoMapa {
  readonly anel: readonly Ponto[];
  /** Propriedades que passaram no filtro da seleção. */
  readonly n: number;
  /** Média do valor anual de produção (R$) das que passaram. */
  readonly media: number;
}

export interface TrechosNoMapa {
  readonly cor: string;
  readonly paths: readonly (readonly Ponto[])[];
}

export interface DadosPanorama {
  readonly hexagonos: readonly HexagonoNoMapa[];
  readonly trechos: TrechosNoMapa | null;
}

const SR = { wkid: 4326 } as const;
const CINZA_ESMAECIDO: Record<TemaEfetivo, number[]> = {
  escuro: [120, 144, 156, 0.14],
  claro: [96, 110, 120, 0.12],
};
const CONTORNO_HEX: Record<TemaEfetivo, number[]> = {
  escuro: [255, 255, 255, 0.28],
  claro: [255, 255, 255, 0.7],
};
const BRANCO = [255, 255, 255, 0.95];

interface Estado {
  layer: GraphicsLayer;
  ultimo: DadosPanorama | null;
}
const estados = new WeakMap<MapView, Estado>();

function estadoDe(view: MapView): Estado | undefined {
  const existente = estados.get(view);
  if (existente !== undefined) return existente;
  const mapa = view.map;
  if (mapa === null || mapa === undefined) return undefined;
  const layer = new GraphicsLayer({ id: ID_CAMADA_PANORAMA, title: TITULO_CAMADA_PANORAMA, listMode: "hide" });
  const abaixoDosMunicipios = mapa.layers.findIndex((l) => l.id === "municipios");
  mapa.add(layer, abaixoDosMunicipios < 0 ? 0 : abaixoDosMunicipios);
  const estado: Estado = { layer, ultimo: null };
  estados.set(view, estado);
  aoSincronizarTema(() => desenhar(estado));
  return estado;
}

const poligono = (anel: readonly Ponto[]) => ({
  type: "polygon" as const,
  rings: [anel.map(([x, y]) => [x, y])],
  spatialReference: SR,
});

function desenhar(estado: Estado): void {
  const { layer, ultimo } = estado;
  layer.removeAll();
  if (ultimo === null) return;
  const tema = temaEfetivo(store.tema);
  const graficos: Graphic[] = [];
  for (const h of ultimo.hexagonos) {
    const cor = h.n > 0 ? faixaDoValor(h.media, tema).cor : CINZA_ESMAECIDO[tema];
    graficos.push(
      new Graphic({
        geometry: poligono(h.anel),
        symbol: { type: "simple-fill", color: cor, outline: { color: CONTORNO_HEX[tema], width: 0.6 } },
        attributes: { n: h.n, media: h.media },
      }),
    );
  }
  if (ultimo.trechos !== null && ultimo.trechos.paths.length > 0) {
    const geometry = { type: "polyline" as const, paths: ultimo.trechos.paths.map((p) => p.map(([x, y]) => [x, y])), spatialReference: SR };
    graficos.push(
      new Graphic({ geometry, symbol: { type: "simple-line", color: BRANCO, width: 5 } }),
      new Graphic({ geometry, symbol: { type: "simple-line", color: ultimo.trechos.cor, width: 2.5 } }),
    );
  }
  layer.addMany(graficos);
}

/** Redesenha a sobreposição; `null` a esvazia. Sem mapa ainda, não faz nada (o chamador repete quando ele existir). */
export function atualizarOverlayPanorama(view: MapView, dados: DadosPanorama | null): void {
  const estado = estadoDe(view);
  if (estado === undefined) return;
  estado.ultimo = dados;
  desenhar(estado);
}
