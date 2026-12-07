import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SEED_PADRAO } from "../../src/config/app.config";
import { gerarCenario } from "../../src/data/scenario";
import { CADEIAS_ORDEM } from "../../src/domain/cadeias";
import type { Cenario } from "../../src/domain/types";
import { SERIE_SIDRA } from "../../src/data/sidra";
import { definirCenario, reiniciarStore, store } from "../../src/state/store";
import { CLASSE_GRAFICO } from "../../src/ui/common/grafico";
import {
  curvaDeAtendimento,
  degrauSequencial,
  desvioDaMedia,
  faixasDaRampa,
  LARGURA_FIGURA_PX,
  LARGURA_FIGURA_ZONA_PX,
  matrizMunicipioCadeia,
  mediaRegional,
  quebrasPorQuantil,
  montarPanoramaPanel,
  valorPorCadeia,
  valorPorMunicipio,
  type PainelPanorama,
} from "../../src/ui/panels/PanoramaPanel";

/*
 * A PÁGINA PANORAMA (V-006) E O PADRÃO DE AMOSTRAGEM EM USO (V-001 a V-005, V-007).
 *
 * O QUE É FÁCIL TESTAR ERRADO AQUI. "A página monta e tem seis `<figure>`" passa com seis gráficos
 * ilegíveis: cor cravada em hex, legenda sem rótulo, número nenhum para quem lê por áudio, e as
 * quatro faixas categóricas gastas numa figura que não é rota. Nada disso quebraria uma contagem de
 * elementos. Então o que está travado aqui são as REGRAS do padrão, lidas do DOM renderizado:
 *
 *   - o SVG sai sem literal de cor nenhum (V-002), porque quem resolve a cor é o navegador;
 *   - toda figura entrega os números, e eles existem ANTES de qualquer desenho (C-9, C-15);
 *   - as quatro categóricas NÃO são gastas nesta página — elas são das rotas (D-037);
 *   - a série do IBGE e a projeção do cenário são figuras SEPARADAS (C-19, "um número tem uma fonte só").
 *
 * `cenarioAtual` é mockado para EXPLODIR: se alguma mudança fizer a página buscar o cenário sozinha em
 * vez de receber o injetado, o teste acusa em vez de gerar um cenário inteiro em silêncio.
 */
vi.mock("../../src/data/repository", async (original) => ({
  ...(await original<typeof import("../../src/data/repository")>()),
  cenarioAtual: vi.fn(() => {
    throw new Error("cenarioAtual chamado: a página deveria ter recebido o cenário injetado");
  }),
}));

let cenario: Cenario;
beforeAll(() => {
  cenario = gerarCenario(SEED_PADRAO);
});

let raiz: HTMLElement;
let painel: PainelPanorama;
const montar = (): PainelPanorama => {
  reiniciarStore();
  definirCenario(cenario.segmentos);
  document.body.innerHTML = "";
  raiz = document.createElement("div");
  document.body.append(raiz);
  painel = montarPanoramaPanel(raiz, { cenario });
  return painel;
};

const figuras = (): HTMLElement[] => [...raiz.querySelectorAll<HTMLElement>("figure.iea-figura")];
// SÓ os desenhos do Plot. A página também tem SVG de ÍCONE (as cadeias trazem a marca do registro do
// M1), e varrer `svg` solto faria as asserções de cor e de classe baterem no ícone errado.
const svgs = (): SVGSVGElement[] => [...raiz.querySelectorAll<SVGSVGElement>(".iea-figura__desenho svg")];
const textoDaPagina = (): string => raiz.textContent ?? "";

