// Obras de perenização (H1): a lista do que priorizar, com o efeito de cada obra e do conjunto (2026-11-21).
//
// O painel responde UMA pergunta — "com X quilômetros de obra, quais estradas perenizar?" — e a responde já,
// sem exigir calibração: abre com 100 km, e o gestor mexe num controle só. Antes, a mesma pergunta pedia
// clicar em trechos de 270 m, um por um, no Plano; aqui a seleção é uma lista de obras reais (corredores não
// pavimentados, `domain/obras.ts`), ordenada, com o que cada uma ACRESCENTA ao que as anteriores já atendem.
//
// DOIS MODOS, E O PADRÃO É O PLANO. O "ranking" põe cada obra por inteiro, e obras vizinhas atendem as mesmas
// propriedades: no cenário real as cinco primeiras por índice servem 534 a 582 propriedades cada, em boa parte
// as mesmas. Lido como lista de prioridades, parece cinco decisões e é uma. O "plano por orçamento" conta cada
// propriedade uma vez, e é por isso que ele abre primeiro. O ranking continua aí, com a ressalva escrita.
//
// O nome de cada obra é um botão: clicar seleciona a obra, destaca as estradas dela no mapa e aproxima a vista. "Adotar
// como plano" manda de uma vez todos os trechos do plano para o Plano de perenização (a página que já existia,
// com a exportação), no lugar de o gestor incluí-los um a um.
//
// TRÊS ZONAS (orientação do Raul, 2026-11): os controles da pergunta (modo, quilômetros, custo, critério) ficam à
// esquerda; o resultado (cartões, nota, "Adotar como plano", a obra escolhida) vai para a zona da direita; a lista de
// obras, que é uma tabela, vai para a de baixo, com o CSV. Sem `zonas`, as três partes empilham no mesmo contêiner.
//
// HTML custom (D-029): sem Calcite dentro do painel. Só fala com a store e com quem o monta (`aoAtualizarMapa`,
// `aoEnquadrar`). Os controles NÃO são recriados a cada repintura, senão o arrasto do slider se perderia.

import { reais } from "../../config/fatores";
import { CLASSES_PRIORIDADE } from "../../config/theme";
import { cenarioAtual } from "../../data/repository";
import {
  KM_MINIMO_DA_OBRA,
  construirObras,
  intervencaoSugerida,
  ordenarObras,
  selecionarPorOrcamento,
  type CriterioObra,
  type Obra,
  type PassoDaSelecao,
} from "../../domain/obras";
import { paraCsv } from "../../domain/plano";
import type { ContextoNormalizacao } from "../../domain/scoring";
import type { NoGrafo, Ponto, SegmentoComScore, SegmentoRota, Upa } from "../../domain/types";
import { VINTAGE_LUPA } from "../../domain/vintage";
import { perfilDe } from "../../domain/weights";
import { pedirInterdicao } from "../../state/interdicaoPedido";
import { corredoresDe } from "../../state/malha";
import { segmentosPontuados } from "../../state/selectors";
import { assinar, atualizar, store } from "../../state/store";
import { criarSelect, criarSlider } from "../common/Controles";
import { definirVintageChip, TAG_VINTAGE_CHIP } from "../common/VintageChip";

export const TITULO_OBRAS = "Obras de perenização";

export const KM_PADRAO = 100;
export const KM_MIN = 10;
export const KM_MAX = 500;
const KM_PASSO = 10;
/** Quantas obras o modo ranking lista. A lista inteira passa de mil e ninguém a lê. */
export const TAMANHO_RANKING = 50;
/** Quantas obras o ranking desenha no mapa (as outras ficam só na lista). */
const OBRAS_NO_MAPA_RANKING = 20;

type Modo = "plano" | "ranking";

/** O que o painel lê do cenário. Estrutural de propósito: o teste passa uma fixture. */
export interface FonteDoPainelObras {
  segmentos: SegmentoRota[];
  nos: NoGrafo[];
  upas: readonly Upa[];
}

/** Forma do que o mapa precisa. Declarada aqui, e não importada de `map/`, para a UI não depender do mapa. */
export interface DadosDoMapaObras {
  obras: readonly { id: string; ordem: number; paths: readonly (readonly Ponto[])[] }[];
  destaque: string | null;
}

