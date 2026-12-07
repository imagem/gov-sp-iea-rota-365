// Painel de aptidão e risco (Bloco H, FR-079 a FR-090): Pergunta 5 do cliente. Filtra propriedades por faixa
// altimétrica (FR-080) e cultura (FR-081), lê a aptidão por cultura contra faixas de referência EDITÁVEIS (FR-082/083),
// o índice de risco de erosão e carreamento de fertilizantes (FR-084/085), cruza os dois numa matriz 3×3 clicável
// (FR-086), mostra o histograma por faixa de 50 m (FR-089) e exporta a seleção (FR-090).
//
// LAYOUT EM TRÊS ZONAS (orientação do Raul, 2026-11-21). Os filtros e parâmetros ficam no contêiner do painel, à
// esquerda; a leitura, a matriz e o histograma vão para `zonas.resultados`, à direita; a lista das propriedades e o
// CSV, para `zonas.tabela`, embaixo. Sem `zonas`, as três partes se empilham no contêiner único, na mesma ordem: é o
// que os testes antigos veem.
//
// HTML custom (D-029): sem Calcite dentro do painel. Carregado por import() dinâmico (C-8).

import {
  FAIXAS_REFERENCIA,
  bandaRisco,
  classificarAptidao,
  culturaDaCadeia,
  diagnosticarAptidao,
  riscoAmbiental,
  type Aptidao,
  type BandaRisco,
  type FaixaCultura,
} from "../../domain/aptidao";
import type { CenarioServido, Cultura, Ponto, Upa } from "../../domain/types";
import { cenarioAtual } from "../../data/repository";
import { assinar, store } from "../../state/store";
import { criarAviso, criarInput, criarSelect, criarSliderFaixa } from "../common/Controles";
import { mapaDaPagina } from "../common/mapaDaPagina";
import { definirVintageChip, TAG_VINTAGE_CHIP } from "../common/VintageChip";
import { NOME_CADEIA } from "./RotaCard";

export const TITULO_APTIDAO = "Aptidão e risco";
/** FR-083: as faixas são parâmetro do modelo, não norma técnica. */
export const AVISO_FAIXAS = "Faixas de referência indicativas — ajustar com o zoneamento agrícola oficial antes de uso em política.";
/** Linhas que a tabela desenha. O resto continua no CSV: mil linhas num painel não se leem, e custam a repintura. */
export const LIMITE_LINHAS = 200;

const CULTURAS: readonly Cultura[] = ["cafe", "uva", "hortalicas", "citros", "cana", "graos"];
const NOME_CULTURA: Record<Cultura, string> = { cafe: "Café", uva: "Uva", hortalicas: "Hortaliças", citros: "Citros", cana: "Cana", graos: "Grãos" };
const APTIDOES: readonly Aptidao[] = ["Apta", "Marginal", "Inapta"];
const BANDAS: readonly BandaRisco[] = ["Baixo", "Médio", "Alto"];
const PLURAL: Record<Aptidao, string> = { Apta: "Aptas", Marginal: "Marginais", Inapta: "Inaptas" };
const PASSO_HISTOGRAMA_M = 50;

const inteiro = (n: number): string => Math.round(n).toLocaleString("pt-BR");
const decimal = (n: number): string => n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const porcento = (parte: number, total: number): string => (total === 0 ? "—" : `${Math.round((100 * parte) / total)}%`);
const compararId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

type CenarioDoPainel = Pick<CenarioServido, "upas">;

export interface DadosDoMapaAptidao {
  cultura: Cultura;
  upas: readonly { id: string; centroide: Ponto; aptidao: Aptidao; banda: BandaRisco }[];
}

export interface OpcoesAptidao {
  cenario?: CenarioDoPainel;
  aoAtualizarMapa?: (dados: DadosDoMapaAptidao | null) => void;
  aoAlternarHillshade?: (ligado: boolean) => void;
  /** Contêineres da direita (resultados) e de baixo (tabela), dados pelo shell. Sem eles, tudo vai para o contêiner. */
  zonas?: { resultados: HTMLElement; tabela: HTMLElement };
  /** Clique numa propriedade da tabela: o mapa vai até ela. */
  aoFocar?: (centroide: Ponto) => void;
}

