// Gráficos da sala de situação (Bloco V, D-036). Observable Plot é a ÚNICA biblioteca de gráficos
// permitida, e a doutrina anterior ("sem biblioteca de gráficos: SVG à mão") cede aqui — a exceção
// está registrada por escrito em docs/historico/fases/spec-fase3-sala-de-situacao.md §1.2, não é um descuido.
//
// TRÊS COISAS QUE ESTE MÓDULO EXISTE PARA GARANTIR, e que um gráfico escrito à mão perderia:
//
// 1. NENHUM LITERAL DE COR (V-002). Todo gráfico emite `var(--cor-…)` e quem resolve é o navegador.
//    Isso não é purismo: é o que faz a troca de tema sair de graça (o SVG não precisa ser redesenhado,
//    os tokens é que mudam de valor) e é o que permite ao teste AFIRMAR a regra, lendo o SVG renderizado
//    e exigindo que não haja hex nenhum lá dentro.
//
// 2. A CLASSE DO SVG É FIXA. Por padrão o Plot sorteia um sufixo por figura (`plot-d6a7b5`) e injeta um
//    `<style>` com ele. Sorteio quebra C-5 e faria o DOM mudar a cada render; `className` abaixo o
//    substitui por um nome estável, e o CSS do app veste a figura a partir dele.
//
// 3. TODO GRÁFICO ENTREGA OS NÚMEROS. A `tabela` de `moldura()` é obrigatória no tipo, de propósito. A
//    medição de contraste das quatro séries contra o vidro no pior caso devolve WARN com a obrigação
//    "visible labels or table view" — não é sugestão descartável. A tabela também é o caminho de quem
//    lê por leitor de tela, e é o canal textual que C-9 cobra quando o rótulo direto não cabe.
//
// O módulo é propositalmente FINO: ele não encapsula o Plot nem inventa uma gramática própria. Quem
// desenha chama o Plot direto e passa a especificação por `aplicarPadrao`, que injeta só os padrões da
// casa. Uma camada grossa aqui viraria uma segunda biblioteca para manter.

import type * as PlotNS from "@observablehq/plot";
import type { ClassePrioridade } from "../../domain/types";

/** Classe do `<svg>` gerado. Fixa: ver a razão 2 do cabeçalho. */
export const CLASSE_GRAFICO = "iea-grafico";

/**
 * As cores do padrão de amostragem, como referência de token — nunca como valor.
 * O padrão está escrito em docs/padrao-amostragem.md e os valores vivem em src/styles/tokens.css.
 */
export const CORES = {
  /** Categórica (identidade). Ordem FIXA, nunca ciclada; reservada às rotas alternativas (D-037). */
  serie: ["var(--cor-serie-1)", "var(--cor-serie-2)", "var(--cor-serie-3)", "var(--cor-serie-4)"],
  /** Sequencial (magnitude), do menor ao maior. Os degraus trocam de lado com o tema; o token não. */
  seq: ["var(--cor-seq-1)", "var(--cor-seq-2)", "var(--cor-seq-3)", "var(--cor-seq-4)", "var(--cor-seq-5)"],
  /** Divergente (polaridade). Três degraus, e só onde a POSIÇÃO também diz o sinal. */
  div: { neg: "var(--cor-div-neg)", neutro: "var(--cor-div-neutro)", pos: "var(--cor-div-pos)" },
  /** Tinta: eixo, grade e rótulo NUNCA vestem a cor da série. */
  eixo: "var(--cor-grafico-eixo)",
  grade: "var(--cor-grafico-grade)",
  texto: "var(--cor-texto)",
  textoFraco: "var(--cor-texto-fraco)",
} as const;

/**
 * Status (estado). Reservada: nunca vira "série 5". Espelha `CLASSES_PRIORIDADE` de config/theme.ts,
 * que é o que o mapa desenha — `tests/ui/padraoAmostragem.test.ts` trava os dois um contra o outro.
 *
 * Esta paleta REPROVA o teste categórico (pior par ΔE 13,7 em visão normal, 2,3 para protanopia) e
 * está aqui assim por ser escala ordenada, isenta por escopo. Ela só se sustenta porque viaja sempre
 * com rótulo e ordem: um gráfico de prioridade sem rótulo não fica mais limpo, fica ilegível.
 */
export const COR_DE_STATUS: Readonly<Record<ClassePrioridade, string>> = Object.freeze({
  Crítica: "var(--cor-status-critica)",
  Alta: "var(--cor-status-alta)",
  Média: "var(--cor-status-media)",
  Baixa: "var(--cor-status-baixa)",
});

