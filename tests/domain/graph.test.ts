import { beforeAll, describe, expect, it } from "vitest";
import { SEED_PADRAO, VELOCIDADE_ACESSO_KMH } from "../../src/config/app.config";
import { criarCampoRelevo } from "../../src/data/generators/relevo";
import { atribuirAcesso } from "../../src/data/generators/rotas";
import { gerarUpas } from "../../src/data/generators/upas";
import { montarMunicipios } from "../../src/data/geo/gerarMalha";
import { montarRedeViaria } from "../../src/data/scenario";
import {
  UPA_INALCANCAVEL,
  atribuirUpasASegmentos,
  caminhoMinimo,
  construirGrafo,
  contarParalelos,
  custoMin,
  custosDesde,
  custosDesdeSem,
  type Grafo,
  type UpaParaAtribuir,
} from "../../src/domain/graph";
import { criarRng } from "../../src/domain/rng";
import type { Municipio, NoGrafo, SegmentoRotaBase } from "../../src/domain/types";

// Fixture: 1 km pavimentado plano = 1 min (60 km/h), então extensão em km == custo em min.
//
//        B ----8---- D --2-- E --1-- F
//        | \         |
//        4  1        3
//        |    \      |
//        A ----2---- C
//
// A é a sede de "M". Arestas: A-B 4, A-C 2, B-C 1, C-D 3, B-D 8, D-E 2, E-F 1.
// Ilha (componente separado): Z-Y 1. "ISOLADO" é um nó sem nenhuma via.
const seg = (id: string, noA: string, noB: string, extensaoKm: number): SegmentoRotaBase => ({
  id,
  paths: [
    [
      [0, 0],
      [0, 0],
    ],
  ],
  noA,
  noB,
  municipios: ["M"],
  extensaoKm,
  classeSuperficie: "Pavimentada",
  declividadeMediaPct: 0,
});
const no = (id: string, sedeDe?: string): NoGrafo => ({ id, coord: [0, 0], ...(sedeDe ? { sedeDe } : {}) });

const nosFixture = [no("A", "M"), no("B"), no("C"), no("D"), no("E"), no("F"), no("Z"), no("Y"), no("ISOLADO")];
const segsFixture = [
  seg("AB", "A", "B", 4),
  seg("AC", "A", "C", 2),
  seg("BC", "B", "C", 1),
  seg("CD", "C", "D", 3),
  seg("BD", "B", "D", 8),
  seg("DE", "D", "E", 2),
  seg("EF", "E", "F", 1),
  seg("ZY", "Z", "Y", 1),
];
const municipiosFixture = [{ nome: "M" } as Municipio];

function upaFixture(id: string, noAcessoId: string, distRotaM = 0): UpaParaAtribuir {
  return {
    id,
    municipio: "M",
    noAcessoId,
    distRotaM,
    producaoTAno: 999, // tonelagem de propósito diferente do valor: F2 não pode usar este campo
    valorProducaoRS: 1000,
  } as UpaParaAtribuir;
}

describe("custoMin", () => {
  it("aplica velocidade por superfície e penalidade de relevo", () => {
    // 10 km de terra (25 km/h) plano = 24 min
    expect(custoMin({ extensaoKm: 10, classeSuperficie: "Terra", declividadeMediaPct: 0 })).toBeCloseTo(24, 1);
    // mesma via a 20% de declividade → fator 1.5 → 36 min
    expect(custoMin({ extensaoKm: 10, classeSuperficie: "Terra", declividadeMediaPct: 20 })).toBeCloseTo(36, 1);
    // a penalidade satura em 20%
    expect(custoMin({ extensaoKm: 10, classeSuperficie: "Terra", declividadeMediaPct: 40 })).toBeCloseTo(36, 1);
    // e é proporcional abaixo do limite: 10% → fator 1.25
    expect(custoMin({ extensaoKm: 10, classeSuperficie: "Terra", declividadeMediaPct: 10 })).toBeCloseTo(30, 1);
  });
});

