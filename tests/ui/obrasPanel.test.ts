/*
 * O painel de Obras de perenização: o que o gestor vê e faz.
 *
 * O domínio (ranking, seleção por orçamento, união de propriedades) é coberto em `tests/domain/obras.test.ts`.
 * Aqui entra o que só existe na tela: o plano padrão aparece sem nenhum clique, o orçamento mexe no resultado,
 * UMA linha é um clique que destaca a obra no mapa e aproxima a vista, a sobreposição some quando a página
 * fecha, e "Adotar como plano" substitui o clicar trecho a trecho.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SEED_PADRAO } from "../../src/config/app.config";
import { reais } from "../../src/config/fatores";
import { gerarCenario } from "../../src/data/scenario";
import { agruparEmCorredores } from "../../src/domain/corredores";
import { construirGrafo } from "../../src/domain/graph";
import { construirObras, ordenarObras, type Obra } from "../../src/domain/obras";
import { contextoDe } from "../../src/domain/scoring";
import type { CenarioServido } from "../../src/domain/types";
import { PERFIS } from "../../src/domain/weights";
import { pontuar } from "../../src/state/selectors";
import { tomarPedido } from "../../src/state/interdicaoPedido";
import { atualizar, definirCenario, reiniciarStore, store } from "../../src/state/store";
import {
  KM_PADRAO,
  TAMANHO_RANKING,
  montarObrasPanel,
  type DadosDoMapaObras,
  type FonteDoPainelObras,
} from "../../src/ui/panels/ObrasPanel";

// O painel recebe o cenário por opção: `cenarioAtual` GERARIA o cenário no navegador se nada estivesse carregado.
vi.mock("../../src/data/repository", async (original) => ({
  ...(await original<typeof import("../../src/data/repository")>()),
  cenarioAtual: vi.fn(() => {
    throw new Error("cenarioAtual chamado");
  }),
}));

let cenario: CenarioServido;
let fonte: FonteDoPainelObras;
let obras: Obra[];
beforeAll(() => {
  cenario = gerarCenario(SEED_PADRAO);
  fonte = { segmentos: cenario.segmentos, nos: cenario.nos, upas: cenario.upas };
  const ctx = contextoDe(cenario.segmentos);
  const pontuados = pontuar(cenario.segmentos, PERFIS.Equilibrado, ctx);
  obras = construirObras(agruparEmCorredores(cenario.segmentos, construirGrafo(cenario.segmentos, cenario.nos)), pontuados, cenario.upas, ctx);
});

let raiz: HTMLElement;
let mapa: (DadosDoMapaObras | null)[];
let enquadrou: (readonly (readonly [number, number])[][])[];
let desmontar: (() => void) | undefined;

beforeEach(() => {
  localStorage.clear();
  reiniciarStore();
  definirCenario(cenario.segmentos);
  atualizar({ pagina: "obras" });
  // O slider agenda a repintura num quadro: aqui o quadro é imediato, para o teste não depender de relógio.
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    cb(0);
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
  document.body.innerHTML = "";
  raiz = document.createElement("div");
  document.body.append(raiz);
  mapa = [];
  enquadrou = [];
  desmontar = montarObrasPanel(raiz, {
    cenario: fonte,
    aoAtualizarMapa: (d) => mapa.push(d),
    aoEnquadrar: (p) => enquadrou.push(p as never),
  });
});
afterEach(() => {
  desmontar?.();
  vi.unstubAllGlobals();
});

const linhas = (): HTMLElement[] => [...raiz.querySelectorAll<HTMLElement>(".iea-obra")];
/** O texto de uma coluna da linha (`data-col`): a tabela de baixo tem uma célula por número. */
const celula = (l: HTMLElement, col: string): string => l.querySelector(`[data-col="${col}"]`)?.textContent ?? "";
const colunas = (): string[] => [...raiz.querySelectorAll('table[data-campo="obras"] thead th')].map((th) => th.textContent ?? "");
const cartao = (c: string): string => raiz.querySelector(`[data-campo="${c}"]`)?.textContent ?? "";
const slider = (): HTMLInputElement => raiz.querySelector<HTMLInputElement>('input[data-campo="km"]')!;
const botaoModo = (m: string): HTMLButtonElement => raiz.querySelector<HTMLButtonElement>(`[data-modo="${m}"]`)!;
const ultimoMapa = (): DadosDoMapaObras | null => mapa.at(-1) ?? null;
const mudarSlider = (km: number): void => {
  slider().value = String(km);
  slider().dispatchEvent(new Event("input", { bubbles: true }));
};

