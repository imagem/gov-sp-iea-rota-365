import { beforeAll, describe, expect, it } from "vitest";
import { FAIXAS_ACESSO_MIN, VELOCIDADE_ACESSO_KMH } from "../../src/config/app.config";
import { FAIXAS, classificarPorFaixa, dentroDoLimiar, faixaDoTempo, noDaSede, tempoAteOrigem, temposAteOrigem } from "../../src/domain/acessibilidade";
import { construirGrafo, type Grafo } from "../../src/domain/graph";
import type { Faixa, NoGrafo, SegmentoRotaBase, Upa } from "../../src/domain/types";

// Mesma fixture de graph.test.ts: 1 km pavimentado plano = 1 min, então extensão em km == custo em min.
//   A(sede de M) -2- C -3- D -2- E -1- F ; A -4- B ; B -1- C ; B -8- D.  Ilha: Z-Y. ISOLADO: nó sem via.
const seg = (id: string, noA: string, noB: string, extensaoKm: number): SegmentoRotaBase => ({
  id,
  paths: [[[0, 0], [0, 0]]],
  noA,
  noB,
  municipios: ["M"],
  extensaoKm,
  classeSuperficie: "Pavimentada",
  declividadeMediaPct: 0,
});
const no = (id: string, sedeDe?: string): NoGrafo => ({ id, coord: [0, 0], ...(sedeDe ? { sedeDe } : {}) });
const nos = [no("A", "M"), no("B"), no("C"), no("D"), no("E"), no("F"), no("Z"), no("Y"), no("ISOLADO")];
const segs = [seg("AB", "A", "B", 4), seg("AC", "A", "C", 2), seg("BC", "B", "C", 1), seg("CD", "C", "D", 3), seg("BD", "B", "D", 8), seg("DE", "D", "E", 2), seg("EF", "E", "F", 1), seg("ZY", "Z", "Y", 1)];

const upa = (id: string, noAcessoId: string, distRotaM = 0): Upa => ({ id, municipio: "M", noAcessoId, distRotaM, tempoSedeMin: 0 }) as Upa;

let g: Grafo;
beforeAll(() => {
  g = construirGrafo(segs, nos);
});

describe("tempoAteOrigem", () => {
  it("é o custo do caminho quando a propriedade está na via", () => {
    expect(tempoAteOrigem(g, upa("u", "F"), "A")).toBeCloseTo(8, 6); // F-E-D-C-A
  });

  it("inclui o acesso à via a 5 km/h (§3.7): 1.000 m a mais são 12 min a mais", () => {
    expect(VELOCIDADE_ACESSO_KMH).toBe(5);
    const naVia = tempoAteOrigem(g, upa("u", "F", 0), "A");
    const a1km = tempoAteOrigem(g, upa("u", "F", 1000), "A");
    expect(a1km - naVia).toBeCloseTo(12, 6);
    expect(a1km).toBeCloseTo(20, 6);
  });

  it("propriedade no próprio nó de origem custa só o acesso", () => {
    expect(tempoAteOrigem(g, upa("u", "A", 500), "A")).toBeCloseTo(6, 6);
  });

  it("ilha, nó sem via e id inexistente são inalcançáveis (nunca 0, nunca NaN)", () => {
    for (const noId of ["Z", "ISOLADO", "NAO-EXISTE"]) expect(tempoAteOrigem(g, upa("u", noId), "A")).toBe(Number.POSITIVE_INFINITY);
    expect(tempoAteOrigem(g, upa("u", "F"), "NAO-EXISTE")).toBe(Number.POSITIVE_INFINITY);
  });

  it("a versão em lote (uma árvore por origem) dá o mesmo que o cálculo individual", () => {
    const upas = [upa("1", "F", 300), upa("2", "B"), upa("3", "Z"), upa("4", "A", 1000), upa("5", "NAO-EXISTE")];
    const lote = temposAteOrigem(g, upas, "A");
    expect(lote).toEqual(upas.map((u) => tempoAteOrigem(g, u, "A")));
  });
});

describe("faixaDoTempo", () => {
  it("limite superior inclusivo em cada faixa, e a mesma regra do limiar", () => {
    expect(FAIXAS_ACESSO_MIN).toEqual([15, 30, 45, 60]);
    const casos: [number, Faixa][] = [[0, "0–15"], [15, "0–15"], [15.001, "15–30"], [30, "15–30"], [45, "30–45"], [60, "45–60"], [60.001, ">60"], [1e6, ">60"]];
    for (const [t, f] of casos) expect(faixaDoTempo(t), `t=${t}`).toBe(f);
  });

  it("infinito e NaN vão para Inalcançável, nunca para '>60'", () => {
    expect(faixaDoTempo(Number.POSITIVE_INFINITY)).toBe("Inalcançável");
    expect(faixaDoTempo(Number.NaN)).toBe("Inalcançável");
  });
});