describe("as contas da página, que são o que os gráficos desenham", () => {
  it("valorPorMunicipio cobre os 24 municípios, do maior para o menor, sem empate ambíguo", () => {
    const linhas = valorPorMunicipio(cenario.upas);
    expect(linhas.length).toBe(cenario.municipios.length);
    const valores = linhas.map((l) => l.valorRS);
    expect(valores).toEqual([...valores].sort((a, b) => b - a));
    expect(new Set(linhas.map((l) => l.municipio)).size).toBe(linhas.length);
    // A soma por município tem de fechar com a soma das propriedades: nenhuma UPA caiu fora do agrupamento.
    const total = cenario.upas.reduce((a, u) => a + u.valorProducaoRS, 0);
    expect(valores.reduce((a, b) => a + b, 0)).toBeCloseTo(total, 3);
  });

  it("o desvio da média soma zero — é o que prova que a referência é a média, e não um chute", () => {
    const linhas = valorPorMunicipio(cenario.upas);
    const media = mediaRegional(linhas);
    expect(media).toBeGreaterThan(0);
    const soma = desvioDaMedia(linhas).reduce((a, d) => a + (d.valorRS - media), 0);
    expect(Math.abs(soma)).toBeLessThan(1);
    // E há município dos dois lados: uma divergente com tudo de um lado é uma barra comum mal rotulada.
    const desvios = desvioDaMedia(linhas);
    expect(desvios.some((d) => d.desvioPct > 0)).toBe(true);
    expect(desvios.some((d) => d.desvioPct < 0)).toBe(true);
  });

  it("valorPorCadeia devolve as OITO cadeias, mesmo a que não tiver nenhuma propriedade", () => {
    // Uma cadeia ausente é informação ("aqui não se produz isso"); omiti-la a esconderia.
    const linhas = valorPorCadeia(cenario.upas);
    expect(linhas.map((l) => l.cadeia).sort()).toEqual([...CADEIAS_ORDEM].sort());
    expect(linhas.every((l) => l.nome.trim().length > 0)).toBe(true);
  });

  it("a matriz é município × cadeia completa, com zero onde a cadeia não existe", () => {
    const nomes = valorPorMunicipio(cenario.upas).map((l) => l.municipio);
    const m = matrizMunicipioCadeia(cenario.upas, nomes);
    expect(m.length).toBe(nomes.length * CADEIAS_ORDEM.length);
    expect(m.every((c) => Number.isFinite(c.valorRS) && c.valorRS >= 0)).toBe(true);
  });

  it("as quebras são QUANTIS dos valores positivos, e são quatro", () => {
    const q = quebrasPorQuantil([0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(q.length).toBe(4);
    expect(q).toEqual([...q].sort((a, b) => a - b));
    expect(quebrasPorQuantil([])).toEqual([]);
    expect(quebrasPorQuantil([0, 0, 0])).toEqual([]);
  });

  it("o degrau fica dentro da rampa, inclusive nos extremos e sem quebras", () => {
    const q = quebrasPorQuantil([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
    expect(degrauSequencial(0, q)).toBe(0);
    expect(degrauSequencial(-5, q)).toBe(0);
    expect(degrauSequencial(100, q)).toBe(4);
    expect(degrauSequencial(50, [])).toBe(0); // sem quebras não há rampa, e não há divisão por zero
    for (const v of [1, 10, 25, 55, 99, 1000]) {
      const d = degrauSequencial(v, q);
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d).toBeLessThanOrEqual(4);
    }
  });

  it("A MATRIZ USA OS CINCO DEGRAUS com os dados reais — foi assim que o banho de cor apareceu", () => {
    // ESTA é a asserção que a primeira versão não tinha. Com faixas de largura igual, a célula maior
    // (um fora-de-série) jogava TODAS as outras no degrau 0 e a matriz saía de uma cor só. Nada de
    // configuração reprovava: a legenda estava certa, a escala estava certa, e a tela estava errada.
    const nomes = valorPorMunicipio(cenario.upas).map((l) => l.municipio);
    const matriz = matrizMunicipioCadeia(cenario.upas, nomes);
    const quebras = quebrasPorQuantil(matriz.map((c) => c.valorRS));
    const usados = new Set(matriz.map((c) => degrauSequencial(c.valorRS, quebras)));
    expect(usados.size, `a matriz usou só ${usados.size} degrau(s): é banho de cor, não leitura`).toBe(5);
  });

  it("cada degrau da rampa tem rótulo em texto — é o canal de C-9 da matriz", () => {
    const faixas = faixasDaRampa(quebrasPorQuantil([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]));
    expect(faixas.length).toBe(5);
    expect(new Set(faixas.map((f) => f.rotulo)).size).toBe(5);
    expect(faixas.every((f) => f.rotulo.trim().length > 0)).toBe(true);
    // Sem dados positivos a legenda diz isso, em vez de inventar cinco faixas vazias.
    expect(faixasDaRampa([])).toEqual([{ degrau: 0, rotulo: "sem produção no cenário" }]);
  });

  it("a curva de atendimento cresce com o limiar e nunca passa de 100%", () => {
    // É a projeção por cenário (V-007): afrouxar a régua só pode INCLUIR propriedade, nunca excluir.
    const curva = curvaDeAtendimento(cenario.upas);
    const pcts = curva.map((p) => p.pct);
    expect(pcts).toEqual([...pcts].sort((a, b) => a - b));
    expect(Math.max(...pcts)).toBeLessThanOrEqual(100);
    expect(Math.min(...pcts)).toBeGreaterThan(0);
  });
});

describe("os números chegam antes do desenho, e não dependem dele (C-9, C-15)", () => {
  beforeEach(() => {
    montar();
  });

  it("as seis figuras e todas as tabelas já existem SÍNCRONAS, sem esperar o Plot", () => {
    // Nada de `await` aqui, de propósito: este é o estado da página no instante em que ela é montada.
    expect(figuras().length).toBe(6);
    for (const f of figuras()) {
      expect(f.querySelector("figcaption .iea-figura__titulo")?.textContent?.trim()).toBeTruthy();
      expect(f.querySelector("figcaption .iea-figura__descricao")?.textContent?.trim()).toBeTruthy();
      const linhas = f.querySelectorAll("details.iea-figura__numeros tbody tr");
      expect(linhas.length, "figura sem números na tabela").toBeGreaterThan(0);
    }
    expect(svgs().length, "o desenho ainda não deveria existir").toBe(0);
  });

  it("a tabela é IRMÃ do alvo do desenho, nunca filha — é o que torna C-15 estrutural", () => {
    // Se os números morassem dentro do alvo, a troca do conteúdo do alvo (sucesso ou falha do Plot) os
    // apagaria. Esta asserção é a razão pela qual nenhum teste precisa simular o Plot caindo.
    for (const f of figuras()) {
      const alvo = f.querySelector(".iea-figura__desenho")!;
      const numeros = f.querySelector("details.iea-figura__numeros")!;
      expect(alvo.contains(numeros)).toBe(false);
      expect(numeros.parentElement).toBe(f);
    }
  });

  it("a tabela da figura do IBGE tem uma linha por ano da série congelada", () => {
    const f = figuras().find((x) => (x.textContent ?? "").includes("20 anos"))!;
    expect(f.querySelectorAll("details tbody tr").length).toBe(SERIE_SIDRA.regional.constante.length);
  });
});

describe("o desenho, depois que o Plot chega", () => {
  beforeEach(async () => {
    montar();
    await painel.pronto;
  });

  it("cada figura ganhou um SVG, e a tabela continua lá", () => {
    expect(svgs().length).toBe(6);
    for (const f of figuras()) {
      expect(f.querySelector(".iea-figura__desenho svg")).not.toBeNull();
      expect(f.querySelectorAll("details.iea-figura__numeros tbody tr").length).toBeGreaterThan(0);
    }
  });

  it("V-002: NENHUM literal de cor no SVG — só referência de token", () => {
    // Esta é a asserção central do padrão. Um hex no SVG significa cor que o tema não alcança: ao
    // trocar de claro para escuro aquele gráfico ficaria para trás, e nada mais reprovaria.
    for (const svg of svgs()) {
      const markup = svg.outerHTML;
      const literais = markup.match(/(#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\))/g) ?? [];
      expect(literais, `literal de cor no SVG: ${[...new Set(literais)].join(" ")}`).toEqual([]);
      expect(markup).toMatch(/var\(--cor-/);
    }
  });

  it("TODA figura usa a MESMA largura, e é a largura que cabe na tela", () => {
    // Medido no navegador, e descoberto por erro: duas das seis ficaram com 430 px depois de uma troca
    // em massa que só pegou quatro. O SVG do Plot tem `max-width: 100%`, então largura a mais não
    // transborda — ela ENCOLHE o desenho inteiro, texto junto, e as duas figuras erradas ficavam com
    // rótulo menor que as outras quatro. É o tipo de diferença que ninguém vê sem medir.
    const larguras = svgs().map((s) => s.getAttribute("width"));
    expect(new Set(larguras).size, `larguras diferentes entre figuras: ${[...new Set(larguras)].join(" ")}`).toBe(1);
    expect(larguras[0]).toBe(String(LARGURA_FIGURA_PX));
  });

  it("a classe do SVG é FIXA: o Plot sortearia um sufixo por figura, e sorteio quebra C-5", () => {
    for (const svg of svgs()) {
      expect(svg.getAttribute("class")).toBe(CLASSE_GRAFICO);
      expect(svg.outerHTML).not.toMatch(/plot-[0-9a-f]{6}/);
    }
  });

  it("montar duas vezes dá EXATAMENTE o mesmo desenho (C-5)", async () => {
    const antes = svgs().map((s) => s.outerHTML);
    montar();
    await painel.pronto;
    expect(svgs().map((s) => s.outerHTML)).toEqual(antes);
  });
});

describe("as regras do padrão que a página tinha de respeitar", () => {
  beforeEach(async () => {
    montar();
    await painel.pronto;
  });

  it("as QUATRO faixas categóricas não são gastas aqui: elas são das rotas (D-037)", () => {
    // A decisão que alguém quebraria sem perceber, ao "dar cor" a cadeias ou a municípios. São quatro
    // faixas no total em toda a aplicação, e o M4 precisa das quatro.
    expect(raiz.innerHTML).not.toMatch(/var\(--cor-serie-[1-4]\)/);
  });

  it("toda legenda tem marca COLORIDA e rótulo em TEXTO — cor nunca vai sozinha (C-9)", () => {
    const legendas = [...raiz.querySelectorAll(".iea-figura__legenda")];
    expect(legendas.length).toBeGreaterThan(0);
    for (const l of legendas) {
      const itens = [...l.querySelectorAll("li")];
      expect(itens.length).toBeGreaterThan(0);
      for (const li of itens) {
        const marca = li.querySelector<HTMLElement>(".iea-figura__marca")!;
        expect(marca.style.background, "a marca da legenda não veste token").toMatch(/^var\(--cor-/);
        expect(marca.getAttribute("aria-hidden")).toBe("true");
        expect(li.textContent?.trim().length, "item de legenda sem rótulo").toBeGreaterThan(0);
      }
    }
  });

  it("a legenda de gravidade nomeia as quatro classes, na ordem da escala", () => {
    const f = figuras().find((x) => (x.textContent ?? "").includes("classe de prioridade"))!;
    const rotulos = [...f.querySelectorAll(".iea-figura__legenda li")].map((li) => li.textContent?.trim());
    expect(rotulos).toEqual(["Crítica", "Alta", "Média", "Baixa"]);
  });

  it("C-19: a série REAL do IBGE e a projeção SIMULADA são figuras separadas, com eixos próprios", () => {
    const real = figuras().find((x) => (x.textContent ?? "").includes("Dado real do IBGE"));
    const projecao = figuras().find((x) => (x.textContent ?? "").includes("variação de parâmetro"));
    expect(real, "a figura da série real sumiu").toBeDefined();
    expect(projecao, "a figura da projeção sumiu").toBeDefined();
    expect(real).not.toBe(projecao);
    // E a projeção não se apresenta como previsão: o texto nega extrapolação e eixo de tempo.
    expect(projecao!.textContent).toMatch(/não é extrapolação/);
  });

  it("V-007: a série real é rotulada como real, datada, e traz fonte e licença", () => {
    const f = figuras().find((x) => (x.textContent ?? "").includes("Dado real do IBGE"))!;
    const texto = f.textContent ?? "";
    expect(texto).toContain(SERIE_SIDRA.baixadoEm);
    expect(texto).toContain(String(SERIE_SIDRA.anoBaseDeflator));
    expect(texto, "sem dizer que está deflacionada, a linha seria lida como crescimento real").toMatch(/IPCA/);
    expect(f.querySelector(".iea-panorama__fonte")?.textContent).toMatch(/IBGE/);
  });

  it("C-1 e C-2: a página inteira é simulada, e diz isso junto com a base do LUPA", () => {
    expect(raiz.querySelector(".iea-selo")).not.toBeNull();
    expect(raiz.querySelector("iea-vintage-chip")?.textContent).toMatch(/LUPA 2016\/17/);
  });

  it("o cabeçalho conta a mesma coisa que a store: trechos pontuados, não um número solto", () => {
    expect(textoDaPagina()).toContain(`${store.segmentos.length.toLocaleString("pt-BR")} trechos`);
  });

  it("desmontar limpa o contêiner e não deixa SVG para trás", () => {
    painel.desmontar();
    expect(raiz.children.length).toBe(0);
    expect(svgs().length).toBe(0);
  });
});

describe("as três zonas: índice à esquerda, figuras à direita, tabela por município embaixo", () => {
  let resultados: HTMLElement;
  let tabela: HTMLElement;
  beforeEach(async () => {
    reiniciarStore();
    definirCenario(cenario.segmentos);
    document.body.innerHTML = "";
    raiz = document.createElement("div");
    resultados = document.createElement("div");
    tabela = document.createElement("div");
    document.body.append(raiz, resultados, tabela);
    painel = montarPanoramaPanel(raiz, { cenario, zonas: { resultados, tabela } });
    await painel.pronto;
  });

  it("à esquerda, a introdução e um índice com as seis figuras; à direita, as figuras", () => {
    expect(raiz.querySelector(".iea-panorama__intro")).not.toBeNull();
    expect(raiz.querySelectorAll('[data-acao="ir-figura"]')).toHaveLength(6);
    expect(raiz.querySelector("figure.iea-figura")).toBeNull();
    expect(resultados.querySelectorAll("figure.iea-figura")).toHaveLength(6);
  });

  it("o índice leva até a figura", () => {
    const alvo = resultados.querySelectorAll<HTMLElement>("figure.iea-figura")[3]!;
    const rolou = vi.fn();
    alvo.scrollIntoView = rolou;
    raiz.querySelectorAll<HTMLButtonElement>('[data-acao="ir-figura"]')[3]!.click();
    expect(rolou).toHaveBeenCalled();
  });

  it("nas zonas, toda figura tem a largura que cabe na zona da direita — e é menor que a do painel", () => {
    const larguras = [...resultados.querySelectorAll(".iea-figura__desenho svg")].map((s) => s.getAttribute("width"));
    expect(larguras).toHaveLength(6);
    expect(new Set(larguras)).toEqual(new Set([String(LARGURA_FIGURA_ZONA_PX)]));
    expect(LARGURA_FIGURA_ZONA_PX).toBeLessThan(LARGURA_FIGURA_PX);
  });

  it("embaixo, a tabela de cada município contra a média: os 24, com valor, desvio e propriedades", () => {
    const t = tabela.querySelector('table[data-campo="municipios"]')!;
    expect([...t.querySelectorAll("thead th")].map((th) => th.textContent)).toEqual(["Município", "Valor da produção (R$/ano)", "Contra a média", "Propriedades"]);
    expect(t.querySelectorAll("tbody tr")).toHaveLength(valorPorMunicipio(cenario.upas).length);
  });

  it("desmontar limpa as três zonas", () => {
    painel.desmontar();
    expect(raiz.children.length).toBe(0);
    expect(resultados.children.length).toBe(0);
    expect(tabela.children.length).toBe(0);
  });
});
