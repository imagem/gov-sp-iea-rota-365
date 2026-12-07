// O destaque da página Relações no mapa (D-061): forma por tipo (C-9), o foco maior, e os trechos dos corredores.
import { describe, expect, it } from "vitest";
import { MAX_PROPRIEDADES_NO_REALCE, OPACIDADE_ESMAECIDA, graficosDoDestaque, opacidadeDasRotas, propriedadesDoRealce, simboloNoMapa } from "../../src/map/relacoesOverlay";

describe("símbolo no mapa (C-9)", () => {
  it("município, sede, aglomerado e propriedade têm formas diferentes", () => {
    const formas = (["Municipio", "Sede", "Cluster", "Propriedade"] as const).map((t) => simboloNoMapa(t, false).style);
    expect(new Set(formas).size).toBe(4);
  });

  it("o nó em foco é maior", () => {
    expect(simboloNoMapa("Propriedade", true).size).toBeGreaterThan(simboloNoMapa("Propriedade", false).size);
  });
});

describe("graficosDoDestaque", () => {
  const paths = new Map([
    ["SEG-1", [[[-49.5, -20.5], [-49.4, -20.4]]] as const],
    ["SEG-2", [[[-49.4, -20.4], [-49.3, -20.3]]] as const],
  ]);
  const pathsDe = (id: string) => paths.get(id);

  it("null não desenha nada", () => {
    expect(graficosDoDestaque(null, pathsDe)).toEqual([]);
  });

  it("uma linha por trecho conhecido e um ponto por nó com coordenada que não seja propriedade", () => {
    const g = graficosDoDestaque(
      {
        pontos: [{ id: "MUN-1", lon: -49.4, lat: -20.4, tipo: "Municipio", foco: true }],
        trechos: ["SEG-1", "SEG-2", "SEG-x"],
        propriedades: [],
      },
      pathsDe,
    );
    expect(g.filter((x) => x.tipo === "linha")).toHaveLength(2);
    expect(g.filter((x) => x.tipo === "ponto")).toHaveLength(1);
  });

  it("propriedade não vira ponto: o limite dela é que se realça (sem centroides)", () => {
    const g = graficosDoDestaque({ pontos: [{ id: "UPA-1", lon: -49.5, lat: -20.5, tipo: "Propriedade", foco: false }], trechos: [], propriedades: ["UPA-1"] }, pathsDe);
    expect(g).toEqual([]);
  });
});

describe("propriedadesDoRealce (o resto dos limites esmaece)", () => {
  const base = { pontos: [], trechos: [] };
  it("devolve os ids em foco; sem destaque ou sem propriedades, nada esmaece", () => {
    expect(propriedadesDoRealce({ ...base, propriedades: ["UPA-1", "UPA-2"] })).toEqual(["UPA-1", "UPA-2"]);
    expect(propriedadesDoRealce({ ...base, propriedades: [] })).toBeNull();
    expect(propriedadesDoRealce(null)).toBeNull();
  });

  it("passando do teto a cláusula ficaria pesada e o recorte nada distingue: não esmaece", () => {
    const muitas = Array.from({ length: MAX_PROPRIEDADES_NO_REALCE + 1 }, (_, i) => `UPA-${i}`);
    expect(propriedadesDoRealce({ ...base, propriedades: muitas })).toBeNull();
  });
});

describe("opacidadeDasRotas (as rotas fora da seleção esmaecem)", () => {
  it("com trechos em foco, as rotas esmaecem; sem destaque ou sem trechos, voltam ao normal", () => {
    expect(opacidadeDasRotas({ pontos: [], trechos: ["SEG-1"], propriedades: [] })).toBe(OPACIDADE_ESMAECIDA);
    expect(opacidadeDasRotas({ pontos: [], trechos: [], propriedades: [] })).toBeNull();
    expect(opacidadeDasRotas(null)).toBeNull();
    expect(OPACIDADE_ESMAECIDA).toBeLessThan(0.5);
  });
});
