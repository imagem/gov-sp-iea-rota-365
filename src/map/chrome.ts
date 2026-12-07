// Controles do mapa (§6.1, §6.4): Camadas, Mapa base e Legenda em popover de vidro, mais zoom, home, escala e
// leitura de coordenadas. A legenda deixou de ser laje permanente E deixou de ser seção de Camadas: tem botão
// próprio, com um popover só dela (redesenho do painel de camadas).
//
// ONDE CADA COISA MORA, depois da migração da Task 4: Camadas e Mapa base deixaram de ser operações da TRILHA e
// voltaram a ser operações do MAPA — vivem no mesmo host de sobreposição (`[data-sobreposicao]`, criado pelo
// shell) que já hospedava zoom, home, escala e coordenadas. Não existem mais dois lugares para a mesma natureza
// de controle: tudo que é "controle do mapa" mora junto, no canto do mapa. A escala `--z-*` de tokens.css é
// consumida pelo CSS; nenhum z-index é inventado aqui. Toda ação tem equivalente por teclado (botões nativos,
// C-9). O popover de Mapa base virou uma grade de miniaturas (uma por basemap: claro, escuro, satélite, terreno,
// híbrido), cada uma com um tile real do próprio serviço REST público usado para montar aquele basemap
// (`map/basemap.ts`). O popover de Camadas virou uma linha compacta por camada — swatch do símbolo, nome, e três
// ícones (enquadrar, ocultar/mostrar, transparência) — em vez do botão de largura cheia com texto "Ligada"/
// "Desligada" de antes; o estado de cada ícone ainda é texto, só que no `aria-label` e na dica, não mais escrito
// na tela (o mesmo padrão que Camadas/Mapa base/Legenda já usavam).

import * as reactiveUtils from "@arcgis/core/core/reactiveUtils.js";
import type Extent from "@arcgis/core/geometry/Extent.js";
import type Layer from "@arcgis/core/layers/Layer.js";
import type MapView from "@arcgis/core/views/MapView.js";
import { DICAS_MAPA, ROTULOS_CONTROLES_MAPA } from "../config/dicas";
import { abrirPopover, popoverAbertoEm } from "../ui/common/Popover";
import { comDica } from "../ui/common/Dica";
import { assinar, atualizar, store, CAMADAS_ALTERNAVEIS, type CamadaAlternavel } from "../state/store";
import {
  BASEMAP_CLARO,
  BASEMAP_HIBRIDO_ID,
  BASEMAP_RECUO_ID,
  BASEMAP_SATELITE_ID,
  BASEMAP_TERRENO_ID,
  basemapClaro,
  basemapEscuro,
  basemapHibrido,
  basemapSatelite,
  basemapTerreno,
  paraMapa,
} from "./basemap";
import { conteudoDoMarcador, ID_ALTIMETRIA, ID_ALTIMETRIA_INDISPONIVEL } from "./layers/altimetriaLayer";
import { AUTH_DISPONIVEL, sessaoDoPortal } from "../auth/portalAuth";
import { configDeRelacoes, estadoDaLinhaDeRelacoes, type EstadoLinhaRelacoes } from "../config/relacoes";
import { criarCadeado } from "../ui/common/Cadeado";

export interface OpcoesChrome {
  /** Enquadramento do botão "Regional inteira". Sem ele, vale a extensão da vista no momento da montagem. */
  extentHome?: Extent;
  /** Monta a legenda dentro do contêiner. Padrão: a `Legend` do SDK. Existe para o teste não depender do SDK. */
  criarLegenda?: (view: MapView, container: HTMLElement) => void | Promise<void>;
}

/**
 * A linha "Grafo de relações" no fim da lista de Camadas (D-061). Não é uma camada do mapa: é a página Relações, que o
 * login libera. Para quem pode entrar e não entrou, ela aparece com cadeado e o texto que o portal usa para camada sem
 * acesso; com sessão, um botão "Abrir"; quando o login não destravaria nada, não aparece (O-002).
 */
export function linhaDeRelacoes(estado: EstadoLinhaRelacoes, aoAbrir: () => void): HTMLLIElement | null {
  if (estado === "oculta") return null;
  const li = document.createElement("li");
  li.className = "iea-camadas__relacoes";
  li.dataset["estado"] = estado;
  if (estado === "indisponivel") {
    const texto = document.createElement("span");
    texto.textContent = "Grafo de relações — indisponível para sua conta";
    li.append(criarCadeado("iea-camadas__cadeado"), texto);
    return li;
  }
  const nome = document.createElement("span");
  nome.className = "iea-camadas__relacoes-nome";
  nome.textContent = "Grafo de relações";
  const abrir = document.createElement("button");
  abrir.type = "button";
  abrir.className = "botao iea-camadas__relacoes-abrir";
  abrir.dataset["acao"] = "abrir-relacoes";
  abrir.textContent = "Abrir";
  abrir.addEventListener("click", aoAbrir);
  li.append(nome, abrir);
  return li;
}

