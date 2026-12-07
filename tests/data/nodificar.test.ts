// @vitest-environment node
import { describe, expect, it } from "vitest";

import { CLASSES_RURAIS, ehViaRural, nodificar } from "../../src/data/geo/nodificar";
import type { LinhaBruta } from "../../src/data/geo/nodificar";

const via = (paths: LinhaBruta["paths"], highway = "track", surface?: string): LinhaBruta => ({
  paths,
  highway,
  ...(surface === undefined ? {} : { surface }),
});

/*
 * A poda de componentes com menos de 20 nós (R-10) é política de limpeza da rede inteira; as
 * fixações abaixo têm três ou quatro nós e seriam varridas por ela. Os testes de geometria a
 * desligam; a poda em si tem teste próprio, no fim do arquivo.
 */
const nod = (linhas: LinhaBruta[]) => nodificar(linhas, { componenteMinimaNos: 1 });

describe("nodificar", () => {
  it("cria nó no cruzamento de duas linhas sem vértice comum", () => {
    const r = nod([
      via([
        [-49.5, -20.9],
        [-49.4, -20.9],
      ]),
      via([
        [-49.45, -20.95],
        [-49.45, -20.85],
      ]),
    ]);
    expect(r.nos).toHaveLength(5); // 4 extremidades + 1 cruzamento
    expect(r.segmentos).toHaveLength(4); // cada linha partida em duas
  });

  it("descarta geometria degenerada sem lançar", () => {
    const r = nod([
      via([[-49.5, -20.9]]), // ponto único
      via([
        [-49.5, -20.9],
        [-49.5, -20.9],
      ]), // comprimento zero
      via([
        [-49.5, -20.9],
        [-49.4, -20.9],
        [-49.5, -20.9],
      ]), // laço
    ]);
    expect(r.segmentos.every((s) => s.extensaoKm > 0)).toBe(true);
  });

  it("traduz surface do OSM em classe de superfície", () => {
    const sup = (surface?: string) =>
      nod([
        via(
          [
            [-49.5, -20.9],
            [-49.4, -20.9],
          ],
          "track",
          surface,
        ),
      ]).segmentos[0]!.classeSuperficie;
    expect(sup("asphalt")).toBe("Pavimentada");
    expect(sup("gravel")).toBe("Cascalho");
    expect(sup(undefined)).toBe("Terra"); // `track` sem tag: terra pela classe da via
  });

  /*
   * R-8: 30% das vias do recorte não trazem `surface`. Recair em `Terra` para todas rotularia rodovia
   * primária como estrada de terra — e `classeSuperficie` alimenta `custoMin` e o fator F4 do score.
   * A recaída passa a ser pela classe da via, e a origem do valor fica registrada no segmento.
   */
  describe("R-8: recaída por classe da via quando falta `surface`", () => {
    const classeDe = (highway: string, surface?: string) => {
      const s = nod([
        via(
          [
            [-49.5, -20.9],
            [-49.4, -20.9],
          ],
          highway,
          surface,
        ),
      ]).segmentos[0]!;
      return [s.classeSuperficie, s.origemSuperficie] as const;
    };

    it("sem tag, a via arterial é pavimentada e a rural é de terra", () => {
      expect(classeDe("primary")).toEqual(["Pavimentada", "inferida"]);
      expect(classeDe("secondary")).toEqual(["Pavimentada", "inferida"]);
      expect(classeDe("tertiary")).toEqual(["Pavimentada", "inferida"]);
      expect(classeDe("residential")).toEqual(["Pavimentada", "inferida"]); // fora da rede rural (R-11), mas a regra continua valendo
      expect(classeDe("unclassified")).toEqual(["Cascalho", "inferida"]);
      expect(classeDe("service")).toEqual(["Terra", "inferida"]);
      expect(classeDe("track")).toEqual(["Terra", "inferida"]);
    });

    it("a tag observada prevalece sobre a classe da via", () => {
      expect(classeDe("primary", "dirt")).toEqual(["Terra", "observada"]);
      expect(classeDe("track", "asphalt")).toEqual(["Pavimentada", "observada"]);
    });

    it("valor de `surface` fora do vocabulário conhecido cai na classe da via, como ausência", () => {
      expect(classeDe("primary", "mud")).toEqual(["Pavimentada", "inferida"]);
    });

    it("mapeia os valores raros observados no recorte", () => {
      expect(classeDe("track", "paving_stones")[0]).toBe("Pavimentada");
      expect(classeDe("track", "sett")[0]).toBe("Pavimentada");
      expect(classeDe("track", "wood")[0]).toBe("Pavimentada");
      expect(classeDe("track", "pebblestone")[0]).toBe("Cascalho");
      expect(classeDe("track", "grass")[0]).toBe("Terra");
      expect(classeDe("track", "sand")[0]).toBe("Terra");
    });
  });

  it("une extremidades coincidentes num nó só e preserva a continuidade", () => {
    const r = nod([
      via([
        [-49.5, -20.9],
        [-49.45, -20.9],
      ]),
      via([
        [-49.45, -20.9],
        [-49.4, -20.9],
      ]),
    ]);
    expect(r.nos).toHaveLength(3);
    expect(r.segmentos).toHaveLength(2);
    expect(r.segmentos[0]!.noB).toBe(r.segmentos[1]!.noA);
  });

  it("não parte a linha em vértice intermediário de grau 2", () => {
    // Abaixo do teto de 8 km de propósito: aqui se testa o grau, não o reparte do teto.
    const r = nod([
      via([
        [-49.5, -20.9],
        [-49.48, -20.9],
        [-49.46, -20.9],
      ]),
    ]);
    expect(r.segmentos).toHaveLength(1);
    expect(r.segmentos[0]!.paths[0]).toHaveLength(3);
  });

  it("solda extremidade a menos de 1 m do interior de outra linha", () => {
    // ~0,5 m ao norte da linha leste-oeste: o OSM traz T sem nó comum quando os dois ways foram
    // digitalizados em sessões diferentes.
    const r = nod([
      via([
        [-49.5, -20.9],
        [-49.4, -20.9],
      ]),
      via([
        [-49.45, -20.900005],
        [-49.45, -20.95],
      ]),
    ]);
    expect(r.segmentos).toHaveLength(3);
    const ids = new Set(r.segmentos.flatMap((s) => [s.noA, s.noB]));
    expect(ids.size).toBe(4); // 3 extremidades livres + o nó soldado
  });

  it("não solda travessia a mais de 1 m de distância", () => {
    const r = nod([
      via([
        [-49.5, -20.9],
        [-49.4, -20.9],
      ]),
      via([
        [-49.45, -20.8999], // ~11 m ao norte, e some para o norte: não há travessia, só aproximação
        [-49.45, -20.85],
      ]),
    ]);
    expect(r.segmentos).toHaveLength(2);
  });

  it("devolve campos de fase posterior em branco e extensão coerente", () => {
    const r = nod([
      via([
        [-49.5, -20.9],
        [-49.4, -20.9],
      ]),
    ]);
    const s = r.segmentos[0]!;
    expect(s.municipios).toEqual([]); // Task 3
    expect(s.declividadeMediaPct).toBe(0); // Task 5
    expect(s.extensaoKm).toBeCloseTo(10.42, 1); // 0,1° de longitude em ~21°S
    expect(s.id).toMatch(/^SEG-\d{4,}$/);
    expect(r.nos.every((n) => /^NO-\d{4,}$/.test(n.id))).toBe(true);
  });

  it("é determinística e independente da ordem de entrada nas chaves geométricas", () => {
    const linhas = [
      via([
        [-49.5, -20.9],
        [-49.4, -20.9],
      ]),
      via([
        [-49.45, -20.95],
        [-49.45, -20.85],
      ]),
    ];
    const a = nod(linhas);
    const b = nod(linhas);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    // A ordenação por chave do primeiro vértice não depende da ordem em que as linhas chegaram.
    const c = nod([...linhas].reverse());
    expect(c.segmentos.map((s) => s.paths[0]![0])).toEqual(a.segmentos.map((s) => s.paths[0]![0]));
  });
  /*
   * R-9: o OSM parte a mesma estrada em dezenas de ways, e cada emenda virava um segmento. Juntar
   * de volta é merge de topologia; a polilinha interna é preservada.
   */
  describe("R-9: contração das cadeias de grau 2", () => {
    const emenda = (classeA: string, classeB: string, supA?: string, supB?: string) =>
      nod([
        via(
          [
            [-49.5, -20.9],
            [-49.48, -20.9],
          ],
          classeA,
          supA,
        ),
        via(
          [
            [-49.48, -20.9],
            [-49.47, -20.9],
          ],
          classeB,
          supB,
        ),
      ]);

    it("funde dois ways da mesma classe num trecho só, sem perder vértice", () => {
      const r = emenda("track", "track");
      expect(r.segmentos).toHaveLength(1);
      expect(r.nos).toHaveLength(2);
      // O vértice da emenda vira ponto de forma: a geometria continua inteira.
      expect(r.segmentos[0]!.paths[0]).toEqual([
        [-49.5, -20.9],
        [-49.48, -20.9],
        [-49.47, -20.9],
      ]);
      expect(r.diagnostico.arcosContraidos).toBe(1);
    });

    it("não funde quando a classe da via muda", () => {
      const r = emenda("track", "unclassified");
      expect(r.segmentos).toHaveLength(2);
      expect(r.nos).toHaveLength(3);
      expect(r.diagnostico.arcosContraidos).toBe(0);
    });

    it("não funde num entroncamento de grau 3", () => {
      const r = nod([
        via([
          [-49.5, -20.9],
          [-49.48, -20.9],
        ]),
        via([
          [-49.48, -20.9],
          [-49.47, -20.9],
        ]),
        via([
          [-49.48, -20.9],
          [-49.48, -20.89],
        ]),
      ]);
      expect(r.segmentos).toHaveLength(3);
      expect(r.diagnostico.arcosContraidos).toBe(0);
    });

    it("na fusão, vence a superfície que cobre mais metros", () => {
      // 2,08 km de asfalto contra 1,04 km de terra.
      const r = emenda("track", "track", "asphalt", "dirt");
      expect(r.segmentos[0]!.classeSuperficie).toBe("Pavimentada");
      expect(r.segmentos[0]!.origemSuperficie).toBe("observada");
    });

    it("uma aresta inferida basta para o trecho inteiro ser inferido", () => {
      // O segundo way não traz `surface`: a classe dele é palpite, e o trecho fundido herda isso.
      const r = emenda("track", "track", "asphalt", undefined);
      expect(r.segmentos[0]!.origemSuperficie).toBe("inferida");
    });
  });

  describe("banda de 0,5 a 8 km do domínio", () => {
    it("reparte a cadeia longa em pedaços iguais abaixo do teto", () => {
      // 41 vértices a cada ~520 m: 20,8 km no total.
      const pontos = Array.from({ length: 41 }, (_, i) => [-49.6 + i * 0.005, -20.9] as [number, number]);
      const r = nod([via(pontos)]);
      expect(r.segmentos).toHaveLength(3);
      for (const s of r.segmentos) {
        expect(s.extensaoKm).toBeLessThanOrEqual(8);
        expect(s.extensaoKm).toBeGreaterThan(5);
      }
      // A soma dos pedaços é o comprimento da cadeia: o reparte não perde nem inventa estrada.
      const soma = r.segmentos.reduce((t, s) => t + s.extensaoKm, 0);
      expect(soma).toBeCloseTo(20.8, 0);
      expect(r.diagnostico.cortesPorTeto).toBe(2);
    });

    it("não estica o toco curto: ele sai abaixo do piso e é contado", () => {
      const r = nod([
        via([
          [-49.5, -20.9],
          [-49.498, -20.9],
        ]),
      ]);
      expect(r.segmentos).toHaveLength(1);
      expect(r.segmentos[0]!.extensaoKm).toBeLessThan(0.5);
      expect(r.diagnostico.abaixoDoPiso).toBe(1);
    });
  });

  /*
   * R-10: a grade de 1e-7° só une pontas EXATAMENTE coincidentes, e a solda contra o interior
   * rejeita a projeção que cai na ponta. Sem este passo, duas pontas a 55 cm ficam dois nós.
   */
  it("funde duas pontas a menos de 1 m num nó só", () => {
    const r = nod([
      via([
        [-49.5, -20.9],
        [-49.48, -20.9],
      ]),
      // Classe diferente de propósito: assim a continuidade não vem da contração, e sim da fusão.
      via(
        [
          [-49.48, -20.900005],
          [-49.46, -20.900005],
        ],
        "unclassified",
      ),
    ]);
    expect(r.diagnostico.fusoesDePonta).toBe(1);
    expect(r.nos).toHaveLength(3);
    expect(r.segmentos).toHaveLength(2);
    expect(r.segmentos[0]!.noB).toBe(r.segmentos[1]!.noA);
  });

  it("deixa em paz duas pontas a mais de 1 m", () => {
    const r = nod([
      via([
        [-49.5, -20.9],
        [-49.48, -20.9],
      ]),
      via(
        [
          [-49.48, -20.9001], // ~11 m
          [-49.46, -20.9001],
        ],
        "unclassified",
      ),
    ]);
    expect(r.diagnostico.fusoesDePonta).toBe(0);
    expect(r.nos).toHaveLength(4);
  });

  /*
   * Três vias pelo MESMO ponto: os três pares (A,B), (A,C) e (B,C) calculam o mesmo cruzamento, e
   * cada aresta recebe o corte mais de uma vez. Sem a deduplicação por vértice sairiam trechos de
   * comprimento zero e nós repetidos.
   */
  it("deduplica o corte quando três vias cruzam no mesmo ponto", () => {
    const r = nod([
      via([
        [-49.47, -20.9],
        [-49.43, -20.9],
      ]),
      via([
        [-49.45, -20.92],
        [-49.45, -20.88],
      ]),
      via([
        [-49.47, -20.92],
        [-49.43, -20.88],
      ]),
    ]);
    expect(r.nos).toHaveLength(7); // 6 extremidades + 1 cruzamento comum
    expect(r.segmentos).toHaveLength(6);
    expect(r.segmentos.every((s) => s.extensaoKm > 0)).toBe(true);
    // Nenhum trecho com vértice repetido em sequência.
    for (const s of r.segmentos) {
      const p = s.paths[0]!;
      for (let i = 1; i < p.length; i++) expect(p[i]).not.toEqual(p[i - 1]);
    }
  });

  it("poda as componentes conexas com menos de 20 nós (R-10)", () => {
    // Uma escada com 24 nós, e um par solto de 2 nós bem longe dela.
    const escada = Array.from({ length: 24 }, (_, i) => [-49.6 + i * 0.002, -20.9] as [number, number]);
    const linhas = [
      ...escada.slice(0, -1).map((p, i) => via([p, escada[i + 1]!], i % 2 === 0 ? "track" : "unclassified")),
      via([
        [-49.2, -20.5],
        [-49.198, -20.5],
      ]),
    ];
    const comPoda = nodificar(linhas);
    const semPoda = nodificar(linhas, { componenteMinimaNos: 1 });
    expect(semPoda.nos).toHaveLength(26);
    expect(comPoda.nos).toHaveLength(24);
    expect(comPoda.diagnostico.componentesPodadas).toBe(1);
    expect(comPoda.diagnostico.trechosPodados).toBe(1);
  });
  /*
   * R-11: a rede de análise é a rural. `residential` e `service` são a malha urbana — 62,4% dos
   * ways do recorte e só 38,4% dos quilômetros — e rua de cidade não é objeto de perenização.
   */
  describe("R-11: recorte da rede rural", () => {
    it("aceita as cinco classes rurais", () => {
      for (const c of ["primary", "secondary", "tertiary", "unclassified", "track"]) {
        expect(ehViaRural(c)).toBe(true);
      }
      expect([...CLASSES_RURAIS].sort()).toEqual(["primary", "secondary", "tertiary", "track", "unclassified"]);
    });

    it("recusa a malha urbana", () => {
      expect(ehViaRural("residential")).toBe(false);
      expect(ehViaRural("service")).toBe(false);
      expect(ehViaRural("footway")).toBe(false);
    });

    it("a alça de acesso entra junto com a via que ela serve", () => {
      // Sem isto o trevo da rodovia viraria dois tocos soltos.
      expect(ehViaRural("primary_link")).toBe(true);
      expect(ehViaRural("secondary_link")).toBe(true);
      expect(ehViaRural("service_link")).toBe(false);
    });
  });
});
