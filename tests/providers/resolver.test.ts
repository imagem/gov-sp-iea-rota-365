import Graphic from "@arcgis/core/Graphic.js";
import FeatureLayer from "@arcgis/core/layers/FeatureLayer.js";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { carregarCenario } from "../../src/data/repository";
import type { Cenario } from "../../src/domain/types";
import { CAMPOS_OBRIGATORIOS, ESQUEMA_CAMPOS } from "../../src/providers/fieldMap";
import { chaveDeEnv, resolverCamada } from "../../src/providers/resolver";
import { CHAVES_DE_CAMADA, type LayerKey } from "../../src/providers/types";

const ID_32_HEX = "0123456789abcdef0123456789ABCDEF";
let cenario: Cenario;
beforeAll(() => {
  cenario = carregarCenario(20260928);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** Ambiente limpo: um .env local do desenvolvedor não pode contaminar o teste. */
function semNenhumaVariavel() {
  for (const key of CHAVES_DE_CAMADA) vi.stubEnv(chaveDeEnv(key), "");
}

function camadaExterna(key: LayerKey, geometryType: "polygon" | "polyline" | "point", campos = CAMPOS_OBRIGATORIOS[key]) {
  return new FeatureLayer({
    source: [new Graphic({ attributes: { oid: 1 } })],
    objectIdField: "oid",
    geometryType,
    fields: [
      { name: "oid", type: "oid" },
      ...campos.map((n) => ({ name: n, type: ESQUEMA_CAMPOS[key].find((f) => f.nome === n)?.tipo ?? "string" })),
    ],
  });
}

describe("resolverCamada", () => {
  it("chaveDeEnv segue a convenção do .env.example", () => {
    expect(chaveDeEnv("upas")).toBe("VITE_LAYER_UPAS");
    expect(chaveDeEnv("municipios")).toBe("VITE_LAYER_MUNICIPIOS");
  });

  it("sem variável de ambiente, toda camada resolve para simulado (FR-126)", async () => {
    semNenhumaVariavel();
    for (const key of CHAVES_DE_CAMADA) {
      const r = await resolverCamada(key, cenario);
      expect(r.origem).toBe("simulado");
      expect(r.aviso).toBeUndefined();
      expect(r.layer.type).toBe("feature");
    }
  }, 120_000);

  it("sem variável de ambiente, nenhuma requisição de rede é feita (C-3)", async () => {
    semNenhumaVariavel();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const xhrSpy = vi.spyOn(XMLHttpRequest.prototype, "open");
    for (const key of CHAVES_DE_CAMADA) {
      const r = await resolverCamada(key, cenario);
      await r.layer.load();
    }
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(xhrSpy).not.toHaveBeenCalled();
  }, 120_000);

  it("origem externa inválida degrada só aquela camada (FR-128)", async () => {
    semNenhumaVariavel();
    vi.stubEnv("VITE_LAYER_UPAS", "item-que-nao-existe");
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    const upas = await resolverCamada("upas", cenario);
    expect(upas.origem).toBe("simulado");
    expect(upas.aviso).toMatch(/externo/i);
    expect(aviso).toHaveBeenCalled();
    const rotas = await resolverCamada("rotas", cenario);
    expect(rotas.origem).toBe("simulado");
    expect(rotas.aviso).toBeUndefined();
  }, 120_000);

  it("a degradação devolve uma camada simulada utilizável, com as feições do cenário", async () => {
    semNenhumaVariavel();
    vi.stubEnv("VITE_LAYER_MUNICIPIOS", "https://");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = await resolverCamada("municipios", cenario);
    await r.layer.load();
    expect(await r.layer.queryFeatureCount({ where: "1=1" })).toBe(24);
  });

  it("origem externa válida devolve a camada externa marcada como externa, sem aviso", async () => {
    semNenhumaVariavel();
    vi.stubEnv("VITE_LAYER_MUNICIPIOS", ID_32_HEX);
    const externa = camadaExterna("municipios", "polygon");
    const r = await resolverCamada("municipios", cenario, { criar: () => externa });
    expect(r.origem).toBe("externo");
    expect(r.layer).toBe(externa);
    expect(r.layer.id).toBe("municipios");
    expect(r.layer.title).toBe("municipios");
    expect(r.aviso).toBeUndefined();
  });

  it("externa sem campos obrigatórios degrada para simulado com aviso nomeando o campo faltante", async () => {
    semNenhumaVariavel();
    vi.stubEnv("VITE_LAYER_MUNICIPIOS", ID_32_HEX);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const incompleta = camadaExterna("municipios", "polygon", ["nome"]);
    const r = await resolverCamada("municipios", cenario, { criar: () => incompleta });
    expect(r.origem).toBe("simulado");
    expect(r.aviso).toMatch(/codIbge/);
  });

  it("uma camada externa quebrada não afeta uma externa válida ao lado", async () => {
    semNenhumaVariavel();
    vi.stubEnv("VITE_LAYER_MUNICIPIOS", ID_32_HEX);
    vi.stubEnv("VITE_LAYER_SEDES", ID_32_HEX);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const boa = camadaExterna("sedes", "point");
    const [municipios, sedes] = await Promise.all([
      resolverCamada("municipios", cenario, {
        criar: () => {
          throw new Error("boom");
        },
      }),
      resolverCamada("sedes", cenario, { criar: () => boa }),
    ]);
    expect(municipios.origem).toBe("simulado");
    expect(municipios.aviso).toMatch(/boom/);
    expect(sedes.origem).toBe("externo");
    expect(sedes.layer).toBe(boa);
  });
});
