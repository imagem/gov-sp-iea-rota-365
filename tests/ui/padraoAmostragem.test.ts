import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CLASSES_PRIORIDADE, CORES_ROTAS, FAIXAS_VALOR_UPA } from "../../src/config/theme";

/*
 * O PADRÃO DE AMOSTRAGEM (Bloco V, V-001 a V-005). O documento está em docs/padrao-amostragem.md;
 * aqui ficam as afirmações que um gráfico novo quebraria sem perceber.
 *
 * O QUE É FÁCIL TESTAR ERRADO AQUI. "Os tokens existem" passa com qualquer cor dentro deles, e o
 * trabalho todo desta task foi ESCOLHER os valores: 40.920 quartetos medidos para descobrir que
 * nenhum convive com a paleta de status, e uma busca por 4-clique para achar os que passam nos dois
 * temas. Testar a existência jogaria essa medição fora. Então o que está travado aqui são os HEXES
 * e as RELAÇÕES entre eles — qual família muda com o tema e qual não muda, qual espelha o mapa, em
 * que sentido a rampa anda. Trocar um valor exige rodar o validador de novo, que é o ponto.
 */

const css = readFileSync("src/styles/tokens.css", "utf8");

/** O corpo de um bloco de regra, pelo seletor. Sem parser de CSS: o arquivo é nosso e é plano. */
function bloco(seletor: string): string {
  const i = css.indexOf(seletor);
  expect(i, `seletor ausente em tokens.css: ${seletor}`).toBeGreaterThanOrEqual(0);
  const ini = css.indexOf("{", i);
  const fim = css.indexOf("\n}", ini);
  expect(fim, `bloco sem fecho: ${seletor}`).toBeGreaterThan(ini);
  return css.slice(ini, fim);
}

const RAIZ = bloco(":root {");
const CLARO = bloco(':root[data-tema="claro"]');

const hexEm = (corpo: string, nome: string): string | null => {
  const m = new RegExp(`--${nome}:\\s*(#[0-9a-fA-F]{6})`).exec(corpo);
  return m ? m[1]!.toLowerCase() : null;
};
const exigir = (corpo: string, nome: string): string => {
  const h = hexEm(corpo, nome);
  expect(h, `--${nome} não é um hex literal no bloco esperado`).not.toBeNull();
  return h!;
};