describe("o plano padrão responde sem nenhum clique", () => {
  it("abre em modo plano, com o orçamento padrão e uma lista de obras já pronta", () => {
    expect(botaoModo("plano").getAttribute("aria-pressed")).toBe("true");
    expect(Number(slider().value)).toBe(KM_PADRAO);
    expect(linhas().length).toBeGreaterThan(0);
    expect(cartao("obras")).toMatch(/\d/);
    expect(cartao("propriedades")).toContain("do total");
    expect(cartao("producao")).toContain("R$");
  });

  it("a produção exibida leva o chip de vintage do LUPA (C-2)", () => {
    expect(raiz.querySelector("iea-vintage-chip")).not.toBeNull();
  });

  it("cada linha diz o que a obra ACRESCENTA, o acumulado e a intervenção", () => {
    const primeira = linhas()[0]!;
    expect(celula(primeira, "novas")).toMatch(/^\+[\d.]+$/);
    expect(celula(primeira, "ganho")).toMatch(/^\+R\$/);
    expect(celula(primeira, "acumulado")).toMatch(/\d+% · \d+%/);
    expect(celula(primeira, "intervencao")).toMatch(/drenagem/);
  });

  it("a lista é uma tabela: cabeçalho de coluna, nome da obra como cabeçalho de linha e números à direita", () => {
    expect(colunas()).toEqual(["Nº", "Obra", "Revestimento", "Intervenção sugerida", "Classe", "Nota", "Propriedades novas", "Ganho/ano", "Acumulado (propriedades · produção)"]);
    const t = raiz.querySelector('table[data-campo="obras"]')!;
    expect(t.querySelector('tbody th[scope="row"] button[data-obra]')).not.toBeNull();
    expect(t.querySelector("td.iea-grade__num")).not.toBeNull();
  });

  it("a barra da tabela diz quantas obras e leva o CSV", () => {
    const barra = raiz.querySelector(".iea-grade__ferramentas")!;
    expect(barra.querySelector('[data-campo="contagem"]')?.textContent).toMatch(/\d+ obras?/);
    expect(barra.querySelector('button[data-acao="csv"]')).not.toBeNull();
  });

  it("desenha o plano no mapa assim que monta, com a obra de número 1 primeiro", () => {
    const d = ultimoMapa();
    expect(d).not.toBeNull();
    expect(d!.obras.length).toBe(linhas().length);
    expect(d!.obras[0]!.ordem).toBe(1);
    expect(d!.destaque).toBeNull();
    expect(d!.obras[0]!.paths.length).toBeGreaterThan(0);
  });
});

describe("o orçamento em quilômetros", () => {
  it("menos quilômetros, menos obras — e o resumo acompanha", () => {
    const antes = linhas().length;
    mudarSlider(30);
    expect(linhas().length).toBeLessThan(antes);
    expect(cartao("obras")).toMatch(/\d+ km|\d,\d km/);
  });

  it("o texto do slider mostra o valor corrente", () => {
    mudarSlider(250);
    expect(raiz.querySelector(".iea-slider-caixa__valor")?.textContent).toContain("250");
  });

  it("informar o custo por km acrescenta o investimento estimado, e só então", () => {
    expect(cartao("investimento")).toBe("");
    const custo = raiz.querySelector<HTMLInputElement>('input[data-campo="custo-km"]')!;
    custo.value = "150000";
    custo.dispatchEvent(new Event("input", { bubbles: true }));
    expect(cartao("investimento")).toContain("R$");
    expect(cartao("investimento")).toContain("por propriedade");
    custo.value = "";
    custo.dispatchEvent(new Event("input", { bubbles: true }));
    expect(cartao("investimento")).toBe("");
  });
});

describe("clicar numa obra", () => {
  it("destaca a obra no mapa e aproxima a vista dos traçados dela", () => {
    const alvo = linhas()[2]!;
    const id = alvo.dataset["id"]!;
    alvo.querySelector<HTMLButtonElement>("button")!.click();
    expect(ultimoMapa()!.destaque).toBe(id);
    expect(enquadrou).toHaveLength(1);
    expect(enquadrou[0]!.length).toBeGreaterThan(0);
  });

  it("marca só a linha clicada como pressionada", () => {
    linhas()[1]!.querySelector<HTMLButtonElement>("button")!.click();
    const pressionadas = raiz.querySelectorAll('[aria-pressed="true"][data-obra]');
    expect(pressionadas).toHaveLength(1);
    expect(pressionadas[0]!.getAttribute("data-obra")).toBe(linhas()[1]!.dataset["id"]);
  });
});

