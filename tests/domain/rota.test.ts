import { beforeAll, describe, expect, it } from "vitest";
import { SEED_PADRAO } from "../../src/config/app.config";
import { gerarCenario } from "../../src/data/scenario";
import { noDaSede } from "../../src/domain/acessibilidade";
import { construirGrafo, type Grafo } from "../../src/domain/graph";
import { contextoDe } from "../../src/domain/scoring";
import { PERFIL_PADRAO, PERFIS } from "../../src/domain/weights";
import {
  CANDIDATOS_A_GARGALO,
  MAX_ROTAS,
  acrescimoMin,
  acrescimoPct,
  compararRotas,
  gargaloDe,
  medirPercurso,
  type IndiceDeSegmentos,
} from "../../src/domain/rota";
import { pontuar } from "../../src/state/selectors";
import type { Cenario, SegmentoComScore } from "../../src/domain/types";

/*
 * ROTA A→B (Bloco W, D-039/D-040).
 *
 * O QUE É FÁCIL TESTAR ERRADO AQUI. "Devolve quatro rotas" passa com quatro cópias da mesma estrada,
 * com alternativas mais baratas que o principal (impossível, e sinal de que a exclusão não funcionou)
 * e com uma "sugerida" que atravessa justamente o trecho que ela deveria evitar. Nenhuma dessas três
 * coisas aparece numa contagem. Então o que está travado aqui são as INVARIANTES do percurso, e a
 * regra da sugestão lida contra o gargalo de verdade.
 */

let cenario: Cenario;
let g: Grafo;
let porId: IndiceDeSegmentos;
beforeAll(() => {
  cenario = gerarCenario(SEED_PADRAO);
  g = construirGrafo(cenario.segmentos, cenario.nos);
  const ctx = contextoDe(cenario.segmentos);
  const pontuados = pontuar(cenario.segmentos, PERFIS[PERFIL_PADRAO], ctx);
  porId = new Map(pontuados.map((s) => [s.id, s]));
});

const extremos = (): [string, string] => {
  const a = noDaSede(g, "Mirassol");
  const b = noDaSede(g, "São José do Rio Preto");
  expect(a, "sede de Mirassol não está no grafo").not.toBeNull();
  expect(b, "sede de SJRP não está no grafo").not.toBeNull();
  return [a!, b!];
};

describe("o percurso principal e suas alternativas", () => {
  it("devolve o principal primeiro e no máximo quatro rotas no total", () => {
    const [a, b] = extremos();
    const c = compararRotas(g, a, b, porId);
    expect(c.percursos.length).toBeGreaterThan(0);
    expect(c.percursos.length).toBeLessThanOrEqual(MAX_ROTAS);
    expect(c.percursos[0]!.id).toBe("principal");
    expect(c.percursos[0]!.evita).toBeNull();
    expect(c.candidatosTestados).toBeLessThanOrEqual(CANDIDATOS_A_GARGALO);
  });

  it("NENHUMA alternativa é mais barata que o principal — se for, a exclusão não excluiu nada", () => {
    // Invariante de Dijkstra: tirar uma aresta nunca melhora o ótimo. Uma alternativa mais rápida
    // significaria que `excluir` não derrubou o trecho, ou que o custo veio de outra régua.
    const [a, b] = extremos();
    const c = compararRotas(g, a, b, porId);
    const principal = c.percursos[0]!;
    for (const p of c.percursos.slice(1)) {
      expect(p.tempoMin, `${p.id} custa menos que o principal`).toBeGreaterThanOrEqual(principal.tempoMin);
      expect(acrescimoMin(p, principal)).toBeGreaterThanOrEqual(0);
    }
  });

  it("nenhuma alternativa repete o caminho de outra, nem o do principal (W-005)", () => {
    const [a, b] = extremos();
    const c = compararRotas(g, a, b, porId);
    const chaves = c.percursos.map((p) => p.segIds.join("|"));
    expect(new Set(chaves).size, "há duas rotas com exatamente os mesmos trechos").toBe(chaves.length);
  });

  it("cada alternativa de fato NÃO contém o trecho que ela foi obrigada a evitar", () => {
    const [a, b] = extremos();
    const c = compararRotas(g, a, b, porId);
    for (const p of c.percursos.slice(1)) {
      expect(p.evita).not.toBeNull();
      expect(p.segIds, `${p.id} ainda passa por ${p.evita}`).not.toContain(p.evita!);
    }
  });

  it("as alternativas saem em ordem de tempo, e o desempate é estável", () => {
    const [a, b] = extremos();
    const alts = compararRotas(g, a, b, porId).percursos.slice(1);
    const tempos = alts.map((p) => p.tempoMin);
    expect(tempos).toEqual([...tempos].sort((x, y) => x - y));
  });

  it("é DETERMINÍSTICO: a mesma pergunta devolve a mesma resposta (C-5)", () => {
    const [a, b] = extremos();
    const um = compararRotas(g, a, b, porId);
    const dois = compararRotas(g, a, b, porId);
    expect(JSON.stringify(dois.percursos)).toBe(JSON.stringify(um.percursos));
    expect(dois.sugerido).toBe(um.sugerido);
    expect(dois.gargalo?.id).toBe(um.gargalo?.id);
  });

  it("extremos iguais ou sem caminho devolvem vazio, nunca um percurso de zero trecho", () => {
    const [a] = extremos();
    const mesmo = compararRotas(g, a, a, porId);
    expect(mesmo.percursos).toEqual([]);
    expect(mesmo.gargalo).toBeNull();
    expect(mesmo.sugerido).toBeNull();
    const inexistente = compararRotas(g, a, "NO-QUE-NAO-EXISTE", porId);
    expect(inexistente.percursos).toEqual([]);
  });
});