describe("classificarPorFaixa", () => {
  const upas = [upa("a", "A"), upa("b", "C"), upa("c", "D"), upa("d", "F"), upa("e", "F", 3000), upa("f", "Z"), upa("g", "ISOLADO")];
  // tempos até A: 0, 2, 5, 8, 8+36=44, inf, inf

  it("cada UPA cai na faixa certa", () => {
    const r = classificarPorFaixa(g, upas, "A");
    expect(r.get("0–15")!.map((u) => u.id)).toEqual(["a", "b", "c", "d"]);
    expect(r.get("30–45")!.map((u) => u.id)).toEqual(["e"]);
    expect(r.get("Inalcançável")!.map((u) => u.id)).toEqual(["f", "g"]);
  });

  it("as faixas particionam o conjunto sem perder nem duplicar UPA", () => {
    const r = classificarPorFaixa(g, upas, "A");
    const ids = [...r.values()].flat().map((u) => u.id);
    expect(ids.slice().sort()).toEqual(upas.map((u) => u.id).sort());
    expect(FAIXAS).toHaveLength(6);
    expect([...r.keys()]).toEqual([...FAIXAS]);
  });

  it("UPA inalcançável vai para a faixa própria, nunca para '>60'", () => {
    const ilhada = upa("ilha", "Z");
    const r = classificarPorFaixa(g, [ilhada], "A");
    expect(r.get("Inalcançável")).toContain(ilhada);
    expect(r.get(">60")).toEqual([]);
  });
});

describe("dentroDoLimiar", () => {
  const upas = [upa("a", "A"), upa("b", "C"), upa("d", "F"), upa("e", "F", 3000), upa("f", "Z")];
  // tempos: 0, 2, 8, 44, inf

  it("separa dentro, fora e inalcançáveis", () => {
    const r = dentroDoLimiar(g, upas, "A", 10);
    expect(r.dentro.map((u) => u.id)).toEqual(["a", "b", "d"]);
    expect(r.fora.map((u) => u.id)).toEqual(["e"]);
    expect(r.inalcancaveis.map((u) => u.id)).toEqual(["f"]);
  });

  it("o limiar é inclusivo: tempo == limiar está dentro", () => {
    expect(dentroDoLimiar(g, upas, "A", 8).dentro.map((u) => u.id)).toContain("d");
    expect(dentroDoLimiar(g, upas, "A", 7.99).dentro.map((u) => u.id)).not.toContain("d");
  });

  it("é monotônico: aumentar o limiar nunca reduz 'dentro', e a soma das três listas é constante", () => {
    let anterior = -1;
    for (let m = 5; m <= 120; m += 5) {
      const r = dentroDoLimiar(g, upas, "A", m);
      expect(r.dentro.length).toBeGreaterThanOrEqual(anterior);
      expect(r.dentro.length + r.fora.length + r.inalcancaveis.length).toBe(upas.length);
      anterior = r.dentro.length;
    }
    expect(dentroDoLimiar(g, upas, "A", 120).dentro.length).toBeGreaterThan(dentroDoLimiar(g, upas, "A", 5).dentro.length);
  });

  it("dentroDoLimiar separa inalcançáveis de 'fora'", () => {
    const r = dentroDoLimiar(g, [upa("ilha", "Z")], "A", 30);
    expect(r.inalcancaveis).toHaveLength(1);
    expect(r.fora).toHaveLength(0);
    expect(r.dentro).toHaveLength(0);
  });

  it("coerente com as faixas: 'dentro' de 30 min == faixas 0–15 e 15–30", () => {
    const porFaixa = classificarPorFaixa(g, upas, "A");
    const ateTrinta = [...porFaixa.get("0–15")!, ...porFaixa.get("15–30")!].map((u) => u.id).sort();
    expect(dentroDoLimiar(g, upas, "A", 30).dentro.map((u) => u.id).sort()).toEqual(ateTrinta);
  });
});

describe("noDaSede", () => {
  it("acha o nó da sede pelo nome do município; município sem sede dá null", () => {
    expect(noDaSede(g, "M")).toBe("A");
    expect(noDaSede(g, "Outro")).toBeNull();
  });
});