export interface OpcoesObras {
  cenario?: FonteDoPainelObras;
  aoAtualizarMapa?: (dados: DadosDoMapaObras | null) => void;
  aoEnquadrar?: (paths: readonly (readonly Ponto[])[]) => void;
  /** Os contêineres das zonas da direita e de baixo (`Shell.zonasDaPagina`). Sem eles, tudo empilha em `container`. */
  zonas?: { resultados: HTMLElement; tabela: HTMLElement };
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string, texto?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (classe !== undefined) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
};

const inteiro = (n: number): string => n.toLocaleString("pt-BR", { maximumFractionDigits: 0 });
const km1 = (n: number): string => `${n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;
const pct = (parte: number, total: number): string => (total > 0 ? `${inteiro((100 * parte) / total)}%` : "—");
const plural = (n: number, um: string, varios: string): string => `${inteiro(n)} ${n === 1 ? um : varios}`;
const num = (n: number, casas: number): string => n.toLocaleString("pt-BR", { useGrouping: false, minimumFractionDigits: casas, maximumFractionDigits: casas });

const ROTULOS_CRITERIO: Record<CriterioObra, string> = {
  nota: "Nota da calibração (pesos)",
  indice: "Propriedades e produção (índice)",
  retorno: "Retorno por quilômetro",
  producao: "Produção escoada",
  propriedades: "Propriedades atendidas",
};

// --- Cálculo memoizado ----------------------------------------------------------------------------------

// Os corredores dependem só da geometria: um cálculo por cenário, mesmo que os pesos mudem mil vezes. Vêm de
// `state/malha.ts`, que os compartilha com a Interdição — o grafo é montado uma vez para os dois.

/** Já as obras dependem do score (o gargalo mais crítico de cada uma), então seguem a referência dos pontuados. */
let memoObras: { pontuados: readonly SegmentoComScore[]; obras: Obra[] } | undefined;
function obrasDe(f: FonteDoPainelObras, pontuados: readonly SegmentoComScore[], ctx: ContextoNormalizacao): Obra[] {
  if (memoObras !== undefined && memoObras.pontuados === pontuados) return memoObras.obras;
  const obras = construirObras(corredoresDe(f), pontuados, f.upas, ctx);
  memoObras = { pontuados, obras };
  return obras;
}

let desmontarAnterior: (() => void) | undefined;

/** Monta o painel em `container`. Devolve a função que o desmonta. */
export function montarObrasPanel(container: HTMLElement, opcoes: OpcoesObras = {}): () => void {
  desmontarAnterior?.();
  definirVintageChip();

  const fonte = opcoes.cenario ?? (cenarioAtual() as FonteDoPainelObras);
  const segPorId = new Map(fonte.segmentos.map((s) => [s.id, s]));
  const valorDaUpa = new Map(fonte.upas.map((u) => [u.id, u.valorProducaoRS]));
  const totalUpas = fonte.upas.length;
  const totalValor = fonte.upas.reduce((t, u) => t + u.valorProducaoRS, 0);
  const pathsDe = (o: Obra): (readonly Ponto[])[] => o.segIds.flatMap((id) => segPorId.get(id)?.paths ?? []);

  // Estado local do painel: nada disto precisa sobreviver a fechar a página, e nada disto é "controle de pergunta".
  let modo: Modo = "plano";
  let kmDisponivel = KM_PADRAO;
  let criterio: CriterioObra = "nota";
  let custoPorKm = 0;
  let selecionada: string | null = null;
  /** A lista que está na tela agora, para o clique achar a obra sem recalcular. */
  let naTela: readonly Obra[] = [];
  let planoAtual: readonly PassoDaSelecao[] = [];

  // --- Estrutura fixa ---------------------------------------------------------------------------------
  const raiz = el("section", "iea-obras");
  raiz.setAttribute("aria-label", TITULO_OBRAS);

  const explicacao = el("details", "iea-obras__explicacao");
  explicacao.append(
    el("summary", undefined, "O que é uma obra de perenização?"),
    el(
      "p",
      undefined,
      "Perenizar uma estrada rural é torná-la transitável o ano todo, inclusive na estação chuvosa. Costuma envolver drenagem (sarjetas, bueiros e desvios de água), readequação do leito e revestimento primário, com contenção de erosão onde o declive é alto.",
    ),
    el(
      "p",
      undefined,
      `Aqui, uma obra é um trecho contínuo de estrada não pavimentada de pelo menos ${km1(KM_MINIMO_DA_OBRA)}, com o mesmo revestimento. O escopo e o custo de cada uma vêm do projeto executivo: esta tela mostra ONDE a obra rende mais.`,
    ),
  );

  const alternancia = el("div", "iea-segmentado");
  alternancia.setAttribute("role", "group");
  alternancia.setAttribute("aria-label", "Como listar as obras");
  const botaoPlano = el("button", "botao iea-segmentado__botao", "Plano por orçamento");
  const botaoRanking = el("button", "botao iea-segmentado__botao", "Ranking das obras");
  for (const [b, m] of [
    [botaoPlano, "plano"],
    [botaoRanking, "ranking"],
  ] as const) {
    b.type = "button";
    b.dataset["modo"] = m;
    b.addEventListener("click", () => {
      if (modo === m) return;
      modo = m;
      selecionada = null;
      pintar();
    });
  }
  alternancia.append(botaoPlano, botaoRanking);

  const sliderKm = criarSlider({
    campo: "km",
    rotulo: "Quilômetros de obra disponíveis",
    min: KM_MIN,
    max: KM_MAX,
    passo: KM_PASSO,
    valor: kmDisponivel,
    unidade: "km",
  });
  const campoCusto = el("label", "iea-campo iea-obras__custo");
  campoCusto.append(el("span", "iea-campo__rotulo", "Custo por km, em R$ (opcional)"));
  const entradaCusto = el("input", "iea-campo__entrada");
  entradaCusto.type = "number";
  entradaCusto.min = "0";
  entradaCusto.step = "10000";
  entradaCusto.placeholder = "Ex.: 150000";
  entradaCusto.dataset["campo"] = "custo-km";
  campoCusto.append(entradaCusto);
  const grupoPlano = el("div", "iea-obras__controles-plano");
  grupoPlano.append(sliderKm.envelope, campoCusto);

  const seletorCriterio = criarSelect({
    campo: "criterio",
    rotulo: "Ordenar por",
    opcoes: (Object.keys(ROTULOS_CRITERIO) as CriterioObra[]).map((c) => ({ valor: c, rotulo: ROTULOS_CRITERIO[c] })),
    valorInicial: criterio,
  });
  const grupoRanking = el("div", "iea-obras__controles-ranking");
  grupoRanking.append(seletorCriterio.envelope);

  const chip = document.createElement(TAG_VINTAGE_CHIP);
  chip.classList.add("iea-chip-vintage");
  raiz.append(explicacao, alternancia, grupoPlano, grupoRanking, chip);

  // --- À direita: o resultado ----------------------------------------------------------------------------------
  const resultados = el("section", "iea-obras iea-obras__resultados");
  resultados.setAttribute("aria-label", `${TITULO_OBRAS}: resultado`);
  const resumo = el("div", "iea-obras__resumo");
  resumo.setAttribute("aria-live", "polite");
  const nota = el("p", "iea-obras__nota");

  const acoes = el("div", "iea-obras__acoes");
  const botaoAdotar = el("button", "botao botao-primario", "Adotar como plano");
  botaoAdotar.type = "button";
  botaoAdotar.dataset["acao"] = "adotar";
  acoes.append(botaoAdotar);
  const estado = el("p", "iea-obras__estado");
  estado.setAttribute("role", "status");
  estado.setAttribute("aria-live", "polite");
  // A obra escolhida na lista ganha uma pergunta: "e se esta via fechar?" (a Interdição responde).
  const faixaObra = el("div", "iea-obras__faixa");
  faixaObra.hidden = true;
  const textoFaixa = el("span", "iea-obras__faixa-texto");
  const botaoInterdicao = el("button", "botao", "Simular interdição");
  botaoInterdicao.type = "button";
  botaoInterdicao.dataset["acao"] = "interdicao";
  faixaObra.append(textoFaixa, botaoInterdicao);
  // As ações ficam no resultado, longe da lista: o plano pode ter 150 linhas, e o botão que importa ("Adotar como
  // plano") não pode morar no fim de uma rolagem — visto no navegador, já esteve abaixo da obra nº 77.
  // A calibração em uso, e o caminho até ela: a ordem das obras depende dos pesos, e quem está aqui precisa saber.
  const faixaCalibracao = el("div", "iea-obras__calibracao");
  const textoCalibracao = el("p", "iea-obras__calibracao-texto");
  textoCalibracao.dataset["campo"] = "calibracao";
  const botaoCalibracao = el("button", "botao", "Abrir a calibração");
  botaoCalibracao.type = "button";
  botaoCalibracao.dataset["acao"] = "calibracao";
  botaoCalibracao.addEventListener("click", () => atualizar({ pagina: "pesos" }));
  faixaCalibracao.append(textoCalibracao, botaoCalibracao);
  resultados.append(resumo, nota, faixaCalibracao, acoes, estado, faixaObra);

  // --- Embaixo: a tabela das obras e o CSV ---------------------------------------------------------------------
  const tabelaSecao = el("section", "iea-obras iea-grade");
  tabelaSecao.setAttribute("aria-label", `${TITULO_OBRAS}: lista das obras`);
  const barraTabela = el("div", "iea-grade__ferramentas");
  const contagem = el("p", "iea-grade__contagem");
  contagem.dataset["campo"] = "contagem";
  const botaoCsv = el("button", "botao", "Exportar CSV");
  botaoCsv.type = "button";
  botaoCsv.dataset["acao"] = "csv";
  const estadoCsv = el("p", "iea-grade__estado");
  estadoCsv.setAttribute("role", "status");
  estadoCsv.setAttribute("aria-live", "polite");
  barraTabela.append(contagem, botaoCsv, estadoCsv);
  const tabelaRolagem = el("div", "iea-grade__rolagem");
  tabelaSecao.append(barraTabela, tabelaRolagem);

  if (opcoes.zonas === undefined) {
    raiz.append(resultados, tabelaSecao);
  } else {
    opcoes.zonas.resultados.replaceChildren(resultados);
    opcoes.zonas.tabela.replaceChildren(tabelaSecao);
  }

  // --- Mapa -------------------------------------------------------------------------------------------
  const pintarMapa = (): void => {
    if (opcoes.aoAtualizarMapa === undefined) return;
    if (store.pagina !== "obras" || naTela.length === 0) {
      opcoes.aoAtualizarMapa(null);
      return;
    }
    const mostradas = modo === "ranking" ? naTela.slice(0, OBRAS_NO_MAPA_RANKING) : naTela;
    opcoes.aoAtualizarMapa({
      obras: mostradas.map((o, i) => ({ id: o.id, ordem: i + 1, paths: pathsDe(o) })),
      destaque: selecionada,
    });
  };

  // --- Linhas -----------------------------------------------------------------------------------------
  const nomeDaObra = (o: Obra): string => `${o.municipios[0] ?? "—"}${o.municipios.length > 1 ? ` +${o.municipios.length - 1}` : ""} · ${km1(o.extensaoKm)}`;

  const pintarFaixa = (): void => {
    const o = naTela.find((x) => x.id === selecionada);
    faixaObra.hidden = o === undefined;
    if (o !== undefined) textoFaixa.textContent = `Obra selecionada: ${nomeDaObra(o)}`;
  };
  botaoInterdicao.addEventListener("click", () => {
    const o = naTela.find((x) => x.id === selecionada);
    if (o !== undefined) pedirInterdicao({ rotulo: `Obra ${nomeDaObra(o)}`, segIds: o.segIds });
  });

  /** Uma linha da tabela. `passo` existe no plano (o que a obra ACRESCENTA); no ranking, a obra conta inteira. */
  function linha(corpo: HTMLTableSectionElement, o: Obra, ordem: number, passo: PassoDaSelecao | null): void {
    const tr = corpo.insertRow();
    tr.className = "iea-obra";
    tr.dataset["id"] = o.id;
    const td = (col: string, texto: string, numerica = false): HTMLTableCellElement => {
      const c = el("td", numerica ? "iea-grade__num" : undefined, texto);
      c.dataset["col"] = col;
      return c;
    };

    const nome = el("th");
    nome.scope = "row";
    const b = el("button", "iea-grade__ir", nomeDaObra(o));
    b.type = "button";
    b.dataset["obra"] = o.id;
    b.setAttribute("aria-pressed", String(o.id === selecionada));
    b.title = "Destacar a obra no mapa e aproximar";
    b.addEventListener("click", () => {
      selecionada = o.id;
      for (const outro of tabelaSecao.querySelectorAll<HTMLElement>("[data-obra]")) outro.setAttribute("aria-pressed", String(outro.dataset["obra"] === o.id));
      pintarFaixa();
      pintarMapa();
      opcoes.aoEnquadrar?.(pathsDe(o));
    });
    nome.append(b);

    const classe = td("classe", "");
    const marca = el("span", "iea-obra__marca");
    marca.style.background = CLASSES_PRIORIDADE.find((c) => c.nome === o.classeMax)?.cor ?? "currentColor";
    marca.setAttribute("aria-hidden", "true");
    classe.append(marca, document.createTextNode(o.classeMax));

    tr.append(td("pos", String(ordem), true), nome, td("revestimento", o.superficie), td("intervencao", intervencaoSugerida(o)), classe, td("nota", String(o.nota), true));
    if (passo !== null) {
      tr.append(
        td("novas", `+${inteiro(passo.novasUpas)}`, true),
        td("ganho", `+${reais(passo.ganhoRS)}`, true),
        td("acumulado", `${pct(passo.upasAcumuladas, totalUpas)} · ${pct(passo.valorAcumuladoRS, totalValor)}`, true),
      );
    } else {
      tr.append(td("propriedades", inteiro(o.nUpas), true), td("producao", reais(o.producaoValorRS), true), td("indice", String(o.indice), true));
    }
  }

  const COLUNAS_PLANO = ["Propriedades novas", "Ganho/ano", "Acumulado (propriedades · produção)"];
  const COLUNAS_RANKING = ["Propriedades", "Produção/ano", "Índice"];

  /** A tabela inteira: cabeçalho do modo e uma linha por obra na tela. */
  function pintarTabela(passos: readonly PassoDaSelecao[] | null): void {
    if (naTela.length === 0) {
      tabelaRolagem.replaceChildren();
      return;
    }
    const t = el("table", "iea-grade__tabela");
    t.dataset["campo"] = "obras";
    const cabeca = t.createTHead().insertRow();
    const fixas: [string, boolean][] = [
      ["Nº", true],
      ["Obra", false],
      ["Revestimento", false],
      ["Intervenção sugerida", false],
      ["Classe", false],
      ["Nota", true],
    ];
    const numericas: [string, boolean][] = (passos === null ? COLUNAS_RANKING : COLUNAS_PLANO).map((c) => [c, true]);
    for (const [rotulo, numerica] of [...fixas, ...numericas]) {
      const th = el("th", numerica ? "iea-grade__num" : undefined, rotulo);
      th.scope = "col";
      cabeca.append(th);
    }
    const corpo = t.createTBody();
    if (passos === null) naTela.forEach((o, i) => linha(corpo, o, i + 1, null));
    else passos.forEach((p, i) => linha(corpo, p.obra, i + 1, p));
    tabelaRolagem.replaceChildren(t);
  }

  const cartao = (rotulo: string, valor: string, detalhe: string, campo: string): HTMLElement => {
    const c = el("div", "iea-obras__cartao");
    c.dataset["campo"] = campo;
    c.append(el("span", "iea-obras__cartao-rotulo", rotulo), el("strong", "iea-obras__cartao-valor", valor), el("span", "iea-obras__cartao-detalhe", detalhe));
    return c;
  };

  // --- Repintura --------------------------------------------------------------------------------------
  const pintar = (): void => {
    botaoPlano.setAttribute("aria-pressed", String(modo === "plano"));
    botaoRanking.setAttribute("aria-pressed", String(modo === "ranking"));
    grupoPlano.hidden = modo !== "plano";
    grupoRanking.hidden = modo !== "ranking";
    botaoAdotar.hidden = modo !== "plano";
    estado.textContent = "";
    estadoCsv.textContent = "";

    const ctx = store.contexto;
    if (ctx === null) {
      naTela = [];
      planoAtual = [];
      resumo.replaceChildren();
      nota.textContent = "Aguardando o cenário…";
      contagem.textContent = "";
      tabelaRolagem.replaceChildren();
      botaoAdotar.disabled = true;
      botaoCsv.disabled = true;
      pintarFaixa();
      pintarMapa();
      return;
    }
    const obras = obrasDe(fonte, segmentosPontuados(), ctx);

    if (modo === "plano") {
      // O peso da nota (0 a 1) entra na ESCOLHA; o ganho mostrado continua em R$ reais.
      const s = selecionarPorOrcamento(obras, kmDisponivel, valorDaUpa, (o) => o.nota / 100);
      planoAtual = s.passos;
      naTela = s.escolhidas;
      if (selecionada !== null && !naTela.some((o) => o.id === selecionada)) selecionada = null;
      const cartoes = [
        cartao("Obras", inteiro(s.escolhidas.length), km1(s.kmTotal), "obras"),
        cartao("Propriedades atendidas", inteiro(s.nUpas), `${pct(s.nUpas, totalUpas)} do total`, "propriedades"),
        cartao("Produção atendida", reais(s.producaoValorRS), `${pct(s.producaoValorRS, totalValor)} · por ano`, "producao"),
      ];
      if (custoPorKm > 0) {
        const invest = s.kmTotal * custoPorKm;
        cartoes.push(cartao("Investimento estimado", reais(invest), s.nUpas > 0 ? `${reais(invest / s.nUpas)} por propriedade` : "—", "investimento"));
      }
      resumo.replaceChildren(...cartoes);
      nota.textContent =
        s.escolhidas.length === 0
          ? "Nenhuma obra cabe neste orçamento. Aumente os quilômetros."
          : `Cada propriedade conta uma vez. A ordem combina o ganho por quilômetro com a nota da calibração: passa à frente a obra que mais rende e que os pesos dizem importar mais. Cada linha mostra só o que ela ACRESCENTA às anteriores.${
              s.sobraKm >= KM_MINIMO_DA_OBRA ? ` Sobram ${km1(s.sobraKm)} que nenhuma obra restante aproveitaria.` : ""
            }`;
      contagem.textContent =
        s.escolhidas.length === 0
          ? "Nenhuma obra no plano."
          : `${plural(s.escolhidas.length, "obra", "obras")} no plano, na ordem de escolha: ganho por quilômetro ponderado pela nota. Clique no nome para ver a obra no mapa.`;
      pintarTabela(s.passos);
      botaoAdotar.disabled = s.escolhidas.length === 0;
      botaoCsv.disabled = s.escolhidas.length === 0;
    } else {
      const ordenadas = ordenarObras(obras, criterio);
      planoAtual = [];
      naTela = ordenadas.slice(0, TAMANHO_RANKING);
      if (selecionada !== null && !naTela.some((o) => o.id === selecionada)) selecionada = null;
      resumo.replaceChildren(cartao("Obras candidatas", inteiro(obras.length), `${inteiro(naTela.length)} listadas`, "candidatas"));
      nota.textContent = `Cada obra aparece por inteiro. Obras vizinhas atendem muitas das mesmas propriedades — para não contá-las duas vezes, use o plano por orçamento. Corredores abaixo de ${km1(KM_MINIMO_DA_OBRA)} não são tratados como obra.`;
      contagem.textContent = `As ${inteiro(naTela.length)} primeiras de ${plural(obras.length, "obra candidata", "obras candidatas")}. Clique no nome para ver a obra no mapa.`;
      pintarTabela(null);
      botaoAdotar.disabled = true;
      botaoCsv.disabled = naTela.length === 0;
    }
    const perfil = perfilDe(store.pesos);
    textoCalibracao.textContent = `Calibração em uso: ${perfil === null ? "própria (pesos ajustados à mão)" : perfil}. A nota de cada obra vem dos pesos; mude-os e esta lista acompanha.`;
    pintarFaixa();
    pintarMapa();
  };

  // --- Controles --------------------------------------------------------------------------------------
  // `input` e não `change`: o resumo acompanha o arrasto. O quadro de espera só evita recalcular duas vezes
  // no mesmo quadro quando o navegador dispara rajadas de eventos.
  let quadro = 0;
  sliderKm.input.addEventListener("input", () => {
    kmDisponivel = Number(sliderKm.input.value);
    sliderKm.valor.textContent = `${kmDisponivel} km`;
    cancelAnimationFrame(quadro);
    quadro = requestAnimationFrame(pintar);
  });
  entradaCusto.addEventListener("input", () => {
    const v = Number(entradaCusto.value);
    custoPorKm = Number.isFinite(v) && v > 0 ? v : 0;
    pintar();
  });
  seletorCriterio.select.addEventListener("change", () => {
    criterio = seletorCriterio.select.value as CriterioObra;
    selecionada = null;
    pintar();
  });

  botaoAdotar.addEventListener("click", () => {
    const ids = planoAtual.flatMap((p) => p.obra.segIds);
    atualizar({ plano: ids });
    estado.textContent = `${inteiro(ids.length)} trechos de ${inteiro(planoAtual.length)} obras enviados ao Plano de perenização.`;
  });
  botaoCsv.addEventListener("click", () => {
    void exportar();
  });

  async function exportar(): Promise<void> {
    try {
      const { baixarCsv, nomeDoArquivoDoPlano } = await import("../common/exportarCsv");
      const nome = nomeDoArquivoDoPlano(new Date());
      baixarCsv(nome, paraCsv(linhasDoCsv()));
      estadoCsv.textContent = `Arquivo ${nome} gerado neste computador.`;
    } catch (e) {
      console.warn("[IEA] falha ao exportar as obras", e);
      estadoCsv.textContent = "Não foi possível gerar o arquivo CSV.";
    }
  }

  /** As linhas do CSV, no modo em que a tela está. O plano leva o acumulado; o ranking, os números isolados. */
  function linhasDoCsv(): Record<string, string>[] {
    const comum = (o: Obra) => ({
      Obra: o.id,
      "Município(s)": o.municipios.join(", "),
      Revestimento: o.superficie,
      "Extensão (km)": num(o.extensaoKm, 2),
      "Intervenção sugerida": intervencaoSugerida(o),
      "Nota (calibração)": String(o.nota),
    });
    if (modo === "plano") {
      const linhas: Record<string, string>[] = planoAtual.map((p, i) => ({
        "Posição no plano": String(i + 1),
        ...comum(p.obra),
        "Propriedades novas": String(p.novasUpas),
        "Ganho da obra (R$/ano)": num(p.ganhoRS, 2),
        "Km acumulado": num(p.kmAcumulado, 2),
        "Propriedades acumuladas": String(p.upasAcumuladas),
        "Valor acumulado (R$/ano)": num(p.valorAcumuladoRS, 2),
        "Base da produção": VINTAGE_LUPA,
      }));
      const ultimo = planoAtual.at(-1);
      if (ultimo !== undefined)
        linhas.push({
          "Posição no plano": "",
          Obra: "TOTAL DO PLANO (propriedades e valor sem dupla contagem)",
          "Município(s)": "",
          Revestimento: "",
          "Extensão (km)": num(ultimo.kmAcumulado, 2),
          "Intervenção sugerida": "",
          "Nota (calibração)": "",
          "Propriedades novas": String(ultimo.upasAcumuladas),
          "Ganho da obra (R$/ano)": num(ultimo.valorAcumuladoRS, 2),
          "Km acumulado": num(ultimo.kmAcumulado, 2),
          "Propriedades acumuladas": String(ultimo.upasAcumuladas),
          "Valor acumulado (R$/ano)": num(ultimo.valorAcumuladoRS, 2),
          "Base da produção": VINTAGE_LUPA,
        });
      return linhas;
    }
    return naTela.map((o, i) => ({
      Posição: String(i + 1),
      ...comum(o),
      Propriedades: String(o.nUpas),
      "Produção (R$/ano)": num(o.producaoValorRS, 2),
      Índice: String(o.indice),
      "Base da produção": VINTAGE_LUPA,
    }));
  }

  container.replaceChildren(raiz);
  pintar();

  // --- Store ------------------------------------------------------------------------------------------
  let segmentosVistos = store.segmentos;
  let pesosVistos = store.pesos;
  let paginaVista = store.pagina;
  const cancelar = assinar((e) => {
    const recalcular = e.segmentos !== segmentosVistos || e.pesos !== pesosVistos;
    const trocouPagina = e.pagina !== paginaVista;
    segmentosVistos = e.segmentos;
    pesosVistos = e.pesos;
    paginaVista = e.pagina;
    if (recalcular) pintar();
    // A sobreposição só vive enquanto a página está aberta: roxo sobre a análise de aptidão seria ruído.
    else if (trocouPagina) pintarMapa();
  });
  desmontarAnterior = () => {
    cancelar();
    cancelAnimationFrame(quadro);
    opcoes.aoAtualizarMapa?.(null);
  };
  return desmontarAnterior;
}
