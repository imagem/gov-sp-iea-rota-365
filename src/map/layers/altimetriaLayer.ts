// Altimetria (L2): Living Atlas "Terrain: Elevation Tinted Hillshade", carregada pelo ITEM de catálogo (FR-014).
//
// O item carrega a `renderingRule` que produz o tinted hillshade; o serviço de imagem cru devolve elevação
// bruta e a simbologia se perde. Por isso este módulo NUNCA nomeia a URL do serviço: só o `itemId` entra
// (o teste de arquitetura varre `src/` por essa URL).
//
// A camada é conteúdo de assinatura: sem credencial ela normalmente não carrega, então o caminho degradado é o
// caminho comum (FR-015). Nesse caso a aplicação oferece um substituto público e gratuito (FR-016), sob demanda.

import GraphicsLayer from "@arcgis/core/layers/GraphicsLayer.js";
import Layer from "@arcgis/core/layers/Layer.js";
import TileLayer from "@arcgis/core/layers/TileLayer.js";
import PortalItem from "@arcgis/core/portal/PortalItem.js";

export const ID_ALTIMETRIA = "altimetria";
export const ID_ALTIMETRIA_INDISPONIVEL = "altimetria-indisponivel";
export const ID_HILLSHADE_PUBLICO = "altimetria-publica";
export const TITULO_ALTIMETRIA = "Altimetria — relevo sombreado";
export const TITULO_INDISPONIVEL = "Altimetria — indisponível";
export const MOTIVO_NAO_CONFIGURADA =
  "Camada de relevo do Living Atlas não configurada nesta demonstração; relevo público disponível no lugar";
export const MOTIVO_INDISPONIVEL =
  "Camada de relevo do Living Atlas indisponível nesta demonstração; relevo público disponível no lugar";
export const TITULO_SUBSTITUTO = "Altimetria — substituto: relevo público";
export const OPACIDADE_ALTIMETRIA = 0.6;

/**
 * Hillshade público e gratuito da Esri (sem chave). É serviço de tiles de outro tipo, escolhido só como
 * substituto visual de relevo; não é o serviço de elevação da FR-014.
 */
const URL_HILLSHADE_PUBLICO = "https://services.arcgisonline.com/arcgis/rest/services/Elevation/World_Hillshade/MapServer";

const TEMPO_LIMITE_PADRAO_MS = 10000;
const ITEM_ID = /^[0-9a-f]{32}$/i;

export interface ResultadoAltimetria {
  /** `null` quando a altimetria não está disponível; nesse caso `motivo` diz por quê. */
  layer: Layer | null;
  /** Motivo em pt-BR, voltado ao usuário (vai para a tela). */
  motivo?: string;
  /** Detalhe técnico (texto do SDK, valor recusado); vai só para o console. */
  detalhe?: string;
}

export interface DependenciasAltimetria {
  /** Item de catálogo; o padrão lê `VITE_ALTIMETRIA_ITEM_ID`. Injetável para testar sem rede. */
  itemId?: string;
  /** Carregador do item; o padrão usa `Layer.fromPortalItem`. Injetável para testar sem rede. */
  carregar?: (itemId: string) => Promise<Layer>;
  tempoLimiteMs?: number;
  /**
   * Confirma que a vista CRIOU a vista da camada (`view.whenLayerView`); não prova que os tiles foram desenhados.
   * Sem isto, `montarAltimetria` só sabe que o item carregou, e o estado fica `carregada-sem-verificar`, nunca `living-atlas`.
   */
  verificar?: (layer: Layer) => Promise<unknown>;
}

/**
 * Qual relevo está em uso, para a ficha de proveniência (Task 15). `living-atlas` só quando a vista criou a vista da
 * camada (não prova que os tiles desenharam); `carregada-sem-verificar` quando o item carregou mas ninguém confirmou (a proveniência deve dizer isso).
 */
export type FonteRelevo = "living-atlas" | "carregada-sem-verificar" | "hillshade-publico" | "nenhuma";

export interface EstadoAltimetria {
  fonte: FonteRelevo;
  /** Por que o Living Atlas não está em uso, em pt-BR. Presente em `hillshade-publico` e em `nenhuma` depois de `montarAltimetria`; o estado inicial (antes dela) não tem. */
  motivo?: string;
}

/** Item configurado (sem espaços), ou `""` quando a variável está ausente ou vazia. */
export function itemIdConfigurado(itemId?: string): string {
  const bruto = itemId ?? (import.meta.env.VITE_ALTIMETRIA_ITEM_ID as string | undefined);
  return typeof bruto === "string" ? bruto.trim() : "";
}

const mensagem = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const carregarPorItem = (itemId: string): Promise<Layer> =>
  Layer.fromPortalItem({ portalItem: new PortalItem({ id: itemId }) });

/**
 * Carrega a altimetria pelo item de catálogo. Nunca lança e nunca demora além do tempo limite: qualquer
 * problema vira `{ layer: null, motivo }`. Sem item configurado não há requisição alguma.
 */
