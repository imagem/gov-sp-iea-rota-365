// Painel de clusters de porte (Bloco G, FR-071 a FR-078): onde se concentram os grandes players e, na leitura inversa
// (FR-075), as manchas de pequena produção. O agrupamento é o DBSCAN de `domain/clusters` sobre os centroides da classe
// escolhida; este painel só escolhe a classe, ajusta os parâmetros, lista e desenha.
//
// A PERGUNTA (H4): "propriedades com maior número de equipamentos, área de produção e área → clusters de grandes players
// para serviços especializados (assessoria, seguros, financiamento)". A página abre com a resposta (2026-11-21): os
// grandes players já agrupados, os totais em cartões e o perfil do MAIOR cluster aberto, sem clique nenhum.
//
// TRÊS ZONAS (orientação do Raul): porte, parâmetros, legenda e método à esquerda; resumo, cartões e perfil à direita;
// a tabela dos clusters, com o CSV, embaixo. Sem `zonas`, as três partes empilham no mesmo contêiner.
//
// Regras que este painel carrega:
//   FR-072  A legenda traz os cortes numéricos de porte E o rótulo textual (Grande/Média/Pequena).
//   FR-073  A lista traz id, nº de UPAs, área somada e centroide.
//   FR-076  O método de agrupamento é declarado na interface, permanente (C-7).
//   §3.8    Previa eps = 5 km e minPts = 8 para todos. NESTE CENÁRIO isso junta 921 dos 935 grandes produtores numa
//           mancha só, e a pequena produção também vira uma: a página "respondia" com um cluster do tamanho da
//           regional. Os portes têm densidades muito diferentes, então cada um tem o seu padrão (`PADRAO_POR_TIPO`),
//           medido no cenário: ~60 manchas de grandes, ~64 de pequenos. FR-077 continua permitindo ajustar.
//
// HTML custom (D-029): sem Calcite dentro do painel. Carregado por import() dinâmico (C-8).

import { agrupar, classePorte, contextoPorte, indicePorte, type ContextoPorte } from "../../domain/clusters";
import type { Cadeia, CenarioServido, Cluster, Ponto, Upa } from "../../domain/types";
import { cenarioAtual } from "../../data/repository";
import { criarAviso, criarSlider } from "../common/Controles";
import { mapaDaPagina } from "../common/mapaDaPagina";
import { definirVintageChip, TAG_VINTAGE_CHIP } from "../common/VintageChip";
import { NOME_CADEIA } from "./RotaCard";

export const TITULO_CLUSTERS = "Clusters de porte";
/** FR-076, C-7: o método, dito na interface, palavra por palavra. */
export const DECLARACAO_METODO = "agrupamento por densidade (DBSCAN) sobre centroides; Hot Spot Analysis do ArcGIS Pro em produção";

export const EPS_MIN_M = 1000;
export const EPS_MAX_M = 20000;
export const EPS_PASSO_M = 500;
export const MINPTS_MIN = 2;
export const MINPTS_MAX = 50;

/**
 * Os parâmetros com que cada porte abre. Medidos no cenário (seed padrão) sobre os imóveis reais do CAR (D-062): grandes,
 * 2,5 km e 5 vizinhos → 62 manchas, a maior com 59 propriedades, 890 das 1.243 agrupadas (a 3 km a classe percola e vira
 * UMA mancha de 817, 66% dela); pequenos, muito mais densos, 1 km e 8 vizinhos → 152 manchas, a maior com 1.375 (11%).
 * Trocar de porte volta ao padrão dele: um alcance bom para um é uma mancha única para o outro.
 */
export const PADRAO_POR_TIPO: Record<Cluster["tipo"], { epsM: number; minPts: number }> = {
  grande: { epsM: 2500, minPts: 5 },
  pequena: { epsM: 1000, minPts: 8 },
};

const inteiro = (n: number): string => Math.round(n).toLocaleString("pt-BR");
const casas1 = (n: number): string => n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const grau = (n: number): string => n.toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 });

type TipoCluster = Cluster["tipo"];
type CenarioDoPainel = Pick<CenarioServido, "upas">;

export interface DadosDoMapaClusters {
  tipo: TipoCluster;
  clusters: readonly { id: string; centroide: Ponto; nUpas: number; pontos: Ponto[] }[];
}

export interface OpcoesClusters {
  cenario?: CenarioDoPainel;
  aoFocar?: (centroide: Ponto) => void;
  aoAtualizarMapa?: (dados: DadosDoMapaClusters | null) => void;
  /** Os contêineres das zonas da direita e de baixo (`Shell.zonasDaPagina`). Sem eles, tudo empilha em `container`. */
  zonas?: { resultados: HTMLElement; tabela: HTMLElement };
}

