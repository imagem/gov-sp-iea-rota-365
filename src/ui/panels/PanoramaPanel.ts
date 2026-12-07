// Panorama da regional (V-006): a página que reúne as leituras AGREGADAS. Nada aqui é novo no modelo —
// toda figura responde a uma pergunta que o cenário já sabia responder e que até agora só existia em
// forma de tabela ou de número solto.
//
// A PÁGINA É O PADRÃO DE AMOSTRAGEM EM USO (docs/padrao-amostragem.md). Cada figura mostra UM trabalho
// de cor, e nenhuma mistura dois:
//
//   1. Município contra a média regional    DIVERGENTE  — e a barra sai do zero, que é o que diz o sinal
//   2. Produção por cadeia                  MONOCROMÁTICO — cadeia não recebe cor de série (V-004/D-037)
//   3. Trechos por classe de prioridade     STATUS      — ordenada, com rótulo, nunca cor sozinha
//   4. Município × cadeia                   SEQUENCIAL  — o único lugar em que a COR carrega a magnitude
//   5. Série histórica do IBGE              dado REAL, datado, em reais constantes
//   6. Projeção por cenário                 dado SIMULADO, variação de parâmetro, nunca extrapolação
//
// AS QUATRO FAIXAS CATEGÓRICAS NÃO APARECEM AQUI, e isso é deliberado: D-037 as reserva às rotas
// alternativas, que são do M4. Gastá-las numa das figuras acima faria "série 2" significar duas coisas.
//
// 5 E 6 SÃO FIGURAS SEPARADAS POR OBRIGAÇÃO, não por estilo. A série do IBGE é valor REAL de produção
// dos 24 municípios; a projeção é valor SIMULADO do cenário da demonstração. Pô-las no mesmo eixo
// somaria duas origens num número só, que é exatamente o que C-19 proíbe ("um número tem uma fonte
// só"). Então são dois gráficos, cada um com sua procedência dita na própria figura.
//
// TRÊS ZONAS (orientação do Raul, 2026-11-21): a página não tem filtro, então a esquerda fica com a introdução, os
// selos (simulado, base LUPA) e um ÍNDICE das seis figuras, que leva até cada uma; as figuras vão para a zona da
// direita, desenhadas na largura dela (`LARGURA_FIGURA_ZONA_PX`), pelo mesmo motivo de `LARGURA_FIGURA_PX`; e a tabela
// de cada município contra a média desce para a zona de baixo. Sem `zonas`, a página é a de sempre.
//
// O desenho é ASSÍNCRONO e a moldura é SÍNCRONA: `moldura()` monta título, legenda e tabela de números
// na hora, e o `<svg>` do Plot entra depois (o Plot vem por import() dinâmico, C-8). Quem lê a página
// por teclado ou leitor de tela já tem todos os números antes de qualquer gráfico existir.

import { CADEIAS_ORDEM } from "../../domain/cadeias";
import type { Cadeia, CenarioServido, ClassePrioridade, SegmentoComScore, Upa } from "../../domain/types";
import { cenarioAtual } from "../../data/repository";
import { FONTE_CURTA, rotuloDaSerie, SERIE_SIDRA, serieRegionalConstante, type PontoDaSerie } from "../../data/sidra";
import { contagemPorClasse, segmentosPontuados } from "../../state/selectors";
import { FAIXAS_VALOR_UPA, FAIXAS_VALOR_UPA_CLARO } from "../../config/theme";
import { agregarPorHex, anelDoHex } from "../../domain/hexagonos";
import type { DadosPanorama } from "../../map/panoramaOverlay";
import { store } from "../../state/store";
import { mapaDaPagina } from "../common/mapaDaPagina";
import { aoSincronizarTema, temaEfetivo } from "../common/Tema";
import {
  aplicarPadrao,
  carregarPlot,
  COR_DE_STATUS,
  CORES,
  desenharEm,
  inteiroBR,
  moldura,
  ORDEM_DE_STATUS,
  reaisBR,
  reaisCompactoBR,
  type Figura,
} from "../common/grafico";
import { icone, temIcone } from "../common/icones";
import { criarSeloSimulado } from "../common/SeloSimulado";
import { definirVintageChip, TAG_VINTAGE_CHIP } from "../common/VintageChip";
import { NOME_CADEIA } from "./RotaCard";

export const TITULO_PANORAMA = "Panorama da regional";

/** Quantos degraus a rampa sequencial tem. Casado com `--cor-seq-1..5` de tokens.css. */
export const DEGRAUS_SEQ = 5;

/**
 * Largura do desenho, em pixels, MEDIDA e não estimada: 460 do painel lateral (`.iea-painel-esq`),
 * menos 24 de recuo do `.iea-panorama`, menos 24 de recuo da `.iea-figura`, menos a borda. Dá 368.
 *
 * Por que um número fixo, e não a largura real do contêiner: a página é montada enquanto ainda está no
 * "pool" escondido do shell, onde `clientWidth` vale ZERO. Medir ali daria gráfico de largura nenhuma.
 *
 * Por que o número IMPORTA: o SVG do Plot tem `max-width: 100%`, então um valor maior que o espaço não
 * transborda — ele ENCOLHE o desenho inteiro, texto junto. Na primeira medição no navegador, 430 px
 * viravam 368 na tela e os rótulos de 11 px chegavam ao olho com 9,4. Numa sala de situação isso é o
 * oposto do que o padrão pediu. Casando a largura com o espaço, a fonte chega inteira.
 */
export const LARGURA_FIGURA_PX = 368;

/**
 * A mesma conta para a zona da direita do layout em três zonas: 380 de zona, menos 32 de recuo do corpo, menos 26
 * da `.iea-figura` (recuo e borda), menos a barra de rolagem vertical da zona. Medido no navegador, a 1440 px.
 */
export const LARGURA_FIGURA_ZONA_PX = 306;

