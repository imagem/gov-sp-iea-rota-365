// @vitest-environment node
import { describe, expect, it } from "vitest";

import { codificarViaria, decodificarViaria, idDoNo, idDoSegmento } from "../../src/data/geo/base/codec";
import { nodificar } from "../../src/data/geo/nodificar";
import type { LinhaBruta } from "../../src/data/geo/nodificar";

/*
 * O formato compacto de `viaria.json` só se justifica se nada se perder nele. Estes testes são a
 * garantia: o que `nodificar` produz tem de voltar idêntico depois da ida e volta pelo codec.
 */

const ENTRADA: LinhaBruta[] = [
  { paths: [[-49.5, -20.9], [-49.48, -20.9], [-49.46, -20.9]], highway: "primary", surface: "asphalt" },
  { paths: [[-49.48, -20.9], [-49.48, -20.88]], highway: "track" },
  { paths: [[-49.48, -20.88], [-49.46, -20.88]], highway: "track", surface: "gravel" },
  { paths: [[-49.47, -20.91], [-49.47, -20.87]], highway: "unclassified", surface: "dirt" },
];

describe("codec de viaria.json", () => {
  const base = nodificar(ENTRADA, { componenteMinimaNos: 1 });

  it("a ida e volta devolve exatamente o mesmo grafo", () => {
    expect(decodificarViaria(codificarViaria(base))).toEqual({ nos: base.nos, segmentos: base.segmentos });
  });

  it("preserva as três classes de superfície e as duas procedências", () => {
    const voltou = decodificarViaria(codificarViaria(base));
    const marca = (b: typeof voltou) =>
      b.segmentos.map((s) => `${s.classeSuperficie}/${s.origemSuperficie}`).sort();
    expect(marca(voltou)).toEqual(marca(base));
    // A fixação cobre os dois lados da R-8, senão o teste acima passaria sem provar nada.
    expect(new Set(marca(base)).size).toBeGreaterThan(1);
    expect(marca(base).some((m) => m.endsWith("/inferida"))).toBe(true);
    expect(marca(base).some((m) => m.endsWith("/observada"))).toBe(true);
  });

  it("os ids são posicionais, e é por isso que não precisam ser gravados", () => {
    expect(base.nos.map((n, i) => n.id)).toEqual(base.nos.map((_, i) => idDoNo(i)));
    expect(base.segmentos.map((s) => s.id)).toEqual(base.segmentos.map((_, i) => idDoSegmento(i)));
  });

  it("o formato compacto não guarda os campos que as Tasks 3 e 5 ainda vão preencher", () => {
    const serializado = codificarViaria(base);
    const chaves = Object.keys(serializado.segmentos[0]!).sort();
    expect(chaves).toEqual(["a", "b", "e", "g", "s"]);
    // E eles voltam, com o valor vazio que o domínio espera.
    const voltou = decodificarViaria(serializado);
    expect(voltou.segmentos.every((s) => s.municipios.length === 0 && s.declividadeMediaPct === 0)).toBe(true);
  });

  it("recusa índice de nó fora da lista em vez de devolver grafo quebrado", () => {
    const quebrado = codificarViaria(base);
    quebrado.segmentos[0]!.a = 9999;
    expect(() => decodificarViaria(quebrado)).toThrow(/fora da lista/);
  });

  it("recusa código de superfície desconhecido", () => {
    const quebrado = codificarViaria(base);
    quebrado.segmentos[0]!.s = 42;
    expect(() => decodificarViaria(quebrado)).toThrow(/Código de superfície/);
  });
});
