// C-9: nunca só a cor. No mapa da Aptidão as três classes eram círculos verdes, âmbar e vermelhos — quem não distingue
// verde de vermelho via uma mancha só. Cada classe tem agora a sua forma, e a mesma forma marca a matriz e a tabela.
import { describe, expect, it } from "vitest";
import { simboloDaAptidao } from "../../src/map/aptidaoOverlay";

describe("símbolo da aptidão no mapa (C-9)", () => {
  it("cada aptidão tem uma forma diferente, não só uma cor diferente", () => {
    const formas = (["Apta", "Marginal", "Inapta"] as const).map((a) => simboloDaAptidao(a).style);
    expect(new Set(formas).size).toBe(3);
  });

  it("a forma é a da legenda do painel: círculo, losango, quadrado", () => {
    expect(simboloDaAptidao("Apta").style).toBe("circle");
    expect(simboloDaAptidao("Marginal").style).toBe("diamond");
    expect(simboloDaAptidao("Inapta").style).toBe("square");
  });
});