describe("caminhoMinimo (grafo conhecido)", () => {
  let g: Grafo;
  beforeAll(() => {
    g = construirGrafo(segsFixture, nosFixture);
  });

  it("encontra a rota de menor custo", () => {
    // F→A: F-E-D-C-A = 1+2+3+2 = 8 (por B seria 1+2+8+4 = 15)
    const r = caminhoMinimo(g, "F", "A");
    expect(r!.custoMin).toBeCloseTo(8, 6);
    expect(r!.segIds).toEqual(["EF", "DE", "CD", "AC"]);
  });

  it("prefere o desvio por B-C ao segmento direto A-B quando é mais barato", () => {
    const r = caminhoMinimo(g, "A", "B");
    expect(r!.custoMin).toBeCloseTo(3, 6); // A-C-B = 3 < A-B = 4
    expect(r!.segIds).toEqual(["AC", "BC"]);
  });

  it("com um segmento excluído, acha o desvio", () => {
    const r = caminhoMinimo(g, "A", "D", "CD");
    // sem CD: A-C-B-D = 2+1+8 = 11
    expect(r!.custoMin).toBeCloseTo(11, 6);
    expect(r!.segIds).toEqual(["AC", "BC", "BD"]);
  });

  it("origem igual ao destino custa zero e não usa segmento", () => {
    expect(caminhoMinimo(g, "C", "C")).toEqual({ segIds: [], custoMin: 0 });
  });

  it("devolve null quando não há caminho (componente separado ou nó sem via)", () => {
    expect(caminhoMinimo(g, "A", "Z")).toBeNull();
    expect(caminhoMinimo(g, "A", "ISOLADO")).toBeNull();
    expect(caminhoMinimo(g, "A", "NAO-EXISTE")).toBeNull();
    // excluindo a única via até F, F fica inalcançável
    expect(caminhoMinimo(g, "A", "F", "EF")).toBeNull();
  });

  it("é determinístico em empates, qualquer que seja a ordem de entrada", () => {
    // losango A-B-D e A-C-D, ambos custo 2
    const nos = [no("A"), no("B"), no("C"), no("D")];
    const segs = [seg("S2", "A", "C", 1), seg("S3", "C", "D", 1), seg("S1", "A", "B", 1), seg("S4", "B", "D", 1)];
    const r1 = caminhoMinimo(construirGrafo(segs, nos), "A", "D");
    const r2 = caminhoMinimo(construirGrafo([...segs].reverse(), [...nos].reverse()), "A", "D");
    expect(r1!.segIds).toEqual(r2!.segIds);
    expect(r1!.segIds).toEqual(["S1", "S4"]); // o caminho pelo menor id de segmento
  });
});

