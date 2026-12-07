/*
 * O grafo "quem fica isolado": a via fechada no centro, os municípios atingidos num anel, as propriedades no anel de fora.
 * É função pura sobre o `ResultadoInterdicao` que o simulador já produz — sem Knowledge, sem portal, sem rede.
 */
import { describe, expect, it } from "vitest";
import type { PropriedadeAfetada, ResultadoInterdicao } from "../../src/domain/interdicao";
import { cenaDoIsolamento, montarGrafoDeIsolamento, notaDasOmitidas } from "../../src/domain/grafoIsolamento";

const afetada = (upaId: string, municipio: string, efeito: PropriedadeAfetada["efeito"], valorRS = 1000): PropriedadeAfetada => ({
  upaId,
  municipio,
  cadeia: "soja" as PropriedadeAfetada["cadeia"],
  valorRS,
  antesMin: 10,
  depoisMin: efeito === "isolada" ? Infinity : 30,
  acrescimoMin: efeito === "isolada" ? Infinity : 20,
  acrescimoPct: efeito === "isolada" ? Infinity : 200,
  efeito,
});

const resultado = (afetadas: PropriedadeAfetada[]): ResultadoInterdicao => ({
  trechosFisicos: 2,
  extensaoKm: 3.2,
  nAtingidas: afetadas.length,
  nIsoladas: afetadas.filter((a) => a.efeito === "isolada").length,
  nDesvioLongo: afetadas.filter((a) => a.efeito === "desvio-longo").length,
  nDesvioCurto: afetadas.filter((a) => a.efeito === "desvio-curto").length,
  valorIsoladoRS: 0,
  valorEmDesvioRS: 0,
  acrescimoMedioMin: 0,
  acrescimoMaxMin: 0,
  semAcessoAntes: 0,
  afetadas,
  porMunicipio: [],
  porCadeia: [],
});

const BASE = [
  afetada("UPA-1", "Mirassol", "isolada", 5000),
  afetada("UPA-2", "Mirassol", "desvio-longo"),
  afetada("UPA-3", "Bady Bassitt", "isolada", 3000),
  afetada("UPA-4", "Bady Bassitt", "desvio-curto"),
];

describe("montarGrafoDeIsolamento", () => {
  it("põe a via fechada como único nó central e liga cada município a ela", () => {
    const g = montarGrafoDeIsolamento(resultado(BASE), "Via X");
    const vias = g.nos.filter((n) => n.tipo === "via");
    expect(vias).toHaveLength(1);
    expect(vias[0]).toMatchObject({ rotulo: "Via X", x: 0, y: 0 });
    const munis = g.nos.filter((n) => n.tipo === "municipio");
    expect(munis.map((n) => n.rotulo).sort()).toEqual(["Bady Bassitt", "Mirassol"]);
    for (const m of munis) expect(g.arestas.some((a) => a.de === vias[0]!.id && a.para === m.id)).toBe(true);
  });

  it("liga cada propriedade ao seu município, carregando o efeito na aresta", () => {
    const g = montarGrafoDeIsolamento(resultado(BASE), "Via X");
    const upa1 = g.nos.find((n) => n.id === "UPA-1")!;
    const mirassol = g.nos.find((n) => n.tipo === "municipio" && n.rotulo === "Mirassol")!;
    const aresta = g.arestas.find((a) => a.para === "UPA-1")!;
    expect(upa1.tipo).toBe("propriedade");
    expect(aresta.de).toBe(mirassol.id);
    expect(aresta.efeito).toBe("isolada");
  });

  it("dá a cada nó uma posição finita, e a propriedade fica mais longe do centro que o município", () => {
    const g = montarGrafoDeIsolamento(resultado(BASE), "Via X");
    for (const n of g.nos) {
      expect(Number.isFinite(n.x)).toBe(true);
      expect(Number.isFinite(n.y)).toBe(true);
    }
    const r = (id: string): number => Math.hypot(g.nos.find((n) => n.id === id)!.x, g.nos.find((n) => n.id === id)!.y);
    expect(r("UPA-1")).toBeGreaterThan(r(g.nos.find((n) => n.tipo === "municipio")!.id));
  });

  it("é determinístico: o mesmo resultado dá o mesmo desenho", () => {
    expect(montarGrafoDeIsolamento(resultado(BASE), "V")).toEqual(montarGrafoDeIsolamento(resultado(BASE), "V"));
  });

  it("limita as propriedades desenhadas, guarda as isoladas primeiro e conta as omitidas", () => {
    const muitas = Array.from({ length: 10 }, (_, i) => afetada(`I-${i}`, "Mirassol", "isolada", 100 + i)).concat(
      Array.from({ length: 10 }, (_, i) => afetada(`D-${i}`, "Mirassol", "desvio-curto")),
    );
    const g = montarGrafoDeIsolamento(resultado(muitas), "V", { limitePropriedades: 12 });
    const props = g.nos.filter((n) => n.tipo === "propriedade");
    expect(props).toHaveLength(12);
    expect(props.filter((n) => n.efeito === "isolada")).toHaveLength(10);
    expect(g.omitidas).toBe(8);
  });

  it("sem propriedade afetada, só a via aparece", () => {
    const g = montarGrafoDeIsolamento(resultado([]), "V");
    expect(g.nos).toHaveLength(1);
    expect(g.arestas).toHaveLength(0);
    expect(g.omitidas).toBe(0);
  });
});

describe("cenaDoIsolamento (o grafo da Interdição no componente interativo, D-061)", () => {
  const g = montarGrafoDeIsolamento(resultado(BASE), "Via X");
  const cena = cenaDoIsolamento(g);

  it("mantém os ids e as posições do desenho", () => {
    expect(cena.nos.map((n) => [n.id, n.x, n.y])).toEqual(g.nos.map((n) => [n.id, n.x, n.y]));
    expect(cena.arestas).toHaveLength(g.arestas.length);
  });

  it("a via é o foco; cada efeito tem forma própria, diferente da via e do município (C-9)", () => {
    const forma = (id: string) => cena.nos.find((n) => n.id === id)!.forma;
    expect(cena.nos.find((n) => n.id === "via")!.foco).toBe(true);
    const formas = [forma("via"), forma("municipio:Mirassol"), forma("UPA-1"), forma("UPA-2"), forma("UPA-4")];
    expect(new Set(formas).size).toBe(5);
    expect(cena.nos.find((n) => n.id === "UPA-1")!.variante).toBe("isolada");
  });

  it("a aresta de quem fica isolado é do tipo ISOLA", () => {
    expect(cena.arestas.find((a) => a.para === "UPA-1")!.tipo).toBe("ISOLA");
    expect(cena.arestas.find((a) => a.para === "UPA-2")!.tipo).not.toBe("ISOLA");
  });
});

describe("notaDasOmitidas", () => {
  it("diz quantas ficaram de fora do desenho", () => {
    expect(notaDasOmitidas(0)).toBeNull();
    expect(notaDasOmitidas(1)).toBe("1 propriedade a mais fora do desenho");
    expect(notaDasOmitidas(12)).toBe("12 propriedades a mais fora do desenho");
  });
});
