import { MUNICIPIOS } from "../../config/municipios";
import { areaHa, centroide, dentroDoPoligono, distanciaM } from "../../domain/geometry";
import type { Municipio, Ponto } from "../../domain/types";
import sedesJson from "./base/sedes.json";
import limitesJson from "./limites-ibge-sjrp.json";

/** Envelope da regional, em graus (EPSG:4326). */
export const ENVELOPE = { lonMin: -50.0, lonMax: -49.0, latMin: -21.4, latMax: -20.2 } as const;

interface FeatureLimite {
  properties: { nome: string; codIbge: string };
  geometry: { type: "Polygon"; coordinates: Ponto[][] };
}

// O JSON congelado veio da API de malhas v3 do IBGE (qualidade intermediária) e já foi normalizado com
// `nome` e `codIbge` nas propriedades — o `codarea` cru do IBGE não sobreviveu ao congelamento. O `as
// unknown as` é inevitável: `resolveJsonModule` infere `number[][][]` para as coordenadas, e `Ponto` é
// uma tupla. A conformidade é garantida pelo pareamento abaixo, que falha alto se o dado divergir.
const COLECAO = limitesJson as unknown as { features: readonly FeatureLimite[] };

/**
 * Sedes urbanas REAIS, extraídas do BC250 2025 do IBGE por `scripts/base/extrairSedes.mjs` e congeladas
 * em `base/sedes.json`. O script é de uso manual e nunca roda no build nem no navegador; aqui só se lê o
 * artefato versionado. Mesmo motivo do `as unknown as` acima: `resolveJsonModule` infere `number[]`, e
 * `Ponto` é tupla.
 */
const SEDES = sedesJson.sedes as unknown as Readonly<Record<string, Ponto>>;

/**
 * Anel do IBGE pronto para o domínio: o GeoJSON repete o primeiro vértice no fim para fechar o anel,
 * e o resto do código (SDK e `areaHa`) trabalha com anéis ABERTOS, fechando implicitamente. Manter a
 * repetição criaria uma aresta de comprimento zero que estraga normais e testes de vizinhança.
 */
function anelAberto(coords: Ponto[]): Ponto[] {
  const primeiro = coords[0];
  const ultimo = coords[coords.length - 1];
  if (coords.length > 1 && primeiro && ultimo && primeiro[0] === ultimo[0] && primeiro[1] === ultimo[1]) {
    return coords.slice(0, -1);
  }
  return [...coords];
}

/**
 * Os 24 municípios da regional com os LIMITES OFICIAIS do IBGE, no lugar da malha Voronoi sintética
 * que vigorou até aqui (ver DECISIONS.md). Não sorteia nada — por isso não recebe `Rng`: o dado é
 * congelado em `limites-ibge-sjrp.json` e a saída é idêntica a cada chamada, independentemente da seed.
 *
 * A ordem é a de `MUNICIPIOS` (alfabética, normativa), e não a do arquivo: o cenário depende da ordem
 * para ser reprodutível, e a lista normativa é a fonte dessa ordem. `sedeCoord` vem das sedes urbanas
 * reais do BC250 (`base/sedes.json`), e não mais da aproximação de `MUNICIPIOS.sede`.
 *
 * Município sem feature correspondente — ou sem sede no BC250 — é defeito de dado, não caso a tolerar:
 * um dos 24 sumiria silenciosamente da análise inteira, ou voltaria a ser analisado a partir de um ponto
 * errado por quilômetros. Por isso lança em vez de recair no valor aproximado.
 */
