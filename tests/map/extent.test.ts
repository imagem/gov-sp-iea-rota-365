import { describe, expect, it } from "vitest";
import { calcularEnvelope, reservarAEsquerda, reservarCobertura } from "../../src/map/extent";

describe("envelope com margem", () => {
  it("cobre todos os pontos e acrescenta a margem proporcional em cada lado", () => {
    const e = calcularEnvelope([[-50, -21], [-49, -20], [-49.5, -20.5]], 0.05);
    expect(e.xmin).toBeCloseTo(-50.05, 10);
    expect(e.xmax).toBeCloseTo(-48.95, 10);
    expect(e.ymin).toBeCloseTo(-21.05, 10);
    expect(e.ymax).toBeCloseTo(-19.95, 10);
  });
  it("margem proporcional a cada dimensão, não à maior", () => {
    const e = calcularEnvelope([[0, 0], [10, 2]], 0.1);
    expect(e.xmax - e.xmin).toBeCloseTo(12, 10);
    expect(e.ymax - e.ymin).toBeCloseTo(2.4, 10);
  });
  it("rejeita entrada vazia", () => {
    expect(() => calcularEnvelope([], 0.05)).toThrow();
  });
});

describe("reservar espaço à esquerda para o painel", () => {
  const e = { xmin: 0, ymin: 0, xmax: 10, ymax: 4 };

  it("painel cobrindo 1/3 da vista: o oeste cresce metade da largura, e o conteúdo fica nos 2/3 da direita", () => {
    // Conta de papel: largura 10, painel 1/3 -> o conteúdo tem de caber em 2/3 -> largura total 15 -> +5 a oeste.
    const r = reservarAEsquerda(e, 1 / 3);
    expect(r.xmin).toBeCloseTo(-5, 10);
    expect(r.xmax).toBe(10);
    expect((r.xmax - e.xmin) / (r.xmax - r.xmin)).toBeCloseTo(2 / 3, 10);
  });

  it("painel cobrindo metade: a largura dobra", () => {
    const r = reservarAEsquerda(e, 0.5);
    expect(r.xmin).toBeCloseTo(-10, 10);
  });

  it("não mexe em latitude nem no lado leste", () => {
    const r = reservarAEsquerda(e, 0.4);
    expect(r.ymin).toBe(e.ymin);
    expect(r.ymax).toBe(e.ymax);
    expect(r.xmax).toBe(e.xmax);
  });

  it("sem painel (0, negativo ou lixo) devolve o mesmo envelope, em cópia", () => {
    for (const f of [0, -0.3, Number.NaN, Number.POSITIVE_INFINITY]) {
      const r = reservarAEsquerda(e, f);
      expect(r).toEqual(e);
      expect(r).not.toBe(e);
    }
  });

  it("um painel que cobre quase tudo não explode o envelope: o teto é 0,85", () => {
    const r = reservarAEsquerda(e, 0.99);
    expect(r).toEqual(reservarAEsquerda(e, 0.85));
    expect(Number.isFinite(r.xmin)).toBe(true);
  });
});

describe("reservar espaço para o painel e as duas zonas de resultado", () => {
  const e = { xmin: 0, ymin: 0, xmax: 10, ymax: 4 };

  it("só a esquerda é o mesmo que reservarAEsquerda", () => {
    expect(reservarCobertura(e, { esquerda: 1 / 3 })).toEqual(reservarAEsquerda(e, 1 / 3));
  });

  it("esquerda 1/4 e direita 1/4: o conteúdo fica na metade do meio, e a largura dobra", () => {
    // Conta de papel: largura 10 tem de caber em 1/2 -> largura total 20 -> +5 a oeste e +5 a leste.
    const r = reservarCobertura(e, { esquerda: 0.25, direita: 0.25 });
    expect(r.xmin).toBeCloseTo(-5, 10);
    expect(r.xmax).toBeCloseTo(15, 10);
    expect(r.ymin).toBe(0);
    expect(r.ymax).toBe(4);
  });

  it("a zona de baixo cobrindo 1/3 da altura: o sul cresce metade da altura, e o norte não se mexe", () => {
    const r = reservarCobertura(e, { baixo: 1 / 3 });
    expect(r.ymin).toBeCloseTo(-2, 10);
    expect(r.ymax).toBe(4);
    expect(r.xmin).toBe(0);
    expect(r.xmax).toBe(10);
  });

  it("lados somando mais que o teto encolhem juntos, na mesma proporção, sem explodir", () => {
    const r = reservarCobertura(e, { esquerda: 0.6, direita: 0.6 });
    expect(r).toEqual(reservarCobertura(e, { esquerda: 0.425, direita: 0.425 }));
    expect(Number.isFinite(r.xmin)).toBe(true);
  });

  it("nada coberto (vazio, negativo ou lixo) devolve o mesmo envelope, em cópia", () => {
    const r = reservarCobertura(e, { esquerda: Number.NaN, direita: -1, baixo: Number.POSITIVE_INFINITY });
    expect(r).toEqual(e);
    expect(r).not.toBe(e);
    expect(reservarCobertura(e, {})).toEqual(e);
  });
});