/** A ordem em que a gravidade se lê, da mais grave para a menos. É o canal "ordem" de C-9. */
export const ORDEM_DE_STATUS: readonly ClassePrioridade[] = ["Crítica", "Alta", "Média", "Baixa"];

type ModuloPlot = typeof PlotNS;
let promessa: Promise<ModuloPlot> | null = null;

/**
 * Carrega o Plot sob demanda (C-8) e uma vez só. O `import()` é dinâmico porque o Plot carrega o d3
 * junto e não tem o que fazer no bundle de boot: nenhuma página inicial desenha gráfico.
 */
export function carregarPlot(): Promise<ModuloPlot> {
  promessa ??= import("@observablehq/plot");
  return promessa;
}

/** Só para o teste: devolve o módulo ao estado "nunca carregado". */
export function esquecerPlot(): void {
  promessa = null;
}

/**
 * Injeta os padrões da casa numa especificação do Plot. O que entra:
 *
 * - `className` fixo (razão 2 do cabeçalho);
 * - `style` sem cor nenhuma: fonte e tinta vêm por herança do CSS.
 *
 * A TINTA DO EIXO NÃO ENTRA AQUI, e isso é deliberado. Os eixos do Plot são marcos implícitos, não
 * opções de escala — mandar `stroke` em `x`/`y` não os pinta, só adiciona uma opção que a escala não
 * conhece. Quem os veste é o CSS, por `[aria-label$="axis tick"]` em app.css. O efeito colateral é
 * bom: assim o SVG sai sem COR ALGUMA nos eixos, e a troca de tema os alcança como alcança o resto.
 *
 * O que também NÃO entra: nada que decida a forma do gráfico. Escolher barra, linha ou ponto é do
 * chamador; esta função só garante que, escolhida a forma, ela se pareça com as outras da aplicação.
 */
export function aplicarPadrao(opcoes: PlotNS.PlotOptions): PlotNS.PlotOptions {
  // `style` do Plot aceita objeto OU string de CSS. Só o objeto se mescla; uma string substituiria os
  // padrões em silêncio, então ela é recusada aqui em vez de apagá-los sem avisar.
  const estilo = opcoes.style;
  if (typeof estilo === "string") throw new Error("aplicarPadrao: use `style` como objeto, não como string de CSS.");
  return {
    ...opcoes,
    className: CLASSE_GRAFICO,
    // 12px, e não os 11 de `--texto-rotulo`: a página é para sala de situação, vista de longe, e o
    // desenho do Plot não é reescalado (ver LARGURA_FIGURA_PX), então o que se pede aqui é o que se lê.
    style: { fontFamily: "inherit", fontSize: "12px", background: "transparent", ...(estilo ?? {}) },
  } as PlotNS.PlotOptions;
}

export interface ItemDeLegenda {
  readonly rotulo: string;
  /** Referência de token (`var(--cor-…)`), nunca um literal. */
  readonly cor: string;
}

/** Os números por trás do desenho. Obrigatória: ver a razão 3 do cabeçalho. */
export interface Tabela {
  readonly colunas: readonly string[];
  readonly linhas: readonly (readonly string[])[];
}

export interface OpcoesDaFigura {
  readonly titulo: string;
  /** Uma linha dizendo o que o gráfico responde. Vira a descrição visível da figura. */
  readonly descricao: string;
  /** Presente a partir de DUAS séries; com uma série o título já a nomeia. */
  readonly legenda?: readonly ItemDeLegenda[];
  readonly tabela: Tabela;
}

export interface Figura {
  /** O `<figure>` pronto para entrar na página. */
  readonly elemento: HTMLElement;
  /** Onde o `<svg>` do Plot entra. Trocar o conteúdo daqui redesenha só o gráfico. */
  readonly alvo: HTMLElement;
}

const criar = <K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string): HTMLElementTagNameMap[K] => {
  const el = document.createElement(tag);
  if (classe !== undefined) el.className = classe;
  return el;
};

/**
 * A moldura de toda figura: título, descrição, legenda (quando há duas séries ou mais), o lugar do
 * desenho e a tabela de números dentro de um `<details>`.
 *
 * A legenda é construída à mão, e não pelo `Plot.legend()`, por dois motivos: o swatch precisa receber
 * `var(--cor-…)` como os marcos recebem (senão a legenda e o gráfico divergiriam ao trocar o tema), e
 * o teste precisa poder ler rótulo e cor do DOM em vez de inferi-los de uma escala.
 */
