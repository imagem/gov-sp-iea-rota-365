import { describe, expect, it } from "vitest";
import { SEED_PADRAO } from "../../src/config/app.config";
import { criarRng, lerSeedDaUrl } from "../../src/domain/rng";

describe("criarRng", () => {
  it("a mesma seed produz a mesma sequência", () => {
    const a = criarRng(20260928),
      b = criarRng(20260928);
    expect(Array.from({ length: 50 }, () => a.proximo())).toEqual(
      Array.from({ length: 50 }, () => b.proximo()),
    );
  });

  it("reproduz os valores de referência do mulberry32 para a seed padrão (trava de transcrição)", () => {
    const r = criarRng(20260928);
    expect(r.proximo()).toBe(0.9410575465299189);
    expect(r.proximo()).toBe(0.21826664870604873);
    expect(r.proximo()).toBe(0.6791353551670909);
  });

  it("seeds diferentes produzem sequências diferentes", () => {
    const a = criarRng(1),
      b = criarRng(2);
    expect(Array.from({ length: 10 }, () => a.proximo())).not.toEqual(
      Array.from({ length: 10 }, () => b.proximo()),
    );
  });

  it("produz valores em [0,1)", () => {
    const r = criarRng(1);
    for (let i = 0; i < 1000; i++) {
      const v = r.proximo();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it("escolher devolve sempre um elemento da lista", () => {
    const r = criarRng(7),
      itens = ["a", "b", "c"] as const;
    for (let i = 0; i < 100; i++) expect(itens).toContain(r.escolher(itens));
  });

  it("entre respeita o intervalo e inteiro devolve inteiros inclusivos", () => {
    const r = criarRng(3);
    for (let i = 0; i < 500; i++) {
      const x = r.entre(2, 5);
      expect(x).toBeGreaterThanOrEqual(2);
      expect(x).toBeLessThan(5);
      const n = r.inteiro(1, 3);
      expect(Number.isInteger(n)).toBe(true);
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(3);
    }
  });

  it("normal tem média e desvio próximos dos pedidos", () => {
    const r = criarRng(11);
    const xs = Array.from({ length: 5000 }, () => r.normal(10, 2));
    const media = xs.reduce((s, x) => s + x, 0) / xs.length;
    const desvio = Math.sqrt(xs.reduce((s, x) => s + (x - media) ** 2, 0) / xs.length);
    expect(media).toBeGreaterThan(9.8);
    expect(media).toBeLessThan(10.2);
    expect(desvio).toBeGreaterThan(1.8);
    expect(desvio).toBeLessThan(2.2);
  });

  it("logNormal é sempre positiva", () => {
    const r = criarRng(13);
    for (let i = 0; i < 500; i++) expect(r.logNormal(1, 0.8)).toBeGreaterThan(0);
  });
});

// Review Focus 1
describe("lerSeedDaUrl", () => {
  it.each([
    ["?seed=42", 42],
    ["?seed=abc", SEED_PADRAO],
    ["?seed=", SEED_PADRAO],
    ["?seed=-5", SEED_PADRAO],
    ["?seed=1e999", SEED_PADRAO],
    ["", SEED_PADRAO],
  ])("%s → %i", (busca, esperado) => {
    expect(lerSeedDaUrl(busca)).toBe(esperado);
  });

  it("nunca devolve NaN", () => {
    expect(Number.isNaN(lerSeedDaUrl("?seed=abc"))).toBe(false);
  });
});