/** Conteúdo de um popover e, se precisar, a limpeza que só ELE faz ao fechar (por qualquer via). */
interface ConteudoDePopover {
  conteudo: HTMLElement;
  aoFechar?: () => void;
}

type ChaveControle = keyof typeof ROTULOS_CONTROLES_MAPA;

const ICONES: Record<string, string> = {
  camadas: '<path d="M12 3 3 8l9 5 9-5-9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 16 9 5 9-5"/>',
  basemap: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Z"/><path d="M9 4v14M15 6v14"/>',
  legenda:
    '<rect x="3" y="4" width="3" height="3" rx="0.5"/><path d="M9 5.5h12"/><rect x="3" y="10.5" width="3" height="3" rx="0.5"/><path d="M9 12h12"/><rect x="3" y="17" width="3" height="3" rx="0.5"/><path d="M9 18.5h12"/>',
  "zoom-mais": '<path d="M12 5v14M5 12h14"/>',
  "zoom-menos": '<path d="M5 12h14"/>',
  home: '<path d="M4 11 12 4l8 7"/><path d="M6 10v10h12V10"/>',
  "zoom-camada": '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  ocultar: '<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7Z"/><circle cx="12" cy="12" r="3"/>',
  mostrar:
    '<path d="M3 3l18 18"/><path d="M9.9 5.1A11 11 0 0 1 12 5c7 0 11 7 11 7a13.6 13.6 0 0 1-3.17 3.88M6.1 6.12A13.6 13.6 0 0 0 1 12s4 7 11 7a10.6 10.6 0 0 0 4.24-.88"/><path d="M10.58 10.58a3 3 0 0 0 4.24 4.24"/>',
  opacidade: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18V3Z" fill="currentColor" stroke="none"/>',
};

function icone(nome: string): SVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "18");
  svg.setAttribute("height", "18");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.innerHTML = ICONES[nome] ?? "";
  return svg;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, classe: string, texto?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
}

/** Botão de ícone com nome acessível textual (aria-label) e, no mesmo nó, a dica de para que serve. */
function botaoDeIcone(
  chave: ChaveControle,
  atributo: "data-acao" | "data-controle",
  descartes: Array<() => void>,
  classe = "botao iea-mapa-botao",
): HTMLButtonElement {
  const b = el("button", classe);
  b.type = "button";
  b.setAttribute(atributo, chave);
  b.setAttribute("aria-label", ROTULOS_CONTROLES_MAPA[chave]);
  b.append(icone(chave));
  descartes.push(comDica(b, DICAS_MAPA[chave]));
  return b;
}

/** Só a faixa de opacidade (FR-012): o painel que o botão de transparência expande/recolhe. O motivo da
 * altimetria indisponível (quando existe) fica FORA deste painel — é explicação, não controle, e por isso
 * continua sempre visível na linha da camada, mesmo com a transparência recolhida. */
function elementoOpacidade(layer: Layer): HTMLElement {
  const rotulo = el("label", "iea-opacidade");
  rotulo.append(el("span", "iea-opacidade__texto", "Opacidade"));
  const campo = el("input", "iea-opacidade__campo");
  campo.type = "range";
  campo.min = "0";
  campo.max = "100";
  campo.value = String(Math.round(layer.opacity * 100));
  campo.setAttribute("aria-label", `Opacidade de ${layer.title ?? "camada"}`);
  campo.addEventListener("input", () => {
    layer.opacity = Number(campo.value) / 100;
  });
  rotulo.append(campo);
  return rotulo;
}

/** Forma do símbolo representativo de uma camada, para o swatch compacto da lista (decorativo: o nome da
 * camada ao lado já identifica a camada em texto — a cor nunca é o único canal, C-9). */
type FormaDeSimbolo = "area" | "linha" | "ponto";

interface SimboloRepresentativo {
  cor: string;
  forma: FormaDeSimbolo;
}

