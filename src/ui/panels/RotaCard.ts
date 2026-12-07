// Ficha da rota e explicabilidade (FR-031 a FR-037, C-4), como cartão de vidro ANCORADO ao lado do trecho, sobre o mapa (§6.5).
//
// O cartão só APRESENTA. Cada número vem pronto de `computeScore` (pontos inteiros que somam exatamente o score)
// e é escrito como está: sem re-arredondar, sem recalcular. As barras de contribuição estão sempre à vista; a tabela
// fator a fator (bruto, normalizado, peso, pontos) está a UM clique (C-4). Quem prova que a soma das células LIDAS DO
// DOM é igual ao score do título é o teste, não este código.
//
// Revestimento (C-13): a classe de superfície do trecho é atributo do OpenStreetMap, mas 22,6% dela é INFERIDA (recaída
// pela classe da via quando falta a tag `surface`). O cartão declara a origem; `Cascalho` é quase todo inferido e, na
// prática, quer dizer "via `unclassified` no OSM", não cascalho medido em campo.
//
// Cópia paralela: a cópia perdedora de uma via com arestas paralelas pontua como a principal, mas seus fatores
// brutos são zero. O cartão SEMPRE apresenta a principal (a mesma estrada física) e avisa que o pedido foi uma cópia.
//
// Só nativos (botões, tabela, lista): teclado e leitor de tela funcionam sem depender do Calcite. Fecha com Escape.

import * as reactiveUtils from "@arcgis/core/core/reactiveUtils.js";
import Point from "@arcgis/core/geometry/Point.js";
import type MapView from "@arcgis/core/views/MapView.js";
import { NOMES_FATORES, reais } from "../../config/fatores";
import { CLASSES_PRIORIDADE } from "../../config/theme";
import { cenarioAtual } from "../../data/repository";
import { fraseSintese } from "../../domain/narrative";
import { ehCopiaParalela } from "../../domain/scoring";
import type { Cadeia, Contribuicao, OrigemSuperficie, SegmentoComScore, Upa } from "../../domain/types";
import { rotuloVintage } from "../../domain/vintage";
import type { IdFator } from "../../domain/weights";
import { posicionarCartao, reservasDoCromo, RESERVA_SELO_PX, MARGEM_CARTAO_PX, type BarraDeCromo, type Reservas, type RetanguloAlvo } from "../../map/ancora";
import { pedirInterdicao } from "../../state/interdicaoPedido";
import { corredorDoTrecho, type FonteDaMalha } from "../../state/malha";
import { sessaoDoPortal } from "../../auth/portalAuth";
import { configDeRelacoes, relacoesLiberadas } from "../../config/relacoes";
import { segmentosPontuados } from "../../state/selectors";
import { assinar, atualizar, store } from "../../state/store";
import { criarBarras } from "../common/BarrasContribuicao";
import { comDica } from "../common/Dica";
import { TEXTO_SELO } from "../common/SeloSimulado";
import { TAG_VINTAGE_CHIP, definirVintageChip } from "../common/VintageChip";

export const TAMANHO_PAGINA_UPAS = 10;
const AUSENTE = "—";
/** Tamanho do cartão quando o layout ainda não mediu (jsdom). */
const LARGURA_PADRAO_PX = 340;
const ALTURA_PADRAO_PX = 280;
/** Piso de altura útil: abaixo disto o cartão não é legível. Cede quando a própria área do mapa é menor. */
const ALTURA_MINIMA_UTIL_PX = 120;

export interface OpcoesRota {
  /** UPAs do cenário; por padrão, as do cenário carregado. */
  upas?: readonly Upa[];
  /** "Ver no mapa": enquadra e destaca a via. Sem isto o botão fica desabilitado. */
  aoVerNoMapa?: (idSegmento: string) => void;
  /** Seleção de uma UPA da lista: destaca a propriedade no mapa. */
  aoDestacarUpa?: (idUpa: string) => void;
  /** A malha (segmentos e nós) em que "Simular interdição" procura o corredor da via; por padrão, a do cenário carregado. */
  malha?: Pick<FonteDaMalha, "segmentos" | "nos">;
  /** A página Relações está liberada? Por padrão, a sessão e a configuração de agora (D-061). Injetável para teste. */
  relacoesLiberadas?: boolean;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string, texto?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (classe !== undefined) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
};

// --- Formatação: todo valor ausente ou não finito vira "—", nunca "undefined"/"NaN" ----------------------

const finito = (n: number | null | undefined): n is number => typeof n === "number" && Number.isFinite(n);
const numero = (n: number | null | undefined, casas = 0): string =>
  finito(n) ? n.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas }) : AUSENTE;