/** CSV dos clusters (FR-078). */
export function csvDosClusters(clusters: readonly Cluster[]): string {
  const cab = "id;tipo;nUpas;areaTotalHa;areaProducaoHa;nEquipamentos;centroideLon;centroideLat;cadeiasPredominantes";
  const linhas = clusters.map((c) =>
    [c.id, c.tipo, String(c.nUpas), casas1(c.areaTotalHa), casas1(c.areaProducaoHa), String(c.nEquipamentos), grau(c.centroide[0]), grau(c.centroide[1]), c.cadeiasPredominantes.map((x: Cadeia) => NOME_CADEIA[x]).join("/")].join(";"),
  );
  return [cab, ...linhas].join("\r\n") + "\r\n";
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string, texto?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (classe !== undefined) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
};

interface Porte {
  grande: Upa[];
  pequena: Upa[];
  centroidePorId: Map<string, Ponto>;
}
const porteCache = new WeakMap<object, Porte>();
function porteDe(cenario: CenarioDoPainel): Porte {
  const feito = porteCache.get(cenario);
  if (feito !== undefined) return feito;
  const ctx: ContextoPorte = contextoPorte(cenario.upas);
  const grande: Upa[] = [];
  const pequena: Upa[] = [];
  const centroidePorId = new Map<string, Ponto>();
  for (const u of cenario.upas) {
    centroidePorId.set(u.id, u.centroide);
    const classe = classePorte(indicePorte(u, ctx));
    if (classe === "Grande") grande.push(u);
    else if (classe === "Pequena") pequena.push(u);
  }
  const p = { grande, pequena, centroidePorId };
  porteCache.set(cenario, p);
  return p;
}

const limitarEps = (v: number): number => Math.max(EPS_MIN_M, Math.round(v / EPS_PASSO_M) * EPS_PASSO_M);
const limitarMinPts = (v: number): number => Math.max(MINPTS_MIN, Math.round(v));
const cadeiasDe = (c: Cluster): string => c.cadeiasPredominantes.map((x: Cadeia) => NOME_CADEIA[x]).join(" · ");

let desmontarAnterior: (() => void) | undefined;