/** Normaliza qualquer representação de cor que o SDK devolve (instância `Color`, string ou array RGBA) para CSS. */
function corCss(cor: unknown): string | null {
  if (cor === null || cor === undefined) return null;
  if (typeof cor === "string") return cor;
  if (typeof (cor as { toCss?: unknown }).toCss === "function") return (cor as { toCss: (a: boolean) => string }).toCss(true);
  if (Array.isArray(cor) && cor.length >= 3) {
    const [r, g, b, a] = cor as number[];
    return `rgba(${r}, ${g}, ${b}, ${a ?? 1})`;
  }
  return null;
}

/** Coleções do SDK (`Collection`) não são arrays nativos; aceita as duas formas que um renderer pode trazer. */
function paraArray<T>(colecao: unknown): T[] {
  if (Array.isArray(colecao)) return colecao as T[];
  if (colecao !== null && typeof colecao === "object" && typeof (colecao as { toArray?: unknown }).toArray === "function") {
    return (colecao as { toArray: () => T[] }).toArray();
  }
  return [];
}

function simboloDeSymbol(symbol: unknown): SimboloRepresentativo | null {
  if (symbol === null || typeof symbol !== "object") return null;
  const s = symbol as { type?: string; color?: unknown };
  const cor = corCss(s.color);
  if (cor === null) return null;
  const forma: FormaDeSimbolo = s.type === "simple-line" ? "linha" : s.type === "simple-marker" ? "ponto" : "area";
  return { cor, forma };
}

/**
 * Um swatch por camada, não um por classe: `rotas` tem quatro cores de prioridade (ClassBreaksRenderer), e a
 * classe mais alta (Crítica) é a representante — é a que mais importa reconhecer de relance na lista compacta.
 * A simbologia completa, com rótulo de cada classe, mora no botão Legenda.
 */
function simboloRepresentativo(renderer: unknown): SimboloRepresentativo | null {
  if (renderer === null || typeof renderer !== "object") return null;
  const r = renderer as { type?: string; symbol?: unknown; classBreakInfos?: unknown; uniqueValueInfos?: unknown };
  if (r.type === "simple") return simboloDeSymbol(r.symbol);
  if (r.type === "class-breaks") {
    const infos = paraArray<{ symbol?: unknown }>(r.classBreakInfos);
    return infos.length === 0 ? null : simboloDeSymbol(infos[infos.length - 1]!.symbol);
  }
  if (r.type === "unique-value") {
    const infos = paraArray<{ symbol?: unknown }>(r.uniqueValueInfos);
    return infos.length === 0 ? null : simboloDeSymbol(infos[0]!.symbol);
  }
  return null;
}

/** Swatch decorativo (`aria-hidden`): o nome da camada ao lado já identifica a camada em texto (C-9). */
function elementoSimbolo(layer: Layer): HTMLElement {
  const renderer = (layer as unknown as { renderer?: unknown }).renderer;
  const simbolo = "renderer" in layer ? simboloRepresentativo(renderer) : null;
  const span = el("span", `iea-camada__simbolo iea-camada__simbolo--${simbolo?.forma ?? "generico"}`);
  span.setAttribute("aria-hidden", "true");
  if (simbolo) span.style.setProperty("--cor-simbolo", simbolo.cor);
  return span;
}

/**
 * A camada alternável que `layer` representa, ou `null` se ela não está no contrato de `store.camadasVisiveis`
 * (sobreposições de análise, relevo público, camadas auxiliares). A altimetria tem DOIS ids possíveis no mapa —
 * o item do Living Atlas e o marcador "indisponível" que liga o relevo público —, e os dois são a mesma chave
 * para o usuário: é o que faz o botão da ficha e a lente falarem da mesma camada.
 */
export function chaveDeCamada(layer: Pick<Layer, "id">): CamadaAlternavel | null {
  const id = layer.id;
  if (id === ID_ALTIMETRIA || id === ID_ALTIMETRIA_INDISPONIVEL) return "altimetria";
  return (CAMADAS_ALTERNAVEIS as readonly string[]).includes(id) ? (id as CamadaAlternavel) : null;
}

/**
 * O MAPA ASSINA A STORE (D-023, fechado na Task 6). `store.camadasVisiveis` é a fonte de verdade da
 * visibilidade; `layer.visible` é consequência. Antes a visibilidade vivia só no SDK, escrita pelo botão de
 * camada, e o campo da store era inerte: uma lente desligava a camada no ESTADO e a tela não mudava.
 *
 * Também reage a `layers.on("change")` porque as camadas do cenário chegam DEPOIS do chrome (`montarCamadas`):
 * sem isso, uma camada montada mais tarde nasceria no padrão do SDK, ignorando o que a store já diz.
 */