/** CSV da seleção (FR-090). */
export function csvDaSelecao(upas: readonly Upa[], cultura: Cultura, faixas: Record<Cultura, FaixaCultura>): string {
  const cab = "id;municipio;cadeia;altitudeMediaM;declividadeMediaPct;aptidao;riscoScore;riscoBanda";
  const linhas = upas.map((u) => {
    const r = riscoAmbiental(u);
    return [u.id, u.municipio, u.cadeia, String(Math.round(u.altitudeMediaM)), u.declividadeMediaPct.toLocaleString("pt-BR", { maximumFractionDigits: 1 }), classificarAptidao(u, cultura, faixas), String(r.score), bandaRisco(r.score)].join(";");
  });
  return [cab, ...linhas].join("\r\n") + "\r\n";
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string, texto?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (classe !== undefined) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
};

/** A marca de cada aptidão: forma E cor (C-9), a mesma do mapa (círculo, losango, quadrado). */
const marca = (a: Aptidao): HTMLElement => {
  const m = el("span", `iea-aptidao__marca iea-aptidao__marca--${a.toLowerCase()}`);
  m.setAttribute("aria-hidden", "true");
  return m;
};

const faixaDa = (upas: readonly Upa[]): [number, number] => {
  let lo = Infinity;
  let hi = -Infinity;
  for (const u of upas) {
    if (u.altitudeMediaM < lo) lo = u.altitudeMediaM;
    if (u.altitudeMediaM > hi) hi = u.altitudeMediaM;
  }
  if (!Number.isFinite(lo)) return [0, 0];
  return [Math.floor(lo / PASSO_HISTOGRAMA_M) * PASSO_HISTOGRAMA_M, Math.ceil(hi / PASSO_HISTOGRAMA_M) * PASSO_HISTOGRAMA_M];
};

let desmontarAnterior: (() => void) | undefined;

