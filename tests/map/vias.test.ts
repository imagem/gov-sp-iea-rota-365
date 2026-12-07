import { describe, expect, it } from "vitest";
import { idsDeSegmentosSombra, mapaSombraParaPrincipal, type LinhaSegmento } from "../../src/map/vias";

const L = (id: string, viaId: string, v: number): LinhaSegmento => ({ id, viaId, producaoValorRS: v });

describe("vias físicas com arestas paralelas", () => {
  it("o segmento com valor maior é a via; a cópia zerada é sombra", () => {
    expect(idsDeSegmentosSombra([L("A", "1|2", 500), L("B", "1|2", 0), L("C", "2|3", 10)])).toEqual(["B"]);
  });
  it("não depende da ordem de chegada", () => {
    expect(idsDeSegmentosSombra([L("B", "1|2", 0), L("A", "1|2", 500)])).toEqual(["B"]);
  });
  it("empate de valor: fica o menor id, qualquer que seja a ordem de entrada", () => {
    const ls = [L("A", "1|2", 0), L("B", "1|2", 0), L("C", "1|2", 0)];
    for (const ordem of [ls, [...ls].reverse(), [ls[1]!, ls[2]!, ls[0]!]]) {
      expect([...mapaSombraParaPrincipal(ordem).entries()].sort()).toEqual([["B", "A"], ["C", "A"]]);
    }
  });
  it("sem paralelos, nenhuma sombra", () => {
    expect(idsDeSegmentosSombra([L("A", "1|2", 1), L("B", "2|3", 0)])).toEqual([]);
  });
  it("mapeia cada sombra para a via principal", () => {
    const m = mapaSombraParaPrincipal([L("A", "1|2", 500), L("B", "1|2", 0)]);
    expect(m.get("B")).toBe("A");
    expect(m.has("A")).toBe(false);
  });
});