describe("atribuirUpasASegmentos (fixture)", () => {
  let g: Grafo;
  let upas: UpaParaAtribuir[];
  const s = (id: string) => g.segmentos.find((x) => x.id === id)!;

  beforeAll(() => {
    g = construirGrafo(segsFixture, nosFixture);
    upas = [
      upaFixture("u-F", "F"),
      upaFixture("u-E", "E"),
      upaFixture("u-D", "D"),
      upaFixture("u-B", "B", 500),
      upaFixture("u-ilha", "Z"),
      upaFixture("u-sem-no", "NAO-EXISTE"),
    ];
    atribuirUpasASegmentos(g, upas, municipiosFixture);
  });

  it("tempoSedeMin = caminho na rede + perna de acesso", () => {
    const t = (id: string) => upas.find((u) => u.id === id)!.tempoSedeMin!;
    expect(t("u-F")).toBeCloseTo(8, 6);
    expect(t("u-E")).toBeCloseTo(7, 6);
    expect(t("u-D")).toBeCloseTo(5, 6);
    // B: 3 min de rede + 500 m a 5 km/h (6 min)
    expect(t("u-B")).toBeCloseTo(3 + (0.5 / VELOCIDADE_ACESSO_KMH) * 60, 6);
  });

  it("nUpas e upasAtendidas seguem o caminho mínimo de cada UPA", () => {
    expect(s("AC").upasAtendidas).toEqual(["u-F", "u-E", "u-D", "u-B"]);
    expect(s("AC").nUpas).toBe(4);
    expect(s("CD").nUpas).toBe(3);
    expect(s("DE").nUpas).toBe(2);
    expect(s("EF").nUpas).toBe(1);
    expect(s("BC").upasAtendidas).toEqual(["u-B"]);
    expect(s("AB").nUpas).toBe(0);
    expect(s("BD").nUpas).toBe(0);
  });

  it("F2 soma valorProducaoRS (R$), não producaoTAno", () => {
    expect(s("AC").producaoValorRS).toBe(4000);
    expect(s("EF").producaoValorRS).toBe(1000);
    expect(s("AB").producaoValorRS).toBe(0);
  });

  it("fracSemAlternativa: 1 em capilar terminal, 0 quando o desvio é curto, fração no meio", () => {
    expect(s("EF").fracSemAlternativa).toBe(1); // F só chega por EF
    expect(s("DE").fracSemAlternativa).toBe(1); // E e F só chegam por DE
    expect(s("AC").fracSemAlternativa).toBe(0); // sem AC: F 11, E 10, D 8, B 4 — nenhum passa do dobro
    expect(s("BC").fracSemAlternativa).toBe(0); // B por AB: 4 contra 3
    // sem CD: D 11 (>2×5), E 13 (<2×7), F 14 (<2×8) → 1 em 3
    expect(s("CD").fracSemAlternativa).toBeCloseTo(1 / 3, 9);
    expect(s("AB").fracSemAlternativa).toBe(0); // sem UPAs: sem fração a medir
  });

  it("nUpasServico pondera cada UPA por 1 / (1 + tempoSedeMin/60)", () => {
    const tB = 3 + 6;
    expect(s("EF").nUpasServico).toBeCloseTo(1 / (1 + 8 / 60), 9);
    expect(s("BC").nUpasServico).toBeCloseTo(1 / (1 + tB / 60), 9);
  });

  // Review Focus 3
  it("UPA sem caminho até a sede recebe tempoSedeMin infinito, não NaN nem exceção", () => {
    for (const id of ["u-ilha", "u-sem-no"]) {
      const u = upas.find((x) => x.id === id)!;
      expect(u.tempoSedeMin).toBe(UPA_INALCANCAVEL);
      expect(Number.isNaN(u.tempoSedeMin)).toBe(false);
    }
    // e não contamina nenhum segmento
    expect(g.segmentos.flatMap((x) => x.upasAtendidas)).not.toContain("u-ilha");
  });

  it("não lança com uma UPA num nó sem nenhuma via", () => {
    const g2 = construirGrafo(segsFixture, nosFixture);
    const ilhada = upaFixture("x", "ISOLADO");
    expect(() => atribuirUpasASegmentos(g2, [ilhada], municipiosFixture)).not.toThrow();
    expect(ilhada.tempoSedeMin).toBe(UPA_INALCANCAVEL);
  });

  it("é idempotente: atribuir duas vezes não acumula", () => {
    const g2 = construirGrafo(segsFixture, nosFixture);
    const us = [upaFixture("u-F", "F")];
    atribuirUpasASegmentos(g2, us, municipiosFixture);
    atribuirUpasASegmentos(g2, us, municipiosFixture);
    expect(g2.segmentos.find((x) => x.id === "EF")!.nUpas).toBe(1);
  });
});

