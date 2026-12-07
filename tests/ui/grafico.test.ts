import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CLASSES_PRIORIDADE } from "../../src/config/theme";
import {
  aplicarPadrao,
  carregarPlot,
  CLASSE_GRAFICO,
  COR_DE_STATUS,
  CORES,
  esquecerPlot,
  inteiroBR,
  moldura,
  ORDEM_DE_STATUS,
  reaisBR,
} from "../../src/ui/common/grafico";

/*
 * O MÓDULO DE GRÁFICOS (D-036). Ele é fino de propósito — não encapsula o Plot —, então o que vale
 * testar não é "ele desenha", e sim as três garantias que justificam a existência dele:
 * nenhum literal de cor, classe fixa no SVG, e números obrigatórios em toda figura.
 * Quem exercita o desenho de verdade é tests/ui/panorama.test.ts, contra o Plot real.
 */

const tokens = readFileSync("src/styles/tokens.css", "utf8");

/** Todo valor de cor exposto pelo módulo, achatado. */
const todasAsCores = [...CORES.serie, ...CORES.seq, CORES.div.neg, CORES.div.neutro, CORES.div.pos, CORES.eixo, CORES.grade, CORES.texto, CORES.textoFraco, ...Object.values(COR_DE_STATUS)];

describe("o módulo só fala em token, nunca em cor", () => {
  it("toda cor exposta é `var(--…)`, e nenhuma é hex", () => {
    for (const c of todasAsCores) {
      expect(c, `${c} não é referência de token`).toMatch(/^var\(--[a-z0-9-]+\)$/);
      expect(c).not.toMatch(/#[0-9a-fA-F]{3}/);
    }
  });

  it("todo token citado EXISTE em tokens.css — um nome errado falharia em silêncio no navegador", () => {
    // `var(--nao-existe)` não quebra nada: a propriedade simplesmente não se aplica, e o marco sai
    // transparente ou herdado. É o tipo de erro que só aparece olhando a tela, então ele morre aqui.
    for (const c of todasAsCores) {
      const nome = /^var\((--[a-z0-9-]+)\)$/.exec(c)![1]!;
      expect(tokens.includes(`${nome}:`), `${nome} não está definido em tokens.css`).toBe(true);
    }
  });

  it("as cores de status cobrem TODAS as classes de prioridade, e na ordem da escala", () => {
    expect([...ORDEM_DE_STATUS]).toEqual(CLASSES_PRIORIDADE.map((c) => c.nome));
    for (const classe of ORDEM_DE_STATUS) expect(COR_DE_STATUS[classe]).toMatch(/^var\(--cor-status-/);
    expect(Object.keys(COR_DE_STATUS).length).toBe(CLASSES_PRIORIDADE.length);
  });

  it("a rampa sequencial tem cinco degraus e as séries categóricas são quatro", () => {
    expect(CORES.seq.length).toBe(5);
    expect(CORES.serie.length).toBe(4);
    expect(new Set(CORES.serie).size).toBe(4);
  });
});

describe("aplicarPadrao", () => {
  it("crava a classe do SVG, que é o que impede o sorteio do Plot (C-5)", () => {
    expect(aplicarPadrao({}).className).toBe(CLASSE_GRAFICO);
    expect(aplicarPadrao({ className: "outra" }).className).toBe(CLASSE_GRAFICO);
  });

  it("não injeta cor nenhuma: fonte e tinta vêm por herança do CSS", () => {
    const estilo = aplicarPadrao({}).style as Record<string, string>;
    expect(estilo["fontFamily"]).toBe("inherit");
    expect(estilo["background"]).toBe("transparent");
    expect(JSON.stringify(estilo)).not.toMatch(/#[0-9a-fA-F]{3}/);
  });

  it("preserva o que o chamador escolheu, e só completa o que faltou", () => {
    const o = aplicarPadrao({ width: 300, style: { fontSize: "14px" } });
    expect(o.width).toBe(300);
    expect((o.style as Record<string, string>)["fontSize"]).toBe("14px");
    expect((o.style as Record<string, string>)["fontFamily"]).toBe("inherit");
  });

  it("recusa `style` como string em vez de apagar os padrões em silêncio", () => {
    // O Plot aceita string; mesclar com ela é impossível, e aceitar faria os padrões sumirem sem aviso.
    expect(() => aplicarPadrao({ style: "font-size: 14px" })).toThrow(/objeto/);
  });
});

describe("moldura: nenhuma figura sai sem os números", () => {
  const tabela = { colunas: ["Nome", "Valor"], linhas: [["Jaci", "10"], ["Cedral", "7"]] };

  it("monta título, descrição, alvo do desenho e tabela, nessa ordem", () => {
    const f = moldura({ titulo: "Título", descricao: "O que a figura responde", tabela });
    expect(f.elemento.tagName).toBe("FIGURE");
    expect(f.elemento.querySelector(".iea-figura__titulo")?.textContent).toBe("Título");
    expect(f.elemento.querySelector(".iea-figura__descricao")?.textContent).toBe("O que a figura responde");
    expect(f.elemento.contains(f.alvo)).toBe(true);
    const linhas = f.elemento.querySelectorAll("details tbody tr");
    expect(linhas.length).toBe(2);
    expect(f.elemento.querySelectorAll("details thead th").length).toBe(2);
  });

  it("a tabela rola dentro de um invólucro próprio, focável e com nome: uma matriz larga não passa da figura", () => {
    // Medido no navegador: a matriz município × cadeia (9 colunas) passava 303 px da figura. Um <details> não vira
    // caixa de rolagem no Chrome, então quem rola é um invólucro entre ele e a tabela.
    const f = moldura({ titulo: "Matriz", descricao: "d", tabela });
    const rolagem = f.elemento.querySelector("details .iea-figura__rolagem")!;
    expect(rolagem).not.toBeNull();
    expect(rolagem.querySelector("table")).not.toBeNull();
    expect(rolagem.getAttribute("tabindex")).toBe("0");
    expect(rolagem.getAttribute("role")).toBe("region");
    expect(rolagem.getAttribute("aria-label")).toBe("Números de Matriz");
  });

  it("a tabela é navegável por leitor de tela: cabeçalho de coluna e de linha com `scope`", () => {
    const f = moldura({ titulo: "T", descricao: "d", tabela });
    for (const th of f.elemento.querySelectorAll("thead th")) expect(th.getAttribute("scope")).toBe("col");
    for (const th of f.elemento.querySelectorAll("tbody th")) expect(th.getAttribute("scope")).toBe("row");
    // A primeira célula de cada linha é cabeçalho; o resto é dado.
    expect(f.elemento.querySelectorAll("tbody tr th").length).toBe(2);
    expect(f.elemento.querySelectorAll("tbody tr td").length).toBe(2);
  });

  it("sem legenda não há caixa de legenda — uma série só é nomeada pelo título", () => {
    const f = moldura({ titulo: "T", descricao: "d", tabela });
    expect(f.elemento.querySelector(".iea-figura__legenda")).toBeNull();
  });

  it("com legenda, cada item leva marca e rótulo", () => {
    const f = moldura({ titulo: "T", descricao: "d", tabela, legenda: [{ rotulo: "Acima", cor: CORES.div.pos }] });
    const li = f.elemento.querySelector(".iea-figura__legenda li")!;
    expect(li.querySelector<HTMLElement>(".iea-figura__marca")!.style.background).toBe(CORES.div.pos);
    expect(li.textContent).toContain("Acima");
  });

  it("o desenho é `presentation`: quem ouve a página recebe a tabela, não o SVG duas vezes", () => {
    const f = moldura({ titulo: "T", descricao: "d", tabela });
    expect(f.alvo.getAttribute("role")).toBe("presentation");
  });
});

describe("o Plot entra por import() dinâmico (C-8)", () => {
  it("carrega uma vez só, e `esquecerPlot` desfaz a memória", async () => {
    esquecerPlot();
    const a = carregarPlot();
    const b = carregarPlot();
    expect(a).toBe(b); // a mesma promessa: duas páginas não baixam o módulo duas vezes
    const Plot = await a;
    expect(typeof Plot.plot).toBe("function");
    esquecerPlot();
    expect(carregarPlot()).not.toBe(a);
  });
});

describe("os formatadores vivem num lugar só, para eixo e tabela não divergirem", () => {
  it("inteiro em pt-BR, arredondado", () => {
    expect(inteiroBR(1234567.8)).toBe("1.234.568");
    expect(inteiroBR(0)).toBe("0");
  });

  it("reais sem centavos: a demonstração não mostra precisão que não tem", () => {
    expect(reaisBR(1234.4)).toBe("R$ 1.234");
    expect(reaisBR(1_000_000)).toBe("R$ 1.000.000");
  });
});
