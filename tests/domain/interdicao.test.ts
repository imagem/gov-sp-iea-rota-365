/*
 * Simulação de interdição: "e se esta via for interditada?".
 *
 * O que estes testes protegem, em ordem de quanto custaria errar:
 *  1. A VIA FÍSICA, NÃO O ID. Dois trechos entre o mesmo par de nós são a mesma estrada (`graph.grupo`). Interditar
 *     um e deixar o paralelo aberto faria o desvio parecer curto onde a estrada está fechada — a simulação mentiria
 *     a favor da malha.
 *  2. ISOLADA NÃO É "DESVIO GRANDE". Propriedade sem caminho nenhum é outra categoria, com custo infinito, e não
 *     entra na média de acréscimo (a média de infinito é infinito e some com a leitura do resto).
 *  3. QUEM JÁ NÃO TINHA ACESSO NÃO É CULPA DA INTERDIÇÃO. Propriedade sem caminho até a sede antes da simulação
 *     fica fora de todas as contas de impacto.
 *  4. A SIMULAÇÃO NÃO DEIXA RASTRO. Simular A e depois B tem de dar o mesmo B que simular B sozinho.
 *
 * Fixture (1 km pavimentado plano = 1 min; A é a sede de "M"), a mesma de `graph.test.ts`:
 *
 *        B ----8---- D --2-- E --1-- F
 *        | \         |
 *        4  1        3
 *        |    \      |
 *        A ----2---- C          Z --1-- Y   (ilha)
 *
 * Distâncias a partir de A: C=2, B=3 (por C), D=5, E=7, F=8.
 */
import { describe, expect, it } from "vitest";
import { SEED_PADRAO, VELOCIDADE_ACESSO_KMH } from "../../src/config/app.config";
import { gerarCenario } from "../../src/data/scenario";
import { agruparEmCorredores } from "../../src/domain/corredores";
import { atribuirUpasASegmentos, caminhoMinimo, construirGrafo, type UpaParaAtribuir } from "../../src/domain/graph";
import { candidatosCriticos, compararItens, criarSimulador, rankearInterdicoes } from "../../src/domain/interdicao";
import type { Cadeia, Municipio, NoGrafo, SegmentoRotaBase } from "../../src/domain/types";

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

const nos = [no("A", "M"), no("B"), no("C"), no("D"), no("E"), no("F"), no("Z"), no("Y")];
const segs = [
  seg("AB", "A", "B", 4),
  seg("AC", "A", "C", 2),
  seg("BC", "B", "C", 1),
  seg("CD", "C", "D", 3),
  seg("BD", "B", "D", 8),
  seg("DE", "D", "E", 2),
  seg("EF", "E", "F", 1),
  seg("ZY", "Z", "Y", 1),
];

function upa(id: string, noAcessoId: string, valorProducaoRS: number, cadeia: Cadeia = "leite", distRotaM = 0): UpaParaAtribuir {
  return { id, municipio: "M", noAcessoId, distRotaM, valorProducaoRS, cadeia, producaoTAno: 1 } as unknown as UpaParaAtribuir;
}

/** Cada teste monta o seu: o simulador guarda cache, e um teste não pode herdar o do outro. */
const montar = (extraSegs: SegmentoRotaBase[] = []) => {
  const g = construirGrafo([...segs, ...extraSegs], nos);
  const upas = [
    upa("uB", "B", 500, "cafe"),
    upa("uC", "C", 500, "cafe"),
    upa("uD", "D", 1000, "leite"),
    upa("uE", "E", 1000, "leite"),
    upa("uF", "F", 2000, "hortalicas"),
    upa("uZ", "Z", 700, "cana"), // ilha: sem caminho até a sede ANTES de qualquer interdição
  ];
  atribuirUpasASegmentos(g, upas, [{ nome: "M" } as Municipio]);
  return { g, upas, sim: criarSimulador(g, upas, g.segmentos) };
};

