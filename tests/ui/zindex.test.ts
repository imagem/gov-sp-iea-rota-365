import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// R-2: a escala de z-index mora em tokens.css, com nomes. Quem põe algo sobre o mapa (controles, cartão da rota,
// popovers) usa estes nomes; este teste trava a ORDEM, que é o contrato (o sintoma de uma ordem errada só aparece na interação).
const tokens = readFileSync("src/styles/tokens.css", "utf8");
const z = (nome: string): number => {
  const m = new RegExp(`--z-${nome}:\\s*(\\d+)`).exec(tokens);
  expect(m, `--z-${nome} ausente em tokens.css`).not.toBeNull();
  return Number(m![1]);
};

const definidos = new Set([...tokens.matchAll(/^\s*(--z-[a-z-]+):\s*\d+/gm)].map((m) => m[1]!));

// UMA expressão, usada pelo teste que varre src/ e pelo teste do detector: alterar uma altera a outra.
// Cobre z-<n>, z-[..], z-auto, z-(--var) (forma curta do v4), negativo, variantes e `!` no começo ou no fim.
const PROIBIDO = /(?:^|[\s"'`:!])-?z-(?:\d+|\[[^\]]*\]|auto|\(--[^)]*\))(?=$|[\s"'`!])/m;

describe("escala de z-index (R-2)", () => {
  it("o teste enxerga os tokens definidos (guarda contra conjunto vazio)", () => {
    expect(definidos.size).toBeGreaterThanOrEqual(9);
    expect(definidos.has("--z-inventado")).toBe(false);
  });

  it("controles < cartão < popover < modal", () => {
    expect(z("mapa-controles")).toBeLessThan(z("mapa-cartao"));
    expect(z("mapa-cartao")).toBeLessThan(z("mapa-popover"));
    expect(z("mapa-popover")).toBeLessThan(z("modal"));
  });

  it("o painel lateral fica abaixo dos controles do mapa e do popover (C1/C2): nada no mapa some atrás dele", () => {
    expect(z("lateral")).toBeLessThan(z("mapa-controles"));
    expect(z("lateral")).toBeLessThan(z("mapa-popover"));
  });

  it("a barra, o popover da barra, o modal e a dica seguem a ordem que já valia", () => {
    expect(z("barra")).toBe(20);
    expect(z("popover-barra")).toBe(40);
    expect(z("barra")).toBeLessThan(z("popover-barra"));
    expect(z("popover-barra")).toBeLessThan(z("modal"));
    expect(z("modal")).toBeLessThan(z("dica"));
  });

  it("nenhum z-index nos CSS é número solto: todos usam a escala nomeada", () => {
    for (const arq of ["src/styles/app.css", "src/styles/glass.css"]) {
      const css = readFileSync(arq, "utf8");
      for (const m of css.matchAll(/z-index:\s*([^;]+);/g)) {
        const usado = /^var\((--z-[a-z-]+)\)$/.exec(m[1]!)?.[1];
        expect(usado, `${arq}: z-index ${m[1]} não é var(--z-*)`).toBeDefined();
        expect(definidos.has(usado!), `${arq}: ${usado} não está definido em tokens.css`).toBe(true);
      }
    }
  });

  it("o código do mapa não inventa z-index", () => {
    for (const arq of ["src/map/chrome.ts", "src/ui/common/Popover.ts"]) expect(readFileSync(arq, "utf8"), arq).not.toMatch(/zIndex|z-index:\s*\d/);
  });

  it("controles e popover usam os nomes certos", () => {
    const css = readFileSync("src/styles/app.css", "utf8");
    const regra = (seletor: string): string => new RegExp(`${seletor.replace(/\./g, "\\.")}\\s*\\{[^}]*\\}`).exec(css)![0];
    expect(regra(".iea-mapa-controles")).toContain("var(--z-mapa-controles)");
    expect(regra(".iea-popover-mapa")).toContain("var(--z-mapa-popover)");
    // C1/C2 (revisão final da branch): o painel lateral esquerdo tinha ficado em --z-janelas (18), acima dos
    // controles do mapa (11) e do popover de Camadas/Mapa-base (13) — escondendo os dois atrás dele. Usa
    // --z-lateral, como .iea-lateral.
    expect(regra(".iea-painel-esq")).toContain("var(--z-lateral)");
    // As zonas de resultado e de tabela são painéis laterais como ele: mesma camada, abaixo dos controles do mapa.
    expect(regra(".iea-zona")).toContain("var(--z-lateral)");
  });

  it("não há mais um selo próprio sobre o mapa: só o token de empilhamento (removido) e a classe (removida)", () => {
    const css = readFileSync("src/styles/app.css", "utf8");
    expect(css).not.toContain(".iea-selo--mapa");
    expect(tokens).not.toContain("--z-selo-mapa");
  });

  it("os controles do mapa deslocam para a direita do painel quando ele está aberto, também em modo folhas", () => {
    // Revisão final (2026-11-22): a exceção do modo folhas punha os controles DENTRO do painel no tablet (painel de
    // x=64 a 525 numa tela de 800; controles em x=65), por cima do título e do texto. O deslocamento vale em todo modo.
    const css = readFileSync("src/styles/app.css", "utf8");
    const deslocamento = /(?<![\w)\]-])\.iea-mapa:has\(\.iea-painel-esq:not\(\[hidden\]\)\)\s*\.iea-mapa-controles\s*\{([^}]*)\}/.exec(css);
    expect(css).not.toMatch(/\.iea-shell:not\(\[data-modo="folhas"\]\)\s*\.iea-mapa:has\(\.iea-painel-esq/);
    expect(deslocamento, "regra de deslocamento responsivo dos controles não encontrada em app.css").not.toBeNull();
    // A largura do painel virou variável (2026-11-21): 460 px no layout de sempre, mais estreito quando a página usa as
    // três zonas (filtros à esquerda, resultados à direita, tabela embaixo). O deslocamento segue a mesma variável.
    expect(deslocamento![1]).toContain("left: calc(var(--largura-painel-esq) + var(--espaco-3) * 2)");
    expect(css).toMatch(/\.iea-mapa\s*\{[^}]*--largura-painel-esq:\s*460px/);
    expect(css).toMatch(/\.iea-painel-esq\s*\{[^}]*width:\s*var\(--largura-painel-esq\)/);
    // Com o painel FECHADO, o modo folhas continua fixando os controles à esquerda.
    const pinoFolhas = /\.iea-shell\[data-modo="folhas"\]\s*\.iea-mapa-controles\s*\{([^}]*)\}/.exec(css);
    expect(pinoFolhas, "pino de modo folhas não encontrado em app.css").not.toBeNull();
    expect(pinoFolhas![1]).toContain("left: var(--espaco-3)");
  });

  it("nenhum código de src/ usa utilitário de z-index do Tailwind fora da escala nomeada", () => {
    const arquivos: string[] = [];
    const varrer = (d: string): void => {
      for (const n of readdirSync(d)) {
        const c = join(d, n);
        if (statSync(c).isDirectory()) varrer(c);
        else if (/\.(ts|html)$/.test(n)) arquivos.push(c);
      }
    };
    varrer("src");
    arquivos.push("index.html");
    expect(arquivos.length).toBeGreaterThan(20); // guarda contra varredura vazia
    // z-<número>, z-[valor], -z-<n>, com variantes (md:, hover:) e !importante
    const nomes = [...definidos].map((d) => d.replace(/^--z-/, ""));
    for (const arq of arquivos) {
      const texto = readFileSync(arq, "utf8");
      expect(PROIBIDO.test(texto), `${arq}: z-index numérico do Tailwind; use a escala nomeada (${nomes.join(", ")})`).toBe(false);
    }
  });

  it("o detector de z-index do Tailwind reconhece os usos que importam (e não confunde com os nomeados)", () => {
    for (const ruim of ['class="z-50"', 'class="a z-10 b"', "`md:z-[99]`", 'className="hover:z-20"', 'class="!z-0"', 'class="-z-10"', 'class="z-10!"', 'class="z-[60]!"', 'class="z-(--x)"', 'class="md:z-(--x)!"', 'class="sm:hover:z-[calc(1+2)]"'])
      expect(PROIBIDO.test(ruim), ruim).toBe(true);
    for (const bom of ['class="z-modal"', 'class="z-mapa-popover"', 'class="z-barra p-2"', "const z = 50;"])
      expect(PROIBIDO.test(bom), bom).toBe(false);
  });
});
