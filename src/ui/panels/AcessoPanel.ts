// Painel de cobertura de serviços públicos (FR-061 a FR-070): Pergunta 3 do cliente. Mostra quais propriedades de um
// município estão longe, em tempo de deslocamento, da sede urbana, onde ficam os serviços de saúde e segurança.
//
// Regras que este painel carrega:
//   C-7 / FR-066  O aviso de aproximação é permanente e não fecha.
//   FR-065        A tabela de velocidades está na tela, não em dica.
//   Inalcançável  Classe própria. Some da tela quando não há nenhuma; aparece com contagem e símbolo quando há.
//   C-2           O chip da base LUPA está sempre no painel.
//
// A PERGUNTA (H3): "propriedades dentro de um raio de X minutos do centro urbano de um município Y → cobertura de
// serviços públicos". A página abre com a resposta (2026-11-21): sem município escolhido, mostra a VISÃO REGIONAL — cada
// propriedade medida até a sede do PRÓPRIO município, todas no mapa, a contagem da regional, a tabela dos 24 da pior
// cobertura para a melhor e o município de menor cobertura nomeado. Escolher um município aprofunda (captação, faixas).
// Nada disso escreve na store: a visão regional é o estado "nenhum município", não um município escolhido por nós.
//
// TRÊS ZONAS (orientação do Raul): município, escopo, modo, tempo e velocidades à esquerda; contagem, legenda e resumo à
// direita; a tabela por município embaixo. Sem `zonas`, as três partes empilham no mesmo contêiner.
//
// HTML custom (D-029): sem Calcite dentro do painel.

import { SIMBOLO_ACESSO, type CategoriaAcesso } from "../../config/acessoSimbologia";
import { VELOCIDADE_ACESSO_KMH, VELOCIDADE_KMH } from "../../config/app.config";
import { MUNICIPIOS } from "../../config/municipios";
import { FAIXAS, classificarTempos, noDaSede, separarPorLimiar, temposAteOrigem } from "../../domain/acessibilidade";
import { DECLIVIDADE_SATURA_PCT, PENALIDADE_RELEVO_MAX, construirGrafo, type Grafo } from "../../domain/graph";
import type { CenarioServido, Faixa, Ponto, Upa } from "../../domain/types";
import { cenarioAtual } from "../../data/repository";
import { assinar, atualizar, store } from "../../state/store";
import { criarAviso, criarSelect, criarSlider } from "../common/Controles";
import { mapaDaPagina } from "../common/mapaDaPagina";
import { definirVintageChip, TAG_VINTAGE_CHIP } from "../common/VintageChip";

export const TITULO_ACESSO = "Cobertura de serviços";
/** Aviso permanente (FR-066, C-7): o texto é exigido literalmente. */
export const AVISO_APROXIMACAO = "aproximação sobre o grafo de rotas; service area real exige ArcGIS Network Analyst";
export const TEMPO_MIN = 5;
export const TEMPO_MAX = 120;
export const PASSO_TEMPO = 5;

export type ModoAcesso = "limiar" | "faixas";
export type EscopoAcesso = "captacao" | "proprio";

export interface DadosDoMapaAcesso {
  modo: ModoAcesso;
  escopo: EscopoAcesso;
  sede: Ponto | null;
  upas: readonly { id: string; centroide: Ponto; categoria: CategoriaAcesso }[];
}

type CenarioDoPainel = Pick<CenarioServido, "upas" | "segmentos" | "nos" | "municipios">;

export interface OpcoesAcesso {
  cenario?: CenarioDoPainel;
  aoAtualizarMapa?: (dados: DadosDoMapaAcesso | null) => void;
  /** Os contêineres das zonas da direita e de baixo (`Shell.zonasDaPagina`). Sem eles, tudo empilha em `container`. */
  zonas?: { resultados: HTMLElement; tabela: HTMLElement };
}