describe("arestas paralelas", () => {
  const nos = [no("A", "M"), no("B"), no("C")];

  it("contarParalelos conta os segmentos excedentes no mesmo par de nós", () => {
    const segs = [seg("P1", "A", "B", 1), seg("P2", "B", "A", 5), seg("BC", "B", "C", 1)];
    expect(contarParalelos(construirGrafo(segs, nos))).toBe(1);
    expect(contarParalelos(construirGrafo(segsFixture, nosFixture))).toBe(0);
  });

  it("um paralelo barato não deflaciona F3: é a mesma via física", () => {
    const g = construirGrafo([seg("P1", "A", "B", 1), seg("P2", "A", "B", 1.2), seg("BC", "B", "C", 1)], nos);
    atribuirUpasASegmentos(g, [upaFixture("u-C", "C")], municipiosFixture);
    // sem dedupe, remover P1 daria 2,2 contra 2 → "tem alternativa" (0); com dedupe, é 1.
    expect(g.segmentos.find((x) => x.id === "P1")!.nUpas).toBe(1);
    expect(g.segmentos.find((x) => x.id === "P1")!.fracSemAlternativa).toBe(1);
  });

  it("caminhoMinimo com excluir também remove o paralelo", () => {
    const g = construirGrafo([seg("P1", "A", "B", 1), seg("P2", "A", "B", 1.2)], nos);
    expect(caminhoMinimo(g, "A", "B", "P1")).toBeNull();
  });
});

describe("cenário completo (~10.200 UPAs)", () => {
  let g: Grafo;
  let upas: UpaParaAtribuir[];
  let municipios: Municipio[];
  let ms: number;

  function montar() {
    const rng = criarRng(SEED_PADRAO);
    const mun = montarMunicipios();
    const campo = criarCampoRelevo();
    const base = gerarUpas(mun, campo, rng);
    const rede = montarRedeViaria(mun, campo);
    const us = atribuirAcesso(base, rede.nos, rede.segmentos) as UpaParaAtribuir[];
    const grafo = construirGrafo(rede.segmentos, rede.nos);
    return { mun, us, grafo };
  }

  beforeAll(() => {
    const m = montar();
    municipios = m.mun;
    upas = m.us;
    g = m.grafo;
    const t0 = performance.now();
    atribuirUpasASegmentos(g, upas, municipios);
    ms = performance.now() - t0;
  });

  it("a atribuição cabe num orçamento de tempo sano", () => {
    expect(ms).toBeLessThan(30_000);
  });

  it("a soma de nUpas sobre o caminho de uma UPA a contabiliza exatamente uma vez (FR-022)", () => {
    const porId = new Map(g.segmentos.map((s) => [s.id, s]));
    const sedeDe = new Map(municipios.map((m) => [m.nome, g.nos.find((n) => n.sedeDe === m.nome)!.id]));
    let verificadas = 0;
    for (const upa of upas.filter((_, i) => i % 40 === 0)) {
      const caminho = caminhoMinimo(g, upa.noAcessoId, sedeDe.get(upa.municipio)!);
      if (!caminho) continue;
      for (const id of caminho.segIds) {
        const ocorrencias = porId.get(id)!.upasAtendidas.filter((x) => x === upa.id).length;
        expect(ocorrencias).toBe(1);
      }
      verificadas++;
    }
    expect(verificadas).toBeGreaterThan(200);
  });

  it("nUpas coincide com upasAtendidas", () => {
    for (const s of g.segmentos) expect(s.nUpas).toBe(s.upasAtendidas.length);
    expect(g.segmentos.reduce((a, s) => a + s.nUpas, 0)).toBeGreaterThan(upas.length);
  });

  it("fracSemAlternativa fica em [0,1] e é 1 nos capilares terminais", () => {
    for (const s of g.segmentos) {
      expect(s.fracSemAlternativa).toBeGreaterThanOrEqual(0);
      expect(s.fracSemAlternativa).toBeLessThanOrEqual(1);
    }
    const grau = new Map<string, number>();
    for (const s of g.segmentos) {
      grau.set(s.noA, (grau.get(s.noA) ?? 0) + 1);
      grau.set(s.noB, (grau.get(s.noB) ?? 0) + 1);
    }
    const terminais = g.segmentos.filter((s) => s.nUpas > 0 && (grau.get(s.noA) === 1 || grau.get(s.noB) === 1));
    expect(terminais.length).toBeGreaterThan(0);
    for (const s of terminais) expect(s.fracSemAlternativa).toBe(1);
  });

  it("nenhum campo derivado é NaN e tempoSedeMin é positivo, finito ou inalcançável", () => {
    for (const s of g.segmentos) {
      for (const v of [s.nUpas, s.producaoValorRS, s.fracSemAlternativa, s.nUpasServico])
        expect(Number.isNaN(v)).toBe(false);
    }
    for (const u of upas) {
      expect(Number.isNaN(u.tempoSedeMin)).toBe(false);
      expect(u.tempoSedeMin!).toBeGreaterThanOrEqual(0);
    }
  });

  it("é determinístico: duas atribuições dão o mesmo resultado", () => {
    const m = montar();
    atribuirUpasASegmentos(m.grafo, m.us, m.mun);
    const chave = (gr: Grafo) => gr.segmentos.map((s) => [s.nUpas, s.fracSemAlternativa, s.nUpasServico, s.producaoValorRS]);
    expect(chave(m.grafo)).toEqual(chave(g));
    expect(m.us.map((u) => u.tempoSedeMin)).toEqual(upas.map((u) => u.tempoSedeMin));
  }, 120_000);
});

