// Painel de escoamento por cadeia (FR-051 a FR-058): Pergunta 2 do cliente. Duas respostas: quais rotas concentram
// produtores de uma cadeia e, a que o gestor da CDRS realmente usa, QUAIS PRODUTORES NINGUÉM CONSEGUE COLETAR por
// ficarem longe demais de uma rota reconhecida.
//
// A página abre com a resposta (2026-11-21). Antes, sem cadeia escolhida, ela pedia "Selecione uma cadeia" e mostrava
// nada; agora mostra a VISÃO GERAL: quantas propriedades da regional estão fora do alcance de uma rota, a comparação
// entre as oito cadeias (clicável) e todas as não atendidas no mapa. Escolher uma cadeia aprofunda: a sequência de
// coleta, o ranking de trechos e a tabela das não atendidas daquela cadeia. A visão geral é o estado "nenhuma cadeia",
// não uma cadeia escolhida por nós: nada é escrito na store.
//
// TRÊS ZONAS (orientação do Raul): cadeia e limiar à esquerda; leitura, comparação, sequência e ranking à direita; a
// tabela das não atendidas (com CSV) e a matriz município × cadeia embaixo. Sem `zonas`, tudo empilha no contêiner.
//
// Regras que este painel carrega (não são detalhes de estilo):
//   R-VALOR   Toneladas só aparecem DENTRO de uma cadeia, rotuladas; nunca há total de toneladas entre cadeias.
//             Contagens e reais podem somar entre cadeias: a visão geral só soma esses.
//   Cópias    As cópias paralelas perdedoras de uma via ficam fora de listas, contadores e somas (`ehCopiaParalela`).
//   Set-union "Produtores alcançados" por várias rotas é a união de ids, nunca a soma dos `nUpas`.
//   C-2       O chip da base LUPA está sempre no painel (FR-060).
//   D-009     Os totais por cadeia partem de um piso de demonstração: o painel não os apresenta como achado da região.
//   C-7       O aviso da sequência de coleta é permanente e não fecha (FR-058).
//
// HTML custom (D-029): sem Calcite dentro do painel. O painel só fala com a store e com quem o monta
// (`aoSelecionar`, `aoDestacarUpa`, `aoAtualizarMapa`): o mapa desenha o que ele calcula. Os controles
// (seletor, slider) não são recriados a cada repintura, senão o arrasto do slider se perderia.

import { reais } from "../../config/fatores";
import { CADEIAS_ORDEM, naoAtendidas as naoAtendidasDe, reagregarPorCadeia, resumoPorMunicipioECadeia, sequenciaDeColeta, type SegmentoPorCadeia } from "../../domain/cadeias";
import { paraCsv } from "../../domain/plano";
import { ehCopiaParalela, type ContextoNormalizacao } from "../../domain/scoring";
import type { Cadeia, CenarioServido, Ponto, Upa } from "../../domain/types";
import { VINTAGE_LUPA } from "../../domain/vintage";
import { cenarioAtual } from "../../data/repository";
import { assinar, atualizar, store } from "../../state/store";
import { criarAviso, criarSelect, criarSlider, criarTooltip, ligarTooltip } from "../common/Controles";
import { mapaDaPagina } from "../common/mapaDaPagina";
import { definirVintageChip, TAG_VINTAGE_CHIP } from "../common/VintageChip";
import { NOME_CADEIA } from "./RotaCard";

export const TITULO_CADEIAS = "Escoamento por cadeia";
/** Aviso permanente da sequência de coleta (FR-058, C-7): o texto é exigido literalmente. */
export const AVISO_HEURISTICA = "ordenação heurística; roteirização real exige ArcGIS Network Analyst (VRP)";
export const LIMIAR_MIN_M = 200;
export const LIMIAR_MAX_M = 7000;
export const PASSO_LIMIAR_M = 100;
export const TAMANHO_LISTAS = 10;
/** Quantas linhas a tabela de não atendidas mostra; o CSV leva todas. */
export const LIMITE_LINHAS_CADEIAS = 200;

const inteiro = (n: number): string => Math.round(n).toLocaleString("pt-BR");
/** Percentual de `pct` em [0,100]; `null` (sem UPA da cadeia) é `—`, nunca `NaN` (FR-056). */
export const textoPct = (pct: number | null): string => (pct === null ? "—" : `${pct.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`);

