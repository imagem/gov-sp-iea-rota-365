import { describe, expect, it } from "vitest";
import { MUNICIPIOS } from "../../src/config/municipios";
import { ID_CAMADA_LIMITES, TITULO_LIMITES, criarCamadaLimitesIbge } from "../../src/map/layers/limitesIbge";

describe("camada de limites oficiais do IBGE (referência)", () => {
  it("monta um FeatureLayer de polígonos, um por município, com id e título próprios", () => {
    const layer = criarCamadaLimitesIbge();
    expect(layer.id).toBe(ID_CAMADA_LIMITES);
    expect(layer.title).toBe(TITULO_LIMITES);
    expect(layer.geometryType).toBe("polygon");
    expect(layer.source.length).toBe(MUNICIPIOS.length); // 24
    expect(layer.fields.map((f) => f.name)).toEqual(expect.arrayContaining(["nome", "codIbge"]));
  });

  it("os códigos dos limites são os códigos OFICIAIS do IBGE e batem com a configuração", () => {
    const layer = criarCamadaLimitesIbge();
    const porNome = new Map(layer.source.toArray().map((g) => [String(g.attributes.nome), String(g.attributes.codIbge)]));
    for (const m of MUNICIPIOS) {
      expect(porNome.get(m.nome), m.nome).toBe(m.codIbge);
      expect(m.codIbge).toMatch(/^35\d{5}$/); // UF 35 (SP) + 5 dígitos = 7 dígitos oficiais
    }
    // Âncoras verificadas na API de localidades do IBGE.
    expect(MUNICIPIOS.find((m) => m.nome === "São José do Rio Preto")!.codIbge).toBe("3549805");
    expect(MUNICIPIOS.find((m) => m.nome === "Tanabi")!.codIbge).toBe("3553401");
  });

  it("cada polígono tem o anel externo fechado e no sentido horário (convenção Esri)", () => {
    const layer = criarCamadaLimitesIbge();
    const g = layer.source.getItemAt(0)!;
    const anel = (g.geometry as unknown as { rings: [number, number][][] }).rings[0]!;
    expect(anel.length).toBeGreaterThan(3);
    expect(anel[0]).toEqual(anel[anel.length - 1]); // fechado
    let s = 0;
    for (let i = 0; i < anel.length - 1; i++) s += anel[i]![0] * anel[i + 1]![1] - anel[i + 1]![0] * anel[i]![1];
    expect(s / 2).toBeLessThan(0); // horário = área com sinal negativa
  });
});
