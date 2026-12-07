import { describe, expect, it } from "vitest";
import { CAMADAS_DO_CENARIO, indiceDeInsercao, ORDEM_Z } from "../../src/map/layers/index";

describe("ordem de z das camadas", () => {
  it("é altimetria, municípios, rotas, densidade, talhões, sedes (de baixo para cima)", () => {
    // A densidade (`lupa`) entrou ABAIXO dos talhões (`upas`) na Fase 3 (D-049): as duas nunca aparecem
    // juntas, porque uma tem maxScale e a outra minScale na mesma escala de troca, mas a ordem importa se
    // alguém mexer nessas escalas. A lista continua literal de propósito — estender é o ponto, afrouxar não.
    expect([...ORDEM_Z]).toEqual(["altimetria", "municipios", "rotas", "lupa", "upas", "sedes"]);
  });

  it("as camadas do cenário seguem a ordem de z", () => {
    const posicoes = CAMADAS_DO_CENARIO.map((c) => ORDEM_Z.indexOf(c));
    expect(posicoes).toEqual([...posicoes].sort((a, b) => a - b));
  });

  it("insere acima das camadas de posição menor e abaixo das de posição maior", () => {
    expect(indiceDeInsercao([], "municipios")).toBe(0);
    expect(indiceDeInsercao(["municipios"], "rotas")).toBe(1);
    expect(indiceDeInsercao(["municipios", "rotas", "sedes"], "upas")).toBe(2);
  });

  it("a altimetria, que chega depois, entra na base", () => {
    expect(indiceDeInsercao(["municipios", "rotas", "upas", "sedes"], "altimetria")).toBe(0);
  });

  it("ignora camadas desconhecidas (basemap, camadas de terceiros)", () => {
    expect(indiceDeInsercao(["outra", "municipios"], "rotas")).toBe(1);
  });
});

describe("conferência da malha de primeira pintura", () => {
  const m = (x: number) => ({ codIbge: "35", nome: "A", rings: [[[x, 0], [x, 1], [x + 1, 1]]], sedeCoord: [x, 0], areaKm2: 1 }) as never;
  it("equivalentes dentro da tolerância; diferentes fora dela", async () => {
    const { malhasEquivalentes } = await import("../../src/map/layers/index");
    expect(malhasEquivalentes([m(1)], [m(1)])).toBe(true);
    expect(malhasEquivalentes([m(1)], [m(1 + 1e-12)])).toBe(true);
    expect(malhasEquivalentes([m(1)], [m(1.001)])).toBe(false);
    expect(malhasEquivalentes([m(1)], [m(1), m(2)])).toBe(false);
  });
});
