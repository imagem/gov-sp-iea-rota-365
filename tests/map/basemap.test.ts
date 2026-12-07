import { afterEach, describe, expect, it, vi } from "vitest";
import { BASEMAP_RECUO_ID, basemapEscuro, basemapHibrido, basemapSatelite, basemapTerreno } from "../../src/map/basemap";

const comEnv = (chave: string, fn: () => void): void => {
  vi.stubEnv("VITE_ARCGIS_API_KEY", chave);
  try {
    fn();
  } finally {
    vi.unstubAllEnvs();
  }
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("basemapEscuro", () => {
  // Review Focus 1
  it("sem chave, cai no raster público escuro — nunca no osm claro (C-11)", () => {
    comEnv("", () => {
      const r = basemapEscuro();
      expect(r.origem).toBe("raster-publico");
      expect(r.basemap.id).toBe(BASEMAP_RECUO_ID);
      const camadas = r.basemap.baseLayers.toArray() as Array<{ url?: string }>;
      expect(camadas).toHaveLength(1);
      expect(camadas[0]?.url).toContain("World_Dark_Gray_Base");
      expect(camadas[0]?.url).not.toMatch(/token|key/i);
      expect(JSON.stringify(r.basemap)).not.toMatch(/\bosm\b/i);
    });
  });

  it("com chave, usa o basemap vetorial escuro", () => {
    comEnv("chave-de-teste", () => {
      expect(basemapEscuro().origem).toBe("vetorial-com-chave");
    });
  });

  it("sem chave, nenhuma requisição autenticada é emitida (C-3, NFR-008)", () => {
    const f = vi.fn();
    const abrir = vi.spyOn(XMLHttpRequest.prototype, "open");
    vi.stubGlobal("fetch", f);
    comEnv("", () => {
      basemapEscuro();
    });
    expect(f).not.toHaveBeenCalled();
    expect(abrir).not.toHaveBeenCalled();
    abrir.mockRestore();
  });
});

describe("novos basemaps, sem chave", () => {
  it("satélite, terreno e híbrido existem e não dependem de VITE_ARCGIS_API_KEY", () => {
    for (const criar of [basemapSatelite, basemapTerreno, basemapHibrido]) {
      const b = criar();
      expect(b).toBeDefined();
      expect(b.loadStatus === "not-loaded" || b.loadStatus === "loaded").toBe(true);
    }
  });

  it("híbrido tem mais de uma camada (imagery + referência)", () => {
    expect(basemapHibrido().baseLayers.length).toBeGreaterThan(1);
  });
});