/**
 * Os limiares de distância da projeção por cenário, em metros, dentro da mesma régua que o controle de
 * "não atendida" já aceita (200 a 7.000 m, `CadeiasPanel`). A figura fala da régua que o resto da
 * aplicação usa, e não de uma inventada para o gráfico.
 */
export const LIMIARES_M: readonly number[] = [500, 1000, 2000, 3000, 5000, 7000];

type CenarioDoPainel = Pick<CenarioServido, "upas" | "segmentos" | "municipios">;
type ModuloPlot = typeof import("@observablehq/plot");

// ---------------------------------------------------------------------------------------------
// Contas. Todas puras e exportadas: é nelas que o teste morde, e nenhuma depende de DOM nem de store.
// ---------------------------------------------------------------------------------------------

export interface ValorDeMunicipio {
  readonly municipio: string;
  readonly valorRS: number;
  readonly nUpas: number;
}

/** Valor anual por município, do maior para o menor; empate pelo nome, para a ordem ser determinística. */
export function valorPorMunicipio(upas: readonly Upa[]): ValorDeMunicipio[] {
  const por = new Map<string, { valorRS: number; nUpas: number }>();
  for (const u of upas) {
    const atual = por.get(u.municipio) ?? { valorRS: 0, nUpas: 0 };
    atual.valorRS += u.valorProducaoRS;
    atual.nUpas += 1;
    por.set(u.municipio, atual);
  }
  return [...por.entries()]
    .map(([municipio, v]) => ({ municipio, valorRS: v.valorRS, nUpas: v.nUpas }))
    .sort((a, b) => b.valorRS - a.valorRS || (a.municipio < b.municipio ? -1 : 1));
}

/**
 * A média do VALOR POR MUNICÍPIO, não a média por propriedade. É a referência contra a qual a figura
 * divergente mede cada município, e por isso ela aparece escrita na descrição da figura: uma barra que
 * sai do zero sem dizer onde fica o zero é um gráfico que não se pode ler.
 */
export function mediaRegional(linhas: readonly ValorDeMunicipio[]): number {
  if (linhas.length === 0) return 0;
  return linhas.reduce((a, l) => a + l.valorRS, 0) / linhas.length;
}

export interface DesvioDeMunicipio extends ValorDeMunicipio {
  /** Percentual acima (+) ou abaixo (−) da média regional. */
  readonly desvioPct: number;
}

export function desvioDaMedia(linhas: readonly ValorDeMunicipio[]): DesvioDeMunicipio[] {
  const media = mediaRegional(linhas);
  if (media === 0) return linhas.map((l) => ({ ...l, desvioPct: 0 }));
  return linhas.map((l) => ({ ...l, desvioPct: ((l.valorRS - media) / media) * 100 }));
}

export interface ValorDeCadeia {
  readonly cadeia: Cadeia;
  readonly nome: string;
  readonly valorRS: number;
  readonly nUpas: number;
}

/** Valor anual por cadeia, do maior para o menor; empate pela ordem canônica de `CADEIAS_ORDEM`. */
export function valorPorCadeia(upas: readonly Upa[]): ValorDeCadeia[] {
  const por = new Map<Cadeia, { valorRS: number; nUpas: number }>();
  for (const c of CADEIAS_ORDEM) por.set(c, { valorRS: 0, nUpas: 0 });
  for (const u of upas) {
    const atual = por.get(u.cadeia);
    if (atual === undefined) continue;
    atual.valorRS += u.valorProducaoRS;
    atual.nUpas += 1;
  }
  return [...por.entries()]
    .map(([cadeia, v]) => ({ cadeia, nome: NOME_CADEIA[cadeia], valorRS: v.valorRS, nUpas: v.nUpas }))
    .sort((a, b) => b.valorRS - a.valorRS || CADEIAS_ORDEM.indexOf(a.cadeia) - CADEIAS_ORDEM.indexOf(b.cadeia));
}

export interface CelulaDaMatriz {
  readonly municipio: string;
  readonly cadeia: Cadeia;
  readonly nome: string;
  readonly valorRS: number;
}

/** Município × cadeia, com a célula vazia valendo 0 — ausência de uma cadeia no município é informação. */
export function matrizMunicipioCadeia(upas: readonly Upa[], municipios: readonly string[]): CelulaDaMatriz[] {
  const chave = (m: string, c: Cadeia): string => `${m}\u0000${c}`;
  const soma = new Map<string, number>();
  for (const u of upas) soma.set(chave(u.municipio, u.cadeia), (soma.get(chave(u.municipio, u.cadeia)) ?? 0) + u.valorProducaoRS);
  const saida: CelulaDaMatriz[] = [];
  for (const m of municipios)
    for (const c of CADEIAS_ORDEM) saida.push({ municipio: m, cadeia: c, nome: NOME_CADEIA[c], valorRS: soma.get(chave(m, c)) ?? 0 });
  return saida;
}

/**
 * As quatro quebras que separam os cinco degraus da rampa, por QUANTIL dos valores positivos.
 *
 * A primeira versão usava faixas de largura igual entre zero e o máximo, com um argumento que parecia
 * bom no papel: quantis dão sempre cinco grupos do mesmo tamanho, e isso esconderia que a maior parte
 * das células é pequena. Na tela a matriz saiu de UMA COR SÓ. O motivo é a distribuição: a maior célula
 * é um fora-de-série (meio bilhão numa combinação só), e contra ela todas as outras caem na primeira
 * faixa. É o mesmo erro do primeiro binning das UPAs, em outra roupa — a legenda estava correta, a
 * escala estava correta, e a tela estava errada.
 *
 * Quantil resolve e NÃO esconde nada, porque a legenda nomeia a faixa de cada degrau: quem olha vê que
 * os quatro primeiros degraus cobrem um intervalo estreito e o último sozinho cobre o resto. A forma da
 * distribuição continua dita — em texto, que é onde ela se lê sem ambiguidade.
 *
 * Zero continua no degrau mais baixo: ausência de uma cadeia num município não é "pouco", mas separá-la
 * por cor gastaria um degrau da rampa para um caso que a tabela já mostra como "—".
 */