describe("simular: desvio", () => {
  it("sem CD, quem vai a D, E e F passa por B: o acréscimo é de 6 min para os três", () => {
    const r = montar().sim.simular(["CD"]);
    const por = new Map(r.afetadas.map((a) => [a.upaId, a]));
    expect(por.get("uD")).toMatchObject({ antesMin: 5, depoisMin: 11, acrescimoMin: 6 });
    expect(por.get("uE")).toMatchObject({ antesMin: 7, depoisMin: 13 });
    expect(por.get("uF")).toMatchObject({ antesMin: 8, depoisMin: 14 });
    expect(por.has("uB")).toBe(false);
    expect(por.has("uC")).toBe(false);
    expect(r.nIsoladas).toBe(0);
    expect(r.acrescimoMedioMin).toBeCloseTo(6, 9);
    expect(r.acrescimoMaxMin).toBeCloseTo(6, 9);
  });

  it("separa desvio LONGO (o tempo mais que dobra, o critério de F3) de desvio curto", () => {
    const r = montar().sim.simular(["CD"]);
    const efeito = (id: string) => r.afetadas.find((a) => a.upaId === id)!.efeito;
    expect(efeito("uD")).toBe("desvio-longo"); // 5 → 11 = 2,2×
    expect(efeito("uE")).toBe("desvio-curto"); // 7 → 13 = 1,86×
    expect(efeito("uF")).toBe("desvio-curto");
    expect(r.nDesvioLongo).toBe(1);
    expect(r.nDesvioCurto).toBe(2);
    expect(r.afetadas.find((a) => a.upaId === "uD")!.acrescimoPct).toBeCloseTo(120, 9);
  });

  it("a perna de acesso a pé entra nos dois tempos e não muda o acréscimo", () => {
    const g2 = construirGrafo(segs, nos);
    const u = [upa("uF", "F", 100, "leite", 500)];
    atribuirUpasASegmentos(g2, u, [{ nome: "M" } as Municipio]);
    const acesso = (500 / 1000 / VELOCIDADE_ACESSO_KMH) * 60;
    const a = criarSimulador(g2, u, g2.segmentos).simular(["CD"]).afetadas[0]!;
    expect(a.antesMin).toBeCloseTo(8 + acesso, 9);
    expect(a.depoisMin).toBeCloseTo(14 + acesso, 9);
    expect(a.acrescimoMin).toBeCloseTo(6, 9);
  });

  it("agrega valor por efeito: o valor isolado e o valor em desvio são somas separadas", () => {
    const r = montar().sim.simular(["CD"]);
    expect(r.valorIsoladoRS).toBe(0);
    expect(r.valorEmDesvioRS).toBe(1000 + 1000 + 2000);
  });
});

describe("simular: isolamento", () => {
  it("sem DE, E e F ficam sem caminho: isoladas, com custo infinito", () => {
    const r = montar().sim.simular(["DE"]);
    expect(r.nIsoladas).toBe(2);
    expect(r.valorIsoladoRS).toBe(3000);
    for (const a of r.afetadas.filter((x) => x.efeito === "isolada")) {
      expect(a.depoisMin).toBe(Number.POSITIVE_INFINITY);
      expect(a.acrescimoMin).toBe(Number.POSITIVE_INFINITY);
    }
  });

  it("a média de acréscimo ignora as isoladas, senão seria infinita e sumiria com a leitura do resto", () => {
    const r = montar().sim.simular(["CD", "EF"]); // F isolada; D e E desviam +6
    expect(r.nIsoladas).toBe(1);
    expect(Number.isFinite(r.acrescimoMedioMin)).toBe(true);
    expect(r.acrescimoMedioMin).toBeCloseTo(6, 9);
  });

  it("interditar duas vias de uma vez: sem CD e sem BD, D, E e F ficam isoladas", () => {
    const r = montar().sim.simular(["CD", "BD"]);
    expect(r.nIsoladas).toBe(3);
    expect(r.valorIsoladoRS).toBe(1000 + 1000 + 2000);
    expect(r.nDesvioLongo + r.nDesvioCurto).toBe(0);
  });
});

