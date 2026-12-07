import { describe, expect, it } from "vitest";
import type { ArestaRelacao, NoRelacao, TipoNo } from "../../src/domain/grafoRelacoes";
import {
  FORMA_POR_TIPO,
  LIMITE_NOS_NA_CENA,
  LIMITE_POR_GRUPO,
  RAIO_ANEL,
  agruparVizinhos,
  cenaDaVizinhanca,
  type Vizinhanca,
} from "../../src/domain/vizinhanca";

// A vizinhança de um nó, organizada para caber na tela (D-061): grupos por tipo de relação e sentido, os maiores primeiro,
// "outras N" no lugar do excesso, e posições em anel em volta do centro. Puro e determinístico.

const no = (id: string, tipo: TipoNo, valorRS = 0): NoRelacao => ({
  id,
  tipo,
  rotulo: id,
  nPropriedades: 1,
  valorRS,
  lon: null,
  lat: null,
  municipio: null,
  cadeia: null,
  classePorte: null,
  faixaTempo: null,
  altitudeM: null,
  nEquipamentos: null,
  areaTotalHa: null,
  areaProducaoHa: null,
  extensaoKm: null,
  trechos: null,
});

function vizinhanca(centro: NoRelacao, ligacoes: [NoRelacao, ArestaRelacao["tipo"], "sai" | "entra"][]): Vizinhanca {
  const nos = new Map<string, NoRelacao>([[centro.id, centro]]);
  const arestas: ArestaRelacao[] = [];
  for (const [n, tipo, sentido] of ligacoes) {
    nos.set(n.id, n);
    arestas.push(sentido === "sai" ? { origem: centro.id, destino: n.id, tipo, peso: 1 } : { origem: n.id, destino: centro.id, tipo, peso: 1 });
  }
  return { centro, arestas, nos, truncada: false };
}

const muitos = (prefixo: string, n: number, tipo: TipoNo): NoRelacao[] =>
  Array.from({ length: n }, (_, i) => no(`${prefixo}-${String(i).padStart(4, "0")}`, tipo, i));