interface Medida {
  upas: Upa[];
  tempos: number[];
  sede: Ponto | null;
}
interface Contexto {
  g: Grafo;
  upas: Upa[];
  sedes: Map<string, Ponto>;
  porMunicipio: Map<string, Medida>;
}
const contextos = new WeakMap<object, Contexto>();

function contextoDe(cenario: CenarioDoPainel): Contexto {
  const feito = contextos.get(cenario);
  if (feito !== undefined) return feito;
  const ctx: Contexto = {
    g: construirGrafo(cenario.segmentos, cenario.nos),
    upas: cenario.upas as Upa[],
    sedes: new Map(cenario.municipios.map((m) => [m.nome, m.sedeCoord])),
    porMunicipio: new Map(),
  };
  contextos.set(cenario, ctx);
  return ctx;
}

function medidaDe(ctx: Contexto, nome: string): Medida | undefined {
  const feita = ctx.porMunicipio.get(nome);
  if (feita !== undefined) return feita;
  const sedeCoord = ctx.sedes.get(nome);
  if (sedeCoord === undefined) return undefined;
  const sede = noDaSede(ctx.g, nome);
  const tempos = sede === null ? ctx.upas.map(() => Number.POSITIVE_INFINITY) : temposAteOrigem(ctx.g, ctx.upas, sede);
  const medida = { upas: ctx.upas, tempos, sede: sedeCoord };
  ctx.porMunicipio.set(nome, medida);
  return medida;
}

function recorte(med: Medida, nome: string, escopo: EscopoAcesso): { upas: Upa[]; tempos: number[] } {
  if (escopo === "captacao") return { upas: med.upas, tempos: med.tempos };
  const upas: Upa[] = [];
  const tempos: number[] = [];
  med.upas.forEach((u, i) => {
    if (u.municipio === nome) {
      upas.push(u);
      tempos.push(med.tempos[i]!);
    }
  });
  return { upas, tempos };
}

const inteiro = (n: number): string => n.toLocaleString("pt-BR");
const plural = (n: number, um: string, varios: string): string => `${inteiro(n)} ${n === 1 ? um : varios}`;
const rotuloFaixa = (f: Faixa): string => (f === "Inalcançável" ? "Inalcançável (sem caminho até a sede)" : `${f} min`);

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string, texto?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (classe !== undefined) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
};

const limitarTempo = (v: number): number => Math.min(TEMPO_MAX, Math.max(TEMPO_MIN, Math.round(v / PASSO_TEMPO) * PASSO_TEMPO));

function marca(categoria: CategoriaAcesso): HTMLElement {
  const s = SIMBOLO_ACESSO[categoria];
  const m = el("span", `iea-acesso__marca iea-acesso__marca--${s.forma}`);
  m.style.setProperty("--iea-acesso-cor", s.cor);
  m.setAttribute("aria-hidden", "true");
  if (s.forma === "cruz") m.textContent = "✕";
  return m;
}

const rotuloBotao = (acao: string, texto: string): HTMLButtonElement => {
  const b = el("button", "iea-botao", texto);
  b.type = "button";
  b.dataset["acao"] = acao;
  return b;
};

let desmontarAnterior: (() => void) | undefined;

