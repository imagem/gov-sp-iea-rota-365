// Mapa base e enquadramento da regional (FR-001, FR-002, FR-018). Basemap escuro por padrão (src/map/basemap.ts), com recuo público sem chave.

import "../config/arcgis.config";
import Extent from "@arcgis/core/geometry/Extent.js";
import MapView from "@arcgis/core/views/MapView.js";
import Attribution from "@arcgis/core/widgets/Attribution.js";
import { montarMunicipios } from "../data/geo/gerarMalha";
import { BASEMAP_CLARO, basemapDoTema, paraMapa } from "./basemap";
import { montarChrome } from "./chrome";
import { calcularEnvelope } from "./extent";
import { store } from "../state/store";
import { aoSincronizarTema, temaEfetivo } from "../ui/common/Tema";

/** FR-001: 5% de margem em torno do envelope dos 24 municípios. */
export const MARGEM_EXTENT = 0.05;

/**
 * Envelope da MALHA (não das sedes: as sedes ficam ~0,1° para dentro e cortariam os polígonos de borda).
 * Com os limites oficiais do IBGE a malha é dado congelado: o enquadramento deixou de depender da seed.
 */
function extentDaMalha(): Extent {
  const aneis = montarMunicipios().flatMap((m) => m.rings.flat());
  const e = calcularEnvelope(aneis, MARGEM_EXTENT);
  return new Extent({ ...e, spatialReference: { wkid: 4326 } });
}

let extentRegional: Extent | undefined;

/**
 * Enquadramento inicial. Sob demanda (sem efeito colateral de import). É só enquadramento: a malha exibida
 * como estado final vem do artefato (ver `montarCamadas`), e o envelope difere menos de 0,01° entre motores.
 */
export const obterExtentRegional = (): Extent => (extentRegional ??= extentDaMalha());

/**
 * `host` é o host de sobreposição do mapa (`[data-sobreposicao]`, criado pelo shell): zoom, home, escala,
 * coordenadas e, desde a Task 4, também Camadas e Mapa base moram todos ali, juntos, no canto do mapa.
 * Sem host, o mapa sobe sem controles (útil só em teste).
 */
export async function criarMapView(container: HTMLElement, host: HTMLElement | null): Promise<MapView> {
  const temaInicial = temaEfetivo(store.tema);
  const view = new MapView({
    container: container as HTMLDivElement,
    map: { basemap: paraMapa(basemapDoTema(temaInicial)) },
    extent: obterExtentRegional(),
    // Sem snap: o enquadramento dos 24 municípios (FR-001) não pode ser arredondado para um nível de zoom fixo.
    constraints: { rotationEnabled: false, snapToZoom: false },
    // O painel de detalhe é da Task 15+; o popup padrão competiria com a seleção própria.
    popupEnabled: false,
    highlights: [{ name: "default", color: "#00e5ff", haloOpacity: 1, fillOpacity: 0.3 }],
    // Zoom, home, escala e coordenadas são nossos (src/map/chrome.ts); do SDK fica só a atribuição, que é de licença.
    ui: { components: [] },
  });

  // `ui.components` vazio remove a atribuição padrão; o crédito do basemap (Esri) é de licença, então volta aqui.
  // O widget acompanha o texto real do serviço (recuo raster ou vetorial com chave).
  view.ui.add(new Attribution({ view }), "bottom-right");
  if (host !== null) montarChrome(view, host, { extentHome: obterExtentRegional() });

  // Trocar o tema leva o basemap junto: claro → "Mapa claro de ruas"; escuro → cinza escuro, mas só se o mapa
  // estiver no claro (quem escolheu satélite ou terreno e volta ao escuro não perde a escolha).
  aoSincronizarTema((t) => {
    const mapa = view.map;
    if (!mapa) return;
    const atual = mapa.basemap?.id;
    if (t === "claro" && atual !== BASEMAP_CLARO) mapa.basemap = paraMapa(basemapDoTema("claro"));
    else if (t === "escuro" && atual === BASEMAP_CLARO) mapa.basemap = paraMapa(basemapDoTema("escuro"));
  });

  await view.when();

  // REENQUADRA contra o contêiner já dimensionado. A `extent` do construtor é ajustada contra o tamanho que o
  // contêiner tinha no instante em que a view nasceu — que não é o final, porque o shell ainda estava se
  // assentando — e o MapView não reenquadra sozinho depois: a escala do boot fica. Era assim que a regional
  // acabava num quadrado no meio de uma tela vazia, ajustada à tira de mapa que sobrava sob a faixa aberta.
  // É a MESMA extent: reenquadrar corrige a escala, não muda o recorte (FR-001).
  view.extent = obterExtentRegional();

  return view;
}
