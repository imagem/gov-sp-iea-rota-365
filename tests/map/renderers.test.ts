import { beforeAll, describe, expect, it } from "vitest";
import type SizeVariable from "@arcgis/core/renderers/visualVariables/SizeVariable.js";
import { CLASSES_PRIORIDADE } from "../../src/config/theme";
import { SCORE_MAXIMO, faixasDeClasse, larguraPorScore, rendererPrioridade } from "../../src/map/renderers";

const classeDe = (score: number) => CLASSES_PRIORIDADE.find((c) => score >= c.min)!.nome;

describe("faixas de classe (FR-009)", () => {
  it("as quatro classes cobrem 0–100 sem lacuna nem sobreposição", () => {
    expect(faixasDeClasse()).toEqual([
      { classe: "Baixa", min: 0, max: 39 },
      { classe: "Média", min: 40, max: 59 },
      { classe: "Alta", min: 60, max: 79 },
      { classe: "Crítica", min: 80, max: 100 },
    ]);
  });
});

describe("rendererPrioridade", () => {
  let r: ReturnType<typeof rendererPrioridade>;
  let infos: ReturnType<typeof rendererPrioridade>["classBreakInfos"];
  beforeAll(() => {
    r = rendererPrioridade();
    infos = r.classBreakInfos;
  });

  it("classifica pelo campo score", () => {
    expect(r.field).toBe("score");
  });

  it("todo score de 0 a 100, mesmo fracionário, cai em exatamente uma quebra e na classe de CLASSES_PRIORIDADE", () => {
    for (let s = 0; s <= 100; s += 0.01) {
      const score = Math.round(s * 100) / 100;
      const donas = infos.filter((i) => score >= i.minValue && score <= i.maxValue);
      expect(donas, `score ${score}`).toHaveLength(1);
      expect(donas[0]!.label).toContain(classeDe(score));
    }
  });

  it("nunca transmite a classe só pela cor: todo rótulo traz o nome da classe e a faixa (C-9)", () => {
    for (const f of faixasDeClasse()) {
      const info = infos.find((i) => i.label?.startsWith(f.classe));
      expect(info?.label).toBe(`${f.classe} (${f.min}–${f.max})`);
    }
  });

  it("as cores são as de CLASSES_PRIORIDADE", () => {
    for (const c of CLASSES_PRIORIDADE) {
      const info = infos.find((i) => i.label?.startsWith(c.nome))!;
      expect((info.symbol as { color: { toHex(): string } }).color.toHex()).toBe(c.cor);
    }
  });

  it("a espessura cresce com o score por variável visual de tamanho (FR-010)", () => {
    const tam = r.visualVariables?.find((v) => v.type === "size") as SizeVariable | undefined;
    expect(tam?.field).toBe("score");
    const stops = tam!.stops!;
    for (let i = 1; i < stops.length; i++) {
      expect(stops[i]!.value).toBeGreaterThan(stops[i - 1]!.value);
      expect(stops[i]!.size).toBeGreaterThan(stops[i - 1]!.size);
    }
  });

  it("feição sem score é rotulada, não pintada como classe", () => {
    expect(r.defaultLabel).toBe("Sem score calculado");
  });
});

/** Rótulos que a legenda de tamanho exibe: o `label` de cada parada, sem derivação do SDK. */
const rotulosDaLegendaDeTamanho = (vv: SizeVariable): string[] => (vv.stops ?? []).map((s) => s.label ?? "");

describe("legenda de espessura", () => {
  const tamanho = () => rendererPrioridade().visualVariables![0] as SizeVariable;

  it("não anuncia score fora de 0–100 (§6.6)", () => {
    const rotulos = rotulosDaLegendaDeTamanho(tamanho());
    expect(rotulos.some((r) => /^>|^</.test(r))).toBe(false);
    expect(rotulos.join(" ")).not.toMatch(/100\+|>\s*100|<\s*0/);
  });

  it("toda parada tem rótulo textual, e as classes seguem o rótulo da legenda de cor (C-9)", () => {
    const rotulos = rotulosDaLegendaDeTamanho(tamanho());
    expect(rotulos).toEqual(["Baixa (0–39)", "Média (40–59)", "Alta (60–79)", "Crítica (80–100)", "100"]);
  });

  it("as paradas de espessura cobrem exatamente 0 a 100", () => {
    const vv = tamanho();
    expect(vv.stops!.at(0)!.value).toBe(0);
    expect(vv.stops!.at(-1)!.value).toBe(SCORE_MAXIMO);
  });
});

describe("larguraPorScore", () => {
  it("é estritamente crescente entre 0 e 100 e limitada a [1, 8] px", () => {
    let anterior = -Infinity;
    for (let s = 0; s <= 100; s += 5) {
      const w = larguraPorScore(s);
      expect(w).toBeGreaterThan(anterior);
      anterior = w;
    }
    expect(larguraPorScore(0)).toBe(1);
    expect(larguraPorScore(100)).toBe(8);
  });
  it("satura fora do intervalo", () => {
    expect(larguraPorScore(-10)).toBe(1);
    expect(larguraPorScore(250)).toBe(8);
  });
});
