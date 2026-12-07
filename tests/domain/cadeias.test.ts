import { beforeAll, describe, expect, it } from "vitest";
import { SEED_PADRAO } from "../../src/config/app.config";
import { gerarCenario } from "../../src/data/scenario";
import { naoAtendidas, reagregarPorCadeia, resumoPorMunicipioECadeia, sequenciaDeColeta, type SegmentoPorCadeia } from "../../src/domain/cadeias";
import type { Cadeia, Municipio, SegmentoRota, Upa } from "../../src/domain/types";

const CADEIAS: Cadeia[] = ["leite", "ovos", "hortalicas", "cafe", "cana", "citros", "graos", "corte"];

function upa(id: string, cadeia: Cadeia, distRotaM: number, extra: Partial<Upa> = {}): Upa {
  return { id, cadeia, distRotaM, municipio: "Adolfo", producaoTAno: 10, valorProducaoRS: 1000, ...extra } as Upa;
}
function seg(id: string, upasAtendidas: string[], extra: Partial<SegmentoRota> = {}): SegmentoRota {
  return {
    id, noA: "A", noB: id, paths: [], municipios: ["Adolfo"], extensaoKm: 1, classeSuperficie: "Terra", declividadeMediaPct: 0,
    nUpas: upasAtendidas.length, producaoValorRS: 0, fracSemAlternativa: 0, nUpasServico: 0, upasAtendidas, ...extra,
  } as SegmentoRota;
}
const mun = (nome: string): Municipio => ({ nome, codIbge: "x", rings: [], sedeCoord: [0, 0], areaKm2: 1 });

// Fixture pequena, de números conhecidos. Leite: L1 (500 m), L2 (1.000 m), L3 (2.500 m), L4 (6.000 m). Ovos: O1 (300 m), O2 (1.500 m).
const upasFix: Upa[] = [
  upa("L1", "leite", 500, { producaoTAno: 20, valorProducaoRS: 100 }),
  upa("L2", "leite", 1000, { producaoTAno: 30, valorProducaoRS: 200 }),
  upa("L3", "leite", 2500, { producaoTAno: 40, valorProducaoRS: 300 }),
  upa("L4", "leite", 6000, { producaoTAno: 50, valorProducaoRS: 400 }),
  upa("O1", "ovos", 300, { producaoTAno: 5, valorProducaoRS: 7 }),
  upa("O2", "ovos", 1500, { producaoTAno: 6, valorProducaoRS: 9 }),
];
// S1 atende L1, L2, O1; S2 atende L2, L3, O1, O2 (L2 e O1 estão nos dois: ficam no caminho de ambos).
const segsFix: SegmentoRota[] = [seg("S1", ["L1", "L2", "O1"], { extensaoKm: 2 }), seg("S2", ["L2", "L3", "O1", "O2"], { extensaoKm: 1 }), seg("S3", [])];
const fix = { upas: upasFix, segmentos: segsFix };

describe("reagregarPorCadeia (FR-052)", () => {
  it("restringe nUpas, valor e toneladas às UPAs da cadeia, e devolve cópias", () => {
    const r = reagregarPorCadeia(fix, "leite");
    const s1 = r.find((s) => s.id === "S1")!;
    const s2 = r.find((s) => s.id === "S2")!;
    expect([s1.nUpas, s1.producaoValorRS, s1.producaoTAno, s1.upasAtendidas]).toEqual([2, 300, 50, ["L1", "L2"]]);
    expect([s2.nUpas, s2.producaoValorRS, s2.producaoTAno, s2.upasAtendidas]).toEqual([2, 500, 70, ["L2", "L3"]]);
    expect(r.find((s) => s.id === "S3")!.nUpas).toBe(0);
    // o segmento original não foi tocado
    expect(segsFix[0]!.nUpas).toBe(3);
    expect(r[0]).not.toBe(segsFix[0]);
  });

  it("com o limiar, UPA além dele sai da rota (a rota só conta quem ela de fato atende)", () => {
    const r = reagregarPorCadeia(fix, "leite", 1000);
    expect(r.find((s) => s.id === "S1")!.upasAtendidas).toEqual(["L1", "L2"]);
    expect(r.find((s) => s.id === "S2")!.upasAtendidas).toEqual(["L2"]);
    expect(r.find((s) => s.id === "S2")!.producaoTAno).toBe(30);
  });

  it("sem cadeia não há tonelagem: cruzar cadeias somaria t de cana com t de boi (R-VALOR)", () => {
    const r = reagregarPorCadeia(fix, null);
    expect(r.every((s) => s.producaoTAno === null)).toBe(true);
    expect(r.find((s) => s.id === "S1")!.nUpas).toBe(3);
  });

  it("a ordem do ranking por nUpas muda com a cadeia", () => {
    const ordem = (c: Cadeia | null) => [...reagregarPorCadeia(fix, c)].sort((a, b) => b.nUpas - a.nUpas || (a.id < b.id ? -1 : 1)).map((s) => s.id + ":" + s.nUpas);
    expect(ordem(null)).toEqual(["S2:4", "S1:3", "S3:0"]);
    expect(ordem("leite")).toEqual(["S1:2", "S2:2", "S3:0"]);
    expect(ordem("ovos")).toEqual(["S2:2", "S1:1", "S3:0"]);
  });
});

