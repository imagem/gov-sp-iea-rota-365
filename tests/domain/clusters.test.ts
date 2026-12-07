import { describe, expect, it } from "vitest";
import { SEED_PADRAO } from "../../src/config/app.config";
import { gerarCenario } from "../../src/data/scenario";
import { distanciaM } from "../../src/domain/geometry";
import type { Cadeia, Cluster, Ponto, Upa } from "../../src/domain/types";
import {
  EPS_PADRAO_M,
  MIN_PTS_PADRAO,
  agrupar,
  classePorte,
  contextoPorte,
  indicePorte,
  type ContextoPorte,
} from "../../src/domain/clusters";

// Upa completa com defaults; os testes só mexem no que importa (centroide, área, equipamentos, cadeia).
let n = 0;
function fazerUpa(over: Partial<Upa> & { centroide: Ponto }): Upa {
  const base: Upa = {
    id: `UPA-${String(++n).padStart(5, "0")}`,
    codCar: "SP-0000000-TESTE",
    moduloFiscal: 2,
    classeFundiaria: "Pequena propriedade",
    situacaoCar: "Analisado, em conformidade com a Lei n 12.651/2012",
    sobreposicaoPct: 0,
    centroide: over.centroide,
    municipio: "Tanabi",
    areaTotalHa: 50,
    areaProducaoHa: 30,
    cadeia: "cana",
    producaoTAno: 100,
    valorProducaoRS: 100_000,
    nEquipamentos: 2,
    altitudeMediaM: 500,
    altitudeMinM: 480,
    altitudeMaxM: 520,
    declividadeMediaPct: 3,
    distCursoDaguaM: 500,
    vintageProducao: "LUPA 2016/17",
    distRotaM: 100,
    noAcessoId: "NO-1",
    tempoSedeMin: 20,
  };
  return { ...base, ...over };
}

// Grade compacta de `k` pontos em torno de `centro`, passo 0,001° (~100 m): todos a < 1 km uns dos outros.
function aglomerado(centro: Ponto, k: number, prefixo: string): Upa[] {
  const upas: Upa[] = [];
  for (let i = 0; i < k; i++) {
    const lon = centro[0] + (i % 5) * 0.001;
    const lat = centro[1] + Math.floor(i / 5) * 0.001;
    upas.push(fazerUpa({ id: `${prefixo}-${String(i).padStart(2, "0")}`, centroide: [lon, lat] }));
  }
  return upas;
}

const idsNormalizados = (clusters: Cluster[]): string[][] =>
  clusters.map((c) => [...c.upaIds].sort()).sort((a, b) => (a[0]! < b[0]! ? -1 : 1));

/** DBSCAN O(n²) ingênuo, só com `distanciaM`: o oráculo independente do índice em grade da implementação. */
function dbscanIngenuo(upas: readonly Upa[], epsM: number, minPts: number): string[][] {
  const ordenadas = [...upas].sort((a, b) => (a.id < b.id ? -1 : 1));
  const vizinhos = (i: number): number[] => {
    const r: number[] = [];
    for (let j = 0; j < ordenadas.length; j++) if (distanciaM(ordenadas[i]!.centroide, ordenadas[j]!.centroide) <= epsM) r.push(j);
    return r;
  };
  const rotulo = new Array<number>(ordenadas.length).fill(-2); // -2 não visto, -1 ruído, >=0 cluster
  let c = -1;
  for (let i = 0; i < ordenadas.length; i++) {
    if (rotulo[i] !== -2) continue;
    const viz = vizinhos(i);
    if (viz.length < minPts) {
      rotulo[i] = -1;
      continue;
    }
    c++;
    rotulo[i] = c;
    const fila = viz.filter((j) => j !== i);
    for (let q = 0; q < fila.length; q++) {
      const j = fila[q]!;
      if (rotulo[j] === -1) rotulo[j] = c;
      if (rotulo[j] !== -2) continue;
      rotulo[j] = c;
      const vj = vizinhos(j);
      if (vj.length >= minPts) for (const k of vj) if (!fila.includes(k)) fila.push(k);
    }
  }
  const grupos = new Map<number, string[]>();
  rotulo.forEach((r, i) => {
    if (r < 0) return;
    (grupos.get(r) ?? grupos.set(r, []).get(r)!).push(ordenadas[i]!.id);
  });
  return [...grupos.values()].map((g) => g.sort()).sort((a, b) => (a[0]! < b[0]! ? -1 : 1));
}

