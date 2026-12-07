/*
 * Obras de perenização (H1): ordenação, seleção por orçamento e a construção sobre o cenário real.
 *
 * O que estes testes protegem, em ordem de quanto custaria errar:
 *  1. DUPLA CONTAGEM. Obras vizinhas compartilham propriedades. Se a seleção somasse o valor ISOLADO de cada
 *     obra, o conjunto escolhido pareceria entregar mais do que entrega — e é o número que o gestor levaria
 *     para defender o gasto. Os casos "marginal" abaixo têm resposta de papel e caneta.
 *  2. O ORÇAMENTO. A seleção nunca passa dos quilômetros disponíveis, e pular uma obra grande demais não
 *     pode encerrar a seleção (cabe uma menor depois).
 *  3. O QUE É OBRA. Corredor pavimentado não é obra de perenização, e corredor sem propriedade atrás também não.
 */
import { describe, expect, it } from "vitest";
import { SEED_PADRAO } from "../../src/config/app.config";
import { gerarCenario } from "../../src/data/scenario";
import { agruparEmCorredores } from "../../src/domain/corredores";
import { construirGrafo } from "../../src/domain/graph";
import {
  DECLIVE_ALTO_PCT,
  KM_MINIMO_DA_OBRA,
  PISO_KM_RETORNO,
  construirObras,
  intervencaoSugerida,
  ordenarObras,
  selecionarPorOrcamento,
  type Obra,
} from "../../src/domain/obras";
import { contextoDe } from "../../src/domain/scoring";
import { PERFIS } from "../../src/domain/weights";
import { pontuar } from "../../src/state/selectors";

/** Valor por propriedade da fixture, em R$/ano. u9 é a joia (1.000); u4 vale um pouco mais que as outras. */
const VALOR = new Map<string, number>([
  ["u1", 100],
  ["u2", 100],
  ["u3", 100],
  ["u4", 150],
  ["u5", 100],
  ["u6", 100],
  ["u9", 1000],
]);

function obra(id: string, km: number, upas: readonly string[], extra: Partial<Obra> = {}): Obra {
  const valor = upas.reduce((t, u) => t + (VALOR.get(u) ?? 0), 0);
  return {
    id,
    segIds: [`SEG-${id}`],
    extensaoKm: km,
    municipios: ["Tanabi"],
    superficie: "Terra",
    nUpas: upas.length,
    producaoValorRS: valor,
    retornoPorKm: valor / Math.max(km, PISO_KM_RETORNO),
    indice: 50,
    nota: 50,
    scoreMax: 50,
    classeMax: "Média",
    nCriticos: 0,
    declivePct: 2,
    upaIds: new Set(upas),
    ...extra,
  };
}

describe("ordenarObras", () => {
  it("ordena do maior para o menor pelo critério e não altera a entrada", () => {
    const entrada = [obra("A", 1, ["u1"]), obra("B", 1, ["u1", "u2", "u3"]), obra("C", 1, ["u1", "u2"])];
    const copia = [...entrada];
    expect(ordenarObras(entrada, "propriedades").map((o) => o.id)).toEqual(["B", "C", "A"]);
    expect(entrada).toEqual(copia);
  });

  it("o índice satura e empata: quem desempata é a produção, depois as propriedades, depois o id", () => {
    // O índice satura no p95, então dezenas de obras reais empatam em 100. Sem desempate em cascata a
    // "primeira obra" dependeria da ordem de entrada (C-5).
    const a = obra("A", 1, ["u1"], { indice: 100 });
    const b = obra("B", 1, ["u9"], { indice: 100 }); // mais produção
    const c = obra("C", 1, ["u1"], { indice: 100 }); // idêntica a A: só o id separa
    expect(ordenarObras([c, a, b], "indice").map((o) => o.id)).toEqual(["B", "A", "C"]);
  });
});

