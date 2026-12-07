// Sobreposição do painel de Interdição: a via fechada, as propriedades que sofrem com isso e, quando o gestor
// escolhe uma, o caminho dela antes e depois (2026-11-21).
//
// Mesma divisão de `obrasOverlay.ts`: o painel calcula, o mapa desenha o que o painel mandou. É uma camada de
// gráficos que nasce e morre com o painel e não é dado do cenário — por isso `listMode: "hide"`.
//
// CORES E FORMAS, e por quê. A malha embaixo já usa vermelho/laranja/amarelo/verde para prioridade, índigo para
// as propriedades, violeta para as obras e magenta para o escoamento. Por isso:
//   · A VIA FECHADA é PRETA com contorno branco e um "X" no meio — o sinal que qualquer motorista lê como "fechado" —,
//     em vez de mais uma cor na escala de prioridade.
//   · PROPRIEDADE ISOLADA é o limite PREENCHIDO de vermelho; em DESVIO, o limite vazado com contorno âmbar grosso. O
//     preenchimento carrega a diferença junto com a cor (C-9, nunca só cor), e sobrevive a quem não distingue vermelho
//     de âmbar. Propriedade é polígono: nada de centroide.
//   · O resto dos limites e das rotas esmaece (`realcarNaCamada`) enquanto há foco.
//   · O CAMINHO ANTES é cinza tracejado; o DEPOIS, azul cheio e mais grosso: o desvio é o que o olho procura.

import Graphic from "@arcgis/core/Graphic.js";
import GraphicsLayer from "@arcgis/core/layers/GraphicsLayer.js";
import type MapView from "@arcgis/core/views/MapView.js";
import type { Ponto } from "../domain/types";
import { pontoDoRotulo } from "./cadeiasOverlay";
import { realcarNaCamada } from "./estiloDasUpas";

export const ID_CAMADA_INTERDICAO = "interdicao-overlay";
export const TITULO_CAMADA_INTERDICAO = "Interdição de vias";

/** Quantos limites de propriedade por categoria vão ao mapa. Passando disso a camada vira mancha e o desenho não informa. */
export const MAX_POLIGONOS_POR_EFEITO = 400;

type Paths = readonly (readonly Ponto[])[];

export interface DadosInterdicao {
  /** Os traçados dos trechos fechados. */
  interditadas: Paths;
  /** Os limites (anéis do CAR) das propriedades isoladas e das em desvio: as propriedades são polígonos, nunca pontos. */
  isoladas: readonly Paths[];
  desviadas: readonly Paths[];
  /** Ids de todas as propriedades em foco: na camada de limites, as outras esmaecem. */
  propriedades: readonly string[];
  /** Ids dos trechos relacionados: na camada de rotas, as outras esmaecem. */
  rotas: readonly string[];
  /** A propriedade escolhida na lista, com o caminho dela até a sede antes e depois. */
  caminho: { propriedade: Paths | null; antes: Paths; depois: Paths | null } | null;
}

const SR = { wkid: 4326 } as const;
const PRETO = [20, 20, 20, 0.95];
const BRANCO = [255, 255, 255, 0.95];
const VERMELHO = [198, 40, 40, 1];
const AMBAR = [230, 130, 0, 1];
const CINZA = [90, 98, 110, 0.95];
const AZUL = [0, 98, 190, 0.98];
const camadas = new WeakMap<MapView, GraphicsLayer>();

function camadaDe(view: MapView): GraphicsLayer | undefined {
  const existente = camadas.get(view);
  if (existente !== undefined) return existente;
  const mapa = view.map;
  if (mapa === null || mapa === undefined) return undefined;
  const layer = new GraphicsLayer({ id: ID_CAMADA_INTERDICAO, title: TITULO_CAMADA_INTERDICAO, listMode: "hide" });
  mapa.add(layer); // no topo: é o que o gestor pediu para ver agora
  camadas.set(view, layer);
  return layer;
}

const ponto = ([x, y]: Ponto) => ({ type: "point" as const, x, y, spatialReference: SR });
const polilinha = (paths: Paths) => ({
  type: "polyline" as const,
  paths: paths.map((p) => p.map(([x, y]) => [x, y])),
  spatialReference: SR,
});

const poligono = (aneis: Paths) => ({
  type: "polygon" as const,
  rings: aneis.map((a) => a.map(([x, y]) => [x, y])),
  spatialReference: SR,
});

/** Redesenha a sobreposição; `null` a esvazia. Sem mapa ainda, não faz nada (o chamador repete quando ele existir). */
export function atualizarOverlayInterdicao(view: MapView, dados: DadosInterdicao | null): void {
  const layer = camadaDe(view);
  if (layer === undefined) return;
  layer.removeAll();
  // O resto dos limites e das rotas esmaece enquanto há propriedades e vias em foco; sem isso (ou ao sair), volta ao normal.
  void realcarNaCamada(view, "upas", dados !== null && dados.propriedades.length > 0 ? dados.propriedades : null);
  void realcarNaCamada(view, "rotas", dados !== null && dados.rotas.length > 0 ? dados.rotas : null);
  if (dados === null) return;

  const g: Graphic[] = [];
  const linha = (paths: Paths, cor: number[], largura: number, estilo: "solid" | "dash" = "solid") =>
    new Graphic({ geometry: polilinha(paths), symbol: { type: "simple-line", color: cor, width: largura, style: estilo } });

  // Limites primeiro, por baixo das linhas: a via e o desvio são o assunto, as propriedades são o contexto. A forma
  // continua dizendo a diferença sem a cor (C-9): o isolado é preenchido e cheio; o em desvio, vazado e só de contorno.
  for (const a of dados.desviadas.slice(0, MAX_POLIGONOS_POR_EFEITO))
    g.push(new Graphic({ geometry: poligono(a), symbol: { type: "simple-fill", color: [255, 255, 255, 0.12], outline: { color: AMBAR, width: 2.5 } } }));
  for (const a of dados.isoladas.slice(0, MAX_POLIGONOS_POR_EFEITO))
    g.push(new Graphic({ geometry: poligono(a), symbol: { type: "simple-fill", color: [198, 40, 40, 0.65], outline: { color: BRANCO, width: 1.5 } } }));

  if (dados.caminho !== null) {
    const { antes, depois, propriedade } = dados.caminho;
    if (antes.length > 0) g.push(linha(antes, BRANCO, 7), linha(antes, CINZA, 3.5, "dash"));
    if (depois !== null && depois.length > 0) g.push(linha(depois, BRANCO, 9), linha(depois, AZUL, 5));
    if (propriedade !== null)
      g.push(
        new Graphic({ geometry: poligono(propriedade), symbol: { type: "simple-fill", color: [255, 255, 255, 0.35], outline: { color: BRANCO, width: 6 } } }),
        new Graphic({ geometry: poligono(propriedade), symbol: { type: "simple-fill", color: [0, 0, 0, 0], outline: { color: PRETO, width: 3 } } }),
      );
  }

  if (dados.interditadas.length > 0) {
    g.push(linha(dados.interditadas, BRANCO, 11), linha(dados.interditadas, PRETO, 6));
    const meio = pontoDoRotulo(dados.interditadas);
    if (meio !== null)
      g.push(new Graphic({ geometry: ponto(meio), symbol: { type: "simple-marker", style: "x", size: 20, color: VERMELHO, outline: { color: VERMELHO, width: 4 } } }));
  }
  layer.addMany(g);
}