export function quebrasPorQuantil(valores: readonly number[]): number[] {
  const positivos = valores.filter((v) => v > 0).sort((a, b) => a - b);
  if (positivos.length === 0) return [];
  const quebras: number[] = [];
  for (let i = 1; i < DEGRAUS_SEQ; i += 1) {
    const pos = Math.min(positivos.length - 1, Math.floor((i / DEGRAUS_SEQ) * positivos.length));
    quebras.push(positivos[pos]!);
  }
  return quebras;
}

/** Degrau de `valor` dentro das `quebras`, de 0 a `DEGRAUS_SEQ - 1`. */
export function degrauSequencial(valor: number, quebras: readonly number[]): number {
  if (quebras.length === 0 || valor <= 0) return 0;
  let d = 0;
  for (const q of quebras) if (valor >= q) d += 1;
  return Math.min(DEGRAUS_SEQ - 1, d);
}

/** O rótulo textual de cada degrau: é o canal de C-9 que sustenta a legenda da matriz. */
export function faixasDaRampa(quebras: readonly number[]): { degrau: number; rotulo: string }[] {
  if (quebras.length === 0) return [{ degrau: 0, rotulo: "sem produção no cenário" }];
  return Array.from({ length: DEGRAUS_SEQ }, (_, i) => ({
    degrau: i,
    rotulo: i === DEGRAUS_SEQ - 1 ? `acima de ${reaisCompactoBR(quebras[i - 1]!)}` : `até ${reaisCompactoBR(quebras[i]!)}`,
  }));
}

export interface PontoDeAtendimento {
  readonly limiarM: number;
  readonly valorRS: number;
  readonly pct: number;
}

/**
 * A PROJEÇÃO POR CENÁRIO (V-007, D-041): quanto do valor de produção fica a menos de X metros de uma
 * rota reconhecida. É variação de PARÂMETRO sobre o cenário carregado, calculada na hora — não é
 * extrapolação de série, não há modelo preditivo, e não há eixo de tempo. O projeto não tem série
 * temporal própria (a safra é única, LUPA 2016/17), e projetar sem série seria inventar.
 */
export function curvaDeAtendimento(upas: readonly Upa[], limiares: readonly number[] = LIMIARES_M): PontoDeAtendimento[] {
  const total = upas.reduce((a, u) => a + u.valorProducaoRS, 0);
  return limiares.map((limiarM) => {
    const valorRS = upas.reduce((a, u) => (u.distRotaM <= limiarM ? a + u.valorProducaoRS : a), 0);
    return { limiarM, valorRS, pct: total > 0 ? (valorRS / total) * 100 : 0 };
  });
}

// ---------------------------------------------------------------------------------------------
// Seleção: o que a pessoa escolheu numa figura vira filtro dos hexágonos e enquadramento do mapa.
// ---------------------------------------------------------------------------------------------

export type SelecaoPanorama =
  | { readonly tipo: "municipio"; readonly municipio: string }
  | { readonly tipo: "cadeia"; readonly cadeia: Cadeia }
  | { readonly tipo: "celula"; readonly municipio: string; readonly cadeia: Cadeia }
  | { readonly tipo: "classe"; readonly classe: ClassePrioridade }
  | { readonly tipo: "limiar"; readonly limiarM: number };

export function mesmaSelecao(a: SelecaoPanorama | null, b: SelecaoPanorama | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.tipo !== b.tipo) return false;
  switch (a.tipo) {
    case "municipio":
      return a.municipio === (b as typeof a).municipio;
    case "cadeia":
      return a.cadeia === (b as typeof a).cadeia;
    case "celula":
      return a.municipio === (b as typeof a).municipio && a.cadeia === (b as typeof a).cadeia;
    case "classe":
      return a.classe === (b as typeof a).classe;
    case "limiar":
      return a.limiarM === (b as typeof a).limiarM;
  }
}

/** Quais propriedades a seleção destaca nos hexágonos. A classe de prioridade fala de TRECHOS, não de propriedades. */
export function incluirUpa(sel: SelecaoPanorama | null): (u: Upa) => boolean {
  if (sel === null || sel.tipo === "classe") return () => true;
  switch (sel.tipo) {
    case "municipio":
      return (u) => u.municipio === sel.municipio;
    case "cadeia":
      return (u) => u.cadeia === sel.cadeia;
    case "celula":
      return (u) => u.municipio === sel.municipio && u.cadeia === sel.cadeia;
    case "limiar":
      return (u) => u.distRotaM <= sel.limiarM;
  }
}

type Caixa = [number, number, number, number];
function caixaDe(pontos: Iterable<readonly [number, number]>): Caixa | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of pontos) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return Number.isFinite(x0) ? [x0, y0, x1, y1] : null;
}

/** O que o mapa enquadra para cada seleção; sem seleção, a regional inteira. Sempre um caminho de dois cantos, o formato de `enquadrarObra`. */
export function caminhoDeEnquadramento(
  sel: SelecaoPanorama | null,
  cenario: CenarioDoPainel,
  segmentos: readonly SegmentoComScore[],
): [number, number][][] | null {
  const doMunicipio = (nome: string): Caixa | null => caixaDe((cenario.municipios.find((m) => m.nome === nome)?.rings ?? []).flat());
  const dasUpas = (incluir: (u: Upa) => boolean): Caixa | null => caixaDe(cenario.upas.filter(incluir).map((u) => u.centroide));
  let caixa: Caixa | null;
  if (sel === null) caixa = caixaDe(cenario.municipios.flatMap((m) => m.rings.flat()));
  else if (sel.tipo === "municipio") caixa = doMunicipio(sel.municipio);
  else if (sel.tipo === "celula") caixa = dasUpas(incluirUpa(sel)) ?? doMunicipio(sel.municipio);
  else if (sel.tipo === "classe") caixa = caixaDe(segmentos.filter((s) => s.classe === sel.classe).flatMap((s) => s.paths.flat()));
  else caixa = dasUpas(incluirUpa(sel));
  return caixa === null
    ? null
    : [
        [
          [caixa[0], caixa[1]],
          [caixa[2], caixa[3]],
        ],
      ];
}