/** FR-055: a regra da distância, dita em texto. Também vai no nome acessível do botão de informação. */
export function textoDoLimiar(limiarM: number): string {
  return (
    `Uma propriedade é “não atendida” quando está a mais de ${inteiro(limiarM)} m, em linha reta, da rota reconhecida mais próxima: ` +
    "a distância da sede da propriedade até a camada L5, “Distância das Rotas”. " +
    `O padrão é 1.000 m; ajuste de ${inteiro(LIMIAR_MIN_M)} a ${inteiro(LIMIAR_MAX_M)} m.`
  );
}

export const textoDoTeto = (maiorDistM: number): string =>
  `Nenhuma UPA além de ${inteiro(maiorDistM)} m — essa é a maior distância até a rede viária real deste cenário, que é a rede rural do OpenStreetMap, sem as ruas das cidades.`;

export const ROTULO_CAMINHO = "produtores cujo caminho até a sede passa por este trecho";

export interface PassoDaSequencia {
  seg: SegmentoPorCadeia;
  novos: number;
}

export interface VisaoCadeia {
  cadeia: Cadeia;
  limiarM: number;
  total: number;
  naoAtendidas: Upa[];
  pct: number | null;
  toneladas: number;
  valorRS: number;
  ranking: SegmentoPorCadeia[];
  sequencia: PassoDaSequencia[];
  produtoresNaSequencia: number;
  maiorDistM: number;
}

type CenarioDoPainel = Pick<CenarioServido, "upas" | "segmentos" | "municipios">;

export function visaoDeCadeia(cenario: CenarioDoPainel, ctx: ContextoNormalizacao, cadeia: Cadeia, limiarM: number, tamanho = TAMANHO_LISTAS): VisaoCadeia {
  const vias = cenario.segmentos.filter((s) => !ehCopiaParalela(s, ctx));
  const segs = reagregarPorCadeia({ upas: cenario.upas, segmentos: vias }, cadeia, limiarM);
  const daCadeia = cenario.upas.filter((u) => u.cadeia === cadeia);
  const fora = naoAtendidasDe(daCadeia, limiarM, cadeia).sort((a, b) => b.distRotaM - a.distRotaM || (a.id < b.id ? -1 : 1));
  let toneladas = 0;
  let valorRS = 0;
  for (const u of daCadeia) {
    toneladas += u.producaoTAno;
    valorRS += u.valorProducaoRS;
  }
  const ranking = segs
    .filter((s) => s.nUpas > 0)
    .sort((a, b) => b.nUpas - a.nUpas || b.producaoValorRS - a.producaoValorRS || (a.id < b.id ? -1 : 1))
    .slice(0, tamanho);
  const porId = new Map(segs.map((s) => [s.id, s] as const));
  const cobertas = new Set<string>();
  const sequencia: PassoDaSequencia[] = [];
  for (const id of sequenciaDeColeta(segs, cadeia, tamanho)) {
    const seg = porId.get(id)!;
    let novos = 0;
    for (const u of seg.upasAtendidas)
      if (!cobertas.has(u)) {
        cobertas.add(u);
        novos++;
      }
    sequencia.push({ seg, novos });
  }
  let maiorDistM = 0;
  for (const u of cenario.upas) if (u.distRotaM > maiorDistM) maiorDistM = u.distRotaM;
  return {
    cadeia,
    limiarM,
    total: daCadeia.length,
    naoAtendidas: fora,
    pct: daCadeia.length === 0 ? null : (100 * fora.length) / daCadeia.length,
    toneladas,
    valorRS,
    ranking,
    sequencia,
    produtoresNaSequencia: cobertas.size,
    maiorDistM,
  };
}

export interface DadosDoMapa {
  naoAtendidas: readonly { id: string; centroide: Ponto }[];
  sequencia: readonly { id: string; paths: Ponto[][] }[];
}

