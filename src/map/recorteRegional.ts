// Recorte da malha viária pela regional (2026-11-10).
//
// O PROBLEMA. A base viária congelada vem de um RECORTE RETANGULAR do OpenStreetMap, não do contorno dos 24
// municípios: ela é cortada por uma caixa que envolve a regional com folga. O resultado na tela é que as
// rotas transbordam a mancha municipal por todos os lados — estrada de município vizinho, desenhada com a
// mesma simbologia de prioridade das que a análise de fato cobre.
//
// POR QUE O ATRIBUTO NÃO RESOLVE. Cada trecho carrega `municipios: string[]`, mas esse campo nunca vem vazio:
// `municipioDe` (src/data/geo/gerarMalha.ts) RECAI no centroide mais próximo quando o ponto não cai dentro de
// polígono nenhum. É a recaída certa para um vértice de borda — e é exatamente o que torna o campo inútil
// como teste de pertencimento, porque um trecho a 40 km da divisa recebe o nome do município mais próximo com
// a mesma convicção de um que está dentro. Filtrar por `municipios` não removeria nada.
//
// O QUE ISTO FAZ, E O QUE NÃO FAZ. Aplica um `FeatureFilter` geométrico na VISTA da camada: só são desenhados
// os trechos que intersectam o contorno da regional. É recorte por FEIÇÃO, não por geometria — um trecho que
// cruza a divisa continua sendo desenhado inteiro, com o rabicho de fora. Aparar o traçado exigiria cortar
// 28.467 polilinhas com `geometryEngine`, trabalho de build sobre a base congelada, e não é o que estava
// incomodando: o que transbordava era estrada inteira fora da regional, e essa sai.
//
// NÃO toca o domínio. O grafo, o score e o ranking seguem calculados sobre os mesmos 28.467 trechos de antes:
// este módulo mexe em `layerView.filter`, que é apresentação. Um trecho de fora continua existindo na análise
// — e é assim que tem de ser, porque ele é caminho possível para quem escoa pela divisa.

import Polygon from "@arcgis/core/geometry/Polygon.js";
import FeatureFilter from "@arcgis/core/layers/support/FeatureFilter.js";
import type FeatureLayer from "@arcgis/core/layers/FeatureLayer.js";
import type FeatureLayerView from "@arcgis/core/views/layers/FeatureLayerView.js";
import type MapView from "@arcgis/core/views/MapView.js";
import type { Municipio } from "../domain/types";

/** WKID dos anéis do cenário: tudo no domínio é `[lon, lat]` em EPSG:4326. */
const WKID_GEOGRAFICO = 4326;

/**
 * Área com sinal do anel (fórmula do laço). Positiva = anti-horário; negativa = horário.
 * Em graus quadrados, que é lixo como medida de área — mas aqui só o SINAL é lido.
 */
function areaComSinal(anel: readonly (readonly [number, number])[]): number {
  let a = 0;
  for (let i = 0; i < anel.length - 1; i++) {
    const p = anel[i]!;
    const q = anel[i + 1]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

/**
 * O contorno da regional como UM polígono multipartes — um anel por município, sem dissolver as divisas.
 *
 * Dissolver (união de verdade, via `geometryEngine.union`) daria um contorno externo mais limpo, mas não muda
 * o resultado de um teste de interseção: um ponto dentro de qualquer anel está dentro da união. O custo da
 * união é real e o ganho, para este uso, é zero.
 *
 * O SENTIDO DOS ANÉIS É O QUE FAZ ISTO FUNCIONAR, e custou uma tela vazia para aparecer. O GeoJSON do IBGE
 * segue a regra da mão direita: anel externo ANTI-HORÁRIO (medido: 24 de 24). O ArcGIS usa a convenção
 * oposta — anel externo horário, anti-horário é BURACO. Passados como vinham, os 24 municípios viraram 24
 * buracos num polígono sem área nenhuma; o filtro não casava com trecho nenhum e a malha viária inteira
 * sumia do mapa, em silêncio (um filtro que não casa não é erro, é zero feição). Por isso cada anel é
 * reorientado para horário antes de entrar.
 */
export function poligonoDaRegional(municipios: readonly Municipio[]): Polygon {
  const rings: number[][][] = [];
  for (const m of municipios) {
    for (const anel of m.rings) {
      const coords = anel.map(([lon, lat]) => [lon, lat]);
      if (areaComSinal(anel) > 0) coords.reverse();
      rings.push(coords);
    }
  }
  return new Polygon({ rings, spatialReference: { wkid: WKID_GEOGRAFICO } });
}

/**
 * O tipo de escrita de `FeatureLayerView.filter` é o `...Properties` do SDK, que sob `exactOptionalPropertyTypes`
 * não aceita a INSTÂNCIA que o próprio SDK aceita em tempo de execução. Mesmo caso — e mesmo remédio — de
 * `definirRenderer` em `map/layers/index.ts`: um único ponto de conversão, declarado, em vez de um `as` solto
 * no meio da função.
 */
const aplicarFiltro = (lv: FeatureLayerView, f: FeatureFilter): void => {
  (lv as unknown as { filter: unknown }).filter = f;
};

/**
 * Esconde, na vista, as feições de `camada` que não tocam a regional. Resolve quando o filtro está aplicado.
 *
 * Nunca lança: numa demonstração, um recorte que falha deve deixar o mapa como estava (com estrada a mais),
 * não derrubar o boot. O erro vai para o console e a vida segue.
 */
export async function recortarPelaRegional(view: MapView, camada: FeatureLayer, municipios: readonly Municipio[]): Promise<void> {
  if (municipios.length === 0) return;
  try {
    const lv = (await view.whenLayerView(camada)) as FeatureLayerView;
    aplicarFiltro(lv, new FeatureFilter({ geometry: poligonoDaRegional(municipios), spatialRelationship: "intersects" }));
  } catch (e: unknown) {
    console.warn("[IEA] falha ao recortar a malha viária pela regional", e);
  }
}