/** O desenho do mapa para a seleção: hexágonos filtrados e, para uma classe, os trechos dela. */
export function dadosDoMapaPanorama(sel: SelecaoPanorama | null, cenario: CenarioDoPainel, segmentos: readonly SegmentoComScore[]): DadosPanorama {
  const caixa = caixaDe(cenario.upas.map((u) => u.centroide));
  const ref: [number, number] = caixa === null ? [0, 0] : [(caixa[0] + caixa[2]) / 2, (caixa[1] + caixa[3]) / 2];
  const hexagonos = agregarPorHex(cenario.upas, ref, incluirUpa(sel)).map((a) => ({ anel: anelDoHex(a, ref), n: a.n, media: a.media }));
  const trechos =
    sel?.tipo === "classe"
      ? { cor: COR_DE_STATUS[sel.classe], paths: segmentos.filter((s) => s.classe === sel.classe).flatMap((s) => s.paths) }
      : null;
  return { hexagonos, trechos };
}

// ---------------------------------------------------------------------------------------------
// Montagem.
// ---------------------------------------------------------------------------------------------

export interface OpcoesPanorama {
  /** Cenário a ler; por padrão, o cenário carregado. Injetável para o teste não gerar um do zero. */
  readonly cenario?: CenarioDoPainel;
  /** Segmentos pontuados; por padrão, os da store. */
  readonly segmentos?: readonly SegmentoComScore[];
  /** O desenho do mapa (hexágonos e, para uma classe, os trechos); só chega com a página aberta. */
  readonly aoAtualizarMapa?: (dados: DadosPanorama | null) => void;
  /** Aproxima o mapa do que a seleção aponta (caminho de dois cantos, como `enquadrarObra`). */
  readonly aoEnquadrar?: (paths: [number, number][][]) => void;
  /** Os contêineres das zonas da direita e de baixo (`Shell.zonasDaPagina`). Sem eles, tudo empilha em `container`. */
  readonly zonas?: { resultados: HTMLElement; tabela: HTMLElement };
}

export interface PainelPanorama {
  desmontar(): void;
  /** Resolve quando os desenhos entraram. A moldura e os números já existem antes disso. */
  readonly pronto: Promise<void>;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string, texto?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (classe !== undefined) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
};

const pct = (n: number): string => `${n >= 0 ? "+" : "−"}${Math.abs(n).toLocaleString("pt-BR", { maximumFractionDigits: 0 })}%`;
const milhoes = (n: number): string => (n / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const bilhoesDeMilRS = (n: number): string => (n / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 });

let desmontarAnterior: (() => void) | null = null;