/** Luminância relativa da WCAG. Serve de prova de MONOTONIA da rampa — é o canal que a ordena. */
function luminancia(hex: string): number {
  const c = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const canais = (hex: string): [number, number, number] =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

const SERIES = ["cor-serie-1", "cor-serie-2", "cor-serie-3", "cor-serie-4"];
const SEQ = ["cor-seq-1", "cor-seq-2", "cor-seq-3", "cor-seq-4", "cor-seq-5"];
const STATUS = ["cor-status-critica", "cor-status-alta", "cor-status-media", "cor-status-baixa"];

describe("categórica: os quatro hexes medidos, e a ordem fixa", () => {
  it("os valores estão travados — trocar um exige rodar o validador de novo", () => {
    // Medidos com --pairs all nos dois temas, contra o vidro no pior caso (#3a414f / #cdcdc2):
    // pior par CVD ΔE 12,4 (protan) e 14,8 (tritan); visão normal ΔE 21,3. Alvo da skill: 8.
    expect(SERIES.map((n) => exigir(RAIZ, n))).toEqual(["#0465af", "#13a692", "#bd50fd", "#af0873"]);
  });

  it("as quatro são as MESMAS nos dois temas — é o que faz 'série 2' significar uma coisa só", () => {
    // Esta é a metade da decisão que um tema novo quebraria sem reprovar nada: redefinir a série no
    // claro passaria em qualquer teste de existência e faria a mesma rota mudar de cor ao trocar o tema.
    for (const n of SERIES) expect(hexEm(CLARO, n), `--${n} foi redefinida no tema claro`).toBeNull();
  });

  it("nenhuma série categórica coincide com um degrau de status", () => {
    const status = CLASSES_PRIORIDADE.map((c) => c.cor.toLowerCase());
    for (const n of SERIES) expect(status, `--${n} é uma cor de status`).not.toContain(exigir(RAIZ, n));
  });
});

describe("sequencial: muda com o tema, e muda de LADO", () => {
  it("os cinco degraus existem nos dois temas", () => {
    for (const n of SEQ) {
      exigir(RAIZ, n);
      expect(hexEm(CLARO, n), `--${n} não foi redefinida no tema claro`).not.toBeNull();
    }
  });

  it("a rampa é monotônica em luminosidade nos dois temas", () => {
    for (const [tema, corpo] of [
      ["escuro", RAIZ],
      ["claro", CLARO],
    ] as const) {
      const ls = SEQ.map((n) => luminancia(exigir(corpo, n)));
      const crescente = [...ls].sort((a, b) => a - b);
      const decrescente = [...crescente].reverse();
      const ok = ls.every((v, i) => v === crescente[i]) || ls.every((v, i) => v === decrescente[i]);
      expect(ok, `rampa do tema ${tema} não é monotônica: ${ls.map((v) => v.toFixed(3)).join(" ")}`).toBe(true);
    }
  });

  it("no tema escuro o valor alto é o degrau CLARO; no claro, o ESCURO", () => {
    // O sentido é o que dá significado ao nome do token: `-5` é sempre o maior valor, e o gráfico
    // nunca precisa saber em que tema está. Uma rampa copiada de um tema para o outro passaria na
    // monotonia e inverteria a leitura — é exatamente isto que esta asserção pega.
    const escuro = SEQ.map((n) => luminancia(exigir(RAIZ, n)));
    const claro = SEQ.map((n) => luminancia(exigir(CLARO, n)));
    expect(escuro[4]!, "no tema escuro, --cor-seq-5 tem de ser o degrau mais claro").toBeGreaterThan(escuro[0]!);
    expect(claro[4]!, "no tema claro, --cor-seq-5 tem de ser o degrau mais escuro").toBeLessThan(claro[0]!);
  });

  it("é matiz ÚNICA, e da mesma família azul da mancha de densidade do mapa", () => {
    // A mancha vive em config/theme.ts porque o renderer do SDK não lê CSS. A duplicação é declarada;
    // o que não pode é contar duas histórias sobre "valor de produção". A família é a parte checável.
    for (const [tema, corpo] of [
      ["escuro", RAIZ],
      ["claro", CLARO],
    ] as const)
      for (const n of SEQ) {
        const [r, , b] = canais(exigir(corpo, n));
        expect(b, `--${n} (${tema}) não é da família azul`).toBeGreaterThan(r);
      }
    for (const f of FAIXAS_VALOR_UPA)
      expect(f.cor[2], `a faixa "${f.nome}" do mapa saiu da família azul`).toBeGreaterThan(f.cor[0]);
  });
});

describe("divergente: três degraus, e o neutro é cinza", () => {
  it("tem exatamente três degraus — cinco reprovam por ΔE 0,7 no miolo, para deuteranopia", () => {
    expect(css).not.toMatch(/--cor-div-[12345]\s*:/);
    for (const n of ["cor-div-neg", "cor-div-neutro", "cor-div-pos"]) exigir(RAIZ, n);
  });

  it("os polos são as séries já validadas, e a reutilização é deliberada", () => {
    expect(exigir(RAIZ, "cor-div-neg")).toBe(exigir(RAIZ, "cor-serie-4"));
    expect(exigir(RAIZ, "cor-div-pos")).toBe(exigir(RAIZ, "cor-serie-2"));
  });

  it("o meio é CINZA, nunca uma matiz: é o que separa uma divergente de um arco-íris", () => {
    for (const [tema, corpo] of [
      ["escuro", RAIZ],
      ["claro", CLARO],
    ] as const) {
      const [r, g, b] = canais(exigir(corpo, "cor-div-neutro"));
      const amplitude = Math.max(r, g, b) - Math.min(r, g, b);
      expect(amplitude, `o neutro do tema ${tema} tem matiz demais (${amplitude})`).toBeLessThanOrEqual(30);
    }
  });

  it("o neutro muda com o tema, porque ele é lido CONTRA a superfície", () => {
    expect(hexEm(CLARO, "cor-div-neutro")).not.toBeNull();
    expect(hexEm(CLARO, "cor-div-neutro")).not.toBe(exigir(RAIZ, "cor-div-neutro"));
  });
});

describe("status: reservada, e amarrada ao que o mapa desenha", () => {
  it("os quatro degraus são EXATAMENTE CLASSES_PRIORIDADE, na mesma ordem", () => {
    // Sem isto, o gráfico e o mapa podem divergir sobre a cor do mesmo segmento, e nada reprova.
    expect(STATUS.map((n) => exigir(RAIZ, n))).toEqual(CLASSES_PRIORIDADE.map((c) => c.cor.toLowerCase()));
  });

  it("não é redefinida no tema claro: gravidade significa o mesmo nos dois", () => {
    for (const n of STATUS) expect(hexEm(CLARO, n), `--${n} foi redefinida no tema claro`).toBeNull();
  });

  it("toda classe de status tem NOME — é o canal que sustenta a paleta, medida como reprovada", () => {
    for (const c of CLASSES_PRIORIDADE) expect(c.nome.trim().length).toBeGreaterThan(0);
    expect(new Set(CLASSES_PRIORIDADE.map((c) => c.nome)).size).toBe(CLASSES_PRIORIDADE.length);
  });
});

describe("a tinta do gráfico não é a tinta da série", () => {
  it("eixo e grade apontam para tokens de texto e divisor, nunca para uma série", () => {
    const eixo = /--cor-grafico-eixo:\s*([^;]+);/.exec(RAIZ)?.[1]?.trim();
    const grade = /--cor-grafico-grade:\s*([^;]+);/.exec(RAIZ)?.[1]?.trim();
    expect(eixo).toBe("var(--cor-texto-fraco)");
    expect(grade).toBe("var(--divisor-fraco)");
  });
});

describe("a duplicação declarada: o mapa precisa das mesmas cores em RGB", () => {
  it("CORES_ROTAS é EXATAMENTE --cor-serie-1..4, na mesma ordem", () => {
    // O renderer do SDK não lê CSS: ele recebe RGB e o manda ao shader. Então as quatro faixas vivem
    // duas vezes — em tokens.css, que é a fonte de verdade, e em config/theme.ts, para o mapa. Sem
    // esta asserção, trocar um hex no CSS deixaria as linhas do mapa com a cor antiga e nada
    // reprovaria: a legenda da página e o desenho no mapa contariam histórias diferentes.
    const doMapa = CORES_ROTAS.map((c) => `#${c.map((n) => n.toString(16).padStart(2, "0")).join("")}`);
    expect(doMapa).toEqual(SERIES.map((n) => exigir(RAIZ, n)));
  });

  it("são quatro, e a ordem é fixa — a quinta rota não ganha cor nova", () => {
    expect(CORES_ROTAS.length).toBe(4);
    expect(new Set(CORES_ROTAS.map((c) => c.join(","))).size).toBe(4);
  });
});
