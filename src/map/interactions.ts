// Interação com o mapa: seleção de segmento com halo (FR-046). O controle de camadas com opacidade (FR-012) e a
// legenda dinâmica (FR-013) vivem agora em chrome.ts, dentro do popover de Camadas.

import type Extent from "@arcgis/core/geometry/Extent.js";
import type FeatureLayer from "@arcgis/core/layers/FeatureLayer.js";
import type MapView from "@arcgis/core/views/MapView.js";
import { atualizar } from "../state/store";
import * as reactiveUtils from "@arcgis/core/core/reactiveUtils.js";
import { sessaoDoPortal } from "../auth/portalAuth";
import { configDeRelacoes, relacoesLiberadas } from "../config/relacoes";
import { cenarioAtual } from "../data/repository";
import { ACAO_VER_RELACOES, consultaDaPropriedade, templateDaPropriedade } from "./popupPropriedade";
import { segmentoDaVia } from "./layers/index";
import { comMovimentoProgramatico, janelaDaExtent } from "./sincronia";

/** FR-046: a câmera chega em no máximo 800 ms. */
export const DURACAO_GOTO_MS = 700;

const halos = new WeakMap<MapView, { remove(): void }>();

const camadaDeRotas = (view: MapView): FeatureLayer | undefined => {
  const l = view.map?.findLayerById("rotas");
  return l?.type === "feature" ? (l as FeatureLayer) : undefined;
};

/** O trecho cabe na vista atual? Compara em graus, então serve a qualquer referência espacial. */
function cabeNaVista(view: MapView, extent: Extent): boolean {
  const v = janelaDaExtent(view.extent);
  const t = janelaDaExtent(extent);
  return v !== null && t !== null && t[2] - t[0] <= v[2] - v[0] && t[3] - t[1] <= v[3] - v[1];
}