export function montarPanoramaPanel(container: HTMLElement, opcoes: OpcoesPanorama = {}): PainelPanorama {
  desmontarAnterior?.();
  definirVintageChip();

  const raiz = el("section", "iea-panorama");
  raiz.setAttribute("aria-label", TITULO_PANORAMA);
  const largura = opcoes.zonas === undefined ? LARGURA_FIGURA_PX : LARGURA_FIGURA_ZONA_PX;
  // Nas zonas, as figuras vão para a direita; no painel único, ficam na própria página.
  const areaFiguras = opcoes.zonas === undefined ? raiz : el("section", "iea-panorama iea-panorama__figuras");
  if (opcoes.zonas !== undefined) areaFiguras.setAttribute("aria-label", `${TITULO_PANORAMA}: figuras`);

  // `cenarioAtual()` GERA o cenário inteiro se ele ainda não carregou (segundos de CPU). Quem monta a
  // página no app o faz depois do carregamento; o teste injeta.
  const cenario = opcoes.cenario ?? cenarioAtual();
  const upas = cenario.upas;
  const segmentos = opcoes.segmentos ?? segmentosPontuados();

  const porMunicipio = valorPorMunicipio(upas);
  const media = mediaRegional(porMunicipio);
  const desvios = desvioDaMedia(porMunicipio);
  const porCadeia = valorPorCadeia(upas);
  const nomesDeMunicipio = porMunicipio.map((l) => l.municipio);
  const matriz = matrizMunicipioCadeia(upas, nomesDeMunicipio);
  const quebrasDaMatriz = quebrasPorQuantil(matriz.map((c) => c.valorRS));
  const porClasse = contagemPorClasse(segmentos);
  const atendimento = curvaDeAtendimento(upas);
  const serie = serieRegionalConstante();
  // Os dois pontos que a figura rotula: o PRIMEIRO ano e o PICO. Não o primeiro e o último, que foi a
  // escolha inicial e esbarrou na geometria da própria série — ela faz o máximo em 2024 e DESCE para
  // 2025, então um rótulo no último ponto cai sobre a linha, acima ou abaixo dele. O pico tem espaço
  // vazio por cima por definição, e diz mais: o ano do recorde, que não é o último.
  const primeiroPonto = serie[0];
  const pontoDePico = serie.reduce<PontoDaSerie | undefined>((a, p) => (a === undefined || p.valorMilRS > a.valorMilRS ? p : a), undefined);
  const destacados = [primeiroPonto, pontoDePico].filter((p): p is PontoDaSerie => p !== undefined);

  // --- Cabeçalho -----------------------------------------------------------------------------
  const cab = el("header", "iea-panorama__cab");
  const intro = el(
    "p",
    "iea-panorama__intro",
    `Leitura agregada de ${inteiroBR(nomesDeMunicipio.length)} municípios: ` +
      `${inteiroBR(upas.length)} propriedades e ${inteiroBR(segmentos.length)} trechos de rota. ` +
      "Cada figura entrega os números em “Ver os números”.",
  );
  const chip = document.createElement(TAG_VINTAGE_CHIP);
  chip.classList.add("iea-chip-vintage");
  cab.append(intro, chip, criarSeloSimulado());
  raiz.append(cab);

  // Legenda do mapa: cada hexágono é colorido pelo valor MÉDIO por propriedade; a rampa segue o tema do mapa base.
  const legendaMapa = el("ul", "iea-panorama__mapa-legenda");
  legendaMapa.setAttribute("aria-label", "Mapa: valor médio por propriedade em cada hexágono");
  const pintarLegenda = (): void => {
    const rampa = temaEfetivo(store.tema) === "claro" ? FAIXAS_VALOR_UPA_CLARO : FAIXAS_VALOR_UPA;
    legendaMapa.replaceChildren(
      el("li", "iea-panorama__mapa-legenda-titulo", "Mapa: valor médio por propriedade"),
      ...[...rampa].reverse().map((f) => {
        const li = el("li");
        const amostra = el("span", "iea-panorama__amostra");
        amostra.style.background = `rgba(${f.cor[0]}, ${f.cor[1]}, ${f.cor[2]}, ${Math.max(f.cor[3], 0.8)})`;
        li.append(amostra, `${f.nome}${f.min > 0 ? ` · acima de ${reaisCompactoBR(f.min)}` : ""}`);
        return li;
      }),
    );
  };
  pintarLegenda();
  const cancelarTema = aoSincronizarTema(pintarLegenda);
  raiz.append(legendaMapa);

  // --- Seleção e mapa ------------------------------------------------------------------------
  // Uma seleção só por vez, em qualquer figura. Clicar de novo no mesmo item a desfaz e o mapa volta à regional.
  const mapa = mapaDaPagina<DadosPanorama>("panorama", opcoes.aoAtualizarMapa);
  let selecao: SelecaoPanorama | null = null;
  const alvos: { el: Element; sel: SelecaoPanorama }[] = [];
  const refletirSelecao = (): void => {
    for (const { el: alvo, sel } of alvos) {
      if (selecao === null || selecao.tipo !== sel.tipo) {
        alvo.removeAttribute("data-ativo");
        alvo.removeAttribute("aria-pressed");
        continue;
      }
      const ativo = mesmaSelecao(sel, selecao);
      alvo.setAttribute("data-ativo", String(ativo));
      alvo.setAttribute("aria-pressed", String(ativo));
    }
  };
  const escolher = (sel: SelecaoPanorama): void => {
    selecao = mesmaSelecao(selecao, sel) ? null : sel;
    refletirSelecao();
    mapa.enviar(dadosDoMapaPanorama(selecao, cenario, segmentos));
    const caminho = caminhoDeEnquadramento(selecao, cenario, segmentos);
    if (caminho !== null) opcoes.aoEnquadrar?.(caminho);
  };
  /** Torna o elemento um botão de seleção: foco, Enter e Espaço, além do clique. */
  const ligarAlvo = (alvo: Element, sel: SelecaoPanorama, rotulo: string): void => {
    alvo.classList.add("iea-panorama__alvo");
    alvo.setAttribute("role", "button");
    alvo.setAttribute("tabindex", "0");
    alvo.setAttribute("aria-label", `${rotulo}: mostrar no mapa`);
    alvo.addEventListener("click", () => escolher(sel));
    alvo.addEventListener("keydown", (e) => {
      const k = (e as KeyboardEvent).key;
      if (k !== "Enter" && k !== " ") return;
      e.preventDefault();
      escolher(sel);
    });
    alvos.push({ el: alvo, sel });
  };

  interface Interacao {
    /** Os elementos do SVG, em ordem de dado: o Plot desenha uma marca por linha, na ordem em que as recebe. */
    readonly seletor: string;
    readonly itens: readonly ({ sel: SelecaoPanorama; rotulo: string } | null)[];
  }
  const figuras: { figura: Figura; desenhar: (plot: ModuloPlot) => SVGSVGElement | HTMLElement; interacao?: Interacao }[] = [];
  const acrescentar = (figura: Figura, desenhar: (plot: ModuloPlot) => SVGSVGElement | HTMLElement, interacao?: Interacao): void => {
    areaFiguras.append(figura.elemento);
    figuras.push({ figura, desenhar, ...(interacao === undefined ? {} : { interacao }) });
  };

  // --- 1. Município contra a média regional (DIVERGENTE) --------------------------------------
  acrescentar(
    moldura({
      titulo: "Cada município contra a média da regional",
      descricao: `A média é ${reaisBR(media)}/ano por município. A barra sai dela: para a direita, acima; para a esquerda, abaixo.`,
      legenda: [
        { rotulo: "Acima da média", cor: CORES.div.pos },
        { rotulo: "Abaixo da média", cor: CORES.div.neg },
      ],
      tabela: {
        colunas: ["Município", "Valor da produção", "Contra a média", "Propriedades"],
        linhas: desvios.map((d) => [d.municipio, `${reaisBR(d.valorRS)}/ano`, pct(d.desvioPct), inteiroBR(d.nUpas)]),
      },
    }),
    (Plot) =>
      Plot.plot(
        aplicarPadrao({
          width: largura,
          height: desvios.length * 19 + 46,
          marginLeft: 132,
          marginRight: 48,
          color: { type: "identity" },
          x: { label: "% em relação à média regional", grid: true, tickFormat: (v: number) => pct(v) },
          y: { label: null, domain: [...desvios].sort((a, b) => b.desvioPct - a.desvioPct).map((d) => d.municipio) },
          marks: [
            Plot.barX(desvios, {
              x: "desvioPct",
              y: "municipio",
              fill: (d: DesvioDeMunicipio) => (d.desvioPct >= 0 ? CORES.div.pos : CORES.div.neg),
            }),
            // SEM rótulo por barra, e isso foi decidido NA TELA, não no papel. A primeira versão
            // rotulava as 24, e as negativas saíam para a esquerda do fim da barra — que é exatamente
            // onde ficam os nomes dos municípios, porque uma barra negativa chega à borda da área de
            // desenho. "Mirassolândia" e "−41%" viravam uma coisa só. Aumentar a margem não resolve: as
            // barras ocupam a área toda por construção.
            //
            // O que sustenta a leitura sem elas: a POSIÇÃO diz o sinal, o EIXO com grade diz a
            // magnitude, e a tabela obrigatória da figura diz o número exato. C-9 cobra que a cor não
            // vá sozinha, e aqui ela é o terceiro canal, não o primeiro. Vinte e quatro números sobre
            // vinte e quatro barras não eram leitura — eram sopa.
            Plot.ruleX([0]),
          ],
        }),
      ),
    { seletor: 'g[aria-label="bar"] > rect', itens: desvios.map((d) => ({ sel: { tipo: "municipio", municipio: d.municipio }, rotulo: d.municipio })) },
  );

  // --- 2. Produção por cadeia (MONOCROMÁTICO, V-004) ------------------------------------------
  const figCadeias = moldura({
    titulo: "Produção por cadeia",
    descricao: "Cadeia não recebe cor de série: são oito identidades, e o padrão só tem quatro faixas. Quem distingue é o rótulo.",
    tabela: {
      colunas: ["Cadeia", "Valor da produção", "Propriedades"],
      linhas: porCadeia.map((c) => [c.nome, `${reaisBR(c.valorRS)}/ano`, inteiroBR(c.nUpas)]),
    },
  });
  // Os ícones do registro do M1 entram ao lado da figura: é a linguagem gráfica única que o parceiro
  // pediu — a mesma marca da cadeia na lente, no mapa e aqui.
  const faixaIcones = el("ul", "iea-panorama__cadeias");
  faixaIcones.setAttribute("aria-hidden", "true");
  for (const c of porCadeia) {
    const li = el("li");
    if (temIcone(c.cadeia)) li.append(icone(c.cadeia, { tamanho: 16 }));
    li.append(el("span", undefined, c.nome));
    faixaIcones.append(li);
  }
  figCadeias.elemento.insertBefore(faixaIcones, figCadeias.alvo);
  acrescentar(figCadeias, (Plot) =>
    Plot.plot(
      aplicarPadrao({
        width: largura,
        height: porCadeia.length * 24 + 46,
        marginLeft: 84,
        marginRight: 74,
        x: { label: "R$ milhões/ano", grid: true, tickFormat: (v: number) => milhoes(v) },
        y: { label: null, domain: porCadeia.map((c) => c.nome) },
        marks: [
          Plot.barX(porCadeia, { x: "valorRS", y: "nome", fill: CORES.seq[3] }),
          // Oito barras, oito rótulos: aqui cabe, e o rótulo direto é o que o padrão exige de uma figura
          // monocromática — sem cor de série, o número é o que distingue uma cadeia da outra.
          Plot.text(porCadeia, {
            x: "valorRS",
            y: "nome",
            text: (c: ValorDeCadeia) => reaisCompactoBR(c.valorRS),
            textAnchor: "start",
            dx: 5,
          }),
          Plot.ruleX([0]),
        ],
      }),
    ),
    { seletor: 'g[aria-label="bar"] > rect', itens: porCadeia.map((c) => ({ sel: { tipo: "cadeia", cadeia: c.cadeia }, rotulo: c.nome })) },
  );

  // --- 3. Trechos por classe de prioridade (STATUS) -------------------------------------------
  const linhasClasse = ORDEM_DE_STATUS.map((classe) => ({ classe, n: porClasse[classe] ?? 0 }));
  const totalTrechos = linhasClasse.reduce((a, l) => a + l.n, 0);
  acrescentar(
    moldura({
      titulo: "Trechos por classe de prioridade",
      descricao:
        "A escala de gravidade é ordenada e viaja sempre com rótulo: suas cores não se separam entre si para quem " +
        "não distingue vermelho de laranja, e é o nome da classe que sustenta a leitura.",
      legenda: ORDEM_DE_STATUS.map((c) => ({ rotulo: c, cor: COR_DE_STATUS[c] })),
      tabela: {
        colunas: ["Classe", "Trechos", "Fração"],
        linhas: linhasClasse.map((l) => [
          l.classe,
          inteiroBR(l.n),
          totalTrechos > 0 ? `${((l.n / totalTrechos) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` : "—",
        ]),
      },
    }),
    (Plot) =>
      Plot.plot(
        aplicarPadrao({
          width: largura,
          height: linhasClasse.length * 30 + 46,
          marginLeft: 76,
          marginRight: 64,
          color: { type: "identity" },
          x: { label: "trechos", grid: true, tickFormat: (v: number) => inteiroBR(v) },
          y: { label: null, domain: [...ORDEM_DE_STATUS] },
          marks: [
            Plot.barX(linhasClasse, {
              x: "n",
              y: "classe",
              fill: (l: { classe: ClassePrioridade }) => COR_DE_STATUS[l.classe],
            }),
            Plot.text(linhasClasse, { x: "n", y: "classe", text: (l: { n: number }) => inteiroBR(l.n), textAnchor: "start", dx: 5 }),
            Plot.ruleX([0]),
          ],
        }),
      ),
    {
      seletor: 'g[aria-label="bar"] > rect',
      itens: linhasClasse.map((l) => (l.n > 0 ? { sel: { tipo: "classe", classe: l.classe }, rotulo: `Classe ${l.classe}` } : null)),
    },
  );

  // --- 4. Município × cadeia (SEQUENCIAL) -----------------------------------------------------
  acrescentar(
    moldura({
      titulo: "Onde cada cadeia pesa",
      descricao: "Aqui a COR carrega a magnitude — é o único lugar desta página em que ela faz isso. Os números estão na tabela.",
      legenda: faixasDaRampa(quebrasDaMatriz).map((f) => ({ rotulo: f.rotulo, cor: CORES.seq[f.degrau] ?? CORES.seq[0] })),
      tabela: {
        colunas: ["Município", ...CADEIAS_ORDEM.map((c) => NOME_CADEIA[c])],
        linhas: nomesDeMunicipio.map((m) => [
          m,
          ...CADEIAS_ORDEM.map((c) => {
            const celula = matriz.find((x) => x.municipio === m && x.cadeia === c);
            return celula !== undefined && celula.valorRS > 0 ? reaisBR(celula.valorRS) : "—";
          }),
        ]),
      },
    }),
    (Plot) =>
      Plot.plot(
        aplicarPadrao({
          width: largura,
          height: nomesDeMunicipio.length * 17 + 62,
          marginLeft: 132,
          marginTop: 44,
          marginRight: 12,
          color: { type: "identity" },
          x: { label: null, domain: CADEIAS_ORDEM.map((c) => NOME_CADEIA[c]), axis: "top", tickRotate: -40 },
          y: { label: null, domain: nomesDeMunicipio },
          marks: [
            Plot.cell(matriz, {
              x: "nome",
              y: "municipio",
              fill: (c: CelulaDaMatriz) => CORES.seq[degrauSequencial(c.valorRS, quebrasDaMatriz)] ?? CORES.seq[0],
              inset: 0.5,
            }),
          ],
        }),
      ),
    {
      seletor: 'g[aria-label="cell"] > rect',
      itens: matriz.map((c) =>
        c.valorRS > 0 ? { sel: { tipo: "celula", municipio: c.municipio, cadeia: c.cadeia }, rotulo: `${c.municipio}, ${c.nome}` } : null,
      ),
    },
  );

  // --- 5. Série histórica REAL do IBGE --------------------------------------------------------
  const figSerie = moldura({
    titulo: "Valor da produção agrícola da regional, 20 anos",
    descricao: rotuloDaSerie(),
    tabela: {
      colunas: ["Ano", `Valor (mil R$ de ${SERIE_SIDRA.anoBaseDeflator})`],
      linhas: serie.map((p) => [String(p.ano), inteiroBR(p.valorMilRS)]),
    },
  });
  figSerie.elemento.append(el("p", "iea-panorama__fonte", `${FONTE_CURTA} · ${SERIE_SIDRA.licenca}`));
  acrescentar(figSerie, (Plot) =>
    Plot.plot(
      aplicarPadrao({
        width: largura,
        height: 214,
        marginLeft: 58,
        marginBottom: 34,
        // Folga em cima para o rótulo do pico, que fica ACIMA do ponto mais alto da série e portanto
        // acima da área de desenho. Medido: com 22 o topo do rótulo caía a 1 px da borda do SVG.
        marginTop: 28,
        marginRight: 30,
        x: { label: null, tickFormat: (v: number) => String(v), ticks: 6 },
        y: { label: "R$ bilhões (constantes)", grid: true, tickFormat: (v: number) => bilhoesDeMilRS(v) },
        marks: [
          Plot.lineY(serie, { x: "ano", y: "valorMilRS", stroke: CORES.seq[3], strokeWidth: 2, curve: "monotone-x" }),
          Plot.dot(destacados, { x: "ano", y: "valorMilRS", fill: CORES.seq[4], r: 3.5 }),
          // O primeiro ano embaixo (ali o espaço vazio está sob a linha) e o pico em cima (ali está
          // acima dela, por definição de pico). Rotular os vinte anos seria sopa; rotular as pontas
          // esbarrava na curva. Os vinte números estão na tabela.
          Plot.text(primeiroPonto === undefined ? [] : [primeiroPonto], {
            x: "ano",
            y: "valorMilRS",
            text: (p: PontoDaSerie) => `${p.ano}: R$ ${bilhoesDeMilRS(p.valorMilRS)} bi`,
            dy: 17,
            textAnchor: "start",
          }),
          Plot.text(pontoDePico === undefined ? [] : [pontoDePico], {
            x: "ano",
            y: "valorMilRS",
            text: (p: PontoDaSerie) => `pico ${p.ano}: R$ ${bilhoesDeMilRS(p.valorMilRS)} bi`,
            dy: -12,
            textAnchor: "end",
          }),
          Plot.ruleY([0]),
        ],
      }),
    ),
  );

  // --- 6. Projeção POR CENÁRIO ----------------------------------------------------------------
  acrescentar(
    moldura({
      titulo: "Projeção por cenário: o que a régua da distância muda",
      descricao:
        "Quanto do valor de produção fica a menos de X metros de uma rota reconhecida. É variação de parâmetro " +
        "sobre o cenário carregado, calculada na hora — não é extrapolação, e não há eixo de tempo.",
      tabela: {
        colunas: ["Limiar", "Valor atendido", "Fração do total"],
        linhas: atendimento.map((p) => [
          `${inteiroBR(p.limiarM)} m`,
          `${reaisBR(p.valorRS)}/ano`,
          `${p.pct.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`,
        ]),
      },
    }),
    (Plot) =>
      Plot.plot(
        aplicarPadrao({
          width: largura,
          height: 214,
          marginLeft: 58,
          marginBottom: 38,
          marginTop: 22,
          marginRight: 30,
          x: { label: "limiar de distância até a rota (m)", tickFormat: (v: number) => inteiroBR(v) },
          y: { label: "% do valor atendido", grid: true, domain: [0, 100] },
          marks: [
            Plot.lineY(atendimento, { x: "limiarM", y: "pct", stroke: CORES.div.pos, strokeWidth: 2 }),
            Plot.dot(atendimento, { x: "limiarM", y: "pct", fill: CORES.div.pos, r: 3.5 }),
            // Rótulo só nas PONTAS, e as duas para lados opostos. A curva sobe quase toda nos primeiros
            // dois quilômetros, então rotular os seis pontos empilhava "65% 86% 97%" num palmo de tela e
            // o primeiro ainda batia no título do eixo. As pontas dizem o essencial — começa em 65%,
            // termina em 100% —, a curvatura conta o resto, e os seis números estão na tabela.
            Plot.text([atendimento[0]!], {
              x: "limiarM",
              y: "pct",
              text: (p: PontoDeAtendimento) => `${p.pct.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}%`,
              dy: 16,
              textAnchor: "start",
            }),
            Plot.text([atendimento[atendimento.length - 1]!], {
              x: "limiarM",
              y: "pct",
              text: (p: PontoDeAtendimento) => `${p.pct.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}%`,
              dy: -11,
              textAnchor: "end",
            }),
            Plot.ruleY([0]),
          ],
        }),
      ),
    { seletor: 'g[aria-label="dot"] > circle', itens: atendimento.map((p) => ({ sel: { tipo: "limiar", limiarM: p.limiarM }, rotulo: `Até ${inteiroBR(p.limiarM)} m da rota` })) },
  );

  if (opcoes.zonas !== undefined) {
    // Índice: um botão por figura, que a traz à vista na zona da direita.
    const indice = el("nav", "iea-panorama__indice");
    indice.setAttribute("aria-label", "Figuras desta página");
    const lista = el("ol", "iea-panorama__indice-lista");
    for (const { figura } of figuras) {
      const li = el("li");
      const b = el("button", "iea-panorama__indice-item", figura.elemento.querySelector(".iea-figura__titulo")?.textContent ?? "Figura");
      b.type = "button";
      b.dataset["acao"] = "ir-figura";
      b.addEventListener("click", () => figura.elemento.scrollIntoView?.({ block: "start", behavior: "smooth" }));
      li.append(b);
      lista.append(li);
    }
    indice.append(el("h3", "iea-panorama__indice-titulo", "Nesta página"), lista);
    raiz.append(indice);

    // Embaixo: cada município contra a média, a tabela que a primeira figura desenha, agora com espaço para ser lida.
    const tabelaSecao = el("section", "iea-panorama iea-grade");
    tabelaSecao.setAttribute("aria-label", `${TITULO_PANORAMA}: municípios`);
    const barra = el("div", "iea-grade__ferramentas");
    barra.append(el("p", "iea-grade__contagem", `Os ${inteiroBR(desvios.length)} municípios, do maior para o menor valor de produção. A média é ${reaisBR(media)}/ano por município.`));
    const t = el("table", "iea-grade__tabela");
    t.dataset["campo"] = "municipios";
    const cabT = t.createTHead().insertRow();
    for (const [rotulo, num] of [
      ["Município", false],
      ["Valor da produção (R$/ano)", true],
      ["Contra a média", true],
      ["Propriedades", true],
    ] as const) {
      const th = el("th", num ? "iea-grade__num" : undefined, rotulo);
      th.scope = "col";
      cabT.append(th);
    }
    const corpoT = t.createTBody();
    for (const d of desvios) {
      const tr = corpoT.insertRow();
      const th = el("th");
      th.scope = "row";
      const abrir = el("button", "iea-grade__acao", d.municipio);
      abrir.type = "button";
      ligarAlvo(abrir, { tipo: "municipio", municipio: d.municipio }, d.municipio);
      th.append(abrir);
      tr.append(th, el("td", "iea-grade__num", reaisBR(d.valorRS)), el("td", "iea-grade__num", pct(d.desvioPct)), el("td", "iea-grade__num", inteiroBR(d.nUpas)));
    }
    const rolagem = el("div", "iea-grade__rolagem");
    rolagem.append(t);
    tabelaSecao.append(barra, rolagem);
    opcoes.zonas.resultados.replaceChildren(areaFiguras);
    opcoes.zonas.tabela.replaceChildren(tabelaSecao);
  }
  container.replaceChildren(raiz);

  let vivo = true;
  const pronto = carregarPlot()
    .then((Plot) => {
      if (!vivo) return;
      for (const { figura, desenhar, interacao } of figuras) {
        const svg = desenhar(Plot);
        desenharEm(figura.alvo, svg);
        if (interacao === undefined) continue;
        const marcas = figura.alvo.querySelectorAll(interacao.seletor);
        interacao.itens.forEach((item, i) => {
          const marca = marcas[i];
          if (item !== null && marca !== undefined) ligarAlvo(marca, item.sel, item.rotulo);
        });
      }
      refletirSelecao();
    })
    .catch((erro: unknown) => {
      // C-15: degradação encadeada, nunca tela de erro. Sem o Plot a página continua inteira — títulos,
      // descrições, legendas e TODOS os números seguem lá, porque eles nunca dependeram do desenho.
      if (!vivo) return;
      for (const { figura } of figuras)
        figura.alvo.replaceChildren(
          el("p", "iea-panorama__sem-desenho", "Gráfico indisponível nesta sessão; os números estão em “Ver os números”."),
        );
      console.warn("[panorama] o módulo de gráficos não carregou; a página segue com os números.", erro);
    });

  mapa.enviar(dadosDoMapaPanorama(null, cenario, segmentos));

  const desmontar = (): void => {
    vivo = false;
    cancelarTema();
    mapa.desligar();
    container.replaceChildren();
    opcoes.zonas?.resultados.replaceChildren();
    opcoes.zonas?.tabela.replaceChildren();
    desmontarAnterior = null;
  };
  desmontarAnterior = desmontar;
  return { desmontar, pronto };
}