describe("selecionarPorOrcamento: o ganho é MARGINAL, não o valor isolado", () => {
  it("duas obras que atendem as MESMAS propriedades: a segunda não entra, porque não acrescenta nada", () => {
    const a = obra("A", 2, ["u1", "u2"]);
    const b = obra("B", 2, ["u1", "u2"]);
    const s = selecionarPorOrcamento([a, b], 100, VALOR);
    expect(s.escolhidas.map((o) => o.id)).toEqual(["A"]);
    expect(s.nUpas).toBe(2); // não 4
    expect(s.producaoValorRS).toBe(200); // não 400
  });

  it("o conjunto vale a UNIÃO das propriedades, e não a soma das obras", () => {
    const a = obra("A", 1, ["u1", "u2"]); // 200
    const b = obra("B", 1, ["u2", "u3"]); // 200 isolada; só u3 (100) depois de A
    const s = selecionarPorOrcamento([a, b], 100, VALOR);
    expect(s.escolhidas).toHaveLength(2);
    expect(s.nUpas).toBe(3);
    expect(s.producaoValorRS).toBe(300);
    expect(a.producaoValorRS + b.producaoValorRS, "a soma ingênua daria 400 — é o erro que isto evita").toBe(400);
  });

  it("cada passo informa o que ELE acrescentou, não o que a obra vale sozinha", () => {
    // É o que a tela mostra como "+N propriedades" em cada linha do plano.
    const a = obra("A", 1, ["u1", "u2"]);
    const b = obra("B", 1, ["u2", "u3"]);
    const s = selecionarPorOrcamento([a, b], 100, VALOR);
    const [p1, p2] = s.passos;
    expect(p1!.obra.id).toBe("A");
    expect(p1!.novasUpas).toBe(2);
    expect(p1!.ganhoRS).toBe(200);
    expect(p2!.obra.id).toBe("B");
    expect(p2!.novasUpas, "B atende u2 e u3, mas u2 já era de A").toBe(1);
    expect(p2!.ganhoRS).toBe(100);
    expect(p2!.upasAcumuladas).toBe(3);
    expect(p2!.valorAcumuladoRS).toBe(300);
    expect(p2!.kmAcumulado).toBe(2);
    expect(s.escolhidas.map((o) => o.id), "escolhidas e passos têm de andar juntos").toEqual(s.passos.map((p) => p.obra.id));
  });

  it("escolhe pelo ganho marginal: uma obra inteira passa à frente de uma já parcialmente coberta", () => {
    // A e B empatam isoladas (200 por km); A vence pelo id. Escolhida A, B passa a valer só u3 = 100,
    // e C (150, inteira) vem antes dela — ao contrário do que a ordem isolada diria (B 200 > C 150).
    const a = obra("A", 1, ["u1", "u2"]);
    const b = obra("B", 1, ["u2", "u3"]);
    const c = obra("C", 1, ["u4"]);
    const s = selecionarPorOrcamento([a, b, c], 2, VALOR);
    expect(s.escolhidas.map((o) => o.id)).toEqual(["A", "C"]);
  });
});

describe("a calibração entra na obra pela nota", () => {
  it("ordenar pela nota põe a de nota mais alta primeiro", () => {
    const lista = [obra("A", 1, ["u1"], { nota: 40 }), obra("B", 1, ["u2"], { nota: 90 }), obra("C", 1, ["u3"], { nota: 70 })];
    expect(ordenarObras(lista, "nota").map((o) => o.id)).toEqual(["B", "C", "A"]);
  });

  it("com o peso da nota, entre ganhos iguais passa à frente a obra de nota mais alta", () => {
    // Sem peso, A e B empatam em R$ 100/km e o id desempata (A). Com peso, B (nota 80) vale 80/km e A (40), 40/km.
    const lista = [obra("A", 1, ["u1"], { nota: 40 }), obra("B", 1, ["u2"], { nota: 80 })];
    expect(selecionarPorOrcamento(lista, 1, VALOR).escolhidas.map((o) => o.id)).toEqual(["A"]);
    expect(selecionarPorOrcamento(lista, 1, VALOR, (o) => o.nota / 100).escolhidas.map((o) => o.id)).toEqual(["B"]);
  });

  it("a nota pode vencer um ganho maior: 150 × 0,4 = 60 perde para 100 × 0,8 = 80", () => {
    const lista = [obra("A", 1, ["u4"], { nota: 40 }), obra("B", 1, ["u1"], { nota: 80 })];
    const s = selecionarPorOrcamento(lista, 1, VALOR, (o) => o.nota / 100);
    expect(s.escolhidas.map((o) => o.id)).toEqual(["B"]);
  });

  it("o ganho informado continua sendo o R$ real das propriedades novas, não o ponderado", () => {
    const lista = [obra("B", 1, ["u1"], { nota: 80 })];
    const s = selecionarPorOrcamento(lista, 1, VALOR, (o) => o.nota / 100);
    expect(s.passos[0]!.ganhoRS).toBe(100);
    expect(s.producaoValorRS).toBe(100);
  });

  it("obra de nota zero não entra pelo peso: ganho ponderado zero não é ganho", () => {
    const lista = [obra("A", 1, ["u1"], { nota: 0 })];
    expect(selecionarPorOrcamento(lista, 5, VALOR, (o) => o.nota / 100).escolhidas).toHaveLength(0);
  });
});

