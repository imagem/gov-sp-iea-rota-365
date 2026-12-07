import { describe, expect, it } from "vitest";
import { montarMunicipios, municipioDe } from "../../src/data/geo/gerarMalha";

describe("limites oficiais do IBGE", () => {
  it("monta os 24 municípios da regional com código oficial", () => {
    const m = montarMunicipios();
    expect(m).toHaveLength(24);
    expect(m.every((x) => /^35\d{5}$/.test(x.codIbge))).toBe(true);
  });

  it("a área total bate com a área real da regional", () => {
    const km2 = montarMunicipios().reduce((t, m) => t + m.areaKm2, 0);
    expect(km2).toBeGreaterThan(7400);
    expect(km2).toBeLessThan(7700);
  });

  it("a razão entre o maior e o menor município é a real, não a comprimida", () => {
    const a = montarMunicipios().map((m) => m.areaKm2).sort((x, y) => x - y);
    expect(a[a.length - 1]! / a[0]!).toBeGreaterThan(6); // real ~8,8; Voronoi era 2,8
  });

  // Review Focus #1
  it("ponto fora de todo limite recai no município mais próximo, sem lançar", () => {
    const m = montarMunicipios();
    expect(() => municipioDe([-48.0, -19.0], m)).not.toThrow();
    expect(m.some((x) => x.nome === municipioDe([-48.0, -19.0], m))).toBe(true);
  });

  it("ponto dentro de um limite é atribuído a esse município, não ao centroide mais próximo", () => {
    const m = montarMunicipios();
    for (const x of m) expect(municipioDe(x.sedeCoord, m), x.nome).toBe(x.nome);
  });
});
