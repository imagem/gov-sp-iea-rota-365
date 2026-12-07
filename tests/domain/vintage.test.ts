import { describe, expect, it } from "vitest";
import {
  ANO_BASE_LUPA,
  VINTAGE_LUPA,
  defasagemAnos,
  rotuloVintage,
} from "../../src/domain/vintage";

describe("vintage do LUPA", () => {
  it("expõe a base e o ano de referência", () => {
    expect(VINTAGE_LUPA).toBe("LUPA 2016/17");
    expect(ANO_BASE_LUPA).toBe(2017);
  });

  it("calcula a defasagem contra a data corrente", () => {
    expect(defasagemAnos(new Date("2026-09-28"))).toBe(9);
    expect(defasagemAnos(new Date("2030-01-01"))).toBe(13);
  });

  it("o rótulo nomeia a base e a defasagem", () => {
    expect(rotuloVintage(new Date("2026-09-28"))).toBe("LUPA 2016/17 · 9 anos de defasagem");
  });
});