describe("simular: o que NÃO conta", () => {
  it("propriedade que já não tinha acesso à sede fica fora de todas as contas", () => {
    const r = montar().sim.simular(["ZY"]);
    expect(r.afetadas).toEqual([]);
    expect(r.nIsoladas).toBe(0);
    expect(r.semAcessoAntes).toBe(1); // uZ: é dito, mas não é culpa da interdição
  });

  it("via que ninguém usa: nenhum efeito", () => {
    const r = montar().sim.simular(["AB"]); // todos chegam a B por C; AB nunca está no caminho mínimo
    expect(r.afetadas).toEqual([]);
    expect(r.nAtingidas).toBe(0);
  });

  it("id desconhecido é ignorado: nada interditado, nada afetado, sem exceção", () => {
    const r = montar().sim.simular(["NAO-EXISTE"]);
    expect(r.trechosFisicos).toBe(0);
    expect(r.afetadas).toEqual([]);
  });

  it("interdição vazia não afeta ninguém", () => {
    expect(montar().sim.simular([]).nAtingidas).toBe(0);
  });
});

describe("simular: a via física", () => {
  it("um trecho paralelo é a mesma estrada: interditar CD fecha também CD2", () => {
    // Sem a expansão, CD2 (3,5) deixaria D a 5,5 min e o desvio pareceria quase nulo.
    const r = montar([seg("CD2", "C", "D", 3.5)]).sim.simular(["CD"]);
    expect(r.trechosFisicos).toBe(2);
    expect(r.afetadas.find((a) => a.upaId === "uD")!.depoisMin).toBeCloseTo(11, 9);
  });
});

describe("simular: sem rastro", () => {
  it("simular outra coisa antes não muda o resultado (a malha não é alterada)", () => {
    const { sim } = montar();
    const sozinha = sim.simular(["CD"]);
    sim.simular(["DE", "BD"]);
    sim.simular(["EF"]);
    expect(sim.simular(["CD"])).toEqual(sozinha);
  });

  it("é determinístico: a mesma interdição dá a mesma lista, na mesma ordem", () => {
    const a = montar().sim.simular(["CD", "EF"]);
    const b = montar().sim.simular(["EF", "CD"]);
    expect(b.afetadas.map((x) => x.upaId)).toEqual(a.afetadas.map((x) => x.upaId));
  });
});

describe("simular: leitura do resultado", () => {
  it("lista as isoladas primeiro (maior valor antes), depois os desvios do maior acréscimo para o menor", () => {
    const { sim } = montar();
    const r = sim.simular(["DE", "BD"]); // D segue por CD; E e F isoladas (F vale mais)
    expect(r.afetadas.map((a) => a.upaId)).toEqual(["uF", "uE"]);
    const r2 = sim.simular(["CD", "EF"]); // F isolada; D e E desviam +6 (empate de acréscimo: id)
    expect(r2.afetadas.map((a) => a.upaId)).toEqual(["uF", "uD", "uE"]);
  });

  it("totaliza por cadeia, de modo que o leite (perecível) apareça sem ser procurado", () => {
    const r = montar().sim.simular(["CD"]);
    expect(r.porCadeia.find((c) => c.cadeia === "leite")).toMatchObject({ nAtingidas: 2, nIsoladas: 0, valorRS: 2000 });
    expect(r.porCadeia.find((c) => c.cadeia === "hortalicas")).toMatchObject({ nAtingidas: 1, valorRS: 2000 });
    expect(r.porCadeia.some((c) => c.cadeia === "cafe")).toBe(false); // ninguém de café foi afetado
  });

  it("totaliza por município", () => {
    const r = montar().sim.simular(["DE"]);
    expect(r.porMunicipio).toEqual([{ municipio: "M", nAtingidas: 2, nIsoladas: 2, valorRS: 3000 }]);
  });

  it("a extensão interditada é a dos trechos pedidos", () => {
    expect(montar().sim.simular(["CD", "DE"]).extensaoKm).toBeCloseTo(5, 9);
  });
});

describe("caminhosDe: o desvio de uma propriedade, para o mapa", () => {
  it("devolve o caminho de antes e o de depois, da sede até a propriedade", () => {
    expect(montar().sim.caminhosDe("uD", ["CD"])).toEqual({ antes: ["AC", "CD"], depois: ["AC", "BC", "BD"] });
  });

  it("isolada: o caminho de depois é null", () => {
    expect(montar().sim.caminhosDe("uF", ["EF"])).toEqual({ antes: ["AC", "CD", "DE", "EF"], depois: null });
  });

  it("propriedade desconhecida: null", () => {
    expect(montar().sim.caminhosDe("uX", ["CD"])).toBeNull();
  });
});

