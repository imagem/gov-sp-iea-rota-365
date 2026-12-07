import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SEED_PADRAO } from "../../src/config/app.config";
import { gerarCenario } from "../../src/data/scenario";
import type { Cenario } from "../../src/domain/types";
import { montarAptidaoPanel } from "../../src/ui/panels/AptidaoPanel";

// FR-088: a análise altimétrica NÃO pode depender de amostragem de elevação em tempo real. Os atributos vêm do cenário
// (§3.6, pré-computados). Esta varredura estática prova que o caminho da aptidão não chama serviço de elevação.
describe("FR-088: a análise de aptidão não chama serviço de elevação", () => {
  const ARQUIVOS = ["src/domain/aptidao.ts", "src/ui/panels/AptidaoPanel.ts", "src/map/aptidaoOverlay.ts"];
  // Sinais de amostragem de elevação em runtime. `elevation.arcgis.com` é o ImageServer de elevação da Esri.
  const PROIBIDOS = [/\bidentify\b/i, /getSamples/i, /queryElevation/i, /ElevationLayer/, /elevation\.arcgis\.com/i, /createElevationSampler/i];

  it("nenhum arquivo do caminho de aptidão usa identify/getSamples/ElevationLayer/elevation.arcgis.com", () => {
    const ocorrencias: string[] = [];
    for (const rel of ARQUIVOS) {
      const texto = readFileSync(resolve(__dirname, "../..", rel), "utf8");
      for (const p of PROIBIDOS) if (p.test(texto)) ocorrencias.push(`${rel}: ${p}`);
    }
    expect(ocorrencias).toEqual([]);
  });
});

// Os componentes Calcite não sobem no jsdom; só as DEFINIÇÕES são anuladas.
vi.mock("@esri/calcite-components/components/calcite-slider", () => ({}));
vi.mock("@esri/calcite-components/components/calcite-button", () => ({}));
vi.mock("@esri/calcite-components/components/calcite-select", () => ({}));
vi.mock("@esri/calcite-components/components/calcite-option", () => ({}));
vi.mock("@esri/calcite-components/components/calcite-notice", () => ({}));
vi.mock("@esri/calcite-components/components/calcite-input-number", () => ({}));
vi.mock("../../src/data/repository", async (original) => ({ ...(await original<typeof import("../../src/data/repository")>()), cenarioAtual: vi.fn(() => { throw new Error("cenarioAtual chamado"); }) }));

describe("FR-087/088: a análise funciona com a camada de altimetria indisponível", () => {
  let cenario: Cenario;
  beforeAll(() => {
    cenario = gerarCenario(SEED_PADRAO);
  });

  let raiz: HTMLElement;
  beforeEach(() => {
    document.body.innerHTML = "";
    raiz = document.createElement("div");
    document.body.append(raiz);
  });

  it("sem altimetria configurada, o filtro de faixa × cultura ainda devolve resultado (atributos do cenário)", () => {
    // Nenhum toggle de hillshade ligado, nenhum item do Living Atlas: o painel calcula só com os atributos das UPAs.
    montarAptidaoPanel(raiz, { cenario });
    const resumo = raiz.querySelector('[data-campo="resumo"]')?.textContent ?? "";
    expect(resumo).toMatch(/\d/); // há contagem de propriedades, mesmo sem a camada de relevo
    expect(raiz.textContent).not.toMatch(/Infinity|NaN|undefined/);
  });
});