const dinheiro = (n: number | null | undefined): string => (finito(n) ? reais(n) : AUSENTE);
const nomeDoFator = (id: string): string => NOMES_FATORES[id as IdFator] ?? id;

export const NOME_CADEIA: Record<Cadeia, string> = {
  leite: "Leite",
  ovos: "Ovos",
  hortalicas: "Hortaliças",
  cafe: "Café",
  cana: "Cana",
  citros: "Citros",
  graos: "Grãos",
  corte: "Corte",
};

/** Valor bruto de cada fator, na unidade do fator. */
function brutoTexto(c: Contribuicao): string {
  switch (c.id) {
    case "F1":
    case "F5":
      return numero(c.bruto);
    case "F2":
      return dinheiro(c.bruto);
    case "F3":
      return finito(c.bruto) ? `${numero(c.bruto * 100)}%` : AUSENTE;
    case "F4":
      return finito(c.bruto) ? `${numero(c.bruto, 1)}% de declive` : AUSENTE;
    default:
      return numero(c.bruto, 3);
  }
}

// --- Revestimento: registrado no OSM ou inferido (C-13): "registrado" = tag `surface` mapeada por voluntários, não levantamento de campo

// A origem viaja no PRÓPRIO segmento (campo `origemSuperficie`, gravado no artefato). Não se lê a base viária aqui: com a seed
// padrão o cenário vem do artefato e `prepararBase()` nunca roda (R-14); chamar `carregarViaria()` lançaria no primeiro clique.
export function textoRevestimento(seg: SegmentoComScore): { texto: string; origem: OrigemSuperficie | undefined } {
  const origem: OrigemSuperficie | undefined = seg.origemSuperficie;
  const classe = seg.classeSuperficie ?? AUSENTE;
  if (origem === "observada") return { texto: `${classe} · registrado no OpenStreetMap`, origem };
  if (origem === "inferida") {
    const base = `${classe} · inferido pela classe da via no OpenStreetMap, não medido em campo`;
    const extra = seg.classeSuperficie === "Cascalho" ? ' Aqui "Cascalho" quer dizer via "unclassified" no OSM, não cascalho confirmado.' : "";
    return { texto: base + extra, origem };
  }
  return { texto: `${classe} · origem não informada`, origem };
}

// --- Resolução da via ------------------------------------------------------------------------------------

export interface ViaResolvida {
  solicitado: string;
  /** O segmento que representa a via física: o próprio, ou o principal quando o pedido foi uma cópia paralela. */
  principal: SegmentoComScore;
  ehCopia: boolean;
}

export function resolverVia(segId: string): ViaResolvida | null {
  const ctx = store.contexto;
  if (ctx === null) return null;
  const pontuados = segmentosPontuados();
  const pedido = pontuados.find((s) => s.id === segId);
  if (pedido === undefined) return null;
  const ehCopia = ehCopiaParalela(pedido, ctx);
  const alvoId = ehCopia ? (ctx.principalDe.get(segId)?.id ?? segId) : segId;
  const principal = alvoId === segId ? pedido : pontuados.find((s) => s.id === alvoId);
  return principal === undefined ? null : { solicitado: segId, principal, ehCopia };
}

// --- Dados derivados da ficha ------------------------------------------------------------------------------

const upasPorId = new WeakMap<readonly Upa[], Map<string, Upa>>();
function indiceDeUpas(upas: readonly Upa[]): Map<string, Upa> {
  let m = upasPorId.get(upas);
  if (m === undefined) {
    m = new Map(upas.map((u) => [u.id, u]));
    upasPorId.set(upas, m);
  }
  return m;
}