describe("o gargalo e a sugestão (W-006, D-040)", () => {
  it("o gargalo é o trecho de MAIOR score do principal, com empate pelo id", () => {
    const [a, b] = extremos();
    const c = compararRotas(g, a, b, porId);
    const principal = c.percursos[0]!;
    const scores = principal.segIds.map((s) => porId.get(s)?.score ?? -1);
    expect(c.gargalo).not.toBeNull();
    expect(c.gargalo!.score).toBe(Math.max(...scores));
    expect(principal.segIds).toContain(c.gargalo!.id);
  });

  it("A SUGERIDA NUNCA PASSA PELO GARGALO — é o único critério, e é o que a tela promete", () => {
    const [a, b] = extremos();
    const c = compararRotas(g, a, b, porId);
    if (c.sugerido === null) return; // legítimo: nenhuma alternativa o evita, e a frase diz isso
    const sug = c.percursos.find((p) => p.id === c.sugerido)!;
    expect(sug.segIds, "a sugerida atravessa justamente o trecho que deveria evitar").not.toContain(c.gargalo!.id);
  });

  it("entre as que evitam o gargalo, a sugerida é a MAIS RÁPIDA", () => {
    const [a, b] = extremos();
    const c = compararRotas(g, a, b, porId);
    if (c.sugerido === null) return;
    const evitam = c.percursos.slice(1).filter((p) => !p.segIds.includes(c.gargalo!.id));
    const maisRapida = Math.min(...evitam.map((p) => p.tempoMin));
    expect(c.percursos.find((p) => p.id === c.sugerido)!.tempoMin).toBe(maisRapida);
  });

  it("a sugestão é sempre uma ALTERNATIVA, nunca o próprio principal", () => {
    // Sugerir o principal seria dizer "fique onde está" com cara de recomendação; o painel já mostra
    // o principal como ponto de partida da comparação.
    const [a, b] = extremos();
    const c = compararRotas(g, a, b, porId);
    expect(c.sugerido).not.toBe("principal");
  });
});

describe("medirPercurso: ausência de dado não vira zero", () => {
  const seg = (id: string, score: number, classe: SegmentoComScore["classe"], km: number, sup: SegmentoComScore["classeSuperficie"]) =>
    ({ id, score, classe, extensaoKm: km, classeSuperficie: sup }) as unknown as SegmentoComScore;

  it("agrega extensão, pior classe, críticos e quilometragem sem pavimento", () => {
    const idx: IndiceDeSegmentos = new Map([
      ["A", seg("A", 90, "Crítica", 2, "Terra")],
      ["B", seg("B", 50, "Média", 3, "Pavimentada")],
      ["C", seg("C", 70, "Alta", 1, "Cascalho")],
    ]);
    const p = medirPercurso("x", "X", ["A", "B", "C"], 12, idx, null);
    expect(p.extensaoKm).toBe(6);
    expect(p.kmNaoPavimentada).toBe(3);
    expect(p.scoreMax).toBe(90);
    expect(p.scoreMedio).toBe(70);
    expect(p.piorClasse).toBe("Crítica");
    expect(p.nCriticos).toBe(2);
  });

  it("trecho fora do índice é IGNORADO, não contado como score zero", () => {
    // Contá-lo como zero afirmaria "este trecho é irrelevante", que é uma afirmação; o que há é
    // ausência de dado. A média cairia e a comparação entre rotas passaria a mentir.
    const idx: IndiceDeSegmentos = new Map([["A", seg("A", 80, "Crítica", 2, "Terra")]]);
    const p = medirPercurso("x", "X", ["A", "FANTASMA"], 5, idx, null);
    expect(p.scoreMedio).toBe(80);
    expect(p.extensaoKm).toBe(2);
    expect(p.nCriticos).toBe(1);
  });

  it("percurso sem nenhum trecho conhecido não divide por zero", () => {
    const p = medirPercurso("x", "X", ["FANTASMA"], 5, new Map(), null);
    expect(p.scoreMedio).toBe(0);
    expect(Number.isNaN(p.scoreMedio)).toBe(false);
    expect(p.piorClasse).toBe("Baixa");
  });

  it("gargaloDe devolve null quando nenhum trecho é conhecido", () => {
    expect(gargaloDe(["FANTASMA"], new Map())).toBeNull();
    expect(gargaloDe([], new Map())).toBeNull();
  });
});

describe("os acréscimos", () => {
  const p = (tempoMin: number) => medirPercurso("x", "X", [], tempoMin, new Map(), null);

  it("o acréscimo percentual não divide por zero quando o principal custa zero", () => {
    expect(acrescimoPct(p(10), p(0))).toBe(0);
    expect(Number.isNaN(acrescimoPct(p(10), p(0)))).toBe(false);
  });

  it("acréscimo de 50% é 50%", () => {
    expect(acrescimoMin(p(30), p(20))).toBe(10);
    expect(acrescimoPct(p(30), p(20))).toBe(50);
  });
});