export function montarAptidaoPanel(container: HTMLElement, opcoes: OpcoesAptidao = {}): () => void {
  desmontarAnterior?.();
  definirVintageChip();

  const cenarioDoPainel = (): CenarioDoPainel | null => {
    try {
      return opcoes.cenario ?? cenarioAtual();
    } catch {
      return null;
    }
  };
  const cenario = cenarioDoPainel();

  let cultura: Cultura = "cafe";
  const faixas: Record<Cultura, FaixaCultura> = Object.fromEntries(CULTURAS.map((c) => [c, { ...FAIXAS_REFERENCIA[c] }])) as Record<Cultura, FaixaCultura>;
  const [regMin, regMax] = cenario ? faixaDa(cenario.upas) : [350, 700];
  let altMin = regMin;
  let altMax = regMax;
  let celulaSel: { aptidao: Aptidao; banda: BandaRisco } | null = null;
  let faixa50Sel: number | null = null;
  const hillshadeLigado = (): boolean => store.camadasVisiveis.altimetria;

  // --- Esquerda: filtros e parâmetros ------------------------------------------------------------------------
  const raiz = el("section", "iea-aptidao");
  raiz.setAttribute("aria-label", TITULO_APTIDAO);

  const intro = el("p", "iea-aptidao__intro", "Onde cada cultura encontra a altitude e a declividade adequadas, e quanto risco de erosão e de carreamento de fertilizantes as propriedades correm.");
  const chip = document.createElement(TAG_VINTAGE_CHIP);
  chip.classList.add("iea-chip-vintage");

  const seletorCfg = criarSelect({
    campo: "cultura",
    rotulo: "Cultura",
    valorInicial: cultura,
    opcoes: CULTURAS.map((c) => ({ valor: c, rotulo: NOME_CULTURA[c] })),
  });
  const seletor = seletorCfg.select;

  const sliderCfg = criarSliderFaixa({
    campo: "faixa",
    rotulo: "Altitude das propriedades (m)",
    min: regMin,
    max: regMax,
    passo: 10,
    minValor: altMin,
    maxValor: altMax,
    unidade: "m",
  });
  const slider = sliderCfg.elemento;

  // Interruptor, não botão: liga e desliga uma camada. O estado mora na store (D-026); o botão só pede e lê.
  const hillBtn = el("button", "iea-aptidao__interruptor");
  hillBtn.type = "button";
  hillBtn.dataset["acao"] = "hillshade";
  hillBtn.setAttribute("role", "switch");
  hillBtn.setAttribute("aria-checked", "false");
  hillBtn.append(el("span", "iea-aptidao__interruptor-trilho"), el("span", "iea-aptidao__interruptor-texto", "Relevo sombreado no mapa"));

  // Faixa de referência da cultura: montada uma vez e reescrita só quando a cultura muda. Recriar os campos a cada
  // repintura (como antes) tirava o foco de quem estava digitando, e a repintura roda a cada passo do slider.
  const refBox = el("fieldset", "iea-aptidao__ref");
  const refLegenda = el("legend", "iea-aptidao__subtitulo");
  const refGrade = el("div", "iea-aptidao__ref-grade");
  type CampoRef = "altMin" | "altMax" | "declMax";
  const camposRef: { chave: CampoRef; campo: string; rotulo: string }[] = [
    { chave: "altMin", campo: "ref-altmin", rotulo: "Altitude mínima (m)" },
    { chave: "altMax", campo: "ref-altmax", rotulo: "Altitude máxima (m)" },
    { chave: "declMax", campo: "ref-declmax", rotulo: "Declividade máxima (%)" },
  ];
  const inputsRef = new Map<CampoRef, HTMLInputElement>();
  for (const c of camposRef) {
    const cfg = criarInput({ campo: c.campo, rotulo: c.rotulo, tipo: "number", valor: faixas[cultura][c.chave], min: 0, passo: c.chave === "declMax" ? 1 : 10 });
    cfg.input.addEventListener("change", () => {
      const v = Number(cfg.input.value);
      if (!Number.isFinite(v) || v < 0) return;
      faixas[cultura] = { ...faixas[cultura], [c.chave]: v };
      pintar();
    });
    inputsRef.set(c.chave, cfg.input);
    refGrade.append(cfg.envelope);
  }
  const aviso = criarAviso({ tipo: "aviso", mensagem: AVISO_FAIXAS, aberto: true });
  aviso.classList.add("iea-aptidao__aviso");
  aviso.querySelector(".iea-aviso__mensagem")!.setAttribute("data-campo", "aviso-faixas");
  refBox.append(refLegenda, refGrade, aviso);
  const escreverReferencia = (): void => {
    refLegenda.textContent = `Faixa considerada apta para ${NOME_CULTURA[cultura]}`;
    for (const c of camposRef) inputsRef.get(c.chave)!.value = String(faixas[cultura][c.chave]);
  };

  const nota = el("p", "iea-aptidao__nota", "Altitude e declividade vêm do cenário: a análise não consulta serviço de elevação.");

  const estado = el("p", "iea-aptidao__estado");
  estado.setAttribute("role", "status");
  estado.setAttribute("aria-live", "polite");

  const filtros = el("div", "iea-aptidao__filtros");
  filtros.append(seletorCfg.envelope, sliderCfg.envelope, hillBtn);
  raiz.append(intro, chip, filtros, refBox, nota, estado);

  // --- Direita: leitura, matriz e histograma ------------------------------------------------------------------
  const resultados = el("section", "iea-aptidao iea-aptidao__resultados");
  resultados.setAttribute("aria-label", `${TITULO_APTIDAO}: resultados`);
  const resumo = el("p", "iea-aptidao__resumo");
  resumo.setAttribute("role", "status");
  resumo.setAttribute("aria-live", "polite");
  resumo.dataset["campo"] = "resumo";
  const totaisBox = el("div", "iea-aptidao__totais");
  const leitura = el("p", "iea-aptidao__leitura");
  leitura.dataset["campo"] = "leitura";
  const matrizBox = el("div", "iea-aptidao__bloco");
  const histogramaBox = el("div", "iea-aptidao__bloco");
  resultados.append(resumo, totaisBox, leitura, matrizBox, histogramaBox);

  // --- Embaixo: a lista das propriedades e o CSV --------------------------------------------------------------
  const tabelaSecao = el("section", "iea-aptidao iea-grade");
  tabelaSecao.setAttribute("aria-label", `${TITULO_APTIDAO}: propriedades da seleção`);
  const barraTabela = el("div", "iea-grade__ferramentas");
  const contagem = el("p", "iea-grade__contagem");
  contagem.dataset["campo"] = "contagem";
  const csvBtn = el("button", "iea-botao iea-aptidao__csv");
  csvBtn.type = "button";
  csvBtn.textContent = "Exportar CSV";
  csvBtn.dataset["acao"] = "csv";
  barraTabela.append(contagem, csvBtn);
  const tabelaRolagem = el("div", "iea-grade__rolagem");
  tabelaSecao.append(barraTabela, tabelaRolagem);

  if (opcoes.zonas === undefined) {
    raiz.append(resultados, tabelaSecao);
  } else {
    opcoes.zonas.resultados.replaceChildren(resultados);
    opcoes.zonas.tabela.replaceChildren(tabelaSecao);
  }
  container.replaceChildren(raiz);

  // --- Cálculo -------------------------------------------------------------------------------------------
  const analisadas = (): Upa[] => (cenario === null ? [] : cenario.upas.filter((u) => culturaDaCadeia(u.cadeia) === cultura));
  const naBanda = (upas: readonly Upa[]): Upa[] => upas.filter((u) => u.altitudeMediaM >= altMin && u.altitudeMediaM <= altMax);
  const classeDe = (u: Upa): { aptidao: Aptidao; banda: BandaRisco; score: number } => {
    const score = riscoAmbiental(u).score;
    return { aptidao: classificarAptidao(u, cultura, faixas), banda: bandaRisco(score), score };
  };

  let selecaoAtual: Upa[] = [];

  const pintarTotais = (base: readonly Upa[]): void => {
    const n: Record<Aptidao, number> = { Apta: 0, Marginal: 0, Inapta: 0 };
    for (const u of base) n[classificarAptidao(u, cultura, faixas)]++;
    totaisBox.replaceChildren(
      ...APTIDOES.map((a) => {
        const cartao = el("div", "iea-aptidao__total");
        const rot = el("span", "iea-aptidao__total-rotulo");
        rot.append(marca(a), document.createTextNode(PLURAL[a]));
        const valor = el("span", "iea-aptidao__total-valor", inteiro(n[a]));
        valor.dataset["total"] = a;
        cartao.append(rot, valor, el("span", "iea-aptidao__total-pct", porcento(n[a], base.length)));
        return cartao;
      }),
    );
  };

  /** Por que as propriedades não são Aptas: a matriz dá o número, isto dá a razão (e o que o gestor pode mexer). */
  const pintarLeitura = (base: readonly Upa[]): void => {
    const d = diagnosticarAptidao(base, cultura, faixas);
    const f = faixas[cultura];
    const nome = NOME_CULTURA[cultura];
    if (d.total === 0 || d.altitudeMin === null || d.altitudeMax === null) {
      leitura.textContent = "";
      leitura.hidden = true;
      return;
    }
    leitura.hidden = false;
    const faixaAlt = `${inteiro(f.altMin)} a ${inteiro(f.altMax)} m`;
    if (d.aptas === 0 && d.foraDaAltitude === d.total) {
      leitura.textContent =
        `Nenhuma propriedade de ${nome} é apta: a faixa de referência vai de ${faixaAlt}, e as propriedades de ${nome} ` +
        `selecionadas estão entre ${inteiro(d.altitudeMin)} e ${inteiro(d.altitudeMax)} m. ` +
        "Para testar outra hipótese, ajuste a faixa considerada apta nos filtros.";
      return;
    }
    if (d.aptas === d.total) {
      leitura.textContent = `Todas as ${inteiro(d.total)} propriedades de ${nome} selecionadas estão na faixa considerada apta (${faixaAlt}, declividade até ${inteiro(f.declMax)}%).`;
      return;
    }
    // Só as razões que de fato reprovam alguém: "0 pela altitude" é ruído, não informação.
    const razoes: string[] = [];
    if (d.foraDaAltitude > 0) razoes.push(`${inteiro(d.foraDaAltitude)} pela altitude (${faixaAlt})`);
    if (d.foraDaDeclividade > 0) razoes.push(`${inteiro(d.foraDaDeclividade)} pela declividade (acima de ${inteiro(f.declMax)}%)`);
    const ambas = razoes.length === 2 ? "; uma propriedade pode cair nas duas" : "";
    leitura.textContent = `${inteiro(d.aptas)} de ${inteiro(d.total)} propriedades são aptas. Fora da faixa: ${razoes.join(" e ")}${ambas}.`;
  };

  const pintarMatriz = (base: readonly Upa[]): void => {
    const contagemCel = new Map<string, number>();
    for (const u of base) {
      const { aptidao, banda } = classeDe(u);
      const k = `${aptidao}-${banda}`;
      contagemCel.set(k, (contagemCel.get(k) ?? 0) + 1);
    }
    const maximo = Math.max(1, ...contagemCel.values());
    const t = el("table", "iea-aptidao__matriz");
    t.createCaption().textContent = "Aptidão × risco de erosão";
    const grupo = t.createTHead().insertRow();
    grupo.append(el("td"));
    const thGrupo = el("th", "iea-aptidao__matriz-grupo", "Risco de erosão e carreamento");
    thGrupo.colSpan = BANDAS.length;
    thGrupo.scope = "colgroup";
    grupo.append(thGrupo);
    const cab = t.tHead!.insertRow();
    cab.append(el("td"));
    for (const b of BANDAS) {
      const th = el("th", undefined, b);
      th.scope = "col";
      cab.append(th);
    }
    const corpo = t.createTBody();
    for (const a of APTIDOES) {
      const tr = corpo.insertRow();
      const th = el("th");
      th.scope = "row";
      th.append(marca(a), document.createTextNode(a));
      tr.append(th);
      for (const b of BANDAS) {
        const n = contagemCel.get(`${a}-${b}`) ?? 0;
        const td = el("td");
        // Botão dentro da célula: o clique filtra mapa e tabela, e precisa chegar pelo teclado também. O texto é SÓ o
        // número (quem lê a matriz soma os dígitos); a porcentagem vai no nome acessível e na dica.
        const botao = el("button", "iea-aptidao__celula", inteiro(n));
        botao.type = "button";
        botao.dataset["celula"] = `${a}-${b}`;
        botao.style.setProperty("--intensidade", String(n / maximo));
        const descricao = `${a}, risco ${b.toLowerCase()}: ${inteiro(n)} propriedades (${porcento(n, base.length)})`;
        botao.setAttribute("aria-label", descricao);
        botao.title = descricao;
        const ativa = celulaSel !== null && celulaSel.aptidao === a && celulaSel.banda === b;
        botao.setAttribute("aria-pressed", String(ativa));
        botao.addEventListener("click", () => {
          celulaSel = ativa ? null : { aptidao: a, banda: b };
          faixa50Sel = null;
          pintar();
        });
        td.append(botao);
        tr.append(td);
      }
    }
    matrizBox.replaceChildren(
      el("h3", "iea-aptidao__subtitulo", "Matriz de decisão"),
      t,
      el("p", "iea-aptidao__dica", "Clique numa célula para ver só essas propriedades no mapa e na tabela; clique de novo para voltar."),
    );
  };

  const pintarHistograma = (base: readonly Upa[]): void => {
    const porFaixa = new Map<number, number>();
    for (let lo = regMin; lo < regMax; lo += PASSO_HISTOGRAMA_M) porFaixa.set(lo, 0);
    for (const u of base) {
      const lo = Math.min(regMax - PASSO_HISTOGRAMA_M, Math.floor(u.altitudeMediaM / PASSO_HISTOGRAMA_M) * PASSO_HISTOGRAMA_M);
      porFaixa.set(lo, (porFaixa.get(lo) ?? 0) + 1);
    }
    const f = faixas[cultura];
    const naReferencia = (lo: number): boolean => lo + PASSO_HISTOGRAMA_M > f.altMin && lo < f.altMax;
    const max = Math.max(1, ...porFaixa.values());
    const barras = el("div", "iea-aptidao__histograma");
    barras.dataset["campo"] = "histograma";
    for (const [lo, n] of porFaixa) {
      const barra = el("button", "iea-aptidao__barra");
      barra.type = "button";
      barra.dataset["faixa50"] = String(lo);
      barra.dataset["n"] = String(n);
      // A faixa de 50 m que cruza a faixa de referência da cultura fica realçada: é onde estariam as aptas.
      barra.toggleAttribute("data-referencia", naReferencia(lo));
      const descricao = `${inteiro(lo)} a ${inteiro(lo + PASSO_HISTOGRAMA_M)} m: ${inteiro(n)} propriedades${naReferencia(lo) ? ", dentro da faixa de referência" : ""}`;
      barra.setAttribute("aria-label", descricao);
      barra.title = descricao;
      barra.setAttribute("aria-pressed", String(faixa50Sel === lo));
      const preenche = el("span", "iea-aptidao__barra-preenche");
      preenche.style.height = `${(100 * n) / max}%`;
      barra.append(preenche);
      barra.addEventListener("click", () => {
        faixa50Sel = faixa50Sel === lo ? null : lo;
        celulaSel = null;
        pintar();
      });
      barras.append(barra);
    }
    const eixo = el("div", "iea-aptidao__eixo");
    eixo.dataset["campo"] = "eixo";
    eixo.append(el("span", undefined, `${inteiro(regMin)} m`), el("span", undefined, `${inteiro(regMax)} m`));
    const algumaNaReferencia = [...porFaixa.keys()].some(naReferencia);
    const legenda = el(
      "p",
      "iea-aptidao__dica",
      algumaNaReferencia
        ? `Barras realçadas: altitudes dentro da faixa de referência de ${NOME_CULTURA[cultura]} (${inteiro(f.altMin)} a ${inteiro(f.altMax)} m).`
        : `A faixa de referência de ${NOME_CULTURA[cultura]} (${inteiro(f.altMin)} a ${inteiro(f.altMax)} m) fica fora do relevo da regional.`,
    );
    histogramaBox.replaceChildren(el("h3", "iea-aptidao__subtitulo", "Propriedades por faixa de 50 m"), barras, eixo, legenda);
  };

  const pintarTabela = (): void => {
    const classes = new Map(selecaoAtual.map((u) => [u.id, classeDe(u)]));
    const ordenadas = [...selecaoAtual].sort((a, b) => classes.get(b.id)!.score - classes.get(a.id)!.score || compararId(a.id, b.id));
    const visiveis = ordenadas.slice(0, LIMITE_LINHAS);
    contagem.textContent =
      ordenadas.length === 0
        ? "Nenhuma propriedade na seleção."
        : ordenadas.length > visiveis.length
          ? `Mostrando as ${inteiro(visiveis.length)} de maior risco, de ${inteiro(ordenadas.length)} propriedades. O CSV traz todas.`
          : `${inteiro(ordenadas.length)} propriedades, da de maior risco para a de menor.`;
    csvBtn.disabled = ordenadas.length === 0;

    const t = el("table", "iea-grade__tabela");
    const cabeca = t.createTHead().insertRow();
    const colunas: [string, boolean][] = [
      ["Propriedade", false],
      ["Município", false],
      ["Cadeia", false],
      ["Altitude (m)", true],
      ["Declividade (%)", true],
      ["Aptidão", false],
      ["Risco (0–100)", true],
    ];
    for (const [rotulo, numerica] of colunas) {
      const th = el("th", numerica ? "iea-grade__num" : undefined, rotulo);
      th.scope = "col";
      cabeca.append(th);
    }
    const corpo = t.createTBody();
    for (const u of visiveis) {
      const c = classes.get(u.id)!;
      const tr = corpo.insertRow();
      tr.dataset["upa"] = u.id;
      tr.dataset["aptidao"] = c.aptidao;
      tr.dataset["banda"] = c.banda;
      const thId = el("th");
      thId.scope = "row";
      const ir = el("button", "iea-grade__ir", u.id);
      ir.type = "button";
      ir.title = `Mostrar ${u.id} no mapa`;
      ir.addEventListener("click", () => opcoes.aoFocar?.(u.centroide));
      thId.append(ir);
      const aptidao = el("td");
      aptidao.append(marca(c.aptidao), document.createTextNode(c.aptidao));
      tr.append(
        thId,
        el("td", undefined, u.municipio),
        el("td", undefined, NOME_CADEIA[u.cadeia]),
        el("td", "iea-grade__num", inteiro(u.altitudeMediaM)),
        el("td", "iea-grade__num", decimal(u.declividadeMediaPct)),
        aptidao,
        el("td", "iea-grade__num", `${inteiro(c.score)} · ${c.banda}`),
      );
    }
    tabelaRolagem.replaceChildren(t);
  };

  // O desenho segue a página (2026-11-23): montado no boot, o painel pintava a Aptidão por baixo de todas as outras.
  const mapa = mapaDaPagina<DadosDoMapaAptidao>("aptidao", opcoes.aoAtualizarMapa);

  const pintar = (): void => {
    if (cenario === null) {
      resumo.textContent = "Aguardando o cenário…";
      totaisBox.replaceChildren();
      leitura.hidden = true;
      matrizBox.replaceChildren();
      histogramaBox.replaceChildren();
      tabelaRolagem.replaceChildren();
      contagem.textContent = "";
      mapa.enviar(null);
      return;
    }
    if (String(seletor.value ?? "") !== cultura) seletor.value = cultura;
    hillBtn.setAttribute("aria-checked", String(hillshadeLigado()));
    hillBtn.toggleAttribute("active", hillshadeLigado());

    const base = naBanda(analisadas());
    pintarTotais(base);
    pintarLeitura(base);
    pintarMatriz(base);
    pintarHistograma(base);

    selecaoAtual = base.filter((u) => {
      if (celulaSel) {
        const c = classeDe(u);
        if (c.aptidao !== celulaSel.aptidao || c.banda !== celulaSel.banda) return false;
      }
      if (faixa50Sel !== null && !(u.altitudeMediaM >= faixa50Sel && u.altitudeMediaM < faixa50Sel + PASSO_HISTOGRAMA_M)) return false;
      return true;
    });
    pintarTabela();

    const extra = celulaSel ? ` · ${celulaSel.aptidao}, risco ${celulaSel.banda.toLowerCase()}` : faixa50Sel !== null ? ` · faixa ${inteiro(faixa50Sel)}–${inteiro(faixa50Sel + PASSO_HISTOGRAMA_M)} m` : "";
    resumo.textContent =
      base.length === 0
        ? `Nenhuma propriedade de ${NOME_CULTURA[cultura]} entre ${inteiro(altMin)} e ${inteiro(altMax)} m.`
        : `${inteiro(selecaoAtual.length)} de ${inteiro(base.length)} propriedades de ${NOME_CULTURA[cultura]} entre ${inteiro(altMin)} e ${inteiro(altMax)} m${extra}.`;

    mapa.enviar({
      cultura,
      upas: selecaoAtual.map((u) => {
        const c = classeDe(u);
        return { id: u.id, centroide: u.centroide, aptidao: c.aptidao, banda: c.banda };
      }),
    });
  };

  // --- Eventos ---------------------------------------------------------------------------------------------
  seletor.addEventListener("change", () => {
    const v = String(seletor.value ?? "");
    if ((CULTURAS as readonly string[]).includes(v)) {
      cultura = v as Cultura;
      celulaSel = null;
      faixa50Sel = null;
      escreverReferencia();
      pintar();
    }
  });
  slider.addEventListener("input", () => {
    const mn = slider.minValue;
    const mx = slider.maxValue;
    if (Number.isFinite(mn) && Number.isFinite(mx) && mn <= mx) {
      altMin = mn;
      altMax = mx;
      pintar();
    }
  });
  hillBtn.addEventListener("click", () => {
    opcoes.aoAlternarHillshade?.(!hillshadeLigado());
    estado.textContent = hillshadeLigado() ? "Relevo sombreado ligado no mapa." : "Relevo sombreado desligado.";
    pintar();
  });
  csvBtn.addEventListener("click", () => {
    if (selecaoAtual.length === 0) return;
    void import("../common/exportarCsv").then(({ baixarCsv }) => {
      const hoje = new Date();
      const p = (n: number): string => String(n).padStart(2, "0");
      baixarCsv(`aptidao-${cultura}-${hoje.getFullYear()}-${p(hoje.getMonth() + 1)}-${p(hoje.getDate())}.csv`, csvDaSelecao(selecaoAtual, cultura, faixas));
    });
  });

  escreverReferencia();
  pintar();

  let altimetriaAnterior = hillshadeLigado();
  const cancelarAssinatura = assinar(() => {
    if (hillshadeLigado() === altimetriaAnterior) return;
    altimetriaAnterior = hillshadeLigado();
    estado.textContent = hillshadeLigado() ? "Relevo sombreado ligado no mapa." : "Relevo sombreado desligado.";
    pintar();
  });

  desmontarAnterior = () => {
    cancelarAssinatura();
    mapa.desligar();
  };
  return desmontarAnterior;
}