// Oráculo de força bruta: uma Dijkstra por UPA por remoção (`caminhoMinimo` com `excluir`, que remove a
// via física inteira). Deve coincidir com a F3 otimizada (uma árvore por sede + recálculo na subárvore).
describe("fracSemAlternativa contra o oráculo de força bruta", () => {
  function forcaBruta(g: Grafo, upas: UpaParaAtribuir[], sedes: Map<string, string>) {
    const ruins = new Map<string, number>();
    const atendidas = new Map<string, number>();
    for (const u of upas) {
      const sede = sedes.get(u.municipio)!;
      const base = caminhoMinimo(g, u.noAcessoId, sede);
      if (!base) continue;
      for (const id of base.segIds) {
        atendidas.set(id, (atendidas.get(id) ?? 0) + 1);
        const alt = caminhoMinimo(g, u.noAcessoId, sede, id);
        if (!alt || alt.custoMin > 2 * base.custoMin) ruins.set(id, (ruins.get(id) ?? 0) + 1);
      }
    }
    return { ruins, atendidas };
  }

  function conferir(g: Grafo, upas: UpaParaAtribuir[], municipios: Pick<Municipio, "nome">[], sedes: Map<string, string>) {
    atribuirUpasASegmentos(g, upas, municipios as Municipio[]);
    const { ruins, atendidas } = forcaBruta(g, upas, sedes);
    for (const s of g.segmentos) {
      const n = atendidas.get(s.id) ?? 0;
      expect(s.nUpas).toBe(n);
      expect(s.fracSemAlternativa).toBeCloseTo(n > 0 ? (ruins.get(s.id) ?? 0) / n : 0, 12);
    }
  }

  it("coincide no fixture", () => {
    const g = construirGrafo(segsFixture, nosFixture);
    const upas = ["F", "E", "D", "B", "C", "Z", "A"].map((n, i) => upaFixture(`u${i}`, n));
    conferir(g, upas, municipiosFixture, new Map([["M", "A"]]));
  });

  it.each([11, 22, 33, 44, 55])("coincide em grafo aleatório pequeno (seed %i): várias sedes, ramos e paralelos", (seed) => {
    const rng = criarRng(seed);
    const n = 28;
    const nos = Array.from({ length: n }, (_, i) => no(`N${i}`, i < 3 ? `M${i}` : undefined));
    const classes = ["Pavimentada", "Cascalho", "Terra"] as const;
    const segs: SegmentoRotaBase[] = [];
    const nova = (a: number, b: number) => ({
      ...seg(`S${String(segs.length).padStart(3, "0")}`, `N${a}`, `N${b}`, rng.entre(0.5, 6)),
      classeSuperficie: rng.escolher(classes),
      declividadeMediaPct: rng.entre(0, 25),
    });
    // árvore aleatória sobre os nós 0..n-3 (os dois últimos ficam de fora: componente à parte), mais ciclos e paralelos
    for (let i = 1; i < n - 2; i++) segs.push(nova(rng.inteiro(0, i - 1), i));
    for (let k = 0; k < 8; k++) segs.push(nova(rng.inteiro(0, n - 3), rng.inteiro(0, n - 3)));
    for (let k = 0; k < 3; k++) {
      const base = segs[rng.inteiro(0, segs.length - 1)]!;
      segs.push({ ...nova(0, 1), noA: base.noB, noB: base.noA });
    }
    segs.push(nova(n - 2, n - 1));
    const g = construirGrafo(segs.filter((s) => s.noA !== s.noB), nos);
    expect(contarParalelos(g)).toBeGreaterThanOrEqual(3);
    const upas = Array.from({ length: 40 }, (_, i) => {
      const u = upaFixture(`u${i}`, `N${rng.inteiro(0, n - 1)}`, rng.entre(0, 800));
      u.municipio = `M${rng.inteiro(0, 2)}`;
      return u;
    });
    conferir(
      g,
      upas,
      [{ nome: "M0" }, { nome: "M1" }, { nome: "M2" }],
      new Map([["M0", "N0"], ["M1", "N1"], ["M2", "N2"]]),
    );
    // sanidade do oráculo: o caso é informativo (há segmentos com fração intermediária ou 1)
    expect(g.segmentos.some((s) => s.fracSemAlternativa > 0)).toBe(true);
  });
});