describe("a sobreposição acompanha a página", () => {
  it("fechar a página esvazia o mapa; voltar a desenha de novo", () => {
    expect(ultimoMapa()).not.toBeNull();
    atualizar({ pagina: "ranking" });
    expect(ultimoMapa()).toBeNull();
    atualizar({ pagina: "obras" });
    expect(ultimoMapa()).not.toBeNull();
  });

  it("desmontar esvazia o mapa", () => {
    desmontar!();
    desmontar = undefined;
    expect(ultimoMapa()).toBeNull();
  });
});

describe("Adotar como plano", () => {
  it("manda para o Plano todos os trechos das obras escolhidas, de uma vez", () => {
    expect(store.plano).toHaveLength(0);
    raiz.querySelector<HTMLButtonElement>('[data-acao="adotar"]')!.click();
    expect(store.plano.length).toBeGreaterThan(linhas().length); // uma obra é mais de um trecho
    const primeira = obras.find((o) => o.id === linhas()[0]!.dataset["id"])!;
    for (const seg of primeira.segIds) expect(store.plano, `${seg} ficou de fora`).toContain(seg);
    expect(raiz.querySelector(".iea-obras__estado")!.textContent).toContain("enviados ao Plano");
  });
});

describe("o ranking", () => {
  const abrirRanking = (): void => botaoModo("ranking").click();

  it("lista as primeiras obras, esconde o orçamento e o botão de adotar, e avisa da sobreposição", () => {
    abrirRanking();
    expect(botaoModo("ranking").getAttribute("aria-pressed")).toBe("true");
    expect(linhas()).toHaveLength(TAMANHO_RANKING);
    expect(slider().closest("[hidden]")).not.toBeNull();
    expect(raiz.querySelector<HTMLElement>('[data-acao="adotar"]')!.hidden).toBe(true);
    expect(raiz.querySelector(".iea-obras__nota")!.textContent).toContain("mesmas propriedades");
  });

  it("trocar o critério reordena: a primeira linha é a obra de mais propriedades", () => {
    abrirRanking();
    const select = raiz.querySelector<HTMLSelectElement>('select[data-campo="criterio"]')!;
    select.value = "propriedades";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    expect(linhas()[0]!.dataset["id"]).toBe(ordenarObras(obras, "propriedades")[0]!.id);
  });

  it("no ranking cada linha mostra os números da obra inteira, sem acumulado", () => {
    abrirRanking();
    expect(colunas()).toEqual(["Nº", "Obra", "Revestimento", "Intervenção sugerida", "Classe", "Nota", "Propriedades", "Produção/ano", "Índice"]);
    const l = linhas()[0]!;
    const o = obras.find((x) => x.id === l.dataset["id"])!;
    expect(celula(l, "acumulado")).toBe("");
    expect(celula(l, "propriedades")).toBe(o.nUpas.toLocaleString("pt-BR"));
    expect(celula(l, "producao")).toBe(reais(o.producaoValorRS));
  });

  it("só desenha no mapa as primeiras obras, para não virar confete", () => {
    abrirRanking();
    expect(ultimoMapa()!.obras.length).toBeLessThanOrEqual(20);
  });
});

describe("as três zonas: controles à esquerda, resultado à direita, obras embaixo", () => {
  let resultados: HTMLElement;
  let tabela: HTMLElement;
  beforeEach(() => {
    desmontar?.();
    resultados = document.createElement("div");
    tabela = document.createElement("div");
    document.body.append(resultados, tabela);
    mapa = [];
    desmontar = montarObrasPanel(raiz, { cenario: fonte, aoAtualizarMapa: (d) => mapa.push(d), zonas: { resultados, tabela } });
  });

  it("a esquerda fica com os controles da pergunta: modo, orçamento, custo e critério", () => {
    expect(raiz.querySelector('[data-modo="plano"]')).not.toBeNull();
    expect(raiz.querySelector('input[data-campo="km"]')).not.toBeNull();
    expect(raiz.querySelector('input[data-campo="custo-km"]')).not.toBeNull();
    expect(raiz.querySelector('select[data-campo="criterio"]')).not.toBeNull();
    expect(raiz.querySelector(".iea-obra")).toBeNull();
    expect(raiz.querySelector('[data-campo="obras"]')).toBeNull();
  });

  it("a direita fica com o resultado: cartões, a nota, Adotar como plano e a obra escolhida", () => {
    expect(resultados.querySelector('[data-campo="propriedades"]')?.textContent).toContain("do total");
    expect(resultados.querySelector('[data-acao="adotar"]')).not.toBeNull();
    expect(resultados.querySelector(".iea-obras__faixa")).not.toBeNull();
    expect(resultados.querySelector(".iea-obras__nota")?.textContent).toMatch(/\w/);
  });

  it("embaixo fica a tabela das obras, com a contagem e o CSV", () => {
    expect(tabela.querySelectorAll(".iea-obra").length).toBeGreaterThan(0);
    expect(tabela.querySelector('button[data-acao="csv"]')).not.toBeNull();
  });

  it("clicar numa obra da tabela de baixo nomeia a obra na faixa da direita", () => {
    tabela.querySelector<HTMLButtonElement>("[data-obra]")!.click();
    const faixa = resultados.querySelector<HTMLElement>(".iea-obras__faixa")!;
    expect(faixa.hidden).toBe(false);
    expect(faixa.textContent).toContain("Obra selecionada:");
  });
});

