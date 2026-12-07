// Sobreposição da página Relações (D-061): o nó em foco e os vizinhos que têm lugar no mapa (municípios, sedes,
// aglomerados, propriedades) e os trechos dos corredores do desenho. Mesma divisão das outras páginas: o painel decide o
// que mostrar, o mapa desenha. Camada de gráficos que não é dado do cenário: `listMode: "hide"`.
//
// FORMA POR TIPO (C-9): a mesma ideia do grafo — quadrado para município, triângulo para sede, losango para aglomerado.
// O foco é maior e tem contorno escuro. Corredores são linhas laranja largas, a cor do corredor no grafo.
// PROPRIEDADES são polígonos: a camada de limites realça as relacionadas e esmaece o resto (2026-12-04); sem centroides.

import Graphic from "@arcgis/core/Graphic.js";
import GraphicsLayer from "@arcgis/core/layers/GraphicsLayer.js";
import type MapView from "@arcgis/core/views/MapView.js";
import type { TipoNo } from "../domain/grafoRelacoes";
import type { Ponto, SegmentoRota } from "../domain/types";
import { store } from "../state/store";
import { realcarNaCamada } from "./estiloDasUpas";
import type { Cobertura } from "./extent";
import { enquadrarObra } from "./obrasOverlay";

export const ID_CAMADA_RELACOES = "relacoes-overlay";
export const TITULO_CAMADA_RELACOES = "Relações";

export interface DadosDoMapaRelacoes {
  pontos: { id: string; lon: number; lat: number; tipo: TipoNo; foco: boolean }[];
  /** Ids dos trechos dos corredores do desenho. */
  trechos: string[];
  /** Ids das propriedades em foco: na camada de limites elas se realçam e as outras esmaecem. Propriedade é polígono, nunca ponto. */
  propriedades: string[];
}

/** Acima disso a cláusula do realce fica pesada e o recorte já não distingue nada: não se esmaece. */
export const MAX_PROPRIEDADES_NO_REALCE = 5000;

/** Os ids a realçar na camada de limites, ou `null` para devolvê-la ao normal. */
export function propriedadesDoRealce(dados: DadosDoMapaRelacoes | null): readonly string[] | null {
  if (dados === null || dados.propriedades.length === 0 || dados.propriedades.length > MAX_PROPRIEDADES_NO_REALCE) return null;
  return dados.propriedades;
}

type Paths = readonly (readonly (readonly [number, number])[])[];

export interface SimboloNoMapa {
  style: "circle" | "square" | "diamond" | "triangle";
  size: number;
  color: number[];
}

const COR_POR_TIPO: Partial<Record<TipoNo, number[]>> = {
  Municipio: [91, 141, 239, 0.95],
  Sede: [142, 164, 200, 0.95],
  Cluster: [214, 93, 177, 0.95],
  Propriedade: [167, 127, 216, 0.95],
};
const ESTILO_POR_TIPO: Partial<Record<TipoNo, SimboloNoMapa["style"]>> = {
  Municipio: "square",
  Sede: "triangle",
  Cluster: "diamond",
  Propriedade: "circle",
};
const LARANJA = [232, 116, 59, 0.95];
const BRANCO = [255, 255, 255, 0.95];
const ESCURO = [20, 23, 30, 0.95];

export function simboloNoMapa(tipo: TipoNo, foco: boolean): SimboloNoMapa {
  return {
    style: ESTILO_POR_TIPO[tipo] ?? "circle",
    size: foco ? 16 : tipo === "Propriedade" ? 8 : 11,
    color: COR_POR_TIPO[tipo] ?? [200, 200, 200, 0.9],
  };
}

export type GraficoDoDestaque =
  | { tipo: "linha"; paths: Paths }
  | { tipo: "ponto"; x: number; y: number; simbolo: SimboloNoMapa; foco: boolean };

/** O que desenhar, sem o SDK: puro, para teste. Trecho sem traçado conhecido fica de fora. */
export function graficosDoDestaque(dados: DadosDoMapaRelacoes | null, pathsDe: (id: string) => Paths | undefined): GraficoDoDestaque[] {
  if (dados === null) return [];
  const g: GraficoDoDestaque[] = [];
  for (const id of dados.trechos) {
    const p = pathsDe(id);
    if (p !== undefined && p.length > 0) g.push({ tipo: "linha", paths: p });
  }
  // O foco por último: fica por cima. Propriedade não vira ponto: o limite dela já está na camada de limites, realçado.
  const pontos = dados.pontos.filter((p) => p.tipo !== "Propriedade").sort((a, b) => Number(a.foco) - Number(b.foco));
  for (const p of pontos) g.push({ tipo: "ponto", x: p.lon, y: p.lat, simbolo: simboloNoMapa(p.tipo, p.foco), foco: p.foco });
  return g;
}