describe("interdição de várias vias", () => {
  let g: Grafo;
  beforeAll(() => {
    g = construirGrafo(segsFixture, nosFixture);
  });

  it("caminhoMinimo aceita uma lista de segmentos excluídos", () => {
    // sem CD e sem BC: A-B-D = 4+8 = 12
    const r = caminhoMinimo(g, "A", "D", ["CD", "BC"]);
    expect(r!.custoMin).toBeCloseTo(12, 6);
    expect(r!.segIds).toEqual(["AB", "BD"]);
  });

  it("a lista vazia é o mesmo que não excluir nada", () => {
    expect(caminhoMinimo(g, "A", "D", [])).toEqual(caminhoMinimo(g, "A", "D"));
  });

  it("custosDesdeSem: uma árvore sem as vias, com Infinity onde não há caminho", () => {
    const d = custosDesdeSem(g, "A", ["DE"])!;
    expect(d[g.indiceNo.get("D")!]).toBeCloseTo(5, 6);
    expect(d[g.indiceNo.get("E")!]).toBe(Number.POSITIVE_INFINITY);
    expect(d[g.indiceNo.get("F")!]).toBe(Number.POSITIVE_INFINITY);
  });

  it("custosDesdeSem não altera o grafo: a árvore completa continua a mesma depois", () => {
    const antes = custosDesde(g, "A")!;
    custosDesdeSem(g, "A", ["CD", "AC"]);
    expect(custosDesde(g, "A")).toEqual(antes);
  });

  it("custosDesdeSem devolve null para origem inexistente e ignora id de via inexistente", () => {
    expect(custosDesdeSem(g, "NAO-EXISTE", ["CD"])).toBeNull();
    expect(custosDesdeSem(g, "A", ["NAO-EXISTE"])).toEqual(custosDesde(g, "A"));
  });
});