describe("naoAtendidas (FR-054)", () => {
  it("é estritamente maior que o limiar e devolve exatamente estas UPAs", () => {
    expect(naoAtendidas(upasFix, 1000).map((u) => u.id)).toEqual(["L3", "L4", "O2"]);
    expect(naoAtendidas(upasFix, 5000).map((u) => u.id)).toEqual(["L4"]);
    expect(naoAtendidas(upasFix, 200).map((u) => u.id)).toEqual(["L1", "L2", "L3", "L4", "O1", "O2"]);
  });
  it("filtra pela cadeia quando pedida", () => {
    expect(naoAtendidas(upasFix, 1000, "leite").map((u) => u.id)).toEqual(["L3", "L4"]);
    expect(naoAtendidas(upasFix, 1000, "ovos").map((u) => u.id)).toEqual(["O2"]);
    expect(naoAtendidas(upasFix, 1000, "cafe")).toEqual([]);
  });
});

describe("resumoPorMunicipioECadeia (FR-056)", () => {
  const cen = { upas: upasFix.map((u) => (u.id === "O2" ? { ...u, municipio: "Bálsamo" } : u)), municipios: [mun("Adolfo"), mun("Bálsamo")] };
  it("uma linha por município e por cadeia, com pct em percentual", () => {
    const r = resumoPorMunicipioECadeia(cen, 1000);
    expect(r).toHaveLength(2 * CADEIAS.length);
    const l = (m: string, c: Cadeia) => r.find((x) => x.municipio === m && x.cadeia === c)!;
    expect(l("Adolfo", "leite")).toEqual({ municipio: "Adolfo", cadeia: "leite", total: 4, naoAtendidas: 2, pct: 50 });
    expect(l("Adolfo", "ovos")).toEqual({ municipio: "Adolfo", cadeia: "ovos", total: 1, naoAtendidas: 0, pct: 0 });
    expect(l("Bálsamo", "ovos")).toEqual({ municipio: "Bálsamo", cadeia: "ovos", total: 1, naoAtendidas: 1, pct: 100 });
  });
  // Review Focus 4
  it("município sem UPA da cadeia devolve pct null, não NaN", () => {
    const semLeite = { ...cen, upas: cen.upas.filter((u) => u.cadeia !== "leite") };
    const linha = resumoPorMunicipioECadeia(semLeite, 1000).find((l) => l.municipio === "Adolfo" && l.cadeia === "leite")!;
    expect(linha.total).toBe(0);
    expect(linha.naoAtendidas).toBe(0);
    expect(linha.pct).toBeNull();
    expect(String(linha.pct)).not.toBe("NaN");
  });
});

