// Origem simulada: monta FeatureLayer client-side a partir do cenário sintético.
// Único ponto que conhece a convenção de sentido de anel do Esri JSON (R-ANEL).

import Graphic from "@arcgis/core/Graphic.js";
import FeatureLayer from "@arcgis/core/layers/FeatureLayer.js";
import { aneisDoImovel } from "../data/geo/base";
import { classePorte, contextoPorte, indicePorte } from "../domain/clusters";
import type { CenarioServido, Ponto } from "../domain/types";
import { ESQUEMA_CAMPOS } from "./fieldMap";
import { GEOMETRIA_POR_CAMADA, type LayerKey } from "./types";

const SR = { wkid: 4326 } as const;
const CAMPO_OBJECTID = "OBJECTID";

/** Área com sinal (cadarço) de um anel fechado, em graus²: positiva = anti-horário. */
function areaComSinal(anel: Ponto[]): number {
  let s = 0;
  for (let i = 0; i < anel.length - 1; i++) {
    const [x1, y1] = anel[i]!;
    const [x2, y2] = anel[i + 1]!;
    s += x1 * y2 - x2 * y1;
  }
  return s / 2;
}

/**
 * Esri JSON exige anel externo fechado e horário; anti-horário é lido como buraco (R-ANEL).
 * O gerador emite anéis anti-horários e abertos, então: fecha e, se preciso, inverte. Não muta a entrada.
 */
export function fecharEmSentidoHorario(anel: Ponto[]): Ponto[] {
  const primeiro = anel[0];
  const ultimo = anel[anel.length - 1];
  if (primeiro === undefined || ultimo === undefined) return [];
  const fechado: Ponto[] = primeiro[0] === ultimo[0] && primeiro[1] === ultimo[1] ? [...anel] : [...anel, primeiro];
  return areaComSinal(fechado) > 0 ? fechado.reverse() : fechado;
}

/** `Infinity`/`NaN` não são serializáveis como número de campo: viram nulo. Aplicado a todo atributo numérico. */
const finito = (n: number): number | null => (Number.isFinite(n) ? n : null);

/** Identidade da via física: mesmo par de nós (sem ordem) = mesma estrada, como o agrupamento de `construirGrafo`. */
const viaIdDe = (noA: string, noB: string): string => (noA < noB ? `${noA}|${noB}` : `${noB}|${noA}`);

function poligono(rings: Ponto[][]) {
  return { type: "polygon" as const, rings: rings.map(fecharEmSentidoHorario), spatialReference: SR };
}

const ponto = ([longitude, latitude]: Ponto) => ({ type: "point" as const, longitude, latitude, spatialReference: SR });

function graficos(key: LayerKey, cenario: CenarioServido): Graphic[] {
  switch (key) {
    case "municipios":
      return cenario.municipios.map(
        (m) =>
          new Graphic({
            geometry: poligono(m.rings),
            attributes: { codIbge: m.codIbge, nome: m.nome, areaKm2: finito(m.areaKm2) },
          }),
      );
    case "sedes":
      return cenario.municipios.map(
        (m) => new Graphic({ geometry: ponto(m.sedeCoord), attributes: { codIbge: m.codIbge, nome: m.nome } }),
      );
    case "upas": {
      const contexto = contextoPorte(cenario.upas);
      return cenario.upas.map((u) => {
        const aneis = aneisDoImovel(u.codCar);
        if (aneis === undefined) {
          throw new Error(`Sem geometria para ${u.id} (${u.codCar}): a base de imóveis do CAR não foi carregada ou está dessincronizada do cenário.`);
        }
        return new Graphic({
          geometry: poligono(aneis),
          attributes: {
            id: u.id,
            codCar: u.codCar,
            moduloFiscal: finito(u.moduloFiscal),
            classeFundiaria: u.classeFundiaria,
            classePorte: classePorte(indicePorte(u, contexto)),
            situacaoCar: u.situacaoCar,
            sobreposicaoPct: finito(u.sobreposicaoPct),
            municipio: u.municipio,
            areaTotalHa: finito(u.areaTotalHa),
            areaProducaoHa: finito(u.areaProducaoHa),
            cadeia: u.cadeia,
            producaoTAno: finito(u.producaoTAno),
            valorProducaoRS: finito(u.valorProducaoRS),
            nEquipamentos: finito(u.nEquipamentos),
            altitudeMediaM: finito(u.altitudeMediaM),
            altitudeMinM: finito(u.altitudeMinM),
            altitudeMaxM: finito(u.altitudeMaxM),
            declividadeMediaPct: finito(u.declividadeMediaPct),
            distCursoDaguaM: finito(u.distCursoDaguaM),
            distRotaM: finito(u.distRotaM),
            noAcessoId: u.noAcessoId,
            tempoSedeMin: finito(u.tempoSedeMin),
            vintageProducao: u.vintageProducao,
          },
        });
      });
    }
    case "rotas":
      // Todos os segmentos, sem descarte nem atributo visual próprio: o tratamento de arestas paralelas
      // (mesma via física) é do cálculo de score, não desta camada de origem.
      return cenario.segmentos.map(
        (s) =>
          new Graphic({
            geometry: { type: "polyline", paths: s.paths, spatialReference: SR },
            attributes: {
              id: s.id,
              noA: s.noA,
              noB: s.noB,
              extensaoKm: finito(s.extensaoKm),
              classeSuperficie: s.classeSuperficie,
              declividadeMediaPct: finito(s.declividadeMediaPct),
              municipios: s.municipios.join("; "),
              viaId: viaIdDe(s.noA, s.noB),
              nUpas: finito(s.nUpas),
              producaoValorRS: finito(s.producaoValorRS),
              fracSemAlternativa: finito(s.fracSemAlternativa),
              nUpasServico: finito(s.nUpasServico),
              // Preenchidos por `gravarScores` (map/sincronia): o provedor não conhece os pesos do usuário.
              score: null,
              classe: null,
            },
          }),
      );
    case "lupa":
      return cenario.upas.map(
        (u) =>
          new Graphic({
            geometry: ponto(u.centroide),
            attributes: {
              id: u.id,
              municipio: u.municipio,
              cadeia: u.cadeia,
              areaTotalHa: finito(u.areaTotalHa),
              areaProducaoHa: finito(u.areaProducaoHa),
              producaoTAno: finito(u.producaoTAno),
              valorProducaoRS: finito(u.valorProducaoRS),
              nEquipamentos: finito(u.nEquipamentos),
              vintageProducao: u.vintageProducao,
            },
          }),
      );
  }
}

/** Camada client-side; `fields` vêm do esquema declarado em `fieldMap.ts`. Nenhuma requisição de rede. */
export function criarCamadaSimulada(key: LayerKey, cenario: CenarioServido): FeatureLayer {
  const fontes = graficos(key, cenario);
  fontes.forEach((g, i) => {
    g.attributes[CAMPO_OBJECTID] = i + 1;
  });
  return new FeatureLayer({
    title: key,
    id: key,
    source: fontes,
    objectIdField: CAMPO_OBJECTID,
    geometryType: GEOMETRIA_POR_CAMADA[key],
    spatialReference: SR,
    fields: [
      { name: CAMPO_OBJECTID, alias: CAMPO_OBJECTID, type: "oid" },
      ...ESQUEMA_CAMPOS[key].map((f) => ({ name: f.nome, alias: f.alias, type: f.tipo })),
    ],
  });
}