export function vincularVisibilidadeDeCamadas(view: MapView): () => void {
  const aplicar = (): void => {
    for (const layer of view.map?.layers.toArray() ?? []) {
      const chave = chaveDeCamada(layer);
      if (chave === null) continue;
      const alvo = store.camadasVisiveis[chave];
      if (layer.visible !== alvo) layer.visible = alvo;
    }
  };
  aplicar();
  const cancelar = assinar(aplicar);
  const mudanca = view.map?.layers.on("change", aplicar);
  return () => {
    cancelar();
    mudanca?.remove();
  };
}

/**
 * Item da lista de Camadas: uma linha compacta (swatch, nome, e três ícones — enquadrar, ocultar/mostrar,
 * transparência) em vez do botão de largura cheia com texto "Ligada"/"Desligada" de antes. A cor nunca é o
 * único canal (C-9): o nome da camada é texto sempre visível, e ocultar/mostrar muda de ÍCONE (olho aberto ou
 * riscado), não só de cor — o estado completo, em texto, continua no `aria-label` e na dica (`comDica`).
 *
 * O clique de ocultar/mostrar ESCREVE NA STORE (`atualizar({ camadasVisiveis })`) e quem move a camada no SDK
 * é o assinante de `vincularVisibilidadeDeCamadas` — a visibilidade não volta a viver em dois lugares. Camada
 * fora do contrato (uma sobreposição de análise) continua alternada direto, porque não existe campo para ela.
 *
 * Escrever por `atualizar` é também o que faz "mexer num controle com a lente ativa a apaga" (§6.2) valer
 * para camada: desligar uma camada à mão com a lente acesa apaga a lente e mantém o que foi mexido.
 */
function itemDeCamada(view: MapView, layer: Layer): { li: HTMLElement; pintar: () => void; descartar: () => void } {
  const descartes: Array<() => void> = [];
  const li = el("li", "iea-camada");
  const nome = layer.title ?? layer.id;
  const chave = chaveDeCamada(layer);

  const linha = el("div", "iea-camada__linha");
  linha.append(elementoSimbolo(layer), el("span", "iea-camada__nome", nome));

  const botaoZoom = el("button", "botao iea-camada__icone");
  botaoZoom.type = "button";
  botaoZoom.dataset["camadaAcao"] = "zoom";
  botaoZoom.append(icone("zoom-camada"));
  const extent = layer.fullExtent;
  if (extent) {
    botaoZoom.setAttribute("aria-label", `Enquadrar ${nome}`);
    botaoZoom.addEventListener("click", () => void view.goTo(extent, { duration: 250 }).catch(() => undefined));
  } else {
    botaoZoom.disabled = true;
    botaoZoom.setAttribute("aria-label", `Enquadrar ${nome} (extensão ainda não disponível)`);
  }
  descartes.push(comDica(botaoZoom, "Aproxima até a extensão desta camada."));

  const botaoOcultar = el("button", "botao iea-camada__icone");
  botaoOcultar.type = "button";
  botaoOcultar.dataset["camadaAcao"] = "ocultar";
  descartes.push(comDica(botaoOcultar, "Liga ou desliga esta camada no mapa."));

  const botaoOpacidade = el("button", "botao iea-camada__icone");
  botaoOpacidade.type = "button";
  botaoOpacidade.dataset["camadaAcao"] = "opacidade";
  botaoOpacidade.append(icone("opacidade"));
  botaoOpacidade.setAttribute("aria-label", `Ajustar transparência de ${nome}`);
  descartes.push(comDica(botaoOpacidade, "Mostra o controle de transparência desta camada."));

  linha.append(botaoZoom, botaoOcultar, botaoOpacidade);

  const painel = el("div", "iea-camada__painel");
  painel.hidden = true;
  painel.append(elementoOpacidade(layer));
  botaoOpacidade.addEventListener("click", () => {
    painel.hidden = !painel.hidden;
    botaoOpacidade.setAttribute("aria-expanded", String(!painel.hidden));
  });

  // Lê o SDK, que é o que a pessoa VÊ; com a camada no contrato, o assinante já o igualou à store.
  const pintar = (): void => {
    botaoOcultar.setAttribute("aria-pressed", String(layer.visible));
    botaoOcultar.setAttribute("aria-label", layer.visible ? `Ocultar ${nome}` : `Mostrar ${nome}`);
    botaoOcultar.replaceChildren(icone(layer.visible ? "ocultar" : "mostrar"));
  };
  pintar();
  botaoOpacidade.setAttribute("aria-expanded", "false");
  botaoOcultar.addEventListener("click", () => {
    if (chave === null) layer.visible = !layer.visible;
    else {
      const ligado = !store.camadasVisiveis[chave];
      // "Propriedades rurais" é UMA linha para DUAS camadas (2026-11-10): a mancha de densidade (`lupa`) e os
      // talhões (`upas`) são a mesma informação em resoluções diferentes, trocadas em 1:100.000 por
      // `ESCALA_DE_TROCA`. Se a linha governasse só `lupa`, desligar as propriedades deixaria os talhões
      // acesos — eles reapareceriam sozinhos ao aproximar, sem nenhum controle na tela que explicasse isso.
      const alvos: CamadaAlternavel[] = chave === "lupa" ? ["lupa", "upas"] : [chave];
      const camadasVisiveis = { ...store.camadasVisiveis };
      for (const a of alvos) camadasVisiveis[a] = ligado;
      atualizar({ camadasVisiveis });
    }
    pintar();
  });

  li.append(linha);
  const motivo = conteudoDoMarcador(layer);
  if (motivo !== null) li.append(motivo);
  li.append(painel);
  return { li, pintar, descartar: () => { for (const d of descartes) d(); } };
}