describe("sequenciaDeColeta (FR-057)", () => {
  const cadeiaLeite = (segs: SegmentoRota[], u: Upa[] = upasFix): SegmentoPorCadeia[] => reagregarPorCadeia({ upas: u, segmentos: segs }, "leite");
  it("guloso por produtores novos por km: S2 (2 por 1 km) antes de S1 (2 por 2 km), e S1 só entra pelo que S2 não cobre", () => {
    // S2: L2, L3 -> 2/km. S1: L1, L2 -> 1/km. Escolhe S2; então S1 traz só L1 (novo) -> 0,5/km.
    expect(sequenciaDeColeta(cadeiaLeite(segsFix), "leite")).toEqual(["S2", "S1"]);
  });
  it("um trecho cujos produtores já foram cobertos não entra: a mesma propriedade não é coletada duas vezes", () => {
    const segs = [seg("A", ["L1", "L2"]), seg("B", ["L1", "L2"]), seg("C", ["L3"])];
    expect(sequenciaDeColeta(cadeiaLeite(segs), "leite")).toEqual(["A", "C"]);
  });
  it("trecho sem produtor da cadeia fica fora; empate de densidade resolve pelo id", () => {
    const segs = [seg("Z", ["L1"]), seg("Y", ["L2"]), seg("X", ["O1"])];
    expect(sequenciaDeColeta(cadeiaLeite(segs), "leite")).toEqual(["Y", "Z"]);
  });
  it("max devolve o prefixo exato da sequência completa", () => {
    const segs = [seg("A", ["L1", "L2"]), seg("B", ["L3"], { extensaoKm: 2 }), seg("C", ["L4"], { extensaoKm: 4 })];
    const todos = sequenciaDeColeta(cadeiaLeite(segs), "leite");
    expect(todos).toEqual(["A", "B", "C"]);
    expect(sequenciaDeColeta(cadeiaLeite(segs), "leite", 2)).toEqual(["A", "B"]);
    expect(sequenciaDeColeta(cadeiaLeite(segs), "leite", 0)).toEqual([]);
  });
  it("recusa segmentos agregados para outra cadeia (não mistura densidades)", () => {
    expect(() => sequenciaDeColeta(reagregarPorCadeia(fix, "ovos"), "leite")).toThrow();
  });
});

describe("cenário real (seed padrão)", () => {
  let c: ReturnType<typeof gerarCenario>;
  beforeAll(() => {
    c = gerarCenario(SEED_PADRAO);
  });

  it("a soma das UPAs das 8 cadeias por segmento bate com o total do segmento (FR-052)", () => {
    const porCadeia = CADEIAS.map((k) => reagregarPorCadeia(c, k));
    for (const [i, s] of c.segmentos.entries()) {
      const soma = porCadeia.reduce((a, r) => a + r[i]!.nUpas, 0);
      expect(soma).toBe(s.nUpas);
      const valor = porCadeia.reduce((a, r) => a + r[i]!.producaoValorRS, 0);
      expect(valor).toBeCloseTo(s.producaoValorRS, 3);
    }
  });

  it("naoAtendidas: limiar maior devolve um subconjunto próprio, e a contagem confere com um filtro independente", () => {
    const a = naoAtendidas(c.upas, 1000);
    const b = naoAtendidas(c.upas, 2000); // a maior distância do cenário é ~2,3 km: acima disso não sobra ninguém
    expect(a.every((u) => u.distRotaM > 1000)).toBe(true);
    expect(c.upas.filter((u) => u.distRotaM > 1000)).toHaveLength(a.length);
    const idsA = new Set(a.map((u) => u.id));
    expect(b.every((u) => idsA.has(u.id))).toBe(true);
    expect(b.length).toBeLessThan(a.length);
    expect(a.length).toBeGreaterThan(0);
    expect(b.length).toBeGreaterThan(0);
  });

  it("o resumo por município soma exatamente o total de UPAs e o de não atendidas de cada cadeia", () => {
    const r = resumoPorMunicipioECadeia(c, 1000);
    expect(r).toHaveLength(c.municipios.length * 8);
    for (const k of CADEIAS) {
      const linhas = r.filter((l) => l.cadeia === k);
      expect(linhas.reduce((a, l) => a + l.total, 0)).toBe(c.upas.filter((u) => u.cadeia === k).length);
      expect(linhas.reduce((a, l) => a + l.naoAtendidas, 0)).toBe(naoAtendidas(c.upas, 1000, k).length);
    }
    expect(r.every((l) => l.pct === null || Number.isFinite(l.pct))).toBe(true);
    expect(r.filter((l) => l.total === 0).every((l) => l.pct === null)).toBe(true);
  });

  it("a sequência de coleta traz produtor novo a cada passo, e a soma por rota supera a união (caminhos até a sede se sobrepõem)", () => {
    const segs = reagregarPorCadeia(c, "leite", 1000);
    const seq = sequenciaDeColeta(segs, "leite");
    expect(seq.length).toBeGreaterThan(0);
    const porId = new Map(segs.map((s) => [s.id, s]));
    const vistos = new Set<string>();
    for (const id of seq) {
      const novos = porId.get(id)!.upasAtendidas.filter((u) => !vistos.has(u));
      expect(novos.length).toBeGreaterThan(0);
      for (const u of novos) vistos.add(u);
    }
    const somaPorRota = seq.reduce((a, id) => a + porId.get(id)!.nUpas, 0);
    expect(vistos.size).toBeLessThan(somaPorRota);
  });
});