describe("selecionarPorOrcamento: o orçamento em quilômetros", () => {
  it("nunca passa do que há, e informa a sobra", () => {
    const obras = [obra("A", 3, ["u1"]), obra("B", 3, ["u2"]), obra("C", 3, ["u3"])];
    const s = selecionarPorOrcamento(obras, 7, VALOR);
    expect(s.kmTotal).toBeLessThanOrEqual(7);
    expect(s.escolhidas).toHaveLength(2);
    expect(s.sobraKm).toBeCloseTo(1, 9);
  });

  it("pula a obra que não cabe e ainda usa o resto do orçamento com uma menor", () => {
    const grande = obra("G", 10, ["u9"]); // a melhor de todas, mas só cabe com 10 km
    const pequena = obra("P", 1, ["u1"]);
    const s = selecionarPorOrcamento([grande, pequena], 5, VALOR);
    expect(s.escolhidas.map((o) => o.id)).toEqual(["P"]);
  });

  it("orçamento zero não escolhe nada", () => {
    const s = selecionarPorOrcamento([obra("A", 1, ["u1"])], 0, VALOR);
    expect(s.escolhidas).toEqual([]);
    expect(s.nUpas).toBe(0);
    expect(s.kmTotal).toBe(0);
  });

  it("o piso de extensão impede que uma obra de metros engula a seleção", () => {
    // 20 m com R$ 100 de produção. Sem piso seriam R$ 5.000/km e o toco passaria à frente de qualquer estrada
    // de verdade; com o piso de 0,5 km são R$ 200/km, e 1 km com R$ 250 de produção vence.
    const toco = obra("T", 0.02, ["u1"]);
    const via = obra("V", 1, ["u4", "u5"]);
    expect(toco.retornoPorKm).toBe(100 / PISO_KM_RETORNO);
    expect(toco.retornoPorKm).toBe(200);
    const s = selecionarPorOrcamento([toco, via], 100, VALOR);
    expect(s.escolhidas.map((o) => o.id)).toEqual(["V", "T"]);
  });
});

describe("intervencaoSugerida", () => {
  it("terra pede revestimento primário; o declive alto acrescenta o aviso de erosão", () => {
    expect(intervencaoSugerida({ superficie: "Terra", declivePct: 2 })).toBe("Revestimento primário e drenagem");
    expect(intervencaoSugerida({ superficie: "Cascalho", declivePct: 2 })).toBe("Readequação do revestimento e drenagem");
    expect(intervencaoSugerida({ superficie: "Terra", declivePct: DECLIVE_ALTO_PCT })).toContain("erosão");
    expect(intervencaoSugerida({ superficie: "Terra", declivePct: DECLIVE_ALTO_PCT - 0.1 })).not.toContain("erosão");
  });
});