describe("agruparVizinhos", () => {
  it("agrupa por tipo de aresta e sentido", () => {
    const v = vizinhanca(no("COR-1", "Corredor"), [
      [no("UPA-1", "Propriedade"), "ATENDE", "sai"],
      [no("UPA-2", "Propriedade"), "ISOLA", "sai"],
      [no("CAD-leite", "Cadeia"), "ESCOA_POR", "entra"],
    ]);
    const g = agruparVizinhos(v);
    expect(g.map((x) => `${x.tipoAresta}:${x.sentido}`).sort()).toEqual(["ATENDE:sai", "ESCOA_POR:entra", "ISOLA:sai"]);
  });

  it("a mesma relação com vizinhos de tipos diferentes vira grupos diferentes (a Regional contém municípios E cadeias)", () => {
    const v = vizinhanca(no("REG", "Regional"), [
      ...muitos("MUN", 24, "Municipio").map((n): [NoRelacao, ArestaRelacao["tipo"], "sai"] => [n, "CONTEM", "sai"]),
      ...muitos("CAD", 8, "Cadeia").map((n): [NoRelacao, ArestaRelacao["tipo"], "sai"] => [n, "CONTEM", "sai"]),
    ]);
    const g = agruparVizinhos(v);
    expect(g.map((x) => [x.tipoAresta, x.total])).toEqual([
      ["CONTEM", 24],
      ["CONTEM", 8],
    ]);
    const cena = cenaDaVizinhanca(v, g);
    expect(cena.nos.filter((n) => n.tipo === "Cadeia")).toHaveLength(8);
  });

  it("ordena por valorRS desc e corta em LIMITE_POR_GRUPO com omitidos = total - visiveis", () => {
    const v = vizinhanca(no("MUN-1", "Municipio"), muitos("UPA", 30, "Propriedade").map((n) => [n, "TEM_PROPRIEDADE", "sai"]));
    const [g] = agruparVizinhos(v);
    expect(g!.total).toBe(30);
    expect(g!.visiveis).toHaveLength(LIMITE_POR_GRUPO);
    expect(g!.omitidos).toBe(30 - LIMITE_POR_GRUPO);
    expect(g!.visiveis[0]!.id).toBe("UPA-0029");
    expect(g!.visiveis[1]!.id).toBe("UPA-0028");
  });

  it("ordena pelo PESO da relação, não pelo valor do nó (pergunta 2: o corredor com mais produtores da cadeia vem primeiro)", () => {
    const centro = no("CAD-leite", "Cadeia");
    const rico = no("COR-rico", "Corredor", 1_000_000);
    const leiteiro = no("COR-leiteiro", "Corredor", 10);
    const v: Vizinhanca = {
      centro,
      nos: new Map([
        [centro.id, centro],
        [rico.id, rico],
        [leiteiro.id, leiteiro],
      ]),
      arestas: [
        { origem: "CAD-leite", destino: "COR-rico", tipo: "ESCOA_POR", peso: 2 },
        { origem: "CAD-leite", destino: "COR-leiteiro", tipo: "ESCOA_POR", peso: 40 },
      ],
      truncada: false,
    };
    expect(agruparVizinhos(v)[0]!.visiveis.map((n) => n.id)).toEqual(["COR-leiteiro", "COR-rico"]);
  });

  it("filtro aplica antes de contar omitidos", () => {
    const v = vizinhanca(no("MUN-1", "Municipio"), muitos("UPA", 30, "Propriedade").map((n) => [n, "TEM_PROPRIEDADE", "sai"]));
    const [g] = agruparVizinhos(v, (n) => n.valorRS < 5);
    expect(g!.total).toBe(5);
    expect(g!.omitidos).toBe(0);
  });

  it("grupos ordenados do maior para o menor", () => {
    const v = vizinhanca(no("CAD-leite", "Cadeia"), [
      ...muitos("UPA", 20, "Propriedade").map((n): [NoRelacao, ArestaRelacao["tipo"], "sai"] => [n, "PRODUZIDA_POR", "sai"]),
      [no("REG", "Regional"), "CONTEM", "entra"],
    ]);
    expect(agruparVizinhos(v).map((g) => g.tipoAresta)).toEqual(["PRODUZIDA_POR", "CONTEM"]);
  });
});