export function montarMunicipios(): Municipio[] {
  const porCodigo = new Map(COLECAO.features.map((f) => [f.properties.codIbge, f]));
  return MUNICIPIOS.map((m) => {
    const feature = porCodigo.get(m.codIbge);
    if (!feature) {
      throw new Error(
        `Nenhum limite do IBGE para ${m.nome} (${m.codIbge}) em limites-ibge-sjrp.json; a malha congelada está incompleta ou dessincronizada de MUNICIPIOS.`,
      );
    }
    const sede = SEDES[m.codIbge];
    if (!sede) {
      throw new Error(
        `Nenhuma sede do BC250 para ${m.nome} (${m.codIbge}) em base/sedes.json; rode novamente scripts/base/extrairSedes.mjs.`,
      );
    }
    const rings = feature.geometry.coordinates.map(anelAberto);
    return {
      codIbge: m.codIbge,
      nome: m.nome,
      rings,
      sedeCoord: sede,
      // Área só do anel externo: as malhas do IBGE desta regional não têm ilhas nem buracos, mas somar
      // anéis internos como área positiva seria errado se um dia tivessem.
      areaKm2: areaHa(rings[0] ?? []) / 100,
    };
  });
}

/** Centroides memorizados por lista: a recaída do `municipioDe` não deve recalcular 24 shoelaces a cada ponto. */
const CENTROIDES = new WeakMap<readonly Municipio[], Ponto[]>();

function centroidesDe(municipios: readonly Municipio[]): Ponto[] {
  const cache = CENTROIDES.get(municipios);
  if (cache) return cache;
  const calculados = municipios.map((m) => centroide(m.rings[0] ?? []));
  CENTROIDES.set(municipios, calculados);
  return calculados;
}

type Caixa = [lonMin: number, latMin: number, lonMax: number, latMax: number];

/**
 * Caixas envolventes memorizadas, uma por anel. Pré-filtro BARATO do `municipioDe`: a rede viária
 * real tem ~317 mil vértices, e testar cada um contra os 1.467 vértices dos 24 anéis é o laço mais
 * caro da geração do cenário. A caixa não muda resposta nenhuma — um ponto fora dela está fora do
 * polígono —, só evita a varredura do anel.
 */
const CAIXAS = new WeakMap<readonly Municipio[], Caixa[][]>();

function caixasDe(municipios: readonly Municipio[]): Caixa[][] {
  const cache = CAIXAS.get(municipios);
  if (cache) return cache;
  const calculadas = municipios.map((m) =>
    m.rings.map((anel): Caixa => {
      let lonMin = Infinity;
      let latMin = Infinity;
      let lonMax = -Infinity;
      let latMax = -Infinity;
      for (const [lon, lat] of anel) {
        if (lon < lonMin) lonMin = lon;
        if (lon > lonMax) lonMax = lon;
        if (lat < latMin) latMin = lat;
        if (lat > latMax) latMax = lat;
      }
      return [lonMin, latMin, lonMax, latMax];
    }),
  );
  CAIXAS.set(municipios, calculadas);
  return calculadas;
}

/**
 * Município a que o ponto pertence, pelo nome. Com limites reais há lacunas onde o Voronoi não tinha:
 * a regional não é um retângulo, então um ponto do envelope pode cair fora de todos os 24 polígonos
 * (e o arredondamento da malha intermediária abre frestas de poucos metros nas fronteiras). Recair no
 * centroide mais próximo é preferível a lançar: quem chama está atribuindo uma feição a um município,
 * e "o mais próximo" é a resposta certa para um ponto de borda.
 */
export function municipioDe(p: Ponto, municipios: readonly Municipio[]): string {
  const primeiro = municipios[0];
  if (!primeiro) {
    throw new Error("municipioDe foi chamado com a lista de municípios vazia; não há resposta possível.");
  }
  const caixas = caixasDe(municipios);
  for (let i = 0; i < municipios.length; i++) {
    const m = municipios[i]!;
    const caixasDoMunicipio = caixas[i]!;
    for (let k = 0; k < m.rings.length; k++) {
      const c = caixasDoMunicipio[k]!;
      if (p[0] < c[0] || p[0] > c[2] || p[1] < c[1] || p[1] > c[3]) continue;
      if (dentroDoPoligono(p, m.rings[k]!)) return m.nome;
    }
  }
  const centros = centroidesDe(municipios);
  let melhor = primeiro.nome;
  let menor = Number.POSITIVE_INFINITY;
  municipios.forEach((m, i) => {
    const d = distanciaM(p, centros[i] ?? m.sedeCoord);
    if (d < menor) {
      menor = d;
      melhor = m.nome;
    }
  });
  return melhor;
}