describe("porte (§3.8)", () => {
  const ctx: ContextoPorte = { p95Equip: 10, p95AreaProd: 100, p95AreaTotal: 200 };

  it("indicePorte fica em [0,1]; no p95 das três variáveis dá 1, no zero dá 0", () => {
    expect(indicePorte({ nEquipamentos: 10, areaProducaoHa: 100, areaTotalHa: 200 }, ctx)).toBeCloseTo(1, 9);
    expect(indicePorte({ nEquipamentos: 0, areaProducaoHa: 0, areaTotalHa: 0 }, ctx)).toBe(0);
  });

  it("os pesos são 0,4 equipamentos · 0,35 área de produção · 0,25 área total", () => {
    expect(indicePorte({ nEquipamentos: 10, areaProducaoHa: 0, areaTotalHa: 0 }, ctx)).toBeCloseTo(0.4, 9);
    expect(indicePorte({ nEquipamentos: 0, areaProducaoHa: 100, areaTotalHa: 0 }, ctx)).toBeCloseTo(0.35, 9);
    expect(indicePorte({ nEquipamentos: 0, areaProducaoHa: 0, areaTotalHa: 200 }, ctx)).toBeCloseTo(0.25, 9);
  });

  it("cada termo satura no p95: valor acima dele não passa de 1 (não vira 0,8 com o dobro)", () => {
    expect(indicePorte({ nEquipamentos: 20, areaProducaoHa: 0, areaTotalHa: 0 }, ctx)).toBeCloseTo(0.4, 9);
    expect(indicePorte({ nEquipamentos: 1000, areaProducaoHa: 1000, areaTotalHa: 1000 }, ctx)).toBeCloseTo(1, 9);
  });

  it("cresce com equipamentos e com área", () => {
    const pequeno = indicePorte({ nEquipamentos: 1, areaProducaoHa: 10, areaTotalHa: 20 }, ctx);
    const grande = indicePorte({ nEquipamentos: 5, areaProducaoHa: 60, areaTotalHa: 120 }, ctx);
    expect(grande).toBeGreaterThan(pequeno);
  });

  it("p95 não positivo (cenário degenerado) normaliza o termo para 0, não lança", () => {
    const z: ContextoPorte = { p95Equip: 0, p95AreaProd: 0, p95AreaTotal: 0 };
    expect(indicePorte({ nEquipamentos: 5, areaProducaoHa: 5, areaTotalHa: 5 }, z)).toBe(0);
  });

  it("classePorte respeita os cortes", () => {
    expect(classePorte(0.7)).toBe("Grande");
    expect(classePorte(0.69)).toBe("Média");
    expect(classePorte(0.35)).toBe("Média");
    expect(classePorte(0.34)).toBe("Pequena");
    expect(classePorte(1)).toBe("Grande");
    expect(classePorte(0)).toBe("Pequena");
  });

  it("contextoPorte devolve o p95 de cada variável sobre o conjunto", () => {
    const upas = Array.from({ length: 100 }, (_, i) => fazerUpa({ centroide: [-49.5, -20.8], nEquipamentos: i, areaProducaoHa: i, areaTotalHa: i }));
    const c = contextoPorte(upas);
    // p95 de 0..99 por interpolação linear: (100-1)*0,95 = 94,05 -> 94 + 0,05 = 94,05
    expect(c.p95Equip).toBeCloseTo(94.05, 9);
    expect(c.p95AreaProd).toBeCloseTo(94.05, 9);
    expect(c.p95AreaTotal).toBeCloseTo(94.05, 9);
  });
});