export function montarAcessoPanel(container: HTMLElement, opcoes: OpcoesAcesso = {}): () => void {
  desmontarAnterior?.();
  definirVintageChip();
  // O desenho só vai ao mapa com a página aberta (e volta quando ela reabre).
  const mapa = mapaDaPagina<DadosDoMapaAcesso>("acesso", opcoes.aoAtualizarMapa);
  let modo: ModoAcesso = "limiar";
  let escopo: EscopoAcesso = "captacao";

  const raiz = el("section", "iea-acesso");
  raiz.setAttribute("aria-label", TITULO_ACESSO);

  // --- Controles (montados uma vez) ---------------------------------------------------------------------
  const intro = el(
    "p",
    "iea-acesso__nota",
    "Quais propriedades estão mais longe, em tempo de deslocamento, dos serviços de saúde e segurança. A sede urbana do município é o ponto de partida desses serviços.",
  );
  const chip = document.createElement(TAG_VINTAGE_CHIP);
  chip.classList.add("iea-chip-vintage");

  const aviso = criarAviso({ tipo: "aviso", titulo: "Tempo aproximado", mensagem: AVISO_APROXIMACAO, aberto: true });
  aviso.classList.add("iea-acesso__aviso");
  aviso.dataset["campo"] = "aviso-aproximacao";

  const seletorCfg = criarSelect({
    campo: "municipio",
    rotulo: "Município",
    opcoes: [{ valor: "", rotulo: "Todos — cada um até a própria sede" }, ...MUNICIPIOS.map((m) => ({ valor: m.nome, rotulo: m.nome }))],
  });
  const seletor = seletorCfg.select;

  const sliderCfg = criarSlider({
    campo: "tempo",
    rotulo: "Tempo máximo de deslocamento até a sede (min)",
    min: TEMPO_MIN,
    max: TEMPO_MAX,
    passo: PASSO_TEMPO,
    valor: store.tempoLimiteMin,
    unidade: "min",
  });
  const slider = sliderCfg.input;

  const alternancia = el("div", "iea-acesso__alternancia");
  alternancia.setAttribute("role", "group");
  alternancia.setAttribute("aria-label", "Como mostrar no mapa");
  const botaoLimiar = rotuloBotao("modo-limiar", "Dentro ou fora do tempo");
  const botaoFaixas = rotuloBotao("modo-faixas", "Faixas de tempo");
  alternancia.append(botaoLimiar, botaoFaixas);

  const escopoBotoes = el("div", "iea-acesso__alternancia");
  escopoBotoes.setAttribute("role", "group");
  escopoBotoes.setAttribute("aria-label", "Quais propriedades contar");
  const botaoCaptacao = rotuloBotao("escopo-captacao", "Área de captação (todos os municípios)");
  const botaoProprio = rotuloBotao("escopo-proprio", "Só o próprio município");
  escopoBotoes.append(botaoCaptacao, botaoProprio);
  const escopoTexto = el("p", "iea-acesso__escopo");
  escopoTexto.dataset["campo"] = "escopo-texto";

  const contador = el("p", "iea-acesso__contador");
  contador.setAttribute("role", "status");
  contador.setAttribute("aria-live", "polite");
  contador.setAttribute("aria-atomic", "true");
  contador.dataset["campo"] = "contador";
  const resumo = el("p", "iea-acesso__nota");
  resumo.dataset["campo"] = "resumo";
  const deOutros = el("p", "iea-acesso__nota");
  deOutros.dataset["campo"] = "de-outros";
  const legenda = el("ul", "iea-acesso__legenda");
  legenda.dataset["campo"] = "legenda";
  const distante = el("p", "iea-acesso__nota");
  distante.dataset["campo"] = "mais-distante";
  const pior = el("p", "iea-acesso__pior");
  pior.dataset["campo"] = "pior";

  const velocidades = el("table", "iea-acesso__tabela");
  velocidades.dataset["campo"] = "velocidades";
  velocidades.createCaption().textContent = "Velocidade média usada no tempo de deslocamento";
  const cabV = velocidades.createTHead().insertRow();
  for (const t of ["Trecho", "Velocidade"]) {
    const th = el("th", undefined, t);
    th.scope = "col";
    cabV.append(th);
  }
  const corpoV = velocidades.createTBody();
  const linhaV = (nome: string, kmh: number): void => {
    const tr = corpoV.insertRow();
    const th = el("th", undefined, nome);
    th.scope = "row";
    tr.append(th, el("td", undefined, `${inteiro(kmh)} km/h`));
  };
  for (const [classe, kmh] of Object.entries(VELOCIDADE_KMH)) linhaV(classe, kmh);
  linhaV("Da propriedade até a via (a pé ou de moto)", VELOCIDADE_ACESSO_KMH);
  const fatorMax = 1 + PENALIDADE_RELEVO_MAX;
  const notaVelocidades = el(
    "p",
    "iea-acesso__nota",
    `Relevo: o tempo de cada trecho é multiplicado por 1 + ${PENALIDADE_RELEVO_MAX.toLocaleString("pt-BR")} × (declividade, limitada a ${DECLIVIDADE_SATURA_PCT}%) ÷ ${DECLIVIDADE_SATURA_PCT}%. Vai de ×1 num trecho plano a ×${fatorMax.toLocaleString("pt-BR")} com ${DECLIVIDADE_SATURA_PCT}% ou mais de declividade.`,
  );
  notaVelocidades.dataset["campo"] = "fator-relevo";

  const estado = el("p", "iea-acesso__estado");
  estado.setAttribute("role", "status");
  estado.setAttribute("aria-live", "polite");

  raiz.append(intro, chip, seletorCfg.envelope, escopoBotoes, alternancia, sliderCfg.envelope, aviso, el("h3", "iea-acesso__subtitulo", "Velocidades usadas"), velocidades, notaVelocidades, estado);

  // --- À direita: a contagem, a legenda e o resumo -------------------------------------------------------------
  const resultados = el("section", "iea-acesso iea-acesso__resultados");
  resultados.setAttribute("aria-label", `${TITULO_ACESSO}: resultado`);
  resultados.append(escopoTexto, contador, legenda, resumo, pior, deOutros, distante);

  // --- Embaixo: a tabela por município ---------------------------------------------------------------------------
  const secaoTabela = el("section", "iea-acesso iea-grade");
  secaoTabela.setAttribute("aria-label", `${TITULO_ACESSO}: tabela por município`);

  if (opcoes.zonas === undefined) {
    raiz.append(resultados, secaoTabela);
  } else {
    opcoes.zonas.resultados.replaceChildren(resultados);
    opcoes.zonas.tabela.replaceChildren(secaoTabela);
  }
  container.replaceChildren(raiz);

  // --- Repintura -----------------------------------------------------------------------------------------
  const cenarioDoPainel = (): CenarioDoPainel | null => {
    if (store.contexto === null) return null;
    return opcoes.cenario ?? cenarioAtual();
  };

  interface LinhaTabela {
    nome: string;
    total: number;
    dentro: number;
    fora: number;
    inalc: number;
  }
  const desenharTabela = (titulo: string, legendaTabela: string, primeiraColuna: string, colunasNumericas: [string, string][], linhas: LinhaTabela[], celulas: (l: LinhaTabela) => Record<string, string>): void => {
    const haInalcanc = linhas.some((l) => l.inalc > 0);
    const t = el("table", "iea-grade__tabela");
    t.createCaption().textContent = legendaTabela;
    const cab = t.createTHead().insertRow();
    const cols: [string, string | null][] = [[primeiraColuna, null], ...colunasNumericas];
    if (haInalcanc) cols.splice(cols.length - 1, 0, ["Inalcançáveis", "inalcancaveis"]);
    for (const [nome, chave] of cols) {
      const th = el("th", chave === null ? undefined : "iea-grade__num", nome);
      th.scope = "col";
      if (chave !== null) th.dataset["coluna"] = chave;
      cab.append(th);
    }
    const corpo = t.createTBody();
    for (const l of linhas) {
      const tr = corpo.insertRow();
      tr.dataset["municipio"] = l.nome;
      if (l.nome === store.municipioFoco) tr.setAttribute("aria-current", "true");
      const th = el("th");
      th.scope = "row";
      const b = rotuloBotao("escolher-municipio", l.nome);
      b.className = "iea-grade__ir iea-acesso__nome";
      b.addEventListener("click", () => escolher(l.nome));
      th.append(b);
      tr.append(th);
      const valores: Record<string, string> = { ...celulas(l), ...(haInalcanc ? { inalcancaveis: inteiro(l.inalc) } : {}) };
      for (const [, chave] of cols.slice(1)) {
        const td = el("td", "iea-grade__num", valores[chave!]);
        td.dataset["coluna"] = chave!;
        tr.append(td);
      }
    }
    const rolagem = el("div", "iea-grade__rolagem");
    rolagem.tabIndex = 0;
    rolagem.setAttribute("role", "region");
    rolagem.setAttribute("aria-label", titulo);
    rolagem.append(t);
    const barra = el("div", "iea-grade__ferramentas");
    const h = el("h3", "iea-grade__contagem iea-acesso__titulo-tabela", titulo);
    h.dataset["campo"] = "tabela-titulo";
    barra.append(h);
    secaoTabela.replaceChildren(barra, rolagem);
  };
  /** As 24 linhas da cobertura de cada município até a própria sede, da pior para a melhor (empate: nome). */
  const coberturaPorMunicipio = (ctx: Contexto, limite: number): LinhaTabela[] =>
    MUNICIPIOS.map((m) => {
      const r = recorte(medidaDe(ctx, m.nome)!, m.nome, "proprio");
      const s = separarPorLimiar(r.upas, r.tempos, limite);
      return { nome: m.nome, total: r.upas.length, dentro: s.dentro.length, fora: s.fora.length, inalc: s.inalcancaveis.length };
    }).sort((a, b) => a.dentro / Math.max(1, a.total) - b.dentro / Math.max(1, b.total) || (a.nome < b.nome ? -1 : 1));

  const pct = (parte: number, todo: number): string => (todo === 0 ? "—" : `${((100 * parte) / todo).toLocaleString("pt-BR", { maximumFractionDigits: 0 })}%`);

  const pintarTabela = (ctx: Contexto | null): void => {
    if (ctx === null) {
      secaoTabela.replaceChildren(el("p", "iea-grade__contagem", "Aguardando o cenário…"));
      return;
    }
    const limite = store.tempoLimiteMin;
    const municipio = store.municipioFoco;
    const med = municipio === null ? undefined : medidaDe(ctx, municipio);
    if (escopo === "captacao" && municipio !== null && med !== undefined) {
      const porOrigem = new Map<string, LinhaTabela>(MUNICIPIOS.map((m) => [m.nome, { nome: m.nome, total: 0, dentro: 0, fora: 0, inalc: 0 }]));
      med.upas.forEach((u, i) => {
        const l = porOrigem.get(u.municipio);
        if (l === undefined) return;
        const t = med.tempos[i]!;
        l.total++;
        if (!Number.isFinite(t)) l.inalc++;
        else if (t <= limite) l.dentro++;
        else l.fora++;
      });
      const linhas = [...porOrigem.values()].filter((l) => l.dentro > 0 || l.nome === municipio).sort((a, b) => b.dentro - a.dentro || (a.nome < b.nome ? -1 : 1));
      desenharTabela(
        `De onde vêm as propriedades que a sede de ${municipio} alcança`,
        `Propriedades a até ${inteiro(limite)} min da sede de ${municipio}, por município de origem. Só aparecem municípios com alguma propriedade ao alcance.`,
        "Município de origem",
        [["Propriedades do município", "total"], ["Ao alcance", "dentro"], ["% delas", "pct"]],
        linhas,
        (l) => ({ total: inteiro(l.total), dentro: inteiro(l.dentro), pct: pct(l.dentro, l.total) }),
      );
      return;
    }
    const linhas = coberturaPorMunicipio(ctx, limite);
    desenharTabela(
      "Cobertura por município, da pior para a melhor (cada um até a própria sede)",
      `Propriedades de cada município a até ${inteiro(limite)} min da sede do PRÓPRIO município, da menor cobertura para a maior. Escolha um município pelo nome.`,
      "Município",
      [["Propriedades", "total"], ["Dentro", "dentro"], ["Fora", "fora"], ["% dentro", "pct"]],
      linhas,
      (l) => ({ total: inteiro(l.total), dentro: inteiro(l.dentro), fora: inteiro(l.fora), pct: pct(l.dentro, l.total) }),
    );
  };

  const item = (categoria: CategoriaAcesso, rotulo: string, n: number, atributo: "categoria" | "faixa"): HTMLElement => {
    const li = el("li", "iea-acesso__item");
    li.dataset[atributo] = categoria;
    const num = el("strong", undefined, inteiro(n));
    num.dataset["n"] = "";
    li.append(marca(categoria), el("span", "iea-acesso__rotulo", rotulo), num);
    return li;
  };

  const pintar = (): void => {
    const cenario = cenarioDoPainel();
    const tempo = store.tempoLimiteMin;
    const municipio = store.municipioFoco;
    if (String(seletor.value ?? "") !== (municipio ?? "")) seletor.value = municipio ?? "";
    if (Number(slider.value) !== tempo) slider.value = String(tempo);
    slider.toggleAttribute("disabled", modo === "faixas");
    botaoLimiar.setAttribute("aria-pressed", String(modo === "limiar"));
    botaoFaixas.setAttribute("aria-pressed", String(modo === "faixas"));

    botaoCaptacao.setAttribute("aria-pressed", String(escopo === "captacao"));
    botaoProprio.setAttribute("aria-pressed", String(escopo === "proprio"));

    const ctx = cenario === null ? null : contextoDe(cenario);
    pintarTabela(ctx);

    escopoBotoes.hidden = municipio === null;
    const med = ctx === null || municipio === null ? undefined : medidaDe(ctx, municipio);
    if (ctx === null) {
      contador.textContent = "Aguardando o cenário…";
      escopoTexto.textContent = "";
      resumo.textContent = "";
      pior.textContent = "";
      deOutros.textContent = "";
      legenda.replaceChildren();
      distante.textContent = "";
      mapa.enviar(null);
      return;
    }
    if (municipio === null || med === undefined) {
      pintarRegional(ctx);
      return;
    }
    pior.textContent = "";

    const { upas, tempos } = recorte(med, municipio, escopo);
    const total = upas.length;
    escopoTexto.textContent =
      escopo === "captacao"
        ? `Mostrando a área de captação da sede de ${municipio}: todas as propriedades do mapa, de qualquer município, dentro do tempo até essa sede.`
        : `Mostrando só as propriedades do próprio município de ${municipio}, dentro do tempo até a sede de ${municipio}.`;
    const de = escopo === "captacao" ? `${inteiro(total)} propriedades no mapa` : `${inteiro(total)} propriedades de ${municipio}`;
    let categorias: CategoriaAcesso[];
    if (modo === "limiar") {
      const r = separarPorLimiar(upas, tempos, tempo);
      const partes = [`${inteiro(r.dentro.length)} dentro`, `${inteiro(r.fora.length)} fora`];
      if (r.inalcancaveis.length > 0) partes.push(plural(r.inalcancaveis.length, "inalcançável", "inalcançáveis"));
      contador.textContent = partes.join(" · ");
      resumo.textContent = `${de}. Dentro: a até ${inteiro(tempo)} min da sede de ${municipio}.`;
      const outros = r.dentro.filter((u) => u.municipio !== municipio).length;
      deOutros.textContent = escopo === "captacao" ? `Das que estão dentro, ${inteiro(outros)} são de outros municípios.` : "";
      const itens = [item("dentro", `Dentro de ${inteiro(tempo)} min`, r.dentro.length, "categoria"), item("fora", `Fora de ${inteiro(tempo)} min`, r.fora.length, "categoria")];
      if (r.inalcancaveis.length > 0) itens.push(item("Inalcançável", rotuloFaixa("Inalcançável"), r.inalcancaveis.length, "categoria"));
      legenda.replaceChildren(...itens);
      const dentro = new Set(r.dentro);
      const fora = new Set(r.fora);
      categorias = upas.map((u) => (dentro.has(u) ? "dentro" : fora.has(u) ? "fora" : "Inalcançável"));
    } else {
      const porFaixa = classificarTempos(upas, tempos);
      contador.textContent = `${inteiro(total)} propriedades por faixa de tempo até a sede`;
      resumo.textContent = `${de}, por tempo de deslocamento até a sede de ${municipio}.`;
      deOutros.textContent = "";
      legenda.replaceChildren(...FAIXAS.filter((f) => f !== "Inalcançável" || porFaixa.get(f)!.length > 0).map((f) => item(f, rotuloFaixa(f), porFaixa.get(f)!.length, "faixa")));
      const faixaDe = new Map<Upa, Faixa>();
      for (const [f, lista] of porFaixa) for (const u of lista) faixaDe.set(u, f);
      categorias = upas.map((u) => faixaDe.get(u)!);
    }

    let maior = -1;
    let quem: Upa | undefined;
    upas.forEach((u, i) => {
      const t = tempos[i]!;
      if (Number.isFinite(t) && t > maior) {
        maior = t;
        quem = u;
      }
    });
    distante.textContent = quem === undefined ? "" : `Propriedade mais distante com acesso: pelo menos ${inteiro(Math.floor(maior))} min da sede (${quem.id}).`;

    mapa.enviar({
      modo,
      escopo,
      sede: med.sede,
      upas: upas.map((u, i) => ({ id: u.id, centroide: u.centroide, categoria: categorias[i]! })),
    });
  };

  /**
   * A visão regional: cada propriedade até a sede do PRÓPRIO município, as 24 juntas. É a resposta antes de qualquer
   * escolha — quantas estão a até X min dos serviços, e onde a cobertura é pior.
   */
  function pintarRegional(ctx: Contexto): void {
    const tempo = store.tempoLimiteMin;
    const upas: Upa[] = [];
    const tempos: number[] = [];
    for (const m of MUNICIPIOS) {
      const r = recorte(medidaDe(ctx, m.nome)!, m.nome, "proprio");
      upas.push(...r.upas);
      tempos.push(...r.tempos);
    }
    escopoTexto.textContent = "Mostrando a regional inteira: cada propriedade medida até a sede do próprio município. Escolha um município para ver a área de captação da sede dele.";
    deOutros.textContent = modo === "limiar" ? "No mapa aparecem só as que ficam fora do tempo e as inalcançáveis; as que estão dentro entram só na contagem." : "";
    let categorias: CategoriaAcesso[];
    if (modo === "limiar") {
      const r = separarPorLimiar(upas, tempos, tempo);
      const partes = [`${inteiro(r.dentro.length)} dentro`, `${inteiro(r.fora.length)} fora`];
      if (r.inalcancaveis.length > 0) partes.push(plural(r.inalcancaveis.length, "inalcançável", "inalcançáveis"));
      contador.textContent = partes.join(" · ");
      resumo.textContent = `${inteiro(upas.length)} propriedades da regional. Dentro: a até ${inteiro(tempo)} min da sede do próprio município, onde ficam os serviços de saúde e segurança.`;
      const itens = [item("dentro", `Dentro de ${inteiro(tempo)} min`, r.dentro.length, "categoria"), item("fora", `Fora de ${inteiro(tempo)} min`, r.fora.length, "categoria")];
      if (r.inalcancaveis.length > 0) itens.push(item("Inalcançável", rotuloFaixa("Inalcançável"), r.inalcancaveis.length, "categoria"));
      legenda.replaceChildren(...itens);
      const dentro = new Set(r.dentro);
      const fora = new Set(r.fora);
      categorias = upas.map((u) => (dentro.has(u) ? "dentro" : fora.has(u) ? "fora" : "Inalcançável"));
    } else {
      const porFaixa = classificarTempos(upas, tempos);
      contador.textContent = `${inteiro(upas.length)} propriedades da regional por faixa de tempo até a sede do próprio município`;
      resumo.textContent = `${inteiro(upas.length)} propriedades da regional, por tempo de deslocamento até a sede do próprio município.`;
      legenda.replaceChildren(...FAIXAS.filter((f) => f !== "Inalcançável" || porFaixa.get(f)!.length > 0).map((f) => item(f, rotuloFaixa(f), porFaixa.get(f)!.length, "faixa")));
      const faixaDe = new Map<Upa, Faixa>();
      for (const [f, lista] of porFaixa) for (const u of lista) faixaDe.set(u, f);
      categorias = upas.map((u) => faixaDe.get(u)!);
    }
    const piorLinha = coberturaPorMunicipio(ctx, tempo).find((l) => l.total > 0);
    pior.textContent = piorLinha === undefined ? "" : `Menor cobertura: ${piorLinha.nome}, com ${pct(piorLinha.dentro, piorLinha.total)} das propriedades a até ${inteiro(tempo)} min da sede. A tabela abaixo traz os 24, do pior para o melhor.`;

    let maior = -1;
    let quem: Upa | undefined;
    upas.forEach((u, i) => {
      const t = tempos[i]!;
      if (Number.isFinite(t) && t > maior) {
        maior = t;
        quem = u;
      }
    });
    distante.textContent = quem === undefined ? "" : `Propriedade mais distante com acesso: pelo menos ${inteiro(Math.floor(maior))} min da sede de ${quem.municipio} (${quem.id}).`;

    mapa.enviar({
      modo,
      escopo: "proprio",
      sede: null,
      // Dentro/fora: só a exceção vira ponto. Por faixas, a faixa é a resposta e todas desenham.
      upas: upas.flatMap((u, i) => (modo === "limiar" && categorias[i] === "dentro" ? [] : [{ id: u.id, centroide: u.centroide, categoria: categorias[i]! }])),
    });
  }

  // --- Eventos ---------------------------------------------------------------------------------------------
  function escolher(nome: string | null): void {
    atualizar({ municipioFoco: nome === null || nome === "" ? null : nome });
    estado.textContent = nome === null || nome === "" ? "Nenhum município selecionado." : `Município ${nome} selecionado.`;
    pintar();
  }
  seletor.addEventListener("change", () => escolher(String(seletor.value ?? "")));
  slider.addEventListener("input", () => {
    const bruto = Number(slider.value);
    if (!Number.isFinite(bruto)) return;
    atualizar({ tempoLimiteMin: limitarTempo(bruto) });
  });
  const trocarModo = (m: ModoAcesso): void => {
    if (modo === m) return;
    modo = m;
    estado.textContent = m === "faixas" ? "Mapa por faixas de tempo." : "Mapa por dentro ou fora do tempo.";
    pintar();
  };
  const trocarEscopo = (e: EscopoAcesso): void => {
    if (escopo === e) return;
    escopo = e;
    estado.textContent = e === "captacao" ? "Contando todas as propriedades ao alcance da sede." : "Contando só as propriedades do próprio município.";
    pintar();
  };
  botaoCaptacao.addEventListener("click", () => trocarEscopo("captacao"));
  botaoProprio.addEventListener("click", () => trocarEscopo("proprio"));
  botaoLimiar.addEventListener("click", () => trocarModo("limiar"));
  botaoFaixas.addEventListener("click", () => trocarModo("faixas"));

  pintar();

  let municipioVisto = store.municipioFoco;
  let tempoVisto = store.tempoLimiteMin;
  let segmentosVistos = store.segmentos;
  const cancelar = assinar((e) => {
    const mudou = e.municipioFoco !== municipioVisto || e.tempoLimiteMin !== tempoVisto || e.segmentos !== segmentosVistos;
    municipioVisto = e.municipioFoco;
    tempoVisto = e.tempoLimiteMin;
    segmentosVistos = e.segmentos;
    if (mudou) pintar();
  });
  desmontarAnterior = () => {
    cancelar();
    mapa.desligar();
  };
  return desmontarAnterior;
}
