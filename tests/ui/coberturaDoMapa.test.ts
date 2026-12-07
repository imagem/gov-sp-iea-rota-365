/*
 * Quanto do mapa o painel e as zonas tapam, medido na hora do clique. É o que o enquadramento de uma obra ou de uma
 * via usa para não centrar o alvo atrás dos resultados ou da tabela.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { coberturaDoMapa } from "../../src/ui/coberturaDoMapa";

/** jsdom não faz layout: cada elemento recebe a caixa que teria num mapa de 1000 × 800 começando em (100, 50). */
const caixa = (el: HTMLElement, x: number, y: number, w: number, h: number): void => {
  el.getBoundingClientRect = () => ({ left: x, top: y, right: x + w, bottom: y + h, width: w, height: h, x, y, toJSON: () => ({}) }) as DOMRect;
};

let mapa: HTMLElement;
const peca = (classe: string): HTMLElement => {
  const e = document.createElement("section");
  e.className = classe;
  mapa.append(e);
  return e;
};

beforeEach(() => {
  document.body.innerHTML = "";
  mapa = document.createElement("div");
  Object.defineProperty(mapa, "clientWidth", { value: 1000 });
  Object.defineProperty(mapa, "clientHeight", { value: 800 });
  caixa(mapa, 100, 50, 1000, 800);
  document.body.append(mapa);
});

describe("coberturaDoMapa", () => {
  it("sem painel nem zonas, nada é tapado", () => {
    expect(coberturaDoMapa(mapa)).toEqual({ esquerda: 0, direita: 0, baixo: 0 });
  });

  it("o painel da esquerda cobre até a borda direita dele", () => {
    caixa(peca("iea-painel-esq"), 112, 62, 340, 700);
    expect(coberturaDoMapa(mapa).esquerda).toBeCloseTo(0.352, 10);
  });

  it("a zona da direita cobre da borda esquerda dela até o fim do mapa; a de baixo, do topo dela até a base", () => {
    caixa(peca("iea-zona iea-zona--dir"), 700, 62, 388, 500);
    caixa(peca("iea-zona iea-zona--baixo"), 112, 650, 976, 188);
    const c = coberturaDoMapa(mapa);
    expect(c.direita).toBeCloseTo(0.4, 10);
    expect(c.baixo).toBeCloseTo(0.25, 10);
  });

  it("peça escondida não conta", () => {
    const p = peca("iea-painel-esq");
    caixa(p, 112, 62, 340, 700);
    p.hidden = true;
    const z = peca("iea-zona iea-zona--dir");
    caixa(z, 700, 62, 388, 500);
    z.hidden = true;
    expect(coberturaDoMapa(mapa)).toEqual({ esquerda: 0, direita: 0, baixo: 0 });
  });

  it("mapa sem tamanho (aba em segundo plano, boot) devolve zero em vez de dividir por zero", () => {
    const vazio = document.createElement("div");
    caixa(peca("iea-painel-esq"), 112, 62, 340, 700);
    expect(coberturaDoMapa(vazio)).toEqual({ esquerda: 0, direita: 0, baixo: 0 });
  });
});