describe("DBSCAN", () => {
  const dois = [...aglomerado([-49.5, -20.8], 20, "A"), ...aglomerado([-49.0, -20.8], 20, "B")];
  const ruido = [fazerUpa({ id: "R-0", centroide: [-50.5, -21.5] }), fazerUpa({ id: "R-1", centroide: [-48.0, -20.0] }), fazerUpa({ id: "R-2", centroide: [-49.5, -22.0] })];

  it("os parâmetros padrão são eps = 5 km e minPts = 8 (§3.8)", () => {
    expect(EPS_PADRAO_M).toBe(5000);
    expect(MIN_PTS_PADRAO).toBe(8);
  });

  it("agrupa dois aglomerados separados e descarta o ruído", () => {
    const c = agrupar([...dois, ...ruido], 5000, 8, "grande");
    expect(c).toHaveLength(2);
    expect(c.flatMap((x) => x.upaIds).sort()).toEqual([...dois].map((u) => u.id).sort());
    expect(c.flatMap((x) => x.upaIds)).toHaveLength(40);
  });

  it("é determinístico, independente da ordem de entrada", () => {
    const direto = agrupar([...dois, ...ruido], 5000, 8, "grande");
    const embaralhado = agrupar([...ruido, ...[...dois].reverse()], 5000, 8, "grande");
    expect(idsNormalizados(embaralhado)).toEqual(idsNormalizados(direto));
    expect(embaralhado.map((c) => c.id)).toEqual(direto.map((c) => c.id)); // ids estáveis, não só os conjuntos
  });

  it("minPts maior que o conjunto devolve lista vazia, não lança", () => {
    expect(agrupar(dois.slice(0, 3), 5000, 8, "grande")).toEqual([]);
  });

  it("um ponto de borda (perto de um núcleo, mas com poucos vizinhos próprios) entra no cluster", () => {
    const nucleo = aglomerado([-49.5, -20.8], 10, "N"); // 10 pontos densos, todos núcleo
    const borda = fazerUpa({ id: "Z-borda", centroide: [-49.5 + 0.004, -20.8] }); // ~400 m: dentro de eps de vários, mas sozinho tem poucos vizinhos
    const c = agrupar([...nucleo, borda], 5000, 8, "grande");
    expect(c).toHaveLength(1);
    expect(c[0]!.upaIds).toContain("Z-borda");
  });

  it("marca o tipo pedido e agrega soma de área/equipamentos, centroide médio e cadeias predominantes", () => {
    const upas = [
      fazerUpa({ id: "G-0", centroide: [-49.5, -20.8], areaTotalHa: 100, areaProducaoHa: 60, nEquipamentos: 5, cadeia: "cana" }),
      fazerUpa({ id: "G-1", centroide: [-49.5, -20.8], areaTotalHa: 100, areaProducaoHa: 60, nEquipamentos: 5, cadeia: "cana" }),
      fazerUpa({ id: "G-2", centroide: [-49.502, -20.8], areaTotalHa: 100, areaProducaoHa: 60, nEquipamentos: 5, cadeia: "cana" }),
      fazerUpa({ id: "G-3", centroide: [-49.5, -20.802], areaTotalHa: 100, areaProducaoHa: 60, nEquipamentos: 5, cadeia: "corte" }),
      fazerUpa({ id: "G-4", centroide: [-49.502, -20.802], areaTotalHa: 100, areaProducaoHa: 60, nEquipamentos: 5, cadeia: "corte" }),
      fazerUpa({ id: "G-5", centroide: [-49.5, -20.8], areaTotalHa: 100, areaProducaoHa: 60, nEquipamentos: 5, cadeia: "corte" }),
      fazerUpa({ id: "G-6", centroide: [-49.5, -20.8], areaTotalHa: 100, areaProducaoHa: 60, nEquipamentos: 5, cadeia: "leite" }),
      fazerUpa({ id: "G-7", centroide: [-49.5, -20.8], areaTotalHa: 100, areaProducaoHa: 60, nEquipamentos: 5, cadeia: "ovos" }),
    ];
    const [c] = agrupar(upas, 5000, 8, "pequena");
    expect(c!.tipo).toBe("pequena");
    expect(c!.nUpas).toBe(8);
    expect(c!.upaIds).toHaveLength(8);
    expect(c!.areaTotalHa).toBeCloseTo(800, 6);
    expect(c!.areaProducaoHa).toBeCloseTo(480, 6);
    expect(c!.nEquipamentos).toBe(40);
    expect(c!.centroide[0]).toBeCloseTo((-49.5 * 6 - 49.502 * 2) / 8, 9);
    // predominantes: cana 3, corte 3 (empate; desempate alfabético), leite 1, ovos 1 -> prefixo até somar >=50% de 8
    expect(c!.cadeiasPredominantes).toEqual<Cadeia[]>(["cana", "corte"]);
    expect(c!.id).toMatch(/pequena/);
  });
});

describe("DBSCAN no cenário real bate com o oráculo ingênuo", () => {
  it("as UPAs de grande porte agrupam igual ao DBSCAN O(n²), provando que a grade não muda o resultado", () => {
    const cenario = gerarCenario(SEED_PADRAO);
    const ctx = contextoPorte(cenario.upas);
    const grandes = cenario.upas.filter((u) => classePorte(indicePorte(u, ctx)) === "Grande");
    expect(grandes.length).toBeGreaterThan(8); // o cenário tem grandes players; sem isso o teste não prova nada
    const viaGrade = idsNormalizados(agrupar(grandes, EPS_PADRAO_M, MIN_PTS_PADRAO, "grande"));
    const viaIngenuo = dbscanIngenuo(grandes, EPS_PADRAO_M, MIN_PTS_PADRAO);
    expect(viaGrade).toEqual(viaIngenuo);
  }, 120_000);
});