export async function criarAltimetria(deps: DependenciasAltimetria = {}): Promise<ResultadoAltimetria> {
  const itemId = itemIdConfigurado(deps.itemId);
  if (itemId === "") return { layer: null, motivo: MOTIVO_NAO_CONFIGURADA, detalhe: "VITE_ALTIMETRIA_ITEM_ID vazio" };
  if (!ITEM_ID.test(itemId)) {
    return { layer: null, motivo: MOTIVO_INDISPONIVEL, detalhe: "o item configurado não é um itemId de 32 hexadecimais" };
  }

  const limite = deps.tempoLimiteMs ?? TEMPO_LIMITE_PADRAO_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const carga = (deps.carregar ?? carregarPorItem)(itemId);
    // Se o tempo limite vencer, a carga pendente pode rejeitar depois: sem isto seria rejeição não tratada.
    carga.catch(() => {});
    const expirou = new Promise<never>((_, rejeitar) => {
      timer = setTimeout(() => rejeitar(new Error(`tempo limite de ${limite} ms excedido ao carregar o item`)), limite);
    });
    const layer = await Promise.race([carga, expirou]);
    layer.id = ID_ALTIMETRIA;
    layer.title = TITULO_ALTIMETRIA;
    layer.opacity = OPACIDADE_ALTIMETRIA;
    return { layer };
  } catch (e) {
    return { layer: null, motivo: MOTIVO_INDISPONIVEL, detalhe: mensagem(e) };
  } finally {
    clearTimeout(timer);
  }
}

/** Substituto visual gratuito de relevo (FR-016). Só é criado quando o usuário o liga: construí-lo não faz requisição, adicioná-lo ao mapa faz. */
export function criarHillshadePublico(): TileLayer {
  return new TileLayer({
    id: ID_HILLSHADE_PUBLICO,
    url: URL_HILLSHADE_PUBLICO,
    title: "Relevo público (Esri World Hillshade)",
    opacity: OPACIDADE_ALTIMETRIA,
    // O hillshade é um JPEG cinza opaco: em `normal` a 60% ele desbota o basemap inteiro. Multiplicado, só
    // escurece onde há sombra de relevo e o basemap mantém suas cores (verificado no navegador).
    blendMode: "multiply",
    // Aparece no controle de camadas pelo marcador da altimetria, não em duplicidade; sem símbolos para a legenda.
    listMode: "hide",
    legendEnabled: false,
  });
}

const motivosDoMarcador = new WeakMap<object, string>();

/**
 * Entrada do controle de camadas para a altimetria indisponível: sem dados e sem rede. O título diz
 * "indisponível" em texto (C-9). Ligá-la liga o relevo público (ver `montarAltimetria`).
 */
export function criarMarcadorIndisponivel(motivo: string): GraphicsLayer {
  const marcador = new GraphicsLayer({
    id: ID_ALTIMETRIA_INDISPONIVEL,
    title: TITULO_INDISPONIVEL,
    visible: false,
    opacity: OPACIDADE_ALTIMETRIA,
    // FORA DA LISTA DE CAMADAS (2026-11-10). Sem item do Living Atlas configurado — o caso deste
    // repositório —, esta entrada é uma linha permanentemente apagada, chamada "Altimetria — indisponível",
    // ao lado de quatro camadas que funcionam. Quem lê conclui que a altimetria está quebrada; na verdade
    // ela é conteúdo de assinatura que a demonstração não tem, e há um relevo público gratuito no lugar.
    // O relevo continua ligável, mas de onde ele significa alguma coisa: o botão "Relevo (hillshade) ao
    // fundo", no painel de Aptidão e risco. `conteudoDoMarcador` e o motivo seguem aqui, intactos, para o
    // dia em que houver um lugar que valha a pena mostrá-los.
    listMode: "hide",
  });
  motivosDoMarcador.set(marcador, motivo);
  return marcador;
}

/** Conteúdo do painel do item no controle de camadas: o motivo em texto, com o mesmo texto como tooltip. */
export function conteudoDoMarcador(layer: object): HTMLElement | null {
  const motivo = motivosDoMarcador.get(layer);
  if (motivo === undefined) return null;
  const el = document.createElement("div");
  el.className = "iea-altimetria-motivo";
  el.title = motivo;
  const porque = document.createElement("p");
  porque.textContent = `${motivo}.`;
  const oferta = document.createElement("p");
  oferta.textContent =
    "Ligue esta camada para usar o relevo público gratuito (Esri World Hillshade) no lugar do relevo do Living Atlas.";
  el.append(porque, oferta);
  return el;
}

let estadoAtual: EstadoAltimetria = { fonte: "nenhuma" };
const ouvintes = new Set<(e: EstadoAltimetria) => void>();

export const estadoAltimetria = (): EstadoAltimetria => estadoAtual;

export function definirEstadoAltimetria(e: EstadoAltimetria): void {
  estadoAtual = e;
  for (const fn of [...ouvintes]) fn(e);
}

/** Avisa a cada mudança de relevo em uso (para a proveniência). Devolve a função que cancela. */
export function aoMudarAltimetria(fn: (e: EstadoAltimetria) => void): () => void {
  ouvintes.add(fn);
  return () => {
    ouvintes.delete(fn);
  };
}
