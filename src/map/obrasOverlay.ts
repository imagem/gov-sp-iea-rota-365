// Sobreposição do painel de Obras de perenização: as estradas de cada obra, desenhadas sobre o mapa.
//
// Mesma divisão de `cadeiasOverlay.ts`: o painel calcula, o mapa desenha o que o painel mandou. É uma camada
// de gráficos que nasce e morre com o painel e não é dado do cenário — por isso `listMode: "hide"`.
//
// A COR NÃO PODE SER A DA PRIORIDADE. As rotas do mapa já usam vermelho, laranja, amarelo e verde para
// classe de prioridade, e as obras sobem POR CIMA delas: pintar uma obra de laranja a faria parecer só mais
// uma rota laranja. Violeta está fora da paleta de prioridade, das propriedades (azul-índigo) e dos
// marcadores de escoamento (magenta). Todo traço leva um contorno branco por baixo, porque a malha de
// rotas embaixo é densa e colorida e o violeta sozinho se perderia nela.

import Extent from "@arcgis/core/geometry/Extent.js";
import Graphic from "@arcgis/core/Graphic.js";
import GraphicsLayer from "@arcgis/core/layers/GraphicsLayer.js";
import type MapView from "@arcgis/core/views/MapView.js";
import type { Ponto } from "../domain/types";
import { pontoDoRotulo } from "./cadeiasOverlay";
import { calcularEnvelope, reservarCobertura, type Cobertura } from "./extent";

export const ID_CAMADA_OBRAS = "obras-overlay";
export const TITULO_CAMADA_OBRAS = "Obras de perenização";

/** Quantos números aparecem sobre o mapa. Passando disso a sobreposição vira confete e o número não informa. */
export const MAX_ROTULOS = 40;

export interface ObraNoMapa {
  id: string;
  /** Posição na lista (1 = a primeira). É o número escrito sobre a estrada. */
  ordem: number;
  /** Os traçados de todos os trechos da obra. */
  paths: readonly (readonly Ponto[])[];
}

export interface DadosObras {
  obras: readonly ObraNoMapa[];
  /** A obra clicada na lista, desenhada mais grossa e sempre rotulada. */
  destaque: string | null;
}

const SR = { wkid: 4326 } as const;
const VIOLETA = [106, 27, 154, 0.95];
const CONTORNO = [255, 255, 255, 0.9];
const camadas = new WeakMap<MapView, GraphicsLayer>();

function camadaDe(view: MapView): GraphicsLayer | undefined {
  const existente = camadas.get(view);
  if (existente !== undefined) return existente;
  const mapa = view.map;
  if (mapa === null || mapa === undefined) return undefined;
  const layer = new GraphicsLayer({ id: ID_CAMADA_OBRAS, title: TITULO_CAMADA_OBRAS, listMode: "hide" });
  mapa.add(layer); // no topo: é o que o gestor pediu para ver agora
  camadas.set(view, layer);
  return layer;
}

const ponto = ([x, y]: Ponto) => ({ type: "point" as const, x, y, spatialReference: SR });
const polilinha = (paths: readonly (readonly Ponto[])[]) => ({
  type: "polyline" as const,
  paths: paths.map((p) => p.map(([x, y]) => [x, y])),
  spatialReference: SR,
});

/** Redesenha a sobreposição; `null` a esvazia. Sem mapa ainda, não faz nada (o chamador repete quando ele existir). */
export function atualizarOverlayObras(view: MapView, dados: DadosObras | null): void {
  const layer = camadaDe(view);
  if (layer === undefined) return;
  layer.removeAll();
  if (dados === null) return;

  const graficos: Graphic[] = [];
  // O destacado entra por último, para ficar por cima das vizinhas que o cruzam.
  const ordenadas = [...dados.obras].sort((a, b) => Number(a.id === dados.destaque) - Number(b.id === dados.destaque));
  for (const o of ordenadas) {
    const forte = o.id === dados.destaque;
    graficos.push(
      new Graphic({ geometry: polilinha(o.paths), symbol: { type: "simple-line", color: CONTORNO, width: forte ? 11 : 6 }, attributes: { id: o.id } }),
      new Graphic({ geometry: polilinha(o.paths), symbol: { type: "simple-line", color: VIOLETA, width: forte ? 6 : 3.5 }, attributes: { id: o.id } }),
    );
  }
  for (const o of ordenadas) {
    if (o.ordem > MAX_ROTULOS && o.id !== dados.destaque) continue;
    const p = pontoDoRotulo(o.paths);
    if (p === null) continue;
    graficos.push(
      new Graphic({
        geometry: ponto(p),
        symbol: { type: "simple-marker", style: "circle", size: 22, color: [255, 255, 255, 1], outline: { color: VIOLETA, width: 2 } },
        attributes: { id: o.id, ordem: o.ordem },
      }),
      new Graphic({
        geometry: ponto(p),
        symbol: { type: "text", text: String(o.ordem), color: VIOLETA, font: { size: 10, weight: "bold" }, yoffset: -3.5 },
        attributes: { id: o.id, ordem: o.ordem },
      }),
    );
  }
  layer.addMany(graficos);
}

/** Caixa envolvente dos traçados, em graus, ou `null` se não houver vértice. */
export function caixaDosTracados(paths: readonly (readonly Ponto[])[]): [number, number, number, number] | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const caminho of paths)
    for (const [x, y] of caminho) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  return Number.isFinite(x0) ? [x0, y0, x1, y1] : null;
}

/** Folga, por lado, em fração da própria obra: a estrada não encosta na borda da vista. */
const MARGEM_DA_OBRA = 0.6;

/**
 * Aproxima a vista da obra. `cobertura` é quanto do mapa o painel e as zonas de resultado tapam (`ui/coberturaDoMapa`):
 * sem ela a obra era centrada na vista inteira e ficava com metade atrás do painel em que a pessoa acabou de
 * clicar (visto no navegador, 1440 px, painel de 460 px). Nunca lança.
 */
export function enquadrarObra(view: MapView, paths: readonly (readonly Ponto[])[], cobertura: Cobertura = {}): void {
  const c = caixaDosTracados(paths);
  if (c === null) return;
  const base = calcularEnvelope(
    [
      [c[0], c[1]],
      [c[2], c[3]],
    ],
    MARGEM_DA_OBRA,
  );
  const e = reservarCobertura(base, cobertura);
  const alvo = new Extent({ xmin: e.xmin, ymin: e.ymin, xmax: e.xmax, ymax: e.ymax, spatialReference: SR });
  void view.goTo(alvo, { duration: 350 }).catch(() => undefined);
}