describe("pontos críticos", () => {
  it("candidatosCriticos escolhe os corredores que mais propriedades servem, empate pelo id", () => {
    const { g } = montar();
    const corredores = [
      { id: "COR-1", segIds: ["AB"] }, // ninguém
      { id: "COR-2", segIds: ["EF"] }, // uF
      { id: "COR-3", segIds: ["DE", "EF"] }, // uE, uF
      { id: "COR-4", segIds: ["AC"] }, // quase todos
    ];
    expect(candidatosCriticos(corredores, g.segmentos, 2).map((x) => x.id)).toEqual(["COR-4", "COR-3"]);
  });

  it("rankearInterdicoes ordena por propriedades ISOLADAS, depois por valor afetado, e descarta o que não afeta ninguém", () => {
    const { sim } = montar();
    const ranking = rankearInterdicoes(sim, [
      { id: "COR-AB", segIds: ["AB"] }, // sem efeito
      { id: "COR-CD", segIds: ["CD"] }, // só desvio
      { id: "COR-EF", segIds: ["EF"] }, // 1 isolada
      { id: "COR-DE", segIds: ["DE"] }, // 2 isoladas
    ]);
    expect(ranking.map((r) => r.id)).toEqual(["COR-DE", "COR-EF", "COR-CD"]);
    expect(ranking[0]!.resultado.nIsoladas).toBe(2);
  });
});

describe("cenário real (~10.200 propriedades)", () => {
  const cenario = gerarCenario(SEED_PADRAO);
  const g = construirGrafo(cenario.segmentos, cenario.nos);
  const sim = criarSimulador(g, cenario.upas, cenario.segmentos);
  const corredores = agruparEmCorredores(cenario.segmentos, g);

  it("a classificação de cada propriedade coincide com o oráculo de força bruta (caminho mínimo sem a via)", () => {
    const sede = new Map<string, string>();
    for (const n of cenario.nos) if (n.sedeDe !== undefined && !sede.has(n.sedeDe)) sede.set(n.sedeDe, n.id);
    const upaPorId = new Map(cenario.upas.map((u) => [u.id, u]));
    const topo = candidatosCriticos(corredores, cenario.segmentos, 3);
    expect(topo.length).toBe(3);
    for (const c of topo) {
      const r = sim.simular(c.segIds);
      const noResultado = new Map(r.afetadas.map((a) => [a.upaId, a]));
      // Toda propriedade que usa a via: ou aparece no resultado, ou o desvio é de custo idêntico (empate exato).
      const usam = new Set(c.segIds.flatMap((s) => cenario.segmentos.find((x) => x.id === s)!.upasAtendidas));
      for (const uid of [...usam].slice(0, 25)) {
        const u = upaPorId.get(uid)!;
        const depois = caminhoMinimo(g, sede.get(u.municipio)!, u.noAcessoId, c.segIds);
        const a = noResultado.get(uid);
        if (depois === null) expect(a?.efeito).toBe("isolada");
        else if (a !== undefined) expect(a.efeito).not.toBe("isolada");
      }
      expect(r.nIsoladas + r.nDesvioLongo + r.nDesvioCurto).toBe(r.nAtingidas);
      expect(r.afetadas.length).toBe(r.nAtingidas);
    }
  });

  it("o ranking dos 100 candidatos mais usados cabe num tempo de tela e vem ordenado", () => {
    const t0 = performance.now();
    const ranking = rankearInterdicoes(sim, candidatosCriticos(corredores, cenario.segmentos, 100));
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(20_000);
    expect(ranking.length).toBeGreaterThan(0);
    for (let i = 1; i < ranking.length; i++) expect(compararItens(ranking[i - 1]!, ranking[i]!)).toBeLessThanOrEqual(0);
  });

  it("nenhum número do resultado é NaN, e o que é finito é positivo", () => {
    const r = sim.simular(candidatosCriticos(corredores, cenario.segmentos, 1)[0]!.segIds);
    for (const v of [r.extensaoKm, r.valorIsoladoRS, r.valorEmDesvioRS, r.acrescimoMedioMin, r.acrescimoMaxMin]) {
      expect(Number.isNaN(v)).toBe(false);
      expect(v).toBeGreaterThanOrEqual(0);
    }
    expect(r.semAcessoAntes).toBe(cenario.upas.filter((u) => !Number.isFinite(u.tempoSedeMin)).length);
  });
});