/** UPAs atendidas, das de maior valor para as de menor; empate pelo id (determinístico). */
export function upasAtendidasDe(seg: SegmentoComScore, upas: readonly Upa[]): Upa[] {
  const idx = indiceDeUpas(upas);
  return seg.upasAtendidas
    .map((id) => idx.get(id))
    .filter((u): u is Upa => u !== undefined)
    .sort((a, b) => b.valorProducaoRS - a.valorProducaoRS || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Tempo até a sede do trecho: mediana das UPAs atendidas que chegam à sede. O trecho em si não tem tempo próprio;
 * `Upa.tempoSedeMin` é a medida disponível. Ausente sem UPA atendida; "Inalcançável" se nenhuma chega.
 */
export function tempoAteSedeTexto(atendidas: readonly Upa[]): string {
  if (atendidas.length === 0) return AUSENTE;
  const tempos = atendidas
    .map((u) => u.tempoSedeMin)
    .filter(finito)
    .sort((a, b) => a - b);
  const sem = atendidas.length - tempos.length;
  if (tempos.length === 0) return "Inalcançável";
  const meio = tempos.length >> 1;
  const mediana = tempos.length % 2 === 1 ? tempos[meio]! : (tempos[meio - 1]! + tempos[meio]!) / 2;
  const base = `${numero(mediana)} min (mediana das UPAs atendidas)`;
  return sem === 0 ? base : `${base} · ${numero(sem)} ${sem === 1 ? "inalcançável" : "inalcançáveis"}`;
}

/** Texto do "Copiar resumo": frase, decomposição, território, selo e vintage (o que sai do app leva o aviso junto). */
export function resumoDe(seg: SegmentoComScore, atendidas: readonly Upa[], hoje: Date = new Date()): string {
  const partes = seg.contribuicoes.map((c) => `${nomeDoFator(c.id)} ${c.pontos}`);
  return [
    `Trecho ${seg.id} · score ${seg.score} de 100 · ${seg.classe}`,
    fraseSintese(seg),
    `Decomposição (pontos): ${partes.join(" + ")} = ${seg.contribuicoes.reduce((a, c) => a + c.pontos, 0)}`,
    `${seg.municipios.join(", ") || AUSENTE} · ${numero(seg.extensaoKm, 1)} km · declividade média ${numero(seg.declividadeMediaPct, 1)}%`,
    `Revestimento: ${textoRevestimento(seg).texto}`,
    `Produção escoada: ${dinheiro(seg.producaoValorRS)}/ano · tempo até a sede: ${tempoAteSedeTexto(atendidas)}`,
    `Base de produção: ${rotuloVintage(hoje)}`,
    TEXTO_SELO,
  ].join("\n");
}

// --- Estado de interface que sobrevive a repinturas (pesos mudando não devolve a lista à página 1) -----------

const ui = { via: "", pagina: 0, upa: null as string | null, decomposicao: false, upas: false };

// --- Montagem do conteúdo ----------------------------------------------------------------------------------

function tabelaDecomposicao(seg: SegmentoComScore): HTMLElement {
  const soma = seg.contribuicoes.reduce((a, c) => a + c.pontos, 0);
  const rolagem = el("div", "iea-tabela-rolagem");
  rolagem.tabIndex = 0;
  rolagem.setAttribute("role", "region");
  rolagem.setAttribute("aria-label", "Decomposição do score por fator");
  const t = el("table", "iea-tabela iea-decomposicao");
  t.append(el("caption", undefined, "Decomposição do score, fator a fator"));
  const cab = el("tr");
  for (const c of ["Fator", "Valor bruto", "Normalizado (0 a 1)", "Peso", "Pontos"]) {
    const th = el("th", undefined, c);
    th.scope = "col";
    cab.append(th);
  }
  const thead = el("thead");
  thead.append(cab);
  const corpo = el("tbody");
  for (const c of seg.contribuicoes) {
    const tr = el("tr");
    const th = el("th", undefined, nomeDoFator(c.id));
    th.scope = "row";
    tr.append(th, el("td", undefined, brutoTexto(c)), el("td", undefined, numero(c.norm, 2)), el("td", undefined, numero(c.peso, 1)));
    tr.append(el("td", "iea-num", String(c.pontos)));
    corpo.append(tr);
  }
  const pe = el("tfoot");
  const trPe = el("tr");
  const rotuloPe = el("th", undefined, "Soma dos pontos = score");
  rotuloPe.scope = "row";
  rotuloPe.colSpan = 4;
  trPe.append(rotuloPe, el("td", "iea-num", String(soma)));
  pe.append(trPe);
  t.append(thead, corpo, pe);
  rolagem.append(t);
  return rolagem;
}

function campo(rotulo: string, valor: string, chave: string): [HTMLElement, HTMLElement] {
  const dt = el("dt", undefined, rotulo);
  const dd = el("dd", undefined, valor);
  dd.dataset.campo = chave;
  return [dt, dd];
}

function fichaTerritorial(seg: SegmentoComScore, atendidas: readonly Upa[]): HTMLElement {
  const dl = el("dl", "iea-campos");
  const rev = textoRevestimento(seg);
  const linhas: [string, string, string][] = [
    ["Município(s)", seg.municipios.length > 0 ? seg.municipios.join(", ") : AUSENTE, "municipios"],
    ["Extensão", finito(seg.extensaoKm) ? `${numero(seg.extensaoKm, 1)} km` : AUSENTE, "extensao"],
    ["Revestimento", rev.texto, "superficie"],
    ["Declividade média", finito(seg.declividadeMediaPct) ? `${numero(seg.declividadeMediaPct, 1)}%` : AUSENTE, "declividade"],
    ["Propriedades atendidas", finito(seg.nUpas) ? numero(seg.nUpas) : AUSENTE, "upas"],
    ["Valor da produção escoada", finito(seg.producaoValorRS) ? `${dinheiro(seg.producaoValorRS)}/ano` : AUSENTE, "valor"],
    ["Tempo até a sede", tempoAteSedeTexto(atendidas), "tempo"],
  ];
  for (const [r, v, k] of linhas) {
    const [dt, dd] = campo(r, v, k);
    if (k === "superficie" && rev.origem !== undefined) dd.dataset.origem = rev.origem;
    dl.append(dt, dd);
  }
  return dl;
}

function listaUpas(atendidas: readonly Upa[], opcoes: OpcoesRota, aoMudar: () => void): HTMLElement {
  const sec = el("div", "iea-upas");
  const status = el("p", "iea-upas__status");
  status.setAttribute("aria-live", "polite");
  const ul = el("ul", "iea-upas__lista");
  const anterior = el("button", "iea-botao", "Anterior");
  anterior.type = "button";
  anterior.dataset.pagina = "anterior";
  const proxima = el("button", "iea-botao", "Próxima");
  proxima.type = "button";
  proxima.dataset.pagina = "proxima";
  const pager = el("div", "iea-upas__pager");
  pager.append(anterior, proxima);
  const paginas = Math.max(1, Math.ceil(atendidas.length / TAMANHO_PAGINA_UPAS));
  ui.pagina = Math.min(ui.pagina, paginas - 1);

  const pintar = (): void => {
    const ini = ui.pagina * TAMANHO_PAGINA_UPAS;
    ul.replaceChildren(
      ...atendidas.slice(ini, ini + TAMANHO_PAGINA_UPAS).map((u) => {
        const li = el("li");
        const b = el("button", "iea-upa", `${u.id} · ${u.municipio} · ${NOME_CADEIA[u.cadeia] ?? AUSENTE} · ${dinheiro(u.valorProducaoRS)}/ano`);
        b.type = "button";
        b.dataset.upa = u.id;
        b.setAttribute("aria-pressed", String(ui.upa === u.id));
        b.addEventListener("click", () => {
          ui.upa = u.id;
          for (const outro of ul.querySelectorAll("button[data-upa]")) outro.setAttribute("aria-pressed", String(outro === b));
          opcoes.aoDestacarUpa?.(u.id);
        });
        li.append(b);
        return li;
      }),
    );
    status.textContent =
      atendidas.length === 0
        ? "Nenhuma propriedade atendida por este trecho."
        : `${numero(atendidas.length)} ${atendidas.length === 1 ? "propriedade atendida" : "propriedades atendidas"} · Página ${ui.pagina + 1} de ${paginas}`;
    anterior.disabled = ui.pagina === 0;
    proxima.disabled = ui.pagina >= paginas - 1;
    pager.hidden = paginas === 1;
    aoMudar();
  };
  anterior.addEventListener("click", () => {
    ui.pagina = Math.max(0, ui.pagina - 1);
    pintar();
  });
  proxima.addEventListener("click", () => {
    ui.pagina = Math.min(paginas - 1, ui.pagina + 1);
    pintar();
  });
  pintar();
  sec.append(status, ul, pager);
  return sec;
}

/** Plano B da área de transferência (contexto sem `navigator.clipboard`, ou documento sem foco): seleção + `execCommand`. */
function copiarPorSelecao(texto: string): boolean {
  const area = el("textarea");
  area.value = texto;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.append(area);
  area.select();
  try {
    return typeof document.execCommand === "function" && document.execCommand("copy");
  } catch {
    return false;
  } finally {
    area.remove();
  }
}

function botaoAcao(acao: string, texto: string): HTMLButtonElement {
  const b = el("button", "iea-botao", texto);
  b.type = "button";
  b.dataset.acao = acao;
  b.dataset.foco = acao;
  return b;
}

/** Seção recolhível: botão com `aria-expanded` ligado ao conteúdo. O estado aberto sobrevive às repinturas. */
function recolhivel(chave: "decomposicao" | "upas", rotulo: string, conteudo: HTMLElement, aoMudar: () => void): HTMLElement {
  const bloco = el("div", "iea-recolhivel");
  const botao = el("button", "iea-botao iea-recolhivel__botao");
  botao.type = "button";
  botao.dataset.alternar = chave;
  botao.dataset.foco = `alternar-${chave}`;
  const painel = el("div", "iea-recolhivel__painel");
  painel.id = `iea-rota-${chave}`;
  botao.setAttribute("aria-controls", painel.id);
  const pintar = (): void => {
    const aberto = ui[chave];
    botao.setAttribute("aria-expanded", String(aberto));
    botao.textContent = `${aberto ? "Ocultar" : "Mostrar"} ${rotulo}`;
    painel.hidden = !aberto;
  };
  botao.addEventListener("click", () => {
    ui[chave] = !ui[chave];
    pintar();
    aoMudar();
  });
  pintar();
  painel.append(conteudo);
  bloco.append(botao, painel);
  return bloco;
}

// --- O cartão ----------------------------------------------------------------------------------------------

export interface CartaoRota {
  /** Mostra o cartão do trecho. `solicitado` é o id clicado, quando difere do apresentado (cópia paralela). */
  mostrar(s: SegmentoComScore, solicitado?: string): void;
  esconder(): void;
}

/** Retângulo do trecho na viewport: caixa das quatro pontas do envelope geográfico projetadas pela vista. */
function retanguloDoTrecho(view: MapView, seg: SegmentoComScore): RetanguloAlvo | null {
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const caminho of seg.paths) {
    for (const [lon, lat] of caminho) {
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
  }
  if (!Number.isFinite(minLon) || !Number.isFinite(minLat)) return null;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const [longitude, latitude] of [
    [minLon, minLat],
    [minLon, maxLat],
    [maxLon, minLat],
    [maxLon, maxLat],
  ] as const) {
    const p = view.toScreen(new Point({ longitude, latitude }));
    if (p === null || p === undefined || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
    left = Math.min(left, p.x);
    right = Math.max(right, p.x);
    top = Math.min(top, p.y);
    bottom = Math.max(bottom, p.y);
  }
  return { left, top, right, bottom };
}

/**
 * O cromo da tela que pode invadir a área do cartão, com o lado que cada peça ocupa. O lado é DECLARADO aqui porque a
 * geometria sozinha não o diz: o painel de detalhe flutua com 12 px de folga em três bordas e empataria entre três lados.
 *
 * A trilha e a faixa estão nesta lista mesmo sendo, hoje, COLUNA e LINHA da grade (D-024), fora da célula do mapa: a
 * conta dá zero para elas, e é esse zero que esta task queria — um número MEDIDO no arranjo de agora, no lugar do
 * `.iea-lateral--esq` que o cartão procurava desde antes da Task 4 e que não existe mais (recebia zero por engano,
 * que é o mesmo valor pelo motivo errado). Se a faixa voltar a flutuar, ou a trilha a cobrir o mapa, a reserva nasce.
 */
const CROMO_DA_TELA: readonly { seletor: string; lado: BarraDeCromo["lado"] }[] = [
  { seletor: ".iea-topo", lado: "cima" },
  { seletor: ".iea-trilha", lado: "esq" },
  { seletor: ".iea-faixa", lado: "baixo" },
  // As zonas do layout em três partes: a tabela embaixo come a base; os resultados, a direita.
  { seletor: ".iea-zona--baixo", lado: "baixo" },
  // A faixa de controles da base (escala, coordenadas): com a tabela aberta, a ficha ancora logo acima dela.
  { seletor: ".iea-mapa-controles--base", lado: "baixo" },
  { seletor: ".iea-lateral--dir", lado: "dir" },
];

/**
 * Reservas da área do cartão, em pixels, contra o cromo que está na tela AGORA. Sem layout medido (jsdom) sobra a
 * reserva mínima `RESERVA_SELO_PX`, historicamente dimensionada para o selo de dado simulado que ficava sobre o
 * mapa (hoje ele mora na barra superior, 2026-11-23) — mantida como piso conservador na base. É piso, nunca teto: a
 * faixa pode exigir mais.
 */
function reservasDoHost(host: HTMLElement): Reservas {
  const area = host.getBoundingClientRect();
  if (area.width === 0 || area.height === 0) return { baixo: RESERVA_SELO_PX };
  const barras: BarraDeCromo[] = [];
  for (const { seletor, lado } of CROMO_DA_TELA) {
    for (const peca of document.querySelectorAll<HTMLElement>(seletor)) {
      if (peca.hidden || peca.contains(host)) continue;
      const r = peca.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      barras.push({ lado, rect: r });
    }
  }
  const reservas = reservasDoCromo(area, barras);
  return { ...reservas, baixo: Math.max(reservas.baixo, RESERVA_SELO_PX) };
}

export function montarRotaCard(view: MapView, host: HTMLElement, opcoes: OpcoesRota = {}): CartaoRota {
  definirVintageChip();
  const cartao = el("section", "iea-rota-cartao vidro-forte");
  cartao.hidden = true;
  cartao.tabIndex = -1;
  cartao.setAttribute("role", "dialog");
  cartao.setAttribute("aria-modal", "false");
  cartao.setAttribute("aria-labelledby", "iea-rota-titulo");
  host.append(cartao);

  let atual: SegmentoComScore | null = null;
  let anteriorFoco: HTMLElement | null = null;
  let observador: { remove(): void } | undefined;
  let observadorArea: ResizeObserver | undefined;
  let descartes: (() => void)[] = [];

  /*
   * DOCA FIXA À DIREITA (2026-11-10), no lugar da âncora ao trecho.
   *
   * O cartão perseguia o trecho clicado: media o retângulo do traçado na tela e se punha ao lado dele, no lado
   * de menor sobreposição. Para um trecho curto no meio do mapa a conta é boa; para um trecho longo, ou perto
   * da borda, a regra (1) de `ancora.ts` — "o cartão não sai da viewport" — vence a regra (2) — "o cartão não
   * cobre o trecho" — e a ficha abre EM CIMA do que a pessoa acabou de clicar. É a queixa relatada. Pior que
   * isso: a posição mudava a cada clique, então a ficha nunca estava onde o olho já a procurava.
   *
   * Posição fixa resolve as duas coisas de uma vez. A doca fica à DIREITA porque a esquerda já é dos controles
   * do mapa e do painel de análise. O trecho continua localizável sem o cartão apontar para ele: quem o mostra
   * é o realce da seleção no mapa (`selecionarSegmento`), que não mudou.
   *
   * `ancora.ts` NÃO foi apagado. `posicionarCartao` e `reservasDoCromo` seguem puros, exportados e cobertos por
   * `tests/map/ancora.test.ts`. Aqui ficou a única conta que a doca ainda precisa: a altura disponível, para o
   * cartão rolar por dentro em vez de passar do rodapé do mapa.
   */
  const reposicionar = (): void => {
    if (atual === null || cartao.hidden) return;
    const vp = { w: host.clientWidth || view.width || 0, h: host.clientHeight || view.height || 0 };
    const reservas: Reservas = reservasDoHost(host);
    const livre = vp.h - (reservas.baixo ?? 0) - (reservas.cima ?? 0) - 2 * MARGEM_CARTAO_PX;
    const utilH = Math.max(Math.min(ALTURA_MINIMA_UTIL_PX, vp.h - 2 * MARGEM_CARTAO_PX), livre);
    cartao.style.maxHeight = `${utilH}px`;
  };

  const limparDicas = (): void => {
    for (const d of descartes) d();
    descartes = [];
  };

  const esconder = (): void => {
    cartao.hidden = true;
    atual = null;
    observador?.remove();
    observador = undefined;
    observadorArea?.disconnect();
    observadorArea = undefined;
    limparDicas();
  };

  const fechar = (): void => {
    const volta = anteriorFoco;
    anteriorFoco = null;
    atualizar({ selecionado: null });
    esconder();
    if (volta !== null && volta.isConnected) volta.focus();
  };

  cartao.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    fechar();
  });

  const renderizar = (seg: SegmentoComScore, solicitado: string): void => {
    limparDicas();
    const upas = opcoes.upas ?? cenarioAtual().upas;
    const atendidas = upasAtendidasDe(seg, upas);
    const cor = CLASSES_PRIORIDADE.find((c) => c.nome === seg.classe)?.cor ?? "currentColor";
    const raiz = el("div", "iea-rota");

    const cab = el("header", "iea-rota__cab");
    const h = el("h2", undefined, `Trecho ${seg.id}`);
    h.id = "iea-rota-titulo";
    h.tabIndex = -1;
    h.dataset.idVia = seg.id;
    const fecharBtn = el("button", "iea-botao iea-rota__fechar", "×");
    fecharBtn.type = "button";
    fecharBtn.dataset.acao = "fechar";
    fecharBtn.dataset.foco = "fechar";
    fecharBtn.setAttribute("aria-label", "Fechar ficha da rota");
    fecharBtn.addEventListener("click", fechar);
    descartes.push(comDica(fecharBtn, "Fechar (Esc)"));
    const topo = el("div", "iea-rota__topo");
    topo.append(h, fecharBtn);
    const nota = el("p", "iea-rota__nota");
    const placar = el("span", "iea-rota__score", String(seg.score));
    placar.dataset.score = "";
    const classe = el("strong", "iea-rota__classe");
    const marca = el("span", "iea-rota__marca");
    marca.style.background = cor;
    marca.setAttribute("aria-hidden", "true");
    classe.append(marca, document.createTextNode(`Prioridade ${seg.classe}`));
    nota.append(placar, document.createTextNode(" de 100 · "), classe);
    // `topo` sai do corpo e vira a BARRA DE TÍTULO do cartão (ver `.iea-rota__topo` em app.css): faixa própria,
    // fixa, com o título e o ×. O que sobra no cabeçalho é a nota do score, que é conteúdo e rola com o resto.
    cab.append(nota);
    raiz.append(cab);

    if (solicitado !== seg.id) {
      raiz.append(
        el(
          "p",
          "iea-copia-aviso",
          `O trecho ${solicitado} é uma cópia paralela da via ${seg.id} (mesma estrada, mesmo par de nós). Esta ficha mostra a via principal, ${seg.id}, com os números dela.`,
        ),
      );
    }
    raiz.append(document.createElement(TAG_VINTAGE_CHIP));
    raiz.append(el("p", "iea-sintese", fraseSintese(seg)));

    raiz.append(
      el("h3", undefined, "Como o score foi formado"),
      criarBarras(seg.contribuicoes, NOMES_FATORES),
      recolhivel("decomposicao", "tabela fator a fator", tabelaDecomposicao(seg), reposicionar),
      el("h3", undefined, "Ficha territorial"),
      fichaTerritorial(seg, atendidas),
      recolhivel("upas", `propriedades atendidas (${numero(atendidas.length)})`, listaUpas(atendidas, opcoes, reposicionar), reposicionar),
    );

    // Ações.
    const acoes = el("div", "iea-rota__acoes");
    const mapa = botaoAcao("mapa", "Ver no mapa");
    if (opcoes.aoVerNoMapa === undefined) {
      mapa.disabled = true;
      mapa.title = "O mapa ainda não está pronto.";
    } else {
      const aoVer = opcoes.aoVerNoMapa;
      mapa.addEventListener("click", () => aoVer(seg.id));
    }
    const estado = el("p", "iea-rota__estado");
    estado.setAttribute("role", "status");
    const copiar = botaoAcao("copiar", "Copiar resumo");
    copiar.addEventListener("click", () => {
      const falha = "Não foi possível copiar o resumo neste navegador.";
      const ok = "Resumo copiado para a área de transferência.";
      const texto = resumoDe(seg, atendidas);
      const clip = typeof navigator === "undefined" ? undefined : navigator.clipboard;
      const alternativa = (): void => {
        estado.textContent = copiarPorSelecao(texto) ? ok : falha;
      };
      if (clip === undefined) alternativa();
      else clip.writeText(texto).then(() => (estado.textContent = ok), alternativa);
    });
    const plano = botaoAcao("plano", "Adicionar ao plano");
    const pintarPlano = (): void => {
      const dentro = store.plano.includes(seg.id);
      plano.disabled = dentro;
      plano.textContent = dentro ? "No plano" : "Adicionar ao plano";
      plano.title = dentro ? "Este trecho já está no plano de perenização." : "";
    };
    pintarPlano();
    plano.addEventListener("click", () => {
      if (!store.plano.includes(seg.id)) atualizar({ plano: [...store.plano, seg.id] });
      pintarPlano();
      estado.textContent = `Trecho ${seg.id} adicionado ao plano.`;
    });
    // "E se esta via fechar?": fecha o CORREDOR do trecho (a estrada que o gestor aponta), não o pedaço de 270 m.
    const interdicao = botaoAcao("interdicao", "Simular interdição");
    interdicao.title = "Fecha esta via e mostra quais propriedades perdem o acesso à sede e quanto o desvio custa.";
    interdicao.addEventListener("click", () => {
      const corredor = corredorDoTrecho(opcoes.malha ?? cenarioAtual(), seg.id);
      const rotulo = corredor === undefined ? `Trecho ${seg.id}` : `${corredor.municipios[0] ?? "—"} · ${numero(corredor.extensaoKm, 1)} km`;
      pedirInterdicao({ rotulo, segIds: corredor === undefined ? [seg.id] : corredor.segIds });
    });
    acoes.append(mapa, copiar, plano, interdicao);
    // "Ver relações" (D-061): só com a página liberada. Abre o grafo no corredor da via, o mesmo que a Interdição fecha.
    const liberadas = opcoes.relacoesLiberadas ?? relacoesLiberadas(sessaoDoPortal() !== null, configDeRelacoes(import.meta.env, import.meta.env.DEV));
    if (liberadas) {
      const relacoes = botaoAcao("relacoes", "Ver relações");
      relacoes.title = "Abre a página Relações neste corredor: quem ele atende, quem ele isola e as cadeias que escoam por ele.";
      relacoes.addEventListener("click", () => {
        const corredor = corredorDoTrecho(opcoes.malha ?? cenarioAtual(), seg.id);
        atualizar({ pagina: "relacoes", provenienciaAberta: false, consultaRelacoes: corredor === undefined ? ["REG"] : ["REG", corredor.id], filtroRelacoes: null });
      });
      acoes.append(relacoes);
    }
    raiz.append(acoes, estado);
    // Barra de título parada, corpo rolante: é o `overflow` que mudou de dono. Antes o cartão inteiro rolava e
    // o título sumia junto; agora quem rola é só `.iea-rota-corpo`.
    const corpo = el("div", "iea-rota-corpo");
    corpo.append(raiz);
    cartao.replaceChildren(topo, corpo);
  };

  return {
    mostrar(seg, solicitado = seg.id) {
      const nova = atual?.id !== seg.id;
      if (nova) {
        ui.via = seg.id;
        ui.pagina = 0;
        ui.upa = null;
        ui.decomposicao = false;
        ui.upas = false;
      }
      // Repintar com o foco dentro do cartão não pode derrubá-lo: lembra o controle e o devolve ao novo nó.
      const emFoco = document.activeElement instanceof HTMLElement && cartao.contains(document.activeElement) ? document.activeElement.dataset.foco : undefined;
      if (nova && !(document.activeElement instanceof HTMLElement && cartao.contains(document.activeElement))) {
        anteriorFoco = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      }
      atual = seg;
      renderizar(seg, solicitado);
      cartao.hidden = false;
      observador ??= reactiveUtils.watch(() => view.extent, reposicionar);
      /*
       * A ÁREA ÚTIL MUDA SEM O MAPA SE MEXER. Recolher, expandir ou ARRASTAR a faixa muda a altura da célula do
       * mapa na grade (D-024), e o host do cartão é essa célula. Até aqui a única reação vinha do `watch` acima,
       * de carona: o SDK redimensiona a vista, a extensão muda e o cartão se recoloca — canal INDIRETO, na cadência
       * do SDK, e que some se a vista não estiver pronta ou não mudar de extensão. Medido no arrasto da alça, o
       * canal de carona ACOMPANHA, mas atrasa nos quadros de transição (sobra de 76 px em todos os passos com este
       * observador; 57, 43 e 34 px em três deles sem). Observar o host é o canal direto — e o único testável, já
       * que a vista falsa dos testes nunca muda de extensão. Sem `ResizeObserver` (jsdom) resta o `watch`.
       */
      if (observadorArea === undefined && typeof ResizeObserver !== "undefined") {
        observadorArea = new ResizeObserver(() => reposicionar());
        observadorArea.observe(host);
      }
      reposicionar();
      if (emFoco !== undefined) cartao.querySelector<HTMLElement>(`[data-foco="${emFoco}"]`)?.focus();
      // Só uma seleção NOVA leva o foco ao cartão: recalcular pesos não o rouba de quem os calibra.
      else if (nova) cartao.querySelector<HTMLElement>("#iea-rota-titulo")?.focus();
    },
    esconder,
  };
}

// --- Ligação com a store ---------------------------------------------------------------------------------------

let desligarAnterior: (() => void) | undefined;

/**
 * Faz o cartão acompanhar `store.selecionado`. Repinta também quando pesos ou cenário mudam (o cartão nunca mostra
 * um score velho). Devolve o descarte da assinatura.
 */
export function vincularRotaCard(cartao: CartaoRota): () => void {
  desligarAnterior?.();
  let sel = store.selecionado;
  let pesos = store.pesos;
  let segmentos = store.segmentos;
  const pintar = (): void => {
    if (store.selecionado === null) return cartao.esconder();
    const via = resolverVia(store.selecionado);
    if (via === null) cartao.esconder();
    else cartao.mostrar(via.principal, via.solicitado);
  };
  const cancelar = assinar((e) => {
    const novaSel = e.selecionado !== sel;
    const recalculo = e.pesos !== pesos || e.segmentos !== segmentos;
    sel = e.selecionado;
    pesos = e.pesos;
    segmentos = e.segmentos;
    if (novaSel || recalculo) pintar();
  });
  desligarAnterior = cancelar;
  if (store.selecionado !== null) pintar();
  return cancelar;
}
