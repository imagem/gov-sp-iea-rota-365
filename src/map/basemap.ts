// Basemaps do mapa: cinco opções, todas com caminho público sem chave (C-11). `basemapDoTema` decide o basemap
// INICIAL e o que acompanha uma troca de tema (ver `aoSincronizarTema` em `criarMapView`): ir ao claro leva ao
// "Mapa claro de ruas"; voltar ao escuro só desfaz isso se o mapa ainda estiver no claro, para não pisar na
// escolha feita no controle de camadas (satélite, terreno, híbrido).

import Basemap, { type BasemapProperties } from "@arcgis/core/Basemap.js";
import TileLayer from "@arcgis/core/layers/TileLayer.js";
import type { TemaEfetivo } from "../ui/common/Tema";

/**
 * Recuo escuro SEM chave (C-11): `World_Dark_Gray_Base` público da Esri. É raster e está em Mature Support (DECISIONS D-021);
 * foi escolhido de propósito para que a demonstração nunca caia num visual claro. Não existe como id de `Basemap.fromId`,
 * por isso a camada é montada pela URL do serviço (anônimo, sem token).
 */
export const BASEMAP_RECUO_ID = "World_Dark_Gray_Base";
const URL_RECUO = `https://services.arcgisonline.com/arcgis/rest/services/Canvas/${BASEMAP_RECUO_ID}/MapServer`;

/** Basemap claro: público, sem chave. */
export const BASEMAP_CLARO = "osm";
export const basemapClaro = (): Basemap => Basemap.fromId(BASEMAP_CLARO) ?? new Basemap({ title: "OpenStreetMap" });

export type OrigemBasemap = "vetorial-com-chave" | "raster-publico";

/** Com `VITE_ARCGIS_API_KEY`, `dark-gray-vector`; sem ela, o raster público. A chave é opcional, nunca obrigatória (C-3, C-11). */
export function basemapEscuro(): { basemap: Basemap; origem: OrigemBasemap } {
  const chave = import.meta.env.VITE_ARCGIS_API_KEY;
  if (chave) {
    const vetorial = Basemap.fromId("dark-gray-vector");
    if (vetorial) return { basemap: vetorial, origem: "vetorial-com-chave" };
  }
  const basemap = new Basemap({
    baseLayers: [new TileLayer({ url: URL_RECUO, title: "Cinza escuro (público)" })],
    title: "Cinza escuro (público)",
    id: BASEMAP_RECUO_ID,
  });
  return { basemap, origem: "raster-publico" };
}

/** Satélite público, sem chave (C-11): `World_Imagery` da Esri, serviço clássico sem pasta na URL REST. */
export const BASEMAP_SATELITE_ID = "World_Imagery";
const URL_SATELITE = `https://services.arcgisonline.com/arcgis/rest/services/${BASEMAP_SATELITE_ID}/MapServer`;
export const basemapSatelite = (): Basemap =>
  new Basemap({
    baseLayers: [new TileLayer({ url: URL_SATELITE, title: "Satélite (público)" })],
    title: "Satélite (público)",
    id: BASEMAP_SATELITE_ID,
  });

/** Terreno público, sem chave (C-11): `World_Terrain_Base` da Esri, mesma convenção de `World_Imagery`. */
export const BASEMAP_TERRENO_ID = "World_Terrain_Base";
const URL_TERRENO = `https://services.arcgisonline.com/arcgis/rest/services/${BASEMAP_TERRENO_ID}/MapServer`;
export const basemapTerreno = (): Basemap =>
  new Basemap({
    baseLayers: [new TileLayer({ url: URL_TERRENO, title: "Terreno (público)" })],
    title: "Terreno (público)",
    id: BASEMAP_TERRENO_ID,
  });

/**
 * Híbrido público, sem chave (C-11): `World_Imagery` como imagem-base e, por cima, `World_Boundaries_and_Places`
 * (pasta `Reference`) como camada de referência — nomes de lugares e limites administrativos. Por isso
 * `baseLayers` tem DUAS entradas, não uma: tirar a segunda devolveria o mesmo visual de `basemapSatelite()`.
 */
export const BASEMAP_HIBRIDO_ID = "World_Imagery_Hibrido";
const URL_HIBRIDO_REFERENCIA = "https://services.arcgisonline.com/arcgis/rest/services/Reference/World_Boundaries_and_Places/MapServer";
export const basemapHibrido = (): Basemap =>
  new Basemap({
    baseLayers: [
      new TileLayer({ url: URL_SATELITE, title: "Satélite (público)" }),
      new TileLayer({ url: URL_HIBRIDO_REFERENCIA, title: "Limites e lugares (público)" }),
    ],
    title: "Híbrido (público)",
    id: BASEMAP_HIBRIDO_ID,
  });

export const basemapDoTema = (t: TemaEfetivo): Basemap => (t === "escuro" ? basemapEscuro().basemap : basemapClaro());

/** Com `exactOptionalPropertyTypes`, o SDK não aceita a própria instância de `Basemap` em `MapProperties`; a instância é válida em runtime. */
export const paraMapa = (b: Basemap): BasemapProperties => b as unknown as BasemapProperties;