describe("construirObras sobre o cenário real", () => {
  const cenario = gerarCenario(SEED_PADRAO);
  const ctx = contextoDe(cenario.segmentos);
  const pontuados = pontuar(cenario.segmentos, PERFIS.Equilibrado, ctx);
  const corredores = agruparEmCorredores(cenario.segmentos, construirGrafo(cenario.segmentos, cenario.nos));
  const obras = construirObras(corredores, pontuados, cenario.upas, ctx);
  const valorDaUpa = new Map(cenario.upas.map((u) => [u.id, u.valorProducaoRS]));

  it("há obras, e nenhuma é pavimentada nem fica sem propriedade", () => {
    expect(obras.length).toBeGreaterThan(0);
    for (const o of obras) {
      expect(o.superficie, `${o.id} é pavimentada`).not.toBe("Pavimentada");
      expect(o.nUpas, `${o.id} não atende ninguém`).toBeGreaterThan(0);
      expect(o.indice).toBeGreaterThanOrEqual(0);
      expect(o.indice).toBeLessThanOrEqual(100);
    }
  });

  it("nenhuma obra fica abaixo da extensão mínima: afunilamento não é obra", () => {
    // Medido antes do corte: um orçamento de 25 km escolhia 39 "obras" de 0,64 km em média, e o topo do
    // retorno por km era um corredor de 80 m. Este teste é o que impede a volta disso.
    for (const o of obras) expect(o.extensaoKm, `${o.id} tem só ${o.extensaoKm} km`).toBeGreaterThanOrEqual(KM_MINIMO_DA_OBRA);
  });

  it("os passos da seleção real fecham a conta: ganhos somam o conjunto, e os quilômetros só crescem", () => {
    const s = selecionarPorOrcamento(obras, 60, valorDaUpa);
    expect(s.passos.reduce((t, p) => t + p.novasUpas, 0)).toBe(s.nUpas);
    expect(s.passos.reduce((t, p) => t + p.ganhoRS, 0)).toBeCloseTo(s.producaoValorRS, 2);
    let anterior = 0;
    for (const p of s.passos) {
      expect(p.kmAcumulado).toBeGreaterThan(anterior);
      anterior = p.kmAcumulado;
    }
    expect(anterior).toBeCloseTo(s.kmTotal, 9);
    expect(s.passos.at(-1)!.upasAcumuladas).toBe(s.nUpas);
  });

  it("um trecho pertence a UMA obra só", () => {
    const vistos = new Set<string>();
    for (const o of obras)
      for (const id of o.segIds) {
        expect(vistos.has(id), `${id} está em duas obras`).toBe(false);
        vistos.add(id);
      }
  });

  it("a extensão de uma obra é a soma dos seus trechos físicos: cópia paralela não dobra o quilômetro", () => {
    const ext = new Map(pontuados.map((s) => [s.id, s.extensaoKm]));
    for (const o of obras.slice(0, 200)) {
      const soma = o.segIds.reduce((t, id) => t + (ext.get(id) ?? 0), 0);
      expect(o.extensaoKm).toBeCloseTo(soma, 9);
    }
  });

  it("a seleção por orçamento respeita os km e conta cada propriedade uma vez", () => {
    const s = selecionarPorOrcamento(obras, 60, valorDaUpa);
    expect(s.escolhidas.length).toBeGreaterThan(0);
    expect(s.kmTotal).toBeLessThanOrEqual(60);
    const soma = s.escolhidas.reduce((t, o) => t + o.nUpas, 0);
    expect(s.nUpas).toBeLessThanOrEqual(soma);
    expect(s.nUpas).toBeLessThanOrEqual(cenario.upas.length);
    // O conjunto recalculado do zero, pela união, tem de bater com o que a seleção informou.
    const uniao = new Set<string>();
    for (const o of s.escolhidas) for (const u of o.upaIds) uniao.add(u);
    expect(uniao.size).toBe(s.nUpas);
    let valor = 0;
    for (const u of uniao) valor += valorDaUpa.get(u) ?? 0;
    expect(s.producaoValorRS).toBeCloseTo(valor, 2);
  });

  it("a nota da obra é a média das notas dos seus trechos, ponderada pela extensão", () => {
    const porSeg = new Map(pontuar(cenario.segmentos, PERFIS.Equilibrado, ctx).map((s) => [s.id, s]));
    const o = obras.find((x) => x.segIds.length >= 3)!;
    let soma = 0;
    let km = 0;
    for (const id of o.segIds) {
      const s = porSeg.get(id)!;
      soma += s.score * s.extensaoKm;
      km += s.extensaoKm;
    }
    expect(o.nota).toBe(Math.round(soma / km));
    expect(o.nota).toBeLessThanOrEqual(o.scoreMax);
  });

  it("a nota acompanha os pesos: outro perfil, outra nota, outra ordem", () => {
    const outro = construirObras(
      agruparEmCorredores(cenario.segmentos, construirGrafo(cenario.segmentos, cenario.nos)),
      pontuar(cenario.segmentos, PERFIS["Foco em inclusão"], ctx),
      cenario.upas,
      ctx,
    );
    const notaPorId = new Map(obras.map((o) => [o.id, o.nota]));
    expect(outro.some((o) => o.nota !== notaPorId.get(o.id))).toBe(true);
    const plano = (lista: Obra[]) => selecionarPorOrcamento(lista, 100, valorDaUpa, (o) => o.nota / 100).escolhidas.map((o) => o.id);
    expect(plano(outro)).not.toEqual(plano(obras));
  });

  it("mais quilômetros nunca entregam menos", () => {
    const a = selecionarPorOrcamento(obras, 30, valorDaUpa);
    const b = selecionarPorOrcamento(obras, 120, valorDaUpa);
    expect(b.producaoValorRS).toBeGreaterThanOrEqual(a.producaoValorRS);
    expect(b.nUpas).toBeGreaterThanOrEqual(a.nUpas);
  });
});