const aspas = (s: string): string => s.replace(/'/g, "''");

/**
 * Seleciona o segmento (ou a via, se `id` for cópia paralela), acende o halo e move a câmera.
 * `zoom: "enquadrar"` (padrão) ajusta a escala ao trecho; `zoom: "manter"` só centraliza e preserva a escala (a lista
 * do ranking, FR-046), exceto quando o trecho não caberia na vista: aí enquadra, para não centralizar um trecho cortado.
 */
export function selecionarSegmento(view: MapView, id: string, opcoes: { mover?: boolean; zoom?: "enquadrar" | "manter" } = {}): void {
  const camada = camadaDeRotas(view);
  if (camada === undefined) return;
  const alvo = segmentoDaVia(camada, id);
  // A ficha da rota (Task 19) segue a store. Grava o id pedido: se for cópia paralela, a ficha o resolve e avisa.
  atualizar({ selecionado: id });
  void (async () => {
    const r = await camada.queryFeatures({
      where: `id = '${aspas(alvo)}'`,
      outFields: ["OBJECTID", "id"],
      returnGeometry: true,
    });
    const feicao = r.features[0];
    if (feicao === undefined) return;
    const lv = await view.whenLayerView(camada);
    halos.get(view)?.remove();
    limparHaloUpa(view);
    halos.set(view, lv.highlight(feicao));
    const extent = feicao.geometry?.extent;
    if (opcoes.mover !== false && extent) {
      const alvoGoTo = opcoes.zoom === "manter" && cabeNaVista(view, extent) ? extent.center : extent.clone().expand(opcoes.zoom === "manter" ? 1.3 : 4);
      await comMovimentoProgramatico(() => view.goTo(alvoGoTo, { duration: DURACAO_GOTO_MS, easing: "ease-in-out" })).catch((e: unknown) => {
        // Uma seleção posterior interrompe a anterior: não é erro.
        if ((e as { name?: string }).name !== "AbortError") throw e;
      });
    }
  })().catch((e: unknown) => console.warn("[IEA] falha ao selecionar o segmento", e));
}

/** Remove o halo do segmento (seleção limpa). */
const halosUpa = new WeakMap<MapView, { remove(): void }>();

function limparHaloUpa(view: MapView): void {
  halosUpa.get(view)?.remove();
  halosUpa.delete(view);
}

/** Remove os halos (segmento e UPA): a propriedade destacada não fica acesa sobre outra estrada. */
export function limparSelecao(view: MapView): void {
  halos.get(view)?.remove();
  halos.delete(view);
  limparHaloUpa(view);
}

/** Destaca uma UPA da lista da ficha (FR-035) e a enquadra, sem tirar o halo do segmento. */
export function destacarUpa(view: MapView, id: string): void {
  const camada = view.map?.findLayerById("upas");
  if (camada?.type !== "feature") return;
  const fl = camada as FeatureLayer;
  void (async () => {
    const r = await fl.queryFeatures({ where: `id = '${aspas(id)}'`, outFields: ["OBJECTID", "id"], returnGeometry: true });
    const feicao = r.features[0];
    if (feicao === undefined) return;
    const lv = await view.whenLayerView(fl);
    halosUpa.get(view)?.remove();
    halosUpa.set(view, lv.highlight(feicao));
    const extent = feicao.geometry?.extent;
    if (extent) {
      await comMovimentoProgramatico(() => view.goTo(extent.clone().expand(6), { duration: DURACAO_GOTO_MS, easing: "ease-in-out" })).catch((e: unknown) => {
        if ((e as { name?: string }).name !== "AbortError") throw e;
      });
    }
  })().catch((e: unknown) => console.warn("[IEA] falha ao destacar a UPA", e));
}

/**
 * Clique num segmento seleciona (sem mover a câmera: o usuário já está olhando para ele). Clique numa PROPRIEDADE, fora de
 * qualquer rota, abre o pop-up dela com todos os atributos (D-061) — e, com a página Relações liberada, "Ver relações".
 */
export function ativarSelecaoPorClique(view: MapView): { remove(): void } {
  const clique = view.on("click", async (ev) => {
    const camada = camadaDeRotas(view);
    if (camada === undefined) return;
    const hit = await view.hitTest(ev, { include: camada });
    const g = hit.results.find((x) => x.type === "graphic")?.graphic;
    const id = g?.attributes?.id;
    if (typeof id === "string") {
      selecionarSegmento(view, id, { mover: false });
      return;
    }
    const upas = view.map?.findLayerById("upas") as FeatureLayer | undefined;
    if (upas === undefined || !upas.visible) return;
    const hitUpa = await view.hitTest(ev, { include: upas });
    const propriedade = hitUpa.results.find((x) => x.type === "graphic")?.graphic;
    if (propriedade === undefined) return;
    const liberada = relacoesLiberadas(sessaoDoPortal() !== null, configDeRelacoes(import.meta.env, import.meta.env.DEV));
    // Objeto simples: o SDK faz o autocast para PopupTemplate (o tipo do setter não aceita o literal sob exactOptionalPropertyTypes).
    propriedade.popupTemplate = templateDaPropriedade(liberada) as never;
    void view.openPopup({ features: [propriedade], location: ev.mapPoint ?? undefined });
  });
  // A ação "Ver relações" do pop-up: abre a página no caminho Regional › município › propriedade.
  const acao = reactiveUtils.on(
    () => view.popup,
    "trigger-action",
    (ev: { action: { id?: string | null } }) => {
      if (ev.action.id !== ACAO_VER_RELACOES) return;
      const attrs = view.popup?.selectedFeature?.attributes as { id?: unknown; municipio?: unknown } | undefined;
      if (typeof attrs?.id !== "string") return;
      const consulta = consultaDaPropriedade(attrs.id, String(attrs.municipio ?? ""), cenarioAtual().municipios);
      view.closePopup();
      atualizar({ pagina: "relacoes", provenienciaAberta: false, consultaRelacoes: consulta, filtroRelacoes: null });
    },
  );
  return {
    remove: () => {
      clique.remove();
      acao.remove();
    },
  };
}