export interface OpcoesCadeias {
  cenario?: CenarioDoPainel;
  aoSelecionar?: (idSegmento: string) => void;
  aoDestacarUpa?: (idUpa: string) => void;
  aoAtualizarMapa?: (dados: DadosDoMapa | null) => void;
  /** Os contêineres das zonas da direita e de baixo (`Shell.zonasDaPagina`). Sem eles, tudo empilha em `container`. */
  zonas?: { resultados: HTMLElement; tabela: HTMLElement };
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string, texto?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (classe !== undefined) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
};
const botao = (acao: string, texto: string, rotuloAcessivel: string): HTMLButtonElement => {
  const b = el("button", "iea-botao", texto);
  b.type = "button";
  b.dataset["acao"] = acao;
  b.setAttribute("aria-label", rotuloAcessivel);
  return b;
};

const ehCadeia = (v: unknown): v is Cadeia => (CADEIAS_ORDEM as readonly unknown[]).includes(v);
const limitarLimiar = (v: number): number => Math.min(LIMIAR_MAX_M, Math.max(LIMIAR_MIN_M, Math.round(v / PASSO_LIMIAR_M) * PASSO_LIMIAR_M));
const porDistancia = (a: Upa, b: Upa): number => b.distRotaM - a.distRotaM || (a.id < b.id ? -1 : 1);

let desmontarAnterior: (() => void) | undefined;