describe("a calibração de pesos muda a ordem das obras", () => {
  const ids = (): string[] => linhas().map((l) => l.dataset["id"]!);

  it("o plano escolhe de outro jeito quando os pesos mudam", () => {
    const antes = ids();
    atualizar({ pesos: { ...PERFIS["Foco em inclusão"] } });
    expect(ids()).not.toEqual(antes);
  });

  it("cada linha mostra a nota da obra, que é a da calibração atual", () => {
    const l = linhas()[0]!;
    const o = obras.find((x) => x.id === l.dataset["id"])!;
    expect(celula(l, "nota")).toBe(String(o.nota));
  });

  it("o ranking abre pela nota da calibração: a primeira linha é a de nota mais alta", () => {
    botaoModo("ranking").click();
    expect(raiz.querySelector<HTMLSelectElement>('select[data-campo="criterio"]')!.value).toBe("nota");
    expect(linhas()[0]!.dataset["id"]).toBe(ordenarObras(obras, "nota")[0]!.id);
  });

  it("a nota explica a ordem do plano em texto", () => {
    expect(raiz.querySelector(".iea-obras__nota")!.textContent).toMatch(/nota da calibração/);
  });

  it("a faixa da calibração nomeia o perfil em uso e leva à página de pesos", () => {
    const faixa = (): string => raiz.querySelector('[data-campo="calibracao"]')?.textContent ?? "";
    expect(faixa()).toContain("Equilibrado");
    atualizar({ pesos: { ...PERFIS["Foco em custo"] } });
    expect(faixa()).toContain("Foco em custo");
    atualizar({ pesos: { ...PERFIS.Equilibrado, F1: 1 } });
    expect(faixa()).toMatch(/própria/);
    raiz.querySelector<HTMLButtonElement>('button[data-acao="calibracao"]')!.click();
    expect(store.pagina).toBe("pesos");
  });
});

describe("sem cenário", () => {
  it("diz que está aguardando, e não quebra nem desenha", () => {
    reiniciarStore(); // contexto nulo, como no boot
    desmontar?.();
    mapa = [];
    desmontar = montarObrasPanel(raiz, { cenario: fonte, aoAtualizarMapa: (d) => mapa.push(d) });
    expect(raiz.textContent).toContain("Aguardando o cenário");
    expect(linhas()).toHaveLength(0);
    expect(ultimoMapa()).toBeNull();
  });
});

describe("simular a interdição de uma obra", () => {
  it("sem obra escolhida a faixa não aparece; ao escolher, ela nomeia a obra", () => {
    const faixa = raiz.querySelector<HTMLElement>(".iea-obras__faixa")!;
    expect(faixa.hidden).toBe(true);
    raiz.querySelector<HTMLButtonElement>("[data-obra]")!.click();
    expect(faixa.hidden).toBe(false);
    expect(faixa.textContent).toContain("Obra selecionada:");
  });

  it("o botão pede a interdição de TODOS os trechos da obra e abre a página de Interdição", () => {
    tomarPedido();
    const primeira = raiz.querySelector<HTMLButtonElement>("[data-obra]")!;
    const obra = obras.find((o) => o.id === primeira.dataset["obra"])!;
    primeira.click();
    raiz.querySelector<HTMLButtonElement>('button[data-acao="interdicao"]')!.click();
    expect(store.pagina).toBe("interdicao");
    const pedido = tomarPedido()!;
    expect([...pedido.segIds]).toEqual([...obra.segIds]);
    expect(pedido.rotulo).toMatch(/^Obra /);
  });

  it("mudar de modo desmarca a obra e esconde a faixa", () => {
    raiz.querySelector<HTMLButtonElement>("[data-obra]")!.click();
    raiz.querySelector<HTMLButtonElement>('[data-modo="ranking"]')!.click();
    expect(raiz.querySelector<HTMLElement>(".iea-obras__faixa")!.hidden).toBe(true);
  });
});