export function moldura(o: OpcoesDaFigura): Figura {
  const figura = criar("figure", "iea-figura");
  const cab = criar("figcaption", "iea-figura__cab");
  const titulo = criar("span", "iea-figura__titulo");
  titulo.textContent = o.titulo;
  const descricao = criar("span", "iea-figura__descricao");
  descricao.textContent = o.descricao;
  cab.append(titulo, descricao);
  figura.append(cab);

  if (o.legenda !== undefined && o.legenda.length > 0) {
    const lista = criar("ul", "iea-figura__legenda");
    lista.setAttribute("aria-label", `Legenda de ${o.titulo}`);
    for (const item of o.legenda) {
      const li = criar("li");
      const marca = criar("span", "iea-figura__marca");
      marca.style.background = item.cor;
      marca.setAttribute("aria-hidden", "true");
      const rotulo = criar("span");
      rotulo.textContent = item.rotulo;
      li.append(marca, rotulo);
      lista.append(li);
    }
    figura.append(lista);
  }

  const alvo = criar("div", "iea-figura__desenho");
  // O desenho é decorativo PARA O LEITOR DE TELA: quem lê por áudio recebe a tabela, que tem os mesmos
  // números. Anunciar o SVG também faria a pessoa ouvir duas vezes a mesma coisa, uma delas pior.
  alvo.setAttribute("role", "presentation");
  figura.append(alvo);

  const detalhes = criar("details", "iea-figura__numeros");
  const resumo = criar("summary");
  resumo.textContent = "Ver os números";
  const tabela = criar("table");
  const thead = criar("thead");
  const trCab = criar("tr");
  for (const c of o.tabela.colunas) {
    const th = criar("th");
    th.scope = "col";
    th.textContent = c;
    trCab.append(th);
  }
  thead.append(trCab);
  const tbody = criar("tbody");
  for (const linha of o.tabela.linhas) {
    const tr = criar("tr");
    linha.forEach((celula, i) => {
      if (i === 0) {
        const th = criar("th");
        th.scope = "row";
        th.textContent = celula;
        tr.append(th);
      } else {
        const td = criar("td");
        td.textContent = celula;
        tr.append(td);
      }
    });
    tbody.append(tr);
  }
  tabela.append(thead, tbody);
  // Um <details> não vira caixa de rolagem no Chrome: a matriz município × cadeia (9 colunas) passava 303 px da figura.
  // Quem rola é este invólucro, focável e nomeado, para a rolagem também funcionar no teclado e no leitor de tela.
  const rolagem = criar("div", "iea-figura__rolagem");
  rolagem.tabIndex = 0;
  rolagem.setAttribute("role", "region");
  rolagem.setAttribute("aria-label", `Números de ${o.titulo}`);
  rolagem.append(tabela);
  detalhes.append(resumo, rolagem);
  figura.append(detalhes);

  return { elemento: figura, alvo };
}

/** Troca o desenho de uma figura, preservando moldura, legenda e tabela. */
export function desenharEm(alvo: HTMLElement, svg: SVGSVGElement | HTMLElement): void {
  alvo.replaceChildren(svg);
}

/** Inteiro com separador de milhar brasileiro. Um lugar só, para os eixos não divergirem da tabela. */
export const inteiroBR = (n: number): string => Math.round(n).toLocaleString("pt-BR");

/** Reais arredondados, sem centavos: a demonstração nunca mostra precisão que não tem. */
export const reaisBR = (n: number): string => `R$ ${inteiroBR(n)}`;

/**
 * Reais em escala curta, para RÓTULO DENTRO DE GRÁFICO: "R$ 1,60 bi" no lugar de "R$ 1.602.545.984".
 *
 * Não é preferência de estilo. Medido no navegador: o rótulo por extenso da maior cadeia não cabia na
 * margem da figura e saía cortado ("R$ 1.602.545.98…"), que é pior que arredondar — um número cortado
 * não é um número. A precisão não se perde: ela está na tabela de "Ver os números", que é obrigatória
 * em toda figura justamente para o desenho poder ser legível sem mentir.
 */
export function reaisCompactoBR(n: number): string {
  const abs = Math.abs(n);
  const fmt = (v: number, casas: number): string => v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
  if (abs >= 1_000_000_000) return `R$ ${fmt(n / 1_000_000_000, 2)} bi`;
  if (abs >= 1_000_000) return `R$ ${fmt(n / 1_000_000, 0)} mi`;
  if (abs >= 1_000) return `R$ ${fmt(n / 1_000, 0)} mil`;
  return reaisBR(n);
}