export function montarClustersPanel(container: HTMLElement, opcoes: OpcoesClusters = {}): () => void {
  desmontarAnterior?.();
  definirVintageChip();
  // O desenho só vai ao mapa com a página aberta (e volta quando ela reabre). Antes, os clusters ficavam desenhados
  // por baixo de todas as outras páginas.
  const mapa = mapaDaPagina<DadosDoMapaClusters>("clusters", opcoes.aoAtualizarMapa);

  let tipo: TipoCluster = "grande";
  let epsM = PADRAO_POR_TIPO.grande.epsM;
  let minPts = PADRAO_POR_TIPO.grande.minPts;
  /** O cluster aberto no perfil. `null` = ainda não escolhido: o painel abre o maior. */
  let selecionado: string | null = null;

  // --- À esquerda: porte, parâmetros, legenda e método -----------------------------------------------------
  const raiz = el("section", "iea-clusters");
  raiz.setAttribute("aria-label", TITULO_CLUSTERS);

  const intro = el(
    "p",
    "iea-clusters__nota",
    "Onde se concentram as propriedades de maior porte — mais área, mais área de produção, mais equipamentos. Cada mancha é um lugar natural para levar assessoria técnica, seguro rural e crédito. Na leitura inversa, a pequena produção mostra onde o apoio tem de chegar a muitos produtores pequenos.",
  );
  const chip = document.createElement(TAG_VINTAGE_CHIP);
  chip.classList.add("iea-chip-vintage");

  const legenda = el("ul", "iea-clusters__legenda");
  legenda.dataset["campo"] = "legenda";
  const faixa = (classe: string, texto: string): void => {
    const li = el("li", "iea-clusters__faixa", texto);
    li.dataset["faixa"] = classe;
    legenda.append(li);
  };
  faixa("Grande", "Grande: porte ≥ 0,70");
  faixa("Média", "Média: 0,35 – 0,69");
  faixa("Pequena", "Pequena: porte < 0,35");

  const toggle = el("div", "iea-clusters__alternancia");
  toggle.setAttribute("role", "group");
  toggle.setAttribute("aria-label", "Qual classe de porte agrupar");
  const criarOpcao = (acao: string, texto: string): HTMLButtonElement => {
    const b = el("button", "iea-clusters__opcao", texto);
    b.type = "button";
    b.dataset["acao"] = acao;
    b.setAttribute("role", "switch");
    return b;
  };
  const botaoGrande = criarOpcao("tipo-grande", "Grandes players");
  const botaoPequena = criarOpcao("tipo-pequena", "Pequena produção");
  toggle.append(botaoGrande, botaoPequena);

  const sliderEpsCfg = criarSlider({ campo: "eps", rotulo: "Alcance do agrupamento (eps, m)", min: EPS_MIN_M, max: EPS_MAX_M, passo: EPS_PASSO_M, valor: epsM, unidade: "m" });
  const sliderEps = sliderEpsCfg.input;
  const notaEps = el("p", "iea-clusters__nota");
  notaEps.dataset["campo"] = "nota-eps";
  const sliderMinPtsCfg = criarSlider({ campo: "minpts", rotulo: "Mínimo de vizinhos (minPts)", min: MINPTS_MIN, max: MINPTS_MAX, passo: 1, valor: minPts });
  const sliderMinPts = sliderMinPtsCfg.input;

  // Declaração de método (FR-076, C-7): permanente.
  const metodo = criarAviso({ tipo: "destaque", mensagem: `Método: ${DECLARACAO_METODO}.`, aberto: true });
  metodo.classList.add("iea-clusters__metodo");
  const metodoMsg = metodo.querySelector(".iea-aviso__mensagem")!;
  metodoMsg.setAttribute("data-campo", "metodo");

  const estado = el("p", "iea-clusters__estado");
  estado.setAttribute("role", "status");
  estado.setAttribute("aria-live", "polite");

  raiz.append(intro, chip, toggle, sliderEpsCfg.envelope, notaEps, sliderMinPtsCfg.envelope, legenda, metodo, estado);

  // --- À direita: resumo, cartões e o perfil do cluster ------------------------------------------------------
  const resultados = el("section", "iea-clusters iea-clusters__resultados");
  resultados.setAttribute("aria-label", `${TITULO_CLUSTERS}: resultado`);
  const resumo = el("p", "iea-clusters__resumo");
  resumo.setAttribute("role", "status");
  resumo.setAttribute("aria-live", "polite");
  resumo.dataset["campo"] = "resumo";
  const totais = el("div", "iea-clusters__totais");
  const ficha = el("div", "iea-clusters__ficha");
  ficha.dataset["campo"] = "ficha";
  resultados.append(resumo, totais, ficha);

  // --- Embaixo: a tabela dos clusters e o CSV ------------------------------------------------------------------
  const tabelaSecao = el("section", "iea-clusters iea-grade");
  tabelaSecao.setAttribute("aria-label", `${TITULO_CLUSTERS}: lista dos clusters`);
  const barraTabela = el("div", "iea-grade__ferramentas");
  const contagem = el("p", "iea-grade__contagem");
  contagem.dataset["campo"] = "contagem";
  const botaoCsv = el("button", "iea-botao iea-clusters__csv", "Exportar CSV");
  botaoCsv.type = "button";
  botaoCsv.dataset["acao"] = "csv";
  botaoCsv.setAttribute("aria-label", "Exportar os clusters em CSV");
  barraTabela.append(contagem, botaoCsv);
  const tabelaRolagem = el("div", "iea-grade__rolagem");
  tabelaSecao.append(barraTabela, tabelaRolagem);

  if (opcoes.zonas === undefined) {
    raiz.append(resultados, tabelaSecao);
  } else {
    opcoes.zonas.resultados.replaceChildren(resultados);
    opcoes.zonas.tabela.replaceChildren(tabelaSecao);
  }
  container.replaceChildren(raiz);

  const cenarioDoPainel = (): CenarioDoPainel | null => {
    try {
      return opcoes.cenario ?? cenarioAtual();
    } catch {
      return null;
    }
  };

  let clustersAtuais: Cluster[] = [];

  const pintarFicha = (): void => {
    const c = clustersAtuais.find((x) => x.id === selecionado);
    if (c === undefined) {
      ficha.replaceChildren(el("p", "iea-clusters__nota", clustersAtuais.length === 0 ? "" : "Escolha um cluster na tabela para ver o perfil agregado."));
      return;
    }
    const posicao = clustersAtuais.indexOf(c) + 1;
    const titulo = el("h3", "iea-clusters__subtitulo", `Cluster ${c.id}${posicao === 1 ? " · o maior" : ` · ${posicao}º em propriedades`}`);
    const dl = el("dl", "iea-campos");
    const campo = (rotulo: string, valor: string): void => {
      dl.append(el("dt", undefined, rotulo), el("dd", undefined, valor));
    };
    campo("Propriedades", inteiro(c.nUpas));
    campo("Área total somada", `${casas1(c.areaTotalHa)} ha`);
    campo("Área de produção somada", `${casas1(c.areaProducaoHa)} ha`);
    campo("Equipamentos (soma)", inteiro(c.nEquipamentos));
    campo("Centroide (lat, lon)", `${grau(c.centroide[1])}, ${grau(c.centroide[0])}`);
    const cadeias = el("p", "iea-clusters__cadeias", cadeiasDe(c));
    cadeias.dataset["campo"] = "cadeias";
    const rotuloCadeias = el("h4", "iea-clusters__subtitulo", "Cadeias predominantes");
    ficha.replaceChildren(titulo, dl, rotuloCadeias, cadeias);
  };

  const cartao = (chave: string, rotulo: string, valor: string, detalhe: string): HTMLElement => {
    const c = el("div", "iea-clusters__cartao");
    c.dataset["total"] = chave;
    c.append(el("span", "iea-clusters__cartao-rotulo", rotulo), el("strong", "iea-clusters__cartao-valor", valor), el("span", "iea-clusters__cartao-detalhe", detalhe));
    return c;
  };

  const marcarSelecionado = (): void => {
    for (const o of tabelaSecao.querySelectorAll<HTMLElement>("[data-cluster]")) {
      const atual = o.dataset["cluster"] === selecionado;
      if (atual) o.setAttribute("aria-current", "true");
      else o.removeAttribute("aria-current");
      o.querySelector("[data-acao='ver-cluster']")?.setAttribute("aria-pressed", String(atual));
    }
  };

  const pintarTabela = (): void => {
    if (clustersAtuais.length === 0) {
      tabelaRolagem.replaceChildren();
      return;
    }
    const t = el("table", "iea-grade__tabela");
    t.dataset["campo"] = "clusters";
    const cab = t.createTHead().insertRow();
    const colunas: [string, boolean][] = [
      ["Cluster", false],
      ["Propriedades", true],
      ["Área total (ha)", true],
      ["Área de produção (ha)", true],
      ["Equipamentos", true],
      ["Cadeias predominantes", false],
      ["Centro (lat, lon)", false],
    ];
    for (const [rotulo, numerica] of colunas) {
      const th = el("th", numerica ? "iea-grade__num" : undefined, rotulo);
      th.scope = "col";
      cab.append(th);
    }
    const corpo = t.createTBody();
    for (const c of clustersAtuais) {
      const tr = corpo.insertRow();
      tr.dataset["cluster"] = c.id;
      const td = (col: string, texto: string, numerica = false): HTMLTableCellElement => {
        const x = el("td", numerica ? "iea-grade__num" : undefined, texto);
        x.dataset["col"] = col;
        return x;
      };
      const th = el("th");
      th.scope = "row";
      const ver = el("button", "iea-grade__ir", c.id);
      ver.type = "button";
      ver.dataset["acao"] = "ver-cluster";
      ver.setAttribute("aria-label", `Ver o cluster ${c.id} no mapa e abrir o perfil`);
      ver.addEventListener("click", () => {
        selecionado = c.id;
        pintarFicha();
        marcarSelecionado();
        opcoes.aoFocar?.(c.centroide);
      });
      th.append(ver);
      tr.append(
        th,
        td("propriedades", inteiro(c.nUpas), true),
        td("area", casas1(c.areaTotalHa), true),
        td("area-producao", casas1(c.areaProducaoHa), true),
        td("equipamentos", inteiro(c.nEquipamentos), true),
        td("cadeias", cadeiasDe(c)),
        td("centro", `${grau(c.centroide[1])}, ${grau(c.centroide[0])}`),
      );
    }
    tabelaRolagem.replaceChildren(t);
    marcarSelecionado();
  };

  const pintar = (): void => {
    botaoGrande.setAttribute("aria-pressed", String(tipo === "grande"));
    botaoPequena.setAttribute("aria-pressed", String(tipo === "pequena"));
    botaoGrande.setAttribute("aria-checked", String(tipo === "grande"));
    botaoPequena.setAttribute("aria-checked", String(tipo === "pequena"));
    if (Number(sliderEps.value) !== epsM) sliderEps.value = String(epsM);
    if (Number(sliderMinPts.value) !== minPts) sliderMinPts.value = String(minPts);
    notaEps.textContent = `eps = ${casas1(epsM / 1000)} km · minPts = ${inteiro(minPts)}: uma mancha é um grupo de ao menos ${inteiro(minPts)} propriedades a até ${casas1(epsM / 1000)} km umas das outras.`;

    const cenario = cenarioDoPainel();
    const rotuloTipo = tipo === "grande" ? "grandes players" : "pequena produção";
    if (cenario === null) {
      clustersAtuais = [];
      resumo.textContent = "Aguardando o cenário…";
      totais.replaceChildren();
      contagem.textContent = "";
      tabelaRolagem.replaceChildren();
      botaoCsv.disabled = true;
      selecionado = null;
      pintarFicha();
      mapa.enviar(null);
      return;
    }

    const porte = porteDe(cenario);
    const upas = tipo === "grande" ? porte.grande : porte.pequena;
    clustersAtuais = agrupar(upas, epsM, minPts, tipo).sort((a, b) => b.nUpas - a.nUpas || (a.id < b.id ? -1 : 1));
    // O perfil sempre mostra algum cluster: o escolhido, se ainda existe; senão o maior.
    if (selecionado === null || !clustersAtuais.some((c) => c.id === selecionado)) selecionado = clustersAtuais[0]?.id ?? null;

    let agrupadas = 0;
    let area = 0;
    let equip = 0;
    for (const c of clustersAtuais) {
      agrupadas += c.nUpas;
      area += c.areaTotalHa;
      equip += c.nEquipamentos;
    }
    resumo.textContent =
      clustersAtuais.length === 0
        ? `Nenhum cluster de ${rotuloTipo} com estes parâmetros: nenhuma mancha tem ao menos ${inteiro(minPts)} propriedades a até ${casas1(epsM / 1000)} km umas das outras.`
        : `${inteiro(clustersAtuais.length)} ${clustersAtuais.length === 1 ? "cluster" : "clusters"} de ${rotuloTipo}, agrupando ${inteiro(agrupadas)} de ${inteiro(upas.length)} propriedades da classe.`;
    totais.replaceChildren(
      ...(clustersAtuais.length === 0
        ? []
        : [
            cartao("clusters", "Clusters", inteiro(clustersAtuais.length), rotuloTipo),
            cartao("propriedades", "Propriedades agrupadas", inteiro(agrupadas), `de ${inteiro(upas.length)} da classe`),
            cartao("area", "Área total somada", `${inteiro(area)} ha`, "nos clusters"),
            cartao("equipamentos", "Equipamentos", inteiro(equip), "somados nos clusters"),
          ]),
    );
    contagem.textContent =
      clustersAtuais.length === 0 ? "Nenhum cluster para listar." : `${inteiro(clustersAtuais.length)} ${clustersAtuais.length === 1 ? "cluster" : "clusters"}, do maior para o menor em propriedades. Clique no nome para abrir o perfil e centralizar o mapa.`;
    botaoCsv.disabled = clustersAtuais.length === 0;
    pintarTabela();
    pintarFicha();

    mapa.enviar({
      tipo,
      clusters: clustersAtuais.map((c) => ({ id: c.id, centroide: c.centroide, nUpas: c.nUpas, pontos: c.upaIds.map((id: string) => porte.centroidePorId.get(id)!).filter((p): p is Ponto => p !== undefined) })),
    });
  };

  const trocarTipo = (t: TipoCluster): void => {
    if (tipo === t) return;
    tipo = t;
    epsM = PADRAO_POR_TIPO[t].epsM;
    minPts = PADRAO_POR_TIPO[t].minPts;
    selecionado = null;
    estado.textContent = `${t === "grande" ? "Agrupando os grandes players" : "Agrupando a pequena produção"}, com o alcance e o mínimo de vizinhos padrão desse porte.`;
    pintar();
  };
  botaoGrande.addEventListener("click", () => trocarTipo("grande"));
  botaoPequena.addEventListener("click", () => trocarTipo("pequena"));
  sliderEps.addEventListener("input", () => {
    const bruto = Number(sliderEps.value);
    if (!Number.isFinite(bruto)) return;
    epsM = limitarEps(bruto);
    pintar();
  });
  sliderMinPts.addEventListener("input", () => {
    const bruto = Number(sliderMinPts.value);
    if (!Number.isFinite(bruto)) return;
    minPts = limitarMinPts(bruto);
    pintar();
  });
  botaoCsv.addEventListener("click", () => {
    if (clustersAtuais.length === 0) return;
    void import("../common/exportarCsv").then(({ baixarCsv }) => {
      const hoje = new Date();
      const p = (n: number): string => String(n).padStart(2, "0");
      baixarCsv(`clusters-${tipo}-${hoje.getFullYear()}-${p(hoje.getMonth() + 1)}-${p(hoje.getDate())}.csv`, csvDosClusters(clustersAtuais));
    });
  });

  pintar();

  desmontarAnterior = () => {
    mapa.desligar();
  };
  return desmontarAnterior;
}