/** `Legend` por import() dinâmico (C-8): o widget só é carregado na primeira vez que alguém abre Legenda. */
async function legendaPadrao(view: MapView, container: HTMLElement): Promise<void> {
  const { default: Legend } = await import("@arcgis/core/widgets/Legend.js");
  new Legend({ view, container, respectLayerVisibility: true });
}

/** Maior valor 1, 2 ou 5 x 10^k que não passa de `maximo`. */
export function valorRedondo(maximo: number): number {
  if (!(maximo > 0)) return 0;
  const potencia = 10 ** Math.floor(Math.log10(maximo));
  for (const m of [5, 2, 1]) if (m * potencia <= maximo) return m * potencia;
  return potencia;
}

const formatarDistancia = (m: number): string => (m >= 1000 ? `${m / 1000} km` : `${m} m`);
/** Largura máxima da barra de escala, em pixels CSS. */
const BARRA_MAX_PX = 96;
/** Metros de tela por pixel CSS a 96 dpi, a convenção do SDK para `view.scale`. */
const METROS_POR_PIXEL_DE_TELA = 0.0254 / 96;

// Miniaturas do popover de Mapa base: um tile de verdade do próprio serviço REST público usado para montar
// aquele basemap (`map/basemap.ts`), não um ícone genérico. Zoom 3, linha 2, coluna 4 em todos — mesmo recorte
// do globo em todas as cinco, para a diferença entre elas ser só o visual do basemap. Confirmado com `curl`
// (200, corpo de imagem de verdade, não um tile em branco) antes de usar:
//   curl -I https://tile.openstreetmap.org/3/4/2.png                                                    → 200, image/png, 6987 bytes
//   curl -I https://services.arcgisonline.com/arcgis/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/3/2/4            → 200, image/jpeg, 10402 bytes
//   curl -I https://services.arcgisonline.com/arcgis/rest/services/World_Imagery/MapServer/tile/3/2/4                          → 200, image/jpeg, 15791 bytes
//   curl -I https://services.arcgisonline.com/arcgis/rest/services/World_Terrain_Base/MapServer/tile/3/2/4                     → 200, image/jpeg, 10829 bytes
//   curl -I https://services.arcgisonline.com/arcgis/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/3/2/4  → 200, image/png, 26633 bytes
// "Claro" usa `tile.openstreetmap.org` porque `basemapClaro()` é `Basemap.fromId("osm")`, que o SDK monta como
// uma camada OpenStreetMap de verdade (ladrilho `{z}/{x}/{y}.png`) — não um `MapServer` da Esri. Esri numera o
// ladrilho como z/LINHA/COLUNA; OSM numera como z/x/y: linha 2, coluna 4 da Esri é x=4, y=2 na OSM, o MESMO lugar.
const TILE_CLARO = "https://tile.openstreetmap.org/3/4/2.png";
const TILE_ESCURO = "https://services.arcgisonline.com/arcgis/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/3/2/4";
const TILE_SATELITE = "https://services.arcgisonline.com/arcgis/rest/services/World_Imagery/MapServer/tile/3/2/4";
const TILE_TERRENO = "https://services.arcgisonline.com/arcgis/rest/services/World_Terrain_Base/MapServer/tile/3/2/4";
const TILE_HIBRIDO_REFERENCIA = "https://services.arcgisonline.com/arcgis/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/3/2/4";

