import Graphic from "@arcgis/core/Graphic.js";
import FeatureLayer from "@arcgis/core/layers/FeatureLayer.js";
import { describe, expect, it } from "vitest";
import { carregarCamadaExterna, classificarOrigem } from "../../src/providers/externalProvider";
import { CAMPOS_OBRIGATORIOS, ESQUEMA_CAMPOS, MAPEAMENTO_CAMPOS, tiposIncompativeis, validarMapeamento } from "../../src/providers/fieldMap";
import { CHAVES_DE_CAMADA } from "../../src/providers/types";

const ID_32_HEX = "0123456789abcdef0123456789ABCDEF";

describe("classificação da origem externa", () => {
  it("aceita itemId de 32 hexadecimais", () => {
    expect(classificarOrigem(ID_32_HEX)).toEqual({ tipo: "item", itemId: ID_32_HEX });
  });

  it("aceita URL http(s) de feature service", () => {
    const url = "https://services.arcgis.com/abc/arcgis/rest/services/UPAs/FeatureServer/0";
    expect(classificarOrigem(url)).toEqual({ tipo: "url", url });
    expect(classificarOrigem("http://localhost:6080/x/FeatureServer/0")?.tipo).toBe("url");
  });

  it("apara espaços em volta", () => {
    expect(classificarOrigem(`  ${ID_32_HEX}  `)?.tipo).toBe("item");
  });

  it.each([
    "",
    "   ",
    "item-que-nao-existe",
    "0123456789abcdef",
    `${ID_32_HEX}0`,
    "ftp://x/y",
    "javascript:alert(1)",
    "file:///etc/passwd",
    "https://",
  ])("recusa %j", (valor) => {
    expect(classificarOrigem(valor)).toBeNull();
  });
});

/** Camada cliente com o SDK real, montada com os campos pedidos. */
function camadaComCampos(key: "municipios" | "upas", nomes: string[], geometryType: "polygon" | "point" = "polygon") {
  const tipos = new Map(ESQUEMA_CAMPOS[key].map((c) => [c.nome, c.tipo]));
  return new FeatureLayer({
    source: [new Graphic({ attributes: { oid: 1 } })],
    objectIdField: "oid",
    geometryType,
    fields: [
      { name: "oid", type: "oid" },
      ...nomes.map((n) => ({ name: n, type: tipos.get(n) ?? "string" })),
    ],
  });
}

describe("carregamento e validação de camada externa", () => {
  it("rejeita valor que não é itemId nem URL, sem tentar carregar", async () => {
    let tentou = false;
    const r = await carregarCamadaExterna("upas", "item-que-nao-existe", {
      criar: () => {
        tentou = true;
        throw new Error("não deveria criar");
      },
    });
    expect(tentou).toBe(false);
    expect(r).toEqual({ motivo: expect.stringMatching(/itemId|URL/i) });
  });

  it("rejeita camada sem campos obrigatórios e nomeia o que falta (FR-133)", async () => {
    const r = await carregarCamadaExterna("upas", ID_32_HEX, {
      criar: () => camadaComCampos("upas", ["id", "municipio"]),
    });
    expect(r).toEqual({ motivo: expect.stringMatching(/areaTotalHa/) });
  });

  it("rejeita camada cuja geometria não é a da camada", async () => {
    const r = await carregarCamadaExterna("municipios", ID_32_HEX, {
      criar: () => camadaComCampos("municipios", CAMPOS_OBRIGATORIOS.municipios, "point"),
    });
    expect(r).toEqual({ motivo: expect.stringMatching(/geometria/i) });
  });

  it("aceita camada completa e devolve a própria camada carregada", async () => {
    const r = await carregarCamadaExterna("municipios", ID_32_HEX, {
      criar: () => camadaComCampos("municipios", CAMPOS_OBRIGATORIOS.municipios),
    });
    expect("layer" in r && r.layer.loaded).toBe(true);
  });

  it("falha de carga (rede, 404, permissão) vira motivo, nunca exceção", async () => {
    const falha = { load: () => Promise.reject(new Error("HTTP 403")) } as unknown as FeatureLayer;
    const r = await carregarCamadaExterna("upas", ID_32_HEX, { criar: () => falha });
    expect(r).toEqual({ motivo: expect.stringMatching(/403/) });
  });

  it("carga que nunca termina é abandonada no tempo limite", async () => {
    const pendente = { load: () => new Promise(() => {}) } as unknown as FeatureLayer;
    const r = await carregarCamadaExterna("upas", ID_32_HEX, { criar: () => pendente, tempoLimiteMs: 20 });
    expect(r).toEqual({ motivo: expect.stringMatching(/tempo/i) });
  });

  it("rejeita campo com tipo incompatível (área publicada como texto)", async () => {
    const layer = new FeatureLayer({
      source: [new Graphic({ attributes: { oid: 1 } })],
      objectIdField: "oid",
      geometryType: "polygon",
      fields: [
        { name: "oid", type: "oid" },
        { name: "codIbge", type: "string" },
        { name: "nome", type: "string" },
        { name: "areaKm2", type: "string" },
      ],
    });
    const r = await carregarCamadaExterna("municipios", ID_32_HEX, { criar: () => layer });
    expect(r).toEqual({ motivo: expect.stringMatching(/tipo incompatível.*areaKm2/) });
  });

  it("aceita qualquer tipo numérico onde o esquema pede número", () => {
    expect(tiposIncompativeis("municipios", [{ nome: "areaKm2", tipo: "single" }, { nome: "codIbge", tipo: "string" }])).toEqual([]);
    expect(tiposIncompativeis("municipios", [{ nome: "nome", tipo: "double" }])).toHaveLength(1);
  });

  it("falha fechada: mapeamento de campos não vazio rejeita a camada, sem carregar", async () => {
    let criou = false;
    const mapa = { municipios: { COD: "codIbge" }, upas: {}, rotas: {}, sedes: {}, lupa: {} };
    const r = await carregarCamadaExterna("municipios", ID_32_HEX, {
      mapeamento: mapa,
      criar: () => {
        criou = true;
        return camadaComCampos("municipios", CAMPOS_OBRIGATORIOS.municipios);
      },
    });
    expect(criou).toBe(false);
    expect(r).toEqual({ motivo: expect.stringMatching(/adaptador/i) });
  });

  it("o mapeamento entregue no repositório está vazio para toda camada", () => {
    for (const key of CHAVES_DE_CAMADA) expect(MAPEAMENTO_CAMPOS[key]).toEqual({});
  });

  it("recusa mapeamento que aponta dois campos externos para o mesmo campo de domínio", async () => {
    expect(validarMapeamento({ T: "producaoTAno", R: "valorProducaoRS" })).toBeNull();
    expect(validarMapeamento({ X: "producaoTAno", Y: "producaoTAno" })).toMatch(/ambíguo/);
    const mapa = { municipios: {}, upas: { PROD: "producaoTAno", VAL: "producaoTAno" }, rotas: {}, sedes: {}, lupa: {} };
    const r = await carregarCamadaExterna("upas", ID_32_HEX, { mapeamento: mapa });
    expect(r).toEqual({ motivo: expect.stringMatching(/ambíguo/) });
  });
});
