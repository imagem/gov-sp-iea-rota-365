/*
 * A calibração em linguagem de gestor: o peso cru (0 a 10) não diz nada a quem o mexe. O que diz é a palavra
 * ("Muito"), a fatia da nota que o critério passa a ocupar ("18% da nota") e o efeito: quem subiu, quem desceu,
 * e por que o primeiro colocado está lá.
 */
import { describe, expect, it } from "vitest";
import { explicarLider, nivelDoPeso, participacoes, variacaoDePosicao } from "../../src/domain/calibracao";
import type { Contribuicao } from "../../src/domain/types";
import { IDS_FATORES, PERFIS } from "../../src/domain/weights";

describe("nivelDoPeso", () => {
  it("traduz o peso em cinco palavras, de 'Não conta' a 'Decisivo'", () => {
    expect(nivelDoPeso(0)).toBe("Não conta");
    expect([1, 2, 3].map(nivelDoPeso)).toEqual(["Pouco", "Pouco", "Pouco"]);
    expect([4, 5, 6].map(nivelDoPeso)).toEqual(["Médio", "Médio", "Médio"]);
    expect([7, 8].map(nivelDoPeso)).toEqual(["Muito", "Muito"]);
    expect([9, 10].map(nivelDoPeso)).toEqual(["Decisivo", "Decisivo"]);
  });
});

describe("participacoes", () => {
  it("diz quanto da nota cada critério ocupa, em porcentagens inteiras que somam 100", () => {
    const p = participacoes(PERFIS.Equilibrado); // 8+9+6+5+4+7 = 39
    expect(IDS_FATORES.reduce((a, id) => a + p[id], 0)).toBe(100);
    expect(p.F2).toBe(23); // 9/39 = 23,1%
    expect(p.F5).toBe(10); // 4/39 = 10,3%
  });

  it("um critério zerado ocupa 0%; um só com peso ocupa 100%", () => {
    const p = participacoes({ F1: 0, F2: 5, F3: 0, F4: 0, F5: 0, F6: 0 });
    expect(p.F2).toBe(100);
    expect(p.F1).toBe(0);
  });

  it("todos zerados: tudo 0%, sem divisão por zero", () => {
    const p = participacoes({ F1: 0, F2: 0, F3: 0, F4: 0, F5: 0, F6: 0 });
    expect(Object.values(p)).toEqual([0, 0, 0, 0, 0, 0]);
  });
});

describe("variacaoDePosicao", () => {
  it("positivo é subir: quem era 3º e virou 1º subiu 2", () => {
    const v = variacaoDePosicao([{ id: "c" }, { id: "a" }, { id: "b" }], [{ id: "a" }, { id: "b" }, { id: "c" }]);
    expect(v.get("c")).toBe(2);
    expect(v.get("a")).toBe(-1);
    expect(v.get("b")).toBe(-1);
  });

  it("quem não estava na lista de referência fica sem variação (null), em vez de um número inventado", () => {
    const v = variacaoDePosicao([{ id: "x" }, { id: "a" }], [{ id: "a" }]);
    expect(v.get("x")).toBeNull();
    expect(v.get("a")).toBe(-1);
  });
});

describe("explicarLider", () => {
  const c = (id: string, pontos: number): Contribuicao => ({ id, pontos, peso: 1, norm: 0, bruto: 0 });

  it("nomeia os três critérios que mais somam, do maior para o menor, e o resto junto", () => {
    const t = explicarLider(87, [c("F1", 20), c("F2", 31), c("F3", 5), c("F4", 4), c("F5", 2), c("F6", 25)]);
    expect(t).toBe("Soma 87 pontos: 31 de Produção escoada, 25 de Retorno por quilômetro e 20 de Propriedades atendidas. Os outros três critérios somam 11.");
  });

  it("critério com zero ponto não entra na frase", () => {
    const t = explicarLider(40, [c("F1", 0), c("F2", 40), c("F3", 0), c("F4", 0), c("F5", 0), c("F6", 0)]);
    expect(t).toBe("Soma 40 pontos: 40 de Produção escoada.");
  });
});