describe("cenaDaVizinhanca", () => {
  it("nunca passa de LIMITE_NOS_NA_CENA nós, contando centro e 'outras'", () => {
    const v = vizinhanca(no("REG", "Regional"), [
      ...muitos("A", 1000, "Municipio").map((n): [NoRelacao, ArestaRelacao["tipo"], "sai"] => [n, "CONTEM", "sai"]),
      ...muitos("B", 1000, "Propriedade").map((n): [NoRelacao, ArestaRelacao["tipo"], "sai"] => [n, "TEM_PROPRIEDADE", "sai"]),
      ...muitos("C", 1000, "Cadeia").map((n): [NoRelacao, ArestaRelacao["tipo"], "entra"] => [n, "PRODUZIDA_POR", "entra"]),
    ]);
    const cena = cenaDaVizinhanca(v, agruparVizinhos(v));
    expect(cena.nos.length).toBeLessThanOrEqual(LIMITE_NOS_NA_CENA);
    expect(cena.nos.filter((n) => n.tipo === "Outras")).toHaveLength(3);
  });

  it("corta os maiores grupos primeiro e deixa ao menos 1 por grupo", () => {
    const ligacoes: [NoRelacao, ArestaRelacao["tipo"], "sai"][] = [];
    const tipos: ArestaRelacao["tipo"][] = ["CONTEM", "TEM_PROPRIEDADE", "PRODUZIDA_POR", "AGRUPA", "ATENDE", "ISOLA", "DE_PORTE"];
    tipos.forEach((t, i) => muitos(`G${i}`, 40, "Propriedade").forEach((n) => ligacoes.push([n, t, "sai"])));
    const v = vizinhanca(no("X", "Regional"), ligacoes);
    const cena = cenaDaVizinhanca(v, agruparVizinhos(v));
    expect(cena.nos.length).toBeLessThanOrEqual(LIMITE_NOS_NA_CENA);
    for (const t of tipos) expect(cena.arestas.some((a) => a.tipo === t && !a.para.startsWith("outras:"))).toBe(true);
  });

  it("o centro fica em (0,0) com foco e os demais a RAIO_ANEL", () => {
    const v = vizinhanca(no("COR-1", "Corredor"), [
      [no("UPA-1", "Propriedade"), "ATENDE", "sai"],
      [no("CAD-leite", "Cadeia"), "ESCOA_POR", "entra"],
    ]);
    const cena = cenaDaVizinhanca(v, agruparVizinhos(v));
    const centro = cena.nos.find((n) => n.id === "COR-1")!;
    expect([centro.x, centro.y, centro.foco]).toEqual([0, 0, true]);
    for (const n of cena.nos.filter((x) => x.id !== "COR-1")) expect(Math.hypot(n.x, n.y)).toBeCloseTo(RAIO_ANEL, 6);
  });

  it("um vizinho em dois grupos aparece uma vez na cena, com as duas arestas", () => {
    const u = no("UPA-1", "Propriedade");
    const v = vizinhanca(no("COR-1", "Corredor"), [
      [u, "ATENDE", "sai"],
      [u, "ISOLA", "sai"],
    ]);
    const cena = cenaDaVizinhanca(v, agruparVizinhos(v));
    expect(cena.nos.filter((n) => n.id === "UPA-1")).toHaveLength(1);
    expect(cena.arestas.filter((a) => a.para === "UPA-1" || a.de === "UPA-1").map((a) => a.tipo).sort()).toEqual(["ATENDE", "ISOLA"]);
  });

  it("o nó 'outras' tem forma de anel e diz quantas", () => {
    const v = vizinhanca(no("MUN-1", "Municipio"), muitos("UPA", 30, "Propriedade").map((n) => [n, "TEM_PROPRIEDADE", "sai"]));
    const outras = cenaDaVizinhanca(v, agruparVizinhos(v)).nos.find((n) => n.tipo === "Outras")!;
    expect(outras.forma).toBe("anel");
    expect(outras.omitidos).toBe(30 - LIMITE_POR_GRUPO);
    expect(outras.rotulo).toBe(`+${30 - LIMITE_POR_GRUPO} outras`);
  });

  it("é determinístico", () => {
    const v = vizinhanca(no("MUN-1", "Municipio"), muitos("UPA", 30, "Propriedade").map((n) => [n, "TEM_PROPRIEDADE", "sai"]));
    expect(cenaDaVizinhanca(v, agruparVizinhos(v))).toEqual(cenaDaVizinhanca(v, agruparVizinhos(v)));
  });
});

describe("formas (C-9)", () => {
  it("os tipos que aparecem juntos em volta de uma propriedade têm formas diferentes", () => {
    const juntos: TipoNo[] = ["Propriedade", "Municipio", "FaixaDeTempo", "Cadeia", "ClasseDePorte", "ClasseDeAptidao", "Corredor", "Cluster"];
    expect(new Set(juntos.map((t) => FORMA_POR_TIPO[t])).size).toBe(juntos.length);
  });

  it("os tipos que aparecem em volta da Regional têm formas diferentes", () => {
    const juntos: TipoNo[] = ["Regional", "Municipio", "Cadeia", "ClassePrioridade", "ClasseDePorte"];
    expect(new Set(juntos.map((t) => FORMA_POR_TIPO[t])).size).toBe(juntos.length);
  });

  it("'anel' é só do nó 'outras'", () => {
    expect(Object.values(FORMA_POR_TIPO)).not.toContain("anel");
  });
});