/** Monta o painel em `container`. Devolve a função que o desmonta. */
export function montarCadeiasPanel(container: HTMLElement, opcoes: OpcoesCadeias = {}): () => void {
  desmontarAnterior?.();
  definirVintageChip();
  // O desenho só vai ao mapa com a página aberta (e volta quando ela reabre).
  const mapa = mapaDaPagina<DadosDoMapa>("cadeias", opcoes.aoAtualizarMapa);

  // --- À esquerda: cadeia e limiar (montados uma vez) -----------------------------------------------------
  const raiz = el("section", "iea-cadeias");
  raiz.setAttribute("aria-label", TITULO_CADEIAS);

  const intro = el(
    "p",
    "iea-cadeias__nota",
    "Quais produtores ficam longe demais de uma rota para a coleta chegar — leite, ovos, hortaliças — e por quais trechos passa a produção de cada cadeia. É a base para cooperativas e laticínios planejarem a coleta.",
  );
  const seletorCfg = criarSelect({
    campo: "cadeia",
    rotulo: "Cadeia produtiva",
    opcoes: [{ valor: "", rotulo: "Todas — visão geral" }, ...CADEIAS_ORDEM.map((c) => ({ valor: c, rotulo: NOME_CADEIA[c] }))],
  });
  const seletor = seletorCfg.select;

  const chip = document.createElement(TAG_VINTAGE_CHIP);
  chip.classList.add("iea-chip-vintage");
  const notaPiso = el(
    "p",
    "iea-cadeias__nota",
    "Os totais por cadeia partem de um piso de demonstração (mínimo de 400 propriedades por cadeia, D-009): servem para comparar rotas e distâncias, não são um achado sobre a região real.",
  );

  const idInfo = "iea-cadeias-limiar-info";
  const info = el("button", "iea-botao-info");
  info.type = "button";
  info.id = idInfo;
  info.dataset["acao"] = "regra-limiar";
  info.setAttribute("aria-label", `Regra do limiar de atendimento: ${textoDoLimiar(store.limiarDistM)}`);
  info.textContent = "ⓘ";
  const tooltip = criarTooltip({ idAlvo: idInfo, texto: textoDoLimiar(store.limiarDistM), campo: "tooltip-limiar" });
  const desligarTooltip = ligarTooltip(info, tooltip);

  const sliderCfg = criarSlider({
    campo: "limiar",
    rotulo: "Distância máxima até a rota (m)",
    min: LIMIAR_MIN_M,
    max: LIMIAR_MAX_M,
    passo: PASSO_LIMIAR_M,
    valor: store.limiarDistM,
    unidade: "m",
  });
  const slider = sliderCfg.input;
  const cabSlider = sliderCfg.envelope.querySelector(".iea-slider-caixa__cab");
  cabSlider?.insertBefore(info, cabSlider.querySelector(".iea-slider-caixa__valor"));

  const dicaLimiar = el("p", "iea-cadeias__nota");
  dicaLimiar.dataset["campo"] = "dica-limiar";
  const estado = el("p", "iea-cadeias__estado");
  estado.setAttribute("role", "status");
  estado.setAttribute("aria-live", "polite");

  raiz.append(intro, seletorCfg.envelope, sliderCfg.envelope, tooltip, dicaLimiar, chip, notaPiso, estado);

  // --- À direita: leitura, comparação, sequência e ranking ---------------------------------------------------
  const resultados = el("section", "iea-cadeias iea-cadeias__resultados");
  resultados.setAttribute("aria-label", `${TITULO_CADEIAS}: resultado`);
  const vivo = el("p", "iea-cadeias__vivo");
  vivo.setAttribute("role", "status");
  vivo.setAttribute("aria-live", "polite");
  vivo.setAttribute("aria-atomic", "true");
  vivo.dataset["campo"] = "vivo";
  const resumo = el("dl", "iea-campos iea-cadeias__resumo");
  const legenda = el("p", "iea-cadeias__legenda");
  legenda.append(el("span", "iea-cadeias__marca-upa"), " propriedade não atendida no mapa · ", el("span", "iea-cadeias__marca-seq", "1"), " ordem de coleta");
  const comparacao = el("div", "iea-cadeias__bloco");

  const secaoSequencia = el("div", "iea-cadeias__bloco iea-cadeias__bloco--destaque");
  const tituloSequencia = el("h3", "iea-cadeias__subtitulo", "Sequência de coleta");
  // Aviso permanente (FR-058, C-7): não dispensável; nasce aberto.
  const aviso = criarAviso({ tipo: "aviso", titulo: "Sequência aproximada", mensagem: AVISO_HEURISTICA, aberto: true });
  aviso.classList.add("iea-cadeias__aviso");
  aviso.dataset["campo"] = "aviso-heuristica";
  const sequencia = el("div", "iea-cadeias__sequencia");
  secaoSequencia.append(tituloSequencia, aviso, sequencia);
  const ranking = el("div", "iea-cadeias__bloco iea-cadeias__bloco--secundario");

  resultados.append(vivo, resumo, legenda, comparacao, secaoSequencia, ranking);

  // --- Embaixo: as não atendidas (com CSV) e a matriz município × cadeia ------------------------------------
  const tabelaSecao = el("section", "iea-cadeias iea-grade");
  tabelaSecao.setAttribute("aria-label", `${TITULO_CADEIAS}: propriedades não atendidas`);
  const barraTabela = el("div", "iea-grade__ferramentas");
  const contagem = el("p", "iea-grade__contagem");
  contagem.dataset["campo"] = "contagem";
  const botaoCsv = el("button", "iea-botao", "Exportar CSV");
  botaoCsv.type = "button";
  botaoCsv.dataset["acao"] = "csv";
  const estadoCsv = el("p", "iea-grade__estado");
  estadoCsv.setAttribute("role", "status");
  estadoCsv.setAttribute("aria-live", "polite");
  barraTabela.append(contagem, botaoCsv, estadoCsv);
  const tabelaRolagem = el("div", "iea-grade__rolagem");
  const blocoFora = el("div", "iea-cadeias__tabela-fora");
  const blocoMatriz = el("div", "iea-cadeias__tabela-matriz");
  tabelaRolagem.append(blocoFora, blocoMatriz);
  tabelaSecao.append(barraTabela, tabelaRolagem);

  if (opcoes.zonas === undefined) {
    raiz.append(resultados, tabelaSecao);
  } else {
    opcoes.zonas.resultados.replaceChildren(resultados);
    opcoes.zonas.tabela.replaceChildren(tabelaSecao);
  }
  container.replaceChildren(raiz);

  // --- Repintura -----------------------------------------------------------------------------------------
  const cenarioDoPainel = (): CenarioDoPainel | null => {
    if (store.contexto === null) return null;
    return opcoes.cenario ?? cenarioAtual();
  };

  /** As não atendidas que estão na tela agora (de uma cadeia ou de todas): o CSV exporta exatamente estas. */
  let foraNaTela: Upa[] = [];

  const escolherCadeia = (c: Cadeia | null): void => {
    atualizar({ cadeia: c });
    estado.textContent = c === null ? "Visão geral de todas as cadeias." : `Cadeia ${NOME_CADEIA[c]} selecionada.`;
  };

  const linhaDeRota = (s: SegmentoPorCadeia, i: number, rotulo: string): HTMLElement => {
    const li = el("li", "iea-cadeias__item");
    li.dataset["id"] = s.id;
    const txt = el("span", "iea-cadeias__texto", `${i + 1}. ${s.id} · ${s.municipios.join(", ")} · ${rotulo}`);
    const ver = botao("ver", "Ver", `Ver o trecho ${s.id} no mapa`);
    ver.addEventListener("click", () => {
      if (opcoes.aoSelecionar !== undefined) opcoes.aoSelecionar(s.id);
      else atualizar({ selecionado: s.id });
    });
    li.append(txt, ver);
    return li;
  };

  const pintarMatriz = (cenario: CenarioDoPainel): void => {
    const linhas = resumoPorMunicipioECadeia(cenario, store.limiarDistM);
    const porMunicipio = new Map<string, Map<Cadeia, (typeof linhas)[number]>>();
    for (const l of linhas) (porMunicipio.get(l.municipio) ?? porMunicipio.set(l.municipio, new Map()).get(l.municipio)!).set(l.cadeia, l);
    const t = el("table", "iea-grade__tabela iea-cadeias__tabela");
    t.dataset["campo"] = "matriz";
    t.createCaption().textContent = `Por município e cadeia: percentual de propriedades a mais de ${inteiro(store.limiarDistM)} m de uma rota. “—”: o município não tem propriedade da cadeia.`;
    const cab = t.createTHead().insertRow();
    const th0 = el("th", undefined, "Município");
    th0.scope = "col";
    cab.append(th0);
    for (const c of CADEIAS_ORDEM) {
      const th = el("th", `iea-grade__num${c === store.cadeia ? " iea-cadeias__col-ativa" : ""}`, NOME_CADEIA[c]);
      th.scope = "col";
      cab.append(th);
    }
    const corpo = t.createTBody();
    for (const [municipio, porCadeia] of porMunicipio) {
      const tr = corpo.insertRow();
      const th = el("th", undefined, municipio);
      th.scope = "row";
      tr.append(th);
      for (const c of CADEIAS_ORDEM) {
        const l = porCadeia.get(c)!;
        const td = el("td", `iea-grade__num${c === store.cadeia ? " iea-cadeias__col-ativa" : ""}`, textoPct(l.pct));
        td.dataset["cadeia"] = c;
        td.title = l.total === 0 ? "Sem propriedade desta cadeia" : `${inteiro(l.naoAtendidas)} de ${inteiro(l.total)} propriedades`;
        tr.append(td);
      }
    }
    blocoMatriz.replaceChildren(t);
  };

  const pintarTabelaFora = (lista: Upa[], nome: string | null): void => {
    foraNaTela = lista;
    botaoCsv.disabled = lista.length === 0;
    estadoCsv.textContent = "";
    const visiveis = lista.slice(0, LIMITE_LINHAS_CADEIAS);
    const de = nome === null ? "da regional" : `de ${nome}`;
    contagem.textContent =
      lista.length === 0
        ? `Nenhuma propriedade ${de} a mais de ${inteiro(store.limiarDistM)} m de uma rota.`
        : `${lista.length > visiveis.length ? `As ${inteiro(visiveis.length)} mais distantes, de ${inteiro(lista.length)}` : inteiro(lista.length)} propriedades ${de} fora do alcance, da mais distante para a mais próxima. O CSV traz todas.`;
    if (visiveis.length === 0) {
      blocoFora.replaceChildren();
      return;
    }
    const t = el("table", "iea-grade__tabela");
    t.dataset["campo"] = "nao-atendidas";
    const cab = t.createTHead().insertRow();
    const colunas: [string, boolean][] = [
      ["Propriedade", false],
      ["Município", false],
      ["Cadeia", false],
      ["Distância até a rota (m)", true],
      ["Valor da produção (R$/ano)", true],
    ];
    for (const [rotulo, numerica] of colunas) {
      const th = el("th", numerica ? "iea-grade__num" : undefined, rotulo);
      th.scope = "col";
      cab.append(th);
    }
    const corpo = t.createTBody();
    for (const u of visiveis) {
      const tr = corpo.insertRow();
      tr.dataset["upa"] = u.id;
      const td = (col: string, texto: string, numerica = false): HTMLTableCellElement => {
        const x = el("td", numerica ? "iea-grade__num" : undefined, texto);
        x.dataset["col"] = col;
        return x;
      };
      const th = el("th");
      th.scope = "row";
      const ver = el("button", "iea-grade__ir", u.id);
      ver.type = "button";
      ver.dataset["acao"] = "ver-upa";
      ver.setAttribute("aria-label", `Ver a propriedade ${u.id} no mapa`);
      ver.addEventListener("click", () => opcoes.aoDestacarUpa?.(u.id));
      th.append(ver);
      tr.append(th, td("municipio", u.municipio), td("cadeia", NOME_CADEIA[u.cadeia]), td("distancia", inteiro(u.distRotaM), true), td("valor", reais(u.valorProducaoRS), true));
    }
    blocoFora.replaceChildren(t);
  };

  /** A comparação entre as oito cadeias: quantas e quantos % estão fora; o nome de cada uma a escolhe. */
  const pintarComparacao = (cenario: CenarioDoPainel): Map<Cadeia, number> => {
    const limiar = store.limiarDistM;
    const totais = new Map<Cadeia, { total: number; fora: number }>(CADEIAS_ORDEM.map((c) => [c, { total: 0, fora: 0 }]));
    for (const u of cenario.upas) {
      const t = totais.get(u.cadeia);
      if (t === undefined) continue;
      t.total++;
      if (u.distRotaM > limiar) t.fora++;
    }
    const t = el("table", "iea-grade__tabela iea-cadeias__comparacao");
    t.dataset["campo"] = "comparacao";
    t.createCaption().textContent = `Fora do alcance (a mais de ${inteiro(limiar)} m de uma rota), por cadeia`;
    const cab = t.createTHead().insertRow();
    for (const [rotulo, num] of [
      ["Cadeia", false],
      ["Propriedades", true],
      ["Fora", true],
      ["% fora", true],
    ] as const) {
      const th = el("th", num ? "iea-grade__num" : undefined, rotulo);
      th.scope = "col";
      cab.append(th);
    }
    const corpo = t.createTBody();
    for (const c of CADEIAS_ORDEM) {
      const v = totais.get(c)!;
      const tr = corpo.insertRow();
      tr.dataset["cadeia"] = c;
      if (c === store.cadeia) tr.setAttribute("aria-current", "true");
      const th = el("th");
      th.scope = "row";
      const b = el("button", "iea-grade__ir", NOME_CADEIA[c]);
      b.type = "button";
      b.dataset["acao"] = "escolher-cadeia";
      b.dataset["cadeia"] = c;
      b.setAttribute("aria-pressed", String(c === store.cadeia));
      b.addEventListener("click", () => escolherCadeia(store.cadeia === c ? null : c));
      th.append(b);
      const td = (col: string, texto: string): HTMLTableCellElement => {
        const x = el("td", "iea-grade__num", texto);
        x.dataset["col"] = col;
        return x;
      };
      tr.append(th, td("total", inteiro(v.total)), td("fora", inteiro(v.fora)), td("pct", textoPct(v.total === 0 ? null : (100 * v.fora) / v.total)));
    }
    const dica = el("p", "iea-cadeias__nota", store.cadeia === null ? "Clique numa cadeia para ver a sequência de coleta e os trechos que a escoam." : "Clique na cadeia escolhida para voltar à visão geral.");
    comparacao.replaceChildren(el("h3", "iea-cadeias__subtitulo", "Comparação entre as cadeias"), t, dica);
    return new Map([...totais].map(([c, v]) => [c, v.fora]));
  };

  const pintar = (): void => {
    const cenario = cenarioDoPainel();
    const limiar = store.limiarDistM;
    const cadeia = store.cadeia;
    if (String(seletor.value ?? "") !== (cadeia ?? "")) seletor.value = cadeia ?? "";
    if (Number(slider.value) !== limiar) slider.value = String(limiar);
    const texto = textoDoLimiar(limiar);
    tooltip.textContent = texto;
    info.setAttribute("aria-label", `Regra do limiar de atendimento: ${texto}`);

    if (cenario === null || store.contexto === null) {
      vivo.textContent = "Aguardando o cenário…";
      resumo.replaceChildren();
      dicaLimiar.textContent = "";
      comparacao.replaceChildren();
      ranking.replaceChildren();
      sequencia.replaceChildren(el("p", "iea-cadeias__nota", "Aguardando o cenário…"));
      blocoFora.replaceChildren();
      blocoMatriz.replaceChildren(el("p", "iea-cadeias__nota", "Aguardando o cenário…"));
      contagem.textContent = "";
      botaoCsv.disabled = true;
      foraNaTela = [];
      mapa.enviar(null);
      return;
    }

    pintarMatriz(cenario);
    const foraPorCadeia = pintarComparacao(cenario);
    let maiorDistM = 0;
    for (const u of cenario.upas) if (u.distRotaM > maiorDistM) maiorDistM = u.distRotaM;
    dicaLimiar.textContent = limiar >= maiorDistM ? textoDoTeto(maiorDistM) : "";

    if (cadeia === null) {
      // Visão geral: contagens e reais somam entre cadeias; toneladas, não (R-VALOR).
      const todas = cenario.upas.filter((u) => u.distRotaM > limiar).sort(porDistancia);
      const pior = [...foraPorCadeia].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
      const pctTodas = cenario.upas.length === 0 ? null : (100 * todas.length) / cenario.upas.length;
      vivo.textContent = `${inteiro(todas.length)} de ${inteiro(cenario.upas.length)} propriedades (${textoPct(pctTodas)}) estão a mais de ${inteiro(limiar)} m de uma rota reconhecida${
        pior !== undefined && pior[1] > 0 ? `. A cadeia com mais propriedades fora do alcance é ${NOME_CADEIA[pior[0]]}: ${inteiro(pior[1])}` : ""
      }.`;
      resumo.replaceChildren();
      sequencia.replaceChildren(el("p", "iea-cadeias__nota", "A sequência de coleta é de uma cadeia: escolha uma na comparação acima."));
      ranking.replaceChildren();
      pintarTabelaFora(todas, null);
      mapa.enviar({ naoAtendidas: todas.map((u) => ({ id: u.id, centroide: u.centroide })), sequencia: [] });
      return;
    }

    const v = visaoDeCadeia(cenario, store.contexto, cadeia, limiar);
    const nome = NOME_CADEIA[cadeia];

    vivo.textContent =
      v.total === 0
        ? `Nenhuma propriedade de ${nome} no cenário.`
        : `${inteiro(v.naoAtendidas.length)} de ${inteiro(v.total)} propriedades de ${nome} (${textoPct(v.pct)}) estão a mais de ${inteiro(limiar)} m de uma rota reconhecida.`;

    const campo = (chave: string, rotulo: string, valor: string): void => {
      const dt = el("dt", undefined, rotulo);
      const dd = el("dd", undefined, valor);
      dd.dataset["campo"] = chave;
      resumo.append(dt, dd);
    };
    resumo.replaceChildren();
    campo("total", `Propriedades de ${nome}`, inteiro(v.total));
    campo("nao-atendidas", "Não atendidas", `${inteiro(v.naoAtendidas.length)} (${textoPct(v.pct)})`);
    campo("toneladas", `Produção de ${nome} (só desta cadeia)`, `${inteiro(v.toneladas)} t/ano`);
    campo("valor", "Valor da produção", `${reais(v.valorRS)}/ano`);

    const tituloRank = el("h3", "iea-cadeias__subtitulo", `Trechos por ${ROTULO_CAMINHO} (${nome})`);
    const listaRank = el("ol", "iea-cadeias__lista");
    listaRank.setAttribute("aria-label", `Os ${TAMANHO_LISTAS} trechos com mais ${ROTULO_CAMINHO}, ${nome}`);
    v.ranking.forEach((s, i) => listaRank.append(linhaDeRota(s, i, `${inteiro(s.nUpas)} no caminho · ${inteiro(s.producaoTAno ?? 0)} t/ano · ${reais(s.producaoValorRS)}/ano`)));
    const notaRank = el("p", "iea-cadeias__nota", "Informação secundária: o caminho até a sede é compartilhado, então trechos do mesmo tronco listam os mesmos produtores, e isso não é o número de pontos de coleta do trecho. Não some as linhas; a sequência de coleta acima conta cada produtor uma vez.");
    notaRank.dataset["campo"] = "nota-ranking";
    ranking.replaceChildren(tituloRank, ...(v.ranking.length === 0 ? [el("p", "iea-cadeias__nota", `Nenhuma rota atende propriedades de ${nome} a até ${inteiro(limiar)} m.`)] : [listaRank, notaRank]));

    const listaSeq = el("ol", "iea-cadeias__lista");
    listaSeq.setAttribute("aria-label", "Ordem de coleta, do primeiro ao último trecho");
    v.sequencia.forEach((p, i) => listaSeq.append(linhaDeRota(p.seg, i, `+${inteiro(p.novos)} ${p.novos === 1 ? "produtor novo" : "produtores novos"}`)));
    const total = el("p", "iea-cadeias__nota", `Estes ${inteiro(v.sequencia.length)} trechos alcançam ${inteiro(v.produtoresNaSequencia)} produtores distintos: cada produtor é contado uma vez, no primeiro trecho que o cobre.`);
    total.dataset["campo"] = "produtores-sequencia";
    sequencia.replaceChildren(...(v.sequencia.length === 0 ? [el("p", "iea-cadeias__nota", "Sem trecho para ordenar.")] : [listaSeq, total]));

    pintarTabelaFora(v.naoAtendidas, nome);
    mapa.enviar({
      naoAtendidas: v.naoAtendidas.map((u) => ({ id: u.id, centroide: u.centroide })),
      sequencia: v.sequencia.map((p) => ({ id: p.seg.id, paths: p.seg.paths })),
    });
  };

  // --- Eventos ---------------------------------------------------------------------------------------------
  seletor.addEventListener("change", () => {
    const v = seletor.value;
    escolherCadeia(ehCadeia(v) ? v : null);
  });
  slider.addEventListener("input", () => {
    const bruto = Number(slider.value);
    if (!Number.isFinite(bruto)) return;
    atualizar({ limiarDistM: limitarLimiar(bruto) });
  });
  botaoCsv.addEventListener("click", () => {
    if (foraNaTela.length === 0) return;
    const linhas = foraNaTela.map((u) => ({
      Propriedade: u.id,
      Município: u.municipio,
      Cadeia: NOME_CADEIA[u.cadeia],
      "Distância até a rota (m)": String(Math.round(u.distRotaM)),
      "Limiar usado (m)": String(store.limiarDistM),
      "Valor da produção (R$/ano)": u.valorProducaoRS.toLocaleString("pt-BR", { useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      "Base da produção": VINTAGE_LUPA,
    }));
    void import("../common/exportarCsv")
      .then(({ baixarCsv }) => {
        const hoje = new Date();
        const p = (n: number): string => String(n).padStart(2, "0");
        const nome = `nao-atendidas-${store.cadeia ?? "todas"}-${hoje.getFullYear()}-${p(hoje.getMonth() + 1)}-${p(hoje.getDate())}.csv`;
        baixarCsv(nome, paraCsv(linhas));
        estadoCsv.textContent = `Arquivo ${nome} gerado neste computador.`;
      })
      .catch((e: unknown) => {
        console.warn("[IEA] falha ao exportar as não atendidas", e);
        estadoCsv.textContent = "Não foi possível gerar o arquivo CSV.";
      });
  });

  pintar();

  let cadeiaVista = store.cadeia;
  let limiarVisto = store.limiarDistM;
  let segmentosVistos = store.segmentos;
  const cancelar = assinar((e) => {
    const mudou = e.cadeia !== cadeiaVista || e.limiarDistM !== limiarVisto || e.segmentos !== segmentosVistos;
    cadeiaVista = e.cadeia;
    limiarVisto = e.limiarDistM;
    segmentosVistos = e.segmentos;
    if (mudou) pintar();
  });
  desmontarAnterior = () => {
    cancelar();
    desligarTooltip();
    mapa.desligar();
  };
  return desmontarAnterior;
}