let indice: { segmentos: readonly SegmentoRota[]; porId: Map<string, Paths> } | null = null;
function pathsDoCenario(id: string): Paths | undefined {
  if (indice === null || indice.segmentos !== store.segmentos) {
    indice = { segmentos: store.segmentos, porId: new Map(store.segmentos.map((s) => [s.id, s.paths as Paths])) };
  }
  return indice.porId.get(id);
}

/** Opacidade das rotas do cenário enquanto há corredores em foco: o destaque laranja ganha o olhar (2026-11-27). */
export const OPACIDADE_ESMAECIDA = 0.25;

/** A opacidade que as rotas devem ter com este destaque, ou `null` para devolvê-las ao que eram. */
export function opacidadeDasRotas(dados: DadosDoMapaRelacoes | null): number | null {
  return dados !== null && dados.trechos.length > 0 ? OPACIDADE_ESMAECIDA : null;
}

// A opacidade que a camada de rotas tinha antes de esmaecer: devolvida ao sair do destaque (ou da página).
const opacidadeOriginal = new WeakMap<MapView, number>();
function esmaecerRotas(view: MapView, dados: DadosDoMapaRelacoes | null): void {
  const rotas = view.map?.findLayerById("rotas");
  if (rotas === undefined || rotas === null) return;
  const alvo = opacidadeDasRotas(dados);
  if (alvo === null) {
    const antes = opacidadeOriginal.get(view);
    if (antes !== undefined) rotas.opacity = antes;
    opacidadeOriginal.delete(view);
    return;
  }
  if (!opacidadeOriginal.has(view)) opacidadeOriginal.set(view, rotas.opacity);
  rotas.opacity = alvo;
}

const camadas = new WeakMap<MapView, GraphicsLayer>();
function camadaDe(view: MapView): GraphicsLayer | undefined {
  const existente = camadas.get(view);
  if (existente !== undefined) return existente;
  const mapa = view.map;
  if (mapa === null || mapa === undefined) return undefined;
  const layer = new GraphicsLayer({ id: ID_CAMADA_RELACOES, title: TITULO_CAMADA_RELACOES, listMode: "hide" });
  mapa.add(layer);
  camadas.set(view, layer);
  return layer;
}

const SR = { wkid: 4326 } as const;

/** Redesenha o destaque; `null` o esvazia. Sem mapa ainda, não faz nada. */
export function atualizarOverlayRelacoes(view: MapView, dados: DadosDoMapaRelacoes | null): void {
  const layer = camadaDe(view);
  if (layer === undefined) return;
  layer.removeAll();
  esmaecerRotas(view, dados);
  void realcarNaCamada(view, "upas", propriedadesDoRealce(dados));
  const graficos = graficosDoDestaque(dados, pathsDoCenario).flatMap((x) => {
    if (x.tipo === "linha") {
      const geometry = { type: "polyline" as const, paths: x.paths.map((p) => p.map(([a, b]) => [a, b])), spatialReference: SR };
      return [
        new Graphic({ geometry, symbol: { type: "simple-line", color: BRANCO, width: 7 } }),
        new Graphic({ geometry, symbol: { type: "simple-line", color: LARANJA, width: 4 } }),
      ];
    }
    return [
      new Graphic({
        geometry: { type: "point", x: x.x, y: x.y, spatialReference: SR },
        symbol: { type: "simple-marker", style: x.simbolo.style, size: x.simbolo.size, color: x.simbolo.color, outline: { color: x.foco ? ESCURO : BRANCO, width: x.foco ? 2.5 : 1 } },
      }),
    ];
  });
  layer.addMany(graficos);
}

/** Enquadra o destaque, reservando o que o painel e as zonas cobrem (a mesma conta das obras). */
export function enquadrarRelacoes(view: MapView, dados: DadosDoMapaRelacoes, cobertura: Cobertura = {}): void {
  const paths: Ponto[][] = [];
  for (const id of dados.trechos) for (const p of pathsDoCenario(id) ?? []) paths.push(p.map(([a, b]) => [a, b] as Ponto));
  for (const p of dados.pontos) paths.push([[p.lon, p.lat]]);
  if (paths.length > 0) enquadrarObra(view, paths, cobertura);
}