/** Monta os controles no host e devolve o desmonte (descarta dicas, ouvintes e nós). */
export function montarChrome(view: MapView, host: HTMLElement, opcoes: OpcoesChrome): () => void {
  const descartes: Array<() => void> = [];
  const limpezas: Array<() => void> = [];
  const home = opcoes.extentHome ?? view.extent;

  limpezas.push(vincularVisibilidadeDeCamadas(view));

  // De volta ao canto do mapa (Task 4): Camadas e Mapa base usam o mesmo botão de ícone que zoom/home
  // (`iea-mapa-botao`), não mais o estilo da trilha. Entram no MESMO grupo de navegação, com uma divisória
  // visual (CSS, `.iea-mapa-controles--nav > :nth-child(4)`) separando "mover a vista" de "mudar o que a vista
  // mostra".
  const botaoCamadas = botaoDeIcone("camadas", "data-acao", descartes);
  const botaoBasemap = botaoDeIcone("basemap", "data-acao", descartes);
  // Legenda, terceiro botão da família (Task de redesenho do painel): mesmo botão nativo, mas com um fundo
  // levemente mais escuro (`.iea-mapa-botao--legenda`, CSS) só para não se confundir com Camadas/Mapa base de
  // relance — os três abrem popover, os três são "controles do mapa", nenhum é mais importante que o outro.
  const botaoLegenda = botaoDeIcone("legenda", "data-acao", descartes, "botao iea-mapa-botao iea-mapa-botao--legenda");
  for (const b of [botaoCamadas, botaoBasemap, botaoLegenda]) {
    b.setAttribute("aria-haspopup", "dialog");
    b.setAttribute("aria-expanded", "false");
  }

  // Legenda: vive no próprio popover agora (antes era uma seção dentro de Camadas). A mesma instância do
  // widget é reaproveitada entre aberturas — só o import() é feito uma vez (C-8).
  let legendaMontada = false;
  const legenda = el("div", "iea-legenda");
  legenda.dataset["legenda"] = "";
  let montandoLegenda = false;
  /** Só marca como montada DEPOIS do sucesso: se o import falhar, a próxima abertura tenta de novo, e o usuário vê o aviso. */
  const montarLegenda = async (): Promise<void> => {
    if (legendaMontada || montandoLegenda) return;
    montandoLegenda = true;
    try {
      legenda.replaceChildren();
      await (opcoes.criarLegenda ?? legendaPadrao)(view, legenda);
      legendaMontada = true;
    } catch (e) {
      console.warn("[IEA] falha ao montar a legenda", e);
      legenda.replaceChildren(el("p", "iea-popover-mapa__nota", "Não foi possível carregar a legenda. Feche e abra Legenda para tentar de novo."));
    } finally {
      montandoLegenda = false;
    }
  };
  const conteudoLegenda = (): ConteudoDePopover => {
    const raiz = el("div", "iea-popover-mapa__conteudo");
    raiz.append(el("h3", "titulo-painel", "Legenda"), legenda);
    void montarLegenda();
    return { conteudo: raiz };
  };

  const conteudoCamadas = (): ConteudoDePopover => {
    const raiz = el("div", "iea-popover-mapa__conteudo");
    raiz.append(el("h3", "titulo-painel", "Camadas"));
    const lista = el("ul", "iea-camadas");
    let pinturas: Array<() => void> = [];
    let descartesDosItens: Array<() => void> = [];
    const desenhar = (): void => {
      for (const d of descartesDosItens.splice(0)) d();
      const itens = (view.map?.layers.toArray() ?? []).filter((l) => l.listMode !== "hide").reverse().map((l) => itemDeCamada(view, l));
      pinturas = itens.map((i) => i.pintar);
      descartesDosItens = itens.map((i) => i.descartar);
      lista.replaceChildren(...itens.map((i) => i.li));
      if (itens.length === 0) lista.append(el("li", "iea-camadas__vazio", "Nenhuma camada carregada ainda."));
      // D-061: a página Relações entra no fim da lista, no estado que a sessão de agora permite.
      const relacoes = linhaDeRelacoes(
        estadoDaLinhaDeRelacoes(sessaoDoPortal() !== null, configDeRelacoes(import.meta.env, import.meta.env.DEV), AUTH_DISPONIVEL),
        () => atualizar({ pagina: "relacoes", provenienciaAberta: false }),
      );
      if (relacoes !== null) lista.append(relacoes);
    };
    desenhar();
    // O ouvinte pertence a ESTA instância do popover e é solto pelo `aoFechar` dela, capturado aqui: nada compartilhado
    // com o outro popover, cujo fechamento (ao abrir este por cima dele) não pode levar o ouvinte de uma lista viva.
    const mudanca = view.map?.layers.on("change", desenhar);
    // Com a lista aberta, uma lente (ou o assistente) muda a visibilidade na store: os ícones de ocultar/mostrar
    // acompanham sem refazer a lista, que roubaria o foco de quem estiver percorrendo os botões por teclado.
    const cancelar = assinar(() => {
      for (const pintar of pinturas) pintar();
    });
    raiz.append(lista);
    return {
      conteudo: raiz,
      aoFechar: () => {
        mudanca?.remove();
        cancelar();
        for (const d of descartesDosItens.splice(0)) d();
      },
    };
  };

  const conteudoBasemap = (): ConteudoDePopover => {
    const raiz = el("div", "iea-popover-mapa__conteudo");
    raiz.append(el("h3", "titulo-painel", "Mapa base"));
    const idAtual = view.map?.basemap?.id;
    const escolhas: Array<{ nome: string; chave: string; aplicar: () => void; ativo: boolean; miniatura: string }> = [
      {
        nome: "Mapa claro de ruas",
        chave: "claro",
        aplicar: () => {
          if (view.map) view.map.basemap = paraMapa(basemapClaro());
        },
        ativo: idAtual === BASEMAP_CLARO,
        miniatura: `url(${TILE_CLARO})`,
      },
      {
        nome: "Cinza escuro",
        chave: "escuro",
        aplicar: () => {
          if (view.map) view.map.basemap = paraMapa(basemapEscuro().basemap);
        },
        ativo: idAtual === BASEMAP_RECUO_ID || idAtual === "dark-gray-vector",
        miniatura: `url(${TILE_ESCURO})`,
      },
      {
        nome: "Satélite",
        chave: "satelite",
        aplicar: () => {
          if (view.map) view.map.basemap = paraMapa(basemapSatelite());
        },
        ativo: idAtual === BASEMAP_SATELITE_ID,
        miniatura: `url(${TILE_SATELITE})`,
      },
      {
        nome: "Terreno",
        chave: "terreno",
        aplicar: () => {
          if (view.map) view.map.basemap = paraMapa(basemapTerreno());
        },
        ativo: idAtual === BASEMAP_TERRENO_ID,
        miniatura: `url(${TILE_TERRENO})`,
      },
      {
        nome: "Híbrido",
        chave: "hibrido",
        aplicar: () => {
          if (view.map) view.map.basemap = paraMapa(basemapHibrido());
        },
        ativo: idAtual === BASEMAP_HIBRIDO_ID,
        // Duas camadas de verdade, duas imagens de verdade: a referência (limites e nomes) por cima do satélite,
        // o mesmo empilhamento que `basemapHibrido()` monta no mapa.
        miniatura: `url(${TILE_HIBRIDO_REFERENCIA}), url(${TILE_SATELITE})`,
      },
    ];
    const lista = el("ul", "iea-camadas");
    const botoes: HTMLButtonElement[] = [];
    for (const { nome, chave, aplicar, ativo, miniatura } of escolhas) {
      const li = el("li", "iea-camada");
      const b = el("button", "botao iea-camada__botao");
      b.type = "button";
      b.dataset["basemap"] = chave;
      b.style.backgroundImage = miniatura;
      b.setAttribute("aria-pressed", String(ativo));
      b.append(el("span", "iea-camada__nome", nome), el("span", "iea-camada__estado", ativo ? "Em uso" : ""));
      b.addEventListener("click", () => {
        aplicar();
        for (const outro of botoes) {
          const em = outro === b;
          outro.setAttribute("aria-pressed", String(em));
          const rotuloEstado = outro.querySelector(".iea-camada__estado");
          if (rotuloEstado) rotuloEstado.textContent = em ? "Em uso" : "";
        }
      });
      botoes.push(b);
      li.append(b);
      lista.append(li);
    }
    raiz.append(lista);
    return { conteudo: raiz };
  };

  let fecharAtual: (() => void) | null = null;
  const alternar = (ancora: HTMLElement, montar: () => ConteudoDePopover): void => {
    if (popoverAbertoEm(ancora)) {
      fecharAtual?.();
      return;
    }
    const { conteudo, aoFechar } = montar();
    // Âncora no HOST do mapa, uma coluna fina e alta no canto: o painel abre AO LADO dela e dentro da área do
    // mapa (`host`). Aberto para baixo, a partir de um botão perto do fim da coluna, ele desceria por baixo da
    // faixa inferior — que é outra linha da grade e vence no empilhamento — e ficaria meio escondido.
    fecharAtual = abrirPopover(ancora, conteudo, aoFechar, { colocacao: "ao-lado", limite: () => host.getBoundingClientRect() });
  };
  botaoCamadas.addEventListener("click", () => alternar(botaoCamadas, conteudoCamadas));
  botaoBasemap.addEventListener("click", () => alternar(botaoBasemap, conteudoBasemap));
  botaoLegenda.addEventListener("click", () => alternar(botaoLegenda, conteudoLegenda));

  // Zoom, home, Camadas e Mapa base no MESMO grupo (Task 4): são todos "controles do mapa", e um grupo só no
  // canto, em vez de dois, é o que a migração pedia. Sem `snapToZoom`, dobrar ou metade da escala é o passo.
  const navegacao = el("div", "iea-mapa-controles iea-mapa-controles--nav");
  navegacao.setAttribute("role", "group");
  navegacao.setAttribute("aria-label", "Navegação, camadas e mapa base");
  navegacao.dataset["controle"] = "zoom";
  const mais = botaoDeIcone("zoom-mais", "data-acao", descartes);
  const menos = botaoDeIcone("zoom-menos", "data-acao", descartes);
  const casa = botaoDeIcone("home", "data-controle", descartes);
  const ir = (alvo: Parameters<MapView["goTo"]>[0]): void => {
    void view.goTo(alvo, { duration: 250 }).catch(() => undefined);
  };
  mais.addEventListener("click", () => ir({ scale: view.scale / 2 }));
  menos.addEventListener("click", () => ir({ scale: view.scale * 2 }));
  casa.addEventListener("click", () => ir(home));
  navegacao.append(mais, menos, casa, botaoCamadas, botaoBasemap, botaoLegenda);

  // Base do mapa: escala e coordenadas.
  const base = el("div", "iea-mapa-controles iea-mapa-controles--base");
  const escala = el("div", "iea-escala");
  escala.dataset["controle"] = "escala";
  escala.setAttribute("role", "img"); // aria-label em div sem role não é anunciado de forma confiável
  escala.tabIndex = 0; // focável: sem isto a dica não aparece por teclado (C-9)
  const barra = el("span", "iea-escala__barra");
  const rotuloEscala = el("span", "iea-escala__rotulo");
  escala.append(barra, rotuloEscala);
  descartes.push(comDica(escala, DICAS_MAPA.escala));
  const pintarEscala = (): void => {
    const mpp = (view.scale || 0) * METROS_POR_PIXEL_DE_TELA;
    const metros = valorRedondo(mpp * BARRA_MAX_PX);
    if (!(mpp > 0) || metros === 0) return;
    barra.style.width = `${Math.round(metros / mpp)}px`;
    rotuloEscala.textContent = formatarDistancia(metros);
    escala.setAttribute("aria-label", `Escala do mapa: ${formatarDistancia(metros)}`);
  };
  pintarEscala();
  try {
    const obs = reactiveUtils.watch(() => view.scale, pintarEscala);
    limpezas.push(() => obs.remove());
  } catch {
    /* vista sem reatividade (dublê de teste): a escala fica no valor inicial */
  }

  const coordenadas = el("div", "iea-coordenadas-mapa", "Passe o cursor sobre o mapa");
  coordenadas.dataset["controle"] = "coordenadas";
  coordenadas.tabIndex = 0;
  coordenadas.setAttribute("role", "status");
  coordenadas.setAttribute("aria-live", "off");
  descartes.push(comDica(coordenadas, DICAS_MAPA.coordenadas));
  const aoMover = view.on?.("pointer-move", (ev) => {
    const p = view.toMap({ x: ev.x, y: ev.y });
    if (p?.latitude != null && p.longitude != null) {
      coordenadas.textContent = `Lat ${p.latitude.toFixed(4)}° · Lon ${p.longitude.toFixed(4)}°`;
    }
  });
  if (aoMover) limpezas.push(() => aoMover.remove());
  base.append(escala, coordenadas);

  host.append(navegacao, base);

  return () => {
    fecharAtual?.();
    for (const l of limpezas) l();
    for (const d of descartes) d();
    navegacao.remove();
    base.remove();
  };
}
