import { afterEach, describe, expect, it } from "vitest";
import { deveNavegar, montarGrafoInterativo, type GrafoInterativo } from "../../src/ui/common/GrafoInterativo";
import type { CenaDoGrafo } from "../../src/domain/vizinhanca";

// O grafo interativo (D-061): desenha a cena que `domain/vizinhanca.ts` monta, com zoom, arrasto, realce dos vizinhos e
// navegação por clique ou teclado. Forma e texto, não só cor (C-9). O arrasto real é verificado no navegador.

const CENA: CenaDoGrafo = {
  nos: [
    { id: "COR-1", rotulo: "Tanabi · 3 km", tipo: "Corredor", forma: "losango", x: 0, y: 0, foco: true },
    { id: "UPA-1", rotulo: "UPA-1", tipo: "Propriedade", forma: "circulo", x: 170, y: 0, foco: false, grupo: "ATENDE:sai" },
    { id: "CAD-leite", rotulo: "Leite", tipo: "Cadeia", forma: "hexagono", x: -170, y: 0, foco: false, grupo: "ESCOA_POR:entra" },
    { id: "outras:ATENDE:sai", rotulo: "+8 outras", tipo: "Outras", forma: "anel", x: 0, y: 170, foco: false, omitidos: 8, grupo: "ATENDE:sai" },
  ],
  arestas: [
    { de: "COR-1", para: "UPA-1", tipo: "ATENDE", rotulo: "atende" },
    { de: "CAD-leite", para: "COR-1", tipo: "ESCOA_POR", rotulo: "escoa por (de)" },
    { de: "COR-1", para: "outras:ATENDE:sai", tipo: "ATENDE", rotulo: "atende" },
  ],
};

let grafo: GrafoInterativo | null = null;
const navegados: string[] = [];
function montar(): GrafoInterativo {
  navegados.length = 0;
  grafo = montarGrafoInterativo({ aoNavegar: (id) => navegados.push(id), rotuloAcessivel: "Relações do corredor", legenda: true });
  document.body.append(grafo.elemento);
  grafo.desenhar(CENA);
  return grafo;
}
afterEach(() => {
  grafo?.destruir();
  grafo?.elemento.remove();
  grafo = null;
});

const no = (id: string) => document.querySelector<SVGGElement>(`g[data-no="${id}"]`)!;

describe("estrutura", () => {
  it("um g[data-no] por nó da cena, com forma, papel de botão e rótulo acessível", () => {
    montar();
    expect(document.querySelectorAll("g[data-no]")).toHaveLength(4);
    expect(no("UPA-1").dataset["forma"]).toBe("circulo");
    expect(no("CAD-leite").dataset["forma"]).toBe("hexagono");
    expect(no("UPA-1").getAttribute("role")).toBe("button");
    expect(no("UPA-1").getAttribute("tabindex")).toBe("0");
    expect(no("CAD-leite").getAttribute("aria-label")).toBe("Leite, Cadeia");
    expect(document.querySelector("svg")!.getAttribute("aria-label")).toBe("Relações do corredor");
  });

  it("uma linha por aresta, e o texto de cada nó está no desenho", () => {
    montar();
    expect(document.querySelectorAll("line[data-de]")).toHaveLength(3);
    expect(no("CAD-leite").textContent).toContain("Leite");
  });

  it("desenhar duas vezes não duplica nós", () => {
    const g = montar();
    g.desenhar(CENA);
    expect(document.querySelectorAll("g[data-no]")).toHaveLength(4);
  });

  it("a legenda diz o nome de cada tipo presente, com a forma", () => {
    montar();
    const legenda = document.querySelector(".iea-grafo__legenda")!;
    expect(legenda.textContent).toContain("Corredor");
    expect(legenda.textContent).toContain("Propriedade");
    expect(legenda.querySelectorAll("[data-forma]").length).toBeGreaterThanOrEqual(3);
  });

  it("tem botões de ampliar, reduzir e enquadrar", () => {
    montar();
    for (const a of ["ampliar", "reduzir", "enquadrar"]) expect(document.querySelector(`button[data-acao="${a}"]`), a).not.toBeNull();
  });
});

describe("navegação", () => {
  it("clique num nó navega para ele", () => {
    montar();
    no("UPA-1").dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(navegados).toEqual(["UPA-1"]);
  });

  it("Enter e Espaço num nó focado navegam", () => {
    montar();
    no("CAD-leite").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    no("UPA-1").dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    expect(navegados).toEqual(["CAD-leite", "UPA-1"]);
  });

  it("o nó 'outras' não navega e se diz desabilitado", () => {
    montar();
    const o = no("outras:ATENDE:sai");
    o.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(navegados).toEqual([]);
    expect(o.getAttribute("aria-disabled")).toBe("true");
  });

  it("arrastar não é clicar", () => {
    expect(deveNavegar(0)).toBe(true);
    expect(deveNavegar(3.9)).toBe(true);
    expect(deveNavegar(4)).toBe(false);
    expect(deveNavegar(20)).toBe(false);
  });
});

describe("realce", () => {
  it("foco num nó realça ele, os vizinhos e as arestas entre eles, e esmaece o resto", () => {
    montar();
    no("CAD-leite").dispatchEvent(new FocusEvent("focus"));
    expect(no("CAD-leite").hasAttribute("data-realce")).toBe(true);
    expect(no("COR-1").hasAttribute("data-realce")).toBe(true);
    expect(no("UPA-1").hasAttribute("data-esmaecido")).toBe(true);
    const linha = document.querySelector('line[data-de="CAD-leite"]')!;
    expect(linha.hasAttribute("data-realce")).toBe(true);
    no("CAD-leite").dispatchEvent(new FocusEvent("blur"));
    expect(document.querySelectorAll("[data-esmaecido]")).toHaveLength(0);
  });
});

describe("zoom", () => {
  it("ampliar muda a transformação da camada; enquadrar volta à identidade", () => {
    const g = montar();
    const camada = document.querySelector("g.iea-grafo__camada")!;
    g.ampliar(1.4);
    expect(camada.getAttribute("transform")).toMatch(/scale\(1\.4/);
    g.enquadrar();
    expect(camada.getAttribute("transform")).toMatch(/scale\(1\)/);
  });
});
